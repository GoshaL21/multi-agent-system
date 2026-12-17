import { expect, type APIRequestContext, test } from "@playwright/test";

function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function titleExists(request: APIRequestContext, title: string): Promise<boolean> {
  const todos: { title: string }[] = await (await request.get("/api/todos")).json();
  return todos.some((t) => t.title === title || t.title === title.trim());
}

test("a whitespace-only title is rejected with 400", async ({ request }) => {
  const res = await request.post("/api/todos", { data: { title: "    " } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBeTruthy();
});

test("a 201-character title is rejected and not stored", async ({ request }) => {
  const prefix = unique("Too long");
  const title = prefix + "y".repeat(201 - prefix.length);
  const res = await request.post("/api/todos", { data: { title } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBeTruthy();
  expect(await titleExists(request, title)).toBe(false);
});

test("a non-string title is rejected with 400", async ({ request }) => {
  const res = await request.post("/api/todos", { data: { title: 12345 } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBeTruthy();
});

test("positive: a title of exactly 200 characters is accepted", async ({ request }) => {
  const prefix = unique("Max length");
  const title = prefix + "x".repeat(200 - prefix.length);
  const res = await request.post("/api/todos", { data: { title } });
  expect(res.status()).toBe(201);
  expect((await res.json()).title).toBe(title);
  expect(await titleExists(request, title)).toBe(true);
});
