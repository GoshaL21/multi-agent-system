import { cartCookie, cartLines, MAX_QTY, readCart, setQty } from "../../../../lib/cart";
import { jsonError, readJsonObject } from "../../../../lib/http";
import { productById } from "../../../../lib/store";

type Context = { params: Promise<{ productId: string }> };

// Set the quantity of a product in the cart; 0 removes it.
export async function PATCH(req: Request, { params }: Context) {
  const { productId } = await params;
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const qty = body.qty as number;
  if (!Number.isInteger(qty) || qty < 0 || qty > MAX_QTY) {
    return jsonError(`Quantity must be a whole number from 0 to ${MAX_QTY}`, 400);
  }
  const product = productById(productId);
  if (!product) {
    return jsonError("Product not found", 404);
  }
  if (qty > product.stock) {
    return jsonError(`Only ${product.stock} left of ${product.name}`, 409);
  }
  const updated = setQty(readCart(req), product.id, qty);
  return Response.json(cartLines(updated), { headers: { "Set-Cookie": cartCookie(updated) } });
}
