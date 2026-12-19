import { jsonError } from "../../../lib/http";
import { monthSummary } from "../../../lib/summary";
import { parseMonth } from "../../../lib/validate";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const month = parseMonth(new URL(req.url).searchParams.get("month"));
  if (!month) {
    return jsonError("month must look like 2030-05", 400);
  }
  return Response.json(monthSummary(month));
}
