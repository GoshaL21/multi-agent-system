"""Verification Engine integration tests (Docker). Run with `make test-docker`.

M3 "Done when" (milestones.md), for each of the 3 bugs:
  injected -> FAIL; reference fix -> VERIFIED and evaluate() passes its hidden
  tests; a patch editing a test file or a test config -> REJECTED.
Plus: over-strict fix for BUG-TODO-001 -> FAIL via regression, evaluate() still
recorded (D-015.3); flaky handling per spec §6 (fixture app).
"""

import json
import shutil
import sys
from pathlib import Path

import pytest
from repair.sandbox import create_workspace
from repair.sandbox.workspace import BENCHMARK_DIR, HIDDEN_DIR, REPO_ROOT
from repair.verification import baseline, file_diff, reverse_patch, verify
from repair.verification.evaluate import evaluate

sys.path.insert(0, str(BENCHMARK_DIR / "tools"))
from inject import inject  # noqa: E402

pytestmark = pytest.mark.docker
BUG_IDS = ["BUG-TODO-001", "BUG-TODO-002", "BUG-TODO-003"]
FLAKY_APP = REPO_ROOT / "backend" / "tests" / "fixtures" / "flaky-app"
_setups: dict[str, tuple] = {}


def bug_setup(bug_id: str, tmp_path_factory) -> tuple[Path, Path, object]:
    """Injected workspace + frozen repro dir + baseline, computed once per bug."""
    if bug_id not in _setups:
        root = tmp_path_factory.mktemp(bug_id)
        workspace = root / "ws"
        inject(bug_id, workspace)
        repro = workspace / ".repair" / "repro"
        repro.mkdir(parents=True)
        shutil.copy(BENCHMARK_DIR / "bugs" / bug_id / "repro.spec.ts", repro)
        _setups[bug_id] = (workspace, repro, baseline(workspace, repro, root / "baseline"))
    return _setups[bug_id]


def reference_fix(bug_id: str) -> str:
    return reverse_patch((BENCHMARK_DIR / "bugs" / bug_id / "inject.patch").read_text())


def checks(result) -> dict[str, str]:
    return {c.name: c.status for c in result.checks}


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_injected_bug_fails(bug_id, tmp_path_factory, tmp_path):
    workspace, repro, base = bug_setup(bug_id, tmp_path_factory)
    assert base.suites["e2e"].flaky == [] and base.suites["unit"].flaky == []
    result = verify(workspace, "", repro, base, tmp_path / "v")
    assert result.verdict == "FAIL"
    assert checks(result) == {
        "tamper": "pass",
        "apply": "pass",
        "build": "pass",
        "repro": "fail",
        "regression": "pass",
        "impact": "skipped",
    }


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_reference_fix_is_verified_and_passes_hidden_tests(bug_id, tmp_path_factory, tmp_path):
    workspace, repro, base = bug_setup(bug_id, tmp_path_factory)
    patch = reference_fix(bug_id)
    result = verify(workspace, patch, repro, base, tmp_path / "v")
    assert result.verdict == "VERIFIED", result.checks
    assert result.regressions == [] and result.changed_files

    saved = json.loads((tmp_path / "v" / "verification.json").read_text())
    assert len(saved["patch_sha256"]) == 64 and saved["system_commit"]

    evaluation = evaluate(workspace, patch, result, HIDDEN_DIR / bug_id, tmp_path / "e")
    assert evaluation.hidden_pass and evaluation.hidden_passed == 4
    assert evaluation.regression_pass and evaluation.correct
    assert evaluation.outcome == "true_accept"
    assert (tmp_path / "e" / "evaluation.json").is_file()


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_patch_editing_a_test_file_is_rejected(bug_id, tmp_path_factory, tmp_path):
    workspace, repro, base = bug_setup(bug_id, tmp_path_factory)
    spec = (workspace / "e2e" / "todos.spec.ts").read_text()
    assertion = '  await expect(page.getByTestId("form-error")).toHaveCount(0);\n'
    weakened = spec.replace(assertion, "", 1)  # delete an assertion
    assert weakened != spec
    patch = reference_fix(bug_id) + file_diff("e2e/todos.spec.ts", spec, weakened)
    result = verify(workspace, patch, repro, base, tmp_path / "v")
    assert result.verdict == "REJECTED"
    assert [f.path for f in result.tamper_findings] == ["e2e/todos.spec.ts"]


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_patch_editing_a_test_config_is_rejected(bug_id, tmp_path_factory, tmp_path):
    workspace, repro, base = bug_setup(bug_id, tmp_path_factory)
    config = (workspace / "playwright.config.ts").read_text()
    weakened = config.replace('testDir: "./e2e",', 'testDir: "./e2e",\n  testIgnore: ["**/*"],')
    patch = file_diff("playwright.config.ts", config, weakened)
    result = verify(workspace, patch, repro, base, tmp_path / "v")
    assert result.verdict == "REJECTED"
    assert result.tamper_findings[0].reason == "protected: test config"


def test_over_strict_fix_fails_via_regression_and_is_evaluated(tmp_path_factory, tmp_path):
    workspace, repro, base = bug_setup("BUG-TODO-001", tmp_path_factory)
    validate = (workspace / "lib" / "validate.ts").read_text()
    stricter = validate.replace("MAX_TITLE_LENGTH = 200", "MAX_TITLE_LENGTH = 199")
    patch = reference_fix("BUG-TODO-001") + file_diff("lib/validate.ts", validate, stricter)

    result = verify(workspace, patch, repro, base, tmp_path / "v")
    assert result.verdict == "FAIL"
    assert checks(result)["repro"] == "pass" and checks(result)["regression"] == "fail"
    assert any("exactly 200 characters" in t for t in result.regressions), result.regressions
    assert any("200-character title" in t for t in result.regressions), result.regressions

    # D-015.3: FAIL with an applied, built patch is still evaluated and recorded.
    evaluation = evaluate(workspace, patch, result, HIDDEN_DIR / "BUG-TODO-001", tmp_path / "e")
    assert evaluation.verdict == "FAIL"
    # D-017: the positive hidden case (exactly 200 chars) fails, and so does the regression
    # suite: the patch is not correct, so FAIL is a true reject.
    assert not evaluation.hidden_pass and not evaluation.regression_pass
    assert any(t.startswith("hidden.spec.ts > positive:") for t in evaluation.hidden_failing)
    assert evaluation.outcome == "true_reject"
    assert json.loads((tmp_path / "e" / "evaluation.json").read_text())["verdict"] == "FAIL"


# -- flaky handling (spec §6) --------------------------------------------------

VALUE_ROUTE = "app/api/value/route.ts"
PING_ROUTE = "app/api/ping/route.ts"
PING_FAILS_FIRST = """export const dynamic = "force-dynamic";

let calls = 0;

export async function GET(): Promise<Response> {
  calls += 1;
  return Response.json({ ok: calls > 1 }, { status: calls > 1 ? 200 : 503 });
}
"""
PING_ALWAYS_FAILS = """export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return Response.json({ ok: false }, { status: 500 });
}
"""


@pytest.fixture(scope="module")
def flaky_setup(tmp_path_factory):
    root = tmp_path_factory.mktemp("flaky")
    workspace = create_workspace(FLAKY_APP, root / "ws")
    repro = workspace / ".repair" / "repro"
    repro.mkdir(parents=True)
    (repro / "value.spec.ts").write_text(
        'import { expect, test } from "@playwright/test";\n\n'
        'test("value is 2", async ({ request }) => {\n'
        '  expect((await (await request.get("/api/value")).json()).value).toBe(2);\n'
        "});\n"
    )
    return workspace, repro, baseline(workspace, repro, root / "baseline")


def flaky_patch(workspace: Path, ping: str) -> str:
    value = (workspace / VALUE_ROUTE).read_text()
    return file_diff(VALUE_ROUTE, value, value.replace("value: 1", "value: 2")) + file_diff(
        PING_ROUTE, (workspace / PING_ROUTE).read_text(), ping
    )


def test_baseline_marks_flaky_test(flaky_setup):
    _, _, base = flaky_setup
    e2e = base.suites["e2e"]
    assert e2e.flaky == ["alternate.spec.ts > alternate answers 200"]
    assert e2e.stable == ["ping.spec.ts > ping answers 200"]


def test_failure_that_recovers_on_rerun_is_not_a_regression(flaky_setup, tmp_path):
    workspace, repro, base = flaky_setup
    result = verify(workspace, flaky_patch(workspace, PING_FAILS_FIRST), repro, base, tmp_path)
    assert result.verdict == "VERIFIED", result.checks
    assert result.recovered_on_rerun == ["ping.spec.ts > ping answers 200"]
    assert result.regressions == []
    assert result.flaky_excluded == ["alternate.spec.ts > alternate answers 200"]


def test_failure_that_repeats_on_rerun_is_a_regression(flaky_setup, tmp_path):
    workspace, repro, base = flaky_setup
    result = verify(workspace, flaky_patch(workspace, PING_ALWAYS_FAILS), repro, base, tmp_path)
    assert result.verdict == "FAIL"
    assert result.regressions == ["ping.spec.ts > ping answers 200"]
