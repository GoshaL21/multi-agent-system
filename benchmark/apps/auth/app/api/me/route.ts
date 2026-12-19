import { jsonError, readJsonObject } from "../../../lib/http";
import { sessionToken } from "../../../lib/session";
import { sessionUser, updateName, updatePassword, verifyPassword } from "../../../lib/users";
import { checkName, checkNewPassword } from "../../../lib/validate";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = sessionUser(sessionToken(req));
  if (!user) {
    return jsonError("Not logged in", 401);
  }
  return Response.json(user);
}

// Change the name and/or the password (the password needs the current one).
export async function PATCH(req: Request) {
  const user = sessionUser(sessionToken(req));
  if (!user) {
    return jsonError("Not logged in", 401);
  }
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }

  if ("newPassword" in body) {
    const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
    if (!verifyPassword(user.id, current)) {
      return jsonError("Current password is incorrect", 403);
    }

    const password = checkNewPassword(body.newPassword, current);
    if (!password.ok) {
      return jsonError(password.error, 400);
    }
    updatePassword(user.id, password.value);
  }

  if ("name" in body) {
    const name = checkName(body.name);
    if (!name.ok) {
      return jsonError(name.error, 400);
    }
    return Response.json(updateName(user.id, name.value));
  }
  return Response.json(user);
}
