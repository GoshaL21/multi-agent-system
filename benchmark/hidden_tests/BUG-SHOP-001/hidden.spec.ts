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

test("adding more than 99 is rejected", async ({ request }) => {
  const product = await newProduct(request, "0.50", 1000);
  const res = await request.post("/api/cart", { data: { productId: product.id, qty: 150 } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Quantity must be a whole number from 1 to 99");
});

test("a quantity sent as text is rejected", async ({ request }) => {
  const product = await newProduct(request, "1", 10);
  const res = await request.post("/api/cart", { data: { productId: product.id, qty: "2" } });
  expect(res.status()).toBe(400);
});

test("setting a negative or fractional quantity is rejected and the cart is unchanged", async ({ request }) => {
  const product = await newProduct(request, "2", 10);
  await request.post("/api/cart", { data: { productId: product.id, qty: 3 } });
  const negative = await request.patch(`/api/cart/${product.id}`, { data: { qty: -1 } });
  expect(negative.status()).toBe(400);
  const fraction = await request.patch(`/api/cart/${product.id}`, { data: { qty: 2.5 } });
  expect(fraction.status()).toBe(400);
  expect((await (await request.get("/api/cart")).json()).lines[0].qty).toBe(3);
});

test("positive: quantity 0 removes a line and 99 can be added", async ({ request }) => {
  const product = await newProduct(request, "0.10", 1000);
  expect((await request.post("/api/cart", { data: { productId: product.id, qty: 99 } })).status()).toBe(200);
  const res = await request.patch(`/api/cart/${product.id}`, { data: { qty: 0 } });
  expect(res.status()).toBe(200);
  expect((await res.json()).lines).toEqual([]);
});
