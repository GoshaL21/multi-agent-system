# Milestones

Principle: build the **measuring stick first** (benchmark + verification), then the agents that are measured with it. The UI comes last.
Do one milestone at a time. The user confirms completion.

## M0 — Repo skeleton
- Layout: `backend/` (Python package `repair`), `benchmark/{apps,bugs,hidden_tests,tools}`, `experiments/`, `frontend/` (empty placeholder), `docs/`.
- `pyproject.toml` (uv), ruff, pytest, `.gitignore`, `.env.example`, `README.md`, `Makefile` with `test`, `lint`.
- `git init` (branch `main`), first commit, remote `origin` = `https://github.com/GoshaL21/multi-agent-system.git`, push.
- From now on: push after each completed milestone.
- **Done when:** `make lint && make test` pass (with a smoke test) and `main` is on GitHub.

## M1 — First benchmark app + 3 bugs
- `benchmark/apps/todo`: Next.js App Router + TS, API routes (`/api/todos` CRUD), one form page, file- or in-memory storage (no DB yet). (Docker files were later replaced by sandbox-owned templates, see D-012.)
- Regression tests: Vitest for API handlers, Playwright Test for UI flows. All pass on the correct app.
- 3 bugs (`BUG-TODO-001..003`) with `bug.yaml` (incl. `symptom_report`), `inject.patch`, a reference repro test (`repro.spec.ts`, agent-visible in repair-only mode), and hidden tests (different from the repro test), each using a different mutation operator.
- `benchmark/tools/inject.py <BUG-ID> <workdir>`: copy the app, apply the patch. `benchmark/tools/validate.py`: for each bug, its hidden tests fail with the bug and pass without it.
- **Done when:** `validate.py` passes for all 3 bugs.

## M2 — Sandbox Manager
- `repair/sandbox/`: create a run workspace, compose up with CPU/RAM limits, non-root, internal network for the run phase, health-wait, run a command, collect logs (app, browser, test output), teardown.
- **Done when:** a pytest integration test starts `todo` with BUG-TODO-001 injected, runs its test suite, returns structured results, and cleans up.

## M3 — Verification Engine (deterministic, no LLM)
- `verify(workspace, patch, repro_tests, baseline_results) -> VerificationResult` implementing spec §6 (build, repro, regression, impact placeholder, tamper check).
- Baseline run: record which tests pass before the patch.
- Protected paths include test files, `playwright.config.*`, `vitest.config.*`, `package.json` scripts, `tsconfig*.json`, lint configs, `.repair/`, and any Docker/compose files.
- The verify decision uses only the build, repro, regression, impact (placeholder) and tamper checks. Hidden tests are **not** part of `verify()`. A separate `evaluate()` (evaluation mode only) runs the hidden tests after a VERIFIED result and stores them separately. This is the overfitting measurement for RQ3/RQ4.
- **Done when:** for each of the 3 bugs: injected → FAIL; reference fix → VERIFIED (and `evaluate()` passes its hidden tests); a patch that edits a test file or a test config → REJECTED (tamper); an over-strict "fix" for BUG-TODO-001 (e.g. rejecting 200-char titles) → FAIL via the regression suite; a flaky-test scenario is handled as spec §6 says.

## M4 — Minimal LangGraph repair loop
- LLM client + JSONL call logging + config.
- `config/budget.yaml`; pilot runs to set its values (record in decisions.md).
- Graph: `symptom_report` from bug.yaml (nothing else from bug.yaml) + frozen repro test (for M4 use the bug's reference repro test copied into `.repair/repro/`, not the hidden tests) → Fix Agent (tools: list/read/search files, write patch) → Verification → retry ≤3 → result.
- Run results saved to `experiments/runs/<run-id>/` (state, patches, verification, LLM log).
- **Done when:** runs end-to-end on all 3 bugs and produces a results JSON (success is not required, a correct pipeline is).

## M5 — Detection
- Explorer agent (map pages/forms/API), Functional Tester agent (negative/boundary inputs, implicit oracles §3), Issue Manager (dedupe), Reproduction Test Generator (test must fail on current code, otherwise discarded).
- One bug injected per app instance.
- **Done when:** on `todo`, with each bug injected separately, detected issues are matched to ground truth and the detection rate is reported.

## M6 — Full repair pipeline
- Code Analysis, Diagnosis, Fix Planner nodes; full Repair Controller (attempts, time, max changed files, rollback); impact-based test selection.
- **Done when:** a full detect → repair → verify run on `todo` produces per-bug results including diagnosis accuracy.

## M7 — Benchmark expansion + experiments
- Grow to 6–10 apps, 30–50 bugs (at least one app with PostgreSQL).
- Single-agent baseline variant (same tools/model/budget), run in both settings: repair-only and end-to-end.
- `experiments/run.py`: variants × bugs × N seeds → CSV; `experiments/report.py`: metrics from spec §9, tables/plots.
- **Done when:** a full experiment produces the metric table for both variants.

## M8 — Real repos, GitHub, UI
- Environment Analyzer for GitHub URLs + `.repair.yml`; 2–3 real repos (Part B).
- GitHub integration: branch + PR via API after approval (token from env).
- Web UI (React + Vite): submit repo, live progress, issues, diff, test results, approve/reject. FastAPI endpoints + SSE/websocket for progress.
- **Done when:** demo on one real repo ends in a PR created after approval in the UI.
