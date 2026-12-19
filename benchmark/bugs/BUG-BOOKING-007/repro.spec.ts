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

test("a taken slot shows the conflict message, not a success", async ({ page, request }) => {
  const day = uniqueDay();
  await book(request, { roomId: 3, title: unique("Taken"), start: `${day}T10:00`, end: `${day}T11:00`, attendees: 2 });
  await page.goto(`/?date=${day}`);
  await fillForm(page, "Focus room", unique("Mine"), "10:00", "11:00", "2");
  await expect(page.getByTestId("form-error")).toContainText("already booked");
  await expect(page.getByTestId("notice")).toHaveCount(0);
});
