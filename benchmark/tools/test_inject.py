import filecmp

import pytest
from inject import APPS_DIR, BUGS_DIR, inject, load_bug, main

BUG_IDS = sorted(p.name for p in BUGS_DIR.iterdir() if (p / "bug.yaml").is_file())
REQUIRED_FIELDS = {
    "id",
    "app",
    "mutation_operator",
    "category",
    "oracle",
    "description",
    "expected_behavior",
    "symptom_report",
    "files",
    "line_range",
    "difficulty",
}
# Documented in benchmark/README.md (D-020 plan, D-021).
OPERATORS = {
    "remove-validation",
    "weaken-validation",
    "wrong-status-code",
    "ignore-error-response",
    "remove-try-catch",
    "remove-null-check",
    "remove-error-message",
}


def test_bugs_exist():
    assert len(BUG_IDS) >= 40  # M7a target (D-020 plan)


def test_benchmark_is_diverse():
    bugs = [load_bug(b) for b in BUG_IDS]
    assert {b["mutation_operator"] for b in bugs} == OPERATORS  # every operator is used
    assert sum(len(b["files"]) >= 2 for b in bugs) >= 5  # D-021.2: multi-file fixes


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_bug_yaml_is_complete(bug_id):
    bug = load_bug(bug_id)
    assert REQUIRED_FIELDS <= bug.keys()
    assert bug["id"] == bug_id
    assert bug["oracle"] in {"implicit", "contract"}
    assert bug["mutation_operator"] in OPERATORS
    assert bug["difficulty"] in {"easy", "medium", "hard"}
    start, end = bug["line_range"]
    assert 1 <= start <= end
    assert (BUGS_DIR / bug_id / "repro.spec.ts").is_file()


def changed_original_lines(patch_text: str) -> set[tuple[str, int]]:
    """(file, line) in the correct app that the patch removes or inserts next to."""
    changed: set[tuple[str, int]] = set()
    path, old_line = None, 0
    for line in patch_text.splitlines():
        if line.startswith("--- "):
            path = line[6:] if line.startswith("--- a/") else None
        elif line.startswith(("+++ ", "diff ", "index ")):
            continue
        elif line.startswith("@@"):
            old_line = int(line.split("-")[1].split(",")[0].split(" ")[0])
        elif path is None:
            continue
        elif line.startswith("-"):
            changed.add((path, old_line))
            old_line += 1
        elif line.startswith("+"):
            changed.update({(path, old_line - 1), (path, old_line)})  # insertion point
        else:
            old_line += 1
    return changed


def test_patches_of_one_app_do_not_overlap():
    """D-021.1: bugs of one app change different lines (every pair can coexist)."""
    by_app: dict[str, list[str]] = {}
    for bug_id in BUG_IDS:
        by_app.setdefault(load_bug(bug_id)["app"], []).append(bug_id)
    for bugs in by_app.values():
        patches = {b: (BUGS_DIR / b / "inject.patch").read_text() for b in bugs}
        lines = {b: changed_original_lines(text) for b, text in patches.items()}
        for i, a in enumerate(bugs):
            for b in bugs[i + 1 :]:
                assert not lines[a] & lines[b], f"{a} and {b} change the same lines"


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_inject_changes_only_listed_files_and_leaves_original(bug_id, tmp_path):
    bug = load_bug(bug_id)
    original = APPS_DIR / bug["app"]
    before = {f: (original / f).read_text() for f in bug["files"]}

    inject(bug_id, tmp_path / "work")

    for f in bug["files"]:
        assert (original / f).read_text() == before[f], "original app was modified"
        assert (tmp_path / "work" / f).read_text() != before[f], "patch did not change file"
    assert not (tmp_path / "work" / "node_modules").exists()
    cmp = filecmp.dircmp(original / "lib", tmp_path / "work" / "lib")
    changed_lib = {f"lib/{f}" for f in cmp.diff_files}
    assert changed_lib <= set(bug["files"])


def touched_lines(patch_text: str, path: str) -> set[int]:
    """Line numbers (buggy version) of added lines and of lines around deletions in `path`."""
    touched: set[int] = set()
    in_file = False
    new_line = 0
    for line in patch_text.splitlines():
        if line.startswith("+++ "):
            in_file = line[6:] == path
        elif line.startswith("@@") and in_file:
            new_line = int(line.split("+")[1].split(",")[0].split(" ")[0])
        elif not in_file or line.startswith(("--- ", "diff ", "index ")):
            continue
        elif line.startswith("+"):
            touched.add(new_line)
            new_line += 1
        elif line.startswith("-"):
            touched.update({new_line - 1, new_line})  # deletion sits between these lines
        else:
            new_line += 1
    return touched


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_line_range_points_at_changed_code(bug_id):
    bug = load_bug(bug_id)
    patch_text = (BUGS_DIR / bug_id / "inject.patch").read_text()
    start, end = bug["line_range"]
    touched = touched_lines(patch_text, bug["files"][0])
    assert set(range(start, end + 1)) <= touched, f"line_range {start}-{end} vs {sorted(touched)}"


def test_unknown_bug_is_rejected(tmp_path):
    assert main(["BUG-NOPE-999", str(tmp_path / "w")]) == 1


def test_non_empty_workdir_is_rejected(tmp_path):
    (tmp_path / "w").mkdir()
    (tmp_path / "w" / "keep.txt").write_text("x")
    assert main([BUG_IDS[0], str(tmp_path / "w")]) == 1
