import { formatAmount } from "../../lib/money";
import { monthSummary } from "../../lib/summary";
import { parseMonth } from "../../lib/validate";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ month?: string }> };

export default async function SummaryPage({ searchParams }: Props) {
  const { month: param } = await searchParams;
  const month = parseMonth(param ?? null) ?? new Date().toISOString().slice(0, 7);
  const summary = monthSummary(month);
  return (
    <main>
      <h1>Summary for {month}</h1>
      <table aria-label="By category">
        <tbody>
          {summary.byCategory.map((c) => (
            <tr key={c.category}>
              <td>{c.label}</td>
              <td>{formatAmount(c.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-testid="month-total">Total: {formatAmount(summary.total)} PLN</p>
    </main>
  );
}
