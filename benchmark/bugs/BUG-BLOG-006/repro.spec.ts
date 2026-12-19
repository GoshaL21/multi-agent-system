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

test("an empty comment shows the error and adds nothing", async ({ page, request }) => {
  const post = await (await publish(request, { title: unique("Empty comment") })).json();
  await page.goto(`/posts/${post.slug}`);
  await comment(page, "Ola", "");
  await expect(page.getByTestId("comment-error")).toHaveText("Comment cannot be empty");
  await expect(page.getByRole("list", { name: "Comment list" }).getByRole("listitem")).toHaveCount(0);
});
