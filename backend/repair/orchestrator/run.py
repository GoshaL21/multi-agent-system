"""Run the M4 repair loop on a benchmark bug and write experiments/runs/<run-id>/.

Layout (D-009 raw runs, out of git):
  config.json        model slug/provider/params, budget, seed, system commit
  input/             symptom_report.txt + the frozen repro tests
  baseline/          baseline.json + sandbox output
  attempts/<n>/      transcript.json, patch.diff, verification/, feedback.md
  llm_calls.jsonl    one line per LLM call (incl. retries)
  state.json         final graph state
  result.json        status, attempts, tokens, cost, times

"Seed" is the repetition index (D-019.4). It is also sent as the API `seed`,
but providers treat it as best-effort, so runs are not expected to be identical.

Only `symptom_report` from bug.yaml reaches the graph; bug.yaml is otherwise
used here just to inject the bug. Hidden tests are evaluated separately.
"""

import json
import secrets
import shutil
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from repair.llm import (
    Budget,
    LLMClient,
    ModelProfile,
    load_budget,
    total_spend,
)
from repair.llm.client import Transport
from repair.sandbox.workspace import BENCHMARK_DIR, REPO_ROOT
from repair.verification import baseline, verify
from repair.verification.common import system_commit

from .graph import Context, build_graph, initial_state

RUNS_DIR = REPO_ROOT / "experiments" / "runs"
VARIANT = "m4-fix-loop"  # single Fix Agent, repair-only setting (M4)
# VERIFIED; FAILED = the last attempt reached verify() and failed; BUDGET_EXHAUSTED =
# tokens/time ran out before verify() could run (D-021.Q19); ERROR = infrastructure.
STATUSES = ("VERIFIED", "FAILED", "BUDGET_EXHAUSTED", "ERROR")
DEFAULT_CAMPAIGN = "pilot"

sys.path.insert(0, str(BENCHMARK_DIR / "tools"))
from inject import bug_dir, inject, load_bug  # noqa: E402


class SpendCapReached(Exception):
    pass


def new_run_id(bug_id: str, profile: ModelProfile, seed: int) -> str:
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    return f"{stamp}-{bug_id}-{profile.name}-s{seed}-{secrets.token_hex(2)}"


def campaign_dir(campaign: str) -> Path:
    return RUNS_DIR / campaign


def check_spend(runs_dir: Path, budget: Budget, campaign: str) -> float:
    """Refuse a new run once the campaign's spend reaches its cap (D-021.Q18)."""
    if campaign not in budget.campaign_caps_usd:
        known = ", ".join(budget.campaign_caps_usd)
        raise ValueError(
            f"campaign {campaign!r} has no spend cap in config/budget.yaml (known: {known})"
        )
    cap = budget.campaign_caps_usd[campaign]
    spent = total_spend(runs_dir)
    if spent >= cap:
        raise SpendCapReached(
            f"spend cap of campaign {campaign!r} reached: ${spent:.4f} >= ${cap} "
            "(config/budget.yaml)"
        )
    return spent


def run_bug(
    bug_id: str,
    profile: ModelProfile,
    seed: int = 0,
    runs_dir: Path | None = None,
    budget: Budget | None = None,
    transport: Transport | None = None,
    verify_fn=verify,
    baseline_fn=baseline,
    campaign: str = DEFAULT_CAMPAIGN,
) -> dict:
    """One repair run of a campaign. Returns result.json's content (also written to the run
    dir). runs_dir is the campaign folder (default experiments/runs/<campaign>/)."""
    budget = budget or load_budget()
    runs_dir = runs_dir or campaign_dir(campaign)
    spent_before = check_spend(runs_dir, budget, campaign)
    run_id = new_run_id(bug_id, profile, seed)
    run_dir = runs_dir / run_id
    run_dir.mkdir(parents=True)
    started = time.monotonic()
    log_path = run_dir / "llm_calls.jsonl"
    client = LLMClient(profile, log_path, run_id, transport=transport, seed=seed)
    request = {k: v for k, v in client.request([], []).items() if k != "messages"}
    config = {
        "run_id": run_id,
        "bug_id": bug_id,
        "variant": VARIANT,
        "campaign": campaign,
        "setting": "repair-only",
        "seed": seed,
        "seed_note": "repetition index; also sent as API seed, best-effort only (D-019.4)",
        "model": profile.model_dump(),
        "request": request,
        "budget": budget.model_dump(),
        "system_commit": system_commit(),
        "campaign_spent_before_usd": round(spent_before, 6),
        "started": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    (run_dir / "config.json").write_text(json.dumps(config, indent=2))

    state, error, baseline_s = None, None, 0.0
    try:
        # Prepare (deterministic): inject, freeze the repro test, baseline.
        bug = load_bug(bug_id)
        symptom_report = bug["symptom_report"]  # the only bug.yaml field the agents get
        workspace = run_dir / "workspace"
        inject(bug_id, workspace)
        repro_dir = workspace / ".repair" / "repro"
        repro_dir.mkdir(parents=True)
        shutil.copy(bug_dir(bug_id) / "repro.spec.ts", repro_dir)
        (run_dir / "input").mkdir()
        (run_dir / "input" / "symptom_report.txt").write_text(symptom_report.strip() + "\n")
        shutil.copytree(repro_dir, run_dir / "input" / "repro")
        t0 = time.monotonic()
        base = baseline_fn(workspace, repro_dir, run_dir / "baseline")
        baseline_s = round(time.monotonic() - t0, 2)
        (run_dir / "baseline" / "baseline.json").write_text(base.model_dump_json(indent=2))

        ctx = Context(
            run_dir=run_dir,
            workspace=workspace,
            repro_dir=repro_dir,
            symptom_report=symptom_report,
            baseline=base,
            budget=budget,
            client=client,
            verify_fn=verify_fn,
            started=started,
        )
        state = build_graph(ctx).invoke(initial_state())
    except Exception as e:  # LLMError, BaselineError, sandbox/infra failures -> ERROR
        error = f"{type(e).__name__}: {e}"

    state = state or {**initial_state(), "status": "ERROR"}
    status = "ERROR" if error else state["status"]
    (run_dir / "state.json").write_text(json.dumps(state, indent=2, default=str))
    usage = client.usage
    result = {
        "run_id": run_id,
        "bug_id": bug_id,
        "model": profile.slug,
        "profile": profile.name,
        "seed": seed,
        "status": status,
        "excluded_from_metrics": status == "ERROR",  # D-019.7
        "error": error,
        "last_verdict": state.get("verdict"),
        "attempts": state.get("attempt", 0),
        "attempt_log": state.get("attempts", []),
        "final_patch_sha256": (
            state["attempts"][-1]["patch_sha256"] if status == "VERIFIED" else None
        ),
        "tokens": {
            "prompt": usage.prompt_tokens,
            "completion": usage.completion_tokens,
            "cached": usage.cached_tokens,
            "total": usage.total_tokens,
        },
        "cost_usd": round(usage.cost_usd, 6),
        "llm_calls": client.calls,
        "baseline_s": baseline_s,
        "wall_time_s": round(time.monotonic() - started, 2),
    }
    (run_dir / "result.json").write_text(json.dumps(result, indent=2))
    return result


def run_pilot(
    bug_ids: list[str],
    seeds: list[int],
    profile: ModelProfile,
    runs_dir: Path | None = None,
    campaign: str = DEFAULT_CAMPAIGN,
    **kwargs,
) -> Path:
    """Run every bug x seed; an ERROR run is re-run once (D-019.7). Writes a summary JSON."""
    runs_dir = runs_dir or campaign_dir(campaign)
    kwargs["campaign"] = campaign
    results = []
    stopped = None
    for seed in seeds:
        for bug_id in bug_ids:
            try:
                result = run_bug(bug_id, profile, seed, runs_dir, **kwargs)
                if result["status"] == "ERROR":
                    print(f"  ERROR ({result['error']}); re-running once", flush=True)
                    results.append(result)  # kept even if the re-run is refused by the cap
                    retry = run_bug(bug_id, profile, seed, runs_dir, **kwargs)
                    retry["rerun_of"] = result["run_id"]
                    result = retry
            except SpendCapReached as e:
                stopped = str(e)
                break
            results.append(result)
            print(
                f"{bug_id} s{seed}: {result['status']} after {result['attempts']} attempt(s), "
                f"{result['tokens']['total']} tokens, ${result['cost_usd']:.4f}, "
                f"{result['wall_time_s']}s",
                flush=True,
            )
        if stopped:
            break
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    summary_path = runs_dir / f"summary-{stamp}-{profile.name}.json"
    counted = [r for r in results if not r["excluded_from_metrics"]]
    summary = {
        "campaign": campaign,
        "campaign_spend_usd": round(total_spend(runs_dir), 6),
        "all_time_spend_usd": round(total_spend(RUNS_DIR), 6),  # reported only (D-021.Q18)
        "profile": profile.name,
        "model": profile.slug,
        "bugs": bug_ids,
        "seeds": seeds,
        "stopped": stopped,
        "runs": len(results),
        "errors": len(results) - len(counted),
        "verified": sum(r["status"] == "VERIFIED" for r in counted),
        "total_cost_usd": round(sum(r["cost_usd"] for r in results), 6),
        "results": results,
    }
    runs_dir.mkdir(parents=True, exist_ok=True)
    summary_path.write_text(json.dumps(summary, indent=2))
    return summary_path
