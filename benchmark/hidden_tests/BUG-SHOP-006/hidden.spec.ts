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

test("the cart page says how many are left", async ({ page, request }) => {
  const product = await newProduct(request, "20", 3);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 3 } });
  await request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  await request.post("/api/checkout", { data: { email: "fast@example.com" } });
  await checkoutViaCart(page, "slow@example.com");
  await expect(page.getByTestId("checkout-error")).toHaveText(`Only 1 left of ${product.name}`);
});

test("a failed checkout takes nothing out of stock", async ({ page, request }) => {
  const product = await newProduct(request, "5", 2);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  await request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  await request.post("/api/checkout", { data: { email: "x@example.com" } });
  const res = await page.request.post("/api/checkout", { data: { email: "y@example.com" } });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toBe(`Only 1 left of ${product.name}`);
  expect((await (await request.get(`/api/products/${product.id}`)).json()).stock).toBe(1);
});

test("positive: checkout with enough stock works", async ({ request }) => {
  const product = await newProduct(request, "5", 2);
  await request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  expect((await request.post("/api/checkout", { data: { email: "z@example.com" } })).status()).toBe(201);
});
