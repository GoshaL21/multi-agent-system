"""M4 repair loop unit tests: fake LLM, fake baseline/verify, no Docker, no network."""

import ast
import json
import re
from pathlib import Path

import pytest
import repair.orchestrator.run as run_mod
import yaml
from fake_llm import FakeLLM, tool_calls
from repair.agents.feedback import feedback
from repair.agents.tools import TOOL_NAMES, WorkspaceTools
from repair.llm import Budget, LLMClient, LLMError, ModelProfile, load_budget, load_model
from repair.llm.client import total_spend
from repair.orchestrator.run import SpendCapReached, run_bug, run_pilot
from repair.sandbox import create_workspace
from repair.sandbox.workspace import BENCHMARK_DIR, HIDDEN_DIR, REPO_ROOT
from repair.verification import (
    Baseline,
    CheckResult,
    TamperFinding,
    VerificationResult,
    apply_patch,
    check_tamper,
    sha256,
)
from repair.verification.baseline import summarize_suite
from repair.verification.models import TestFailure
from repair.verification.patch import parse_patch, workspace_diff

TODO_APP = BENCHMARK_DIR / "apps" / "todo"
PROFILE = ModelProfile(
    name="fake",
    slug="fake/model-1",
    provider={"order": ["fake"], "allow_fallbacks": False},
    params={"temperature": 0.2, "max_tokens": 1000},
)
FIX_002 = (
    "edit_file",
    {
        "path": "lib/http.ts",
        "old_text": '"Todo not found", 500',
        "new_text": '"Todo not found", 404',
    },
)
WRONG_002 = (
    "edit_file",
    {
        "path": "lib/http.ts",
        "old_text": "export function notFound",
        "new_text": "// not found helper\nexport function notFound",
    },
)
EXPLORE = ("search", {"pattern": "notFound"})
SUBMIT = ("submit", {"summary": "done"})


def budget(**overrides) -> Budget:
    return Budget(**{**load_budget().model_dump(), **overrides})


# -- tools ---------------------------------------------------------------------


@pytest.fixture
def tools(tmp_path) -> WorkspaceTools:
    ws = create_workspace(TODO_APP, tmp_path / "ws")
    (ws / ".repair" / "repro").mkdir(parents=True)
    (ws / ".repair" / "repro" / "repro.spec.ts").write_text("// repro\n")
    (ws / "node_modules" / "x").mkdir(parents=True)
    (ws / "node_modules" / "x" / "index.js").write_text("secret\n")
    (tmp_path / "outside.txt").write_text("outside\n")
    (ws / "lib" / "link.ts").symlink_to(tmp_path / "outside.txt")
    return WorkspaceTools(ws)


def test_tool_set_is_fixed():
    # D-019.1: the M7 single-agent baseline must use exactly these tools.
    assert TOOL_NAMES == ["list_files", "read_file", "search", "edit_file", "create_file", "submit"]


@pytest.mark.parametrize(
    "path", ["../outside.txt", "/etc/passwd", "~/x", "lib/link.ts", "node_modules/x/index.js"]
)
def test_tools_stay_inside_the_workspace(tools, path):
    assert tools.call("read_file", {"path": path}).startswith("error:")


def test_tools_hide_node_modules_from_listing_and_search(tools):
    assert "node_modules" not in tools.call("list_files", {"glob": "**/*"})
    assert "secret" not in tools.call("search", {"pattern": "secret"})


def test_tools_read_list_and_search(tools):
    assert "export function notFound" in tools.call("read_file", {"path": "lib/http.ts"})
    assert "lib/http.ts" in tools.call("list_files", {"path": "lib", "glob": "*.ts"})
    assert "lib/http.ts:" in tools.call("search", {"pattern": r"notFound\(", "glob": "**/*.ts"})
    assert "repro" in tools.call("read_file", {"path": ".repair/repro/repro.spec.ts"})


@pytest.mark.parametrize(
    "path",
    ["e2e/todos.spec.ts", "package.json", "playwright.config.ts", ".repair/repro/repro.spec.ts"],
)
def test_tools_refuse_protected_writes(tools, path):
    out = tools.call("edit_file", {"path": path, "old_text": "a", "new_text": "b"})
    assert "protected" in out
    assert tools.changed == set()


@pytest.mark.parametrize("path", ["e2e/new.spec.ts", "lib/x.test.ts", ".repair/repro/b.spec.ts"])
def test_tools_refuse_creating_protected_files(tools, path):
    assert "protected" in tools.call("create_file", {"path": path, "content": "x"})
    assert tools.changed == set()


def test_edit_file_needs_a_unique_match(tools):
    missing = {"path": "lib/http.ts", "old_text": "no such text", "new_text": "x"}
    assert "found 0 times" in tools.call("edit_file", missing)
    repeated = {"path": "lib/http.ts", "old_text": "return", "new_text": "x"}
    assert "exactly once" in tools.call("edit_file", repeated)
    ok = {"path": "lib/http.ts", "old_text": "Todo not found", "new_text": "Missing"}
    assert tools.call("edit_file", ok) == "edited lib/http.ts"
    assert tools.changed == {"lib/http.ts"}


def test_bad_tool_calls_return_errors(tools):
    assert tools.call("shell", {"cmd": "ls"}).startswith("error: unknown tool")
    assert tools.call("read_file", {"nope": 1}).startswith("error: bad arguments")
    assert "exists" in tools.call("create_file", {"path": "lib/http.ts", "content": "x"})


def _imports(path: Path) -> set[str]:
    names = set()
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.ImportFrom):
            names.add(node.module or "")
            names.update(f"{node.module}.{a.name}" for a in node.names)
        elif isinstance(node, ast.Import):
            names.update(a.name for a in node.names)
    return names


def test_agents_cannot_reach_sandbox_or_evaluation():
    """Agents get no sandbox, no evaluate(), no shell/network modules (D-012.1, D-016.2)."""
    banned = re.compile(r"repair\.sandbox|evaluate|subprocess|socket|urllib|httpx|requests|^os$")
    for path in (REPO_ROOT / "backend" / "repair" / "agents").glob("*.py"):
        bad = [name for name in _imports(path) if banned.search(name)]
        assert bad == [], f"{path.name} imports {bad}"


# -- workspace_diff --------------------------------------------------------------


def test_workspace_diff_handles_new_deleted_and_no_newline(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    for d in (a, b):
        (d / "lib").mkdir(parents=True)
    (a / "lib" / "x.ts").write_text("one\ntwo")
    (b / "lib" / "x.ts").write_text("one\n2")
    (b / "lib" / "new.ts").write_text("new\n")
    (a / "lib" / "gone.ts").write_text("bye\n")
    (a / "lib" / "same.ts").write_text("s\n")
    (b / "lib" / "same.ts").write_text("s\n")
    patch = workspace_diff(a, b, ["lib/x.ts", "lib/new.ts", "lib/gone.ts", "lib/same.ts"])
    assert check_tamper(patch) == []
    assert [c.paths for c in parse_patch(patch)] == [["lib/gone.ts"], ["lib/new.ts"], ["lib/x.ts"]]
    apply_patch(patch, a)
    assert sorted(p.name for p in (a / "lib").iterdir()) == ["new.ts", "same.ts", "x.ts"]
    assert (a / "lib" / "x.ts").read_text() == "one\n2"


# -- LLM client ------------------------------------------------------------------


def _log(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines()]


def test_client_retries_api_errors_without_counting_tokens(tmp_path):
    fake = FakeLLM([[{"role": "assistant", "content": "hi"}]], errors=2)
    sleeps = []
    client = LLMClient(
        PROFILE, tmp_path / "llm.jsonl", "run-1", transport=fake, seed=3, sleep=sleeps.append
    )
    messages = [{"role": "system", "content": "s"}, {"role": "user", "content": "u"}]
    response = client.chat(messages, [], role="fix", attempt=1)
    assert response.message["content"] == "hi"
    log = _log(tmp_path / "llm.jsonl")
    assert [e["status"] for e in log] == ["retry", "retry", "ok"]
    assert [e["total_tokens"] for e in log] == [0, 0, 1100]
    assert client.usage.total_tokens == 1100 and len(sleeps) == 2
    for key in ("run_id", "role", "model", "attempt", "latency_s", "cost_usd", "cached_tokens"):
        assert key in log[-1]
    request = fake.requests[-1]
    assert request["model"] == "fake/model-1" and request["seed"] == 3
    assert request["extra_body"]["provider"] == {"order": ["fake"], "allow_fallbacks": False}
    assert request["extra_body"]["usage"] == {"include": True}


def test_client_gives_up_after_retries(tmp_path):
    fake = FakeLLM([[]], errors="always")
    client = LLMClient(
        PROFILE, tmp_path / "llm.jsonl", "run-1", transport=fake, sleep=lambda s: None
    )
    with pytest.raises(LLMError, match="after 5 retries"):
        client.chat([], [], role="fix", attempt=1)
    assert len(_log(tmp_path / "llm.jsonl")) == 6


def test_model_profiles_pin_slug_and_provider():
    for name in yaml.safe_load((REPO_ROOT / "config" / "models.yaml").read_text()):
        profile = load_model(name)
        assert "/" in profile.slug
        assert profile.provider["allow_fallbacks"] is False and profile.provider["order"]
    with pytest.raises(ValueError):
        load_model("no-such-profile")


# -- feedback ----------------------------------------------------------------------


def test_feedback_contains_visible_failures():
    result = VerificationResult(
        verdict="FAIL",
        patch_sha256="x",
        system_commit="c",
        applied=True,
        built=True,
        checks=[CheckResult(name="repro", status="fail")],
        failures=[
            TestFailure(
                suite="repro",
                id="repro.spec.ts > PATCH returns 404",
                message="Expected: 404\nReceived: 500",
            )
        ],
        server_log_tail=["GET /api/todos 200"],
    )
    text = feedback(result, "diff --git a/lib/http.ts b/lib/http.ts\n")
    assert "Received: 500" in text and "repro.spec.ts > PATCH returns 404" in text
    assert "GET /api/todos 200" in text and "diff --git a/lib/http.ts" in text


def test_feedback_for_build_failure_and_tampering():
    build = VerificationResult(
        verdict="FAIL",
        patch_sha256="x",
        system_commit="c",
        applied=True,
        checks=[CheckResult(name="build", status="fail")],
        build_log_tail="Type error: x is not assignable",
    )
    assert "Type error: x is not assignable" in feedback(build, "p")
    finding = TamperFinding(path="e2e/a.spec.ts", reason="protected: test folder")
    tamper = VerificationResult(
        verdict="REJECTED", patch_sha256="x", system_commit="c", tamper_findings=[finding]
    )
    assert "e2e/a.spec.ts: protected: test folder" in feedback(tamper, "p")


# -- graph + runner with fakes ---------------------------------------------------


def fake_baseline(workspace, repro_dir, run_dir):
    run_dir.mkdir(parents=True, exist_ok=True)
    return Baseline(
        workspace=str(workspace),
        system_commit="c",
        repro={"r": "failed"},
        suites={"e2e": summarize_suite("playwright", [{"t": "passed"}] * 2)},
        sandbox_json="",
    )


def fake_verify(workspace, patch, repro_dir, baseline, run_dir):
    """VERIFIED iff the patch makes notFound() return 404 (BUG-TODO-002)."""
    run_dir.mkdir(parents=True, exist_ok=True)
    ok = '+  return jsonError("Todo not found", 404);' in patch
    failure = TestFailure(
        suite="repro", id="repro.spec.ts > PATCH 404", message="Expected: 404\nReceived: 500"
    )
    return VerificationResult(
        verdict="VERIFIED" if ok else "FAIL",
        patch_sha256=sha256(patch),
        system_commit="c",
        applied=True,
        built=True,
        checks=[CheckResult(name="repro", status="pass" if ok else "fail")],
        failures=[] if ok else [failure],
    )


def run(tmp_path, fake, bug="BUG-TODO-002", **budget_overrides):
    return run_bug(
        bug,
        PROFILE,
        seed=0,
        runs_dir=tmp_path / "runs",
        budget=budget(**budget_overrides),
        transport=fake,
        verify_fn=fake_verify,
        baseline_fn=fake_baseline,
    )


def first_prompts(fake: FakeLLM) -> list[str]:
    return [r["messages"][1]["content"] for r in fake.requests if len(r["messages"]) == 2]


def test_fix_on_first_attempt_is_verified(tmp_path):
    fake = FakeLLM([[tool_calls(EXPLORE), tool_calls(FIX_002), tool_calls(SUBMIT)]])
    result = run(tmp_path, fake)
    assert result["status"] == "VERIFIED" and result["attempts"] == 1
    assert result["final_patch_sha256"] and result["llm_calls"] == 3
    assert result["tokens"]["total"] == 3300 and result["cost_usd"] == pytest.approx(0.003)
    run_dir = tmp_path / "runs" / result["run_id"]
    for name in (
        "config.json",
        "result.json",
        "state.json",
        "llm_calls.jsonl",
        "input/symptom_report.txt",
        "input/repro/repro.spec.ts",
        "baseline/baseline.json",
        "attempts/1/patch.diff",
        "attempts/1/transcript.json",
        "attempts/1/feedback.md",
    ):
        assert (run_dir / name).is_file(), name
    assert not (run_dir / "attempts" / "1" / "scratch").exists()
    config = json.loads((run_dir / "config.json").read_text())
    assert config["model"]["slug"] == "fake/model-1"
    assert config["request"]["extra_body"]["provider"]["allow_fallbacks"] is False
    assert config["request"]["temperature"] == 0.2 and "best-effort" in config["seed_note"]
    assert config["budget"]["max_attempts"] == 3
    patch = (run_dir / "attempts" / "1" / "patch.diff").read_text()
    assert patch.startswith("diff --git a/lib/http.ts b/lib/http.ts")


def test_wrong_fix_retries_with_feedback_then_stops(tmp_path):
    fake = FakeLLM([[tool_calls(WRONG_002), tool_calls(SUBMIT)]])
    result = run(tmp_path, fake)
    assert result["status"] == "FAILED" and result["attempts"] == 3
    assert [a["verdict"] for a in result["attempt_log"]] == ["FAIL"] * 3
    prompts = first_prompts(fake)
    assert len(prompts) == 3
    assert "Received: 500" not in prompts[0]
    assert "Received: 500" in prompts[1] and "// not found helper" in prompts[1]


def test_retry_starts_from_the_unpatched_code(tmp_path):
    # The same edit succeeds in every attempt only if the previous edit is gone.
    fake = FakeLLM([[tool_calls(WRONG_002), tool_calls(SUBMIT)]])
    result = run(tmp_path, fake)
    assert all(a["changed_files"] == ["lib/http.ts"] for a in result["attempt_log"])
    transcript = tmp_path / "runs" / result["run_id"] / "attempts" / "3" / "transcript.json"
    assert "edited lib/http.ts" in transcript.read_text()


def test_too_many_changed_files_is_rejected_and_counts(tmp_path):
    creates = [
        ("create_file", {"path": f"lib/extra{i}.ts", "content": "export {};\n"}) for i in range(2)
    ]
    fake = FakeLLM(
        [
            [tool_calls(FIX_002, *creates), tool_calls(SUBMIT)],
            [tool_calls(FIX_002), tool_calls(SUBMIT)],
        ]
    )
    result = run(tmp_path, fake, max_changed_files=2)
    assert [a["verdict"] for a in result["attempt_log"]] == ["REJECTED", "VERIFIED"]
    assert result["attempt_log"][0]["failed_checks"] == ["changed_files"]
    assert "at most 2 are allowed" in first_prompts(fake)[1]


def test_no_change_is_fail_without_verification(tmp_path):
    fake = FakeLLM([[{"role": "assistant", "content": "I cannot find the bug."}]])
    result = run(tmp_path, fake, max_attempts=1)
    assert result["status"] == "FAILED"
    assert result["attempt_log"][0]["stop_reason"] == "no_tool_call"
    assert result["attempt_log"][0]["failed_checks"] == ["apply"]


def test_token_budget_stops_the_run(tmp_path):
    fake = FakeLLM([[tool_calls(EXPLORE)]])  # explores forever
    result = run(tmp_path, fake, max_tokens=5000)
    assert result["status"] == "BUDGET_EXHAUSTED"
    assert result["attempt_log"][0]["stop_reason"] == "token_budget"
    assert result["tokens"]["total"] == 5500  # stops after the call that crossed the limit


def test_token_budget_with_a_patch_still_verifies_then_fails(tmp_path):
    # D-021.Q19: the attempt reached verify() and failed -> FAILED, not BUDGET_EXHAUSTED.
    fake = FakeLLM([[tool_calls(WRONG_002), tool_calls(EXPLORE)]])  # edits, then explores
    result = run(tmp_path, fake, max_tokens=3000)
    assert result["attempt_log"][0]["stop_reason"] == "token_budget"
    assert result["attempt_log"][0]["verdict"] == "FAIL"
    assert result["status"] == "FAILED" and result["attempts"] == 1


def test_time_budget_is_checked_before_each_llm_call(tmp_path):
    fake = FakeLLM([[tool_calls(EXPLORE)]])
    result = run(tmp_path, fake, max_wall_time_s=0)  # already used up after the baseline
    log = result["attempt_log"][0]
    assert result["llm_calls"] == 0 and log["stop_reason"] == "time_budget"
    assert result["status"] == "BUDGET_EXHAUSTED" and log["verify_skipped"] == "time_budget"


def test_time_budget_is_checked_before_verify(tmp_path, monkeypatch):
    calls = []

    def slow_verify(*args):
        calls.append(1)
        return fake_verify(*args)

    # The agent produces a patch, but the wall time is already used up before verify().
    monkeypatch.setattr("repair.orchestrator.graph.time_left", lambda ctx: 0.0)
    fake = FakeLLM([[tool_calls(FIX_002), tool_calls(SUBMIT)]])
    result = run_bug(
        "BUG-TODO-002",
        PROFILE,
        runs_dir=tmp_path / "runs",
        budget=budget(),
        transport=fake,
        verify_fn=slow_verify,
        baseline_fn=fake_baseline,
    )
    assert calls == []
    assert result["status"] == "BUDGET_EXHAUSTED" and result["attempts"] == 1
    assert result["attempt_log"][0]["verify_skipped"] == "time_budget"


def test_tool_call_limit_per_attempt(tmp_path):
    fake = FakeLLM([[tool_calls(EXPLORE)]])
    result = run(tmp_path, fake, max_tool_calls_per_attempt=4, max_attempts=1)
    assert result["attempt_log"][0]["stop_reason"] == "max_tool_calls"
    assert result["attempt_log"][0]["tool_calls"] == 4


def test_llm_outage_is_error_and_excluded(tmp_path, monkeypatch):
    monkeypatch.setattr("repair.llm.client.BACKOFF_S", [0, 0])
    result = run(tmp_path, FakeLLM([[]], errors="always"))
    assert result["status"] == "ERROR" and result["excluded_from_metrics"]
    assert "LLMError" in result["error"]


def test_pilot_reruns_an_error_run_once(tmp_path, monkeypatch):
    monkeypatch.setattr("repair.llm.client.BACKOFF_S", [0])
    summary_path = run_pilot(
        ["BUG-TODO-002"],
        [0],
        PROFILE,
        runs_dir=tmp_path / "runs",
        budget=budget(),
        transport=FakeLLM([[]], errors="always"),
        verify_fn=fake_verify,
        baseline_fn=fake_baseline,
    )
    summary = json.loads(summary_path.read_text())
    assert summary["runs"] == 2 and summary["errors"] == 2 and summary["verified"] == 0
    assert summary["results"][1]["rerun_of"] == summary["results"][0]["run_id"]


def test_pilot_keeps_an_error_run_when_its_rerun_hits_the_cap(tmp_path, monkeypatch):
    monkeypatch.setattr("repair.llm.client.BACKOFF_S", [0])
    real_run_bug = run_mod.run_bug
    calls = []

    def run_bug_then_cap(*args, **kwargs):
        calls.append(1)
        if len(calls) > 1:
            raise SpendCapReached("cap reached")
        return real_run_bug(*args, **kwargs)

    monkeypatch.setattr(run_mod, "run_bug", run_bug_then_cap)
    summary_path = run_pilot(
        ["BUG-TODO-002"],
        [0],
        PROFILE,
        runs_dir=tmp_path / "runs",
        budget=budget(),
        transport=FakeLLM([[]], errors="always"),
        verify_fn=fake_verify,
        baseline_fn=fake_baseline,
    )
    summary = json.loads(summary_path.read_text())
    assert summary["stopped"] == "cap reached"
    assert summary["runs"] == 1 and summary["results"][0]["status"] == "ERROR"


def test_spend_cap_refuses_new_runs(tmp_path):
    old = tmp_path / "runs" / "old-run"
    old.mkdir(parents=True)
    lines = [json.dumps({"cost_usd": 12.5}), json.dumps({"cost_usd": 7.5})]
    (old / "llm_calls.jsonl").write_text("\n".join(lines) + "\n")
    assert total_spend(tmp_path / "runs") == 20.0
    with pytest.raises(SpendCapReached):
        run(tmp_path, FakeLLM([[]]))
    assert sorted(p.name for p in (tmp_path / "runs").iterdir()) == ["old-run"]


def test_spend_cap_is_per_campaign(tmp_path):
    # Spend of another campaign does not count against this one (D-021.Q18).
    other = tmp_path / "runs" / "other-campaign" / "old-run"
    other.mkdir(parents=True)
    (other / "llm_calls.jsonl").write_text(json.dumps({"cost_usd": 50.0}) + "\n")
    pilot = tmp_path / "runs" / "pilot"
    result = run_bug(
        "BUG-TODO-002",
        PROFILE,
        runs_dir=pilot,
        budget=budget(campaign_caps_usd={"pilot": 20, "other-campaign": 60}),
        transport=FakeLLM([[tool_calls(FIX_002), tool_calls(SUBMIT)]]),
        verify_fn=fake_verify,
        baseline_fn=fake_baseline,
    )
    assert result["status"] == "VERIFIED"
    assert total_spend(tmp_path / "runs") == pytest.approx(50.0 + result["cost_usd"])
    config = json.loads((pilot / result["run_id"] / "config.json").read_text())
    assert config["campaign"] == "pilot" and config["campaign_spent_before_usd"] == 0


def test_campaign_without_a_cap_is_refused(tmp_path):
    with pytest.raises(ValueError, match="no spend cap"):
        run_bug(
            "BUG-TODO-002",
            PROFILE,
            runs_dir=tmp_path / "runs" / "m7",
            budget=budget(),
            transport=FakeLLM([[]]),
            campaign="m7",
        )
    assert not (tmp_path / "runs" / "m7").exists()


def test_pilot_summary_reports_campaign_and_all_time_spend(tmp_path, monkeypatch):
    monkeypatch.setattr("repair.orchestrator.run.RUNS_DIR", tmp_path / "runs")
    other = tmp_path / "runs" / "other" / "old-run"
    other.mkdir(parents=True)
    (other / "llm_calls.jsonl").write_text(json.dumps({"cost_usd": 1.5}) + "\n")
    summary_path = run_pilot(
        ["BUG-TODO-002"],
        [0],
        PROFILE,
        budget=budget(),
        transport=FakeLLM([[tool_calls(FIX_002), tool_calls(SUBMIT)]]),
        verify_fn=fake_verify,
        baseline_fn=fake_baseline,
    )
    assert summary_path.parent == tmp_path / "runs" / "pilot"
    summary = json.loads(summary_path.read_text())
    assert summary["campaign"] == "pilot"
    assert summary["campaign_spend_usd"] == pytest.approx(0.002)
    assert summary["all_time_spend_usd"] == pytest.approx(1.502)


@pytest.mark.parametrize("bug_id", ["BUG-TODO-001", "BUG-TODO-002", "BUG-TODO-003"])
def test_no_ground_truth_reaches_the_model(tmp_path, bug_id):
    """Canary: only symptom_report (+ repro test, feedback) is ever sent to the LLM."""
    fake = FakeLLM([[tool_calls(EXPLORE), tool_calls(WRONG_002), tool_calls(SUBMIT)]])
    run(tmp_path, fake, bug=bug_id)
    sent = fake.sent_text()
    bug = yaml.safe_load((BENCHMARK_DIR / "bugs" / bug_id / "bug.yaml").read_text())
    assert json.dumps(bug["symptom_report"].strip())[1:-1] in sent
    secrets = [
        bug_id,
        bug["mutation_operator"],
        bug["description"].strip(),
        bug["expected_behavior"].strip(),
        "line_range",
        "locations",
        "shape",
        bug["shape"],
        "hidden_tests",
        "inject.patch",
    ]
    secrets += re.findall(r'test\("([^"]+)"', (HIDDEN_DIR / bug_id / "hidden.spec.ts").read_text())
    for secret in secrets:
        assert json.dumps(secret)[1:-1] not in sent, secret
