# Decisions log (append-only, prefix author: [chat] or [code])

- D-001 [chat] Defect class = input-handling and error-handling defects (IHE). Reason: detectable with implicit oracles, reproducible with Playwright, local fixes, covers frontend+backend.
- D-002 [chat] Target profile = Next.js + TS + npm + Docker Compose, PostgreSQL optional; `.repair.yml` override.
- D-003 [chat] Orchestration = LangGraph; agents are bounded nodes, the orchestrator holds control and stop conditions.
- D-004 [chat] Verification Engine is deterministic (real tests); tests/configs are protected paths; hidden tests per bug for evaluation.
- D-005 [chat] Benchmark bugs = injection patches over correct apps, using documented mutation operators.
- D-006 [chat] Experiments compare multi-agent vs single-agent with the same model, tools, budget and verification; 3–5 runs each.
- D-007 [chat] Build order: benchmark + verification before agents; UI last.
- D-008 [chat] Answers to Claude Code's M0 questions:
  1. LLM client lives in `backend/repair/llm/`.
  2. `bug.yaml` gets a `symptom_report` field; in repair-only mode the orchestrator passes only that to agents.
  3. Repro tests are not part of the patch: frozen in `.repair/repro/`, injected by the Verification Engine; the tamper check covers the Fix Agent patch only.
  4. Flaky tests: baseline runs twice; tests that fail in either run are flaky/excluded and reported; a new post-patch failure is re-run once.
  5. One bug per app instance in the main runs. The baseline is evaluated in both settings: repair-only and end-to-end (with detection).
  6. Diagnosis outputs a ranked list of ≤3 locations (top-1/top-3 accuracy).
  7. Budget in `config/budget.yaml`, set from M4 pilot runs, identical for both variants.
  8. Playwright runs in its own container on the internal network.
  M0 plan approved as proposed, plus a GitHub remote and push (see milestones M0).
- D-009 [chat] M0 accepted. Answers to Q9–Q10:
  9. Accepted as proposed. Raw runs (`experiments/runs/`) stay out of git. Each final experiment commits `experiments/results/<experiment-id>/` with config.yaml (model, budget, variants, seeds, git commit hash), runs.csv (one row per variant×bug×seed), metrics.md/csv, and manifest.json (sha256 of the raw-run archive). The raw archive (`<experiment-id>.tar.zst`) is attached to a GitHub Release tagged `exp-<experiment-id>`. Pilot/dev runs are not committed.
  10. Yes: the architect owns all of CLAUDE.md except the "Commands" section, plus docs/spec.md and docs/milestones.md. Claude Code proposes changes via docs/progress.md.
- D-010 [code] M1 implementation details that M2/M3 rely on:
  1. Compose service for the app is `server`, not `app`/`web`: those are HSTS-preloaded TLDs, so Chromium and Firefox force HTTPS for `http://app:3000` / `http://web:3000` (ERR_SSL_PROTOCOL_ERROR). Benchmark apps (and the sandbox for real repos) must use a non-TLD hostname.
  2. Playwright config reads `testDir` from `PW_TEST_DIR` (default `./e2e`). This is how extra suites (`.repair/repro/`, hidden tests) are run with the app's own settings; the config is a protected path, so agents cannot change it.
  3. The app's form error is located by `data-testid="form-error"`: Next.js renders its own `role="alert"` route announcer, so `getByRole("alert")` is ambiguous.
  4. Valid benchmark bug = latent for the regression suite: regression passes with the bug injected; repro and hidden tests fail. Enforced by `benchmark/tools/validate.py`.
  5. Vitest 5 writes the JSON report to a file by default; tools pass `--outputFile=/dev/stdout`.
  6. TypeScript 5.9.3 (TS 7 support in Next 16 unconfirmed).
- D-011 [chat] M1 accepted. Answers to Q11–Q12:
  11. Yes. spec §8 now lists the bug validity requirements, including "the regression suite passes with the bug injected".
  12. "At least one hidden test fails" is kept. The report should also show the number of hidden tests per bug. A bug whose hidden tests all fail is fine; a bug with zero hidden tests is invalid.
- D-012 [chat] M2 plan approved. Sandbox-owned Docker templates for the fixed profile; the app's Dockerfile/docker-compose.yml are removed from benchmark apps (this changes an M1 deliverable). Additional requirements:
  1. Hidden-test mounts (`extra_dirs` under benchmark/hidden_tests) are allowed only in an explicit evaluation mode. Any call path that agent tools can reach must refuse them. Add a test.
  2. The throwing fixture page lives in a separate fixture app under backend/tests/fixtures/, never inside a benchmark app (it would be a fake defect for detection).
  3. Record build-cache state (warm/cold) in PhaseTimes. Before any measured experiment, each app is warm-built once, so Execution Time is comparable across variants.
  4. If `npm ci --ignore-scripts` breaks a future app, allow a per-app opt-out and record it in that app's README.
- D-013 [code] M2 implementation details:
  1. Supersedes D-010.2: the app's `playwright.config.ts` no longer reads `PW_TEST_DIR`. The sandbox mounts a wrapper config (`backend/repair/sandbox/docker/playwright.sandbox.config.ts`) that imports the app's config and sets testDir, JSON reporter and tracing. Apps need no sandbox-specific code.
  2. The server image runs `next start` from the build stage (no `output: "standalone"`), so any Next.js app of the profile works without config changes; `output: "standalone"` was removed from `todo`.
  3. Implicit-oracle signals come from Playwright traces (`trace: on`, `snapshots: true` is needed for network entries; screenshots off, ~5–10 KiB per test): 5xx responses (browser and API-client requests), console errors, uncaught page errors. Server-side exceptions come from the server log. Verified with the oracle fixture app.
  4. Forbidden in workspaces/images: `bug.yaml`, **`inject.patch`** (reversing it is the reference fix), hidden tests (by name and by sha256 content), `hidden_tests/`, `.validate/`, symlinks into protected dirs. Checked before every build and every test-dir mount.
  5. Sandbox modes: `agent` (default; mounts only from inside the workspace, workspace must not be inside `benchmark/`) and `evaluation` (benchmark tooling only; may mount hidden tests read-only at run time).
  6. Cleanup: projects are named `repair-<name>-<8 hex>` and labelled `repair.sandbox=1`; teardown in `__exit__` (`down -v`, image tags removed, build cache kept); `cleanup_stale()` at every sandbox start removes labelled projects older than 2 h.
- D-014 [chat] M2 accepted. Answers to Q13–Q15:
  13. Diagnosis accuracy: the file level is primary (top-1/top-3). The line level is secondary: a hit if the predicted region overlaps `line_range`, reported both strictly and with a ±3-line tolerance. Needed at M6.
  14. milestones.md M1 text updated.
  15. Accepted: `npm run build` runs with `RUN --network=none`; only `npm ci` has network access. Also set `NEXT_TELEMETRY_DISABLED=1`. Consequence: benchmark apps must not use build-time network features (e.g. next/font/google); use local fonts. Add this to benchmark/README.md.
  M3 scope additions are written into milestones.md (protected paths list, verify() vs evaluate() separation, over-strict-fix and flaky scenarios).
