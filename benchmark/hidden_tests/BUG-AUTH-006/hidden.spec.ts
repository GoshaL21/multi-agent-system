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

test("the API names the minimum length", async ({ request }) => {
  await register(request, uniqueEmail("api-short"));
  const res = await request.patch("/api/me", {
    data: { currentPassword: "good-password", newPassword: "1234567" },
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Password must be at least 8 characters");
});

test("the page names the maximum length", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("long"));
  await changePassword(page, "good-password", "z".repeat(73));
  await expect(page.getByTestId("password-error")).toHaveText(
    "Password must be at most 72 characters",
  );
});

test("the page still explains a wrong current password", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("cur"));
  await changePassword(page, "wrong-password", "valid-password");
  await expect(page.getByTestId("password-error")).toHaveText("Current password is incorrect");
});

test("positive: a valid new password is accepted", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("valid"));
  await changePassword(page, "good-password", "12345678");
  await expect(page.getByTestId("password-notice")).toHaveText("Password changed");
});
