import { expect, test } from "@playwright/test";

test("ping answers 200", async ({ request }) => {
  expect((await request.get("/api/ping")).status()).toBe(200);
});
