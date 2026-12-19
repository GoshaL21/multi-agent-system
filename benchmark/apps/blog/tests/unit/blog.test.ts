import { beforeEach, describe, expect, it } from "vitest";
import { POST as comment } from "../../app/api/posts/[slug]/comments/route";
import { GET as getPost } from "../../app/api/posts/[slug]/route";
import { GET as list, POST as create } from "../../app/api/posts/route";
import { resetStore } from "../../lib/posts";
import { parsePage, slugify, validatePost } from "../../lib/validate";

const BASE = "http://localhost/api/posts";

function send(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function ctx(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

async function publish(title: string, tags: string[] = [], body = "Some text.") {
  return create(send(BASE, { title, body, tags }));
}

beforeEach(() => {
  resetStore();
});

describe("slugs and validation", () => {
  it("makes URL slugs from titles", () => {
    expect(slugify("Hello, Next.js 16!")).toBe("hello-next-js-16");
    expect(slugify("Café crème à Łódź")).toBe("cafe-creme-a-odz"); // ł has no ASCII decomposition
  });

  it("accepts a 120-character title and 5 tags", () => {
    const result = validatePost({ title: "t".repeat(120), body: "b", tags: ["a", "b", "c", "d", "e"] });
    expect(result.ok).toBe(true);
  });

  it("normalises tags", () => {
    const result = validatePost({ title: "Tags", body: "b", tags: [" Next ", "next", "React"] });
    expect(result.ok && result.value.tags).toEqual(["next", "react"]);
  });

  it("treats missing tags as none", () => {
    const result = validatePost({ title: "No tags", body: "b" });
    expect(result.ok && result.value.tags).toEqual([]);
  });

  it("parses page numbers", () => {
    expect(parsePage(null)).toBe(1);
    expect(parsePage("3")).toBe(3);
  });
});

describe("API", () => {
  it("creates a post and reads it with its comments", async () => {
    const res = await publish("First post", ["intro"]);
    expect(res.status).toBe(201);
    expect((await res.json()).slug).toBe("first-post");
    await comment(send(`${BASE}/first-post/comments`, { author: "Ola", body: "Nice!" }), ctx("first-post"));
    const post = await (await getPost(new Request(`${BASE}/first-post`), ctx("first-post"))).json();
    expect(post.title).toBe("First post");
    expect(post.comments.map((c: { body: string }) => c.body)).toEqual(["Nice!"]);
  });

  it("pages newest first, 5 per page", async () => {
    for (let i = 1; i <= 7; i++) {
      await publish(`Post ${i}`);
    }
    const first = await (await list(new Request(`${BASE}?page=1`))).json();
    expect(first.posts.map((p: { title: string }) => p.title)).toEqual([
      "Post 7",
      "Post 6",
      "Post 5",
      "Post 4",
      "Post 3",
    ]);
    expect(first.pages).toBe(2);
    const second = await (await list(new Request(`${BASE}?page=2`))).json();
    expect(second.posts).toHaveLength(2);
  });

  it("filters by tag and searches with a regular expression", async () => {
    await publish("Next tips", ["next"]);
    await publish("React tips", ["react"]);
    const tagged = await (await list(new Request(`${BASE}?tag=next`))).json();
    expect(tagged.total).toBe(1);
    const found = await (await list(new Request(`${BASE}?q=${encodeURIComponent("^react")}`))).json();
    expect(found.posts.map((p: { title: string }) => p.title)).toEqual(["React tips"]);
  });

  it("searches plain words case-insensitively", async () => {
    await publish("Deploying", [], "We use Docker for deployment.");
    const found = await (await list(new Request(`${BASE}?q=docker`))).json();
    expect(found.total).toBe(1);
  });
});
