import ExpenseList from "./expense-list";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ month?: string }> };

export default async function Home({ searchParams }: Props) {
  const { month } = await searchParams;
  return (
    <main>
      <h1>Expenses</h1>
      <ExpenseList initialMonth={month ?? new Date().toISOString().slice(0, 7)} />
    </main>
  );
}
