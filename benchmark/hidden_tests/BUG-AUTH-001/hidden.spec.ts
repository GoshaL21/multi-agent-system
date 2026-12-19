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

test("an empty email is rejected with a message", async ({ request }) => {
  const res = await register(request, "");
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Enter a valid email address");
});

test("an email with a space is rejected", async ({ request }) => {
  const res = await register(request, `jan kowalski-${Date.now()}@example.com`);
  expect(res.status()).toBe(400);
});

test("the form shows the error for an address without a domain", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Email", { exact: true }).fill(`jan-${Date.now()}@`);
  await page.getByLabel("Name", { exact: true }).fill("Jan");
  await page.getByLabel("Password", { exact: true }).fill("good-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByTestId("form-error")).toHaveText("Enter a valid email address");
  await expect(page).toHaveURL(/\/register$/);
});

test("positive: a plus-address with a long domain is accepted", async ({ request }) => {
  const res = await register(request, `ala+test-${Date.now()}@mail.example.co.uk`);
  expect(res.status()).toBe(201);
});
