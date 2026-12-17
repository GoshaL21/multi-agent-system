"""Validate benchmark bugs by running real tests in Docker.

Usage: validate.py [BUG-ID ...]   (default: all bugs in benchmark/bugs/)

Correct app (once per app, with every selected bug's extra tests added):
  regression (Vitest + Playwright), each repro test and each hidden suite PASS.
Each bug (app copy with inject.patch applied, plus that bug's extra tests):
  regression PASSES (the bug is latent for the existing suite),
  repro test FAILS, hidden tests FAIL (at least one failing test, no load errors).

Repro and hidden tests are copied into the temporary copy under .validate/ and
run via the app's PW_TEST_DIR hook. Exit code 0 only if every check holds.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from inject import BENCHMARK_DIR, BUGS_DIR, bug_dir, copy_app, inject, load_bug

HIDDEN_DIR = BENCHMARK_DIR / "hidden_tests"
BUILD_TIMEOUT = 900
RUN_TIMEOUT = 600


@dataclass
class TestRun:
    passed: int = 0
    failed: int = 0
    errors: list[str] = field(default_factory=list)  # load/config errors, not assertions
    failed_tests: list[str] = field(default_factory=list)

    @property
    def all_pass(self) -> bool:
        return not self.errors and self.failed == 0 and self.passed > 0

    @property
    def some_fail(self) -> bool:
        return not self.errors and self.failed > 0

    def summary(self) -> str:
        text = f"passed={self.passed} failed={self.failed}"
        if self.errors:
            text += f" errors={self.errors[:2]}"
        if self.failed_tests:
            text += f" failing={self.failed_tests[:5]}"
        return text


def _json_from(stdout: str) -> dict:
    # Runners may print text before or after the report: decode the first object.
    start = stdout.find("{")
    if start < 0:
        raise ValueError("no JSON in test runner output")
    data, _ = json.JSONDecoder().raw_decode(stdout, start)
    return data


def parse_playwright_json(stdout: str) -> TestRun:
    try:
        data = _json_from(stdout)
    except ValueError as e:
        return TestRun(errors=[f"unparseable Playwright output: {e}"])
    stats = data.get("stats", {})
    run = TestRun(
        passed=stats.get("expected", 0),
        failed=stats.get("unexpected", 0) + stats.get("flaky", 0),
        errors=[e.get("message", "").splitlines()[0] for e in data.get("errors", [])],
    )

    def walk(suite: dict) -> None:
        for spec in suite.get("specs", []):
            if not spec.get("ok", True):
                run.failed_tests.append(spec.get("title", "?"))
        for child in suite.get("suites", []):
            walk(child)

    for suite in data.get("suites", []):
        walk(suite)
    return run


def parse_vitest_json(stdout: str) -> TestRun:
    try:
        data = _json_from(stdout)
    except ValueError as e:
        return TestRun(errors=[f"unparseable Vitest output: {e}"])
    run = TestRun(passed=data.get("numPassedTests", 0), failed=data.get("numFailedTests", 0))
    for result in data.get("testResults", []):
        if result.get("status") == "failed" and not result.get("assertionResults"):
            run.errors.append((result.get("message") or "suite failed to load").splitlines()[0])
        for assertion in result.get("assertionResults", []):
            if assertion.get("status") == "failed":
                run.failed_tests.append(assertion.get("fullName", "?"))
    return run


class Stack:
    """One docker compose project for one app copy."""

    def __init__(self, name: str, workdir: Path):
        self.project = f"validate-{name.lower()}-{os.getpid()}"
        self.workdir = workdir

    def compose(self, *args: str, timeout: int = RUN_TIMEOUT) -> subprocess.CompletedProcess:
        cmd = ["docker", "compose", "-p", self.project, "--profile", "tests", *args]
        return subprocess.run(
            cmd, cwd=self.workdir, capture_output=True, text=True, timeout=timeout
        )

    def up(self) -> None:
        for args in (["build"], ["up", "-d", "--wait", "server"]):
            result = self.compose(*args, timeout=BUILD_TIMEOUT)
            if result.returncode != 0:
                tail = "\n".join(result.stderr.splitlines()[-20:])
                raise RuntimeError(f"docker compose {' '.join(args)} failed:\n{tail}")

    def vitest(self) -> TestRun:
        result = self.compose(
            "run",
            "--rm",
            "-T",
            "--no-deps",
            "tests",
            "npx",
            "vitest",
            "run",
            "--reporter=json",
            "--outputFile=/dev/stdout",
        )
        return parse_vitest_json(result.stdout)

    def playwright(self, test_dir: str | None = None) -> TestRun:
        env = ["-e", f"PW_TEST_DIR={test_dir}"] if test_dir else []
        result = self.compose(
            "run", "--rm", "-T", *env, "tests", "npx", "playwright", "test", "--reporter=json"
        )
        return parse_playwright_json(result.stdout)

    def down(self) -> None:
        self.compose("down", "-v", "--remove-orphans", "--rmi", "local")


def add_extra_tests(bug_id: str, workdir: Path) -> None:
    """Copy the bug's repro test and hidden tests into workdir/.validate/."""
    repro = workdir / ".validate" / "repro" / bug_id
    repro.mkdir(parents=True)
    shutil.copy(bug_dir(bug_id) / "repro.spec.ts", repro / "repro.spec.ts")
    shutil.copytree(HIDDEN_DIR / bug_id, workdir / ".validate" / "hidden" / bug_id)


def repro_dir(bug_id: str) -> str:
    return f"./.validate/repro/{bug_id}"


def hidden_dir(bug_id: str) -> str:
    return f"./.validate/hidden/{bug_id}"


Check = tuple[str, str, bool, str]  # (variant, check, ok, detail)
Expectation = tuple[str, str | None, str]  # (check, "vitest" or Playwright test dir, pass|fail)

REGRESSION: list[Expectation] = [
    ("regression vitest", "vitest", "pass"),
    ("regression e2e", None, "pass"),
]


def run_variant(name: str, workdir: Path, expectations: list[Expectation]) -> list[Check]:
    """Start the stack and run each (check name, test dir or 'vitest', expectation)."""
    stack = Stack(name, workdir)
    checks: list[Check] = []
    print(f"[{name}] building and starting ...", flush=True)
    try:
        stack.up()
        for check, target, expect in expectations:
            run = stack.vitest() if target == "vitest" else stack.playwright(target)
            ok = run.all_pass if expect == "pass" else run.some_fail
            label = f"{check} should {expect}"
            checks.append((name, label, ok, run.summary()))
            print(f"  {'OK  ' if ok else 'FAIL'} {label}: {run.summary()}", flush=True)
    except (RuntimeError, subprocess.TimeoutExpired) as e:
        checks.append((name, "stack", False, str(e)))
        print(f"  FAIL stack: {e}", flush=True)
    finally:
        stack.down()
    return checks


def validate(bug_ids: list[str]) -> list[Check]:
    bugs = {bug_id: load_bug(bug_id) for bug_id in bug_ids}
    checks: list[Check] = []
    with tempfile.TemporaryDirectory(prefix="validate-") as tmp:
        root = Path(tmp)
        for app in sorted({bug["app"] for bug in bugs.values()}):
            app_bugs = [b for b in bug_ids if bugs[b]["app"] == app]
            workdir = root / f"correct-{app}"
            copy_app(app, workdir)
            expectations = list(REGRESSION)
            for bug_id in app_bugs:
                add_extra_tests(bug_id, workdir)
                expectations.append((f"{bug_id} repro", repro_dir(bug_id), "pass"))
                expectations.append((f"{bug_id} hidden", hidden_dir(bug_id), "pass"))
            checks += run_variant(f"correct-{app}", workdir, expectations)

        for bug_id in bug_ids:
            workdir = root / bug_id
            inject(bug_id, workdir)
            add_extra_tests(bug_id, workdir)
            checks += run_variant(
                bug_id,
                workdir,
                [
                    *REGRESSION,
                    ("repro", repro_dir(bug_id), "fail"),
                    ("hidden", hidden_dir(bug_id), "fail"),
                ],
            )
    return checks


def main(argv: list[str]) -> int:
    bug_ids = argv or sorted(p.name for p in BUGS_DIR.iterdir() if (p / "bug.yaml").is_file())
    try:
        for bug_id in bug_ids:
            bug_dir(bug_id)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    checks = validate(bug_ids)
    failed = [c for c in checks if not c[2]]
    print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed for {', '.join(bug_ids)}")
    for variant, check, _, detail in failed:
        print(f"  FAIL [{variant}] {check}: {detail}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
