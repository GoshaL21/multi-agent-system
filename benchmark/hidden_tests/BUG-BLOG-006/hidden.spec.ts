import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// Posts live in server memory shared by all tests: unique titles per test.
function unique(prefix: string): string {
  return `${prefix} ${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
}

function publish(request: APIRequestContext, data: Record<string, unknown>) {
  return request.post("/api/posts", { data: { body: "Text.", ...data } });
}

async function comment(page: Page, author: string, body: string) {
  await page.getByRole("textbox", { name: "Your name", exact: true }).fill(author);
  await page.getByRole("textbox", { name: "Comment", exact: true }).fill(body);
  await page.getByRole("button", { name: "Post comment" }).click();
}

test("a too-long comment shows the error", async ({ page, request }) => {
  const post = await (await publish(request, { title: unique("Long comment") })).json();
  await page.goto(`/posts/${post.slug}`);
  await comment(page, "Ola", "w".repeat(1001));
  await expect(page.getByTestId("comment-error")).toContainText("too long");
  await expect(page.getByRole("heading", { name: "Comments (0)" })).toBeVisible();
});

test("a missing name shows the error", async ({ page, request }) => {
  const post = await (await publish(request, { title: unique("No name") })).json();
  await page.goto(`/posts/${post.slug}`);
  await comment(page, "", "Who am I?");
  await expect(page.getByTestId("comment-error")).toHaveText("Name must be 1-40 characters");
});

test("positive: a valid comment is added", async ({ page, request }) => {
  const post = await (await publish(request, { title: unique("Valid comment") })).json();
  await page.goto(`/posts/${post.slug}`);
  await comment(page, "Ola", "Nice");
  await expect(page.getByRole("list", { name: "Comment list" })).toContainText("Ola: Nice");
  await expect(page.getByTestId("comment-error")).toHaveCount(0);
});
