import { beforeEach, describe, expect, it } from "vitest";
import { DELETE, GET as getOne, PATCH } from "../../app/api/todos/[id]/route";
import { GET as list, POST } from "../../app/api/todos/route";
import { resetStore } from "../../lib/store";

const BASE = "http://localhost/api/todos";

function post(body: unknown) {
  return POST(
    new Request(BASE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function patch(id: string, body: unknown) {
  return PATCH(
    new Request(`${BASE}/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  resetStore();
});

describe("POST /api/todos", () => {
  it("creates a todo", async () => {
    const res = await post({ title: "Buy milk" });
    expect(res.status).toBe(201);
    const todo = await res.json();
    expect(todo).toMatchObject({ title: "Buy milk", done: false });
    expect(typeof todo.id).toBe("string");
  });

  it("accepts a title of exactly 200 characters", async () => {
    const title = "a".repeat(200);
    const res = await post({ title });
    expect(res.status).toBe(201);
    expect((await res.json()).title).toBe(title);
  });

  it("trims surrounding whitespace", async () => {
    const res = await post({ title: "   Walk the dog  " });
    expect(res.status).toBe(201);
    expect((await res.json()).title).toBe("Walk the dog");
  });

  it("accepts unicode and emoji titles", async () => {
    const title = "Zakupy: żółć, 日本語 🛒✅";
    const res = await post({ title });
    expect(res.status).toBe(201);
    expect((await res.json()).title).toBe(title);
  });
});

describe("GET /api/todos", () => {
  it("lists created todos", async () => {
    await post({ title: "One" });
    await post({ title: "Two" });
    const res = await list();
    expect(res.status).toBe(200);
    const todos = await res.json();
    expect(todos.map((t: { title: string }) => t.title)).toEqual(["One", "Two"]);
  });
});

describe("/api/todos/[id]", () => {
  it("returns a single todo", async () => {
    const created = await (await post({ title: "Read" })).json();
    const res = await getOne(new Request(`${BASE}/${created.id}`), ctx(created.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: created.id, title: "Read" });
  });

  it("marks a todo as done", async () => {
    const created = await (await post({ title: "Cook" })).json();
    const res = await patch(created.id, { done: true });
    expect(res.status).toBe(200);
    expect((await res.json()).done).toBe(true);
  });

  it("renames a todo with a trimmed 200-character title", async () => {
    const created = await (await post({ title: "Old" })).json();
    const title = "b".repeat(200);
    const res = await patch(created.id, { title: `  ${title}  ` });
    expect(res.status).toBe(200);
    expect((await res.json()).title).toBe(title);
  });

  it("rejects an empty title on update", async () => {
    const created = await (await post({ title: "Keep me" })).json();
    const res = await patch(created.id, { title: "   " });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeTruthy();
  });

  it("deletes a todo", async () => {
    const created = await (await post({ title: "Temp" })).json();
    const res = await DELETE(new Request(`${BASE}/${created.id}`), ctx(created.id));
    expect(res.status).toBe(204);
    const todos = await (await list()).json();
    expect(todos.find((t: { id: string }) => t.id === created.id)).toBeUndefined();
  });
});
