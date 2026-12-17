# oracle-app (test fixture, not a benchmark app)

Deliberately broken Next.js app used only by the sandbox integration tests to
check that every implicit-oracle signal is captured (D-012.2):

- `/throw`: logs a console error and throws an uncaught error in the browser;
- `/api/boom`: throws on the server (HTTP 500 + server log entry).

Its e2e test passes (it only visits these pages); the signals are read from the
sandbox result, not from assertions.
