import { type APIRequestContext, expect, test } from "@playwright/test";

// Products and stock live in server memory shared by all tests: every test adds
// its own product. The cart is a cookie, so it is separate per test.
async function newProduct(request: APIRequestContext, price: string, stock: number) {
  const name = `Item ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const res = await request.post("/api/products", { data: { name, price, stock } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; name: string };
}

test("lists the products", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Products" })).toContainText("Notebook");
  await expect(page.getByRole("list", { name: "Products" })).toContainText("12.90 zł");
});

test("adds a product to the cart from the list", async ({ page, request }) => {
  const product = await newProduct(request, "19.99", 10);
  await page.goto("/");
  await page.getByLabel(`Quantity of ${product.name}`).fill("2");
  await page.getByRole("button", { name: `Add ${product.name} to cart` }).click();
  await expect(page.getByTestId(`status-${product.id}`)).toHaveText(`Added 2 × ${product.name} to the cart`);
  await page.goto("/cart");
  await expect(page.getByRole("table", { name: "Cart" })).toContainText(product.name);
  await expect(page.getByTestId("cart-total")).toHaveText("Total: 39.98 zł");
});

test("the whole stock can be added", async ({ page, request }) => {
  const product = await newProduct(request, "5", 3);
  const res = await page.request.post("/api/cart", { data: { productId: product.id, qty: 3 } });
  expect(res.status()).toBe(200);
  await page.goto("/cart");
  await expect(page.getByTestId("cart-total")).toHaveText("Total: 15.00 zł");
});

test("changes a quantity in the cart", async ({ page, request }) => {
  const product = await newProduct(request, "2.50", 20);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 1 } });
  await page.goto("/cart");
  const qty = page.getByLabel(`Quantity of ${product.name}`);
  await qty.fill("4");
  await qty.blur();
  await expect(page.getByTestId("cart-total")).toHaveText("Total: 10.00 zł");
});

test("removes a product from the cart", async ({ page, request }) => {
  const product = await newProduct(request, "7", 5);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  await page.goto("/cart");
  await page.getByRole("button", { name: `Remove ${product.name}` }).click();
  await expect(page.getByTestId("empty-cart")).toBeVisible();
});

test("checks out with a coupon and sees the order", async ({ page, request }) => {
  const product = await newProduct(request, "100", 5);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  await page.goto("/cart");
  await page.getByLabel("Email").fill("buyer@example.com");
  await page.getByLabel("Coupon code").fill("welcome5");
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thank you for your order");
  await expect(page.getByTestId("discount")).toHaveText("Discount: −10.00 zł");
  await expect(page.getByTestId("order-total")).toHaveText("Total: 190.00 zł");
  const after = await (await request.get(`/api/products/${product.id}`)).json();
  expect(after.stock).toBe(3);
  await page.goto("/cart");
  await expect(page.getByTestId("empty-cart")).toBeVisible();
});

test("buying the last items empties the stock", async ({ page, request }) => {
  const product = await newProduct(request, "1", 2);
  await page.request.post("/api/cart", { data: { productId: product.id, qty: 2 } });
  const res = await page.request.post("/api/checkout", { data: { email: "last@example.com" } });
  expect(res.status()).toBe(201);
  expect((await (await request.get(`/api/products/${product.id}`)).json()).stock).toBe(0);
});

test("99 items can be added at once", async ({ page, request }) => {
  const product = await newProduct(request, "0.10", 1000);
  const res = await page.request.post("/api/cart", { data: { productId: product.id, qty: 99 } });
  expect(res.status()).toBe(200);
  expect((await res.json()).total).toBe(990);
});
