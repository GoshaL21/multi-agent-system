# multi-agent-system

MSc thesis project (AGH, AIDA): *A multi-agent system for automatic detection and repair of a selected class of web application defects using LLMs and verification through regression testing.*

The system detects input-handling and error-handling defects in Next.js applications, diagnoses and patches them with LLM agents, and accepts a patch only if it passes deterministic regression-test-based verification.

See `docs/spec.md` (specification), `docs/milestones.md` (work plan), `docs/progress.md` (status).

## Layout

```
backend/repair/     Python package (orchestrator, agents, sandbox, verification)
backend/tests/      pytest tests
benchmark/apps/     correct benchmark apps (Next.js)
benchmark/bugs/     injected bugs (bug.yaml, inject.patch)
benchmark/hidden_tests/  evaluation-only tests, never shown to agents
benchmark/tools/    inject / validate scripts
experiments/        experiment runner and results
frontend/           web UI (later milestone)
docs/               spec, milestones, decisions, progress
```

## Setup

Requires Python 3.12 and [uv](https://docs.astral.sh/uv/).

```
make install   # uv sync
make lint      # ruff check + format check
make test      # pytest
make format    # auto-fix lint and formatting
```

Copy `.env.example` to `.env` for LLM credentials (needed from M4 on).
