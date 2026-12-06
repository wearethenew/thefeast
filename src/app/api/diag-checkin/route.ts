import { getStore } from "@netlify/blobs";
import { guests } from "@/server/guests";

// TEMPORARY: times the two reads behind a check-in lookup, to find which one hangs. Timings and
// error text only (no one's details), reads nothing but a key that doesn't exist. To be removed.
export const dynamic = "force-dynamic";

async function timed(name: string, work: () => Promise<unknown>) {
  const t = Date.now();
  const r = await Promise.race([
    work().then(
      (v) => ({ ok: true, v }),
      (e) => ({ ok: false, error: String(e).slice(0, 400) }),
    ),
    new Promise((res) => setTimeout(() => res({ ok: false, error: "still waiting after 20 s" }), 20_000)),
  ]);
  return { name, ms: Date.now() - t, ...(r as object) };
}

export async function GET() {
  const strong = () => getStore({ name: "checkins", consistency: "strong" });
  const results = await Promise.all([
    timed("sheet", async () => (await guests()).length),
    timed("blobs get (strong)", async () => (await strong().get("diag/none", { type: "json" })) === null),
    timed("blobs get (eventual)", async () => (await getStore({ name: "checkins" }).get("diag/none", { type: "json" })) === null),
    timed("blobs list (strong)", async () => (await strong().list({ prefix: "diag/" })).blobs.length),
  ]);
  // writing: one empty marker under diag/ (nothing reads it), then listed back
  const mark = `diag/w-${Date.now()}`;
  results.push(await timed("blobs set", async () => (await strong().set(mark, ""), true)));
  results.push(await timed("blobs list after set", async () => (await strong().list({ prefix: mark })).blobs.length));
  return Response.json(results);
}
