"""Baseline run of the unpatched workspace (spec §6: suites run twice, repro must fail)."""

from pathlib import Path

from repair.sandbox import Sandbox, SandboxError

from .common import has_vitest, run_suite, statuses, system_commit
from .models import Baseline, SuiteBaseline

BASELINE_RUNS = 2


def summarize_suite(runner: str, per_run: list[dict[str, str]]) -> SuiteBaseline:
    """stable = passed in every run; flaky = failed in at least one run (spec §6).

    "Flaky" includes tests that fail in every baseline run: they are excluded from
    the regression rule and reported, like tests that fail intermittently.
    """
    ids = sorted(set().union(*per_run))
    stable = [t for t in ids if all(r.get(t) == "passed" for r in per_run)]
    flaky = [t for t in ids if t not in stable and any(r.get(t) != "skipped" for r in per_run)]
    return SuiteBaseline(runner=runner, runs=per_run, stable=stable, flaky=flaky)


class BaselineError(Exception):
    """The workspace can't serve as a baseline (doesn't build, broken suite, repro passes)."""


def baseline(workspace: Path, repro_dir: Path, run_dir: Path) -> Baseline:
    """Build the unpatched workspace once, run each suite twice and the repro tests once."""
    suites = ["unit", "e2e"] if has_vitest(workspace) else ["e2e"]
    runs: dict[str, list] = {suite: [] for suite in suites}
    with Sandbox(workspace, run_dir, name="baseline") as sb:
        try:
            sb.build()
            sb.start()
            for i in range(1, BASELINE_RUNS + 1):
                for suite in suites:
                    runs[suite].append(run_suite(sb, suite, f"{suite}-{i}"))
            repro = sb.run_playwright("repro", repro_dir)
        except SandboxError as e:
            raise BaselineError(f"baseline sandbox failed: {e}") from e

    result: dict[str, SuiteBaseline] = {}
    for suite, suite_runs in runs.items():
        for run in suite_runs:
            if run.load_errors or not run.tests:
                raise BaselineError(f"{run.name}: suite did not run: {run.load_errors}")
        runner = "vitest" if suite == "unit" else "playwright"
        result[suite] = summarize_suite(runner, [statuses(run) for run in suite_runs])

    if repro.load_errors or not repro.some_fail:
        raise BaselineError(f"repro tests must fail on the unpatched code: {repro.summary()}")
    return Baseline(
        workspace=str(workspace),
        system_commit=system_commit(),
        suites=result,
        repro=statuses(repro),
        sandbox_json=str(run_dir / "sandbox.json"),
    )
