// An error with an HTTP status and a message that is safe to show to the user.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

// HttpError -> its status and message; anything else is unexpected and is re-thrown.
export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) {
    return jsonError(e.message, e.status);
  }
  throw e;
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
