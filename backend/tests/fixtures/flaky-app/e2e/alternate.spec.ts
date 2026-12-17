import { expect, test } from "@playwright/test";

test("alternate answers 200", async ({ request }) => {
  expect((await request.get("/api/alternate")).status()).toBe(200);
});
