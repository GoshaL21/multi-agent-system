import { Pool, type QueryResultRow } from "pg";

// One pool per server process, kept on globalThis (route bundles may duplicate modules).
const g = globalThis as typeof globalThis & { __bookingPool?: Pool };

function pool(): Pool {
  if (!g.__bookingPool) {
    g.__bookingPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  }
  return g.__bookingPool;
}

export async function query<T extends QueryResultRow>(text: string, values: unknown[] = []) {
  const result = await pool().query<T>(text, values);
  return result.rows;
}

export const ROOMS = [
  { id: 1, name: "Aula", capacity: 40 },
  { id: 2, name: "Lab 1", capacity: 12 },
  { id: 3, name: "Focus room", capacity: 4 },
];

// Called once at server start (instrumentation.ts). The advisory lock makes it safe
// even if two processes start at the same time.
export async function initSchema(): Promise<void> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(4242)");
    await client.query("CREATE EXTENSION IF NOT EXISTS btree_gist");
    await client.query(`
      CREATE TABLE IF NOT EXISTS rooms (
        id integer PRIMARY KEY,
        name text NOT NULL,
        capacity integer NOT NULL CHECK (capacity > 0)
      )`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS bookings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id integer NOT NULL REFERENCES rooms(id),
        title text NOT NULL,
        starts_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL,
        attendees integer NOT NULL CHECK (attendees > 0),
        CHECK (ends_at > starts_at),
        EXCLUDE USING gist (room_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
      )`);
    for (const room of ROOMS) {
      await client.query(
        "INSERT INTO rooms (id, name, capacity) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING",
        [room.id, room.name, room.capacity],
      );
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
