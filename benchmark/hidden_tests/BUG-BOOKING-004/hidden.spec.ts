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

test("an unknown room shows the not-found page in the browser", async ({ page }) => {
  const res = await page.goto("/rooms/123456");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("This page could not be found")).toBeVisible();
});

test("an unknown room with a date is a 404 too", async ({ request }) => {
  const res = await request.get(`/rooms/4?date=${uniqueDay()}`);
  expect(res.status()).toBe(404);
});

test("positive: an existing room page renders", async ({ page }) => {
  const day = uniqueDay();
  const title = unique("Visible");
  await book(page.request, { roomId: 3, title, start: `${day}T10:00`, end: `${day}T11:00`, attendees: 3 });
  const res = await page.goto(`/rooms/3?date=${day}`);
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Focus room");
  await expect(page.getByRole("list", { name: "Room bookings" })).toContainText(title);
});
