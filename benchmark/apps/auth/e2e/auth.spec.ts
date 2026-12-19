import { expect, type Page, test } from "@playwright/test";

// Users live in server memory shared by all tests: every test uses a unique email.
function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function registerViaForm(page: Page, email: string, name: string, password: string) {
  await page.goto("/register");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByTestId("whoami")).toBeVisible(); // wait until the profile has loaded
}

test("registers and lands on the profile", async ({ page }) => {
  const email = uniqueEmail("new");
  await registerViaForm(page, email, "Zofia", "zofia-password");
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByTestId("whoami")).toHaveText(`Signed in as Zofia (${email})`);
});

test("logs in with the form", async ({ page, request }) => {
  const email = uniqueEmail("login");
  await request.post("/api/register", {
    data: { email, name: "Jan", password: "jan-password" },
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("jan-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByTestId("whoami")).toHaveText(`Signed in as Jan (${email})`);
});

test("logging out ends the session", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("out"), "Ewa", "ewa-password");
  await expect(page.getByTestId("whoami")).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
});

test("renames the user", async ({ page }) => {
  await registerViaForm(page, uniqueEmail("rename"), "Old Name", "rename-password");
  await page.getByLabel("Name", { exact: true }).fill("Nowe Imię 🙂");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByTestId("name-notice")).toHaveText("Name saved");
  await expect(page.getByTestId("whoami")).toContainText("Signed in as Nowe Imię 🙂");
});

test("changes the password", async ({ page }) => {
  const email = uniqueEmail("pw");
  await registerViaForm(page, email, "Piotr", "first-password");
  await page.getByLabel("Current password").fill("first-password");
  await page.getByLabel("New password").fill("second-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByTestId("password-notice")).toHaveText("Password changed");
  const login = await page.request.post("/api/login", {
    data: { email, password: "second-password" },
  });
  expect(login.status()).toBe(200);
});

test("an 8-character password is enough", async ({ request }) => {
  const res = await request.post("/api/register", {
    data: { email: uniqueEmail("eight"), name: "Osiem", password: "8chars!!" },
  });
  expect(res.status()).toBe(201);
});

test("a 72-character new password is accepted", async ({ page }) => {
  const email = uniqueEmail("long");
  await registerViaForm(page, email, "Long", "start-password");
  await page.getByLabel("Current password").fill("start-password");
  await page.getByLabel("New password").fill("q".repeat(72));
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByTestId("password-notice")).toHaveText("Password changed");
});
