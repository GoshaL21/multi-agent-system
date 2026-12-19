import { type APIRequestContext, expect, test } from "@playwright/test";

// Each test uses its own random day (years 2100-9999): the database is shared.
function uniqueDay(): string {
  const start = Date.UTC(2100, 0, 1);
  const days = Math.floor((Date.UTC(9999, 11, 31) - start) / 86_400_000);
  return new Date(start + Math.floor(Math.random() * days) * 86_400_000).toISOString().slice(0, 10);
}

function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function book(request: APIRequestContext, data: Record<string, unknown>) {
  return request.post("/api/bookings", { data });
}

test("an invalid date is rejected with 400", async ({ request }) => {
  const res = await request.get("/api/bookings?date=2030-13-01");
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBeTruthy();
});
