// Runs once when the Next.js server starts (not per request): create the schema
// and the seed rooms before the first request can reach the database.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.DATABASE_URL) {
    const { initSchema } = await import("./lib/db");
    await initSchema();
  }
}
