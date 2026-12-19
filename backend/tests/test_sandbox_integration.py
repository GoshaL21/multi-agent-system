"""Sandbox integration tests (Docker). Run with `make test-docker`.

M2 "Done when": start `todo` with BUG-TODO-001 injected, run its test suite,
return structured results, and clean up.
"""

import json
import re
import shutil
import subprocess
import sys
import uuid

import pytest
from repair.sandbox import (
    ForbiddenContentError,
    Sandbox,
    SandboxError,
    cleanup_stale,
    create_workspace,
)
from repair.sandbox.workspace import BENCHMARK_DIR, HIDDEN_DIR, REPO_ROOT

sys.path.insert(0, str(BENCHMARK_DIR / "tools"))
from inject import inject  # noqa: E402

pytestmark = pytest.mark.docker
FIXTURE_APP = REPO_ROOT / "backend" / "tests" / "fixtures" / "oracle-app"


def docker(*args: str) -> str:
    return subprocess.run(["docker", *args], capture_output=True, text=True, check=True).stdout


def leftovers(project: str) -> list[str]:
    """Containers, networks, volumes and images still belonging to a project."""
    label = f"label=com.docker.compose.project={project}"
    found = docker("ps", "-aq", "--filter", label).split()
    found += docker("network", "ls", "-q", "--filter", label).split()
    found += docker("volume", "ls", "-q", "--filter", label).split()
    found += docker("images", "-q", "--filter", f"label=repair.project={project}").split()
    return found


def test_todo_with_bug_001(tmp_path):
    workspace = tmp_path / "ws"
    inject("BUG-TODO-001", workspace)
    repro = workspace / ".repair" / "repro"
    repro.mkdir(parents=True)
    shutil.copy(BENCHMARK_DIR / "bugs" / "BUG-TODO-001" / "repro.spec.ts", repro)

    with Sandbox(workspace, tmp_path / "run", name="it-bug-001") as sb:
        sb.build()
        sb.start()
        unit = sb.run_vitest("regression-unit")
        e2e = sb.run_playwright("regression-e2e")
        repro_run = sb.run_playwright("repro", repro)

        # Agent mode: hidden tests can't be mounted even on a live sandbox.
        with pytest.raises(ForbiddenContentError):
            sb.run_playwright("hidden", HIDDEN_DIR / "BUG-TODO-001")

        # Run phase has no internet.
        probe = sb.exec(
            [
                "node",
                "-e",
                "fetch('https://registry.npmjs.org').then(()=>process.exit(0))"
                ".catch(()=>process.exit(3))",
            ]
        )
        assert probe.returncode == 3

        # Limits and hardening of the app container (spec §7).
        server_id = docker(
            "ps",
            "-q",
            "--filter",
            f"label=com.docker.compose.project={sb.project}",
            "--filter",
            "label=com.docker.compose.service=server",
        ).strip()
        info = json.loads(docker("inspect", server_id))[0]
        host = info["HostConfig"]
        assert info["Config"]["User"] == "node"
        assert host["ReadonlyRootfs"] is True
        assert host["NanoCpus"] == 1_000_000_000
        assert host["Memory"] == 512 * 1024 * 1024
        assert host["CapDrop"] == ["ALL"]
        assert "no-new-privileges:true" in host["SecurityOpt"]
        networks = list(info["NetworkSettings"]["Networks"])
        assert networks == [f"{sb.project}_data"]  # D-023.21: only the app's data network
        assert json.loads(docker("network", "inspect", networks[0]))[0]["Internal"] is True
        # The tests container reaches the app but cannot even resolve the database.
        assert sb.exec(["getent", "hosts", "server"]).returncode == 0
        assert sb.exec(["getent", "hosts", "db"]).returncode != 0
        project = sb.project

    result = sb.result
    assert unit.all_pass and unit.passed == 10, unit.summary()
    assert e2e.all_pass and e2e.passed == 6, e2e.summary()
    assert repro_run.some_fail, repro_run.summary()
    assert [t.status for t in repro_run.tests] == ["failed"]

    # Structured implicit-oracle signals.
    assert any(
        h.method == "POST"
        and h.url.endswith("/api/todos")
        and h.status == 500
        and h.test_id
        and "repro" in h.test_id
        for h in result.http_5xx
    ), result.http_5xx
    assert any("TypeError" in line for line in result.server_log)

    # Phase times and cache state.
    times = result.times
    assert times.cache in ("warm", "cold")
    assert times.build_s > 0 and times.start_s > 0
    assert set(times.test_s) == {"regression-unit", "regression-e2e", "repro"}

    # Results persisted and everything cleaned up.
    saved = json.loads((tmp_path / "run" / "sandbox.json").read_text())
    assert saved["project"] == project and len(saved["runs"]) == 3
    assert leftovers(project) == []


def test_oracle_fixture_signals(tmp_path):
    workspace = create_workspace(FIXTURE_APP, tmp_path / "ws")
    with Sandbox(workspace, tmp_path / "run", name="it-oracles") as sb:
        sb.build()
        sb.start()
        run = sb.run_playwright("e2e")
    assert run.all_pass, run.summary()
    kinds = {(b.kind, b.text) for b in sb.result.browser_errors}
    assert ("console_error", "fixture: console error") in kinds
    assert any(k == "page_error" and "uncaught page error" in t for k, t in kinds)
    assert any(h.url.endswith("/api/boom") and h.status == 500 for h in sb.result.http_5xx)
    assert any("fixture: server boom" in line for line in sb.result.server_log)
    assert leftovers(sb.project) == []


def test_source_change_reuses_install_layer(tmp_path):
    """Second build after a source-only change: npm ci is cached (warm)."""
    first = create_workspace(FIXTURE_APP, tmp_path / "ws1")
    with Sandbox(first, tmp_path / "run1", name="it-cache-1") as sb:
        sb.build()

    second = create_workspace(FIXTURE_APP, tmp_path / "ws2")
    page = second / "app" / "page.tsx"
    # Unique change, so the build layer can't come from an earlier test run's cache.
    page.write_text(page.read_text().replace("oracle-app", f"oracle-app {uuid.uuid4().hex}"))
    with Sandbox(second, tmp_path / "run2", name="it-cache-2") as sb:
        sb.build()
    assert sb.result.times.cache == "warm"
    assert sb.result.times.install_s == 0
    log = (tmp_path / "run2" / "build-server.log").read_text()
    # npm ci layer cached, source/build layer rebuilt (BuildKit truncates long step names).
    assert re.search(r"\[deps \d/\d\] RUN npm ci.*\n#\d+ CACHED", log)
    assert "[app 2/2] RUN" in log and "Route (app)" in log


def test_cleanup_after_failure(tmp_path):
    workspace = create_workspace(FIXTURE_APP, tmp_path / "ws")
    with pytest.raises(RuntimeError, match="boom"):
        with Sandbox(workspace, tmp_path / "run", name="it-fail") as sb:
            sb.build()
            sb.start()
            raise RuntimeError("boom")
    assert sb.result.error == "RuntimeError: boom"
    assert leftovers(sb.project) == []


def test_cleanup_stale_removes_old_projects():
    project = "repair-stale-test-0000"
    docker(
        "run",
        "-d",
        "--label",
        "repair.sandbox=1",
        "--label",
        f"com.docker.compose.project={project}",
        "node:22-alpine",
        "sleep",
        "300",
    )
    assert leftovers(project)
    # Narrow prefix: only this test's project is touched (safe next to other sandboxes).
    assert cleanup_stale(max_age_s=0, prefix="repair-stale-test-") == [project]
    assert leftovers(project) == []


def test_build_step_has_no_network(tmp_path):
    """Only npm ci may use the network; `npm run build` runs with --network=none (D-014.15)."""
    workspace = create_workspace(FIXTURE_APP, tmp_path / "ws")
    package = json.loads((workspace / "package.json").read_text())
    probe = (
        "node -e \"fetch('https://registry.npmjs.org')"
        ".then(()=>process.exit(0)).catch(()=>{console.error('NO-NETWORK');process.exit(7)})\""
    )
    package["scripts"]["build"] = f"{probe} && next build"
    (workspace / "package.json").write_text(json.dumps(package, indent=2))
    with Sandbox(workspace, tmp_path / "run", name="it-no-net") as sb:
        with pytest.raises(SandboxError, match="build of server image failed"):
            sb.build()
    assert "NO-NETWORK" in (tmp_path / "run" / "build-server.log").read_text()
    assert leftovers(sb.project) == []


def test_booking_app_with_postgres(tmp_path):
    """D-022: the sandbox-owned database starts with the app, hardened, on its own
    internal network shared only with the app (D-023.21), empty for every sandbox,
    and is removed at teardown."""
    workspace = create_workspace(BENCHMARK_DIR / "apps" / "booking", tmp_path / "ws")
    with Sandbox(workspace, tmp_path / "run", name="it-booking") as sb:
        sb.build()
        sb.start()
        e2e = sb.run_playwright("regression-e2e")
        db_id = docker(
            "ps",
            "-q",
            "--filter",
            f"label=com.docker.compose.project={sb.project}",
            "--filter",
            "label=com.docker.compose.service=db",
        ).strip()
        info = json.loads(docker("inspect", db_id))[0]
        host = info["HostConfig"]
        assert info["Config"]["User"] == "70:70"
        assert host["ReadonlyRootfs"] is True
        assert host["CapDrop"] == ["ALL"]
        assert "no-new-privileges:true" in host["SecurityOpt"]
        assert not host["PortBindings"]
        assert "/var/lib/postgresql/data" in host["Tmpfs"]
        networks = list(info["NetworkSettings"]["Networks"])
        assert networks == [f"{sb.project}_data"]  # D-023.21: only the app's data network
        assert json.loads(docker("network", "inspect", networks[0]))[0]["Internal"] is True
        # The tests container reaches the app but cannot even resolve the database.
        assert sb.exec(["getent", "hosts", "server"]).returncode == 0
        assert sb.exec(["getent", "hosts", "db"]).returncode != 0
        project = sb.project
    assert e2e.all_pass and e2e.passed == 10, e2e.summary()
    assert (tmp_path / "run" / "db.log").is_file()
    assert leftovers(project) == []
