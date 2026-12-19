import type { ExpenseInput } from "./validate";

// In-memory expenses, kept on globalThis so that all route handlers in the
// Next.js server process share one instance.
export type Expense = ExpenseInput & { id: string; createdAt: string };
type Store = { expenses: Map<string, Expense>; nextId: number };

const g = globalThis as typeof globalThis & { __expenseStore?: Store };

function store(): Store {
  if (!g.__expenseStore) {
    g.__expenseStore = { expenses: new Map(), nextId: 1 };
  }
  return g.__expenseStore;
}

export function resetStore(): void {
  g.__expenseStore = undefined;
}

export function listExpenses(month?: string, category?: string): Expense[] {
  return [...store().expenses.values()]
    .filter((e) => !month || e.date.startsWith(`${month}-`))
    .filter((e) => !category || e.category === category)
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.id) - Number(b.id));
}

export function findExpense(id: string) {
  return [...store().expenses.values()].filter((e) => e.id === id)[0];
}

export function createExpense(input: ExpenseInput): Expense {
  const s = store();
  const expense: Expense = { ...input, id: String(s.nextId++), createdAt: new Date().toISOString() };
  s.expenses.set(expense.id, expense);
  return expense;
}

export function replaceExpense(id: string, input: ExpenseInput): Expense {
  const expense: Expense = { ...store().expenses.get(id)!, ...input };
  store().expenses.set(id, expense);
  return expense;
}

export function deleteExpense(id: string): boolean {
  return store().expenses.delete(id);
}
