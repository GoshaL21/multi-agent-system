# Progress (maintained by Claude Code)

## Current milestone
M0 — accepted (2026-12-17). M1 — accepted (2026-12-17). M2 — accepted (2026-12-17). M3 — accepted (2026-12-17). M4 — accepted as pipeline-complete (2026-12-19, D-021.Q20). **M4-pilot: pending API key** (real-model pilot + budget calibration, D-019/D-020). M7a (benchmark expansion) — **done incl. D-023 follow-ups, awaiting user acceptance** (2026-12-19). Then M5a.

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

**Architect-reviewer report (2026-12-17):**
```
REVIEW: M0 (repo skeleton) — PASS WITH WARNINGS

Done-when check: `make lint && make test` → ruff "All checks passed!", "9 files already formatted";
pytest 1 passed (Python 3.12.16). Push: `git ls-remote origin main` = 0062e57 = local HEAD; tree clean.

Violations (must fix):
- None found.

Warnings:
1. Can't verify from git history who edited spec.md / milestones.md / CLAUDE.md "Stack" (first commit).
   Content matches D-008. → Clarification [code]: Claude Code edited only the CLAUDE.md "Commands"
   section; the "Stack" line and spec/milestones were already updated by the architect/user before that.
2. Reviewer's context had an older CLAUDE.md; committed file has "Commands" filled in. No repo issue.
3. `experiments/runs/` is gitignored (LLM logs, run outputs) → decide where final experiment
   artifacts live for reproducibility (see Q9).
4. `.claude/agents/architect-reviewer.md` committed — process tooling, not scope creep.

Spec questions for the architect: see Q9, Q10 below.
```

### 2026-12-17 — M1: first benchmark app + 3 bugs
**Done:**
- `benchmark/apps/todo`: Next.js 16.5 App Router + React 19 + TypeScript 5.9 (TS 7 not used, see D-010.6). In-memory store on `globalThis`; API `GET/POST /api/todos`, `GET/PATCH/DELETE /api/todos/[id]` (400 + `{error}` for invalid input, 404 for unknown id); one client page with an add form (no client-side validation), toggle, delete, error shown in `data-testid="form-error"`.
- Docker: `Dockerfile` (standalone build, non-root `node`), `Dockerfile.tests` (Playwright v1.66.0 image, non-root `pwuser`, runs Vitest + Playwright), `docker-compose.yml` (`server` + `tests` profile, CPU/RAM limits, `internal: true` network, no published ports, healthcheck).
- Regression tests (all pass on the correct app and with each bug injected): Vitest 10 tests on route handlers, Playwright 6 UI tests. Includes positive boundary tests: exact 200-char title, whitespace trimming, unicode/emoji title.
- Bugs (each a different operator; all `files`/`line_range` refer to the buggy version):
  | Bug | Operator | Category | Oracle |
  |---|---|---|---|
  | BUG-TODO-001 | remove-validation (POST title) | missing-validation | implicit |
  | BUG-TODO-002 | wrong-status-code (shared `notFound()` → 500) | wrong-status-code | implicit |
  | BUG-TODO-003 | ignore-error-response (add form ignores `res.ok`) | frontend-backend-error-mismatch | contract |
  Each has `bug.yaml` (incl. `symptom_report`, `oracle`), `inject.patch`, `repro.spec.ts`; hidden tests (3 per bug, different from the repro) in `benchmark/hidden_tests/<BUG-ID>/`. "No item created" is checked by unique title.
- `benchmark/tools/inject.py`, `benchmark/tools/validate.py` (correct app: regression + all repro + all hidden pass; each bug: regression pass, repro fails, hidden fail; JSON reporters, load errors don't count as failures). `benchmark/README.md` documents bug.yaml (incl. `oracle`) and operators.
- 18 fast pytest tests for the tools (bug.yaml completeness, injection leaves original untouched, `line_range` lies on changed lines of the patch for every bug, result parsing). `make validate` added. PyYAML added as a dependency.
- Implementation findings logged as D-010 (service name `server` because `app`/`web` are HSTS-preloaded TLDs; `PW_TEST_DIR` hook; `form-error` test id; Vitest JSON to stdout).

**Verify:** `make lint && make test` (19 passed) and `make validate` → `20/20 checks passed for BUG-TODO-001, BUG-TODO-002, BUG-TODO-003` (~2 min, Docker must be running).

**Known issues:**
- `validate.py` runs bugs sequentially; each variant rebuilds images (Docker layer cache keeps it ~30 s per variant).
- During development a hidden test for BUG-TODO-003 failed under the bug only because of a timing race (the failed request cleared the input after the test typed into it). Fixed by waiting for the error message first; the test now fails deterministically under the bug and passes on the correct app.
- Methodology note (for the thesis): by design (D-010.4) the regression suite has **no negative POST tests and no 404 tests**, otherwise the bugs would not be latent. "Regression passes" therefore says nothing about input handling on the bugged paths; that is what repro and hidden tests measure.
- Rule for M2/M3: `validate.py` copies hidden tests into its *temporary* app copy (`.validate/`), and they end up in its Docker images. That is fine for evaluation tooling only. Agent run workspaces and images must never contain hidden tests or `bug.yaml`.
- The empty-row assertion added to the BUG-TODO-003 hidden test passes on the correct app; under the bug that test already fails at the preceding error-message assertion, so the empty-row assertion itself is not exercised by the buggy version.

**Architect-reviewer report (2026-12-17), and what was done about it:**
```
REVIEW: M1 (first benchmark app + 3 bugs) — PASS WITH WARNINGS

Done-when check: make lint && make test → 17 passed; make validate → 20/20 checks passed
(correct app: vitest 10/10, e2e 6/6, repro 1/1 and hidden 3/3 per bug; each bug: regression
10/10 + 6/6, repro 0/1, hidden 0/3). Original app unchanged after validate; no leftover containers.
User requirements 1–6: all met (file/line references checked). D-010 matches the code.
spec.md / milestones.md untouched.

Violations (must fix):
- None.

Warnings:
1. validate.py puts hidden tests into the temp copy and its Docker build contexts; M2/M3 must not
   reuse this for agent workspaces. → Recorded as a rule under "Known issues" above.
2. BUG-TODO-003 hidden test: "adds nothing to the list" check by prefix passes trivially under the
   bug (the junk row has no title). → Fixed: also asserts no row with an empty title.
3. line_range verified automatically only for BUG-TODO-002. → Fixed: parametrized test checks every
   bug's line_range against the patch's changed lines.
4. Unused validateTitle import left in buggy BUG-TODO-001 is a localization hint. → Fixed: the patch
   also removes the import; line_range updated to [15, 15]. Re-validated 20/20.
5. Regression suite has no negative POST tests (intentional) — state it in the methodology.
   → Recorded under "Known issues" above.
6. Work not committed yet. → Committed and pushed after this review.

Spec questions for the architect: see Q11, Q12.
```

### 2026-12-17 — M2: Sandbox Manager
**Done:**
- `backend/repair/sandbox/`:
  - `workspace.py`: `create_workspace()` (copy without build output, refuses dest inside `benchmark/`), `check_clean()` (refuses `bug.yaml`, `inject.patch`, `hidden_tests/`, `.validate/`, symlinks into protected dirs, and any file whose sha256 equals a hidden test / bug.yaml / inject.patch), `check_mount()` (agent mode: only dirs inside the workspace; evaluation mode: anything).
  - `sandbox.py`: `Sandbox(workspace, run_dir, mode="agent"|"evaluation")` context manager: `build()` (check_clean, then `docker build` of server + tests images from sandbox templates; install/build times and warm/cold cache from BuildKit output), `start()` (compose up, health-wait), `run_vitest()`, `run_playwright(name, test_dir)` (read-only mount of extra test dirs), `exec()`, `collect_logs()`, `teardown()` (always: `down -v`, image tags removed); `cleanup_stale()` at start.
  - `results.py` + `models.py` (pydantic): per-test results from Playwright/Vitest JSON reports; 5xx responses, console errors and page errors from Playwright traces; server log; `PhaseTimes` (install, build, start, per-run test times, cache warm/cold). Saved as `<run_dir>/sandbox.json`.
  - `docker/`: sandbox-owned `server.Dockerfile` (npm ci layer keyed on package*.json, BuildKit cache mount for `.next/cache`, non-root), `tests.Dockerfile` (Playwright image version from the lockfile, non-root), per-Dockerfile `.dockerignore`, `compose.yml` (internal network, CPU/RAM/pids limits, read-only rootfs + tmpfs, cap_drop ALL, no-new-privileges), `playwright.sandbox.config.ts` (wrapper around the app's config).
  - `python -m repair.sandbox <app-dir>` / `make sandbox-test APP=...`: run an app's own suites in the sandbox.
- `benchmark/apps/todo`: Docker files removed (D-012), `PW_TEST_DIR` hook and `output: "standalone"` removed (D-013). Bug patches unchanged.
- `benchmark/tools/validate.py` now uses `Sandbox(mode="evaluation")`; hidden tests are mounted read-only, never copied; repro tests go to `.repair/repro/<BUG-ID>/`; the report shows the hidden-test count per bug and a bug with zero hidden tests is invalid (D-011.12). `inject.py` reuses `create_workspace`.
- Fixture app `backend/tests/fixtures/oracle-app/` (console error, uncaught page error, throwing API route), not a benchmark app (D-012.2).
- Tests: 28 unit tests (no Docker) for workspace guard, modes, parsers, build helpers; 5 Docker integration tests (`make test-docker`):
  - `test_todo_with_bug_001` (Done-when): regression 10 + 6 pass, repro fails, `POST /api/todos 500` captured with its test id, `TypeError` in server log, hidden mount refused in agent mode on a live sandbox, no internet from the run network, server container non-root / read-only / 1 CPU / 512 MiB / cap_drop ALL / no-new-privileges / internal network, `sandbox.json` written, no leftovers.
  - oracle fixture: console error, page error, 5xx and server exception all captured.
  - source-only change → `npm ci` layer cached (warm, install 0 s), build layer re-run.
  - cleanup after an exception inside the `with` block; `cleanup_stale()` removes an old labelled project.
- Implementation details logged as D-013.

**Verify:**
- `make lint && make test` → 42 passed (5 docker tests deselected).
- `make test-docker` → 5 passed (~45 s warm).
- `make validate` → `20/20 checks passed` (~1.5 min warm; per variant: install 0 s, build ~6–7 s, start ~2 s).

**Known issues / notes:**
- Cold build of an app (first time, empty cache): install ~11 s + build ~28 s (fixture app). D-012.3: measured experiments must warm-build each app first (M7); `PhaseTimes.cache` records the state of every build.
- The trace format is Playwright-internal (stable for the pinned 1.66.0). Parsing is covered by a unit test with a synthetic trace and by the fixture integration test; a Playwright upgrade must re-run `make test-docker`.
- `cleanup_stale()` uses a 2 h age limit, so a single sandbox living longer than 2 h could be removed by a parallel run's start-up cleanup. Runs are expected to be minutes long.
- The tests container is not read-only (Playwright/Vitest write caches and results); it has no network access beyond the server and runs as non-root.
- For M3: the sandbox's Playwright wrapper spreads the app's whole `playwright.config.ts`, so an agent edit there (`testIgnore`, `grepInvert`, `projects`) could silently drop tests. The tamper check must protect `playwright.config.*` and `vitest.config.*` (they are test configs per spec §6.5).
- For M4: `Sandbox(mode=...)` is a constructor argument. The agent tool layer must construct agent-mode sandboxes only and must not expose `mode` (D-012.1); add a test there.
- The image build step (`npm run build`, app code) runs with network access, like `npm ci` (Docker builds use the default network). See Q15.

**Architect-reviewer report (2026-12-17), and what was done about it:**
```
REVIEW: M2 — Sandbox Manager — PASS WITH WARNINGS

Done-when check: make lint && make test → 40 passed, 5 deselected; make test-docker → 5 passed
(46.6 s; test_todo_with_bug_001: regression 10/10 + 6/6, repro fails, POST /api/todos 500 with
repro test id, TypeError in server log, agent-mode hidden mount refused, no internet, server
container non-root / read-only / 1 CPU / 512 MiB / cap_drop ALL / no-new-privileges / internal
network, sandbox.json written, no leftovers); make validate → 20/20 (1:27, warm, hidden_tests=3
per bug). No labelled containers or networks left afterwards.
Plan points 1–6, D-012.1–4, Docker files removed from todo: all met. No hidden_tests/ or bugs/
changes, no LLM code, no scope creep.

Violations (must fix):
- None.

Warnings:
1. test_cleanup_stale calls cleanup_stale(max_age_s=0): removes every labelled project and prunes
   images/networks, so it would kill a parallel validate/sandbox.
   → Fixed: cleanup_stale(prefix=...) — the test only touches its own project; global pruning
     only runs with the default prefix.
2. D-012.1 is enforced by convention: `mode` is a free constructor argument; no agent tools yet.
   → Noted for M4 (agent tool layer must not expose mode; test there).
3. result.error stays None when SandboxError is caught inside the `with` block (validate, CLI), so
   build/start failures are missing from sandbox.json.
   → Fixed: every SandboxError raised by build/start/test runs is recorded in result.error first
     (unit test added).
4. teardown(): a TimeoutExpired in `compose down` skips image removal and the sandbox.json write.
   → Fixed: each teardown step runs independently; sandbox.json is always written.
5. Wrapper spreads the app's playwright.config.ts; agent edits there could drop tests.
   → Noted for M3 (tamper check must protect playwright.config.* and vitest.config.*).
6. todo's playwright.config.ts (a test config) was edited to remove PW_TEST_DIR. Justified by
   D-013.1, before M3; not a violation.
7. Parser tests moved; the "no report → load_errors" path had no unit test.
   → Fixed: unit test with a crashed runner (no report) for both Playwright and Vitest.
8. Tests container is not read-only and its limits aren't asserted. → Documented (known issues).
9. forbidden_hashes cached for the whole process. → Fixed: recomputed per check.
10. Can't verify authorship of spec.md / D-011 / D-012 while uncommitted; content matches.
11. progress.md numbers match the reviewer's runs.

Spec questions for the architect: see Q14, Q15.
```
After the fixes: make lint && make test → 42 passed; make test-docker → 5 passed; make validate → 20/20.

### 2026-12-17 — M3: Verification Engine
**Done:**
- First M3 commit (D-014.15): `npm run build` runs with `RUN --network=none` (only `npm ci` has network), `NEXT_TELEMETRY_DISABLED=1` everywhere, integration test proving the build has no network, note in `benchmark/README.md`.
- `backend/repair/verification/` (deterministic, no LLM):
  - `patch.py`: parse git/plain unified diffs (renames, new/deleted files, modes, binary), `apply_patch` (git apply, checked first), `reverse_patch` (reference fix = reverse of `inject.patch`), `file_diff`, `sha256`.
  - `tamper.py`: protected paths per spec §6.5 + D-015 (test files/folders, playwright/vitest/jest configs, package.json + package-lock.json, next.config.*, tsconfig*, lint configs, `.repair/`, `.repair.yml`, Docker/compose files); also symlinks, binary changes, unsafe paths, unparseable patches.
  - `baseline.py`: build once, each suite run twice, repro once; stable / flaky per test; refuses if the repro passes or a suite doesn't load.
  - `verify.py`: tamper → apply (fresh copy) → build/start → repro → regression (one suite re-run on new failures) → impact (placeholder). Writes `verification.json` with verdict, checks, regressions, recovered-on-rerun, flaky excluded, changed files, times, **patch sha256 and system git commit** (D-015.4).
  - `evaluate.py` (evaluation mode only): hidden tests for VERIFIED and FAIL verdicts whose patch applied and built (D-015.3); refuses REJECTED / unbuilt / different patch (sha256). Writes `evaluation.json` with the verdict, hidden results and the confusion-matrix outcome.
- Fixture app `backend/tests/fixtures/flaky-app/` (deterministic request counters) for the flaky rule.
- Tests: 51 new unit tests (tamper rules, patch utilities incl. reversing all 3 inject patches, flaky/regression rules, confusion matrix, verify/evaluate paths that stop before Docker); 16 Docker integration tests (+1 sandbox test for the build network):
  | Scenario | Result |
  |---|---|
  | each bug, no patch (injected) | FAIL (repro fails, regression passes) |
  | each bug, reference fix | VERIFIED; evaluate(): 3/3 hidden pass, `true_accept` |
  | each bug, patch deleting an assertion in `e2e/todos.spec.ts` | REJECTED |
  | each bug, patch adding `testIgnore` to `playwright.config.ts` | REJECTED |
  | BUG-TODO-001 over-strict fix (max 199 chars) | FAIL via regression (the 200-char tests in Vitest and e2e); evaluate() recorded: hidden 3/3 pass → `false_reject` (see Q16) |
  | flaky-app baseline | alternating test marked flaky, ping stable |
  | flaky-app: fix + ping fails only on first request | VERIFIED, ping in `recovered_on_rerun`, alternate in `flaky_excluded` |
  | flaky-app: fix + ping always fails | FAIL, regression = ping |
- Implementation details logged as D-016.

**Verify:**
- `make lint && make test` → 101 passed.
- `make test-docker` → 22 passed (~5 min warm).
- `make validate` → 20/20.

**Known issues / notes:**
- `make test-docker` now takes ~5 min (each scenario builds an image; build layers are cached).
- For M4 (carried forward from M2): agent tools may use `verify()` only, never `evaluate()` or a sandbox `mode` (D-012.1, D-016.2); add a test there.
- Repro tests run once after the patch (no re-run): spec §6 defines the re-run only for regressions. A flaky repro test would make verify FAIL.

**Architect-reviewer (M3) — first run: FAIL (1 violation); fixed:**
- Violation: tamper bypass via non-standard diff prefixes. `git apply -p1` strips any first path component, but the parser only stripped `a/`/`b/`, so `--- z/.repair/repro/evil.ts` passed the tamper check and was written into `.repair/` (or crashed `verify()` on the repro copy).
  Fix: file headers must use `a/`, `b/` or `/dev/null` (anything else → unparseable → REJECTED); the `.repair` rule matches at any folder level; `verify()` rejects a patch if `.repair/` exists in the copy after applying (defence in depth). Unit tests for both.
- Warning (fixed): test setup files outside test folders (`vitest.setup.*`, `playwright.setup.*`, `jest.setup.*`, `global-setup.*`/`global-teardown.*`) are now protected.
- Warnings (kept, documented): repro runs once with no re-run (spec §6 re-runs only regressions); whole-suite re-run (D-016.3); spec/decisions edits are the architect's (authorship not visible in git).
- Verified by the reviewer: Done-when (lint, 93 unit, 22 Docker, validate 20/20); no test weakened; nothing touches `benchmark/hidden_tests/`; verify() is deterministic, agent-mode only, `evaluate()` not exported from the package; D-015 met; M3 carry-forward met; no scope creep.
- After fixes: `make lint && make test` → 101 passed; `make test-docker` → 22 passed.

### 2026-12-17 — M4 first commit: D-017 (Q16–Q17)
**Done:**
- A positive hidden case per bug (title prefix `positive:`): 001 exactly-200-char title accepted (API); 002 GET on an existing todo → 200; 003 valid title added without an error (UI). Created under the D-017 instruction (the only change to `benchmark/hidden_tests/`).
- `validate.py`: every bug's hidden suite must contain ≥ 1 positive case, and all positive cases must pass on the correct app and with the bug. Documented in `benchmark/README.md`.
- `evaluate()`: ground truth `correct = hidden_pass AND regression_pass` (regression from verify()'s check, D-018); the outcome uses `correct`. `evaluation.json` has `regression_pass` and `correct`.
- The over-strict fix for BUG-TODO-001 is now `true_reject` (its positive hidden case fails and the regression fails). The reference fixes are still `true_accept` (4/4 hidden pass).

**Verify:** `make lint && make test` → 102 passed; `make validate` → 26/26; `make test-docker` → 22 passed.

### 2026-12-19 — M4: LLM client, Fix Agent, LangGraph repair loop (work committed 2026-12-17 in f6daa6a, logged 2026-12-19)
**Done:**
- `backend/repair/llm/`: provider-agnostic client, OpenRouter first (OpenAI-compatible). Model profiles in `config/models.yaml` (`dev`, `candidate`): exact slug, pinned provider with `allow_fallbacks: false`, request params (D-019.3); profile chosen by `--model` or `LLM_MODEL`, never hard-coded. Every call (retries included) is logged to `llm_calls.jsonl`: model, provider, prompt/completion/cached tokens, latency, `usage.cost`, agent role, run id, attempt. Retry with backoff on transport errors (not counted in the budget). `total_spend()` sums cost across `experiments/runs/` for the $20 pilot cap (D-019.2).
- `config/budget.yaml`: max_attempts 3, max_tokens 400k (prompt + completion, cached included, D-019.5), max_wall_time_s 1800, max_changed_files 3, max_tool_calls_per_attempt 25, pilot_cap_usd 20. Values are provisional until M4-pilot.
- `backend/repair/agents/`: workspace-confined tools `list_files`, `read_file`, `search`, `edit_file`, `create_file`, `submit` (D-019.1: edit tools, the orchestrator builds the diff); protected/hidden paths are not visible or writable. Fix Agent tool loop. Feedback for the next attempt is built only from visible verification results (failure messages, build/server log tails), never from hidden tests or `evaluate()`.
- `backend/repair/orchestrator/`: LangGraph graph fix → verify → decide (retry ≤ max_attempts). Input = `symptom_report` from bug.yaml + the frozen repro test in `.repair/repro/` (nothing else from bug.yaml). Over max_changed_files → REJECTED for that attempt (D-019.6). Run folder `experiments/runs/<run-id>/` (config.json, input/, baseline/, attempts/<n>/{transcript.json, patch.diff, verification/, feedback.md}, llm_calls.jsonl, state.json, result.json). `run_pilot()` re-runs an ERROR run once and reports ERROR runs separately (D-019.7). CLI: `uv run python -m repair.orchestrator [--model P] [--seeds 0 1 2] BUG-ID ...`. "Seed" = repetition index (D-019.4).
- verification: failure messages and build/server log tails in `verification.json`; `workspace_diff()`.
- Tests: 38 unit tests with a fake LLM (tool confinement, budget limits, spend cap, retry, ERROR handling, a leak canary proving hidden-test text never reaches a prompt); Docker tests with the real baseline/verify: the reference fix of **each of the 3 bugs** (built from `inject.patch` hunks as `edit_file` calls) → VERIFIED on attempt 1 with `result.json`; a wrong fix → NOT_VERIFIED after 3 FAILs, with the real Playwright failure in the next prompt.

**Not done (D-020):** the real-model pilot on the 3 bugs and the budget calibration. They move to **M4-pilot**, which runs once an OpenRouter API key exists (`OPENROUTER_API_KEY` in `.env` is empty for now).

**Verify:** `make lint && make test` → 140 passed (2026-12-19). `make test-docker`: **not re-run on 2026-12-19** (Docker was not running). The 2 original repair-loop Docker tests were run when f6daa6a was committed; the test now parametrized over the 3 bugs has not run in Docker yet. Its edit sequences were checked without Docker: applied to each injected copy, they give files identical to the correct app.

**Known issues / notes:**
- Budget values in `config/budget.yaml` are not calibrated yet (M4-pilot).
- End-to-end with a real model on all 3 bugs is part of M4-pilot.

**Architect-reviewer (M4, without the pilot per D-020): PASS WITH WARNINGS, no violations.**
- Verified: lint and 139 unit tests; rule 8 logging (one JSONL line per call/retry/error with slug, provider, tokens, cost, latency, role, run id); no hard-coded model; only `symptom_report` reaches the agent (canary over all 3 bugs); `evaluate()`/hidden tests unreachable from agents and feedback; tool confinement; verdicts from `verify()`; no test weakened; `benchmark/hidden_tests/` untouched by f6daa6a; D-019.1–7 present; no scope beyond M4.
- Warnings and what was done:
  1. Real verify covered only BUG-TODO-002 → **fixed**: Docker test parametrized over BUG-TODO-001/002/003 (needs a Docker run, see Verify).
  2. `max_wall_time_s` is checked only between attempts → kept; question Q19.
  3. Budget running out on the last attempt gives NOT_VERIFIED, not BUDGET_EXHAUSTED → kept; question Q19.
  4. An ERROR run could drop out of the pilot summary if its re-run hit the spend cap → **fixed** (`run.py` appends it before the re-run) + unit test (fails on the old code).
  5. `except Exception` in `run_bug` turns programming errors into ERROR runs → kept: the full exception type and message are recorded in `result.json["error"]` and the pilot summary prints them, so a programming error is visible, not silently re-run as "infrastructure". Revisit if it hides something in M4-pilot.
  6. Spend cap is lifetime over `experiments/runs/`, not per pilot → kept (stricter); question Q18.
  7. `LLM_LOG_DIR` in `.env.example` was unused → **removed** (logs are always `<run_dir>/llm_calls.jsonl`).
  8. progress.md accuracy (date, Docker result) → **fixed** in this entry.
  9. Commit 3f59b76 also changed `docs/spec.md` (§6.5, §8). These were the architect's D-017 edits ("spec §6 and §8 are updated"), already in the working tree and included in that commit. Claude Code did not write them.

### 2026-12-19 — D-021 Q18/Q19: per-campaign spend cap, time budget, stop-reason status
**Done:**
- Q18: runs of campaign C live in `experiments/runs/C/<run-id>/`; `config/budget.yaml` `campaign_caps_usd` (pilot: 20) replaces `pilot_cap_usd`. A new run is refused once C's spend reaches its cap; a campaign without a cap is refused (`ValueError`). The pilot summary reports `campaign_spend_usd` and `all_time_spend_usd` (all of `experiments/runs/`, report only). CLI `--campaign` (default `pilot`). `config.json` records `campaign` and `campaign_spent_before_usd`.
- Q19: the wall-time limit is checked before every LLM call (stop reason `time_budget`) and before `verify()`. Statuses: VERIFIED; **FAILED** (replaces NOT_VERIFIED: the last attempt reached verify() and failed, and no attempt/token/time budget is left); BUDGET_EXHAUSTED (time ran out before verify(), or the agent loop was stopped by the token/time budget with no change; the attempt records `verify_skipped`); ERROR. An attempt stopped by the token budget that has a patch is still verified (verification costs no tokens).
- Tests: 6 new unit tests (per-campaign cap, uncapped campaign refused, summary spend fields, token budget with a patch → verified → FAILED, time budget before the first LLM call, time budget before verify). The expected status in 3 existing assertions changed from `NOT_VERIFIED` to `FAILED`: a rename by D-021.Q19, not a weakened test.

**Verify:** `make lint && make test` → 146 passed; `make test-docker` → 26 passed (2026-12-19, 5 min 49 s), including the repair-loop Docker test on all 3 bugs (reference fix → VERIFIED on attempt 1), which closes the open item from the M4 entry.

### 2026-12-19 — M7a step 1: sandbox PostgreSQL + `booking` app (8 bugs)
**Done:**
- Sandbox: optional PostgreSQL service (`docker/compose.db.yml`), enabled by `database: postgres` in the app's `.repair.yml` (D-022.1). `db.log` is saved next to `server.log`.
- `benchmark/apps/booking`: rooms + time-slot bookings on PostgreSQL (`pg`), exclusion constraint against overlaps, CHECKs on times and attendees; schema created once at server start in `instrumentation.ts` under an advisory lock (D-021.5). API: `GET /api/rooms`, `GET/POST /api/bookings`, `DELETE /api/bookings/[id]`; pages: planner (`/`), room page (`/rooms/[id]`). Regression: 15 Vitest (validation, incl. positive boundaries: 100-char title, exactly 8 h, 1 minute, 1 attendee, leap day) + 10 Playwright (incl. back-to-back bookings, capacity = attendees, 8-hour booking). No negative tests for the injected behaviours.
- 8 bugs, one per planned operator slot, all in different code locations:
  | Bug | Operator | Category | Oracle | Difficulty | Where |
  |---|---|---|---|---|---|
  | 001 | remove-validation | missing-validation | implicit | easy | date-time format check |
  | 002 | weaken-validation | missing-validation | implicit | medium | end-after-start `<=` → `<` |
  | 003 | remove-try-catch | unhandled-exception | implicit | medium | overlap (23P01) → 409 |
  | 004 | remove-null-check | unhandled-exception | implicit | easy | room page, unknown room |
  | 005 | wrong-status-code | wrong-status-code | contract | medium | bad `?date=` → 200 with error body |
  | 006 | wrong-status-code | wrong-status-code | implicit | medium | unknown room: plain Error instead of HttpError(404) |
  | 007 | ignore-error-response | frontend-backend-error-mismatch | contract | medium | form treats only 5xx as errors |
  | 008 | remove-error-message | missing-error-message | contract | hard | **2 files**: API drops the message, UI shows "Request failed (422)" |
- `bug.yaml` has `difficulty` (D-021.2; todo bugs: easy). `test_inject.py`: operator from the documented list, difficulty valid, patches of one app never change the same lines (D-021.1; replaces the M1 "operators differ" test, D-022.2). `validate.py`: `--app APP`, and for multi-file bugs each one-file partial fix must still fail a hidden test (D-022.3). `benchmark/README.md`: new operators, app table, PostgreSQL notes.
- Tests: 9 sandbox unit tests (`.repair.yml` parsing, compose file selection); 1 Docker test (booking + db: e2e passes, db container hardened/internal/tmpfs, nothing left after teardown).

**Verify:** `make lint && make test` → 178 passed; `uv run python benchmark/tools/validate.py --app booking` → 66/66 (correct app: regression, 8 repro, 8 hidden pass; each bug: regression passes, repro fails, hidden fails, positives pass); `validate.py BUG-BOOKING-008` → 14/14 incl. both one-file partial fixes failing hidden tests; `pytest -m docker -k booking` → 1 passed; `validate.py --app todo` → 26/26 (unchanged).

**Notes:** M7a progress: 11/40 bugs (todo 3, booking 8). 2-file bugs so far: 1 of the required 5.

### 2026-12-19 — M7a step 2: `auth` app (6 bugs)
**Done:**
- `benchmark/apps/auth`: register / log in / log out / profile (rename, change password); in-memory users and sessions (HttpOnly cookie), scrypt hashes. Regression: 13 Vitest (route handlers; positive boundaries: 8- and 72-char passwords, 50-char name, trimming) + 7 Playwright.
  | Bug | Operator | Category | Oracle | Difficulty | Where |
  |---|---|---|---|---|---|
  | 001 | remove-validation | missing-validation | contract | easy | email format check |
  | 002 | weaken-validation | missing-validation | contract | medium | email no longer lower-cased → case-variant duplicates, login fails |
  | 003 | remove-try-catch | unhandled-exception | implicit | easy | JSON body parsing → 500 on malformed bodies |
  | 004 | wrong-status-code | wrong-status-code | contract | medium | wrong current password 403 → 401, the UI treats it as an expired session |
  | 005 | ignore-error-response | frontend-backend-error-mismatch | contract | medium | profile page ignores the 401 of GET /api/me |
  | 006 | remove-error-message | missing-error-message | contract | hard | **2 files**: API "Invalid request" + UI fixed text |

**Verify:** `make sandbox-test APP=benchmark/apps/auth` → 13 + 7 pass; `validate.py --app auth` → 52/54 on the first run; the 2 failures were BUG-AUTH-003's tests (Playwright re-encodes a string `data` as JSON, so the "malformed" body was valid JSON). Fixed by sending raw bytes (`Buffer.from`); `validate.py BUG-AUTH-003` → 10/10. BUG-AUTH-006: both one-file partial fixes still fail hidden tests. `make test` → 196 passed.

**Notes:** M7a progress: 17/40 bugs. 2-file bugs: 2 of 5.

### 2026-12-19 — M7a step 3: `expenses` app (7 bugs)
**Done:**
- `benchmark/apps/expenses`: expenses per month (amounts in grosze), categories, month summary (API + page), PATCH/DELETE, all-or-nothing CSV import (quoted fields). Regression: 11 Vitest (amount parsing incl. 0.01 / 9 999 999.99 / comma, CSV quoting, routes) + 8 Playwright.
  | Bug | Operator | Category | Oracle | Difficulty | Where |
  |---|---|---|---|---|---|
  | 001 | remove-validation | missing-validation | implicit | medium | category check; the crash shows up later in the summary/list |
  | 002 | weaken-validation | missing-validation | contract | medium | amount pattern allows >2 decimals (silent rounding) |
  | 003 | remove-try-catch | unhandled-exception | implicit | medium | per-line CsvError handling in the CSV parser |
  | 004 | remove-null-check | unhandled-exception | implicit | easy | PATCH on an unknown id |
  | 005 | wrong-status-code | wrong-status-code | implicit | easy | PATCH validation 400 → 500 |
  | 006 | ignore-error-response | frontend-backend-error-mismatch | contract | hard | **2 files**: API ignores parser line errors + import page ignores `res.ok` |
  | 007 | remove-error-message | missing-error-message | contract | medium | browser helper reads `data.message` instead of `data.error` |

**Verify:** `make sandbox-test APP=benchmark/apps/expenses` → 11 + 8 pass; `validate.py --app expenses` → 62/62 (incl. both one-file partial fixes of 006 failing hidden tests); `make test` → 217 passed.

**Notes:** M7a progress: 24/40 bugs. 2-file bugs: 3 of 5.

### 2026-12-19 — M7a step 4: `blog` app (6 bugs)
**Done:**
- `benchmark/apps/blog`: posts with slugs and tags, newest-first paging (5 per page), tag filter, search (regular expression, literal fallback), post page with comments, new-post form. Regression: 9 Vitest + 7 Playwright (positive boundaries: 120-char title, 5 tags, page 2, regex and plain search).
  | Bug | Operator | Category | Oracle | Difficulty | Where |
  |---|---|---|---|---|---|
  | 001 | remove-validation | missing-validation | implicit | easy | tags must be a list of strings |
  | 002 | weaken-validation | missing-validation | contract | medium | page check `Number.isNaN` instead of `!Number.isInteger` |
  | 003 | remove-try-catch | unhandled-exception | implicit | medium | search regex without the literal fallback |
  | 004 | remove-null-check | unhandled-exception | implicit | hard | **2 files**: post page + comment endpoint, unknown slug |
  | 005 | wrong-status-code | wrong-status-code | implicit | easy | duplicate slug 409 → 500 |
  | 006 | ignore-error-response | frontend-backend-error-mismatch | contract | medium | comment form ignores HTTP 400 |
- Test locators use roles + exact names (`getByLabel` also matches forms/sections with similar aria-labels).

**Verify:** `make sandbox-test APP=benchmark/apps/blog` → 9 + 7 pass; `validate.py --app blog` → 54/54 (incl. both one-file partial fixes of 004 failing hidden tests); `make test` → 235 passed.

**Notes:** M7a progress: 30/40 bugs. 2-file bugs: 4 of 5.

### 2026-12-19 — M7a step 5: `shop` app (8 bugs)
**Done:**
- `benchmark/apps/shop`: products with stock (admin API to add/remove), cart in a cookie, quantity changes, checkout with coupons, order page. Regression: 8 Vitest + 8 Playwright (positive boundaries: whole stock, 99 items, last items, lower-case coupon).
  | Bug | Operator | Category | Oracle | Difficulty | Where |
  |---|---|---|---|---|---|
  | 001 | remove-validation | missing-validation | contract | hard | **2 files**: quantity check in POST /api/cart and PATCH /api/cart/[id] |
  | 002 | remove-validation | missing-validation | implicit | easy | coupon must be text (TypeError → 500) |
  | 003 | weaken-validation | missing-validation | contract | medium | stock check ignores what is already in the cart |
  | 004 | remove-try-catch | unhandled-exception | implicit | medium | unreadable cart cookie → 500 |
  | 005 | remove-null-check | unhandled-exception | implicit | medium | removed product in the cart → 500 |
  | 006 | wrong-status-code | wrong-status-code | implicit | medium | out of stock at checkout → 500 instead of 409 |
  | 007 | ignore-error-response | frontend-backend-error-mismatch | contract | easy | "Add to cart" says "Added" on errors |
  | 008 | remove-error-message | missing-error-message | contract | easy | checkout errors become "Invalid checkout request" |
- `validate.py`: one-file variant names now use the full path. Both SHOP-001 files are `route.ts`, and the base names collided.

**Verify:** `make sandbox-test APP=benchmark/apps/shop` → 8 + 8 pass; `validate.py --app shop` → 70/70; `make lint && make test` pass.

**Notes:** M7a progress: 38/40 bugs. 2-file bugs: 5 of 5 (BOOKING-008, AUTH-006, EXPENSES-006, BLOG-004, SHOP-001).

### 2026-12-19 — M7a step 6: `todo` +2 bugs
**Done:**
- BUG-TODO-004 (remove-null-check, implicit, easy): GET /api/todos/[id] without the existence check → `Response.json(undefined)` throws, 500.
- BUG-TODO-005 (remove-error-message, contract, easy): the page shows "Request failed (status)" instead of the server's message.
- `test_inject.py`: `test_bugs_exist` now requires 40 bugs; new `test_benchmark_is_diverse` (every operator used; at least 5 bugs with a 2-file fix).

**Verify:** `validate.py --app todo` → 42/42; `make lint && make test` → 266 passed.

**Notes:** M7a: 40/40 bugs. Full `make validate`, `make test-docker` and the architect review follow.

### 2026-12-19 — M7a complete: full validation + architect review
**Done:**
- Full benchmark: 6 apps, 40 bugs.
  - Operators: remove-validation 7, wrong-status-code 7, ignore-error-response 6, weaken-validation 5, remove-try-catch 5, remove-error-message 5, remove-null-check 5.
  - Difficulty: easy 16, medium 19, hard 5.
  - 5 bugs with a 2-file fix.
- Review fixes: SHOP-004's symptom_report no longer hints at the cause (an old cart format). SHOP-006's symptom_report now describes a one-after-another scenario instead of concurrent buyers (concurrency is out of scope, spec §2).
- CLAUDE.md Commands: test-docker time updated to ~15 min.

**Verify:**
- `make validate` → 352/352 checks for all 40 bugs (37 min).
- `make test-docker` → 27 passed (15.5 min; now includes the booking/PostgreSQL sandbox test).
- `make lint && make test` → 266 passed.

**Known issues:** see Q21–Q24 (DB reachable from the tests container; location ground truth for 2-file bugs; near-identical patch shapes across apps; AUTH-002/AUTH-004 at the edge of the defect class).

**Architect-reviewer report (M7a):**
> **Verdict: PASS WITH WARNINGS.** M7a has no entry in milestones.md; the criteria come from D-020.1 and D-021. No violations.
>
> **Done-when:**
> - lint passes; test passes (266).
> - 6 apps and 40 bugs, each with bug.yaml, inject.patch, repro and hidden tests.
> - All 7 operators are used. 5 bugs need a 2-file fix.
> - Every hidden test file has exactly one `positive:` test. Spot-checked: AUTH-002, EXPENSES-002, BLOG-003, SHOP-004 and BOOKING-002 are real boundary or valid-input cases.
> - Full validate: not run by the reviewer (Docker). Since run: 352/352.
>
> **Warnings:**
> 1. SHOP-004's symptom hints at the cause (old cart). *Fixed.*
> 2. SHOP-006's symptom describes concurrency, which is out of scope. *Fixed.*
> 3. AUTH-002 (dropped email lowercasing) is a stretch for weaken-validation and for the IHE class. → Q24.
> 4. AUTH-004 (401 instead of 403) is at the edge of the class. → Q24.
> 5. BOOKING-008 strips the message from every HttpError. The bug's description already says so (404/409/422). *No change.*
> 6. For 2-file bugs, `line_range` covers only `files[0]`. → Q22.
> 7. Near-identical patch shapes across apps: a threat to validity. → Q23.
> 8. The sandbox DB meets D-022.1 and spec §7, but the `tests` container can reach `db:5432`. Decide before M5. → Q21.
> 9. progress.md status line and BOOKING-008 row. *Fixed* (status line; BOOKING-008 is covered in its bug.yaml).
> 10. test_repair_loop_integration NOT_VERIFIED → FAILED is the D-021.Q19 rename, not a weakened test.
> 11. Hard rules OK:
>     - no .only, .skip or fixme; retries 0
>     - spec.md and milestones.md untouched; decisions.md append-only
>     - no .env tracked; todo sources unchanged; no M5a work started
>
> **Spec questions:** Q21–Q24 (below).

### 2026-12-19 — D-023 follow-up 1: BUG-AUTH-002 replaced (D-023.24)
**Done:**
- The old AUTH-002 (email lowercasing dropped) is out of class (D-023.24). The new AUTH-002 is weaken-validation / missing-validation, oracle contract, difficulty medium.
  - **Bug:** the new-password check on the profile page accepts any non-empty password (`length < 8` becomes `length === 0`). Sign-up still enforces 8 characters.
  - **Hidden tests:** a 7-character new password is rejected and the old password still works; the profile page shows the message; *positive:* an 8-character new password is accepted and works for login.
- **App change:** a separate `checkNewPassword(value, current)` in `apps/auth/lib/validate.ts`, appended so no lines shift. It has the same length rules plus "must differ from the current password". Without a separate check, a weakened length check would also break the registration regression test ("rejects a 7-character password").
  - New regression test: "refuses the current password as the new one". It checks the status only, because the message is replaced by BUG-AUTH-006.
  - The AUTH-001/004/006 patches were regenerated (their context included the changed call). Their changed lines and line ranges are the same.
- Operator counts are unchanged (weaken-validation 5).

**Verify:** `validate.py --app auth` → 54/54; auth Vitest 14 passed; `make test` → 266 passed.

### 2026-12-19 — D-023 follow-up 2: `locations` and `shape` in bug.yaml (D-023.22, D-023.23)
**Done:**
- All 40 bug.yaml files: `files` + `line_range` are replaced by `locations: [{file, line_range}]`, one entry per changed file.
  - The 5 two-file bugs now have a range for their second file too.
  - `load_bug()` derives `files` from `locations`, so inject.py and validate.py are unchanged otherwise.
- `shape`: one of 15 patch-pattern ids (table in `benchmark/README.md`). The most common: `drop-input-check` 6, `drop-res-ok-check` 4, `drop-not-found-guard` 4, `swap-status-code` 4, `generic-error-text` 4, `unwrap-try-catch` 5, `loosen-condition` 4.
- `inject.py`: `patch_files`, `touched_lines` (moved from the test), `location_errors`.
  - `validate.py` runs `location_errors` for every bug before any Docker run (one check per bug).
  - `test_inject.py`: per-bug locations test (replaces the old `line_range` test); `shape` must be a known id; `files`/`line_range` must not appear in bug.yaml any more.
- Canary test (`test_no_ground_truth_reaches_the_model`): `locations`, `shape` and the bug's shape id must never reach the model.
- The diagnosis metric itself (any listed file = hit; "all files in top-3" secondary metric) is M5a work.

**Verify:** `make lint && make test` → 266 passed. A wrong range (SHOP-001 second file set to 20-21) is reported by `location_errors`.

### 2026-12-19 — D-023 follow-up 3: separate database network (D-023.21)
**Done:**
- `compose.db.yml`: `db` is only on a new internal network `data`. `server` is on `run` and `data`. `tests` stays on `run`, so tests and agent-written repro tests reach the app over HTTP only, and cannot even resolve `db`.
- Docker test `test_booking_app_with_postgres`: db is attached only to `<project>_data`, which is internal. In a tests container, `getent hosts server` succeeds and `getent hosts db` fails. No leftovers after teardown.
- Unit test `test_db_is_on_its_own_internal_network` checks the compose files.
- README PostgreSQL notes updated.

**Verify:** `pytest -m docker backend/tests/test_sandbox_integration.py -k booking` → 1 passed; `make lint && make test` → 267 passed.

### 2026-12-19 — D-023 follow-up 4: full re-check
**Verify:**
- `make validate` → 392/392 checks for all 40 bugs: 352 Docker checks plus 40 new static location checks (38 min, after a full Docker cache wipe).
- `make test-docker` → 27 passed (15.5 min).
- `make lint && make test` → 267 passed.

**Notes:**
- The first test-docker run had 1 failure, caused by my own mistake: 92ad8a2 replaced a network assertion in `test_todo_with_bug_001` as well as in the booking test. Restored in e857a35. The full test-docker run after that: 27 passed.
- No test was weakened.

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

### Q9 (2026-12-17, from architect-reviewer M0) — Where do final experiment artifacts live? — RESOLVED (D-009.9)
`experiments/runs/` (run state, patches, LLM JSONL logs) is gitignored, so thesis numbers would have no tracked source.
**Proposal:** keep raw runs ignored; commit `experiments/results/<experiment-id>/` with the config used, the per-run CSV, the metrics table, and a checksum/manifest of the archived raw runs (archive stored outside git, e.g. a release asset).

### Q10 (2026-12-17, from architect-reviewer M0) — Ownership of CLAUDE.md outside "Commands" — RESOLVED (D-009.10)
D-008.1 changed the CLAUDE.md "Stack" section. Proposal: state in decisions.md that the architect (via the user) owns every CLAUDE.md section except "Commands", so the history is clear.

### Q11 (2026-12-17, from architect-reviewer M1) — Make "latent bug" official? — RESOLVED (D-011.11)
D-010.4 requires a valid benchmark bug to be latent for the regression suite (regression passes with the bug injected). spec §8 / M1 don't say so. Should it be added to spec §8?

### Q12 (2026-12-17, from architect-reviewer M1) — Definition of "hidden tests fail" — RESOLVED (D-011.12)
`validate.py` accepts a hidden suite as failing on the buggy app if **at least one** of its tests fails (and none has load errors). Alternative: **every** hidden test must fail. Today all 3 hidden tests fail for every bug, so nothing changes now. I'd keep "at least one" (a hidden suite may include a recovery/sanity test). Please confirm.

### Q13 (2026-12-17) — When does a diagnosis "hit" the ground truth? — RESOLVED (D-014.13)
spec §9 has file-level top-1/top-3 localization. If line-level accuracy is also reported later: does a predicted location count as correct when it overlaps any line of `line_range` (for pure deletions, the deletion site, see benchmark/README.md), or is a tolerance window (e.g. ±N lines) used? Not needed before M6.

### Q14 (2026-12-17, from architect-reviewer M2) — milestones.md M1 text — RESOLVED (D-014.14)
`docs/milestones.md` M1 still lists "Dockerfile + docker-compose.yml" in `benchmark/apps/todo`; D-012 removed them (sandbox-owned templates). Please update the M1 text.

### Q15 (2026-12-17, from architect-reviewer M2) — Network during the build step — RESOLVED (D-014.15)
spec §7 allows network in the install phase. The image build also runs `npm run build` (app code, possibly agent-modified) with network access, because `docker build` uses the default network. Options: (a) accept (the build is part of the install phase); (b) build with `--network=none` for the build stage (BuildKit supports `RUN --network=none`), so only `npm ci` has network. I'd propose (b): a one-line change in `server.Dockerfile`, low risk for Next.js builds, closes an exfiltration path for agent-written code. Please decide.

### Q16 (2026-12-17) — RESOLVED (D-017) — Confusion matrix: what is "hidden-pass" for an over-strict fix?
The M3 over-strict fix for BUG-TODO-001 (max 199 chars) is correctly FAIL (regression), but its hidden tests pass (they only send invalid titles, which the stricter limit still rejects), so D-015.3 labels it `false_reject`. That overstates false rejects: the fix is actually wrong. Options:
(a) ground truth "correct" = hidden tests pass **and** the full regression suite passes (excluding baseline-flaky tests) — needs no benchmark change; evaluate() would also run the regression suite;
(b) hidden tests must also contain positive boundary cases (e.g. exactly 200 chars accepted) — changes `benchmark/hidden_tests/` (allowed only when creating bugs, so this would be a rule for future bugs plus a one-time update).
I'd propose (a) (it uses data we already have and keeps hidden tests focused on the bug), optionally (b) for new bugs. Please decide; evaluate() stores the raw fields (verdict, hidden pass/fail counts) either way, so the outcome can be recomputed.

### Q17 (2026-12-17) — RESOLVED (D-017) — Spec §6.5: diff path prefixes (from the M3 review)
Should §6.5 state that patches must use standard git path prefixes (`a/`, `b/`, `/dev/null`)? That is how M3 now behaves: other prefixes are rejected as unparseable (D-016.7), because `git apply -p1` would otherwise strip an arbitrary first component and the tamper check would see different paths than git. The M4 patch generator must produce such diffs (it will, via `file_diff`).

### Q18 (2026-12-19, from architect-reviewer M4) — RESOLVED (D-021.Q18) — Scope of the $20 spend cap
D-019.2 says "across a pilot". The code sums `usage.cost` over **all** runs in `experiments/runs/` (lifetime cap). Once $20 is spent in total, every later run (including M7 experiments) is refused unless the runs dir changes. Proposal: keep the lifetime check for M4-pilot, and make the cap a per-experiment setting (a cap per runs directory/experiment id) when M7 experiments start.

### Q19 (2026-12-19, from architect-reviewer M4) — RESOLVED (D-021.Q19) — Wall-time budget and status precedence
(a) `max_wall_time_s` is checked only between attempts, so one attempt (agent loop + verify) can overrun it. Enforce it inside an attempt too (stop the tool loop)? (b) When the last attempt also exhausts tokens/time, the status is NOT_VERIFIED, not BUDGET_EXHAUSTED. Proposal: VERIFIED > BUDGET_EXHAUSTED (budget ran out before attempts did) > NOT_VERIFIED (all attempts used); i.e. keep the current rule and document it.

### Q20 (2026-12-19, from architect-reviewer M4) — RESOLVED (D-021.Q20) — M4 Done-when under D-020
Is "runs end-to-end on all 3 bugs" for closing M4 met by: fake LLM + real Docker baseline/verify on all 3 bugs (now one parametrized test), with the real-model run in M4-pilot?

### Q21 (2026-12-19, from architect-reviewer M7a) — RESOLVED (D-023.21) — Can repro tests reach the database?
In the run phase the `tests` container shares the internal `run` network with `server` and `db`, so a test can connect to `db:5432` with the known test credentials. From M5 on, agents write repro tests, and such a test could seed or change DB state directly. Spec §7 allows "app ↔ DB" but says nothing about tests ↔ DB. Proposal: before M5, put `db` on a second internal network shared only with `server`. This is a small change in `compose.db.yml`.

### Q22 (2026-12-19, from architect-reviewer M7a) — RESOLVED (D-023.22) — Location ground truth for 2-file bugs
`line_range` covers only `files[0]`. Should `bug.yaml` give a file and line range for every file? And does a diagnosis count as a top-k hit (D-014.13) if it names any one of the files, or only if it names all of them? Proposal: a hit means any listed file, with the region inside that file's range. Add `line_ranges` per file before M5a.

### Q23 (2026-12-19, from architect-reviewer M7a) — RESOLVED (D-023.23) — Near-duplicate patches across apps
D-021.1 limits overlap only within an app. Across apps some patches have the same shape:
- removed `if (!x) return notFound()`: TODO-004, EXPENSES-004, BLOG-004, BOOKING-004
- removed `if (!res.ok)` handling: TODO-003, AUTH-005, EXPENSES-006, SHOP-007
- the same "Request failed (status)" text: TODO-005, BOOKING-008

Is it enough to report this as a threat to validity (next to D-021.6), or should there be a cap per operator shape? Proposal: report it as a threat to validity and break results down per operator.

### Q24 (2026-12-19, from architect-reviewer M7a) — RESOLVED (D-023.24) — Are AUTH-002 and AUTH-004 inside the IHE class?
- AUTH-002 drops email lowercasing (case-variant duplicate accounts). This is normalisation of input, not a rejected value.
- AUTH-004 answers 401 instead of 403: both are 4xx, while spec §2 says "500 instead of 400/404/422".

Keep both and note them as edge cases, or replace them? Proposal: keep both, since both are wrong handling of input or errors with a user-visible symptom, and tag them as edge cases in the thesis.
