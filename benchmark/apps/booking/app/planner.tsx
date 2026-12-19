"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";

type Room = { id: number; name: string; capacity: number };
type Booking = {
  id: string;
  roomId: number;
  roomName: string;
  title: string;
  start: string;
  end: string;
  attendees: number;
};

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return typeof data.error === "string" ? data.error : "Something went wrong";
  } catch {
    return "Something went wrong";
  }
}

export default function Planner({ initialDate }: { initialDate: string }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [date, setDate] = useState(initialDate);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [listError, setListError] = useState<string | null>(null);

  const [roomId, setRoomId] = useState("");
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("10:00");
  const [attendees, setAttendees] = useState("1");
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/rooms")
      .then((res) => res.json())
      .then(setRooms)
      .catch(() => setListError("Could not load rooms"));
  }, []);

  const loadBookings = useCallback(async (day: string) => {
    setListError(null);
    const res = await fetch(`/api/bookings?date=${encodeURIComponent(day)}`);
    if (!res.ok) {
      setBookings([]);
      setListError(await errorMessage(res));
      return;
    }
    setBookings(await res.json());
  }, []);

  useEffect(() => {
    loadBookings(date);
  }, [date, loadBookings]);

  async function book(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId: Number(roomId),
        title,
        start: `${date}T${from}`,
        end: `${date}T${to}`,
        attendees: Number(attendees),
      }),
    });
    if (!res.ok) {
      setFormError(await errorMessage(res));
      return;
    }
    const booking: Booking = await res.json();
    setNotice(`Booked "${booking.title}"`);
    setTitle("");
    await loadBookings(date);
  }

  async function cancel(booking: Booking) {
    setNotice(null);
    const res = await fetch(`/api/bookings/${booking.id}`, { method: "DELETE" });
    if (!res.ok) {
      setListError(await errorMessage(res));
      return;
    }
    await loadBookings(date);
  }

  return (
    <>
      <section aria-label="Rooms">
        <h2>Rooms</h2>
        <ul>
          {rooms.map((room) => (
            <li key={room.id}>
              <Link href={`/rooms/${room.id}?date=${date}`}>{room.name}</Link> (up to{" "}
              {room.capacity})
            </li>
          ))}
        </ul>
      </section>

      <label htmlFor="day">Day</label>
      <input id="day" type="date" value={date} onChange={(e) => setDate(e.target.value)} />

      <form aria-label="New booking" onSubmit={book}>
        <label htmlFor="room">Room</label>
        <select id="room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
          <option value="">Choose a room</option>
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name}
            </option>
          ))}
        </select>
        <label htmlFor="title">Title</label>
        <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="from">From</label>
        <input id="from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
        <label htmlFor="to">To</label>
        <input id="to" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
        <label htmlFor="attendees">Attendees</label>
        <input
          id="attendees"
          type="number"
          value={attendees}
          onChange={(e) => setAttendees(e.target.value)}
        />
        <button type="submit">Book</button>
      </form>
      {formError && (
        <p role="alert" data-testid="form-error">
          {formError}
        </p>
      )}
      {notice && <p data-testid="notice">{notice}</p>}

      <h2>Bookings on {date}</h2>
      {listError && (
        <p role="alert" data-testid="list-error">
          {listError}
        </p>
      )}
      <ul aria-label="Bookings">
        {bookings.map((b) => (
          <li key={b.id}>
            <span>
              {b.start.slice(11)}–{b.end.slice(11)} {b.roomName}: {b.title} ({b.attendees})
            </span>
            <button type="button" aria-label={`Cancel ${b.title}`} onClick={() => cancel(b)}>
              Cancel
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
