import { deleteBooking } from "../../../../lib/bookings";
import { jsonError } from "../../../../lib/http";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, { params }: Context) {
  const { id } = await params;
  if (!(await deleteBooking(id))) {
    return jsonError("Booking not found", 404);
  }
  return new Response(null, { status: 204 });
}
