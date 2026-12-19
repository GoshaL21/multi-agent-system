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

test("a malformed registration body is rejected with a message", async ({ request }) => {
  const res = await request.post("/api/register", {
    headers: { "Content-Type": "application/json" },
    data: Buffer.from("{email=a@example.com}"),
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Request body must be a JSON object");
});

test("an empty profile update body is rejected", async ({ request }) => {
  expect((await register(request, uniqueEmail("empty"))).status()).toBe(201);
  const res = await request.patch("/api/me", {
    headers: { "Content-Type": "application/json" },
    data: Buffer.from(""),
  });
  expect(res.status()).toBe(400);
});

test("positive: a JSON array body is still a 400, not a crash", async ({ request }) => {
  const res = await request.post("/api/login", { data: ["a@example.com", "pw"] });
  expect(res.status()).toBe(400);
});
