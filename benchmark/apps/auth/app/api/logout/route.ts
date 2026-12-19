import { clearedSessionCookie, sessionToken } from "../../../lib/session";
import { endSession } from "../../../lib/users";

export async function POST(req: Request) {
  const token = sessionToken(req);
  if (token) {
    endSession(token);
  }
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearedSessionCookie() } });
}
