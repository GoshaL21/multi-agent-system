import { listRooms } from "../../../lib/bookings";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await listRooms());
}
