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
