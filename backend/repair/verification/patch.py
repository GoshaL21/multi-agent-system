"""Unified-diff utilities: parse, apply, reverse, build. Deterministic, no LLM."""

import difflib
import hashlib
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

GIT_HEADER = re.compile(r"diff --git a/(.+) b/(.+)$")


class PatchError(Exception):
    """The patch is malformed or does not apply."""


@dataclass
class FileChange:
    old_path: str | None  # None for a new file
    new_path: str | None  # None for a deleted file
    new_mode: str | None = None  # e.g. "100644", "120000" (symlink)
    binary: bool = False

    @property
    def paths(self) -> list[str]:
        return sorted({p for p in (self.old_path, self.new_path) if p})


def sha256(patch: str) -> str:
    return hashlib.sha256(patch.encode()).hexdigest()


def _strip(path: str) -> str | None:
    """Path from a ---/+++ header. Only a/, b/ or /dev/null are accepted.

    `git apply` (-p1) strips *any* first component, so a header like
    `z/.repair/x` would be applied to `.repair/x`. Accepting only the standard
    prefixes keeps the tamper check's view of paths identical to git's.
    """
    path = path.strip().split("\t")[0]
    if path == "/dev/null":
        return None
    if not path.startswith(("a/", "b/")):
        raise PatchError(f"file header path must start with a/ or b/: {path}")
    return path[2:]


def parse_patch(patch: str) -> list[FileChange]:
    """File-level view of a git-style or plain unified diff."""
    changes: list[FileChange] = []
    current: FileChange | None = None
    from_git_header = False
    lines = patch.splitlines()
    for i, line in enumerate(lines):
        next_line = lines[i + 1] if i + 1 < len(lines) else ""
        if line.startswith("diff --git "):
            match = GIT_HEADER.match(line)
            if not match:
                raise PatchError(f"cannot parse header: {line}")
            current = FileChange(old_path=match.group(1), new_path=match.group(2))
            changes.append(current)
            from_git_header = True
        elif line.startswith("--- ") and next_line.startswith("+++ "):
            # A file header (a removed line starting with "-- " has no "+++" after it).
            if current is None or not from_git_header:
                current = FileChange(old_path=None, new_path=None)
                changes.append(current)
            current.old_path = _strip(line[4:])
            current.new_path = _strip(next_line[4:])
            from_git_header = False
        elif current is None:
            continue
        elif line.startswith("new file mode "):
            current.old_path = None
            current.new_mode = line.split()[-1]
        elif line.startswith("deleted file mode "):
            current.new_path = None
        elif line.startswith("new mode "):
            current.new_mode = line.split()[-1]
        elif line.startswith("rename from "):
            current.old_path = line[len("rename from ") :]
        elif line.startswith("rename to "):
            current.new_path = line[len("rename to ") :]
        elif line.startswith(("Binary files ", "GIT binary patch")):
            current.binary = True
    if patch.strip() and not changes:
        raise PatchError("no file changes found in patch")
    return changes


def unsafe_path(path: str) -> bool:
    pure = PurePosixPath(path)
    return pure.is_absolute() or ".." in pure.parts or path.startswith("~")


def apply_patch(patch: str, workdir: Path) -> None:
    """Apply a patch inside workdir with `git apply` (checked first). Empty patch = no-op."""
    if not patch.strip():
        return
    # Stop git from finding an enclosing repository: inside one, `git apply`
    # resolves paths against that repository's root instead of the cwd.
    env = {**os.environ, "GIT_CEILING_DIRECTORIES": str(workdir.resolve().parent)}
    with tempfile.NamedTemporaryFile("w", suffix=".patch", delete=False) as f:
        f.write(patch if patch.endswith("\n") else patch + "\n")
        patch_file = f.name
    try:
        for args in (["--check"], []):
            result = subprocess.run(
                ["git", "apply", *args, patch_file],
                cwd=workdir,
                env=env,
                capture_output=True,
                text=True,
            )
            if result.returncode != 0:
                raise PatchError(f"git apply failed: {result.stderr.strip()}")
    finally:
        os.unlink(patch_file)


def _swap_prefix(path: str) -> str:
    swap = {"a/": "b/", "b/": "a/"}
    return swap[path[:2]] + path[2:] if path[:2] in swap else path


def reverse_patch(patch: str) -> str:
    """Reverse a text unified diff (e.g. inject.patch -> reference fix)."""
    out: list[str] = []
    lines = patch.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        next_line = lines[i + 1] if i + 1 < len(lines) else ""
        if line.startswith("index "):
            pass  # blob ids are not needed by `git apply`
        elif line.startswith("diff --git "):
            match = GIT_HEADER.match(line)
            out.append(f"diff --git a/{match.group(2)} b/{match.group(1)}" if match else line)
        elif line.startswith("new file mode "):
            out.append("deleted file mode " + line.split()[-1])
        elif line.startswith("deleted file mode "):
            out.append("new file mode " + line.split()[-1])
        elif line.startswith("--- ") and next_line.startswith("+++ "):
            out += [f"--- {_swap_prefix(next_line[4:])}", f"+++ {_swap_prefix(line[4:])}"]
            i += 1
        elif line.startswith("@@"):
            match = re.match(r"@@ -(\S+) \+(\S+) @@(.*)$", line)
            if not match:
                raise PatchError(f"cannot parse hunk header: {line}")
            out.append(f"@@ -{match.group(2)} +{match.group(1)} @@{match.group(3)}")
        elif line.startswith("+"):
            out.append("-" + line[1:])
        elif line.startswith("-"):
            out.append("+" + line[1:])
        else:
            out.append(line)
        i += 1
    return "\n".join(out) + "\n"


def file_diff(path: str, before: str, after: str) -> str:
    """Git-style diff for one text file (both versions end with a newline)."""
    text = "".join(
        difflib.unified_diff(
            before.splitlines(keepends=True),
            after.splitlines(keepends=True),
            fromfile=f"a/{path}",
            tofile=f"b/{path}",
        )
    )
    return f"diff --git a/{path} b/{path}\n{text}" if text else ""


def workspace_diff(original: Path, changed: Path, paths: list[str]) -> str:
    """Git-style patch turning `original` into `changed` for the given relative paths.

    Built with `git diff --no-index` (handles new/deleted files and missing final
    newlines); headers use the a/ and b/ prefixes the tamper check requires.
    """
    patches = []
    with tempfile.TemporaryDirectory(prefix="diff-") as tmp:
        root = Path(tmp)
        for rel in sorted(set(paths)):
            for side, base in (("a", original), ("b", changed)):
                src = base / rel
                if src.is_file():
                    dest = root / side / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(src.read_bytes())
            old = f"a/{rel}" if (root / "a" / rel).is_file() else "/dev/null"
            new = f"b/{rel}" if (root / "b" / rel).is_file() else "/dev/null"
            if old == new == "/dev/null":
                continue
            proc = subprocess.run(
                [
                    "git",
                    "diff",
                    "--no-index",
                    "--no-color",
                    "--src-prefix=",
                    "--dst-prefix=",
                    "--",
                    old,
                    new,
                ],
                cwd=root,
                capture_output=True,
                text=True,
                env={**os.environ, "GIT_CEILING_DIRECTORIES": str(root.parent)},
            )
            if proc.returncode not in (0, 1):
                raise PatchError(f"git diff failed for {rel}: {proc.stderr.strip()}")
            # For added/deleted files git names both sides after the existing one.
            first, _, rest = proc.stdout.partition("\n")
            patches.append(f"diff --git a/{rel} b/{rel}\n{rest}" if first else "")
    return "".join(patches)
