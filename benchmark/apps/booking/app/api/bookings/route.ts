import { createBooking, listBookingsOn } from "../../../lib/bookings";
import { errorResponse, jsonError, readJsonObject } from "../../../lib/http";
import { parseDate, validateBooking } from "../../../lib/validate";

export const dynamic = "force-dynamic";

// GET /api/bookings?date=2030-05-01: the bookings that start on that day.
export async function GET(req: Request) {
  const date = parseDate(new URL(req.url).searchParams.get("date"));
  if (!date) {
    return jsonError("date must be a calendar date like 2030-05-01", 400);
  }
  return Response.json(await listBookingsOn(date));
}

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validateBooking(body);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  try {
    const booking = await createBooking(result.value);
    return Response.json(booking, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
