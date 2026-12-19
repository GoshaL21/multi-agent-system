export const MAX_TITLE = 120;
export const MAX_BODY = 10_000;
export const MAX_TAGS = 5;
export const MAX_AUTHOR = 40;
export const MAX_COMMENT = 1000;
export const PAGE_SIZE = 5;

export type PostInput = { title: string; slug: string; body: string; tags: string[] };
export type CommentInput = { author: string; body: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// "Hello, Next.js 16!" -> "hello-next-js-16"
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validatePost(body: Record<string, unknown>): Result<PostInput> {
  const title = text(body.title);
  if (title.length === 0 || title.length > MAX_TITLE) {
    return fail(`Title must be 1-${MAX_TITLE} characters`);
  }
  const slug = slugify(title);
  if (slug.length === 0) {
    return fail("Title must contain letters or digits");
  }
  const content = text(body.body);
  if (content.length === 0 || content.length > MAX_BODY) {
    return fail(`Body must be 1-${MAX_BODY} characters`);
  }
  const tags = (body.tags ?? []) as string[];
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== "string")) {
    return fail("tags must be a list of words");
  }
  const clean = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
  if (clean.length > MAX_TAGS) {
    return fail(`At most ${MAX_TAGS} tags`);
  }
  return { ok: true, value: { title, slug, body: content, tags: clean } };
}

export function validateComment(body: Record<string, unknown>): Result<CommentInput> {
  const author = text(body.author);
  if (author.length === 0 || author.length > MAX_AUTHOR) {
    return fail(`Name must be 1-${MAX_AUTHOR} characters`);
  }
  const content = text(body.body);
  if (content.length === 0) {
    return fail("Comment cannot be empty");
  }
  if (content.length > MAX_COMMENT) {
    return fail(`Comment is too long (max ${MAX_COMMENT} characters)`);
  }
  return { ok: true, value: { author, body: content } };
}

// ?page= value: absent means 1; otherwise a whole number from 1.
export function parsePage(value: string | null): number | null {
  if (value === null) {
    return 1;
  }
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1) {
    return null;
  }
  return page;
}
