"""Run an app's own test suites in the sandbox and print a summary.

Usage: python -m repair.sandbox <app-dir> [--run-dir DIR] [--allow-scripts]

The app is copied into a fresh workspace (the original is never touched), built
from the sandbox templates, started on the internal network, and its Vitest and
Playwright suites are run. The full result is written to <run-dir>/sandbox.json.
"""

import argparse
import sys
import tempfile
from pathlib import Path

from .sandbox import Sandbox, SandboxError
from .workspace import create_workspace


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="python -m repair.sandbox")
    parser.add_argument("app_dir", type=Path)
    parser.add_argument("--run-dir", type=Path, help="default: a new temp directory")
    parser.add_argument(
        "--allow-scripts", action="store_true", help="npm ci without --ignore-scripts"
    )
    args = parser.parse_args(argv)

    run_dir = args.run_dir or Path(tempfile.mkdtemp(prefix="sandbox-run-"))
    workspace = create_workspace(args.app_dir, run_dir / "workspace")
    sandbox = Sandbox(
        workspace,
        run_dir / "sandbox",
        name=args.app_dir.name,
        ignore_scripts=not args.allow_scripts,
    )
    with sandbox as sb:
        try:
            sb.build()
            sb.start()
            if list(workspace.glob("vitest.config.*")):
                sb.run_vitest("unit")
            sb.run_playwright("e2e")
        except SandboxError as e:
            print(f"sandbox error: {e}", file=sys.stderr)
    result = sb.result
    print(f"times: {result.times.model_dump()}")
    for run in result.runs:
        print(f"{run.name} ({run.runner}): {run.summary()}")
    print(f"http 5xx: {len(result.http_5xx)}, browser errors: {len(result.browser_errors)}")
    print(f"result: {run_dir / 'sandbox' / 'sandbox.json'}")
    ok = result.error is None and all(r.all_pass for r in result.runs) and result.runs
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
