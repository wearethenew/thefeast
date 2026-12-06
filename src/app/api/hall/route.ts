import { arrivals as feed, type Arrival } from "@/server/attendance";
import { today } from "@/server/checkins";

// The main screen in the hall (/hall): who's come in today, first name and look only (what the
// registrar tapped at the door), from the sheet's Attendance tab. Asked every few seconds by each screen; read at most every 2
// seconds whatever the number of screens.
//   GET /api/hall  → { day, now, arrivals: [{ at, name, gender, top, bottom }] }

export const dynamic = "force-dynamic";

let cached: { day: string; at: number; arrivals: Arrival[] } | null = null;

export async function GET() {
  const d = today();
  const day = d.id;
  if (!cached || cached.day !== day || Date.now() - cached.at > 2000) {
    try {
      cached = { day, at: Date.now(), arrivals: await feed(d) };
    } catch (e) {
      console.error("[hall] feed", e);
      if (!cached || cached.day !== day) return Response.json({ ok: false, error: "Couldn't read today's arrivals" }, { status: 503 });
    }
  }
  return Response.json({ ok: true, day, now: new Date().toISOString(), arrivals: cached.arrivals }, { headers: { "Cache-Control": "no-store" } });
}
