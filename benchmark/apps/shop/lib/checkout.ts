import type { CartLine } from "./cart";
import { type Order, productById, saveOrder } from "./store";

export const COUPONS: Record<string, number> = { SAVE10: 10, WELCOME5: 5 };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Checkout = { email: string; discountPercent: number };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export class OutOfStockError extends Error {}

export function validateCheckout(body: Record<string, unknown>): Result<Checkout> {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!EMAIL.test(email)) {
    return { ok: false, error: "Enter a valid email address" };
  }
  const coupon = body.coupon as string | undefined;
  if (coupon !== undefined && typeof coupon !== "string") {
    return { ok: false, error: "Coupon code must be text" };
  }
  const code = coupon?.trim().toUpperCase() ?? "";
  if (code !== "" && !(code in COUPONS)) {
    return { ok: false, error: `Unknown coupon code ${code}` };
  }
  return { ok: true, value: { email, discountPercent: code ? COUPONS[code] : 0 } };
}

// Takes the items out of stock and saves the order; throws OutOfStockError if any
// line asks for more than is left (then nothing changes).
export function placeOrder(lines: CartLine[], checkout: Checkout): Order {
  for (const line of lines) {
    const product = productById(line.id);
    if (line.qty > product.stock) {
      throw new OutOfStockError(`Only ${product.stock} left of ${product.name}`);
    }
  }
  for (const line of lines) {
    productById(line.id).stock -= line.qty;
  }
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const discount = Math.round((subtotal * checkout.discountPercent) / 100);
  return saveOrder({
    email: checkout.email,
    lines: lines.map(({ id, name, price, qty }) => ({ id, name, price, qty })),
    subtotal,
    discount,
    total: subtotal - discount,
  });
}
