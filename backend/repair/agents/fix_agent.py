"""Fix Agent (spec §5): one LLM role that edits the workspace copy with tools.

The tool loop is plain code (every call logged by LLMClient). Inputs are the
symptom report, the frozen repro tests and, on retries, feedback built from the
previous verification. The orchestrator turns the edits into a patch.
"""

import json
import time
from dataclasses import dataclass, field

from repair.llm import LLMClient

from .tools import TOOL_SPECS, WorkspaceTools

ROLE = "fix"
SYSTEM_PROMPT = """You are the Fix Agent of an automated repair system for a Next.js \
(App Router, TypeScript) web application. A defect was reported; a reproduction test \
that currently FAILS shows it. Your job: change the application code so that the \
reproduction test passes, without breaking existing behaviour.

Rules:
- Work only with the tools. Explore first (list_files, search, read_file), then make \
small, focused edits with edit_file (or create_file for a new file).
- Do not change tests, test configs, package.json/package-lock.json, next.config.*, \
tsconfig, lint configs, Docker files or .repair/: such changes are rejected.
- Keep valid inputs working: fix the root cause, do not special-case the test.
- Change as few files as possible.
- When done, call submit with a one-paragraph summary. Your edits are then built and \
verified by running the reproduction test and the existing test suites."""


@dataclass
class AttemptOutcome:
    # "submitted" | "no_tool_call" | "max_tool_calls" | "token_budget" | "time_budget"
    stop_reason: str
    summary: str
    changed: list[str]
    tool_calls: int
    tokens: int
    messages: list[dict] = field(default_factory=list)


def first_message(symptom_report: str, repro_tests: dict[str, str], feedback: str | None) -> str:
    parts = ["## Symptom report", symptom_report.strip(), "", "## Reproduction test(s)"]
    for path, text in sorted(repro_tests.items()):
        parts += [f"`{path}` (currently failing; read-only):", "```ts", text.strip(), "```"]
    if feedback:
        parts += ["", feedback]
    parts += ["", "Find the root cause in the application code and fix it."]
    return "\n".join(parts)


def run_attempt(
    client: LLMClient,
    tools: WorkspaceTools,
    symptom_report: str,
    repro_tests: dict[str, str],
    feedback: str | None,
    attempt: int,
    max_tool_calls: int,
    tokens_left: int,
    deadline: float | None = None,
) -> AttemptOutcome:
    """deadline: time.monotonic() value of the run's wall-time limit, checked before
    every LLM call (D-021.Q19)."""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": first_message(symptom_report, repro_tests, feedback)},
    ]
    tokens = calls = 0
    stop = "max_tool_calls"
    while calls < max_tool_calls:
        if deadline is not None and time.monotonic() >= deadline:
            stop = "time_budget"
            break
        response = client.chat(messages, TOOL_SPECS, role=ROLE, attempt=attempt)
        tokens += response.usage.total_tokens
        messages.append(response.message)
        tool_calls = response.message.get("tool_calls") or []
        if not tool_calls:
            stop = "no_tool_call"
            break
        for call in tool_calls:
            calls += 1
            name = call["function"]["name"]
            try:
                args = json.loads(call["function"].get("arguments") or "{}")
                result = tools.call(name, args if isinstance(args, dict) else {})
            except json.JSONDecodeError as e:
                result = f"error: arguments are not valid JSON: {e}"
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": result})
        if tools.submitted is not None:
            stop = "submitted"
            break
        if tokens >= tokens_left:
            stop = "token_budget"
            break
    summary = tools.submitted or str(messages[-1].get("content") or "")
    return AttemptOutcome(stop, summary, sorted(tools.changed), calls, tokens, messages)
