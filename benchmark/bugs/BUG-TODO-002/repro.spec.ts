import { expect, test } from "@playwright/test";

test("PATCH on an unknown todo id returns 404", async ({ request }) => {
  const res = await request.patch("/api/todos/does-not-exist-repro", { data: { done: true } });
  expect(res.status()).toBe(404);
  expect((await res.json()).error).toBeTruthy();
});
