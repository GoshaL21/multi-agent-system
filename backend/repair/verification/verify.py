"""verify(): the deterministic Verification Engine (spec §6). No LLM, no hidden tests.

Agent-facing code may call verify() only. It always uses an agent-mode sandbox;
hidden tests are evaluated separately by evaluate() (evaluation mode, D-015.3).
"""

import shutil
from pathlib import Path

from repair.sandbox import ForbiddenContentError, Sandbox, SandboxError, TestRun, create_workspace

from .common import run_suite, system_commit
from .models import Baseline, CheckResult, TamperFinding, TestFailure, VerificationResult
from .patch import PatchError, apply_patch, parse_patch, sha256
from .tamper import check_tamper


def failing_stable(run: TestRun, stable: list[str]) -> list[str]:
    """Stable baseline tests that did not pass in this run (missing counts as failing)."""
    passed = {t.id for t in run.tests if t.status == "passed"}
    return [t for t in stable if t not in passed]


BUILD_LOG_TAIL = 80
SERVER_LOG_TAIL = 50


def failures(suite: str, run: TestRun, ids: list[str]) -> list[TestFailure]:
    """Failing tests among ids (missing tests are reported as not run)."""
    by_id = {t.id: t for t in run.tests}
    out = []
    for test_id in ids:
        test = by_id.get(test_id)
        if test is None:
            out.append(TestFailure(suite=suite, id=test_id, message="test did not run"))
        elif test.status != "passed":
            out.append(TestFailure(suite=suite, id=test_id, message=test.error or test.status))
    return out


def build_log_tail(sandbox_dir: Path, error: str) -> str:
    """Tail of the build log that failed (or the error itself if there is none)."""
    for service in ("server", "tests"):
        log = sandbox_dir / f"build-{service}.log"
        if log.is_file() and "ERROR" in log.read_text():
            return "\n".join(log.read_text().splitlines()[-BUILD_LOG_TAIL:])
    return error[-4000:]


def _finish(result: VerificationResult, run_dir: Path) -> VerificationResult:
    ran = [c for c in result.checks if c.status != "skipped"]
    if result.verdict != "REJECTED":
        result.verdict = "VERIFIED" if ran and all(c.status == "pass" for c in ran) else "FAIL"
    (run_dir / "verification.json").write_text(result.model_dump_json(indent=2))
    return result


def verify(
    workspace: Path, patch: str, repro_dir: Path, baseline: Baseline, run_dir: Path
) -> VerificationResult:
    """Decide VERIFIED / FAIL / REJECTED for `patch` against the unpatched `workspace`.

    The workspace is never modified: the patch is applied to a fresh copy under
    run_dir. repro_dir holds the frozen repro tests (normally workspace/.repair/repro).
    """
    run_dir.mkdir(parents=True, exist_ok=True)
    result = VerificationResult(
        verdict="FAIL", patch_sha256=sha256(patch), system_commit=system_commit()
    )
    result.flaky_excluded = sorted(t for s in baseline.suites.values() for t in s.flaky)
    checks = result.checks

    # 1. Tamper check (static). Any finding -> REJECTED, nothing is built or run.
    result.tamper_findings = check_tamper(patch)
    if not result.tamper_findings:
        result.changed_files = sorted({p for c in parse_patch(patch) for p in c.paths})
    if result.tamper_findings:
        result.verdict = "REJECTED"
        detail = "; ".join(f"{f.path}: {f.reason}" for f in result.tamper_findings)
        checks.append(CheckResult(name="tamper", status="fail", detail=detail))
        return _finish(result, run_dir)
    checks.append(CheckResult(name="tamper", status="pass"))

    # 2. Apply to a fresh copy; add the frozen repro tests (.repair/ is protected).
    copy = create_workspace(workspace, run_dir / "workspace")
    try:
        apply_patch(patch, copy)
    except PatchError as e:
        checks.append(CheckResult(name="apply", status="fail", detail=str(e)))
        return _finish(result, run_dir)
    result.applied = True
    checks.append(CheckResult(name="apply", status="pass"))
    if (copy / ".repair").exists():  # second line of defence behind the tamper check
        result.verdict = "REJECTED"
        result.tamper_findings.append(TamperFinding(path=".repair", reason="patch wrote .repair/"))
        return _finish(result, run_dir)
    repro_copy = copy / ".repair" / "repro"
    shutil.copytree(repro_dir, repro_copy)

    with Sandbox(copy, run_dir / "sandbox", name="verify") as sb:
        result.sandbox_json = str(run_dir / "sandbox" / "sandbox.json")
        # 3. Build (and start).
        try:
            sb.build()
            sb.start()
        except ForbiddenContentError as e:
            result.verdict = "REJECTED"
            result.tamper_findings.append(TamperFinding(path="", reason=f"forbidden content: {e}"))
            checks.append(CheckResult(name="build", status="fail", detail=str(e)))
            return _finish(result, run_dir)
        except SandboxError as e:
            checks.append(CheckResult(name="build", status="fail", detail=str(e)[:2000]))
            result.build_log_tail = build_log_tail(run_dir / "sandbox", str(e))
            return _finish(result, run_dir)
        result.built = True
        checks.append(CheckResult(name="build", status="pass"))

        try:
            # 4. Repro tests must now pass.
            repro = sb.run_playwright("repro", repro_copy)
            result.failures += failures("repro", repro, [t.id for t in repro.tests])
            if repro.load_errors:
                result.failures.append(
                    TestFailure(suite="repro", id="(load)", message="; ".join(repro.load_errors))
                )
            checks.append(
                CheckResult(
                    name="repro",
                    status="pass" if repro.all_pass else "fail",
                    detail=repro.summary(),
                )
            )

            # 5. Regression: stable baseline tests must pass; a new failure is re-run once.
            for suite, base in baseline.suites.items():
                first = run_suite(sb, suite, f"{suite}")
                failing = failing_stable(first, base.stable)
                if failing:
                    rerun = run_suite(sb, suite, f"{suite}-rerun")
                    still = set(failing_stable(rerun, base.stable))
                    result.regressions += [t for t in failing if t in still]
                    result.failures += failures(suite, rerun, [t for t in failing if t in still])
                    result.recovered_on_rerun += [t for t in failing if t not in still]
            detail = (
                f"regressions={result.regressions}"
                if result.regressions
                else f"recovered_on_rerun={result.recovered_on_rerun}"
                if result.recovered_on_rerun
                else "all stable baseline tests pass"
            )
            status = "fail" if result.regressions else "pass"
            checks.append(CheckResult(name="regression", status=status, detail=detail))
        except SandboxError as e:
            checks.append(CheckResult(name="regression", status="fail", detail=str(e)))

    result.server_log_tail = sb.result.server_log[-SERVER_LOG_TAIL:]
    # 6. Impact tests: placeholder until M6 (does not affect the verdict).
    checks.append(CheckResult(name="impact", status="skipped", detail="placeholder (M6)"))
    result.times = {
        "build_s": sb.result.times.build_s,
        "install_s": sb.result.times.install_s,
        "start_s": sb.result.times.start_s,
        **{f"test_{k}_s": v for k, v in sb.result.times.test_s.items()},
    }
    return _finish(result, run_dir)
