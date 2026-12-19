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

test("a line with too few fields names the line", async ({ request }) => {
  const res = await request.post("/api/import", { data: { csv: `${uniqueMonth()}-05,Taxi,30` } });
  expect(res.status()).toBe(422);
  expect((await res.json()).error).toBe("Line 1: expected 4 fields, found 3");
});

test("the import page shows the bad line", async ({ page }) => {
  const month = uniqueMonth();
  await importViaForm(page, `date,description,amount,category\n${month}-02,"Unclosed,12,food`);
  await expect(page.getByTestId("import-error")).toHaveText("Line 2: unterminated quoted field");
});

test("positive: escaped quotes inside a quoted field are imported", async ({ request }) => {
  const month = uniqueMonth();
  const res = await request.post("/api/import", {
    data: { csv: `${month}-07,"Book ""Solaris""",39.90,fun` },
  });
  expect(res.status()).toBe(201);
  const list = await (await request.get(`/api/expenses?month=${month}`)).json();
  expect(list[0].description).toBe('Book "Solaris"');
});
