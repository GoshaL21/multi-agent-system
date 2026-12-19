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

test("the cart page still shows the other products", async ({ page, request }) => {
  const keep = await newProduct(request, "3", 10);
  const gone = await newProduct(request, "4", 10);
  await page.request.post("/api/cart", { data: { productId: keep.id, qty: 2 } });
  await page.request.post("/api/cart", { data: { productId: gone.id, qty: 1 } });
  await request.delete(`/api/products/${gone.id}`);
  await page.goto("/cart");
  await expect(page.getByRole("table", { name: "Cart" })).toContainText(keep.name);
  await expect(page.getByTestId("cart-total")).toHaveText("Total: 6.00 zł");
});

test("checkout works without the removed product", async ({ request }) => {
  const keep = await newProduct(request, "8", 10);
  const gone = await newProduct(request, "9", 10);
  await request.post("/api/cart", { data: { productId: keep.id, qty: 1 } });
  await request.post("/api/cart", { data: { productId: gone.id, qty: 1 } });
  await request.delete(`/api/products/${gone.id}`);
  const res = await request.post("/api/checkout", { data: { email: "e@example.com" } });
  expect(res.status()).toBe(201);
  expect((await res.json()).lines.map((l: { id: string }) => l.id)).toEqual([keep.id]);
});

test("positive: a cart of existing products is priced", async ({ request }) => {
  const a = await newProduct(request, "1.25", 10);
  await request.post("/api/cart", { data: { productId: a.id, qty: 4 } });
  expect((await (await request.get("/api/cart")).json()).total).toBe(500);
});
