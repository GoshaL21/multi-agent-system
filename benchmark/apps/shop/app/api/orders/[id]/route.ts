import { jsonError } from "../../../../lib/http";
import { findOrder } from "../../../../lib/store";

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Context) {
  const { id } = await params;
  const order = findOrder(id);
  if (!order) {
    return jsonError("Order not found", 404);
  }
  return Response.json(order);
}
