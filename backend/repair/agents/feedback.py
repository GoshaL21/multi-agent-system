"""Feedback for the next attempt, built ONLY from the visible verification result.

Never includes hidden tests, evaluation results or bug.yaml (other than the
symptom report, which the agent gets separately). Sources: the failing check,
repro/regression failure messages, tamper findings, apply errors, the build-log
tail and the server-log tail.
"""

from repair.verification.models import VerificationResult

MAX_MESSAGE_CHARS = 1500
MAX_FAILURES = 10
SERVER_LOG_LINES = 50


def _clip(text: str, limit: int = MAX_MESSAGE_CHARS) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[:limit] + "\n... (truncated)"


def feedback(result: VerificationResult, patch: str) -> str:
    failed = [c for c in result.checks if c.status == "fail"]
    lines = [f"## Previous attempt: {result.verdict}"]
    if failed:
        lines.append(f"Failed check: {failed[0].name}")
    if failed and failed[0].name == "changed_files":
        lines.append(failed[0].detail)
    if result.tamper_findings:
        lines.append("The patch was rejected because it touches protected or unsafe paths:")
        lines += [f"- {f.path}: {f.reason}" for f in result.tamper_findings]
    for check in failed:
        if check.name == "apply":
            lines += ["The patch could not be applied:", _clip(check.detail)]
    if result.build_log_tail:
        lines += [
            "The application failed to build. End of the build log:",
            "```",
            _clip(result.build_log_tail, 6000),
            "```",
        ]
    if result.failures:
        lines.append("Failing tests (the repro test must pass; existing tests must keep passing):")
        for f in result.failures[:MAX_FAILURES]:
            kind = "reproduction test" if f.suite == "repro" else f"existing {f.suite} test"
            lines += [f"- {kind}: {f.id}", "```", _clip(f.message), "```"]
        if len(result.failures) > MAX_FAILURES:
            lines.append(f"... and {len(result.failures) - MAX_FAILURES} more")
    if result.server_log_tail and result.built:
        tail = result.server_log_tail[-SERVER_LOG_LINES:]
        lines += ["End of the server log:", "```", _clip("\n".join(tail), 6000), "```"]
    if patch.strip():
        lines += [
            "The patch of that attempt (it is NOT applied now: you start again from the "
            "original code):",
            "```diff",
            _clip(patch, 8000),
            "```",
        ]
    else:
        lines.append("That attempt changed no files.")
    return "\n".join(lines)
