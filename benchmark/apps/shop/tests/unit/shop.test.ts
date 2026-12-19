import { beforeEach, describe, expect, it } from "vitest";
import { PATCH as setCartQty } from "../../app/api/cart/[productId]/route";
import { GET as getCart, POST as addToCart } from "../../app/api/cart/route";
import { POST as checkout } from "../../app/api/checkout/route";
import { cartCookie, cartLines, readCart } from "../../lib/cart";
import { validateCheckout } from "../../lib/checkout";
import { formatPrice, parsePrice } from "../../lib/money";
import { createProduct, productById, resetStore } from "../../lib/store";

const BASE = "http://localhost/api";

function send(url: string, body: unknown, cookie = "", method = "POST") {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

function cookieOf(res: Response): string {
  return (res.headers.get("Set-Cookie") ?? "").split(";")[0];
}

beforeEach(() => {
  resetStore();
});

describe("money and cart cookie", () => {
  it("parses and formats prices", () => {
    expect(parsePrice("12.99")).toBe(1299);
    expect(parsePrice(5)).toBe(500);
    expect(formatPrice(1299)).toBe("12.99 zł");
  });

  it("round-trips the cart cookie", () => {
    const cookie = cartCookie([{ id: "p1", qty: 2 }]).split(";")[0];
    expect(readCart(new Request(BASE, { headers: { Cookie: cookie } }))).toEqual([{ id: "p1", qty: 2 }]);
  });

  it("prices cart lines", () => {
    expect(cartLines([{ id: "p1", qty: 2 }])).toEqual({
      lines: [{ id: "p1", name: "Notebook", price: 1290, qty: 2, lineTotal: 2580 }],
      total: 2580,
    });
  });

  it("accepts coupon codes in any case and an empty coupon", () => {
    const lower = validateCheckout({ email: "a@example.com", coupon: " save10 " });
    expect(lower.ok && lower.value.discountPercent).toBe(10);
    const none = validateCheckout({ email: "a@example.com", coupon: "" });
    expect(none.ok && none.value.discountPercent).toBe(0);
  });
});

describe("API", () => {
  it("adds to the cart and reads it back", async () => {
    const res = await addToCart(send("/cart", { productId: "p2", qty: 3 }));
    expect(res.status).toBe(200);
    const cart = await (await getCart(new Request(`${BASE}/cart`, { headers: { Cookie: cookieOf(res) } }))).json();
    expect(cart.total).toBe(1050);
  });

  it("adds the whole stock and the maximum quantity", async () => {
    const small = createProduct("Lamp", 9900, 3);
    expect((await addToCart(send("/cart", { productId: small.id, qty: 3 }))).status).toBe(200);
    const big = createProduct("Clip", 10, 500);
    expect((await addToCart(send("/cart", { productId: big.id, qty: 99 }))).status).toBe(200);
  });

  it("changes a quantity and removes a line with 0", async () => {
    const added = await addToCart(send("/cart", { productId: "p1", qty: 1 }));
    const changed = await setCartQty(send("/cart/p1", { qty: 4 }, cookieOf(added), "PATCH"), {
      params: Promise.resolve({ productId: "p1" }),
    });
    expect((await changed.json()).total).toBe(5160);
    const removed = await setCartQty(send("/cart/p1", { qty: 0 }, cookieOf(changed), "PATCH"), {
      params: Promise.resolve({ productId: "p1" }),
    });
    expect((await removed.json()).lines).toEqual([]);
  });

  it("checks out with a coupon and takes the items out of stock", async () => {
    const added = await addToCart(send("/cart", { productId: "p3", qty: 2 }));
    const res = await checkout(send("/checkout", { email: "jan@example.com", coupon: "SAVE10" }, cookieOf(added)));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ subtotal: 29800, discount: 2980, total: 26820 });
    expect(productById("p3").stock).toBe(8);
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });
});
