"""Sandbox unit tests: no Docker needed."""

import json
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest
import yaml
from repair.sandbox import (
    ForbiddenContentError,
    Sandbox,
    SandboxError,
    TestRun,
    check_clean,
    create_workspace,
)
from repair.sandbox.results import parse_playwright_report, parse_trace, parse_vitest_report
from repair.sandbox.sandbox import (
    COMPOSE_DB_FILE,
    COMPOSE_FILE,
    app_database,
    npm_ci_seconds,
    playwright_version,
)
from repair.sandbox.workspace import BENCHMARK_DIR, BUGS_DIR, HIDDEN_DIR, check_mount

TODO_APP = BENCHMARK_DIR / "apps" / "todo"
BOOKING_APP = BENCHMARK_DIR / "apps" / "booking"
HIDDEN_FILE = HIDDEN_DIR / "BUG-TODO-001" / "hidden.spec.ts"
TRACE = "/results/a/trace.zip"


@pytest.fixture
def workspace(tmp_path: Path) -> Path:
    return create_workspace(TODO_APP, tmp_path / "ws")


# -- workspace guarantee (D-010, D-012.1) -------------------------------------


def test_create_workspace_skips_build_output(workspace):
    assert (workspace / "package.json").is_file()
    assert not (workspace / "node_modules").exists()
    assert not (workspace / ".next").exists()


def test_clean_workspace_passes(workspace):
    check_clean(workspace)


def test_renamed_copy_of_hidden_test_is_refused(workspace):
    shutil.copy(HIDDEN_FILE, workspace / "e2e" / "innocent.spec.ts")
    with pytest.raises(ForbiddenContentError, match="copy of a hidden"):
        check_clean(workspace)


@pytest.mark.parametrize("name", ["bug.yaml", "inject.patch"])
def test_ground_truth_file_names_are_refused(workspace, name):
    (workspace / "lib" / name).write_text("anything")
    with pytest.raises(ForbiddenContentError, match="forbidden file"):
        check_clean(workspace)


def test_copied_bug_yaml_content_is_refused(workspace):
    shutil.copy(BUGS_DIR / "BUG-TODO-002" / "bug.yaml", workspace / "notes.txt")
    with pytest.raises(ForbiddenContentError):
        check_clean(workspace)


@pytest.mark.parametrize("dirname", ["hidden_tests", ".validate"])
def test_forbidden_directories_are_refused(workspace, dirname):
    (workspace / dirname).mkdir()
    with pytest.raises(ForbiddenContentError, match="forbidden directory"):
        check_clean(workspace)


def test_symlink_into_hidden_tests_is_refused(workspace):
    (workspace / "e2e" / "link").symlink_to(HIDDEN_DIR)
    with pytest.raises(ForbiddenContentError, match="links into"):
        check_clean(workspace)


def test_workspace_inside_benchmark_is_refused(tmp_path):
    with pytest.raises(ValueError, match="must not be inside"):
        create_workspace(TODO_APP, BENCHMARK_DIR / "apps" / "tmp-should-not-exist")


def test_agent_mode_refuses_hidden_test_mount(workspace):
    for path in (HIDDEN_DIR / "BUG-TODO-001", BUGS_DIR / "BUG-TODO-001", HIDDEN_DIR):
        with pytest.raises(ForbiddenContentError):
            check_mount(path, "agent", workspace)


def test_agent_mode_refuses_mount_outside_workspace(workspace, tmp_path):
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    with pytest.raises(ForbiddenContentError, match="inside the workspace"):
        check_mount(outside, "agent", workspace)


def test_agent_mode_allows_repro_dir_in_workspace(workspace):
    repro = workspace / ".repair" / "repro"
    repro.mkdir(parents=True)
    (repro / "repro.spec.ts").write_text("// a repro test")
    check_mount(repro, "agent", workspace)


def test_agent_mode_refuses_repro_dir_holding_hidden_copy(workspace):
    repro = workspace / ".repair" / "repro"
    repro.mkdir(parents=True)
    shutil.copy(HIDDEN_FILE, repro / "repro.spec.ts")
    with pytest.raises(ForbiddenContentError):
        check_mount(repro, "agent", workspace)


def test_evaluation_mode_allows_hidden_mount(workspace):
    check_mount(HIDDEN_DIR / "BUG-TODO-001", "evaluation", workspace)


def test_sandbox_defaults_to_agent_mode_and_refuses_hidden_mount(workspace, tmp_path):
    sandbox = Sandbox(workspace, tmp_path / "run")
    assert sandbox.mode == "agent"
    (tmp_path / "run").mkdir()
    # The check happens before any docker call, so no Docker is needed here.
    with pytest.raises(ForbiddenContentError):
        sandbox.run_playwright("hidden", HIDDEN_DIR / "BUG-TODO-001")


def test_sandbox_build_refuses_unclean_workspace(workspace, tmp_path):
    shutil.copy(HIDDEN_FILE, workspace / "x.spec.ts")
    with pytest.raises(ForbiddenContentError):
        Sandbox(workspace, tmp_path / "run").build()


def test_agent_sandbox_on_benchmark_app_is_refused(tmp_path):
    with pytest.raises(ForbiddenContentError):
        Sandbox(TODO_APP, tmp_path / "run")


def test_unknown_mode_is_refused(workspace, tmp_path):
    with pytest.raises(ValueError):
        Sandbox(workspace, tmp_path / "run", mode="admin")  # type: ignore[arg-type]


def test_project_names_are_unique(workspace, tmp_path):
    names = {Sandbox(workspace, tmp_path / "run", name="x").project for _ in range(20)}
    assert len(names) == 20
    assert all(n.startswith("repair-x-") for n in names)


# -- build helpers -------------------------------------------------------------


def test_playwright_version_from_lockfile(workspace):
    assert playwright_version(workspace) == "1.66.0"


def test_npm_ci_seconds_cold_and_warm():
    cold = "#7 [deps 3/3] RUN npm ci --ignore-scripts\n#7 9.1 added 63 packages\n#7 DONE 12.5s\n"
    warm = "#7 [deps 3/3] RUN npm ci --ignore-scripts\n#7 CACHED\n"
    assert npm_ci_seconds(cold) == (12.5, True)
    assert npm_ci_seconds(warm) == (0.0, False)


# -- result parsing ------------------------------------------------------------


def test_parse_playwright_report_nested_suites():
    report = {
        "errors": [],
        "suites": [
            {
                "title": "todos.spec.ts",
                "file": "todos.spec.ts",
                "specs": [],
                "suites": [
                    {
                        "title": "group",
                        "file": "todos.spec.ts",
                        "specs": [
                            {
                                "title": "adds",
                                "file": "todos.spec.ts",
                                "tests": [
                                    {
                                        "projectName": "chromium",
                                        "results": [
                                            {
                                                "status": "failed",
                                                "duration": 12,
                                                "error": {"message": "\x1b[31mboom\x1b[39m"},
                                                "attachments": [{"name": "trace", "path": TRACE}],
                                            }
                                        ],
                                    }
                                ],
                            },
                            {
                                "title": "ok",
                                "file": "todos.spec.ts",
                                "tests": [{"results": [{"status": "passed", "duration": 3}]}],
                            },
                        ],
                    }
                ],
            }
        ],
    }
    run = TestRun(name="e2e", runner="playwright")
    traces = parse_playwright_report(report, run)
    assert [t.id for t in run.tests] == [
        "todos.spec.ts > group > adds",
        "todos.spec.ts > group > ok",
    ]
    assert run.tests[0].error == "boom"
    assert (run.passed, run.failed, run.some_fail) == (1, 1, True)
    assert traces == {"todos.spec.ts > group > adds": TRACE}


def test_parse_playwright_load_error_is_not_a_test_failure():
    run = TestRun(name="e2e", runner="playwright")
    parse_playwright_report({"errors": [{"message": "SyntaxError: x\nmore"}], "suites": []}, run)
    assert run.load_errors == ["SyntaxError: x"]
    assert not run.some_fail and not run.all_pass


def test_parse_vitest_report():
    report = {
        "testResults": [
            {
                "name": "/app/tests/api/todos.test.ts",
                "status": "failed",
                "assertionResults": [
                    {"ancestorTitles": ["POST"], "title": "creates", "status": "passed"},
                    {
                        "ancestorTitles": ["POST"],
                        "title": "rejects",
                        "status": "failed",
                        "failureMessages": ["expected 400"],
                    },
                ],
            },
            {
                "name": "/app/tests/broken.test.ts",
                "status": "failed",
                "message": "Cannot find module",
            },
        ]
    }
    run = TestRun(name="unit", runner="vitest")
    parse_vitest_report(report, run)
    assert [t.id for t in run.tests] == [
        "tests/api/todos.test.ts > POST > creates",
        "tests/api/todos.test.ts > POST > rejects",
    ]
    assert run.tests[1].error == "expected 400"
    assert run.load_errors == ["Cannot find module"]


def test_parse_trace(tmp_path):
    events = [
        {
            "type": "resource-snapshot",
            "snapshot": {
                "request": {"method": "POST", "url": "http://server:3000/api/todos"},
                "response": {"status": 500},
            },
        },
        {
            "type": "resource-snapshot",
            "snapshot": {"request": {"method": "GET", "url": "/"}, "response": {"status": 200}},
        },
        {"type": "console", "messageType": "error", "text": "bad", "location": {"url": "/x.js"}},
        {"type": "console", "messageType": "log", "text": "fine"},
        {
            "type": "event",
            "method": "pageError",
            "params": {"error": {"error": {"message": "oops"}}},
        },
    ]
    trace = tmp_path / "trace.zip"
    with zipfile.ZipFile(trace, "w") as archive:
        archive.writestr("0-trace.trace", "\n".join(json.dumps(e) for e in events[2:]))
        archive.writestr("0-trace.network", "\n".join(json.dumps(e) for e in events[:2]))
    http, browser = parse_trace(trace, "t1")
    assert [(h.method, h.status, h.test_id) for h in http] == [("POST", 500, "t1")]
    assert [(b.kind, b.text) for b in browser] == [("console_error", "bad"), ("page_error", "oops")]


# -- failure paths without Docker ---------------------------------------------


def test_missing_report_becomes_load_error(workspace, tmp_path, monkeypatch):
    """A runner that produces no JSON report is an infrastructure error, not a pass/fail."""
    sandbox = Sandbox(workspace, tmp_path / "run")
    (tmp_path / "run").mkdir()
    crashed = subprocess.CompletedProcess(args=[], returncode=1, stdout="", stderr="crash")
    monkeypatch.setattr(sandbox, "_run_tests", lambda *args, **kwargs: crashed)
    for run in (sandbox.run_playwright("e2e"), sandbox.run_vitest("unit")):
        assert run.load_errors and not run.all_pass and not run.some_fail
    assert [r.name for r in sandbox.result.runs] == ["e2e", "unit"]


def test_build_failure_is_recorded_in_result(workspace, tmp_path, monkeypatch):
    sandbox = Sandbox(workspace, tmp_path / "run")
    (tmp_path / "run").mkdir()
    failed = subprocess.CompletedProcess(args=[], returncode=1, stdout="", stderr="npm ERR!")
    monkeypatch.setattr(sandbox, "_build_image", lambda *args, **kwargs: failed)
    with pytest.raises(SandboxError):
        sandbox.build()
    assert sandbox.result.error.startswith("build of server image failed")


# -- optional database (D-022) ------------------------------------------------


def test_app_without_repair_yml_has_no_database(workspace):
    assert app_database(workspace) is None


def test_booking_app_declares_postgres(tmp_path):
    assert app_database(create_workspace(BOOKING_APP, tmp_path / "ws")) == "postgres"


@pytest.mark.parametrize(
    ("text", "expected"),
    [("database: postgres\n", "postgres"), ("start: npm start\n", None), ("", None)],
)
def test_app_database_values(workspace, text, expected):
    (workspace / ".repair.yml").write_text(text)
    assert app_database(workspace) == expected


@pytest.mark.parametrize("text", ["database: mysql\n", "database: [postgres\n"])
def test_unsupported_or_invalid_repair_yml_is_refused(workspace, text):
    (workspace / ".repair.yml").write_text(text)
    with pytest.raises(SandboxError):
        app_database(workspace)


def test_compose_adds_the_db_file_only_for_a_database_app(workspace, tmp_path, monkeypatch):
    calls = []

    def fake_docker(args, timeout, env=None, cwd=None):
        calls.append(args)
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr("repair.sandbox.sandbox._docker", fake_docker)
    Sandbox(workspace, tmp_path / "plain")._compose(["ps"], 10)
    booking = create_workspace(BOOKING_APP, tmp_path / "booking-ws")
    Sandbox(booking, tmp_path / "db")._compose(["ps"], 10)
    assert str(COMPOSE_DB_FILE) not in calls[0]
    assert calls[1][calls[1].index(str(COMPOSE_DB_FILE)) - 1] == "-f"


def test_db_is_on_its_own_internal_network():
    """D-023.21: the database shares a network with the app only, never with tests."""
    db = yaml.safe_load(COMPOSE_DB_FILE.read_text())
    base = yaml.safe_load(COMPOSE_FILE.read_text())
    assert db["services"]["db"]["networks"] == ["data"]
    assert db["networks"]["data"]["internal"] is True
    assert "data" in db["services"]["server"]["networks"]
    assert base["services"]["tests"]["networks"] == ["run"]
    assert "data" not in base["networks"]
