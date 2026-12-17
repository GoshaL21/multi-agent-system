# flaky-app (test fixture, not a benchmark app)

Used only by the Verification Engine integration tests to exercise the flaky
rule of spec §6 deterministically (a request counter on the server, no
randomness):

- `/api/alternate` answers 200 on odd and 500 on even requests, so its e2e test
  fails in one of the two baseline runs → flaky, excluded from the regression rule;
- `/api/ping` always answers 200 (stable test); the integration tests patch it
  to fail only on its first request (recovered on rerun) or always (regression);
- `/api/value` returns 1; the repro test (written by the test) expects 2.
