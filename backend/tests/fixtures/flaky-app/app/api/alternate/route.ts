export const dynamic = "force-dynamic";

let calls = 0;

export async function GET(): Promise<Response> {
  calls += 1;
  return Response.json({ calls }, { status: calls % 2 === 1 ? 200 : 500 });
}
