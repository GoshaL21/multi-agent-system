import { expect, test } from "@playwright/test";

// Todos live in server memory shared by all tests: unique titles per test.
function unique(prefix: string): string {
  return `${prefix} ${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
}

test("a deleted todo is a 404 with a message", async ({ request }) => {
  const todo = await (await request.post("/api/todos", { data: { title: unique("Gone") } })).json();
  expect((await request.delete(`/api/todos/${todo.id}`)).status()).toBe(204);
  const res = await request.get(`/api/todos/${todo.id}`);
  expect(res.status()).toBe(404);
  expect(await res.json()).toEqual({ error: "Todo not found" });
});

test("a non-numeric id is a 404", async ({ request }) => {
  const res = await request.get("/api/todos/not-an-id");
  expect(res.status()).toBe(404);
});

test("positive: an existing todo is returned", async ({ request }) => {
  const title = unique("Here");
  const todo = await (await request.post("/api/todos", { data: { title } })).json();
  const res = await request.get(`/api/todos/${todo.id}`);
  expect(res.status()).toBe(200);
  expect((await res.json()).title).toBe(title);
});
