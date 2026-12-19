import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// Expenses live in server memory shared by all tests: every test uses its own
// random month (years 2100-9999) and unique descriptions.
function uniqueMonth(): string {
  const year = 2100 + Math.floor(Math.random() * 7900);
  return `${year}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, "0")}`;
}

function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function create(request: APIRequestContext, data: Record<string, unknown>) {
  return request.post("/api/expenses", { data });
}

async function addViaForm(page: Page, description: string, amount: string, date: string) {
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Amount (PLN)").fill(amount);
  await page.getByLabel("Date").fill(date);
  await page.getByRole("button", { name: "Add" }).click();
}

async function importViaForm(page: Page, csv: string) {
  await page.goto("/import");
  await page.getByLabel("CSV").fill(csv);
  await page.getByRole("button", { name: "Import" }).click();
}

test("a file with a bad line shows the error and imports nothing", async ({ page, request }) => {
  const month = uniqueMonth();
  await importViaForm(page, `${month}-01,${unique("Good")},10,food\n${month}-02,${unique("Typo")},1O.50,food`);
  await expect(page.getByTestId("import-error")).toContainText("Line 2:");
  await expect(page.getByTestId("import-notice")).toHaveCount(0);
  const list = await (await request.get(`/api/expenses?month=${month}`)).json();
  expect(list).toHaveLength(0);
});
