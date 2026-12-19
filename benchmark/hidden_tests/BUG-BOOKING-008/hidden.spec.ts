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

test("the API explains a capacity error", async ({ request }) => {
  const day = uniqueDay();
  const res = await book(request, { roomId: 2, title: unique("Big"), start: `${day}T09:00`, end: `${day}T10:00`, attendees: 20 });
  expect(res.status()).toBe(422);
  expect((await res.json()).error).toBe("Lab 1 fits at most 12 people");
});

test("the API explains a conflict", async ({ request }) => {
  const day = uniqueDay();
  const slot = { roomId: 1, start: `${day}T09:00`, end: `${day}T10:00`, attendees: 2 };
  await book(request, { ...slot, title: unique("One") });
  const res = await book(request, { ...slot, title: unique("Two") });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toBe("Aula is already booked at that time");
});

test("the form shows a validation message from the server", async ({ page }) => {
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Aula", unique("Long day"), "08:00", "17:00", "5");
  await expect(page.getByTestId("form-error")).toHaveText("A booking can last at most 8 hours");
});

test("positive: a booking at full capacity is accepted", async ({ page }) => {
  const title = unique("Full");
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Focus room", title, "13:00", "14:00", "4");
  await expect(page.getByTestId("notice")).toHaveText(`Booked "${title}"`);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});
