import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// The database is shared by all tests and workers, and a room can't be booked twice
// for the same time: every test uses its own random day (years 2100-9999).
function uniqueDay(): string {
  const start = Date.UTC(2100, 0, 1);
  const end = Date.UTC(9999, 11, 31);
  const day = start + Math.floor(Math.random() * ((end - start) / 86_400_000)) * 86_400_000;
  return new Date(day).toISOString().slice(0, 10);
}

function unique(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function createBooking(request: APIRequestContext, data: Record<string, unknown>) {
  return request.post("/api/bookings", { data });
}

async function bookViaForm(
  page: Page,
  { room, title, from, to, attendees }: Record<string, string>,
) {
  await page.getByLabel("Room", { exact: true }).selectOption({ label: room });
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("From", { exact: true }).fill(from);
  await page.getByLabel("To", { exact: true }).fill(to);
  await page.getByLabel("Attendees", { exact: true }).fill(attendees);
  await page.getByRole("button", { name: "Book" }).click();
}

test("lists the three rooms", async ({ request }) => {
  const res = await request.get("/api/rooms");
  expect(res.status()).toBe(200);
  const rooms = await res.json();
  expect(rooms.map((r: { name: string }) => r.name)).toEqual(["Aula", "Lab 1", "Focus room"]);
});

test("books a room with the form", async ({ page }) => {
  const day = uniqueDay();
  const title = unique("Standup");
  await page.goto(`/?date=${day}`);
  await bookViaForm(page, { room: "Lab 1", title, from: "09:00", to: "09:30", attendees: "5" });
  await expect(page.getByTestId("notice")).toHaveText(`Booked "${title}"`);
  const item = page.getByRole("list", { name: "Bookings" }).getByText(title);
  await expect(item).toHaveText(`09:00–09:30 Lab 1: ${title} (5)`);
  await expect(page.getByTestId("form-error")).toHaveCount(0);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("");
});

test("shows the bookings of the chosen day", async ({ page, request }) => {
  const day = uniqueDay();
  const title = unique("Review");
  const res = await createBooking(request, {
    roomId: 1,
    title,
    start: `${day}T13:00`,
    end: `${day}T14:00`,
    attendees: 20,
  });
  expect(res.status()).toBe(201);
  await page.goto("/");
  await page.getByLabel("Day").fill(day);
  await expect(page.getByRole("list", { name: "Bookings" }).getByText(title)).toBeVisible();
});

test("back-to-back bookings of one room are allowed", async ({ request }) => {
  const day = uniqueDay();
  const base = { roomId: 2, attendees: 3 };
  const first = await createBooking(request, {
    ...base,
    title: unique("First"),
    start: `${day}T10:00`,
    end: `${day}T11:00`,
  });
  const second = await createBooking(request, {
    ...base,
    title: unique("Second"),
    start: `${day}T11:00`,
    end: `${day}T12:00`,
  });
  expect(first.status()).toBe(201);
  expect(second.status()).toBe(201);
  const list = await (await request.get(`/api/bookings?date=${day}`)).json();
  expect(list.map((b: { start: string }) => b.start)).toEqual([`${day}T10:00`, `${day}T11:00`]);
});

test("the same time in different rooms is allowed", async ({ request }) => {
  const day = uniqueDay();
  for (const roomId of [1, 2, 3]) {
    const res = await createBooking(request, {
      roomId,
      title: unique(`Room ${roomId}`),
      start: `${day}T15:00`,
      end: `${day}T16:00`,
      attendees: 2,
    });
    expect(res.status()).toBe(201);
  }
});

test("a booking of exactly 8 hours is accepted", async ({ request }) => {
  const day = uniqueDay();
  const res = await createBooking(request, {
    roomId: 1,
    title: unique("Workshop"),
    start: `${day}T08:00`,
    end: `${day}T16:00`,
    attendees: 30,
  });
  expect(res.status()).toBe(201);
  const booking = await res.json();
  expect(booking).toMatchObject({ start: `${day}T08:00`, end: `${day}T16:00`, roomName: "Aula" });
});

test("attendees equal to the capacity are accepted", async ({ request }) => {
  const day = uniqueDay();
  const res = await createBooking(request, {
    roomId: 3,
    title: unique("Pairing"),
    start: `${day}T09:00`,
    end: `${day}T10:00`,
    attendees: 4,
  });
  expect(res.status()).toBe(201);
});

test("a 100-character title is accepted", async ({ request }) => {
  const day = uniqueDay();
  const prefix = unique("Long");
  const title = prefix + "y".repeat(100 - prefix.length);
  const res = await createBooking(request, {
    roomId: 2,
    title,
    start: `${day}T09:00`,
    end: `${day}T10:00`,
    attendees: 1,
  });
  expect(res.status()).toBe(201);
  expect((await res.json()).title).toBe(title);
});

test("cancels a booking", async ({ page, request }) => {
  const day = uniqueDay();
  const title = unique("Cancel me");
  await createBooking(request, {
    roomId: 2,
    title,
    start: `${day}T17:00`,
    end: `${day}T18:00`,
    attendees: 2,
  });
  await page.goto(`/?date=${day}`);
  await page.getByRole("button", { name: `Cancel ${title}` }).click();
  await expect(page.getByRole("list", { name: "Bookings" }).getByText(title)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("list", { name: "Bookings" }).getByText(title)).toHaveCount(0);
});

test("the room page shows the room and its bookings of the day", async ({ page, request }) => {
  const day = uniqueDay();
  const title = unique("Lab session");
  await createBooking(request, {
    roomId: 2,
    title,
    start: `${day}T12:00`,
    end: `${day}T13:30`,
    attendees: 12,
  });
  await page.goto(`/?date=${day}`);
  await page.getByRole("link", { name: "Lab 1" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lab 1");
  await expect(page.getByTestId("capacity")).toHaveText("Capacity: 12 people");
  await expect(page.getByRole("list", { name: "Room bookings" })).toContainText(
    `12:00–13:30 ${title} (12)`,
  );
});
