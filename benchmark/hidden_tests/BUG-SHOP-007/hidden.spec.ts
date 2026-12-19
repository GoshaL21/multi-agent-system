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

test("a quantity over 99 shows the quantity message", async ({ page, request }) => {
  const product = await newProduct(request, "9", 1000);
  await addViaList(page, product, "150");
  await expect(page.getByTestId(`status-${product.id}`)).toContainText("Quantity must be a whole number");
});

test("after a failed add the cart is still empty", async ({ page, request }) => {
  const product = await newProduct(request, "9", 1);
  await addViaList(page, product, "3");
  await expect(page.getByTestId(`status-${product.id}`)).not.toContainText("Added");
  await page.goto("/cart");
  await expect(page.getByTestId("empty-cart")).toBeVisible();
});

test("positive: a valid add shows the success text", async ({ page, request }) => {
  const product = await newProduct(request, "9", 5);
  await addViaList(page, product, "2");
  await expect(page.getByTestId(`status-${product.id}`)).toHaveText(`Added 2 × ${product.name} to the cart`);
});
