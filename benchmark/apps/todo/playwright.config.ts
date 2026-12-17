import { defineConfig, devices } from "@playwright/test";

// PW_TEST_DIR lets the benchmark tools / Verification Engine run extra test
// directories (e.g. .repair/repro) with the same settings.
export default defineConfig({
  testDir: process.env.PW_TEST_DIR ?? "./e2e",
  timeout: 30_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
