import { expect, test } from "@playwright/test";

// Todos live in server memory shared by all tests: unique titles per test.
function unique(prefix: string): string {
  return `${prefix} ${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
}

test("an unknown todo is a 404", async ({ request }) => {
  const res = await request.get("/api/todos/999999999");
  expect(res.status()).toBe(404);
});
