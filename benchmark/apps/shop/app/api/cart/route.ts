import { cartCookie, cartLines, MAX_QTY, readCart, setQty } from "../../../lib/cart";
import { jsonError, readJsonObject } from "../../../lib/http";
import { productById } from "../../../lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return Response.json(cartLines(readCart(req)));
}

// Add qty of a product to the cart.
export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const qty = body.qty as number;
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    return jsonError(`Quantity must be a whole number from 1 to ${MAX_QTY}`, 400);
  }
  const product = productById(String(body.productId));
  if (!product) {
    return jsonError("Product not found", 404);
  }

  const items = readCart(req);
  const inCart = items.find((i) => i.id === product.id)?.qty ?? 0;
  if (inCart + qty > product.stock) {
    return jsonError(`Only ${product.stock} left of ${product.name}`, 409);
  }
  const updated = setQty(items, product.id, inCart + qty);
  return Response.json(cartLines(updated), { headers: { "Set-Cookie": cartCookie(updated) } });
}
