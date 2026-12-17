import filecmp
import json

import pytest
from inject import APPS_DIR, BUGS_DIR, inject, load_bug, main
from validate import parse_playwright_json, parse_vitest_json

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
}


def test_bugs_exist():
    assert len(BUG_IDS) >= 3


@pytest.mark.parametrize("bug_id", BUG_IDS)
def test_bug_yaml_is_complete(bug_id):
    bug = load_bug(bug_id)
    assert REQUIRED_FIELDS <= bug.keys()
    assert bug["id"] == bug_id
    assert bug["oracle"] in {"implicit", "contract"}
    start, end = bug["line_range"]
    assert 1 <= start <= end
    assert (BUGS_DIR / bug_id / "repro.spec.ts").is_file()


def test_mutation_operators_differ():
    operators = [load_bug(b)["mutation_operator"] for b in BUG_IDS]
    assert len(set(operators)) == len(operators)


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


def test_parse_playwright_json():
    report = {
        "stats": {"expected": 2, "unexpected": 1, "flaky": 0, "skipped": 0},
        "errors": [],
        "suites": [
            {"suites": [{"specs": [{"title": "bad", "ok": False}, {"title": "good", "ok": True}]}]}
        ],
    }
    run = parse_playwright_json("noise\n" + json.dumps(report))
    assert (run.passed, run.failed, run.failed_tests) == (2, 1, ["bad"])
    assert run.some_fail and not run.all_pass


def test_parse_playwright_load_error_is_not_a_failure():
    report = {"stats": {"expected": 0, "unexpected": 0}, "errors": [{"message": "SyntaxError"}]}
    run = parse_playwright_json(json.dumps(report))
    assert not run.some_fail and not run.all_pass


def test_parse_vitest_json():
    report = {
        "numPassedTests": 3,
        "numFailedTests": 0,
        "testResults": [{"status": "passed", "assertionResults": [{"status": "passed"}]}],
    }
    run = parse_vitest_json(json.dumps(report) + "JSON report written to /dev/stdout\n")
    assert run.all_pass


def test_parse_vitest_suite_load_error():
    report = {
        "numPassedTests": 0,
        "numFailedTests": 0,
        "testResults": [
            {"status": "failed", "message": "Cannot find module", "assertionResults": []}
        ],
    }
    run = parse_vitest_json(json.dumps(report))
    assert run.errors and not run.all_pass and not run.some_fail


def test_parse_garbage_output():
    assert parse_vitest_json("no json here").errors
