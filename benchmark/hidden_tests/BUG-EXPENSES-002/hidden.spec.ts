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

test("19.999 is rejected instead of becoming 20.00", async ({ request }) => {
  const res = await create(request, {
    description: unique("Round"), amount: "19.999", category: "fun", date: `${uniqueMonth()}-03`,
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toContain("at most 2 decimal places");
});

test("the form rejects an amount with a comma and three decimals", async ({ page }) => {
  const month = uniqueMonth();
  const description = unique("Comma");
  await page.goto(`/?month=${month}`);
  await addViaForm(page, description, "5,125", `${month}-08`);
  await expect(page.getByTestId("form-error")).toContainText("at most 2 decimal places");
  await expect(page.getByRole("row").filter({ hasText: description })).toHaveCount(0);
});

test("positive: 19.99 is stored exactly", async ({ request }) => {
  const res = await create(request, {
    description: unique("Exact"), amount: "19.99", category: "fun", date: `${uniqueMonth()}-03`,
  });
  expect(res.status()).toBe(201);
  expect((await res.json()).amount).toBe(1999);
});
