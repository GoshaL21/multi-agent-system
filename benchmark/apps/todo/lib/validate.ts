export const MAX_TITLE_LENGTH = 200;

export type TitleResult = { ok: true; title: string } | { ok: false; error: string };

export function validateTitle(value: unknown): TitleResult {
  if (typeof value !== "string") {
    return { ok: false, error: "Title must be a string" };
  }
  const title = value.trim();
  if (title.length === 0) {
    return { ok: false, error: "Title is required" };
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: `Title is too long (max ${MAX_TITLE_LENGTH} characters)` };
  }
  return { ok: true, title };
}
