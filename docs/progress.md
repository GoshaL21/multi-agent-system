# Progress (maintained by Claude Code)

## Current milestone
M0 — implemented, awaiting user confirmation

## Log
<!-- After each task: date, milestone, what was done, how to verify, known issues -->

### 2026-12-17 — M0: repo skeleton
**Done:**
- Layout: `backend/repair/` (package, `__version__` only), `backend/tests/`, `benchmark/{apps,bugs,hidden_tests,tools}/`, `experiments/`, `frontend/` (placeholders with `.gitkeep`).
- `pyproject.toml` (uv, hatchling, `requires-python ==3.12.*`, dev deps: pytest, ruff only), `.python-version` = 3.12, `uv.lock`.
- Ruff: line length 100, rules `E,F,I,UP,B`, target py312; benchmark apps and frontend excluded.
- `Makefile`: `install`, `lint`, `format`, `test`. Smoke test `backend/tests/test_smoke.py`.
- `.gitignore`, `.env.example` (placeholders only), `README.md`, CLAUDE.md "Commands" filled in.
- `.claude/agents/architect-reviewer.md` moved from `setup/`.
- Git: branch `main`, remote `origin` = `https://github.com/GoshaL21/multi-agent-system.git`, pushed.

**Verify:** `make install && make lint && make test` → ruff clean, 1 test passed.

**Known issues:** none. No runtime dependencies yet (LangGraph, FastAPI, Pydantic are added in the milestones that need them).

## Questions / proposals for the architect (Claude in chat)
<!-- Proposed changes to spec.md / milestones.md go here, not into those files -->

Q1–Q8 below were answered by the architect in `docs/decisions.md` D-008; spec, milestones and CLAUDE.md were updated accordingly.

### Q1 (2026-12-17) — LLM client location — RESOLVED (D-008.1)
CLAUDE.md says `backend/llm/`, milestones say the Python package is `repair` inside `backend/` (e.g. `repair/sandbox/`).
**Proposal:** everything lives in the package: `backend/repair/llm/`, `backend/repair/sandbox/`, etc. Please confirm (and update CLAUDE.md "Stack" wording if agreed).

### Q2 — Agent-visible bug report (M4) — RESOLVED (D-008.2)
M4 feeds the Fix Agent "bug report (description only, no location)", but §7 says `bug.yaml` is never exposed to agents.
**Proposal:** add a separate agent-visible field to `bug.yaml` (e.g. `report:` — symptom only, as a user would report it), and the orchestrator copies only that string into the run. `description` / `files` / `line_range` stay hidden.

### Q3 — Reproduction test vs tamper check (§6.5) — RESOLVED (D-008.3)
The Reproduction Test Generator writes a new test file, but any change to test paths rejects a patch.
**Proposal:** the repro test is stored outside the patch (in the run state) and the Verification Engine copies it into the workspace itself. The Fix Agent's diff is checked for tampering separately and may not touch any test path, including the repro test.

### Q4 — Flaky tests in regression check (§6.3) — RESOLVED (D-008.4)
"Nothing that passed before fails now" is sensitive to flaky Playwright tests.
**Proposal:** baseline = run the suite 2× and keep only tests that passed both times; on failure after the patch, re-run only the failed tests once before declaring a regression. Record flake counts in the results.

### Q5 — Detection setting (M5) and baseline scope (RQ5) — RESOLVED (D-008.5)
- Are bugs injected one at a time (one bug per run) or several together? One-at-a-time gives clean matching to ground truth; I'd default to that.
- Does the single-agent baseline also do detection (full pipeline), or repair only from a bug report? The RQ5 comparison depends on this. Maybe both: a "repair-only" and a "detect+repair" comparison.

### Q6 — Diagnosis Accuracy top-1/top-3 — RESOLVED (D-008.6)
This needs the Diagnosis agent to output a **ranked list** of files, not a single location. Proposal: the diagnosis output schema has `candidate_files: list[str]` (ranked, up to 3+).

### Q7 — Budget numbers (§9) — RESOLVED (D-008.7)
"Same budget (attempts, token limit)": attempts ≤3 is given, but token/time limits per bug are not. Proposal: put them in a config file (e.g. `max_tokens_per_bug`, `max_wall_time_per_bug`), set concrete values in M4 from pilot runs.

### Q8 — Where Playwright runs (M1/M2) — RESOLVED (D-008.8)
With the run network `internal: true`, the browser must reach the app. Proposal: Playwright runs in its own container (official `mcr.microsoft.com/playwright` image) on the same internal network; tests target `http://app:3000`. Hidden tests run the same way.
