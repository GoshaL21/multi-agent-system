"""M4 repair loop with the real baseline/verify (Docker) and a scripted fake LLM."""

import json

import pytest
from fake_llm import FakeLLM, tool_calls
from repair.llm import Budget, ModelProfile, load_budget
from repair.orchestrator.run import run_bug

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


def test_reference_fix_is_verified_on_first_attempt(tmp_path):
    fix = (
        "edit_file",
        {
            "path": "lib/http.ts",
            "old_text": '"Todo not found", 500',
            "new_text": '"Todo not found", 404',
        },
    )
    fake = FakeLLM(
        [[tool_calls(("read_file", {"path": "lib/http.ts"})), tool_calls(fix), tool_calls(SUBMIT)]]
    )
    result = run_bug("BUG-TODO-002", PROFILE, runs_dir=tmp_path, budget=budget(), transport=fake)
    assert result["status"] == "VERIFIED", result
    assert result["attempts"] == 1
    verification = tmp_path / result["run_id"] / "attempts" / "1" / "verification"
    assert json.loads((verification / "verification.json").read_text())["verdict"] == "VERIFIED"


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
