import { cookieValue } from "./http";
import { productById } from "./store";

// The cart lives in a cookie: [{"id":"p1","qty":2}, ...] (JSON, URL-encoded).
export type CartItem = { id: string; qty: number };
export type CartLine = { id: string; name: string; price: number; qty: number; lineTotal: number };

export const CART_COOKIE = "cart";
export const MAX_QTY = 99;

function isCartItem(value: unknown): value is CartItem {
  const item = value as CartItem;
  return typeof item?.id === "string" && Number.isInteger(item?.qty) && item.qty > 0;
}

export function readCart(req: Request): CartItem[] {
  const raw = cookieValue(req, CART_COOKIE);
  if (!raw) {
    return [];
  }
  try {
    const items: unknown = JSON.parse(decodeURIComponent(raw));
    return Array.isArray(items) ? items.filter(isCartItem) : [];
  } catch {
    return []; // a cookie we can't read is an empty cart
  }
}

export function cartCookie(items: CartItem[]): string {
  return `${CART_COOKIE}=${encodeURIComponent(JSON.stringify(items))}; Path=/; SameSite=Lax`;
}

export function cartLines(items: CartItem[]): { lines: CartLine[]; total: number } {
  const lines: CartLine[] = [];
  for (const item of items) {
    const product = productById(item.id);
    if (!product) {
      continue; // the product was removed from the shop
    }
    const { id, name, price } = product;
    lines.push({ id, name, price, qty: item.qty, lineTotal: price * item.qty });
  }
  return { lines, total: lines.reduce((sum, l) => sum + l.lineTotal, 0) };
}

export function setQty(items: CartItem[], id: string, qty: number): CartItem[] {
  const rest = items.filter((i) => i.id !== id);
  return qty > 0 ? [...rest, { id, qty }] : rest;
}
