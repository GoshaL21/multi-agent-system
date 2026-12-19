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

test("updating a deleted expense returns 404", async ({ request }) => {
  const created = await (
    await create(request, { description: unique("Gone"), amount: "8", category: "food", date: `${uniqueMonth()}-06` })
  ).json();
  expect((await request.delete(`/api/expenses/${created.id}`)).status()).toBe(204);
  const res = await request.patch(`/api/expenses/${created.id}`, { data: { description: "Back" } });
  expect(res.status()).toBe(404);
  expect((await res.json()).error).toBe("Expense not found");
});

test("a non-numeric id is not found", async ({ request }) => {
  const res = await request.patch("/api/expenses/abc", { data: { amount: "1" } });
  expect(res.status()).toBe(404);
});

test("positive: updating an existing expense works", async ({ request }) => {
  const created = await (
    await create(request, { description: unique("Keep"), amount: "8", category: "food", date: `${uniqueMonth()}-06` })
  ).json();
  const res = await request.patch(`/api/expenses/${created.id}`, { data: { amount: "9.10" } });
  expect(res.status()).toBe(200);
  expect((await res.json()).amount).toBe(910);
});
