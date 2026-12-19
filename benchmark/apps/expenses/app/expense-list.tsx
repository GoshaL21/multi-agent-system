"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { CATEGORIES, CATEGORY_KEYS, type Category } from "../lib/categories";
import { errorMessage, sendJson } from "../lib/client";
import { formatAmount } from "../lib/money";

type Expense = {
  id: string;
  description: string;
  amount: number;
  category: Category;
  date: string;
};

export default function ExpenseList({ initialMonth }: { initialMonth: string }) {
  const [month, setMonth] = useState(initialMonth);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<Category>("food");
  const [date, setDate] = useState(`${initialMonth}-01`);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (m: string) => {
    setListError(null);
    const res = await fetch(`/api/expenses?month=${encodeURIComponent(m)}`);
    if (!res.ok) {
      setExpenses([]);
      setListError(await errorMessage(res));
      return;
    }
    setExpenses(await res.json());
  }, []);

  useEffect(() => {
    load(month);
  }, [month, load]);

  async function add(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const res = await sendJson("/api/expenses", { description, amount, category, date });
    if (!res.ok) {
      setFormError(await errorMessage(res));
      return;
    }
    setDescription("");
    setAmount("");
    await load(month);
  }

  async function remove(expense: Expense) {
    const res = await fetch(`/api/expenses/${expense.id}`, { method: "DELETE" });
    if (!res.ok) {
      setListError(await errorMessage(res));
      return;
    }
    await load(month);
  }

  const total = expenses.reduce((sum, e) => sum + e.amount, 0);
  return (
    <>
      <label htmlFor="month">Month</label>
      <input id="month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />

      <form aria-label="Add expense" onSubmit={add}>
        <label htmlFor="description">Description</label>
        <input
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <label htmlFor="amount">Amount (PLN)</label>
        <input id="amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <label htmlFor="category">Category</label>
        <select
          id="category"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
        >
          {CATEGORY_KEYS.map((key) => (
            <option key={key} value={key}>
              {CATEGORIES[key].label}
            </option>
          ))}
        </select>
        <label htmlFor="date">Date</label>
        <input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      {formError && (
        <p role="alert" data-testid="form-error">
          {formError}
        </p>
      )}

      {listError && (
        <p role="alert" data-testid="list-error">
          {listError}
        </p>
      )}
      <table aria-label="Expenses">
        <tbody>
          {expenses.map((e) => (
            <tr key={e.id}>
              <td>{e.date}</td>
              <td>{e.description}</td>
              <td>{formatAmount(e.amount)}</td>
              <td>{CATEGORIES[e.category].label}</td>
              <td>
                <button type="button" aria-label={`Delete ${e.description}`} onClick={() => remove(e)}>
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-testid="total">Total: {formatAmount(total)} PLN</p>
    </>
  );
}
