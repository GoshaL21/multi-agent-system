"""Sandbox Manager (spec §5, §7): build, start, test and tear down one workspace.

Usage:
    with Sandbox(workspace, run_dir) as sb:      # mode="agent" by default
        sb.build()
        sb.start()
        sb.run_vitest("regression-unit")
        sb.run_playwright("regression-e2e")
        sb.run_playwright("repro", workspace / ".repair/repro")
    sb.result  # SandboxResult, also written to run_dir/sandbox.json

mode="evaluation" is required to mount test dirs from outside the workspace
(hidden tests). It is only for benchmark tooling, never for agent tools.
"""

import json
import os
import re
import subprocess
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import yaml

from .models import SandboxResult, TestRun
from .results import load_json, parse_playwright_report, parse_trace, parse_vitest_report
from .workspace import BENCHMARK_DIR, ForbiddenContentError, check_clean, check_mount, is_inside

DOCKER_DIR = Path(__file__).parent / "docker"
COMPOSE_FILE = DOCKER_DIR / "compose.yml"
COMPOSE_DB_FILE = DOCKER_DIR / "compose.db.yml"
DATABASES = ("postgres",)
PROJECT_PREFIX = "repair-"
LABEL = "repair.sandbox=1"

BUILD_TIMEOUT = 900
START_TIMEOUT = 120
TEST_TIMEOUT = 600
STALE_AFTER_S = 2 * 3600

Mode = Literal["agent", "evaluation"]


class SandboxError(Exception):
    """Build/start/test infrastructure failed (not a test failure)."""


def _docker(args: list[str], timeout: int, env: dict | None = None, cwd: Path | None = None):
    return subprocess.run(
        ["docker", *args], capture_output=True, text=True, timeout=timeout, env=env, cwd=cwd
    )


def app_database(workspace: Path) -> str | None:
    """`database:` from the app's .repair.yml (D-022): a sandbox-owned service or None.

    Only this key is read for now; the other .repair.yml keys (spec §4) come with M8.
    """
    path = workspace / ".repair.yml"
    if not path.is_file():
        return None
    try:
        config = yaml.safe_load(path.read_text()) or {}
    except yaml.YAMLError as e:
        raise SandboxError(f".repair.yml is not valid YAML: {e}") from e
    database = config.get("database") if isinstance(config, dict) else None
    if database is not None and database not in DATABASES:
        raise SandboxError(f".repair.yml: unsupported database {database!r} (known: postgres)")
    return database


def playwright_version(workspace: Path) -> str:
    """Version of @playwright/test pinned in the app's package-lock.json."""
    lock = load_json(workspace / "package-lock.json") or {}
    packages = lock.get("packages", {})
    for name in ("node_modules/@playwright/test", "node_modules/playwright"):
        if name in packages:
            return packages[name]["version"]
    raise SandboxError("package-lock.json does not pin @playwright/test")


def npm_ci_seconds(build_log: str) -> tuple[float, bool]:
    """(seconds spent in `RUN npm ci`, whether it ran) from `--progress=plain` output."""
    steps = set(re.findall(r"^#(\d+) \[[^\]]*\] RUN npm ci", build_log, re.M))
    seconds, ran = 0.0, False
    for step in steps:
        done = re.search(rf"^#{step} DONE ([\d.]+)s", build_log, re.M)
        if done:
            seconds += float(done.group(1))
            ran = True
    return seconds, ran


def cleanup_stale(max_age_s: float = STALE_AFTER_S, prefix: str = PROJECT_PREFIX) -> list[str]:
    """Tear down sandbox projects older than max_age_s. Returns their names.

    With the default prefix, unused labelled networks/volumes/images older than
    max_age_s are pruned too. A narrower prefix (tests) touches only its projects.
    """
    ids = _docker(["ps", "-aq", "--filter", f"label={LABEL}"], 60).stdout.split()
    oldest: dict[str, float] = {}
    containers: dict[str, list[str]] = {}
    if ids:
        for info in json.loads(_docker(["inspect", *ids], 60).stdout or "[]"):
            project = (info.get("Config", {}).get("Labels") or {}).get("com.docker.compose.project")
            created = datetime.fromisoformat(info["Created"][:19]).replace(tzinfo=UTC).timestamp()
            if project and project.startswith(prefix):
                oldest[project] = min(created, oldest.get(project, created))
                containers.setdefault(project, []).append(info["Id"])
    now = time.time()
    stale = sorted(p for p, created in oldest.items() if now - created > max_age_s)
    env = {**os.environ, "SERVER_IMAGE": "none", "TESTS_IMAGE": "none"}
    for project in stale:
        _docker(["rm", "-f", "-v", *containers[project]], 120)
        _docker(
            [
                "compose",
                "-p",
                project,
                "-f",
                str(COMPOSE_FILE),
                "--profile",
                "tests",
                "down",
                "-v",
                "--remove-orphans",
                "-t",
                "2",
            ],
            120,
            env=env,
        )
    if prefix != PROJECT_PREFIX:
        return stale
    until = f"{int(max_age_s)}s"
    for kind in ("network", "volume", "image"):
        args = [kind, "prune", "-f", "--filter", f"label={LABEL}"]
        if kind != "volume":  # volume prune has no "until" filter
            args += ["--filter", f"until={until}"]
        if kind == "image":
            args.insert(2, "-a")
        _docker(args, 120)
    return stale


class Sandbox:
    def __init__(
        self,
        workspace: Path,
        run_dir: Path,
        mode: Mode = "agent",
        name: str = "run",
        ignore_scripts: bool = True,
    ):
        # Agent tools must only ever construct agent-mode sandboxes (D-012.1);
        # evaluation mode is for benchmark tooling (hidden-test mounts).
        if mode not in ("agent", "evaluation"):
            raise ValueError(f"unknown sandbox mode: {mode}")
        self.workspace = workspace.resolve()
        if mode == "agent" and is_inside(self.workspace, BENCHMARK_DIR):
            raise ForbiddenContentError("agent-mode workspace must not be inside benchmark/")
        self.run_dir = run_dir.resolve()
        self.mode = mode
        self.ignore_scripts = ignore_scripts
        slug = re.sub(r"[^a-z0-9-]", "-", name.lower())[:30]
        self.project = f"{PROJECT_PREFIX}{slug}-{uuid.uuid4().hex[:8]}"
        self.images = {
            "server": f"{self.project}-server:latest",
            "tests": f"{self.project}-tests:latest",
        }
        self.database = app_database(self.workspace)
        self.result = SandboxResult(project=self.project, workspace=str(self.workspace), mode=mode)
        self._started = False
        self._runs = 0

    # -- lifecycle -----------------------------------------------------------

    def __enter__(self) -> "Sandbox":
        cleanup_stale()
        self.run_dir.mkdir(parents=True, exist_ok=True)
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if exc is not None and self.result.error is None:
            self.result.error = f"{exc_type.__name__}: {exc}"
        self.teardown()

    def _fail(self, message: str) -> SandboxError:
        """Record an infrastructure failure in the result (-> sandbox.json)."""
        if self.result.error is None:
            self.result.error = message
        return SandboxError(message)

    def _env(self) -> dict:
        return {
            **os.environ,
            "SERVER_IMAGE": self.images["server"],
            "TESTS_IMAGE": self.images["tests"],
        }

    def _compose(self, args: list[str], timeout: int) -> subprocess.CompletedProcess:
        files = ["-f", str(COMPOSE_FILE)]
        if self.database:
            files += ["-f", str(COMPOSE_DB_FILE)]
        base = ["compose", "-p", self.project, *files, "--profile", "tests"]
        return _docker([*base, *args], timeout, env=self._env(), cwd=self.run_dir)

    def build(self) -> None:
        """Install + build both images from the (checked) workspace."""
        check_clean(self.workspace)
        flags = "--ignore-scripts" if self.ignore_scripts else ""
        try:
            version = playwright_version(self.workspace)
        except SandboxError as e:
            raise self._fail(str(e)) from e
        started = time.monotonic()
        install_s, npm_ran = 0.0, False
        for service, target in (("server", "app"), ("tests", "tests")):
            dockerfile = DOCKER_DIR / f"{service}.Dockerfile"
            proc = self._build_image(
                [
                    "build",
                    "--progress=plain",
                    "-f",
                    str(dockerfile),
                    "--target",
                    target,
                    "-t",
                    self.images[service],
                    "--label",
                    LABEL,
                    "--label",
                    f"repair.project={self.project}",
                    "--build-arg",
                    f"NPM_CI_FLAGS={flags}",
                    "--build-arg",
                    f"PLAYWRIGHT_VERSION={version}",
                    str(self.workspace),
                ],
                service,
            )
            (self.run_dir / f"build-{service}.log").write_text(proc.stderr)
            if proc.returncode != 0:
                tail = "\n".join(proc.stderr.splitlines()[-30:])
                raise self._fail(f"build of {service} image failed:\n{tail}")
            seconds, ran = npm_ci_seconds(proc.stderr)
            install_s += seconds
            npm_ran = npm_ran or ran
            image_id = _docker(["image", "inspect", "-f", "{{.Id}}", self.images[service]], 60)
            self.result.images[service] = image_id.stdout.strip()
        times = self.result.times
        times.install_s = round(install_s, 2)
        times.build_s = round(time.monotonic() - started - install_s, 2)
        times.cache = "cold" if npm_ran else "warm"

    def _build_image(self, args: list[str], service: str) -> subprocess.CompletedProcess:
        try:
            return _docker(args, BUILD_TIMEOUT)
        except subprocess.TimeoutExpired as e:
            raise self._fail(f"build of {service} image timed out after {BUILD_TIMEOUT}s") from e

    def start(self) -> None:
        started = time.monotonic()
        self._started = True
        try:
            proc = self._compose(
                ["up", "-d", "--wait", "--wait-timeout", str(START_TIMEOUT), "server"],
                START_TIMEOUT + 30,
            )
        except subprocess.TimeoutExpired as e:
            raise self._fail(f"server start timed out after {START_TIMEOUT}s") from e
        self.result.times.start_s = round(time.monotonic() - started, 2)
        if proc.returncode != 0:
            self.collect_logs()
            raise self._fail(f"server did not become healthy: {proc.stderr.strip()[-500:]}")

    def collect_logs(self) -> None:
        proc = self._compose(["logs", "--no-color", "--timestamps", "server"], 60)
        lines = [re.sub(r"^server-\d+\s+\|\s?", "", line) for line in proc.stdout.splitlines()]
        self.result.server_log = lines
        (self.run_dir / "server.log").write_text("\n".join(lines) + "\n")
        if self.database:  # for debugging only; not part of the result
            db = self._compose(["logs", "--no-color", "--timestamps", "db"], 60)
            (self.run_dir / "db.log").write_text(db.stdout)

    def teardown(self) -> None:
        """Always safe to call; removes containers, network, volumes and image tags."""
        steps = [
            lambda: self._started and self.collect_logs(),
            lambda: self._compose(["down", "-v", "--remove-orphans", "-t", "2"], 120),
            lambda: _docker(["image", "rm", "-f", *self.images.values()], 120),
        ]
        for step in steps:  # each step runs even if an earlier one fails
            try:
                step()
            except (subprocess.SubprocessError, OSError) as e:
                if self.result.error is None:
                    self.result.error = f"teardown: {e}"
        self._started = False
        (self.run_dir / "sandbox.json").write_text(self.result.model_dump_json(indent=2))

    # -- running things ------------------------------------------------------

    def _results_dir(self, name: str) -> Path:
        self._runs += 1
        path = self.run_dir / "tests" / f"{self._runs:02d}-{re.sub(r'[^A-Za-z0-9_.-]', '-', name)}"
        path.mkdir(parents=True)
        path.chmod(0o777)  # container user (pwuser) must be able to write
        return path

    def _run_tests(self, results: Path, mounts: list[str], env: list[str], cmd: list[str]):
        args = ["run", "--rm", "-T", "-v", f"{results}:/results", *mounts, *env, "tests", *cmd]
        try:
            return self._compose(args, TEST_TIMEOUT)
        except subprocess.TimeoutExpired as e:
            raise self._fail(f"test run timed out after {TEST_TIMEOUT}s") from e

    def run_playwright(self, name: str, test_dir: Path | None = None) -> TestRun:
        """Run Playwright with the sandbox wrapper config. test_dir: host dir to mount."""
        results = self._results_dir(name)
        mounts = ["-v", f"{DOCKER_DIR}:/app/.sandbox:ro"]
        env: list[str] = []
        target = None
        if test_dir is not None:
            test_dir = test_dir.resolve()
            check_mount(test_dir, self.mode, self.workspace)
            target = f"/app/.extra/{re.sub(r'[^A-Za-z0-9_.-]', '-', name)}"
            mounts += ["-v", f"{test_dir}:{target}:ro"]
            env = ["-e", f"SANDBOX_TEST_DIR={target}"]
        started = time.monotonic()
        proc = self._run_tests(
            results,
            mounts,
            env,
            ["npx", "playwright", "test", "-c", ".sandbox/playwright.sandbox.config.ts"],
        )
        run = TestRun(name=name, runner="playwright", target=target, exit_code=proc.returncode)
        run.duration_s = round(time.monotonic() - started, 2)
        (results / "output.log").write_text(proc.stdout + proc.stderr)
        report = load_json(results / "playwright.json")
        if report is None:
            run.load_errors.append(f"no Playwright report (exit {proc.returncode})")
        else:
            traces = parse_playwright_report(report, run)
            for test_id, container_path in traces.items():
                host = results / Path(container_path).relative_to("/results")
                if host.is_file():
                    http, browser = parse_trace(host, test_id)
                    self.result.http_5xx += http
                    self.result.browser_errors += browser
        self._record(run)
        return run

    def run_vitest(self, name: str) -> TestRun:
        results = self._results_dir(name)
        started = time.monotonic()
        proc = self._run_tests(
            results,
            [],
            [],
            ["npx", "vitest", "run", "--reporter=json", "--outputFile=/results/vitest.json"],
        )
        run = TestRun(name=name, runner="vitest", exit_code=proc.returncode)
        run.duration_s = round(time.monotonic() - started, 2)
        (results / "output.log").write_text(proc.stdout + proc.stderr)
        report = load_json(results / "vitest.json")
        if report is None:
            run.load_errors.append(f"no Vitest report (exit {proc.returncode})")
        else:
            parse_vitest_report(report, run)
        self._record(run)
        return run

    def exec(self, cmd: list[str], timeout: int = 120) -> subprocess.CompletedProcess:
        """Run a command in a fresh tests container on the run network."""
        return self._compose(["run", "--rm", "-T", "tests", *cmd], timeout)

    def _record(self, run: TestRun) -> None:
        self.result.runs.append(run)
        self.result.times.test_s[run.name] = run.duration_s
