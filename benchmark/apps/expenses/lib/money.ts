// Amounts are entered as "12.50" or "12,50" (PLN) and stored as whole grosze (cents).
const AMOUNT = /^\d{1,7}(\.\d{1,2})?$/;

export function parseAmount(value: unknown): number | null {
  const text =
    typeof value === "number"
      ? String(value)
      : typeof value === "string"
        ? value.trim().replace(",", ".")
        : "";
  if (!AMOUNT.test(text)) {
    return null;
  }
  const cents = Math.round(Number(text) * 100);
  return cents > 0 ? cents : null;
}

export function formatAmount(cents: number): string {
  return (cents / 100).toFixed(2);
}
