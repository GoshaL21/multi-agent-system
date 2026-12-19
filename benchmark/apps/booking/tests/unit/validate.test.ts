import { describe, expect, it } from "vitest";
import { isDateTime, parseDate, validateBooking } from "../../lib/validate";

const valid = {
  roomId: 2,
  title: "Sprint planning",
  start: "2030-05-01T09:00",
  end: "2030-05-01T10:30",
  attendees: 6,
};

function errorOf(body: Record<string, unknown>): string | null {
  const result = validateBooking(body);
  return result.ok ? null : result.error;
}

describe("validateBooking", () => {
  it("accepts a valid booking and parses the times as UTC", () => {
    const result = validateBooking(valid);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.start.toISOString()).toBe("2030-05-01T09:00:00.000Z");
      expect(result.value.end.toISOString()).toBe("2030-05-01T10:30:00.000Z");
      expect(result.value.roomId).toBe(2);
    }
  });

  it("trims the title", () => {
    const result = validateBooking({ ...valid, title: "  Retro  " });
    expect(result.ok && result.value.title).toBe("Retro");
  });

  it("accepts a 100-character title", () => {
    expect(errorOf({ ...valid, title: "x".repeat(100) })).toBeNull();
  });

  it("rejects a 101-character title", () => {
    expect(errorOf({ ...valid, title: "x".repeat(101) })).toMatch(/too long/);
  });

  it("requires a title", () => {
    expect(errorOf({ ...valid, title: "   " })).toBe("Title is required");
  });

  it("accepts a booking of exactly 8 hours", () => {
    expect(errorOf({ ...valid, start: "2030-05-01T08:00", end: "2030-05-01T16:00" })).toBeNull();
  });

  it("rejects a booking longer than 8 hours", () => {
    expect(errorOf({ ...valid, start: "2030-05-01T08:00", end: "2030-05-01T16:01" })).toMatch(
      /at most 8 hours/,
    );
  });

  it("accepts a one-minute booking", () => {
    expect(errorOf({ ...valid, start: "2030-05-01T09:00", end: "2030-05-01T09:01" })).toBeNull();
  });

  it("rejects an end before the start", () => {
    expect(errorOf({ ...valid, start: "2030-05-01T10:00", end: "2030-05-01T09:00" })).toMatch(
      /after the start/,
    );
  });

  it("accepts a booking across midnight", () => {
    expect(errorOf({ ...valid, start: "2030-05-01T22:00", end: "2030-05-02T01:00" })).toBeNull();
  });

  it("accepts one attendee", () => {
    expect(errorOf({ ...valid, attendees: 1 })).toBeNull();
  });

  it("requires a whole number of attendees", () => {
    expect(errorOf({ ...valid, attendees: 0 })).toMatch(/at least 1/);
    expect(errorOf({ ...valid, attendees: 2.5 })).toMatch(/whole number/);
  });

  it("requires a room", () => {
    expect(errorOf({ ...valid, roomId: undefined })).toBe("Choose a room");
  });
});

describe("dates", () => {
  it("recognises date-times", () => {
    expect(isDateTime("2032-02-29T23:59")).toBe(true);
    expect(isDateTime("2030-05-01T00:00")).toBe(true);
  });

  it("parses calendar dates, including leap days", () => {
    expect(parseDate("2030-05-01")).toBe("2030-05-01");
    expect(parseDate("2032-02-29")).toBe("2032-02-29");
  });
});
