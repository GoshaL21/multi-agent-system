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

test("tags given as a number are rejected with a message", async ({ request }) => {
  const res = await publish(request, { title: unique("Number tags"), tags: 5 });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("tags must be a list of words");
});

test("a tag list with numbers is rejected", async ({ request }) => {
  const res = await publish(request, { title: unique("Mixed tags"), tags: ["ok", 2] });
  expect(res.status()).toBe(400);
});

test("positive: a post without a tags field has no tags", async ({ request }) => {
  const res = await publish(request, { title: unique("No tags") });
  expect(res.status()).toBe(201);
  expect((await res.json()).tags).toEqual([]);
});
