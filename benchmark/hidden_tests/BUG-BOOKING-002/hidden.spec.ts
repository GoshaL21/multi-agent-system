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

async function fillForm(page: import("@playwright/test").Page, room: string, title: string, from: string, to: string, attendees: string) {
  await page.getByLabel("Room", { exact: true }).selectOption({ label: room });
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("From", { exact: true }).fill(from);
  await page.getByLabel("To", { exact: true }).fill(to);
  await page.getByLabel("Attendees", { exact: true }).fill(attendees);
  await page.getByRole("button", { name: "Book" }).click();
}

test("the form explains a zero-length booking", async ({ page }) => {
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Aula", unique("Same time"), "14:30", "14:30", "10");
  await expect(page.getByTestId("form-error")).toContainText("end time must be after the start");
  await expect(page.getByTestId("notice")).toHaveCount(0);
});

test("a zero-length booking at midnight is rejected via the API", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 1, title: unique("Midnight"), start: `${day}T00:00`, end: `${day}T00:00`, attendees: 1,
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toMatch(/after the start/);
});

test("positive: a one-minute booking is accepted", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, {
    roomId: 2, title: unique("Minute"), start: `${day}T10:00`, end: `${day}T10:01`, attendees: 2,
  });
  expect(res.status()).toBe(201);
});
