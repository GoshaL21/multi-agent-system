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

test("c++ is found as literal text", async ({ request }) => {
  const marker = `cpp${Date.now()}`;
  const title = unique("Templates");
  await publish(request, { title, body: `Notes on c++ templates ${marker}.` });
  const res = await request.get(`/api/posts?q=${encodeURIComponent(`c++ templates ${marker}`)}`);
  expect(res.status()).toBe(200);
  expect((await res.json()).posts.map((p: { title: string }) => p.title)).toEqual([title]);
});

test("the list page survives an opening bracket", async ({ page }) => {
  const res = await page.goto(`/?q=${encodeURIComponent("[a-")}`);
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Posts");
});

test("positive: a regular expression still works", async ({ request }) => {
  const marker = `Rx${Date.now()}`;
  const title = `${marker} first`;
  await publish(request, { title });
  const res = await request.get(`/api/posts?q=${encodeURIComponent(`^${marker}`)}`);
  expect((await res.json()).posts.map((p: { title: string }) => p.title)).toEqual([title]);
});
