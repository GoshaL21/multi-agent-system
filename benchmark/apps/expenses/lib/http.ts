export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export function notFound(): Response {
  return jsonError("Expense not found", 404);
}

// Returns the parsed body if it is a JSON object, otherwise null.
export async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await req.json();
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}
