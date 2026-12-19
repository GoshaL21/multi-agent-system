export const MAX_TITLE_LENGTH = 100;
export const MAX_DURATION_MINUTES = 8 * 60;

// Times are wall-clock times in UTC, written like 2030-05-01T09:00.
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type BookingInput = {
  roomId: number;
  title: string;
  start: Date;
  end: Date;
  attendees: number;
};

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

// True for a real date-time in the format above (2030-02-30T10:00 is not one).
export function isDateTime(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_TIME.test(value)) {
    return false;
  }
  const date = new Date(`${value}:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
}

// The calendar date (YYYY-MM-DD) if the value is a real one, otherwise null.
export function parseDate(value: string | null): string | null {
  if (value === null || !DATE.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return null;
  }
  return value;
}

export function validateBooking(body: Record<string, unknown>): Result<BookingInput> {
  const roomId = body.roomId;
  if (typeof roomId !== "number" || !Number.isInteger(roomId) || roomId < 1) {
    return fail("Choose a room");
  }
  if (typeof body.title !== "string" || body.title.trim().length === 0) {
    return fail("Title is required");
  }
  const title = body.title.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    return fail(`Title is too long (max ${MAX_TITLE_LENGTH} characters)`);
  }
  if (!isDateTime(body.start) || !isDateTime(body.end)) {
    return fail("Start and end must be date-times like 2030-05-01T09:00");
  }
  const start = new Date(`${body.start}:00Z`);
  const end = new Date(`${body.end}:00Z`);
  const attendees = body.attendees;
  if (typeof attendees !== "number" || !Number.isInteger(attendees) || attendees < 1) {
    return fail("Attendees must be a whole number, at least 1");
  }
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  if (minutes <= 0) {
    return fail("The end time must be after the start time");
  }
  if (minutes > MAX_DURATION_MINUTES) {
    return fail(`A booking can last at most ${MAX_DURATION_MINUTES / 60} hours`);
  }
  return { ok: true, value: { roomId, title, start, end, attendees } };
}
