# Thesis specification

**Title (registered, fixed):** A multi-agent system for automatic detection and repair of a selected class of web application defects using LLMs and verification through regression testing.

## 1. Goal

Build a system that takes a web application (benchmark app or GitHub repo), runs it in an isolated environment, detects defects of **one selected class**, diagnoses their root cause, generates a patch, and accepts the patch **only if it passes independent verification based on regression testing**. The original repository is never modified without explicit user approval; accepted patches go to a separate branch / PR.

Research focus: how well a controlled multi-agent LLM architecture does this, and whether it beats a single-agent baseline.

Core principle: **don't repair at any cost; accept only verified repairs.**

## 2. Selected defect class: input-handling and error-handling defects (IHE)

In scope:
- missing or wrong validation of user input in forms and API route handlers (empty, wrong type, out of range, too long, malformed);
- unhandled exceptions or rejected promises caused by invalid or boundary input → HTTP 5xx, crashed component, blank page;
- wrong HTTP status for invalid or failed requests (e.g. 500 instead of 400/404/409/422, or a wrong 4xx such as 401 instead of 403);
- missing or wrong user-facing error message for invalid input;
- frontend–backend mismatch in error handling (backend returns an error, the UI ignores it or crashes).

Out of scope: business-logic correctness that needs a full specification, performance, security vulnerabilities (future work), styling/layout, concurrency.

## 3. Test oracles (how we know behaviour is wrong)

1. **Implicit oracles (primary):** HTTP 5xx; uncaught exception in server logs; browser `pageerror` / console error; unhandled promise rejection; React error boundary or blank render; request hanging past a timeout.
2. **Contract oracle:** invalid input must produce a 4xx plus a visible error message, not a 5xx or crash.
3. **User scenarios (optional):** short natural-language expectations supplied by the user, e.g. "empty login → validation message".

## 4. Target applications

Fixed profile: Next.js (App Router) + TypeScript + Node.js + npm + Docker Compose, PostgreSQL optional. A repo may include `.repair.yml` to override detected commands:

```yaml
start: npm run start
build: npm run build
test: npm test
e2e: npx playwright test
port: 3000
env: { DATABASE_URL: "postgres://test:test@db:5432/test" }
```

Apps of this profile are built and run from **sandbox-owned Docker templates** (`backend/repair/sandbox/docker/`). Docker files inside the app are not used, so an agent editing its workspace cannot weaken limits or networking. Real repos that need their own setup can opt in later via `.repair.yml` (M8). In that case their Docker files become protected paths.

## 5. Architecture

Orchestration is a **LangGraph state graph**. The orchestrator controls the order, the state, and the stop conditions; agents are LLM nodes with tools that do one job each. Non-LLM parts are deterministic modules.

| Component | Type | Responsibility |
|---|---|---|
| Repository Manager | module | clone/copy repo into a run workspace; the original is never modified |
| Environment Analyzer | module (+ optional LLM help) | check the profile, find commands, env vars, `.repair.yml` |
| Sandbox Manager | module | Docker Compose up/down, limits, logs |
| Application Explorer | LLM agent + Playwright tools | map pages, forms, actions, API routes |
| Functional Tester | LLM agent + Playwright tools | negative/boundary scenarios on the mapped surface, oracle checks |
| Code Analysis | LLM agent + code-search tools | locate code related to a finding; read-only |
| Issue Manager | orchestrator state | normalize, deduplicate, prioritize findings |
| Reproduction Test Generator | LLM agent | write a Playwright/Vitest test that **fails on the current code** |
| Diagnosis | LLM agent | root-cause hypothesis as a **ranked list of up to 3 locations** (file + region) with reasoning |
| Fix Planner | LLM role | change plan, affected areas, success criteria |
| Fix Agent | LLM role | produce a patch (diff) in the workspace |
| Verification Engine | **deterministic module** | see §6 |
| Repair Controller | orchestrator state | retry budget (≤3), time/file-count limits, rollback, reject |
| GitHub Integration | module | branch/fork + PR after user approval; no auto-merge |
| Web UI | React app | submit a repo, watch progress, review diff + test results, approve/reject |

Flow per run: repo → env → sandbox up → explore → test → issues → for each issue: [repro test (must fail) → diagnosis → plan → fix → verify → PASS: wait for approval / FAIL: retry or reject] → report.

## 6. Verification (centre of the thesis)

A patch is **Verified** only if all of these pass:
1. Build succeeds.
2. The reproduction test now passes (it failed before the patch).
3. The full existing regression suite passes (nothing that passed before fails now).
4. Impact tests for affected flows pass (selected via changed files and diagnosis).
5. Tamper check: the patch does not modify tests or test folders, test configs, `package.json`/`package-lock.json`, `next.config.*`, tsconfig/lint configs, `.repair/`, or Docker files (D-015). Patch paths must use the `a/` / `b/` prefixes (or `/dev/null`); any other prefix, absolute path, `..`, symlink or binary patch → **Rejected**. `.repair/` is protected at any depth (D-016). These paths are protected; any change to them → **Rejected**.

Verification is real test execution, never an LLM's opinion. An LLM may only summarize results.

**Reproduction tests are not part of the patch.** They are stored by the orchestrator in the run workspace under `.repair/repro/`, frozen once they are confirmed to fail on the buggy code, and injected into the test run by the Verification Engine. The Fix Agent can read them but cannot change them. The tamper check applies to the Fix Agent's patch only.

**Flaky tests:** the baseline suite runs twice before any patch. A test that fails in either baseline run is marked flaky, excluded from the regression rule, and reported. After a patch, a newly failing test is re-run once; it counts as a regression only if it fails again.

For evaluation, each benchmark bug also has **hidden tests** that agents never see. A patch counts as **correct** (ground truth) if its hidden tests pass **and** the full regression suite passes. Every bug's hidden tests must include at least one positive case (valid input still works), not only negative ones (D-017). They measure whether "Verified" patches are truly correct (overfitting check).

## 7. Sandbox safety

- Install phase: network allowed (npm registry). Use `npm ci`; `--ignore-scripts` where the app allows it.
- Run/test phase: containers on an internal Docker network (`internal: true`), no internet; app ↔ DB allowed. The DB sits on a separate internal network shared only with the app: tests (and repro tests written by agents) reach the app over HTTP only, never the DB directly (D-023). Playwright runs in its own container (official Playwright image) on the same internal network and reaches the app by service name.
- Non-root user, CPU/RAM limits, timeouts, read-only mounts where possible.
- Agent tools are restricted to the run workspace; `benchmark/hidden_tests/` and `benchmark/bugs/*/bug.yaml` are never exposed to agents.

## 8. Benchmark (evaluation data)

**Part A (controlled, main):** 6–10 small Next.js apps (e.g. todo, auth, expense tracker, blog, booking, shop). Each app is stored in a **correct** version with its own regression tests. Bugs are **injection patches** made with documented mutation operators (e.g. remove-validation, remove-try-catch, wrong-status-code, ignore-error-response, remove-null-check). Target: 30–50 bugs.

Per bug (`benchmark/bugs/<BUG-ID>/`):
- `bug.yaml`: id, app, mutation_operator, description, expected_behavior, files, line_range, category, plus `symptom_report`, a user-style description of the observable symptom only (no file, line or cause). For repair-only runs the orchestrator passes **only** `symptom_report` to agents; the rest of `bug.yaml` stays hidden;
- `inject.patch`: applying it to the correct app creates the bug (reversing it = reference fix);
- hidden tests in `benchmark/hidden_tests/<BUG-ID>/`.

Validity requirements for every benchmark bug (checked by `benchmark/tools/validate.py`):
- on the correct app, the regression suite, the repro test and the hidden tests all pass;
- with the bug injected, **the existing regression suite still passes** (the bug escaped the project's own tests, as real bugs do), the repro test fails, and at least one hidden test fails;
- the hidden tests include at least one positive case (valid or boundary input still works) that passes both with and without the bug;
- `files`/`line_range` match the lines that the patch changes in the buggy version.

This reflects the realistic setting: the system targets defects that the project's existing tests did not catch. The regression suite therefore contains no negative tests for the injected behaviours. The thesis methodology states this explicitly.

**Part B (realism):** 2–3 small real open-source Next.js repos, used as a demonstration. BugsJS may be used as an optional extra source.

## 9. Experiments

Two variants, **same model, same tools, same budget (attempts, token limit), same Verification Engine**:
- **Multi-agent** (full graph);
- **Single-agent baseline** (one LLM role with all tools does exploration, diagnosis and fix in one loop).

Each configuration is run 3–5 times (LLM nondeterminism); report mean ± std.

Two experiment settings, both run for both variants:
- **Repair-only:** the agents get `symptom_report` and repair (isolates diagnosis and repair).
- **End-to-end:** the agents detect, then repair (the full system; the baseline also does detection with the same tools).

Main runs inject **one bug per app instance**, which keeps the ground-truth matching clean. Multi-bug instances are an optional extra experiment.

Budget per bug is set in `config/budget.yaml`: max_attempts=3, max_tokens, max_wall_time_s, max_changed_files. The values are fixed from pilot runs in M4 and then never changed between variants.

Metrics:
- Defect Detection Rate;
- Diagnosis Accuracy (file-level localization, top-1/top-3);
- Repair Generation Rate;
- Verified Repair Rate;
- Hidden-test Pass Rate of verified repairs;
- Regression Failure Rate;
- Repair Attempts;
- Execution Time;
- LLM tokens/cost.

## 10. Research questions

- RQ1: How effectively can a multi-agent LLM system detect IHE defects in web applications?
- RQ2: How accurately can specialized agents localize/diagnose their root causes?
- RQ3: To what extent are generated repairs correct and do they preserve existing functionality (incl. hidden tests)?
- RQ4: How effective is regression-test-based verification at catching regressions and overfitting patches introduced by LLM repairs?
- RQ5: Does the multi-agent architecture outperform a single-agent baseline, and at what cost (time, tokens)?

## 11. Out of scope

Any language/repo, all defect types, security scanning (future work), auto-merge, production deploy/secrets, Kubernetes, unlimited repair loops, mandatory multi-LLM comparison, complex user/role management, large dashboards, private repos (future: GitHub App).
