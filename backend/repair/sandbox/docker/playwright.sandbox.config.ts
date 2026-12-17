// Sandbox wrapper around the app's own Playwright config (mounted read-only at
// /app/.sandbox/). Keeps the app's settings and adds: test dir selection, JSON
// report and traces (network, console, page errors) written to /results.
import path from "node:path";
import { defineConfig } from "@playwright/test";
import base from "../playwright.config";

const APP = "/app";
const RESULTS = process.env.SANDBOX_RESULTS ?? "/results";
const testDir = path.resolve(APP, process.env.SANDBOX_TEST_DIR ?? base.testDir ?? ".");

export default defineConfig({
  ...base,
  testDir,
  webServer: undefined,
  outputDir: path.join(RESULTS, "artifacts"),
  reporter: [["json", { outputFile: path.join(RESULTS, "playwright.json") }]],
  use: {
    ...base.use,
    baseURL: process.env.BASE_URL ?? base.use?.baseURL,
    // snapshots: true is required for network entries in the trace.
    trace: { mode: "on", screenshots: false, snapshots: true, sources: false },
  },
});
