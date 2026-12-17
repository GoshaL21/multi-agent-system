import { expect, test } from "@playwright/test";

test("POST /api/todos without a title is rejected with 400", async ({ request }) => {
  const res = await request.post("/api/todos", { data: {} });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBeTruthy();
});
