import { CATEGORIES, type Category } from "./categories";
import { listExpenses } from "./store";

export type CategoryTotal = { category: Category; label: string; total: number };

export function monthSummary(month: string): { month: string; total: number; byCategory: CategoryTotal[] } {
  const totals = new Map<Category, number>();
  for (const e of listExpenses(month)) {
    totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
  }
  const byCategory = [...totals.entries()]
    .map(([category, total]) => ({ category, label: CATEGORIES[category].label, total }))
    .sort((a, b) => b.total - a.total);
  return { month, total: byCategory.reduce((sum, c) => sum + c.total, 0), byCategory };
}
