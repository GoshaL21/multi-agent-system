import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// Products and stock are shared by all tests: every test adds its own product.
// The cart is a cookie, so it is separate per browser context / request context.
async function newProduct(request: APIRequestContext, price: string, stock: number) {
  const name = `Item ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const res = await request.post("/api/products", { data: { name, price, stock } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; name: string };
}

async function addViaList(page: Page, product: { id: string; name: string }, qty: string) {
  await page.goto("/");
  await page.getByLabel(`Quantity of ${product.name}`).fill(qty);
  await page.getByRole("button", { name: `Add ${product.name} to cart` }).click();
}

async function checkoutViaCart(page: Page, email: string, coupon = "") {
  await page.goto("/cart");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Coupon code").fill(coupon);
  await page.getByRole("button", { name: "Place order" }).click();
}

test("the API explains an invalid email", async ({ request }) => {
  const res = await request.post("/api/checkout", { data: { email: "no-at-sign" } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Enter a valid email address");
});

test("the cart page explains an invalid email", async ({ page, request }) => {
  const product = await newProduct(request, "3", 5);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  await checkoutViaCart(page, "me@localhost");
  await expect(page.getByTestId("checkout-error")).toHaveText("Enter a valid email address");
});

test("positive: a valid checkout shows the order", async ({ page, request }) => {
  const product = await newProduct(request, "3", 5);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  await checkoutViaCart(page, "ok@example.com", "SAVE10");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thank you for your order");
});
