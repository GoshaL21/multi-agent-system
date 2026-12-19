import { query } from "./db";
import { HttpError } from "./http";
import type { BookingInput } from "./validate";

export type Room = { id: number; name: string; capacity: number };

export type Booking = {
  id: string;
  roomId: number;
  roomName: string;
  title: string;
  start: string; // 2030-05-01T09:00 (UTC)
  end: string;
  attendees: number;
};

type Row = {
  id: string;
  room_id: number;
  room_name: string;
  title: string;
  starts_at: Date;
  ends_at: Date;
  attendees: number;
};

const SELECT_BOOKINGS = `
  SELECT b.id, b.room_id, r.name AS room_name, b.title, b.starts_at, b.ends_at, b.attendees
  FROM bookings b JOIN rooms r ON r.id = b.room_id`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function minutes(date: Date): string {
  return date.toISOString().slice(0, 16);
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    roomId: row.room_id,
    roomName: row.room_name,
    title: row.title,
    start: minutes(row.starts_at),
    end: minutes(row.ends_at),
    attendees: row.attendees,
  };
}

function isPgError(e: unknown, code: string): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === code;
}

export async function listRooms(): Promise<Room[]> {
  return query<Room>("SELECT id, name, capacity FROM rooms ORDER BY id");
}

export async function getRoom(id: number) {
  const rows = await query<Room>("SELECT id, name, capacity FROM rooms WHERE id = $1", [id]);
  return rows[0];
}

// Bookings that start on the given day (YYYY-MM-DD, UTC), optionally for one room.
export async function listBookingsOn(date: string, roomId?: number): Promise<Booking[]> {
  const rows = await query<Row>(
    `${SELECT_BOOKINGS}
     WHERE b.starts_at >= $1::date AND b.starts_at < $1::date + 1
       AND ($2::integer IS NULL OR b.room_id = $2)
     ORDER BY b.starts_at, r.id`,
    [date, roomId ?? null],
  );
  return rows.map(toBooking);
}

export async function createBooking(input: BookingInput): Promise<Booking> {
  const room = await getRoom(input.roomId);
  if (!room) {
    throw new HttpError(404, `Room ${input.roomId} does not exist`);
  }

  if (input.attendees > room.capacity) {
    throw new HttpError(422, `${room.name} fits at most ${room.capacity} people`);
  }

  try {
    const [row] = await query<{ id: string }>(
      `INSERT INTO bookings (room_id, title, starts_at, ends_at, attendees)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [room.id, input.title, input.start, input.end, input.attendees],
    );
    return {
      id: row.id,
      roomId: room.id,
      roomName: room.name,
      title: input.title,
      start: minutes(input.start),
      end: minutes(input.end),
      attendees: input.attendees,
    };
  } catch (e) {
    if (isPgError(e, "23P01")) {
      throw new HttpError(409, `${room.name} is already booked at that time`);
    }
    throw e;
  }
}

export async function deleteBooking(id: string): Promise<boolean> {
  if (!UUID.test(id)) {
    return false;
  }
  const rows = await query("DELETE FROM bookings WHERE id = $1 RETURNING id", [id]);
  return rows.length > 0;
}
