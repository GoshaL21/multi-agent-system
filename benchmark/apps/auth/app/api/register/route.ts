import { jsonError, readJsonObject } from "../../../lib/http";
import { sessionCookie } from "../../../lib/session";
import { createUser, startSession } from "../../../lib/users";
import { validateRegistration } from "../../../lib/validate";

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validateRegistration(body);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  const { email, name, password } = result.value;
  const user = createUser(email, name, password);
  if (!user) {
    return jsonError("An account with this email already exists", 409);
  }
  const token = startSession(user.id);
  return Response.json(user, { status: 201, headers: { "Set-Cookie": sessionCookie(token) } });
}
