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

test("the profile page explains a wrong current password and stays", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("stay"));
  await changePassword(page, "not-my-password", "another-password");
  await expect(page.getByTestId("password-error")).toHaveText("Current password is incorrect");
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByTestId("whoami")).toBeVisible();
});

test("an empty current password is a 403 too", async ({ request }) => {
  await register(request, uniqueEmail("emptypw"));
  const res = await request.patch("/api/me", { data: { newPassword: "another-password" } });
  expect(res.status()).toBe(403);
});

test("positive: the right current password changes it", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("right"));
  await changePassword(page, "good-password", "better-password");
  await expect(page.getByTestId("password-notice")).toHaveText("Password changed");
});
