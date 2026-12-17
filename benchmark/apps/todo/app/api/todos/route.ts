import { jsonError, readJsonObject } from "../../../lib/http";
import { createTodo, listTodos } from "../../../lib/store";
import { validateTitle } from "../../../lib/validate";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(listTodos());
}

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validateTitle(body.title);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  const todo = createTodo(result.title);
  return Response.json(todo, { status: 201 });
}
