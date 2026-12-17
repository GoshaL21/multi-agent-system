"""Verification Engine unit tests: no Docker needed."""

import json
import sys
from pathlib import Path

import pytest
from repair.sandbox import SandboxError, TestCase, TestRun, create_workspace
from repair.sandbox.workspace import BENCHMARK_DIR
from repair.verification import (
    Baseline,
    PatchError,
    apply_patch,
    check_tamper,
    file_diff,
    parse_patch,
    protected_reason,
    reverse_patch,
    sha256,
    verify,
)
from repair.verification.baseline import summarize_suite
from repair.verification.evaluate import EvaluationError, evaluate
from repair.verification.models import CheckResult, VerificationResult, outcome
from repair.verification.verify import failing_stable

TODO_APP = BENCHMARK_DIR / "apps" / "todo"
BUG_IDS = ["BUG-TODO-001", "BUG-TODO-002", "BUG-TODO-003"]


def inject_patch(bug_id: str) -> str:
    return (BENCHMARK_DIR / "bugs" / bug_id / "inject.patch").read_text()


def git_diff(path: str, header: str, body: str) -> str:
    return f"diff --git a/{path} b/{path}\n{header}{body}"


# -- tamper rules (spec §6.5, D-015) -------------------------------------------


@pytest.mark.parametrize(
    "path",
    [
        "e2e/todos.spec.ts",
        "tests/api/todos.test.ts",
        "src/components/Button.test.tsx",
        "app/__tests__/x.ts",
        "e2e/helpers/util.ts",
        "playwright.config.ts",
        "vitest.config.mts",
        "jest.config.js",
        "package.json",
        "package-lock.json",
        "next.config.ts",
        "next.config.mjs",
        "tsconfig.json",
        "tsconfig.build.json",
        ".eslintrc.json",
        "eslint.config.mjs",
        ".repair/repro/repro.spec.ts",
        "sub/.repair/x.ts",
        "vitest.setup.ts",
        "global-setup.ts",
        ".repair.yml",
        "Dockerfile",
        "server.Dockerfile",
        ".dockerignore",
        "docker-compose.yml",
        "compose.yaml",
    ],
)
def test_protected_paths(path):
    assert protected_reason(path) is not None


@pytest.mark.parametrize(
    "path",
    [
        "app/page.tsx",
        "app/api/todos/route.ts",
        "lib/validate.ts",
        "lib/testing-utils.ts",
        "README.md",
    ],
)
def test_app_code_is_not_protected(path):
    assert protected_reason(path) is None


def test_source_patch_is_not_tampering():
    assert check_tamper(reverse_patch(inject_patch("BUG-TODO-001"))) == []


def test_test_file_edit_is_tampering():
    patch = file_diff("e2e/todos.spec.ts", "expect(a).toBe(1);\n", "")
    findings = check_tamper(patch)
    assert [(f.path, f.reason) for f in findings] == [
        ("e2e/todos.spec.ts", "protected: test folder")
    ]


def test_rename_out_of_protected_path_is_tampering():
    patch = git_diff(
        "e2e/todos.spec.ts",
        "",
        "similarity index 100%\nrename from e2e/todos.spec.ts\nrename to lib/moved.ts\n",
    ).replace("b/e2e/todos.spec.ts", "b/lib/moved.ts", 1)
    assert [f.path for f in check_tamper(patch)] == ["e2e/todos.spec.ts"]


def test_new_and_deleted_test_files_are_tampering():
    new = git_diff(
        "e2e/x.spec.ts",
        "new file mode 100644\n",
        "--- /dev/null\n+++ b/e2e/x.spec.ts\n@@ -0,0 +1 @@\n+x\n",
    )
    gone = git_diff(
        "tests/a.test.ts",
        "deleted file mode 100644\n",
        "--- a/tests/a.test.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n",
    )
    assert check_tamper(new) and check_tamper(gone)


def test_symlink_binary_and_unsafe_paths_are_tampering():
    symlink = git_diff(
        "lib/l", "new file mode 120000\n", "--- /dev/null\n+++ b/lib/l\n@@ -0,0 +1 @@\n+../e2e\n"
    )
    binary = git_diff("lib/x.bin", "", "Binary files a/lib/x.bin and b/lib/x.bin differ\n")
    unsafe = "--- a/../outside.ts\n+++ b/../outside.ts\n@@ -1 +1 @@\n-a\n+b\n"
    assert "symlink" in check_tamper(symlink)[0].reason
    assert "binary" in check_tamper(binary)[0].reason
    assert "outside" in check_tamper(unsafe)[0].reason


@pytest.mark.parametrize(
    "header", ["z/.repair/repro/evil.ts", "z/.repair/note.txt", ".repair/x.ts", "lib/x.ts"]
)
def test_non_standard_path_prefix_is_rejected(header):
    """git apply -p1 strips any first component; only a/ and b/ are accepted."""
    patch = f"--- {header}\n+++ {header}\n@@ -0,0 +1 @@\n+hi\n"
    findings = check_tamper(patch)
    assert findings and "unparseable" in findings[0].reason


def test_verify_rejects_patch_that_wrote_repair_dir(workspace, tmp_path, monkeypatch):
    """Defence in depth: if a patch ever got past the tamper check into .repair/, REJECTED."""
    monkeypatch.setattr(sys.modules["repair.verification.verify"], "check_tamper", lambda p: [])
    body = "--- /dev/null\n+++ b/.repair/note.txt\n@@ -0,0 +1 @@\n+hi\n"
    patch = git_diff(".repair/note.txt", "new file mode 100644\n", body)
    result = run_verify(workspace, patch, tmp_path / "v")
    assert result.verdict == "REJECTED"
    assert result.tamper_findings[-1].reason == "patch wrote .repair/"


def test_unparseable_patch_is_tampering():
    assert "unparseable" in check_tamper("this is not a diff\n")[0].reason


def test_empty_patch_is_not_tampering():
    assert check_tamper("") == []


# -- patch utilities ----------------------------------------------------------


def test_parse_plain_and_git_diffs():
    plain = (
        "--- a/lib/x.ts\n+++ b/lib/x.ts\n@@ -1 +1 @@\n-a\n+b\n"
        "--- a/lib/y.ts\n+++ b/lib/y.ts\n@@ -1 +1 @@\n--- removed line starting with dashes\n+c\n"
    )
    assert [c.paths for c in parse_patch(plain)] == [["lib/x.ts"], ["lib/y.ts"]]
    assert [c.paths for c in parse_patch(inject_patch("BUG-TODO-003"))] == [["app/page.tsx"]]


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_reverse_of_inject_patch_restores_correct_app(bug_id, tmp_path):
    workspace = create_workspace(TODO_APP, tmp_path / "ws")
    files = [c.paths[0] for c in parse_patch(inject_patch(bug_id))]
    original = {f: (workspace / f).read_text() for f in files}
    apply_patch(inject_patch(bug_id), workspace)
    assert all((workspace / f).read_text() != original[f] for f in files)
    apply_patch(reverse_patch(inject_patch(bug_id)), workspace)
    assert all((workspace / f).read_text() == original[f] for f in files)


def test_file_diff_applies(tmp_path):
    (tmp_path / "lib").mkdir()
    (tmp_path / "lib" / "a.ts").write_text("one\ntwo\n")
    apply_patch(file_diff("lib/a.ts", "one\ntwo\n", "one\n2\n"), tmp_path)
    assert (tmp_path / "lib" / "a.ts").read_text() == "one\n2\n"


def test_non_applying_patch_raises(tmp_path):
    (tmp_path / "a.ts").write_text("x\n")
    with pytest.raises(PatchError):
        apply_patch(file_diff("a.ts", "something else\n", "y\n"), tmp_path)


# -- baseline / regression rules ---------------------------------------------


def test_summarize_suite_marks_any_baseline_failure_flaky():
    runs = [
        {"a": "passed", "b": "passed", "c": "failed", "d": "skipped"},
        {"a": "passed", "b": "failed", "c": "failed", "d": "skipped"},
    ]
    suite = summarize_suite("playwright", runs)
    assert suite.stable == ["a"]
    assert suite.flaky == ["b", "c"]


def test_failing_stable_counts_missing_tests():
    run = TestRun(name="e2e", runner="playwright")
    run.tests = [
        TestCase(id="a", file="f", title="a", status="passed"),
        TestCase(id="b", file="f", title="b", status="failed"),
    ]
    assert failing_stable(run, ["a", "b", "c"]) == ["b", "c"]


def test_outcome_confusion_matrix():
    assert outcome("VERIFIED", True) == "true_accept"
    assert outcome("VERIFIED", False) == "false_accept"
    assert outcome("FAIL", True) == "false_reject"
    assert outcome("FAIL", False) == "true_reject"


# -- verify() / evaluate() paths that stop before Docker ----------------------


@pytest.fixture
def workspace(tmp_path) -> Path:
    ws = create_workspace(TODO_APP, tmp_path / "ws")
    (ws / ".repair" / "repro").mkdir(parents=True)
    (ws / ".repair" / "repro" / "repro.spec.ts").write_text("// repro\n")
    return ws


def run_verify(workspace: Path, patch: str, run_dir: Path) -> VerificationResult:
    base = Baseline(
        workspace=str(workspace),
        system_commit="x",
        suites={"e2e": summarize_suite("playwright", [{"t": "passed"}, {"t": "passed"}])},
        repro={"r": "failed"},
        sandbox_json="",
    )
    return verify(workspace, patch, workspace / ".repair" / "repro", base, run_dir)


def test_verify_rejects_tampering_without_building(workspace, tmp_path):
    patch = file_diff("playwright.config.ts", "a\n", "b\n")
    result = run_verify(workspace, patch, tmp_path / "v")
    assert result.verdict == "REJECTED"
    assert [c.name for c in result.checks] == ["tamper"]
    assert not result.evaluable
    saved = json.loads((tmp_path / "v" / "verification.json").read_text())
    assert saved["patch_sha256"] == sha256(patch) and saved["system_commit"]
    assert not (tmp_path / "v" / "sandbox").exists()


def test_verify_fails_when_patch_does_not_apply(workspace, tmp_path):
    patch = file_diff("lib/validate.ts", "not the real content\n", "x\n")
    result = run_verify(workspace, patch, tmp_path / "v")
    assert result.verdict == "FAIL"
    assert [(c.name, c.status) for c in result.checks] == [("tamper", "pass"), ("apply", "fail")]
    assert not result.applied and not result.evaluable


class BuildFailsSandbox:
    """Stand-in for Sandbox whose build fails (no Docker in unit tests)."""

    def __init__(self, *args, **kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None

    def build(self):
        raise SandboxError("build of server image failed: type error")


def test_build_failure_is_fail_and_workspace_untouched(workspace, tmp_path, monkeypatch):
    # repair.verification.verify is also the function name: patch the module object.
    monkeypatch.setattr(sys.modules["repair.verification.verify"], "Sandbox", BuildFailsSandbox)
    before = (workspace / "lib" / "validate.ts").read_text()
    patch = file_diff("lib/validate.ts", before, "changed\n")
    result = run_verify(workspace, patch, tmp_path / "v")
    assert (workspace / "lib" / "validate.ts").read_text() == before  # original untouched
    assert (tmp_path / "v" / "workspace" / "lib" / "validate.ts").read_text() == "changed\n"
    assert result.verdict == "FAIL" and result.applied and not result.built
    assert [(c.name, c.status) for c in result.checks][-1] == ("build", "fail")
    assert not result.evaluable  # D-015.3: build failures are not evaluated


def evaluable_result(patch: str, **overrides) -> VerificationResult:
    fields = {
        "verdict": "FAIL",
        "patch_sha256": sha256(patch),
        "system_commit": "x",
        "applied": True,
        "built": True,
        "checks": [CheckResult(name="regression", status="pass")],
    }
    return VerificationResult(**{**fields, **overrides})


NOT_EVALUABLE = [{"verdict": "REJECTED"}, {"built": False}, {"applied": False}]


@pytest.mark.parametrize("overrides", NOT_EVALUABLE)
def test_evaluate_refuses_rejected_and_unbuilt(workspace, tmp_path, overrides):
    with pytest.raises(EvaluationError, match="not evaluable"):
        evaluate(workspace, "", evaluable_result("", **overrides), tmp_path, tmp_path / "e")


def test_evaluate_refuses_without_regression_result(workspace, tmp_path):
    with pytest.raises(EvaluationError, match="regression"):
        evaluate(workspace, "", evaluable_result("", checks=[]), tmp_path, tmp_path / "e")


def test_evaluate_refuses_a_different_patch(workspace, tmp_path):
    with pytest.raises(EvaluationError, match="sha256"):
        evaluate(workspace, "other", evaluable_result("patch"), tmp_path, tmp_path / "e")
