import { jsonError, notFound, readJsonObject } from "../../../../lib/http";
import { formatAmount } from "../../../../lib/money";
import { deleteExpense, findExpense, replaceExpense } from "../../../../lib/store";
import { validateExpense } from "../../../../lib/validate";

type Context = { params: Promise<{ id: string }> };

// Partial update: the given fields replace the stored ones, then the whole
// expense is validated again.
export async function PATCH(req: Request, { params }: Context) {
  const { id } = await params;
  const existing = findExpense(id);
  if (!existing) {
    return notFound();
  }
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const merged = {
    description: existing.description,
    amount: formatAmount(existing.amount),
    category: existing.category,
    date: existing.date,
    ...body,
  };

  const result = validateExpense(merged);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  return Response.json(replaceExpense(id, result.value));
}

export async function DELETE(_req: Request, { params }: Context) {
  const { id } = await params;
  if (!deleteExpense(id)) {
    return notFound();
  }
  return new Response(null, { status: 204 });
}
