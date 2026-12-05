import { rowsOf } from "@/server/storage";

// The "finish your registration" email (people who signed up on Facebook): its link carries a
// random code; this gives back what they gave on Facebook, to fill in the form, and nothing else.
//   GET /api/lead?t=<code>  → { ok, firstName, lastName, email, phone }

export const dynamic = "force-dynamic";

let leads: { rows: Record<string, unknown>[]; at: number } | null = null;
async function all(fresh = false) {
  const age = leads ? Date.now() - leads.at : Infinity;
  if (!leads || age > 5 * 60_000 || (fresh && age > 15_000)) {
    const rows = await rowsOf("leads");
    if (rows.length || !leads) leads = { rows, at: Date.now() };
  }
  return leads.rows;
}

export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(t)) return Response.json({ ok: false }, { status: 400 });
  const find = (rows: Record<string, unknown>[]) => rows.find((r) => r.token === t);
  const lead = find(await all()) ?? find(await all(true));
  if (!lead) return Response.json({ ok: false }, { status: 404 });
  return Response.json(
    { ok: true, firstName: String(lead.first_name ?? ""), lastName: String(lead.last_name ?? ""), email: String(lead.email ?? ""), phone: String(lead.phone ?? "") },
    { headers: { "Cache-Control": "no-store" } },
  );
}
