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

test("a boolean coupon is rejected with a message", async ({ request }) => {
  const res = await request.post("/api/checkout", { data: { email: "b@example.com", coupon: true } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Coupon code must be text");
});

test("a coupon list is rejected and nothing is bought", async ({ request }) => {
  const product = await newProduct(request, "4", 5);
  await request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  const res = await request.post("/api/checkout", { data: { email: "c@example.com", coupon: ["SAVE10"] } });
  expect(res.status()).toBe(400);
  expect((await (await request.get(`/api/products/${product.id}`)).json()).stock).toBe(5);
});

test("positive: a lower-case coupon code works", async ({ request }) => {
  const product = await newProduct(request, "10", 5);
  await request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  const res = await request.post("/api/checkout", { data: { email: "d@example.com", coupon: "save10" } });
  expect(res.status()).toBe(201);
  expect((await res.json()).discount).toBe(100);
});
