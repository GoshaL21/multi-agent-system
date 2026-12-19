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

test("a missing start is rejected with 400", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, { roomId: 1, title: unique("No start"), end: `${day}T10:00`, attendees: 3 });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toMatch(/date-time/i);
});

test("a day that does not exist is rejected and nothing is stored", async ({ request }) => {
  const title = unique("Feb 30");
  const res = await book(request, {
    roomId: 1, title, start: "2131-02-30T10:00", end: "2131-02-30T11:00", attendees: 3,
  });
  expect(res.status()).toBe(400);
  const march = await (await request.get("/api/bookings?date=2131-03-02")).json();
  expect(march.filter((b: { title: string }) => b.title === title)).toHaveLength(0);
});

test("a time with a space instead of T is rejected", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 3, title: unique("Space"), start: `${day} 09:00`, end: `${day} 10:00`, attendees: 1,
  });
  expect(res.status()).toBe(400);
});

test("positive: a booking ending at 23:59 is accepted", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 3, title: unique("Late"), start: `${day}T23:00`, end: `${day}T23:59`, attendees: 2,
  });
  expect(res.status()).toBe(201);
});
