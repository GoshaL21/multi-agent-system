import { jsonError, readJsonObject } from "../../../lib/http";
import { parsePrice } from "../../../lib/money";
import { createProduct, listProducts } from "../../../lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(listProducts());
}

// Shop admin: add a product (no login in this demo).
export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length === 0 || name.length > 80) {
    return jsonError("Name must be 1-80 characters", 400);
  }
  const price = parsePrice(body.price);
  if (price === null) {
    return jsonError("Price must be a positive amount like 12.99", 400);
  }
  const stock = body.stock;
  if (typeof stock !== "number" || !Number.isInteger(stock) || stock < 0) {
    return jsonError("Stock must be a whole number from 0", 400);
  }
  return Response.json(createProduct(name, price, stock), { status: 201 });
}
