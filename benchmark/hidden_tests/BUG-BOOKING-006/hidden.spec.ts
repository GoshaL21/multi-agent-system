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

test("the next room id after the last room is not found", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 4, title: unique("Room four"), start: `${day}T12:00`, end: `${day}T13:00`, attendees: 2,
  });
  expect(res.status()).toBe(404);
  expect((await res.json()).error).toBe("Room 4 does not exist");
});

test("a very large room id is not found", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 2000000000, title: unique("Huge"), start: `${day}T12:00`, end: `${day}T13:00`, attendees: 2,
  });
  expect(res.status()).toBe(404);
});

test("positive: booking room 3 works", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 3, title: unique("Real"), start: `${day}T12:00`, end: `${day}T13:00`, attendees: 2,
  });
  expect(res.status()).toBe(201);
  expect((await res.json()).roomName).toBe("Focus room");
});
