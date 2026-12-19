import Link from "next/link";
import { notFound } from "next/navigation";
import { getRoom, listBookingsOn } from "../../../lib/bookings";
import { parseDate } from "../../../lib/validate";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
};

export default async function RoomPage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) {
    notFound();
  }
  const room = await getRoom(Number(id));
  if (!room) {
    notFound();
  }
  const { date: dateParam } = await searchParams;
  const date = parseDate(dateParam ?? null) ?? new Date().toISOString().slice(0, 10);
  const bookings = await listBookingsOn(date, room.id);
  return (
    <main>
      <p>
        <Link href={`/?date=${date}`}>All rooms</Link>
      </p>
      <h1>{room.name}</h1>
      <p data-testid="capacity">Capacity: {room.capacity} people</p>
      <h2>Bookings on {date}</h2>
      {bookings.length === 0 ? (
        <p>No bookings.</p>
      ) : (
        <ul aria-label="Room bookings">
          {bookings.map((b) => (
            <li key={b.id}>
              {b.start.slice(11)}–{b.end.slice(11)} {b.title} ({b.attendees})
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
