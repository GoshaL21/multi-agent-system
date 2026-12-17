import { expect, test } from "@playwright/test";

test("visits the throwing page", async ({ page }) => {
  await page.goto("/throw");
  await expect(page.getByRole("heading", { name: "throwing page" })).toBeVisible();
  await page.waitForTimeout(500); // let the uncaught error fire
});

test("calls the failing API", async ({ request }) => {
  const res = await request.get("/api/boom");
  expect(res.status()).toBe(500);
});
