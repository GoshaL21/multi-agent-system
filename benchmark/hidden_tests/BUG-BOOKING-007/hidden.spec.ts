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

test("too many attendees shows the capacity message", async ({ page }) => {
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Lab 1", unique("Crowd"), "09:00", "10:00", "13");
  await expect(page.getByTestId("form-error")).toContainText("fits at most 12 people");
  await expect(page.getByTestId("notice")).toHaveCount(0);
});

test("a too-long title shows the validation message", async ({ page }) => {
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Aula", "t".repeat(101), "09:00", "10:00", "3");
  await expect(page.getByTestId("form-error")).toContainText("too long");
  await expect(page.getByTestId("notice")).toHaveCount(0);
});

test("positive: a valid booking shows the notice and no error", async ({ page }) => {
  const title = unique("Fine");
  await page.goto(`/?date=${uniqueDay()}`);
  await fillForm(page, "Aula", title, "11:00", "12:00", "8");
  await expect(page.getByTestId("notice")).toHaveText(`Booked "${title}"`);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});
