export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72;
export const MAX_NAME = 50;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function checkName(value: unknown): Result<string> {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length === 0) {
    return fail("Name is required");
  }
  if (name.length > MAX_NAME) {
    return fail(`Name is too long (max ${MAX_NAME} characters)`);
  }
  return { ok: true, value: name };
}

export function checkPassword(value: unknown): Result<string> {
  if (typeof value !== "string" || value.length < MIN_PASSWORD) {
    return fail(`Password must be at least ${MIN_PASSWORD} characters`);
  }
  if (value.length > MAX_PASSWORD) {
    return fail(`Password must be at most ${MAX_PASSWORD} characters`);
  }
  return { ok: true, value };
}

export type Registration = { email: string; name: string; password: string };

export function validateRegistration(body: Record<string, unknown>): Result<Registration> {
  const email = normalizeEmail(body.email);
  if (!EMAIL.test(email)) {
    return fail("Enter a valid email address");
  }
  const name = checkName(body.name);
  if (!name.ok) {
    return name;
  }
  const password = checkPassword(body.password);
  if (!password.ok) {
    return password;
  }
  return { ok: true, value: { email, name: name.value, password: password.value } };
}

// A new password (profile page): the same length rules as at sign-up, and it must
// differ from the current one.
export function checkNewPassword(value: unknown, current: string): Result<string> {
  if (typeof value !== "string" || value.length < MIN_PASSWORD) {
    return fail(`Password must be at least ${MIN_PASSWORD} characters`);
  }
  if (value.length > MAX_PASSWORD) {
    return fail(`Password must be at most ${MAX_PASSWORD} characters`);
  }
  if (value === current) {
    return fail("The new password must be different from the current one");
  }
  return { ok: true, value };
}
