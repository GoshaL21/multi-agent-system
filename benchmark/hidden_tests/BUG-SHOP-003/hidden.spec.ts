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

test("the product list explains the second add", async ({ page, request }) => {
  const product = await newProduct(request, "6", 3);
  await addViaList(page, product, "2");
  await expect(page.getByTestId(`status-${product.id}`)).toContainText("Added 2");
  await page.getByLabel(`Quantity of ${product.name}`).fill("2");
  await page.getByRole("button", { name: `Add ${product.name} to cart` }).click();
  await expect(page.getByTestId(`status-${product.id}`)).toHaveText(`Only 3 left of ${product.name}`);
});

test("the cart never holds more than the stock", async ({ request }) => {
  const product = await newProduct(request, "1", 4);
  for (let i = 0; i < 3; i++) {
    await request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  }
  const cart = await (await request.get("/api/cart")).json();
  expect(cart.lines[0].qty).toBe(4);
});

test("positive: adding up to exactly the stock in two steps works", async ({ request }) => {
  const product = await newProduct(request, "6", 3);
  await request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  const res = await request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  expect(res.status()).toBe(200);
});
