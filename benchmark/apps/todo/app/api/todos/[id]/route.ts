import { jsonError, notFound, readJsonObject } from "../../../../lib/http";
import { deleteTodo, getTodo, updateTodo } from "../../../../lib/store";
import { validateTitle } from "../../../../lib/validate";

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Context) {
  const { id } = await params;
  const todo = getTodo(id);
  if (!todo) {
    return notFound();
  }
  return Response.json(todo);
}

export async function PATCH(req: Request, { params }: Context) {
  const { id } = await params;
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const changes: { title?: string; done?: boolean } = {};
  if ("title" in body) {
    const result = validateTitle(body.title);
    if (!result.ok) {
      return jsonError(result.error, 400);
    }
    changes.title = result.title;
  }
  if ("done" in body) {
    if (typeof body.done !== "boolean") {
      return jsonError("done must be a boolean", 400);
    }
    changes.done = body.done;
  }
  const todo = updateTodo(id, changes);
  if (!todo) {
    return notFound();
  }
  return Response.json(todo);
}

export async function DELETE(_req: Request, { params }: Context) {
  const { id } = await params;
  if (!deleteTodo(id)) {
    return notFound();
  }
  return new Response(null, { status: 204 });
}
