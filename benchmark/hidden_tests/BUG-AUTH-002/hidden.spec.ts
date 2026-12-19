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

test("a 7-character new password is rejected and the old one still works", async ({ request }) => {
  const email = uniqueEmail("seven");
  await register(request, email, "first-password");
  const res = await request.patch("/api/me", {
    data: { currentPassword: "first-password", newPassword: "1234567" },
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Password must be at least 8 characters");
  const login = await request.post("/api/login", { data: { email, password: "first-password" } });
  expect(login.status()).toBe(200);
});

test("the profile page explains a too-short new password", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("form"), "first-password");
  await changePassword(page, "first-password", "cat");
  await expect(page.getByTestId("password-error")).toHaveText("Password must be at least 8 characters");
  await expect(page.getByTestId("password-notice")).toHaveCount(0);
});

test("positive: an 8-character new password is accepted", async ({ request }) => {
  const email = uniqueEmail("eight");
  await register(request, email, "first-password");
  const res = await request.patch("/api/me", {
    data: { currentPassword: "first-password", newPassword: "8chars!!" },
  });
  expect(res.status()).toBe(200);
  const login = await request.post("/api/login", { data: { email, password: "8chars!!" } });
  expect(login.status()).toBe(200);
});
