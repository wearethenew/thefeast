import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getStore } from "@netlify/blobs";
import { BOTTOMS, GENDERS, TOPS, readTicket } from "@/game/data/checkin";
import { DAYS, daysPass, pickedDays } from "@/server/days";
import { rowsOf, save } from "@/server/storage";
import { bad, clean } from "@/server/validate";

// The registrars' check-in at the door (/checkin). Only with the registrars' PIN (CHECKIN_PIN):
// it shows who registered. One check-in per person per day.
//   { action: "ping" }                                   → is the PIN right?
//   { action: "lookup", ticket }                         → who it is, their days, checked in today?
//   { action: "search", q }                              → by name or phone, when there's no QR code
//   { action: "checkin", ticket, gender?, top?, bottom?, station? }
// Whether someone is checked in today is kept in Netlify Blobs (fast, and no Google quota at the
// door rush); each check-in is also added to the sheet's Check-ins tab, after the answer.

type Reg = Record<string, unknown>;

function pinOk(req: Request) {
  const want = process.env.CHECKIN_PIN?.trim();
  if (!want) return null;
  const got = Buffer.from(String(req.headers.get("x-checkin-pin") ?? "").trim());
  const w = Buffer.from(want);
  return got.length === w.length && timingSafeEqual(got, w);
}

/** Today in Lagos: the Feast day (fri, sat, sun) or, on other days (trying it out), the date. */
function today() {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const i = ["2026-12-11", "2026-12-12", "2026-12-13"].indexOf(date);
  return i >= 0 ? { id: DAYS[i].id, label: DAYS[i].date, feast: true } : { id: date, label: date, feast: false };
}

// Registrations, kept for a short while: every scan reading the whole sheet would run into
// Google's limit at the door rush. A ticket not found reads the sheet again (someone who just
// registered), at most every 15 seconds.
let regs: { rows: Reg[]; at: number } | null = null;
async function registrations(fresh = false) {
  const age = regs ? Date.now() - regs.at : Infinity;
  if (!regs || age > 120_000 || (fresh && age > 15_000)) {
    const rows = await rowsOf("registrations");
    if (rows.length || !regs) regs = { rows, at: Date.now() };
  }
  return regs.rows;
}
async function findTicket(ticket: string) {
  const find = (rows: Reg[]) => [...rows].reverse().find((r) => String(r.ticket_id ?? "").trim().toUpperCase() === ticket);
  return find(await registrations()) ?? find(await registrations(true)) ?? null;
}

// Who's checked in today: Netlify Blobs on Netlify, a file in local development.
type Done = { at: string; gender: string; top: string; bottom: string; station: string };
function blobs() {
  try {
    return getStore({ name: "checkins", consistency: "strong" });
  } catch {
    return null;
  }
}
const localFile = path.join(process.cwd(), ".data", "checkins-state.json");
async function readLocal(): Promise<Record<string, Done>> {
  try {
    return JSON.parse(await readFile(localFile, "utf8"));
  } catch {
    return {};
  }
}
async function getDone(key: string): Promise<Done | null> {
  const store = blobs();
  if (store) return ((await store.get(key, { type: "json" })) as Done | null) ?? null;
  return (await readLocal())[key] ?? null;
}
async function setDone(key: string, v: Done) {
  const store = blobs();
  if (store) return void (await store.setJSON(key, v));
  const all = await readLocal();
  all[key] = v;
  await mkdir(path.dirname(localFile), { recursive: true });
  await writeFile(localFile, JSON.stringify(all));
}

function person(r: Reg) {
  const online = String(r.attendance) === "online";
  const days = online ? [] : pickedDays(r.days);
  return {
    ticket: String(r.ticket_id),
    firstName: String(r.first_name ?? ""),
    lastName: String(r.last_name ?? ""),
    attendance: online ? "online" : "onsite",
    days: days.map((d) => d.id),
    // the earliest registrations weren't asked which days: welcome any day
    passDays: online ? "Registered online" : days.length ? daysPass(days) : "Any day",
    anyDay: !online && !days.length,
    kids: Number(r.kids_count) || 0,
    teens: Number(r.teens_count) || 0,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: Request) {
  const ok = pinOk(req);
  if (ok === null) return bad("Check-in isn't set up yet (no registrar PIN on the server)", 503);
  if (!ok) {
    await sleep(600);
    return bad("Wrong PIN", 401);
  }
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  const action = String(body.action ?? "");
  const day = today();
  if (action === "ping") return Response.json({ ok: true, today: day });

  if (action === "search") {
    const q = clean(body.q, 60).toLowerCase();
    const digits = q.replace(/\D/g, "");
    const words = q.replace(/[^a-z\s'-]/g, " ").split(/\s+/).filter(Boolean);
    if (digits.length < 4 && !words.some((w) => w.length >= 2)) return bad("Type at least 2 letters of a name, or 4 digits of a phone number");
    const rows = await registrations();
    const hits = rows
      .filter((r) => {
        if (digits.length >= 4) return String(r.phone ?? "").replace(/\D/g, "").includes(digits);
        const name = `${r.first_name ?? ""} ${r.last_name ?? ""}`.toLowerCase();
        return words.every((w) => name.includes(w));
      })
      .slice(-8)
      .reverse()
      .map((r) => ({ ...person(r), phoneEnd: String(r.phone ?? "").replace(/\D/g, "").slice(-4) }));
    return Response.json({ ok: true, results: hits });
  }

  const ticket = readTicket(clean(body.ticket, 60));
  if (!ticket) return bad("That isn't a Feast ticket (they look like TF26-ABCD-EFGH)");
  const reg = await findTicket(ticket);
  if (!reg) return bad("We couldn't find this ticket. Try searching by name or phone.", 404);
  const p = person(reg);
  const key = `${day.id}/${ticket}`;
  const validToday = !day.feast ? null : p.attendance === "onsite" && (p.anyDay || p.days.includes(day.id));

  if (action === "lookup") {
    return Response.json({ ok: true, today: day, person: p, validToday, checkedIn: await getDone(key) });
  }

  if (action !== "checkin") return bad("Invalid request");
  const before = await getDone(key);
  if (before) return Response.json({ ok: true, today: day, person: p, validToday, checkedIn: before, already: true });
  const pick = <T extends { id: string }>(list: readonly T[], v: unknown) => list.find((x) => x.id === v)?.id ?? "";
  const done: Done = {
    at: new Date().toISOString(),
    gender: pick(GENDERS, body.gender),
    top: pick(TOPS, body.top),
    bottom: pick(BOTTOMS, body.bottom),
    station: clean(body.station, 30),
  };
  await setDone(key, done);
  after(() =>
    save("checkins", {
      day: day.id,
      ticket_id: ticket,
      first_name: p.firstName,
      last_name: p.lastName,
      attendance: p.attendance,
      days: p.days.join(","),
      gender: done.gender,
      top: done.top,
      bottom: done.bottom,
      station: done.station,
    }).catch((e) => console.error("[checkin] sheet", e)),
  );
  return Response.json({ ok: true, today: day, person: p, validToday, checkedIn: done, already: false });
}
