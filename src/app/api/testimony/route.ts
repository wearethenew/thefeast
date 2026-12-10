import { contactOf } from "@/server/guests";
import { save } from "@/server/storage";
import { bad, clean } from "@/server/validate";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const text = clean(body?.text, 2000);
  if (text.length < 5) return bad("Please write a little more");
  const me = await contactOf(body.ticket).catch(() => null);
  await save("testimonies", { name: me?.name || clean(body.name, 80), text, published: false });
  return Response.json({ ok: true });
}
