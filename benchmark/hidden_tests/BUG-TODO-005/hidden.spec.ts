import { expect, test } from "@playwright/test";

// Todos live in server memory shared by all tests: unique titles per test.
function unique(prefix: string): string {
  return `${prefix} ${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
}

test("a too-long title shows the limit", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Title").fill("x".repeat(201));
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByTestId("form-error")).toHaveText("Title is too long (max 200 characters)");
});

test("toggling a todo deleted elsewhere says it is gone", async ({ page, request }) => {
  const title = unique("Elsewhere");
  const todo = await (await request.post("/api/todos", { data: { title } })).json();
  await page.goto("/");
  const item = page.getByRole("listitem").filter({ hasText: title });
  await expect(item).toBeVisible();
  await request.delete(`/api/todos/${todo.id}`);
  await item.getByRole("checkbox").click();
  await expect(page.getByTestId("form-error")).toHaveText("Todo not found");
});

test("positive: a valid todo is added without an error", async ({ page }) => {
  const title = unique("Fine");
  await page.goto("/");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("list", { name: "Todo list" })).toContainText(title);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});
