# Benchmark (Part A: controlled bugs)

Correct Next.js apps plus bugs injected as patches (spec §8). Tools in `tools/`
are evaluation infrastructure. They may read everything here; **agents never
see `hidden_tests/` or `bugs/*/bug.yaml`** (spec §7).

```
apps/<app>/                 correct app + its regression tests (Vitest, Playwright)
bugs/<BUG-ID>/bug.yaml      ground truth (hidden from agents)
bugs/<BUG-ID>/inject.patch  applying it to apps/<app> creates the bug; reversing it is the reference fix
bugs/<BUG-ID>/repro.spec.ts reference reproduction test (agent-visible in repair-only mode)
hidden_tests/<BUG-ID>/      evaluation-only tests, different from the repro test
tools/inject.py             inject.py <BUG-ID> <workdir>: copy the app, apply the patch
tools/validate.py           check every bug (see below)
```

## bug.yaml

| Field | Meaning |
|---|---|
| `id` | `BUG-<APP>-NNN` |
| `app` | directory name in `apps/` |
| `mutation_operator` | operator used to create the bug (table below) |
| `category` | IHE sub-class from spec §2: `missing-validation`, `unhandled-exception`, `wrong-status-code`, `missing-error-message`, `frontend-backend-error-mismatch` |
| `difficulty` | `easy` / `medium` / `hard` (D-021.2): rough effort of the fix; `hard` = several files or a non-local cause |
| `oracle` | which oracle reveals the bug (spec §3): `implicit` (5xx, uncaught exception, crash, blank page, hang) or `contract` (invalid input must give 4xx **and** a visible error message; no crash/5xx needed to be wrong). Used to split detection results by oracle type. |
| `description` | what the mutation does (ground truth, hidden) |
| `expected_behavior` | correct behaviour (hidden) |
| `symptom_report` | user-style description of the observable symptom only: no file, line or cause. The only part of `bug.yaml` passed to agents (repair-only mode). |
| `locations` | list of `{file, line_range}`, one per file changed by the patch (D-023.22). `file` is relative to the app root; `line_range` is `[start, end]` **in the buggy (injected) version**. Used for diagnosis accuracy: a top-k file hit is any listed file; a line hit overlaps that file's range. With several files, every one of them must be fixed (checked by `validate.py`, D-021.2). `load_bug()` derives `files` from it. |
| `shape` | short id of the patch pattern (D-023.23, table below): groups near-identical mutations across apps for the analysis |

`line_range` conventions (checked against the patch by `test_inject.py` and by `validate.py` before any Docker run):
- Changed or added lines: the range covers those lines in the buggy file.
- **Pure deletion** (the patch only removes lines, e.g. a removed check): there is no buggy line to point at, so the range points at the **deletion site** in the buggy file: the line just before and the line just after the removed block (e.g. BUG-TODO-003: `[35, 36]`).

## Patch shapes

Near-identical mutations across apps are a threat to validity (D-021.6, D-023.23):
results are broken down per operator, per app and per shape.

| Shape | Mutation pattern |
|---|---|
| `drop-input-check` | an `if (invalid) return 400` check is deleted |
| `bypass-validator` | the call to a validation function is replaced by the raw value |
| `loosen-condition` | a validation condition accepts more (`<=` → `<`, `isInteger` → `isNaN`, ...) |
| `loosen-regex` | a validation pattern accepts more |
| `unwrap-try-catch` | a `try`/`catch` is removed, so the error escapes |
| `drop-error-mapping` | the `catch` keeps rethrowing but no longer maps a known error to a 4xx |
| `drop-not-found-guard` | an `if (!x) return notFound()` guard is deleted |
| `drop-missing-item-skip` | a loop no longer skips missing items |
| `swap-status-code` | a status code is replaced by another one |
| `drop-status-code` | an error response is sent without a status (200) |
| `untyped-error` | an `HttpError` becomes a plain `Error` (500) |
| `drop-res-ok-check` | the frontend's `if (!res.ok)` branch is deleted |
| `narrow-res-ok-check` | the frontend's `!res.ok` check covers only some statuses |
| `generic-error-text` | a specific error message is replaced by a generic one |
| `wrong-error-field` | the client reads the error from the wrong field |

## Mutation operators

| Operator | Mutation |
|---|---|
| `remove-validation` | delete an input validation check |
| `wrong-status-code` | change a 4xx status to a wrong one (e.g. 404 → 500) |
| `ignore-error-response` | remove a frontend check of `res.ok`, so error responses are treated as success |
| `remove-try-catch` | remove error handling around code that can throw on bad input |
| `remove-null-check` | remove a null/undefined guard |
| `weaken-validation` | loosen a check instead of removing it (off-by-one boundary, one condition dropped) |
| `remove-error-message` | the error still happens, but its message no longer reaches the user |

Operators repeat across apps. Within one app, bugs differ in location and shape:
their patches never change the same lines (checked by `test_inject.py`, D-021.1),
and there are no near-duplicates such as two identical status swaps.

## Rules for a valid bug (checked by `validate.py`)

On the **correct** app: regression suite, repro test and hidden tests all pass.
On the **buggy** app:
- the regression suite still passes (the bug is latent for the existing tests);
- the repro test fails;
- the hidden tests fail (at least one failing test, no load/compile errors).

The hidden tests must include **at least one positive case** (valid or boundary
input still works), marked by a title starting with `positive:`. Positive cases
pass on both the correct and the buggy app, so an over-strict fix fails them
(D-017).

Repro and hidden tests use unique titles and never count list items (the
in-memory store is shared by parallel workers).

## Apps

| App | Storage | Bugs |
|---|---|---|
| `todo` | in memory | 5 |
| `booking` | PostgreSQL (`.repair.yml`: `database: postgres`) | 8 |
| `auth` | in memory (users, sessions in an HttpOnly cookie, scrypt) | 6 |
| `expenses` | in memory (amounts in grosze, CSV import) | 7 |
| `blog` | in memory (posts, tags, comments, paging, regex search) | 6 |
| `shop` | in memory (products, stock, cookie cart, coupons, checkout) | 8 |

**PostgreSQL apps** (D-022): `.repair.yml` with `database: postgres` makes the
sandbox add its own `db` service (`backend/repair/sandbox/docker/compose.db.yml`:
pinned `postgres:17.12-alpine`, tmpfs data, non-root, read-only, on its own
internal network shared only with the server, D-023.21: tests reach the app over
HTTP only, never the database) and set `DATABASE_URL` for the server. Every sandbox starts with an
empty database. The app creates its schema once at server start
(`instrumentation.ts`, under an advisory lock; D-021.5), never lazily per request.
Unit tests of such an app test plain modules only; database behaviour is covered
by the e2e tests. Tests use a random far-future day per test so that rows never
collide (the database is shared by the tests of one sandbox).

## Running

```
make validate                                     # all bugs, in Docker (~30 s per bug warm)
uv run python benchmark/tools/validate.py BUG-TODO-001
uv run python benchmark/tools/validate.py --app booking  # all bugs of one app
uv run python benchmark/tools/inject.py BUG-TODO-001 /tmp/work
make sandbox-test APP=benchmark/apps/todo         # run an app's own suites in the sandbox
```

Apps contain **no Docker files**: every app of the fixed profile is built and
run from the sandbox-owned templates in `backend/repair/sandbox/docker/`
(spec §4, D-012). `validate.py` uses `Sandbox(mode="evaluation")`, the only
mode that may mount `hidden_tests/` (read-only, at run time; hidden tests are
never copied into a workspace or built into an image).

## App requirements (fixed profile)

- `package.json` + `package-lock.json` pinning `@playwright/test` (the test image
  tag is taken from it); `next build` must succeed; the app listens on port 3000.
- `playwright.config.ts` with `testDir`, `baseURL` from `BASE_URL`; Vitest config
  (optional) as `vitest.config.*`.
- **No network at build time:** only `npm ci` has network access; `npm run build`
  runs with `--network=none` (D-014.15). Apps must not use build-time network
  features (e.g. `next/font/google`, remote images fetched during the build);
  use local fonts/assets. Telemetry is off (`NEXT_TELEMETRY_DISABLED=1`).
- Dependencies are installed with `npm ci --ignore-scripts`. If an app ever needs
  install scripts, it may opt out (`Sandbox(..., ignore_scripts=False)`,
  `--allow-scripts` on the CLI); the opt-out and its reason must be recorded in
  that app's README (D-012.4). No current app opts out.
