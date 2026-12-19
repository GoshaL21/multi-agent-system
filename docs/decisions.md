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
- D-015 [chat] M3 plan approved with changes:
  1. `package.json` and `package-lock.json` are fully protected (any change → REJECTED), not just the scripts. Reasons: IHE fixes are code-level; dependency changes would need network access, could pull in arbitrary packages, and would make variants harder to compare. Simpler rule, simpler check.
  2. `next.config.*` is protected too (`typescript.ignoreBuildErrors` / `eslint.ignoreDuringBuilds` would quietly weaken the build check).
  3. `evaluate()` also runs for FAIL verdicts where the patch applied and the build succeeded (still evaluation mode only, never reachable from agents). This gives a confusion matrix for RQ4: verified & hidden-pass (true accept), verified & hidden-fail (false accept / overfitting), FAIL & hidden-pass (false reject), FAIL & hidden-fail (true reject). REJECTED (tamper) and build failures are not evaluated.
  4. verification.json records the sha256 of the patch and the git commit of the system, for reproducibility.
- D-016 [code] M3 implementation details:
  1. Verdicts: REJECTED (tamper findings, or forbidden content found by the sandbox's check_clean), FAIL (a check failed: apply, build/start, repro, regression), VERIFIED (all non-skipped checks pass). Impact tests are a `skipped` placeholder until M6 and do not affect the verdict.
  2. `verify()` never modifies the workspace: the patch is applied to a fresh copy under the run dir; the frozen repro tests are copied into the copy's `.repair/repro/` (protected, so the patch can't change them). `verify()` always uses an agent-mode sandbox; `evaluate()` is the only evaluation-mode caller and lives in its own module.
  3. Regression re-run: when stable baseline tests fail after a patch, the whole suite is re-run once (simpler than filtering by test id); regressions = stable tests failing in both runs; tests missing from a run count as failing. Tests that recover are reported (`recovered_on_rerun`).
  4. Baseline "flaky" = failed in at least one of the two baseline runs, including tests that fail in both (pre-existing failures): all are excluded from the regression rule and reported (spec §6 wording). The baseline refuses (BaselineError) if a suite doesn't load or the repro tests don't fail.
  5. Tamper rules are path-based on the parsed diff (both old and new paths, so renames out of protected paths count); also rejected: new symlinks, binary changes, absolute/`..` paths, unparseable patches. An empty patch is allowed (it is the "injected bug as is" case → FAIL).
  6. `benchmark/tools/inject.py` uses `repair.verification.patch.apply_patch` (one implementation). The reference fix of a bug is `reverse_patch(inject.patch)`.
  7. (after the M3 review) Patch file headers must use `a/`, `b/` or `/dev/null`; other prefixes make the patch unparseable → REJECTED, so the tamper check sees exactly the paths `git apply -p1` writes. `.repair` is protected at any folder level, and `verify()` also rejects a patch that left a `.repair/` directory in the copy. Test setup files (`{playwright,vitest,jest}.setup.*`, `global-setup.*`, `global-teardown.*`) are protected.
- D-017 [chat] M3 accepted. Answers to Q16–Q17:
  16. Both changes. (a) Ground-truth correctness = hidden tests pass AND the full regression suite passes (with the flaky rule). (b) Every bug's hidden tests must contain at least one positive case (valid/boundary input still accepted), so the hidden suite also catches over-strict fixes on its own. Add a positive case to BUG-TODO-001..003, add the rule to validate.py and the spec §8 validity list. The confusion matrix uses definition (a).
  17. Yes, spec §6.5 now states the diff-prefix rule.
- D-018 [code] D-017 implementation: positive hidden cases are marked by a `positive:` title prefix (validate.py finds them in the report). `evaluate()` takes the regression half of ground truth from verify()'s regression check (real execution, flaky rule and re-run already applied) instead of running the suite again; it refuses if verify() did not measure regression.
- D-019 [chat] M4 plan approved with:
  1. Edit tools (edit_file/create_file) + an orchestrator-built diff are approved instead of raw diffs. The single-agent baseline (M7) must use exactly the same tools.
  2. Pilot cap of $20 enforced in code: the runner sums usage.cost from llm_calls.jsonl across a pilot and refuses to start a new run past the cap.
  3. Reproducibility: pin the exact OpenRouter model slug and pin the provider (`provider: {order: [...], allow_fallbacks: false}`), especially for open-weight models served by several providers with different quantization. Record the slug, provider and request params in config.json.
  4. "Seed" means the repetition index; API seeds are best-effort and are not relied on. Say so in the run docs.
  5. max_tokens counts prompt + completion tokens (cached tokens included, not discounted).
  6. Exceeding max_changed_files → REJECTED for that attempt (counts as an attempt), with a message in the feedback.
  7. ERROR (infrastructure) runs are excluded from metrics and reported separately; a run that ends in ERROR may be re-run once.
- D-020 [chat] The real-model pilot is postponed until an API key is available. M4 is closed without the pilot: the pilot and the budget calibration (D-019) move to a separate step "M4-pilot", to run once the key exists. Meanwhile:
  1. M7a (pulled forward): benchmark expansion: 5–7 more apps (auth, expense tracker, blog, booking, shop; at least one with PostgreSQL), 30–50 bugs in total, mutation operators spread across apps, all passing validate.py.
  2. M5a: the deterministic parts of M5, tested with the fake LLM: turning sandbox signals into findings, the Issue Manager (dedup), matching findings to ground truth.
- D-021 [chat] Answers to Q18–Q20 and M7a additions:
  Q18. The spending cap is per campaign (a pilot or a named experiment), each with its own cap in config (pilot: $20; the M7 cap is set later). The all-time total is reported only.
  Q19. Check the time budget also before each LLM call and before verify(). The status reflects the stop reason: the final attempt reached verify() and failed → FAILED; the budget ran out before verify() could run → BUDGET_EXHAUSTED.
  Q20. M4 is accepted as pipeline-complete (fake LLM + real verification). The real-model criterion moves to M4-pilot (D-020).
  M7a additions:
  1. Diversity: bugs within an app must differ in code location and shape. Injection patches of one app must not overlap in lines. Avoid near-duplicates (e.g. several identical 404→500 swaps).
  2. Add `difficulty: easy|medium|hard` to bug.yaml. At least 5 bugs need a 2-file fix (e.g. backend error shape + UI handling).
  3. Each app's regression suite includes positive boundary tests (like todo), so over-strict fixes are caught.
  4. symptom_report reads like a real user report: varied detail, never file or function names.
  5. Booking/PostgreSQL: initialize the schema once at startup (instrumentation.ts) or under an advisory lock, never as racy lazy CREATE TABLE.
  6. Threat to validity (for the thesis, no action now): the apps and bugs are written by Claude, which is also a candidate repair model. Mitigation: documented mutation operators, a few bugs injected by hand by the author, and at least one non-Anthropic model in the experiments.
- D-022 [code] M7a implementation details:
  1. PostgreSQL in the sandbox: an app opts in with `database: postgres` in its `.repair.yml` (already a protected path). Only this key is read now; the other `.repair.yml` keys of spec §4 come with M8. The sandbox then adds `docker/compose.db.yml`: a `db` service from a digest-pinned `postgres:17.12-alpine` image, uid 70 (non-root), read-only root fs, `cap_drop: ALL`, no-new-privileges, tmpfs data dir (256 MB), 1 CPU / 512 MB / 128 pids, on the same internal network, no published ports; the server gets `DATABASE_URL` and waits for the db healthcheck. No volume, so each sandbox starts with an empty database. Credentials are sandbox-only test values.
  2. New operators (approved with the M7a plan): `weaken-validation`, `remove-error-message`. The M1 test "all bugs use different operators" is replaced by the D-021.1 rule: patches of one app never change the same lines.
  3. D-021.2 is checked by `validate.py`: for a bug whose patch changes several files, the bug with only one file restored must still fail a hidden test (for each file).
- D-023 [chat] Answers to Q21–Q24 (renumbered from a duplicate D-022):
  21. Yes: `db` goes on a second internal network shared only with `server`. Tests and repro tests interact with the app only via HTTP/UI. Do this before M5. Spec §7 updated.
  22. bug.yaml gets `locations: [{file, line_range}, ...]` for every file (keep `files`/`line_range` only if needed for compatibility, derived from `locations`). Top-k file hit = any listed file is among the top-k; line hit = overlap with that file's range. For multi-file bugs, also report a secondary "all files found in top-3" metric. Do this before M5a; validate.py checks every location against the patch.
  23. Report it as a threat to validity and break down results per mutation operator and per app. No cap. Add a `shape` field (a short pattern id) to bug.yaml so near-duplicates can be grouped in the analysis.
  24. Keep AUTH-004 (wrong status code); spec §2 wording widened to cover wrong 4xx codes. Replace AUTH-002: input normalisation (email lowercasing) is closer to business logic, has no implicit or contract oracle, and would weaken the class boundary at the defence. Replace it with an in-class auth bug (e.g. a malformed or missing session cookie → 500 instead of 401, or missing password-length validation). Keep the 40-bug total.
