"""Validate benchmark bugs (spec §8 validity requirements) with the sandbox.

Usage: validate.py [BUG-ID ...]   (default: all bugs in benchmark/bugs/)
       validate.py --app APP        (all bugs of one app)

Correct app (once per app): regression (Vitest + Playwright), every selected
bug's repro test and hidden tests PASS.
Each bug (inject.patch applied): regression PASSES, the repro test FAILS, at
least one hidden test FAILS. A bug with zero hidden tests is invalid (D-011).
Hidden tests must include >= 1 positive case (title starts with "positive:"),
which passes on the correct app and with the bug (D-017).
A bug whose patch changes several files must need all of them fixed (D-021.2):
for each file, the bug with only that file restored still fails a hidden test.
Before any Docker run, every `locations` entry is checked against the patch
(D-023.22).

This is evaluation tooling: it uses Sandbox(mode="evaluation"), the only mode
that may mount benchmark/hidden_tests (read-only, never copied or built into an
image). Repro tests go to the workspace's .repair/repro/<BUG-ID>/, as in a run.
"""

import re
import shutil
import sys
import tempfile
from pathlib import Path

from inject import APPS_DIR, BUGS_DIR, bug_dir, copy_app, inject, load_bug, location_errors
from repair.sandbox import Sandbox, SandboxError, TestRun
from repair.sandbox.workspace import HIDDEN_DIR

POSITIVE_PREFIX = "positive:"  # title prefix of a positive hidden case (D-017)
Check = tuple[str, str, bool, str]  # (variant, check, ok, detail)
# (check name, runner, test dir or None for the app default, expectation)
Expectation = tuple[str, str, Path | None, str]


def add_repro(bug_id: str, workspace: Path) -> Path:
    target = workspace / ".repair" / "repro" / bug_id
    target.mkdir(parents=True)
    shutil.copy(bug_dir(bug_id) / "repro.spec.ts", target / "repro.spec.ts")
    return target


def regression() -> list[Expectation]:
    return [
        ("regression vitest", "vitest", None, "pass"),
        ("regression e2e", "playwright", None, "pass"),
    ]


def positive_check(variant: str, check: str, run: TestRun) -> Check:
    """D-017: >= 1 positive hidden case, passing with and without the bug."""
    positive = [t for t in run.tests if t.title.startswith(POSITIVE_PREFIX)]
    ok = bool(positive) and all(t.status == "passed" for t in positive)
    passed = sum(t.status == "passed" for t in positive)
    detail = f"positive cases {passed}/{len(positive)} passed"
    label = f"{check} positive cases pass"
    print(f"  {'OK  ' if ok else 'FAIL'} {label}: {detail}", flush=True)
    return (variant, label, ok, detail)


def run_variant(name: str, workspace: Path, run_dir: Path, expectations: list[Expectation]):
    checks: list[Check] = []
    print(f"[{name}] building and starting ...", flush=True)
    with Sandbox(workspace, run_dir / name, mode="evaluation", name=f"validate-{name}") as sb:
        try:
            sb.build()
            sb.start()
            times = sb.result.times
            print(
                f"  ({times.cache} cache: install {times.install_s}s, "
                f"build {times.build_s}s, start {times.start_s}s)",
                flush=True,
            )
            for check, runner, test_dir, expect in expectations:
                if runner == "vitest":
                    run: TestRun = sb.run_vitest(check)
                else:
                    run = sb.run_playwright(check, test_dir)
                ok = run.all_pass if expect == "pass" else run.some_fail
                detail = run.summary()
                if "hidden" in check:
                    detail = f"hidden_tests={len(run.tests)} {detail}"
                    ok = ok and len(run.tests) > 0
                label = f"{check} should {expect}"
                checks.append((name, label, ok, detail))
                print(f"  {'OK  ' if ok else 'FAIL'} {label}: {detail}", flush=True)
                if "hidden" in check:
                    checks.append(positive_check(name, check, run))
        except SandboxError as e:
            checks.append((name, "sandbox", False, str(e)))
            print(f"  FAIL sandbox: {e}", flush=True)
    return checks


def location_checks(bug_ids: list[str]) -> list[Check]:
    """D-023.22: every location matches the patch (static, no Docker)."""
    checks: list[Check] = []
    for bug_id in bug_ids:
        errors = location_errors(bug_id)
        detail = "; ".join(errors) or "all locations on changed lines"
        checks.append((bug_id, "locations match the patch", not errors, detail))
        print(f"  {'FAIL' if errors else 'OK  '} [{bug_id}] locations: {detail}", flush=True)
    return checks


def validate(bug_ids: list[str]) -> list[Check]:
    bugs = {bug_id: load_bug(bug_id) for bug_id in bug_ids}
    checks: list[Check] = location_checks(bug_ids)
    with tempfile.TemporaryDirectory(prefix="validate-") as tmp:
        root = Path(tmp)
        for app in sorted({bug["app"] for bug in bugs.values()}):
            workspace = root / "ws" / f"correct-{app}"
            copy_app(app, workspace)
            expectations = regression()
            for bug_id in (b for b in bug_ids if bugs[b]["app"] == app):
                repro = add_repro(bug_id, workspace)
                expectations.append((f"{bug_id} repro", "playwright", repro, "pass"))
                expectations.append((f"{bug_id} hidden", "playwright", HIDDEN_DIR / bug_id, "pass"))
            checks += run_variant(f"correct-{app}", workspace, root / "runs", expectations)

        for bug_id in bug_ids:
            workspace = root / "ws" / bug_id
            inject(bug_id, workspace)
            repro = add_repro(bug_id, workspace)
            checks += run_variant(
                bug_id,
                workspace,
                root / "runs",
                [
                    *regression(),
                    ("repro", "playwright", repro, "fail"),
                    ("hidden", "playwright", HIDDEN_DIR / bug_id, "fail"),
                ],
            )

        for bug_id in bug_ids:
            files = bugs[bug_id]["files"]
            if len(files) < 2:
                continue
            for fixed in files:  # D-021.2: fixing one file alone is not enough
                # Full path, not the base name: two files may both be route.ts.
                name = f"{bug_id}-only-{re.sub(r'[^A-Za-z0-9.]+', '_', fixed)}-fixed"
                workspace = root / "ws" / name
                inject(bug_id, workspace)
                shutil.copy(APPS_DIR / bugs[bug_id]["app"] / fixed, workspace / fixed)
                checks += run_variant(
                    name,
                    workspace,
                    root / "runs",
                    [("hidden", "playwright", HIDDEN_DIR / bug_id, "fail")],
                )
    return checks


def main(argv: list[str]) -> int:
    all_bugs = sorted(p.name for p in BUGS_DIR.iterdir() if (p / "bug.yaml").is_file())
    if argv[:1] == ["--app"]:
        if len(argv) != 2:
            print("usage: validate.py --app APP", file=sys.stderr)
            return 2
        bug_ids = [b for b in all_bugs if load_bug(b)["app"] == argv[1]]
        if not bug_ids:
            print(f"error: no bugs for app {argv[1]!r}", file=sys.stderr)
            return 2
    else:
        bug_ids = argv or all_bugs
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
