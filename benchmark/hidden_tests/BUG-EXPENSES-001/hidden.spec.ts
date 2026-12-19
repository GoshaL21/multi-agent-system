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

test("the summary still works after an unknown category was sent", async ({ request }) => {
  const month = uniqueMonth();
  await create(request, { description: unique("Bad"), amount: "3", category: "Food", date: `${month}-09` });
  const res = await request.get(`/api/summary?month=${month}`);
  expect(res.status()).toBe(200);
  expect((await res.json()).total).toBe(0);
});

test("CSV import rejects an unknown category with the line number", async ({ request }) => {
  const res = await request.post("/api/import", {
    data: { csv: `${uniqueMonth()}-01,${unique("Gift")},50,presents` },
  });
  expect(res.status()).toBe(422);
  expect((await res.json()).error).toBe("Line 1: Unknown category");
});

test("the expense list still renders for that month", async ({ page, request }) => {
  const month = uniqueMonth();
  await create(request, { description: unique("Odd"), amount: "1", category: "toString", date: `${month}-12` });
  await page.goto(`/?month=${month}`);
  await expect(page.getByTestId("total")).toHaveText("Total: 0.00 PLN");
});

test("positive: the category other is accepted", async ({ request }) => {
  const res = await create(request, {
    description: unique("Misc"), amount: "2.50", category: "other", date: `${uniqueMonth()}-04`,
  });
  expect(res.status()).toBe(201);
});
