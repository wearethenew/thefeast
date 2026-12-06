import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import { BOTTOMS, GENDERS, SESSIONS, TOPS, readTicket, sessionOf, type SessionId } from "@/game/data/checkin";
import { DAYS, daysFull, daysPass, pickedDays } from "@/server/days";
import { addToFeed, getDone, leadTicket, setDone, setLeadTicket, today, type Done } from "@/server/checkins";
import { emailConfigured, sendEmail } from "@/server/email";
import { confirmation, referralCode, ticketId } from "@/server/register";
import { addGuest, findGuest, guests } from "@/server/guests";
import { rowsOf, rowsOfOrThrow, save } from "@/server/storage";
import { BREAKOUTS } from "@/game/data/breakouts";
import { bad, clean } from "@/server/validate";

// The registrars' check-in at the door (/checkin). Only with the registrars' PIN (CHECKIN_PIN):
// it shows who registered. One check-in per person per session of the day.
//   { action: "ping" }                                   → is the PIN right?
//   { action: "lookup", ticket, session? }               → who it is, their days, checked in for this
//                                                          session today (and the day's other sessions)?
//   { action: "search", q }                              → by name or phone, when there's no QR code;
//                                                          also people who signed up on Facebook and
//                                                          never finished registering (lead: true)
//   { action: "checkin", ticket, session?, gender?, top?, bottom?, station? }
//                                                        (session: morning, afternoon or evening; by
//                                                          the time in Lagos when it isn't given)
//   { action: "lookup" | "checkin", ticket, breakout }  → at the door of one of Saturday's breakouts
//                                                          (serene, bezalel…): only someone who booked
//                                                          a place in that one is let in (booked:
//                                                          their place in the sheet's Breakouts tab)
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

// Registrations: from the sheet, via guests.ts (the last read kept a minute; a ticket not in it
// reads the sheet again). The Facebook sign-ups: their tab, kept 5 minutes.
let leadRows: { rows: Reg[]; at: number } | null = null;
async function leads() {
  if (!leadRows || Date.now() - leadRows.at > 300_000) {
    const rows = await rowsOf("leads");
    if (rows.length || !leadRows) leadRows = { rows: rows.filter((r) => r.source !== "test" || process.env.NODE_ENV !== "production"), at: Date.now() };
  }
  return leadRows.rows;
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
const pick = <T extends { id: string }>(list: readonly T[], v: unknown) => list.find((x) => x.id === v)?.id ?? "";

const keyOf = (day: ReturnType<typeof today>, session: SessionId, ticket: string) => `${day.id}/${session}/${ticket}`;
/** Their check-ins today, session by session (null: not that session). */
async function sessionsOf(day: ReturnType<typeof today>, ticket: string) {
  const done = await Promise.all(SESSIONS.map((s) => getDone(keyOf(day, s.id, ticket))));
  return Object.fromEntries(SESSIONS.map((s, i) => [s.id, done[i]])) as Record<SessionId, Done | null>;
}

/** Checks `p` in for this session today (once), for the main screen and the sheet too. */
async function checkIn(p: Person, day: ReturnType<typeof today>, body: Record<string, unknown>) {
  const session = sessionOf(body.session);
  const key = keyOf(day, session, p.ticket);
  const validToday = !day.feast ? null : p.attendance === "onsite" && (p.anyDay || p.days.includes(day.id));
  const before = await getDone(key);
  if (before) return { ok: true, today: day, session, person: p, validToday, checkedIn: before, sessions: await sessionsOf(day, p.ticket), already: true };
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
      session,
    }).catch((e) => console.error("[checkin] sheet", e)),
  );
  return { ok: true, today: day, session, person: p, validToday, checkedIn: done, already: false };
}

// The breakout places booked (the sheet's Breakouts tab), for the breakout doors: the last read kept
// half a minute, and read again when a ticket isn't in it (a place booked a moment ago). A read
// that fails throws: the phone tries again, it's never "not booked".
let bookingRows: { rows: Reg[]; at: number } | null = null;
let bookingRead: Promise<Reg[]> | null = null;
function readBookings() {
  bookingRead ??= rowsOfOrThrow("breakouts")
    .then((rows) => ((bookingRows = { rows, at: Date.now() }), rows))
    .finally(() => (bookingRead = null));
  return bookingRead;
}
async function bookingOf(ticket: string) {
  const mine = (rows: Reg[]) => rows.find((r) => r.status === "registered" && String(r.ticket_id ?? "").replace(/\s+/g, "").toUpperCase() === ticket);
  const known = bookingRows && Date.now() - bookingRows.at < 30_000 ? mine(bookingRows.rows) : undefined;
  if (known) return String(known.session);
  if (bookingRows && Date.now() - bookingRows.at < 3000) return null;
  return String(mine(await readBookings())?.session ?? "") || null;
}

/**
 * At a breakout's door: who it is and whether they booked this breakout; checking in only those
 * who did (once). Not shown on the hall's main screen (they're in a breakout room).
 */
async function breakoutDoor(action: string, ticket: string, breakoutId: string, day: ReturnType<typeof today>, body: Record<string, unknown>) {
  const b = BREAKOUTS.find((x) => x.id === breakoutId)!;
  const key = `${day.id}/breakout-${b.id}/${ticket}`;
  const [reg, booked, before] = await Promise.all([findGuest(ticket), bookingOf(ticket), getDone(key)]);
  if (!reg) return bad("We couldn't find this ticket. Try searching by name or phone.", 404);
  const p = person(reg);
  const answer = { ok: true, today: day, breakout: { id: b.id, booked: booked === b.id, bookedFor: booked }, person: p, validToday: null, checkedIn: before };
  if (action === "lookup" || before) return Response.json({ ...answer, already: !!before });
  if (action !== "checkin") return bad("Invalid request");
  if (booked !== b.id) return bad(booked ? `They booked another breakout, not ${b.name}.` : `They haven't booked a place in ${b.name}.`, 403);
  const done: Done = { at: new Date().toISOString(), gender: "", top: "", bottom: "", station: clean(body.station, 30) };
  await setDone(key, done);
  after(() =>
    save("checkins", {
      day: day.id,
      ticket_id: p.ticket,
      first_name: p.firstName,
      last_name: p.lastName,
      attendance: p.attendance,
      days: p.days.join(","),
      station: done.station,
      session: `breakout: ${b.name}`,
    }).catch((e) => console.error("[checkin] sheet", e)),
  );
  return Response.json({ ...answer, checkedIn: done, already: false });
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
  addGuest(row);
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
    after(() => guests().catch(() => {}));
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
    const rows = await guests();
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
    if (body.breakout) return bad("They signed up on Facebook but never registered, so they have no breakout place.", 403);
    const token = clean(body.lead, 80);
    const lead = (await leads()).find((l) => l.token === token);
    if (!lead) return bad("We couldn't find this Facebook sign-up. Try searching again.", 404);
    // registered already (on the website, or a moment ago on another phone): check that one in
    const done = await leadTicket(token);
    let reg = (done && (await findGuest(done))) || registeredAs(await guests(), lead);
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
  if (body.breakout) {
    if (!BREAKOUTS.some((x) => x.id === body.breakout)) return bad("Pick a breakout session");
    return breakoutDoor(action, ticket, String(body.breakout), day, body);
  }
  // (both at once: who it is, from the sheet, and whether they're in already today)
  const done = action === "lookup" ? sessionsOf(day, ticket) : null;
  done?.catch(() => {});
  const reg = await findGuest(ticket);
  if (!reg) return bad("We couldn't find this ticket. Try searching by name or phone.", 404);
  const p = person(reg);

  if (action === "lookup") {
    const validToday = !day.feast ? null : p.attendance === "onsite" && (p.anyDay || p.days.includes(day.id));
    const session = sessionOf(body.session);
    const sessions = await done!;
    return Response.json({ ok: true, today: day, session, person: p, validToday, checkedIn: sessions[session], sessions });
  }

  if (action !== "checkin") return bad("Invalid request");
  return Response.json(await checkIn(p, day, body));
}
