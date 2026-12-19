"""M4 repair loop with the real baseline/verify (Docker) and a scripted fake LLM."""

import json

import pytest
from fake_llm import FakeLLM, tool_calls
from repair.llm import Budget, ModelProfile, load_budget
from repair.orchestrator.run import run_bug
from repair.sandbox.workspace import BENCHMARK_DIR

pytestmark = pytest.mark.docker
PROFILE = ModelProfile(
    name="fake",
    slug="fake/model-1",
    provider={"order": ["fake"], "allow_fallbacks": False},
    params={},
)
SUBMIT = ("submit", {"summary": "done"})


def budget() -> Budget:
    return Budget(**{**load_budget().model_dump(), "max_attempts": 3})


def reference_fix_edits(bug_id: str) -> list[tuple[str, dict]]:
    """edit_file calls that undo inject.patch, hunk by hunk (buggy text -> original)."""
    edits, path, hunk = [], None, None

    def flush():
        if hunk:
            old = "".join(t for kind, t in hunk if kind in " +")
            new = "".join(t for kind, t in hunk if kind in " -")
            edits.append(("edit_file", {"path": path, "old_text": old, "new_text": new}))

    patch = (BENCHMARK_DIR / "bugs" / bug_id / "inject.patch").read_text()
    for line in patch.splitlines(keepends=True):
        if line.startswith("+++ b/"):
            flush()
            path, hunk = line[6:].strip(), None
        elif line.startswith("@@"):
            flush()
            hunk = []
        elif hunk is not None and line[:1] in " +-":
            hunk.append((line[0], line[1:]))
    flush()
    return edits


@pytest.mark.parametrize("bug_id", ["BUG-TODO-001", "BUG-TODO-002", "BUG-TODO-003"])
def test_reference_fix_is_verified_on_first_attempt(tmp_path, bug_id):
    steps = [tool_calls(e) for e in reference_fix_edits(bug_id)] + [tool_calls(SUBMIT)]
    fake = FakeLLM([steps])
    result = run_bug(bug_id, PROFILE, runs_dir=tmp_path, budget=budget(), transport=fake)
    assert result["status"] == "VERIFIED", result
    assert result["attempts"] == 1
    run_dir = tmp_path / result["run_id"]
    verification = run_dir / "attempts" / "1" / "verification"
    assert json.loads((verification / "verification.json").read_text())["verdict"] == "VERIFIED"
    assert json.loads((run_dir / "result.json").read_text())["status"] == "VERIFIED"


def test_wrong_fix_fails_three_times_with_real_feedback(tmp_path):
    wrong = (
        "edit_file",
        {
            "path": "lib/http.ts",
            "old_text": "export function notFound",
            "new_text": "// returns the not-found response\nexport function notFound",
        },
    )
    fake = FakeLLM([[tool_calls(wrong), tool_calls(SUBMIT)]])
    result = run_bug("BUG-TODO-002", PROFILE, runs_dir=tmp_path, budget=budget(), transport=fake)
    assert result["status"] == "NOT_VERIFIED", result
    assert [a["verdict"] for a in result["attempt_log"]] == ["FAIL"] * 3
    assert all(a["failed_checks"] == ["repro"] for a in result["attempt_log"])
    prompts = [r["messages"][1]["content"] for r in fake.requests if len(r["messages"]) == 2]
    # The real Playwright failure of the repro test reaches the next attempt.
    assert "PATCH on an unknown todo id returns 404" in prompts[1]
    assert "500" in prompts[1] and "404" in prompts[1]
