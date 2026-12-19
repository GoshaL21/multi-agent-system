import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// Expenses live in server memory shared by all tests: every test uses its own
// random month (years 2100-9999) and unique descriptions.
function uniqueMonth(): string {
  const year = 2100 + Math.floor(Math.random() * 7900);
  const month = 1 + Math.floor(Math.random() * 12);
  return `${year}-${String(month).padStart(2, "0")}`;
}

function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function create(request: APIRequestContext, data: Record<string, unknown>) {
  return request.post("/api/expenses", { data });
}

async function addViaForm(page: Page, description: string, amount: string, category: string, date: string) {
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Amount (PLN)").fill(amount);
  await page.getByLabel("Category").selectOption({ label: category });
  await page.getByLabel("Date").fill(date);
  await page.getByRole("button", { name: "Add" }).click();
}

test("adds an expense with the form", async ({ page }) => {
  const month = uniqueMonth();
  const description = unique("Coffee");
  await page.goto(`/?month=${month}`);
  await addViaForm(page, description, "12,50", "Food", `${month}-10`);
  const row = page.getByRole("row").filter({ hasText: description });
  await expect(row).toContainText("12.50");
  await expect(row).toContainText("Food");
  await expect(page.getByTestId("total")).toHaveText("Total: 12.50 PLN");
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});

test("lists the expenses of the chosen month", async ({ page, request }) => {
  const month = uniqueMonth();
  const description = unique("Train");
  await create(request, { description, amount: "89.90", category: "transport", date: `${month}-15` });
  await page.goto("/");
  await page.getByLabel("Month").fill(month);
  await expect(page.getByRole("row").filter({ hasText: description })).toContainText("89.90");
});

test("deletes an expense", async ({ page, request }) => {
  const month = uniqueMonth();
  const description = unique("Mistake");
  await create(request, { description, amount: "5", category: "other", date: `${month}-02` });
  await page.goto(`/?month=${month}`);
  await page.getByRole("button", { name: `Delete ${description}` }).click();
  await expect(page.getByRole("row").filter({ hasText: description })).toHaveCount(0);
});

test("the summary page shows totals per category", async ({ page, request }) => {
  const month = uniqueMonth();
  await create(request, { description: unique("Rent"), amount: "2000", category: "housing", date: `${month}-01` });
  await create(request, { description: unique("Kino"), amount: "35.5", category: "fun", date: `${month}-20` });
  await page.goto(`/summary?month=${month}`);
  const table = page.getByRole("table", { name: "By category" });
  await expect(table.getByRole("row").nth(0)).toHaveText("Housing2000.00");
  await expect(table.getByRole("row").nth(1)).toHaveText("Fun35.50");
  await expect(page.getByTestId("month-total")).toHaveText("Total: 2035.50 PLN");
});

test("imports a CSV file with a header and quoted fields", async ({ page, request }) => {
  const month = uniqueMonth();
  const a = unique("Pizza, large");
  const b = unique("Bus ticket");
  await page.goto("/import");
  await page
    .getByLabel("CSV")
    .fill(`date,description,amount,category\n${month}-03,"${a}",31.90,food\n${month}-04,${b},4.40,transport`);
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByTestId("import-notice")).toHaveText("Imported 2 expenses");
  const listed = await (await request.get(`/api/expenses?month=${month}`)).json();
  expect(listed.map((e: { description: string }) => e.description)).toEqual([a, b]);
});

test("the largest amount is accepted", async ({ request }) => {
  const res = await create(request, {
    description: unique("Flat"),
    amount: "9999999.99",
    category: "housing",
    date: `${uniqueMonth()}-28`,
  });
  expect(res.status()).toBe(201);
  expect((await res.json()).amount).toBe(999999999);
});

test("an amount with two decimals is kept exactly", async ({ request }) => {
  const res = await create(request, {
    description: unique("Exact"),
    amount: "0.29",
    category: "food",
    date: `${uniqueMonth()}-11`,
  });
  expect((await res.json()).amount).toBe(29);
});

test("an expense can be moved to another category", async ({ request }) => {
  const created = await (
    await create(request, { description: unique("Move"), amount: "15", category: "food", date: `${uniqueMonth()}-05` })
  ).json();
  const res = await request.patch(`/api/expenses/${created.id}`, { data: { category: "fun" } });
  expect(res.status()).toBe(200);
  expect((await res.json()).category).toBe("fun");
});
