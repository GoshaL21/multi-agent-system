"""Verification and evaluation results (spec §6, D-015)."""

from typing import Literal

from pydantic import BaseModel, Field

Verdict = Literal["VERIFIED", "FAIL", "REJECTED"]
CheckStatus = Literal["pass", "fail", "skipped"]
Outcome = Literal["true_accept", "false_accept", "false_reject", "true_reject"]


class TamperFinding(BaseModel):
    path: str
    reason: str


class SuiteBaseline(BaseModel):
    runner: Literal["playwright", "vitest"]
    runs: list[dict[str, str]]  # per baseline run: test id -> status
    stable: list[str]  # passed in every baseline run
    flaky: list[str]  # failed in at least one baseline run (excluded, reported)


class Baseline(BaseModel):
    """Behaviour of the unpatched workspace (spec §6: run twice before any patch)."""

    workspace: str
    system_commit: str
    suites: dict[str, SuiteBaseline]  # "unit" (Vitest), "e2e" (Playwright)
    repro: dict[str, str]  # repro test id -> status (must contain failures)
    sandbox_json: str


class TestFailure(BaseModel):
    """A failing visible test (repro or regression) with its error message, for feedback."""

    __test__ = False
    suite: str  # "repro", "unit", "e2e"
    id: str
    message: str = ""


class CheckResult(BaseModel):
    name: Literal["changed_files", "tamper", "apply", "build", "repro", "regression", "impact"]
    status: CheckStatus
    detail: str = ""


class VerificationResult(BaseModel):
    verdict: Verdict
    patch_sha256: str
    system_commit: str
    changed_files: list[str] = Field(default_factory=list)
    checks: list[CheckResult] = Field(default_factory=list)
    tamper_findings: list[TamperFinding] = Field(default_factory=list)
    regressions: list[str] = Field(default_factory=list)  # failed twice after the patch
    recovered_on_rerun: list[str] = Field(default_factory=list)  # failed once, passed on rerun
    flaky_excluded: list[str] = Field(default_factory=list)  # from the baseline
    failures: list[TestFailure] = Field(default_factory=list)  # repro + regression failures
    build_log_tail: str = ""  # last lines of the failing image build
    server_log_tail: list[str] = Field(default_factory=list)
    applied: bool = False
    built: bool = False
    times: dict[str, float] = Field(default_factory=dict)
    sandbox_json: str | None = None

    @property
    def evaluable(self) -> bool:
        """D-015.3: evaluate VERIFIED and FAIL verdicts whose patch applied and built."""
        return self.verdict != "REJECTED" and self.applied and self.built


class EvaluationResult(BaseModel):
    """Hidden-test outcome of one patch, stored next to its verdict (RQ3/RQ4)."""

    verdict: Verdict
    patch_sha256: str
    system_commit: str
    hidden_passed: int
    hidden_failed: int
    hidden_pass: bool
    hidden_failing: list[str] = Field(default_factory=list)
    regression_pass: bool  # from verify()'s regression check (flaky rule applied)
    correct: bool  # ground truth (spec §6, D-017): hidden_pass and regression_pass
    outcome: Outcome
    sandbox_json: str


def outcome(verdict: Verdict, correct: bool) -> Outcome:
    """RQ4 confusion matrix: the verdict against ground-truth correctness."""
    if verdict == "VERIFIED":
        return "true_accept" if correct else "false_accept"
    return "false_reject" if correct else "true_reject"
