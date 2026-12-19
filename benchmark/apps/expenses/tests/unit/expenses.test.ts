import { beforeEach, describe, expect, it } from "vitest";
import { PATCH } from "../../app/api/expenses/[id]/route";
import { GET as list, POST } from "../../app/api/expenses/route";
import { POST as importCsv } from "../../app/api/import/route";
import { GET as summary } from "../../app/api/summary/route";
import { parseCsv, splitFields } from "../../lib/csv";
import { formatAmount, parseAmount } from "../../lib/money";
import { resetStore } from "../../lib/store";

const BASE = "http://localhost/api";

function send(url: string, body: unknown, method = "POST") {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const lunch = { description: "Lunch", amount: "24.50", category: "food", date: "2030-05-03" };

beforeEach(() => {
  resetStore();
});

describe("amounts", () => {
  it("parses decimal amounts to cents", () => {
    expect(parseAmount("12.50")).toBe(1250);
    expect(parseAmount("12,5")).toBe(1250);
    expect(parseAmount(7)).toBe(700);
    expect(parseAmount(" 0.01 ")).toBe(1);
    expect(parseAmount("9999999.99")).toBe(999999999);
  });

  it("formats cents", () => {
    expect(formatAmount(1250)).toBe("12.50");
    expect(formatAmount(5)).toBe("0.05");
  });
});

describe("CSV", () => {
  it("splits quoted fields", () => {
    expect(splitFields('2030-05-01,"Pizza, large",31.90,food')).toEqual([
      "2030-05-01",
      "Pizza, large",
      "31.90",
      "food",
    ]);
    expect(splitFields('a,"say ""hi""",c')).toEqual(["a", 'say "hi"', "c"]);
  });

  it("parses lines, skipping the header and blank lines", () => {
    const { rows, errors } = parseCsv(
      "date,description,amount,category\n2030-05-01,Bus,4.40,transport\n\n2030-05-02,Rent,2500,housing\n",
    );
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.amount)).toEqual([440, 250000]);
  });
});

describe("API", () => {
  it("creates and lists an expense", async () => {
    const res = await POST(send("/expenses", lunch));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ description: "Lunch", amount: 2450, category: "food" });
    const listed = await (await list(new Request(`${BASE}/expenses?month=2030-05`))).json();
    expect(listed).toHaveLength(1);
  });

  it("accepts the smallest amount and an 80-character description", async () => {
    const res = await POST(send("/expenses", { ...lunch, amount: "0.01", description: "d".repeat(80) }));
    expect(res.status).toBe(201);
  });

  it("accepts a leap day", async () => {
    expect((await POST(send("/expenses", { ...lunch, date: "2032-02-29" }))).status).toBe(201);
  });

  it("rejects a missing description", async () => {
    const res = await POST(send("/expenses", { ...lunch, description: " " }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Description is required");
  });

  it("updates only the given fields", async () => {
    const created = await (await POST(send("/expenses", lunch))).json();
    const res = await PATCH(send(`/expenses/${created.id}`, { amount: "30" }, "PATCH"), {
      params: Promise.resolve({ id: created.id }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ description: "Lunch", amount: 3000 });
  });

  it("sums a month by category", async () => {
    await POST(send("/expenses", lunch));
    await POST(send("/expenses", { ...lunch, amount: "10.00" }));
    await POST(send("/expenses", { ...lunch, category: "transport", amount: "4.40" }));
    await POST(send("/expenses", { ...lunch, date: "2030-06-01" }));
    const res = await summary(new Request(`${BASE}/summary?month=2030-05`));
    expect(await res.json()).toEqual({
      month: "2030-05",
      total: 3890,
      byCategory: [
        { category: "food", label: "Food", total: 3450 },
        { category: "transport", label: "Transport", total: 440 },
      ],
    });
  });

  it("imports a valid CSV", async () => {
    const csv = '2030-07-01,"Cinema, 2 tickets",48,fun\n2030-07-02,Groceries,123.45,food';
    const res = await importCsv(send("/import", { csv }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ imported: 2 });
  });
});
