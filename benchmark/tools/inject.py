"""Create a buggy copy of a benchmark app.

Usage: inject.py <BUG-ID> <workdir>

Copies benchmark/apps/<app> (app taken from the bug's bug.yaml) into <workdir>
and applies the bug's inject.patch there. The original app is never modified.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

import yaml

BENCHMARK_DIR = Path(__file__).resolve().parents[1]
APPS_DIR = BENCHMARK_DIR / "apps"
BUGS_DIR = BENCHMARK_DIR / "bugs"

# Build/install output that must not be copied into a workspace.
COPY_IGNORE = shutil.ignore_patterns(
    "node_modules", ".next", "next-env.d.ts", "*.tsbuildinfo", "test-results", "playwright-report"
)


def bug_dir(bug_id: str) -> Path:
    path = BUGS_DIR / bug_id
    if not (path / "bug.yaml").is_file():
        raise ValueError(f"unknown bug: {bug_id} (no {path / 'bug.yaml'})")
    return path


def load_bug(bug_id: str) -> dict:
    with open(bug_dir(bug_id) / "bug.yaml") as f:
        return yaml.safe_load(f)


def copy_app(app: str, workdir: Path) -> None:
    """Copy a correct benchmark app into an empty or non-existent workdir."""
    src = APPS_DIR / app
    if not src.is_dir():
        raise ValueError(f"unknown app: {app}")
    if workdir.exists() and any(workdir.iterdir()):
        raise ValueError(f"workdir is not empty: {workdir}")
    shutil.copytree(src, workdir, ignore=COPY_IGNORE, dirs_exist_ok=True)


def apply_patch(patch: Path, workdir: Path) -> None:
    """Apply a unified diff (a/ b/ prefixes) to workdir."""
    # Stop git from finding an enclosing repository: inside one, `git apply`
    # resolves paths against that repository's root instead of the cwd.
    env = {**os.environ, "GIT_CEILING_DIRECTORIES": str(workdir.resolve().parent)}
    for args in (["--check"], []):
        result = subprocess.run(
            ["git", "apply", *args, str(patch.resolve())],
            cwd=workdir,
            env=env,
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(f"git apply {patch} failed: {result.stderr.strip()}")


def inject(bug_id: str, workdir: Path) -> dict:
    """Copy the bug's app into workdir and apply its patch. Returns bug.yaml."""
    bug = load_bug(bug_id)
    copy_app(bug["app"], workdir)
    apply_patch(bug_dir(bug_id) / "inject.patch", workdir)
    return bug


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    bug_id, workdir = argv[0], Path(argv[1])
    try:
        bug = inject(bug_id, workdir)
    except (ValueError, RuntimeError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    print(f"{bug_id}: injected into {workdir} ({', '.join(bug['files'])})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
