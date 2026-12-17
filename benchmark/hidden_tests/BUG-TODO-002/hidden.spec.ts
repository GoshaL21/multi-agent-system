import { expect, test } from "@playwright/test";

test("GET on an unknown todo id returns 404", async ({ request }) => {
  const res = await request.get("/api/todos/does-not-exist-hidden-get");
  expect(res.status()).toBe(404);
  expect((await res.json()).error).toBeTruthy();
});

test("DELETE on an unknown todo id returns 404", async ({ request }) => {
  const res = await request.delete("/api/todos/does-not-exist-hidden-delete");
  expect(res.status()).toBe(404);
  expect((await res.json()).error).toBeTruthy();
});

test("deleting the same todo twice returns 404 the second time", async ({ request }) => {
  const created = await (
    await request.post("/api/todos", { data: { title: `Twice ${Date.now()}` } })
  ).json();
  expect((await request.delete(`/api/todos/${created.id}`)).status()).toBe(204);
  const again = await request.delete(`/api/todos/${created.id}`);
  expect(again.status()).toBe(404);
});

test("positive: GET on an existing todo returns 200 with the todo", async ({ request }) => {
  const title = `Existing ${Date.now()}`;
  const created = await (await request.post("/api/todos", { data: { title } })).json();
  const res = await request.get(`/api/todos/${created.id}`);
  expect(res.status()).toBe(200);
  expect((await res.json()).title).toBe(title);
});
