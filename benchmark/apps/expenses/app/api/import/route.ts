import { parseCsv } from "../../../lib/csv";
import { jsonError, readJsonObject } from "../../../lib/http";
import { createExpense } from "../../../lib/store";

// POST {"csv": "..."}: all lines are imported, or none (the first bad line is reported).
export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body || typeof body.csv !== "string") {
    return jsonError('Send {"csv": "<text>"}', 400);
  }
  const { rows, errors } = parseCsv(body.csv);
  if (errors.length > 0) {
    const first = errors[0];
    return Response.json({ error: `Line ${first.line}: ${first.error}`, errors }, { status: 422 });
  }
  if (rows.length === 0) {
    return jsonError("Nothing to import", 400);
  }
  const imported = rows.map(createExpense).length;
  return Response.json({ imported }, { status: 201 });
}
