import { jsonError, readJsonObject } from "../../../lib/http";
import { createExpense, listExpenses } from "../../../lib/store";
import { parseMonth, validateExpense } from "../../../lib/validate";

export const dynamic = "force-dynamic";

// GET /api/expenses?month=2030-05[&category=food]
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const month = parseMonth(params.get("month"));
  if (!month) {
    return jsonError("month must look like 2030-05", 400);
  }
  return Response.json(listExpenses(month, params.get("category") ?? undefined));
}

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validateExpense(body);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  return Response.json(createExpense(result.value), { status: 201 });
}
