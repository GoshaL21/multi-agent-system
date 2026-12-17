"""Structured sandbox results (spec §3 oracles, §9 Execution Time)."""

from typing import Literal

from pydantic import BaseModel, Field

TestStatus = Literal["passed", "failed", "skipped", "timedOut", "interrupted"]


class TestCase(BaseModel):
    __test__ = False  # not a pytest test class
    id: str  # "<file> > <title path>"
    file: str
    title: str
    status: TestStatus
    duration_ms: float = 0
    error: str | None = None


class TestRun(BaseModel):
    __test__ = False  # not a pytest test class
    name: str  # caller's label, e.g. "regression-e2e"
    runner: Literal["playwright", "vitest"]
    target: str | None = None  # test dir inside the container, None = app default
    exit_code: int | None = None
    duration_s: float = 0
    tests: list[TestCase] = Field(default_factory=list)
    load_errors: list[str] = Field(default_factory=list)  # config/compile errors, not assertions

    @property
    def passed(self) -> int:
        return sum(t.status == "passed" for t in self.tests)

    @property
    def failed(self) -> int:
        return sum(t.status in ("failed", "timedOut", "interrupted") for t in self.tests)

    @property
    def all_pass(self) -> bool:
        return not self.load_errors and self.failed == 0 and self.passed > 0

    @property
    def some_fail(self) -> bool:
        return not self.load_errors and self.failed > 0

    def summary(self) -> str:
        text = f"passed={self.passed} failed={self.failed}"
        if self.load_errors:
            text += f" load_errors={self.load_errors[:2]}"
        failing = [t.title for t in self.tests if t.status not in ("passed", "skipped")]
        if failing:
            text += f" failing={failing[:5]}"
        return text


class HttpEvent(BaseModel):
    """An HTTP response seen by the test browser or API client (only 5xx are kept)."""

    method: str
    url: str
    status: int
    test_id: str | None = None


class BrowserEvent(BaseModel):
    kind: Literal["console_error", "page_error"]
    text: str
    url: str | None = None
    test_id: str | None = None


class PhaseTimes(BaseModel):
    install_s: float = 0  # npm ci layers (≈0 when cached)
    build_s: float = 0  # app build + image assembly
    start_s: float = 0  # compose up until healthy
    test_s: dict[str, float] = Field(default_factory=dict)  # per TestRun name
    cache: Literal["warm", "cold"] | None = None  # cold = npm ci actually ran


class SandboxResult(BaseModel):
    project: str
    workspace: str
    mode: Literal["agent", "evaluation"]
    images: dict[str, str] = Field(default_factory=dict)  # service -> image id
    times: PhaseTimes = Field(default_factory=PhaseTimes)
    runs: list[TestRun] = Field(default_factory=list)
    http_5xx: list[HttpEvent] = Field(default_factory=list)
    browser_errors: list[BrowserEvent] = Field(default_factory=list)
    server_log: list[str] = Field(default_factory=list)
    error: str | None = None  # sandbox-level failure (build, start, timeout)
