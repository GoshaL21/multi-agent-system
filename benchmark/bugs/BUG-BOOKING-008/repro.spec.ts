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

test("too many attendees shows how many people fit", async ({ page }) => {
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Focus room", unique("Team"), "13:00", "14:00", "6");
  await expect(page.getByTestId("form-error")).toHaveText("Focus room fits at most 4 people");
});
