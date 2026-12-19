import { jsonError, readJsonObject } from "../../../lib/http";
import { sessionCookie } from "../../../lib/session";
import { checkCredentials, startSession } from "../../../lib/users";
import { normalizeEmail } from "../../../lib/validate";

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const password = typeof body.password === "string" ? body.password : "";
  const user = checkCredentials(normalizeEmail(body.email), password);
  if (!user) {
    return jsonError("Invalid email or password", 401);
  }
  const token = startSession(user.id);
  return Response.json(user, { headers: { "Set-Cookie": sessionCookie(token) } });
}
