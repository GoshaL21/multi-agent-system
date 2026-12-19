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

test("an empty description in an update is a 400 with a message", async ({ request }) => {
  const created = await (
    await create(request, { description: unique("Desc"), amount: "8", category: "food", date: `${uniqueMonth()}-06` })
  ).json();
  const res = await request.patch(`/api/expenses/${created.id}`, { data: { description: "" } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Description is required");
});

test("an impossible date in an update is a 400 and nothing changes", async ({ request }) => {
  const month = uniqueMonth();
  const created = await (
    await create(request, { description: unique("Date"), amount: "8", category: "food", date: `${month}-06` })
  ).json();
  const res = await request.patch(`/api/expenses/${created.id}`, { data: { date: `${month}-32` } });
  expect(res.status()).toBe(400);
  const list = await (await request.get(`/api/expenses?month=${month}`)).json();
  expect(list[0].date).toBe(`${month}-06`);
});

test("positive: a valid update is a 200", async ({ request }) => {
  const created = await (
    await create(request, { description: unique("Ok"), amount: "8", category: "food", date: `${uniqueMonth()}-06` })
  ).json();
  const res = await request.patch(`/api/expenses/${created.id}`, { data: { description: "Renamed" } });
  expect(res.status()).toBe(200);
});
