# CLAUDE.md

MSc thesis project (AGH, AIDA). Registered title (cannot change):
**"A multi-agent system for automatic detection and repair of a selected class of web application defects using LLMs and verification through regression testing."**

Full spec: `docs/spec.md`. Work plan: `docs/milestones.md`. Read both before any task.

## Who edits what (two Claude instances work on this repo)

- **Claude Code (you):** all code, configs, tests, benchmark apps. You own everything outside `docs/` plus `docs/progress.md`.
- **Claude in chat (architect):** owns `docs/spec.md`, `docs/milestones.md`. **Do not edit these.** If you think they are wrong or need a change, write it under "Questions / proposals" in `docs/progress.md` and tell the user.
- `docs/decisions.md`: append-only for both. Prefix each entry with the author (`[code]` or `[chat]`).
- `CLAUDE.md`: you may update the "Commands" section only.
- The user handles approvals and decides when a milestone is done.

## Working rules

1. One milestone at a time, in order. Don't start the next milestone until the user says so.
2. Plan first: show a short plan, wait for OK, then implement.
3. Every task ends with a verification command that passes (see each milestone's "Done when").
4. After finishing a task, update `docs/progress.md`: what was done, how to verify, known issues, open questions.
   Before reporting a milestone as done, run the `architect-reviewer` subagent (`.claude/agents/architect-reviewer.md`). Fix every violation it reports, then paste its final report into `docs/progress.md`. Put its "spec questions" under "Questions / proposals".
5. Commit after each working step with a clear message (`M2: sandbox runs docker compose with limits`).
6. Never modify or delete a test just to make it pass. Never touch `benchmark/hidden_tests/` except when creating a new benchmark bug.
7. Keep it simple. Prefer plain functions and small modules over frameworks and abstractions. No feature beyond the current milestone.
8. Log every LLM call (model, prompt tokens, completion tokens, latency, cost if known, agent role, run id) to JSONL. The thesis metrics depend on it.

## Stack

- System (backend): Python 3.12, uv, FastAPI, LangGraph, Pydantic, pytest, ruff, Playwright.
- LLM: provider-agnostic client in `backend/repair/llm/`. The first provider is OpenRouter (OpenAI-compatible API). The model is set by config/env, never hard-coded.
- Target apps (benchmark): Next.js (App Router) + TypeScript + npm, Docker Compose, PostgreSQL optional. Tests: Playwright Test (e2e) + Vitest (unit/API).
- Frontend of the system (late milestone): React + Vite + TypeScript.

## Commands

- `make install` — `uv sync` (creates `.venv`, installs dev deps)
- `make lint` — `ruff check .` + `ruff format --check .`
- `make format` — auto-fix lint issues and format
- `make test` — `pytest -m "not docker"` (tests in `backend/tests/` and `benchmark/tools/`; fast, no Docker)
- `make validate` — `benchmark/tools/validate.py`: builds each app/bug in Docker and checks regression/repro/hidden tests (needs Docker running; ~40 min for all 40 bugs warm). One app: `uv run python benchmark/tools/validate.py --app booking`
- `uv run python benchmark/tools/inject.py <BUG-ID> <workdir>` — copy an app and inject a bug
- `make test-docker` — sandbox + verification integration tests (Docker, ~15 min warm)
- `make sandbox-test APP=benchmark/apps/todo` — run an app's own suites in the sandbox (`python -m repair.sandbox <app-dir>`)

## Secrets

- `.env` is never committed. `.env.example` lists the variables.
- No production secrets anywhere. Target apps get test values only.
