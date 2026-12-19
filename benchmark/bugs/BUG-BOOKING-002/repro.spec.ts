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

test("a booking that ends when it starts is rejected with 400", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 2, title: unique("Zero"), start: `${day}T10:00`, end: `${day}T10:00`, attendees: 2,
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBeTruthy();
});
