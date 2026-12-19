"""Minimal repair loop as a LangGraph state graph (M4): fix -> verify -> decide.

The graph only sees the symptom report and the frozen repro tests; it calls
verify() (agent-mode sandbox) and never evaluate(). Retries start from the
unpatched workspace with feedback from the previous verification.
"""

import json
import shutil
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from repair.agents.feedback import feedback
from repair.agents.fix_agent import run_attempt
from repair.agents.tools import WorkspaceTools
from repair.llm import Budget, LLMClient
from repair.sandbox import create_workspace
from repair.verification import Baseline, CheckResult, VerificationResult, parse_patch, sha256
from repair.verification.common import system_commit
from repair.verification.patch import workspace_diff

VerifyFn = Callable[[Path, str, Path, Baseline, Path], VerificationResult]


@dataclass
class Context:
    """Fixed inputs of one run (not part of the graph state)."""

    run_dir: Path
    workspace: Path  # unpatched (buggy) workspace with .repair/repro/
    repro_dir: Path
    symptom_report: str
    baseline: Baseline
    budget: Budget
    client: LLMClient
    verify_fn: VerifyFn
    started: float


class State(TypedDict):
    attempt: int
    tokens: int
    feedback: str | None
    patch: str
    verdict: str | None
    attempts: list[dict]
    status: str | None


def _repro_tests(repro_dir: Path, workspace: Path) -> dict[str, str]:
    return {
        p.relative_to(workspace).as_posix(): p.read_text()
        for p in sorted(repro_dir.rglob("*"))
        if p.is_file()
    }


def _shortcut_result(patch: str, check: CheckResult, verdict: str, run_dir: Path):
    """Verdict decided before verify() (no change, too many files): same JSON shape."""
    run_dir.mkdir(parents=True, exist_ok=True)
    result = VerificationResult(
        verdict=verdict,
        patch_sha256=sha256(patch),
        system_commit=system_commit(),
        checks=[check],
    )
    (run_dir / "verification.json").write_text(result.model_dump_json(indent=2))
    return result


BUDGET_STOPS = ("token_budget", "time_budget")


def time_left(ctx: Context) -> float:
    return ctx.started + ctx.budget.max_wall_time_s - time.monotonic()


def build_graph(ctx: Context):
    def fix(state: State) -> dict:
        attempt = state["attempt"] + 1
        attempt_dir = ctx.run_dir / "attempts" / str(attempt)
        scratch = create_workspace(ctx.workspace, attempt_dir / "scratch")
        shutil.copytree(ctx.repro_dir, scratch / ".repair" / "repro")
        tools = WorkspaceTools(scratch)
        outcome = run_attempt(
            ctx.client,
            tools,
            ctx.symptom_report,
            _repro_tests(ctx.repro_dir, ctx.workspace),
            state["feedback"],
            attempt=attempt,
            max_tool_calls=ctx.budget.max_tool_calls_per_attempt,
            tokens_left=ctx.budget.max_tokens - state["tokens"],
            deadline=ctx.started + ctx.budget.max_wall_time_s,
        )
        patch = workspace_diff(ctx.workspace, scratch, outcome.changed)
        shutil.rmtree(scratch)
        (attempt_dir / "patch.diff").write_text(patch)
        (attempt_dir / "transcript.json").write_text(json.dumps(outcome.messages, indent=2))
        record = {
            "attempt": attempt,
            "stop_reason": outcome.stop_reason,
            "summary": outcome.summary,
            "tool_calls": outcome.tool_calls,
            "tokens": outcome.tokens,
        }
        return {
            "attempt": attempt,
            "tokens": state["tokens"] + outcome.tokens,
            "patch": patch,
            "attempts": [*state["attempts"], record],
        }

    def verify_node(state: State) -> dict:
        attempt, patch = state["attempt"], state["patch"]
        out_dir = ctx.run_dir / "attempts" / str(attempt) / "verification"
        changed = sorted({p for c in parse_patch(patch) for p in c.paths}) if patch else []
        limit = ctx.budget.max_changed_files
        budget_stop = state["attempts"][-1]["stop_reason"] in BUDGET_STOPS
        if time_left(ctx) <= 0 or (budget_stop and not changed):
            # D-021.Q19: the budget ran out before verify() could run.
            reason = "time_budget" if time_left(ctx) <= 0 else state["attempts"][-1]["stop_reason"]
            record = {**state["attempts"][-1], "verdict": None, "verify_skipped": reason}
            return {"verdict": None, "attempts": [*state["attempts"][:-1], record]}
        if not changed:
            check = CheckResult(name="apply", status="fail", detail="empty patch: no file changed")
            result = _shortcut_result(patch, check, "FAIL", out_dir)
        elif len(changed) > limit:  # D-019.6: counts as an attempt
            detail = (
                f"the patch changes {len(changed)} files ({', '.join(changed)}); "
                f"at most {limit} are allowed. Make a smaller, focused fix."
            )
            check = CheckResult(name="changed_files", status="fail", detail=detail)
            result = _shortcut_result(patch, check, "REJECTED", out_dir)
        else:
            result = ctx.verify_fn(ctx.workspace, patch, ctx.repro_dir, ctx.baseline, out_dir)
        text = feedback(result, patch)
        (ctx.run_dir / "attempts" / str(attempt) / "feedback.md").write_text(text + "\n")
        record = {
            **state["attempts"][-1],
            "verdict": result.verdict,
            "changed_files": changed,
            "patch_sha256": result.patch_sha256,
            "failed_checks": [c.name for c in result.checks if c.status == "fail"],
        }
        return {
            "verdict": result.verdict,
            "feedback": text,
            "attempts": [*state["attempts"][:-1], record],
        }

    def decide(state: State) -> dict:
        """Status by stop reason (D-021.Q19): VERIFIED; BUDGET_EXHAUSTED if the budget ran
        out before verify() could run; FAILED if the last attempt was verified and failed
        and no further attempt is possible (attempts, tokens or time used up)."""
        budget = ctx.budget
        if state["verdict"] == "VERIFIED":
            return {"status": "VERIFIED"}
        if state["attempts"][-1].get("verify_skipped"):
            return {"status": "BUDGET_EXHAUSTED"}
        if (
            state["attempt"] >= budget.max_attempts
            or state["tokens"] >= budget.max_tokens
            or time_left(ctx) <= 0
        ):
            return {"status": "FAILED"}
        return {"status": None}

    graph = StateGraph(State)
    graph.add_node("fix", fix)
    graph.add_node("verify", verify_node)
    graph.add_node("decide", decide)
    graph.add_edge(START, "fix")
    graph.add_edge("fix", "verify")
    graph.add_edge("verify", "decide")
    graph.add_conditional_edges("decide", lambda s: END if s["status"] else "fix")
    return graph.compile()


def initial_state() -> State:
    return State(
        attempt=0, tokens=0, feedback=None, patch="", verdict=None, attempts=[], status=None
    )
