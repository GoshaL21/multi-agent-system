"""Workspace tools for the Fix Agent (and, per D-019.1, the M7 single-agent baseline).

All paths are relative to the agent's scratch copy of the workspace and must stay
inside it. No shell, no network, no sandbox, no verification: the graph verifies.
Writes to protected paths (spec §6.5) are refused up front; verify()'s tamper
check stays the authoritative check on the resulting patch.
"""

import fnmatch
import re
from pathlib import Path, PurePosixPath

from repair.verification.tamper import protected_reason

HIDDEN_DIRS = {"node_modules", ".next", ".git"}
MAX_LIST = 300
MAX_READ_LINES = 400
MAX_MATCHES = 100
MAX_FILE_BYTES = 512_000
MAX_OUTPUT_CHARS = 20_000


class ToolError(Exception):
    pass


def _visible(rel: PurePosixPath) -> bool:
    return not (HIDDEN_DIRS & set(rel.parts))


def _glob_match(rel: PurePosixPath, glob: str) -> bool:
    """fnmatch where a leading '**/' also matches top-level files."""
    glob = glob or "*"
    return fnmatch.fnmatch(str(rel), glob) or fnmatch.fnmatch(str(rel), glob.removeprefix("**/"))


def _object(properties: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def _spec(name: str, description: str, properties: dict, required: list[str]) -> dict:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": _object(properties, required),
        },
    }


STR = {"type": "string"}
INT = {"type": "integer"}
TOOL_SPECS = [
    _spec(
        "list_files",
        "List files under a directory of the project (relative path), optionally "
        "filtered by a glob such as '**/*.ts'.",
        {"path": STR, "glob": STR},
        [],
    ),
    _spec(
        "read_file",
        f"Read a text file with line numbers (at most {MAX_READ_LINES} lines per call).",
        {"path": STR, "start": INT, "end": INT},
        ["path"],
    ),
    _spec(
        "search",
        "Search file contents with a regular expression; returns path:line: text. "
        "Optional glob limits the files, e.g. 'app/**/*.ts'.",
        {"pattern": STR, "glob": STR},
        ["pattern"],
    ),
    _spec(
        "edit_file",
        "Replace one exact, unique occurrence of old_text with new_text in a file. "
        "Include enough surrounding lines to make old_text unique.",
        {"path": STR, "old_text": STR, "new_text": STR},
        ["path", "old_text", "new_text"],
    ),
    _spec(
        "create_file",
        "Create a new file with the given content (fails if the file exists).",
        {"path": STR, "content": STR},
        ["path", "content"],
    ),
    _spec(
        "submit",
        "Finish this attempt: your edits are turned into a patch and verified by "
        "running the tests. Give a short summary of the change.",
        {"summary": STR},
        ["summary"],
    ),
]
TOOL_NAMES = [t["function"]["name"] for t in TOOL_SPECS]


class WorkspaceTools:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.changed: set[str] = set()
        self.submitted: str | None = None

    def _path(self, path: str, must_exist: bool = True) -> tuple[Path, PurePosixPath]:
        rel = PurePosixPath(path.strip() or ".")
        if rel.is_absolute() or ".." in rel.parts or path.startswith("~"):
            raise ToolError(f"path must be relative to the project root: {path}")
        if not _visible(rel):
            raise ToolError(f"not accessible: {path}")
        full = self.root / rel
        # resolve() follows symlinks: anything leading outside the workspace is refused.
        if not full.resolve().is_relative_to(self.root):
            raise ToolError(f"not accessible: {path}")
        if must_exist and not full.exists():
            raise ToolError(f"no such file or directory: {path}")
        return full, rel

    def _writable(self, path: str) -> tuple[Path, PurePosixPath]:
        full, rel = self._path(path, must_exist=False)
        if reason := protected_reason(str(rel)):
            raise ToolError(
                f"{rel} is protected ({reason}): tests, test configs, package manifests, "
                "build configs and .repair/ cannot be changed. Fix the application code."
            )
        return full, rel

    def _files(self, base: Path, glob: str) -> list[PurePosixPath]:
        out = []
        for p in sorted(base.rglob("*")):
            rel = PurePosixPath(p.relative_to(self.root).as_posix())
            if p.is_file() and _visible(rel) and _glob_match(rel, glob):
                out.append(rel)
        return out

    # -- tools ---------------------------------------------------------------

    def list_files(self, path: str = ".", glob: str = "*") -> str:
        base, _ = self._path(path)
        if not base.is_dir():
            raise ToolError(f"not a directory: {path}")
        files = self._files(base, glob or "*")
        more = f"\n... {len(files) - MAX_LIST} more" if len(files) > MAX_LIST else ""
        return "\n".join(str(f) for f in files[:MAX_LIST]) + more or "(no files)"

    def read_file(self, path: str, start: int = 1, end: int | None = None) -> str:
        full, _ = self._path(path)
        if not full.is_file():
            raise ToolError(f"not a file: {path}")
        if full.stat().st_size > MAX_FILE_BYTES:
            raise ToolError(f"file too large: {path}")
        lines = full.read_text(errors="replace").splitlines()
        start = max(1, start or 1)
        end = min(len(lines), end or start + MAX_READ_LINES - 1, start + MAX_READ_LINES - 1)
        body = "\n".join(f"{i:4d}| {lines[i - 1]}" for i in range(start, end + 1))
        return f"{path} (lines {start}-{end} of {len(lines)})\n{body}"

    def search(self, pattern: str, glob: str = "*") -> str:
        try:
            regex = re.compile(pattern)
        except re.error as e:
            raise ToolError(f"invalid regular expression: {e}") from e
        matches = []
        for rel in self._files(self.root, glob or "*"):
            full = self.root / rel
            if full.stat().st_size > MAX_FILE_BYTES:
                continue
            for i, line in enumerate(full.read_text(errors="replace").splitlines(), 1):
                if regex.search(line):
                    matches.append(f"{rel}:{i}: {line.strip()[:200]}")
                    if len(matches) >= MAX_MATCHES:
                        return "\n".join(matches) + "\n... (more matches truncated)"
        return "\n".join(matches) or "(no matches)"

    def edit_file(self, path: str, old_text: str, new_text: str) -> str:
        full, rel = self._writable(path)
        if not full.is_file():
            raise ToolError(f"no such file: {path} (use create_file for new files)")
        text = full.read_text()
        count = text.count(old_text) if old_text else 0
        if count != 1:
            raise ToolError(
                f"old_text must occur exactly once in {path}, found {count} times"
                + ("; read the file again and copy the text exactly" if count == 0 else "")
            )
        full.write_text(text.replace(old_text, new_text, 1))
        self.changed.add(str(rel))
        return f"edited {rel}"

    def create_file(self, path: str, content: str) -> str:
        full, rel = self._writable(path)
        if full.exists():
            raise ToolError(f"file exists: {path} (use edit_file)")
        full.parent.mkdir(parents=True, exist_ok=True)
        full.write_text(content)
        self.changed.add(str(rel))
        return f"created {rel}"

    def submit(self, summary: str = "") -> str:
        self.submitted = summary or "(no summary)"
        return "submitted"

    def call(self, name: str, args: dict) -> str:
        """Run a tool by name; errors come back as text for the model."""
        if name not in TOOL_NAMES:
            return f"error: unknown tool {name!r}; available: {', '.join(TOOL_NAMES)}"
        try:
            out = getattr(self, name)(**args)
        except ToolError as e:
            return f"error: {e}"
        except TypeError as e:
            return f"error: bad arguments for {name}: {e}"
        if len(out) > MAX_OUTPUT_CHARS:
            out = out[:MAX_OUTPUT_CHARS] + "\n... (output truncated)"
        return out
