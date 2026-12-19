import { type Category, isCategory } from "./categories";
import { parseAmount } from "./money";

export const MAX_DESCRIPTION = 80;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export type ExpenseInput = { description: string; amount: number; category: Category; date: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

export function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || !DATE.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return null;
  }
  return value;
}

export function parseMonth(value: string | null): string | null {
  return value !== null && MONTH.test(value) ? value : null;
}

export function validateExpense(body: Record<string, unknown>): Result<ExpenseInput> {
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length === 0) {
    return fail("Description is required");
  }
  if (description.length > MAX_DESCRIPTION) {
    return fail(`Description is too long (max ${MAX_DESCRIPTION} characters)`);
  }
  const amount = parseAmount(body.amount);
  if (amount === null) {
    return fail("Amount must be a positive number with at most 2 decimal places");
  }
  const category = body.category as Category;
  if (!isCategory(category)) {
    return fail("Unknown category");
  }
  const date = parseDate(body.date);
  if (!date) {
    return fail("Date must be a calendar date like 2030-05-01");
  }
  return { ok: true, value: { description, amount, category, date } };
}
