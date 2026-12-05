import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import { BOTTOMS, GENDERS, TOPS, readTicket } from "@/game/data/checkin";
import { DAYS, daysFull, daysPass, pickedDays } from "@/server/days";
import { addToFeed, getDone, leadTicket, setDone, setLeadTicket, today, type Done } from "@/server/checkins";
import { emailConfigured, sendEmail } from "@/server/email";
import { confirmation, referralCode, ticketId } from "@/server/register";
import { rowsOf, save } from "@/server/storage";
import { bad, clean } from "@/server/validate";

// The registrars' check-in at the door (/checkin). Only with the registrars' PIN (CHECKIN_PIN):
// it shows who registered. One check-in per person per day.
//   { action: "ping" }                                   → is the PIN right?
//   { action: "lookup", ticket }                         → who it is, their days, checked in today?
//   { action: "search", q }                              → by name or phone, when there's no QR code;
//                                                          also people who signed up on Facebook and
//                                                          never finished registering (lead: true)
//   { action: "checkin", ticket, gender?, top?, bottom?, station? }
//   { action: "lead-checkin", lead, gender?, top?, bottom?, station? }
//                                                        → registers a Facebook sign-up there and then
//                                                          (ticket, referral ID, confirmation email)
//                                                          and checks them in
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

// Registrations (and the Facebook sign-ups), kept for a short while: every scan reading the whole
// sheet would run into Google's limit at the door rush. A ticket not found reads the sheet again
// (someone who just registered), at most every 15 seconds.
let regs: { rows: Reg[]; at: number } | null = null;
async function registrations(fresh = false) {
  const age = regs ? Date.now() - regs.at : Infinity;
  if (!regs || age > 120_000 || (fresh && age > 15_000)) {
    const rows = await rowsOf("registrations");
    if (rows.length || !regs) regs = { rows, at: Date.now() };
  }
  return regs.rows;
}
let leadRows: { rows: Reg[]; at: number } | null = null;
async function leads() {
  if (!leadRows || Date.now() - leadRows.at > 300_000) {
    const rows = await rowsOf("leads");
    if (rows.length || !leadRows) leadRows = { rows: rows.filter((r) => r.source !== "test" || process.env.NODE_ENV !== "production"), at: Date.now() };
  }
  return leadRows.rows;
}
async function findTicket(ticket: string) {
  const find = (rows: Reg[]) => [...rows].reverse().find((r) => String(r.ticket_id ?? "").trim().toUpperCase() === ticket);
  return find(await inTime(registrations(), 9000)) ?? find(await inTime(registrations(true), 6000)) ?? null;
}
const digitsOf = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-10);
/** The registration of someone from the Facebook sign-ups, if they've registered (same email or phone). */
function registeredAs(rows: Reg[], lead: Reg) {
  const email = String(lead.email ?? "").trim().toLowerCase();
  const phone = digitsOf(lead.phone);
  return (
    [...rows].reverse().find((r) => (email && String(r.email ?? "").trim().toLowerCase() === email) || (phone.length >= 7 && digitsOf(r.phone) === phone)) ?? null
  );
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
type Person = ReturnType<typeof person>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Never left waiting at the door: past `ms`, a clear "try again" instead. */
function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    work,
    sleep(ms).then(() => {
      throw Object.assign(new Error("The connection is slow right now. Try again."), { slow: true });
    }),
  ]);
}
const pick = <T extends { id: string }>(list: readonly T[], v: unknown) => list.find((x) => x.id === v)?.id ?? "";

/** Checks `p` in for today (once), for the main screen and the sheet too. */
async function checkIn(p: Person, day: ReturnType<typeof today>, body: Record<string, unknown>) {
  const key = `${day.id}/${p.ticket}`;
  const validToday = !day.feast ? null : p.attendance === "onsite" && (p.anyDay || p.days.includes(day.id));
  const before = await getDone(key);
  if (before) return { ok: true, today: day, person: p, validToday, checkedIn: before, already: true };
  const done: Done = {
    at: new Date().toISOString(),
    gender: pick(GENDERS, body.gender),
    top: pick(TOPS, body.top),
    bottom: pick(BOTTOMS, body.bottom),
    station: clean(body.station, 30),
  };
  await setDone(key, done);
  // the main screen in the hall (/hall): first name and look only
  await addToFeed(day.id, { at: done.at, name: p.firstName, gender: done.gender, top: done.top, bottom: done.bottom }).catch((e) => console.error("[checkin] feed", e));
  after(() =>
    save("checkins", {
      day: day.id,
      ticket_id: p.ticket,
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
  return { ok: true, today: day, person: p, validToday, checkedIn: done, already: false };
}

/** Taps on more than one phone at once for the same Facebook sign-up: one registration. */
const registering = new Map<string, Promise<Reg>>();

/**
 * Registers someone from the Facebook sign-ups at the door, as the registration form would: onsite,
 * from today to the end of the Feast; their ticket and referral ID, and the confirmation email with
 * their QR code (for the days to come).
 */
async function registerLead(lead: Reg, day: ReturnType<typeof today>): Promise<Reg> {
  const firstName = String(lead.first_name ?? "").trim() || "Friend";
  const lastName = String(lead.last_name ?? "").trim();
  const email = String(lead.email ?? "").trim().toLowerCase();
  const phone = String(lead.phone ?? "").trim();
  const from = DAYS.findIndex((d) => d.id === day.id);
  const picked = from >= 0 ? DAYS.slice(from) : DAYS;
  const [code, ticket] = await Promise.all([referralCode(firstName), ticketId()]);
  const emailed = emailConfigured() && !!email;
  const row: Reg = {
    first_name: firstName,
    last_name: lastName || null,
    email,
    phone,
    country: /^(\+?234|0)/.test(phone.replace(/\s/g, "")) ? "Nigeria" : "",
    referral_code: code,
    referred_by: null,
    emailed,
    attendance: "onsite",
    days: picked.map((d) => d.id).join(","),
    with_kids: false,
    with_teens: false,
    kids_count: 0,
    kids_ages: null,
    teens_count: 0,
    ticket_id: ticket,
    church_member: null,
    first_time: null,
    installation: "",
  };
  await save("registrations", row);
  await setLeadTicket(String(lead.token), ticket);
  (await registrations()).push(row);
  if (emailed) {
    const qr = await QRCode.toBuffer(ticket, { type: "png", width: 440, margin: 2, errorCorrectionLevel: "M", color: { dark: "#06134d", light: "#ffffff" } });
    const mail = confirmation(firstName, code, ticket, `You're with us onsite: ${daysFull(picked)}.`, daysFull(picked), false);
    after(() =>
      sendEmail(email, mail.subject, mail.html, mail.text, [{ cid: "checkin-qr", filename: `${ticket}.png`, png: qr }]).catch((e) => console.error("[checkin] lead email failed", e)),
    );
  }
  return row;
}

export async function POST(req: Request) {
  const ok = pinOk(req);
  if (ok === null) return bad("Check-in isn't set up yet (no registrar PIN on the server)", 503);
  if (!ok) {
    await sleep(600);
    return bad("Wrong PIN", 401);
  }
  try {
    return await handle(req);
  } catch (e) {
    if ((e as { slow?: boolean }).slow) return bad((e as Error).message, 504);
    console.error("[checkin]", e);
    return bad("Something went wrong. Try again.", 500);
  }
}

async function handle(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  const action = String(body.action ?? "");
  const day = today();
  if (action === "ping") {
    // (the list read now, while the registrar gets ready: the first scan is quick)
    after(() => registrations().catch(() => {}));
    return Response.json({ ok: true, today: day });
  }

  if (action === "search") {
    const q = clean(body.q, 60).toLowerCase();
    const digits = q.replace(/\D/g, "");
    const words = q.replace(/[^a-z\s'-]/g, " ").split(/\s+/).filter(Boolean);
    if (digits.length < 4 && !words.some((w) => w.length >= 2)) return bad("Type at least 2 letters of a name, or 4 digits of a phone number");
    const match = (r: Reg) => {
      if (digits.length >= 4) return String(r.phone ?? "").replace(/\D/g, "").includes(digits);
      const name = `${r.first_name ?? ""} ${r.last_name ?? ""}`.toLowerCase();
      return words.every((w) => name.includes(w));
    };
    const rows = await registrations();
    const hits = rows
      .filter(match)
      .slice(-8)
      .reverse()
      .map((r) => ({ ...person(r), phoneEnd: String(r.phone ?? "").replace(/\D/g, "").slice(-4) }));
    // and those who signed up on Facebook but never registered (anyone who did is above already)
    const fromFacebook = (await leads())
      .filter((l) => match(l) && !registeredAs(rows, l))
      .slice(0, 5)
      .map((l) => ({
        lead: String(l.token),
        ticket: "",
        firstName: String(l.first_name ?? ""),
        lastName: String(l.last_name ?? ""),
        passDays: "Signed up on Facebook · not registered yet",
        phoneEnd: digitsOf(l.phone).slice(-4),
      }));
    return Response.json({ ok: true, results: [...hits, ...fromFacebook] });
  }

  if (action === "lead-checkin") {
    const token = clean(body.lead, 80);
    const lead = (await leads()).find((l) => l.token === token);
    if (!lead) return bad("We couldn't find this Facebook sign-up. Try searching again.", 404);
    // registered already (on the website, or a moment ago on another phone): check that one in
    const done = await leadTicket(token);
    let reg = (done && (await findTicket(done))) || registeredAs(await registrations(true), lead);
    const created = !reg;
    if (!reg) {
      let job = registering.get(token);
      if (!job) {
        job = registerLead(lead, day).finally(() => setTimeout(() => registering.delete(token), 60_000));
        registering.set(token, job);
      }
      reg = await job;
    }
    return Response.json({ ...(await checkIn(person(reg), day, body)), registeredNow: created });
  }

  const ticket = readTicket(clean(body.ticket, 60));
  if (!ticket) return bad("That isn't a Feast ticket (they look like TF26-ABCD-EFGH)");
  const reg = await findTicket(ticket);
  if (!reg) return bad("We couldn't find this ticket. Try searching by name or phone.", 404);
  const p = person(reg);

  if (action === "lookup") {
    const validToday = !day.feast ? null : p.attendance === "onsite" && (p.anyDay || p.days.includes(day.id));
    return Response.json({ ok: true, today: day, person: p, validToday, checkedIn: await inTime(getDone(`${day.id}/${ticket}`), 5000) });
  }

  if (action !== "checkin") return bad("Invalid request");
  return Response.json(await checkIn(p, day, body));
}
