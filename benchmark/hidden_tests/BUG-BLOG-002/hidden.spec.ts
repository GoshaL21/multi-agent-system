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

test("the list page explains a fractional page number", async ({ page }) => {
  await page.goto("/?page=1.5");
  await expect(page.getByTestId("page-error")).toHaveText(
    "The page number must be a whole number from 1.",
  );
});

test("a fractional page of a tag is a 400 with a message", async ({ request }) => {
  const tag = `f${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 0; i < 7; i++) {
    await publish(request, { title: unique(`Frac ${i}`), tags: [tag] });
  }
  const res = await request.get(`/api/posts?tag=${tag}&page=1.2`);
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("page must be a whole number from 1");
});

test("positive: a whole page number works", async ({ request }) => {
  const tag = `w${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 0; i < 6; i++) {
    await publish(request, { title: unique(`Whole ${i}`), tags: [tag] });
  }
  const res = await request.get(`/api/posts?tag=${tag}&page=2`);
  expect(res.status()).toBe(200);
  expect((await res.json()).posts).toHaveLength(1);
});
