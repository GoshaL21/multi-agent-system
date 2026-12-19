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

test("after logging out the profile shows the login link", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("bye"));
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/profile");
  await expect(page.getByTestId("logged-out")).toContainText("You are not logged in.");
  await expect(page.getByRole("button", { name: "Save name" })).toHaveCount(0);
  await page.getByTestId("logged-out").getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("an unknown session cookie is treated as logged out", async ({ page, context }) => {
  await page.goto("/");
  await context.addCookies([{ name: "session", value: "0123456789abcdef", url: page.url() }]);
  await page.goto("/profile");
  await expect(page.getByTestId("logged-out")).toBeVisible();
});

test("positive: a logged-in user sees the profile", async ({ page }) => {
  const email = uniqueEmail("hello");
  await registerViaForm(page, email);
  await page.goto("/profile");
  await expect(page.getByTestId("whoami")).toHaveText(`Signed in as Tester (${email})`);
});
