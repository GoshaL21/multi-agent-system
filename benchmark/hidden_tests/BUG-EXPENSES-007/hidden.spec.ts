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

test("the form says that the description is required", async ({ page }) => {
  const month = uniqueMonth();
  await page.goto(`/?month=${month}`);
  await addViaForm(page, "", "10", `${month}-02`);
  await expect(page.getByTestId("form-error")).toHaveText("Description is required");
});

test("the import page shows the line error", async ({ page }) => {
  await importViaForm(page, `${uniqueMonth()}-01,Lunch,ten,food`);
  await expect(page.getByTestId("import-error")).toHaveText(
    "Line 1: Amount must be a positive number with at most 2 decimal places",
  );
});

test("positive: a valid expense is added without an error", async ({ page }) => {
  const month = uniqueMonth();
  const description = unique("Fine");
  await page.goto(`/?month=${month}`);
  await addViaForm(page, description, "10", `${month}-02`);
  await expect(page.getByRole("row").filter({ hasText: description })).toHaveCount(1);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});
