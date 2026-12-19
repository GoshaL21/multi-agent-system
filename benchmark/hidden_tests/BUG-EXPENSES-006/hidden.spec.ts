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

test("the API refuses the whole file when one line is bad", async ({ request }) => {
  const month = uniqueMonth();
  const res = await request.post("/api/import", {
    data: { csv: `${month}-01,${unique("A")},10,food\n${month}-31x,${unique("B")},5,food\n${month}-03,${unique("C")},7,fun` },
  });
  expect(res.status()).toBe(422);
  expect((await res.json()).error).toBe("Line 2: Date must be a calendar date like 2030-05-01");
  expect(await (await request.get(`/api/expenses?month=${month}`)).json()).toHaveLength(0);
});

test("the page explains a file where every line is bad", async ({ page }) => {
  await importViaForm(page, "yesterday,Lunch,12,food\ntoday,Dinner,30,food");
  await expect(page.getByTestId("import-error")).toHaveText(
    "Line 1: Date must be a calendar date like 2030-05-01",
  );
  await expect(page.getByTestId("import-notice")).toHaveCount(0);
});

test("positive: a valid file shows how many were imported", async ({ page }) => {
  const month = uniqueMonth();
  await importViaForm(page, `${month}-01,${unique("X")},10,food\n${month}-02,${unique("Y")},4,transport`);
  await expect(page.getByTestId("import-notice")).toHaveText("Imported 2 expenses");
  await expect(page.getByTestId("import-error")).toHaveCount(0);
});
