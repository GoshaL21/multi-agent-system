"""Parse test-runner JSON reports and Playwright traces into models."""

import json
import re
import zipfile
from pathlib import Path

from .models import BrowserEvent, HttpEvent, TestCase, TestRun

ANSI = re.compile(r"\x1b\[[0-9;]*m")


def _clean(text: str | None, limit: int = 2000) -> str | None:
    return ANSI.sub("", text)[:limit] if text else None


def _first_line(text: str) -> str:
    lines = (_clean(text) or "").strip().splitlines()
    return lines[0] if lines else "error"


def parse_playwright_report(data: dict, run: TestRun) -> dict[str, str]:
    """Fill run.tests / run.load_errors. Returns {test id: trace path in container}."""
    traces: dict[str, str] = {}
    run.load_errors += [_first_line(e.get("message", "")) for e in data.get("errors", [])]

    def walk(suite: dict, titles: list[str]) -> None:
        for spec in suite.get("specs", []):
            path = [*titles, spec.get("title", "?")]
            file = spec.get("file") or suite.get("file") or "?"
            for test in spec.get("tests", []):
                results = test.get("results") or [{}]
                last = results[-1]
                default = "skipped" if test.get("status") == "skipped" else "failed"
                status = last.get("status") or default
                test_id = f"{file} > {' > '.join(path)}"
                if len(spec.get("tests", [])) > 1:
                    test_id += f" [{test.get('projectName', '')}]"
                error = last.get("error") or {}
                run.tests.append(
                    TestCase(
                        id=test_id,
                        file=file,
                        title=" > ".join(path),
                        status=status,
                        duration_ms=sum(r.get("duration", 0) for r in results),
                        error=_clean(error.get("message")),
                    )
                )
                for attachment in last.get("attachments", []):
                    if attachment.get("name") == "trace" and attachment.get("path"):
                        traces[test_id] = attachment["path"]
        for child in suite.get("suites", []):
            # File-level suites have the file name as title: don't repeat it.
            is_file_suite = child.get("title") == child.get("file")
            walk(child, titles if is_file_suite else [*titles, child["title"]])

    for suite in data.get("suites", []):
        walk(suite, [])
    return traces


VITEST_STATUS = {
    "passed": "passed",
    "failed": "failed",
    "skipped": "skipped",
    "pending": "skipped",
    "todo": "skipped",
}


def parse_vitest_report(data: dict, run: TestRun, root: str = "/app/") -> None:
    for result in data.get("testResults", []):
        file = result.get("name", "?").removeprefix(root)
        assertions = result.get("assertionResults", [])
        if result.get("status") == "failed" and not assertions:
            run.load_errors.append(_first_line(result.get("message") or "suite failed to load"))
        for a in assertions:
            title = " > ".join([*a.get("ancestorTitles", []), a.get("title", "?")])
            failures = a.get("failureMessages") or []
            run.tests.append(
                TestCase(
                    id=f"{file} > {title}",
                    file=file,
                    title=title,
                    status=VITEST_STATUS.get(a.get("status"), "failed"),
                    duration_ms=a.get("duration") or 0,
                    error=_clean("\n".join(failures)) if failures else None,
                )
            )


def _find_message(value: object) -> str | None:
    """First 'message' string anywhere in a nested trace payload."""
    if isinstance(value, dict):
        if isinstance(value.get("message"), str):
            return value["message"]
        for child in value.values():
            found = _find_message(child)
            if found:
                return found
    if isinstance(value, list):
        for child in value:
            found = _find_message(child)
            if found:
                return found
    return None


def parse_trace(trace_zip: Path, test_id: str | None) -> tuple[list[HttpEvent], list[BrowserEvent]]:
    """5xx responses, console errors and page errors recorded in a Playwright trace."""
    http: list[HttpEvent] = []
    browser: list[BrowserEvent] = []
    with zipfile.ZipFile(trace_zip) as archive:
        for name in archive.namelist():
            if not name.endswith((".trace", ".network")):
                continue
            for line in archive.read(name).decode("utf-8", "replace").splitlines():
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                kind = event.get("type")
                if kind == "resource-snapshot":
                    snapshot = event.get("snapshot", {})
                    status = snapshot.get("response", {}).get("status", 0)
                    if status >= 500:
                        request = snapshot.get("request", {})
                        http.append(
                            HttpEvent(
                                method=request.get("method", "?"),
                                url=request.get("url", "?"),
                                status=status,
                                test_id=test_id,
                            )
                        )
                elif kind == "console" and event.get("messageType") == "error":
                    browser.append(
                        BrowserEvent(
                            kind="console_error",
                            text=_clean(event.get("text"), 500) or "",
                            url=(event.get("location") or {}).get("url"),
                            test_id=test_id,
                        )
                    )
                elif kind == "event" and event.get("method") == "pageError":
                    browser.append(
                        BrowserEvent(
                            kind="page_error",
                            text=_clean(_find_message(event.get("params")), 500) or "page error",
                            test_id=test_id,
                        )
                    )
    return http, browser


def load_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return None
