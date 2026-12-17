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
