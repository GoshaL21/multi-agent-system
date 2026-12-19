import Planner from "./planner";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ date?: string }> };

// The day shown first: ?date=... if given, otherwise today (UTC).
export default async function Home({ searchParams }: Props) {
  const { date } = await searchParams;
  const initialDate = date ?? new Date().toISOString().slice(0, 10);
  return (
    <main>
      <h1>Room booking</h1>
      <Planner initialDate={initialDate} />
    </main>
  );
}
