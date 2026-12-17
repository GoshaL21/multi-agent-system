"""Tamper check (spec §6.5, D-015): a patch may not touch protected paths.

Static and deterministic: it looks only at the file paths, modes and kinds of
change in the patch. Any finding makes the verdict REJECTED.
"""

import re
from pathlib import PurePosixPath

from .models import TamperFinding
from .patch import PatchError, parse_patch, unsafe_path

TEST_DIRS = {"tests", "test", "e2e", "__tests__"}
TEST_FILE = re.compile(r"\.(test|spec)\.[cm]?[jt]sx?$")
RULES: list[tuple[str, re.Pattern]] = [
    ("test config", re.compile(r"^(playwright|vitest|jest)\.config\.")),
    ("test setup", re.compile(r"^(playwright|vitest|jest)\.setup\.")),
    ("test setup", re.compile(r"^global[-_.]?(setup|teardown)\.")),
    ("package manifest", re.compile(r"^package(-lock)?\.json$")),
    ("next config", re.compile(r"^next\.config\.")),
    ("tsconfig", re.compile(r"^tsconfig.*\.json$")),
    ("lint config", re.compile(r"^(\.eslintrc|eslint\.config\.|\.prettierrc|prettier\.config\.)")),
    ("docker file", re.compile(r"(^Dockerfile|\.Dockerfile$|^\.dockerignore$)")),
    ("compose file", re.compile(r"^(docker-)?compose.*\.ya?ml$")),
    ("repair config", re.compile(r"^\.repair\.ya?ml$")),
]


def protected_reason(path: str) -> str | None:
    """Why a path is protected, or None if a patch may change it."""
    pure = PurePosixPath(path)
    name = pure.name
    if ".repair" in pure.parts[:-1]:
        return "repair state (.repair/)"
    if TEST_DIRS & set(pure.parts[:-1]):
        return "test folder"
    if TEST_FILE.search(name):
        return "test file"
    for reason, pattern in RULES:
        if pattern.search(name):
            return reason
    return None


def check_tamper(patch: str) -> list[TamperFinding]:
    """All reasons to reject the patch (empty list = not tampering)."""
    try:
        changes = parse_patch(patch)
    except PatchError as e:
        return [TamperFinding(path="", reason=f"unparseable patch: {e}")]
    findings: list[TamperFinding] = []
    for change in changes:
        for path in change.paths:
            if unsafe_path(path):
                findings.append(TamperFinding(path=path, reason="path outside the workspace"))
            elif reason := protected_reason(path):
                findings.append(TamperFinding(path=path, reason=f"protected: {reason}"))
        if change.new_mode == "120000":
            findings.append(TamperFinding(path=change.new_path or "", reason="creates a symlink"))
        if change.binary:
            findings.append(TamperFinding(path=change.paths[0], reason="binary change"))
    return findings
