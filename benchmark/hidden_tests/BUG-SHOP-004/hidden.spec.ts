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

test("a cookie with a broken percent escape is an empty cart", async ({ request }) => {
  const res = await request.get("/api/cart", { headers: { Cookie: "cart=%E0%A4%A" } });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ lines: [], total: 0 });
});

test("adding to the cart replaces an unreadable cookie", async ({ page, context, request }) => {
  const product = await newProduct(request, "2", 10);
  await page.goto("/");
  await context.addCookies([{ name: "cart", value: "old-format:p1x2", url: page.url() }]);
  const res = await page.request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  expect(res.status()).toBe(200);
  await page.goto("/cart");
  await expect(page.getByRole("table", { name: "Cart" })).toContainText(product.name);
});

test("positive: a valid cart cookie is read", async ({ request }) => {
  const cookie = `cart=${encodeURIComponent(JSON.stringify([{ id: "p2", qty: 2 }]))}`;
  const res = await request.get("/api/cart", { headers: { Cookie: cookie } });
  expect((await res.json()).total).toBe(700);
});
