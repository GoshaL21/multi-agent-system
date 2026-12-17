import { expect, test } from "@playwright/test";

// The server store is shared between tests and workers: use unique titles.
// The form error is located by test id: Next.js also renders a role="alert" route announcer.
function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function addTodo(page: import("@playwright/test").Page, title: string) {
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add" }).click();
}

test("adds a todo", async ({ page }) => {
  const title = unique("Buy milk");
  await page.goto("/");
  await addTodo(page, title);
  await expect(page.getByRole("list", { name: "Todo list" }).getByText(title)).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("");
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});

test("trims whitespace around the title", async ({ page }) => {
  const title = unique("Trimmed");
  await page.goto("/");
  await addTodo(page, `   ${title}   `);
  const item = page.getByRole("listitem").filter({ hasText: title });
  await expect(item.locator("span")).toHaveText(title);
});

test("accepts a 200-character title", async ({ page }) => {
  const prefix = unique("Long");
  const title = prefix + "x".repeat(200 - prefix.length);
  await page.goto("/");
  await addTodo(page, title);
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(1);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});

test("accepts an emoji title", async ({ page }) => {
  const title = unique("Zakupy 🛒 żółć");
  await page.goto("/");
  await addTodo(page, title);
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(1);
});

test("toggles a todo and keeps it after reload", async ({ page }) => {
  const title = unique("Toggle");
  await page.goto("/");
  await addTodo(page, title);
  const item = page.getByRole("listitem").filter({ hasText: title });
  // Controlled checkbox: it flips only after the PATCH response.
  await item.getByRole("checkbox").click();
  await expect(item.getByRole("checkbox")).toBeChecked();
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: title }).getByRole("checkbox")).toBeChecked();
});

test("deletes a todo", async ({ page }) => {
  const title = unique("Delete me");
  await page.goto("/");
  await addTodo(page, title);
  await page.getByRole("button", { name: `Delete ${title}` }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
});
