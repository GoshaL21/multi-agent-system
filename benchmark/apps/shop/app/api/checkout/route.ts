import { CART_COOKIE, cartLines, readCart } from "../../../lib/cart";
import { OutOfStockError, placeOrder, validateCheckout } from "../../../lib/checkout";
import { jsonError, readJsonObject } from "../../../lib/http";

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validateCheckout(body);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  const { lines } = cartLines(readCart(req));
  if (lines.length === 0) {
    return jsonError("Your cart is empty", 400);
  }

  try {
    const order = placeOrder(lines, result.value);
    const clear = `${CART_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
    return Response.json(order, { status: 201, headers: { "Set-Cookie": clear } });
  } catch (e) {
    if (e instanceof OutOfStockError) {
      return jsonError(e.message, 409);
    }
    throw e;
  }
}
