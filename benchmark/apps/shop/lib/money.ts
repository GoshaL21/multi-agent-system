const PRICE = /^\d{1,6}(\.\d{1,2})?$/;

// "12.99" -> 1299 (grosze), or null.
export function parsePrice(value: unknown): number | null {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!PRICE.test(text)) {
    return null;
  }
  const cents = Math.round(Number(text) * 100);
  return cents > 0 ? cents : null;
}

export function formatPrice(cents: number): string {
  return `${(cents / 100).toFixed(2)} zł`;
}
