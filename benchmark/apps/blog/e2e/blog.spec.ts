import { type APIRequestContext, expect, test } from "@playwright/test";

// Posts live in server memory shared by all tests: unique titles and tags per test.
function unique(prefix: string): string {
  return `${prefix} ${Date.now()} ${Math.random().toString(36).slice(2, 8)}`;
}

function publish(request: APIRequestContext, title: string, tags: string[] = [], body = "Text.") {
  return request.post("/api/posts", { data: { title, body, tags } });
}

test("writes a post with the form and opens it", async ({ page }) => {
  const title = unique("Hello world");
  await page.goto("/new");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("First paragraph.\n\nSecond paragraph.");
  await page.getByRole("textbox", { name: "Tags (comma-separated)", exact: true }).fill("Intro, News");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.getByRole("article").getByText("Second paragraph.")).toBeVisible();
  await expect(page.getByTestId("tags")).toContainText("#intro");
  await expect(page.getByTestId("tags")).toContainText("#news");
});

test("comments on a post", async ({ page, request }) => {
  const title = unique("Discuss");
  const post = await (await publish(request, title)).json();
  await page.goto(`/posts/${post.slug}`);
  await page.getByRole("textbox", { name: "Your name", exact: true }).fill("Kasia");
  await page.getByRole("textbox", { name: "Comment", exact: true }).fill("Great post 👍");
  await page.getByRole("button", { name: "Post comment" }).click();
  await expect(page.getByRole("list", { name: "Comment list" })).toContainText("Kasia: Great post 👍");
  await expect(page.getByRole("textbox", { name: "Comment", exact: true })).toHaveValue("");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Comments (1)" })).toBeVisible();
});

test("pages through a tag, five posts per page", async ({ page, request }) => {
  const tag = `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 1; i <= 6; i++) {
    await publish(request, unique(`Paged ${i}`), [tag]);
  }
  await page.goto(`/?tag=${tag}`);
  await expect(page.getByRole("list", { name: "Posts" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByTestId("pager")).toContainText("Page 1 of 2");
  await page.getByRole("link", { name: "Older" }).click();
  await expect(page.getByRole("list", { name: "Posts" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Posts" })).toContainText("Paged 1");
});

test("the tag link on a post lists the tagged posts", async ({ page, request }) => {
  const tag = `tag${Date.now()}`;
  const post = await (await publish(request, unique("Tagged"), [tag])).json();
  await page.goto(`/posts/${post.slug}`);
  await page.getByRole("link", { name: `#${tag}` }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Posts tagged ${tag}`);
  await expect(page.getByRole("list", { name: "Posts" })).toContainText(post.title);
});

test("searches posts by a word", async ({ page, request }) => {
  const word = `zebra${Date.now()}`;
  const title = unique("Animals");
  await publish(request, title, [], `A text about a ${word}.`);
  await page.goto("/");
  await page.getByRole("textbox", { name: "Search", exact: true }).fill(word.toUpperCase());
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("list", { name: "Posts" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Posts" })).toContainText(title);
});

test("a 120-character title with five tags is accepted", async ({ request }) => {
  const prefix = unique("Long");
  const title = prefix + "x".repeat(120 - prefix.length);
  const res = await publish(request, title, ["a1", "b2", "c3", "d4", "e5"]);
  expect(res.status()).toBe(201);
  expect((await res.json()).tags).toHaveLength(5);
});

test("the API lists the second page", async ({ request }) => {
  const tag = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 1; i <= 7; i++) {
    await publish(request, unique(`Api ${i}`), [tag]);
  }
  const res = await request.get(`/api/posts?tag=${tag}&page=2`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ page: 2, pages: 2, total: 7 });
  expect(body.posts).toHaveLength(2);
});
