"""Run workspaces and the forbidden-content guarantee (spec §7, D-010, D-012).

Agent workspaces, and the images built from them, must never contain hidden
tests or benchmark ground truth (bug.yaml, inject.patch). check_clean() is run
before every image build; check_mount() before every extra test-dir mount.
"""

import hashlib
import shutil
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
BENCHMARK_DIR = REPO_ROOT / "benchmark"
HIDDEN_DIR = BENCHMARK_DIR / "hidden_tests"
BUGS_DIR = BENCHMARK_DIR / "bugs"

# Never copied into a workspace (install/build output, run state).
COPY_IGNORE = shutil.ignore_patterns(
    "node_modules",
    ".next",
    "next-env.d.ts",
    "*.tsbuildinfo",
    "test-results",
    "playwright-report",
    ".vitest",
    ".repair",
)
# Not scanned by check_clean (large, generated).
SCAN_SKIP_DIRS = {"node_modules", ".next", ".git"}
FORBIDDEN_NAMES = {"bug.yaml", "inject.patch"}
FORBIDDEN_DIRS = {"hidden_tests", ".validate"}
MAX_HASH_BYTES = 1_000_000


class ForbiddenContentError(Exception):
    """Hidden tests or ground truth would become reachable by agents."""


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _ground_truth_files(hidden_dir: Path, bugs_dir: Path) -> list[Path]:
    files = [p for p in hidden_dir.rglob("*") if p.is_file()] if hidden_dir.is_dir() else []
    if bugs_dir.is_dir():
        files += [p for name in FORBIDDEN_NAMES for p in bugs_dir.glob(f"*/{name}")]
    return files


def forbidden_hashes(hidden_dir: Path = HIDDEN_DIR, bugs_dir: Path = BUGS_DIR) -> frozenset[str]:
    """sha256 of every hidden test file, bug.yaml and inject.patch (recomputed per call)."""
    return frozenset(_sha256(p) for p in _ground_truth_files(hidden_dir, bugs_dir))


def is_inside(path: Path, root: Path) -> bool:
    return path.resolve().is_relative_to(root.resolve())


def check_clean(workspace: Path, hidden_dir: Path = HIDDEN_DIR, bugs_dir: Path = BUGS_DIR) -> None:
    """Raise ForbiddenContentError if workspace holds hidden tests or ground truth.

    Checks names (bug.yaml, inject.patch, hidden_tests/, .validate/), content
    (sha256 equal to any ground-truth file, so renamed copies are caught) and
    symlinks pointing into the protected directories.
    """
    hashes = forbidden_hashes(hidden_dir, bugs_dir)
    stack = [workspace]
    while stack:
        current = stack.pop()
        for entry in current.iterdir():
            rel = entry.relative_to(workspace)
            if entry.is_symlink():
                target = entry.resolve()
                if is_inside(target, hidden_dir) or is_inside(target, bugs_dir):
                    raise ForbiddenContentError(f"{rel} links into protected benchmark data")
                continue
            if entry.is_dir():
                if entry.name in FORBIDDEN_DIRS:
                    raise ForbiddenContentError(f"forbidden directory in workspace: {rel}")
                if entry.name not in SCAN_SKIP_DIRS:
                    stack.append(entry)
                continue
            if entry.name in FORBIDDEN_NAMES:
                raise ForbiddenContentError(f"forbidden file in workspace: {rel}")
            if entry.stat().st_size <= MAX_HASH_BYTES and _sha256(entry) in hashes:
                raise ForbiddenContentError(f"{rel} is a copy of a hidden/ground-truth file")


def check_mount(
    host_dir: Path,
    mode: str,
    workspace: Path,
    hidden_dir: Path = HIDDEN_DIR,
    bugs_dir: Path = BUGS_DIR,
) -> None:
    """Allow an extra test-dir mount only if it is safe for the sandbox mode.

    agent mode: the dir must be inside the workspace and pass check_clean.
    evaluation mode: anything (used by benchmark tooling for hidden tests).
    """
    if mode == "evaluation":
        return
    if is_inside(host_dir, hidden_dir) or is_inside(host_dir, bugs_dir):
        raise ForbiddenContentError(f"agent-mode sandbox cannot mount {host_dir}")
    if not is_inside(host_dir, workspace):
        raise ForbiddenContentError(f"agent-mode mounts must be inside the workspace: {host_dir}")
    check_clean(host_dir, hidden_dir, bugs_dir)


def create_workspace(src: Path, dest: Path) -> Path:
    """Copy an app into an empty or new dest (never inside benchmark/), then check it."""
    if not src.is_dir():
        raise ValueError(f"no such app directory: {src}")
    if is_inside(dest, BENCHMARK_DIR):
        raise ValueError(f"workspace must not be inside {BENCHMARK_DIR}: {dest}")
    if dest.exists() and any(dest.iterdir()):
        raise ValueError(f"workspace is not empty: {dest}")
    shutil.copytree(src, dest, ignore=COPY_IGNORE, dirs_exist_ok=True)
    check_clean(dest)
    return dest
