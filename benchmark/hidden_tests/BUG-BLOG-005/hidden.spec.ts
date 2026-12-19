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

test("titles with the same slug are duplicates", async ({ request }) => {
  const stamp = `${Date.now()} ${Math.random().toString(36).slice(2, 6)}`;
  expect((await publish(request, { title: `Hello, World ${stamp}` })).status()).toBe(201);
  const res = await publish(request, { title: `hello world ${stamp}!` });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toBe("A post with this title already exists");
});

test("the form reports a duplicate without a server error", async ({ page, request }) => {
  const title = unique("Form twice");
  await publish(request, { title });
  const responses: number[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/api/posts")) responses.push(r.status());
  });
  await page.goto("/new");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Again.");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByTestId("form-error")).toContainText("already exists");
  expect(responses).toEqual([409]);
});

test("positive: a new title is published", async ({ request }) => {
  const res = await publish(request, { title: unique("Fresh") });
  expect(res.status()).toBe(201);
});
