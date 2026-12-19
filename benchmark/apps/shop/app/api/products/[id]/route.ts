import { jsonError } from "../../../../lib/http";
import { deleteProduct, productById } from "../../../../lib/store";

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Context) {
  const { id } = await params;
  const product = productById(id);
  if (!product) {
    return jsonError("Product not found", 404);
  }
  return Response.json(product);
}

export async function DELETE(_req: Request, { params }: Context) {
  const { id } = await params;
  if (!deleteProduct(id)) {
    return jsonError("Product not found", 404);
  }
  return new Response(null, { status: 204 });
}
