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

test("commenting on an unknown post is a 404", async ({ request }) => {
  const res = await request.post(`/api/posts/gone-${Date.now()}/comments`, {
    data: { author: "Ola", body: "Hello?" },
  });
  expect(res.status()).toBe(404);
  expect((await res.json()).error).toBe("Post not found");
});

test("the browser shows the not-found page", async ({ page }) => {
  const res = await page.goto(`/posts/renamed-${Date.now()}`);
  expect(res?.status()).toBe(404);
  await expect(page.getByText("This page could not be found")).toBeVisible();
});

test("positive: an existing post can be opened and commented on", async ({ page, request }) => {
  const post = await (await publish(request, { title: unique("Exists") })).json();
  const res = await page.goto(`/posts/${post.slug}`);
  expect(res?.status()).toBe(200);
  const created = await request.post(`/api/posts/${post.slug}/comments`, {
    data: { author: "Ola", body: "Here!" },
  });
  expect(created.status()).toBe(201);
});
