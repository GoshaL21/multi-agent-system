import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// Users live in server memory shared by all tests: every test uses a unique email.
function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function register(request: APIRequestContext, email: string, password = "good-password", name = "Tester") {
  return request.post("/api/register", { data: { email, name, password } });
}

async function registerViaForm(page: Page, email: string, password = "good-password") {
  await page.goto("/register");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Name", { exact: true }).fill("Tester");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByTestId("whoami")).toBeVisible();
}

async function changePassword(page: Page, current: string, next: string) {
  await page.getByLabel("Current password").fill(current);
  await page.getByLabel("New password").fill(next);
  await page.getByRole("button", { name: "Change password" }).click();
}

test("login works with a different capitalisation", async ({ request }) => {
  const email = uniqueEmail("Mixed.Case");
  expect((await register(request, email, "mixed-password")).status()).toBe(201);
  const res = await request.post("/api/login", {
    data: { email: email.toLowerCase(), password: "mixed-password" },
  });
  expect(res.status()).toBe(200);
});

test("emails are stored in lower case", async ({ request }) => {
  const email = uniqueEmail("UPPER");
  const res = await register(request, email.toUpperCase());
  expect(res.status()).toBe(201);
  expect((await res.json()).email).toBe(email.toLowerCase());
});

test("positive: login with the exact registered email works", async ({ request }) => {
  const email = uniqueEmail("exact");
  await register(request, email, "exact-password");
  const res = await request.post("/api/login", { data: { email, password: "exact-password" } });
  expect(res.status()).toBe(200);
});
