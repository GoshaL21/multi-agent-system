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

test("a partial overlap is a conflict with a clear message", async ({ request }) => {
  const day = uniqueDay();
  const base = { roomId: 1, attendees: 10 };
  expect((await book(request, { ...base, title: unique("A"), start: `${day}T09:00`, end: `${day}T12:00` })).status()).toBe(201);
  const res = await book(request, { ...base, title: unique("B"), start: `${day}T11:30`, end: `${day}T13:00` });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toContain("Aula is already booked");
});

test("the form shows the conflict", async ({ page, request }) => {
  const day = uniqueDay();
  await book(request, { roomId: 3, title: unique("Taken"), start: `${day}T15:00`, end: `${day}T16:00`, attendees: 2 });
  await page.goto(`/?date=${day}`);
  await fillForm(page, "Focus room", unique("Mine"), "15:30", "16:30", "2");
  await expect(page.getByTestId("form-error")).toContainText("already booked");
});

test("positive: back-to-back bookings are both accepted", async ({ request }) => {
  const day = uniqueDay();
  const base = { roomId: 3, attendees: 1 };
  expect((await book(request, { ...base, title: unique("X"), start: `${day}T08:00`, end: `${day}T09:00` })).status()).toBe(201);
  expect((await book(request, { ...base, title: unique("Y"), start: `${day}T09:00`, end: `${day}T10:00` })).status()).toBe(201);
});
