import { expect, test } from "@playwright/test";

function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

test("a too-long title shows the error and adds nothing to the list", async ({ page }) => {
  const prefix = unique("Too long");
  const title = prefix + "z".repeat(201 - prefix.length);
  await page.goto("/");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByTestId("form-error")).toContainText(/too long/i);
  await expect(page.getByRole("listitem").filter({ hasText: prefix })).toHaveCount(0);
  // No row with an empty title appears either (valid todos always have a title).
  const titles = page.getByRole("list", { name: "Todo list" }).locator("li span");
  await expect(titles.filter({ hasText: /^\s*$/ })).toHaveCount(0);
});

test("a whitespace-only title shows the required error", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Title").fill("   ");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByTestId("form-error")).toContainText("Title is required");
});

test("after an error, a valid title is added and the error disappears", async ({ page }) => {
  const title = unique("Recovered");
  await page.goto("/");
  await page.getByRole("button", { name: "Add" }).click();
  // Wait for the failed request to finish before typing (avoids a timing race).
  await expect(page.getByTestId("form-error")).toBeVisible();
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(1);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});

test("positive: a valid title is added without an error", async ({ page }) => {
  const title = unique("Valid");
  await page.goto("/");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(1);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});
