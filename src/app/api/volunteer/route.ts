import { contactOf } from "@/server/guests";
import { save } from "@/server/storage";
import { bad, clean } from "@/server/validate";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  const teams = Array.isArray(body.teams) ? body.teams.map((t: unknown) => clean(t, 60)).filter(Boolean).slice(0, 10) : [];
  if (!teams.length) return bad("Pick at least one team");
  // a torch-bearer sends their ticket: their name, email and phone from the sheet
  const me = await contactOf(body.ticket).catch(() => null);
  const contact = [me?.email, me?.phone, clean(body.contact, 120)].filter(Boolean).join(" · ");
  await save("volunteers", { name: me?.name || clean(body.name, 80), contact: contact || null, teams });
  return Response.json({ ok: true });
}
