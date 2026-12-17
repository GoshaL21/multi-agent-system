"""Small helpers shared by baseline, verify and evaluate."""

import subprocess
from pathlib import Path

from repair.sandbox import Sandbox, TestRun
from repair.sandbox.workspace import REPO_ROOT


def system_commit() -> str:
    """Git commit of this system (with '+dirty' if the working tree has changes)."""

    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=REPO_ROOT, capture_output=True, text=True
        ).stdout.strip()

    commit = git("rev-parse", "HEAD") or "unknown"
    return commit + ("+dirty" if git("status", "--porcelain") else "")


def has_vitest(workspace: Path) -> bool:
    return any(workspace.glob("vitest.config.*"))


def run_suite(sb: Sandbox, suite: str, name: str) -> TestRun:
    """suite: "unit" (Vitest) or "e2e" (Playwright, app default test dir)."""
    return sb.run_vitest(name) if suite == "unit" else sb.run_playwright(name)


def statuses(run: TestRun) -> dict[str, str]:
    return {t.id: t.status for t in run.tests}
