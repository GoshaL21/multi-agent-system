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

test("a missing date is rejected with 400", async ({ request }) => {
  const res = await request.get("/api/bookings");
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toMatch(/calendar date/);
});

test("the planner shows an error for a bad date instead of crashing", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.goto("/?date=not-a-date");
  await expect(page.getByTestId("list-error")).toContainText("calendar date");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Room booking");
  expect(errors).toEqual([]);
});

test("positive: a valid date returns the list", async ({ request }) => {
  const day = uniqueDay();
  const title = unique("Listed");
  await book(request, { roomId: 1, title, start: `${day}T09:00`, end: `${day}T10:00`, attendees: 5 });
  const res = await request.get(`/api/bookings?date=${day}`);
  expect(res.status()).toBe(200);
  const list = await res.json();
  expect(list.map((b: { title: string }) => b.title)).toEqual([title]);
});
