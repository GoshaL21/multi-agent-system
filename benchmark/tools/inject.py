"""Create a buggy copy of a benchmark app.

Usage: inject.py <BUG-ID> <workdir>

Copies benchmark/apps/<app> (app taken from the bug's bug.yaml) into <workdir>
and applies the bug's inject.patch there. The original app is never modified.
"""

import sys
from pathlib import Path

import yaml
from repair.sandbox import create_workspace
from repair.verification.patch import PatchError
from repair.verification.patch import apply_patch as apply_text

BENCHMARK_DIR = Path(__file__).resolve().parents[1]
APPS_DIR = BENCHMARK_DIR / "apps"
BUGS_DIR = BENCHMARK_DIR / "bugs"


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
    create_workspace(src, workdir)


def apply_patch(patch: Path, workdir: Path) -> None:
    """Apply a patch file to workdir (one implementation: repair.verification.patch)."""
    try:
        apply_text(patch.read_text(), workdir)
    except PatchError as e:
        raise RuntimeError(f"{patch}: {e}") from e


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
