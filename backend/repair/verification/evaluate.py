"""evaluate(): hidden-test evaluation of a patch (D-015.3). EVALUATION ONLY.

Never reachable from agents: it uses Sandbox(mode="evaluation") to mount
benchmark/hidden_tests read-only. Its result is stored next to the verdict but
never feeds back into verify() or the repair loop.
"""

from pathlib import Path

from repair.sandbox import Sandbox, SandboxError, create_workspace

from .common import system_commit
from .models import EvaluationResult, VerificationResult, outcome
from .patch import apply_patch, sha256


class EvaluationError(Exception):
    pass


def evaluate(
    workspace: Path,
    patch: str,
    verification: VerificationResult,
    hidden_dir: Path,
    run_dir: Path,
) -> EvaluationResult:
    """Run the hidden tests against workspace + patch. Writes run_dir/evaluation.json.

    Ground truth (spec §6, D-017): correct = hidden tests pass AND the regression
    suite passes. The regression part is verify()'s regression check (real test
    execution with the flaky rule), not re-run here (D-018).
    """
    if not verification.evaluable:
        raise EvaluationError(
            f"not evaluable: verdict={verification.verdict}, applied={verification.applied}, "
            f"built={verification.built} (REJECTED and build failures are not evaluated)"
        )
    if sha256(patch) != verification.patch_sha256:
        raise EvaluationError("patch does not match the verified patch (sha256 differs)")
    regression = [c for c in verification.checks if c.name == "regression"]
    if not regression or regression[0].status == "skipped":
        raise EvaluationError("verify() did not measure the regression suite")
    regression_pass = regression[0].status == "pass"
    run_dir.mkdir(parents=True, exist_ok=True)
    copy = create_workspace(workspace, run_dir / "workspace")
    apply_patch(patch, copy)
    with Sandbox(copy, run_dir / "sandbox", mode="evaluation", name="evaluate") as sb:
        try:
            sb.build()
            sb.start()
            hidden = sb.run_playwright("hidden", hidden_dir)
        except SandboxError as e:
            raise EvaluationError(f"evaluation sandbox failed: {e}") from e
    if hidden.load_errors or not hidden.tests:
        raise EvaluationError(f"hidden tests did not run: {hidden.load_errors}")
    hidden_pass = hidden.all_pass
    result = EvaluationResult(
        verdict=verification.verdict,
        patch_sha256=verification.patch_sha256,
        system_commit=system_commit(),
        hidden_passed=hidden.passed,
        hidden_failed=hidden.failed,
        hidden_pass=hidden_pass,
        hidden_failing=[t.id for t in hidden.tests if t.status != "passed"],
        regression_pass=regression_pass,
        correct=hidden_pass and regression_pass,
        outcome=outcome(verification.verdict, hidden_pass and regression_pass),
        sandbox_json=str(run_dir / "sandbox" / "sandbox.json"),
    )
    (run_dir / "evaluation.json").write_text(result.model_dump_json(indent=2))
    return result
