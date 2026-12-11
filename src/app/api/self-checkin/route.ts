import { after } from "next/server";
import QRCode from "qrcode";
import { DAY_NAMES, clock, readTicket, todaysSessions, type SessionId } from "@/game/data/checkin";
import { INSTALLATIONS } from "@/game/data/places";
import { DAYS, daysFull, daysPass } from "@/server/days";
import { checkedIn, markIn } from "@/server/attendance";
import { today } from "@/server/checkins";
import { emailConfigured, sendEmail } from "@/server/email";
import { confirmation, referralCode, ticketId } from "@/server/register";
import { addGuest, findGuest, guestsNow } from "@/server/guests";
import { save } from "@/server/storage";
import { bad, clean, isEmail } from "@/server/validate";

// Self check-in (/self-checkin): for people already in the hall, no registrar needed. No PIN: the
// ticket ID is what lets someone in (not something anyone could guess). Any of today's sessions
// that has started (the timetable in data/checkin.ts, Lagos time) can be checked in to, a missed
// morning in the evening too; later sessions not yet, other days never. One check-in per person
// per session, as at the door. The QR code on the hall's screen (/self-checkin/qr) carries the day
// (day: fri, sat, sun): yesterday's code, photographed and passed around, doesn't work today.
//   { action: "status", ticket }               → their name, and today's check-ins session by session
//   { action: "checkin", ticket, sessions }    → checks them in to those (each once), and the status
//   { action: "register", firstName, lastName, email, phone, country, member, installation?,
//     firstTime, sessions }                    → registers them onsite (today to the end of the
//                                                Feast; ticket, referral ID, confirmation email) and
//                                                checks them in. An email registered already: that
//                                                registration is checked in (its ticket isn't shown).

type Reg = Record<string, unknown>;

/** The sessions asked for, if each is one of today's that has started; else why not. */
function startedSessions(v: unknown): SessionId[] | string {
  const { sessions } = todaysSessions();
  const asked = (Array.isArray(v) ? v : [v]).map(String);
  const picked = sessions.filter((s) => s.started && asked.includes(s.id)).map((s) => s.id);
  if (picked.length && picked.length === new Set(asked).size) return picked;
  const next = sessions.find((s) => !s.started);
  if (!sessions.some((s) => s.started)) return next ? `Check-in opens when the ${next.id} session starts, at ${clock(next.from)}.` : "Check-in is closed for today.";
  return next && asked.includes(next.id) ? `The ${next.id} session hasn't started yet: it starts at ${clock(next.from)}.` : "Pick one of today's sessions that has started.";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Their check-ins today, for each of today's sessions (null: not checked in to it). */
async function statusOf(day: ReturnType<typeof today>, ticket: string, fresh = false) {
  const ids = todaysSessions().sessions.map((s) => s.id);
  return (await checkedIn(day, ticket, ids, fresh)) as Record<SessionId, string | null>;
}

/** Checks them in to each session (once), one after another; and their status for the day after. */
async function checkIn(reg: Reg, day: ReturnType<typeof today>, sessions: SessionId[]) {
  const who = { ticket: String(reg.ticket_id), firstName: String(reg.first_name ?? ""), lastName: String(reg.last_name ?? "") };
  const results: { session: SessionId; at: string; already: boolean }[] = [];
  for (const session of sessions) {
    const r = await markIn(day, who, session, { gender: "", top: "", bottom: "", station: "Self check-in" });
    results.push({ session, at: r.at, already: r.already });
  }
  return { firstName: who.firstName, results, status: await statusOf(day, who.ticket) };
}

/** Two taps at once for the same email: one registration. */
const registering = new Map<string, Promise<Reg>>();

async function register(body: Record<string, unknown>, day: ReturnType<typeof today>): Promise<Reg | string> {
  const firstName = clean(body.firstName, 60).replace(/\s+/g, " ");
  const lastName = clean(body.lastName, 60).replace(/\s+/g, " ");
  const email = clean(body.email, 120).toLowerCase();
  const phone = clean(body.phone, 40);
  const country = clean(body.country, 60);
  if (!firstName) return "Please add your first name";
  if (!lastName) return "Please add your last name";
  if (!isEmail(email)) return "Please add a valid email";
  if (phone.replace(/\D/g, "").length < 7) return "Please add a phone number";
  if (!country) return "Please add your country";
  if (typeof body.member !== "boolean") return "Are you a member of The New Church?";
  const installation = body.member ? (INSTALLATIONS.find((i) => i.name === body.installation)?.name ?? "") : "";
  if (body.member && !installation) return "Which installation do you attend?";
  if (typeof body.firstTime !== "boolean") return "Is this your first time at The Feast?";

  // registered already with this email (the sheet read now): that one
  const mine = (rows: Reg[]) => [...rows].reverse().find((r) => String(r.email ?? "").trim().toLowerCase() === email);
  const was = mine(await guestsNow());
  if (was) return { ...was, _existing: true };

  // onsite, from today to the end of the Feast (as at the door)
  const from = DAYS.findIndex((d) => d.id === day.id);
  const picked = from >= 0 ? DAYS.slice(from) : DAYS;
  const [code, ticket] = await Promise.all([referralCode(firstName), ticketId()]);
  const emailed = emailConfigured();
  const row: Reg = {
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    country,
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
    church_member: body.member,
    first_time: body.firstTime,
    installation,
  };
  await save("registrations", row);
  addGuest(row);
  const qr = await QRCode.toBuffer(ticket, { type: "png", width: 440, margin: 2, errorCorrectionLevel: "M", color: { dark: "#06134d", light: "#ffffff" } });
  if (emailed) {
    const mail = confirmation(firstName, code, ticket, `You're with us onsite: ${daysFull(picked)}.`, daysFull(picked), false);
    after(() =>
      sendEmail(email, mail.subject, mail.html, mail.text, [{ cid: "checkin-qr", filename: `${ticket}.png`, png: qr }]).catch((e) => console.error("[self-checkin] email failed", e)),
    );
  }
  return { ...row, _qr: "data:image/png;base64," + qr.toString("base64"), _passDays: daysPass(picked) };
}

export async function POST(req: Request) {
  try {
    return await handle(req);
  } catch (e) {
    if ((e as { slow?: boolean }).slow) return bad((e as Error).message, 504);
    console.error("[self-checkin]", e);
    return bad("Something went wrong. Try again.", 500);
  }
}

async function handle(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  const day = today();
  // only on the Feast's days on the live site (any day while trying it out locally)
  if (!day.feast && process.env.NODE_ENV === "production") return bad("Self check-in is open during The Feast (11–13 December).", 403);
  if (body.day) {
    const want = String(body.day) as keyof typeof DAY_NAMES;
    if (DAY_NAMES[want] && day.feast && want !== day.id) return bad(`This check-in code is for ${DAY_NAMES[want].split(" ")[0]}. Scan today's code in the hall.`, 403);
  }
  if (body.action === "status") {
    const ticket = readTicket(clean(body.ticket, 60));
    if (!ticket) return bad("That isn't a Feast ticket ID (they look like TF26-ABCD-EFGH)");
    const [reg, status] = await Promise.all([findGuest(ticket), statusOf(day, ticket)]);
    if (!reg) {
      await sleep(400);
      return bad("We couldn't find that ticket ID. Check it against your confirmation email.", 404);
    }
    return Response.json({ ok: true, ticket, firstName: String(reg.first_name ?? ""), status });
  }

  const sessions = startedSessions(body.sessions ?? body.session);
  if (typeof sessions === "string") return bad(sessions);

  if (body.action === "checkin") {
    const ticket = readTicket(clean(body.ticket, 60));
    if (!ticket) {
      await sleep(400);
      return bad("That isn't a Feast ticket ID (they look like TF26-ABCD-EFGH)");
    }
    const reg = await findGuest(ticket);
    if (!reg) {
      await sleep(400);
      return bad("We couldn't find that ticket ID. Check it against your confirmation email.", 404);
    }
    return Response.json({ ok: true, ticket, ...(await checkIn(reg, day, sessions)) });
  }

  if (body.action === "register") {
    const email = clean(body.email, 120).toLowerCase();
    let job = registering.get(email);
    if (!job) {
      job = register(body, day).then((r) => (typeof r === "string" ? Promise.reject(Object.assign(new Error(r), { invalid: true })) : r));
      job.finally(() => setTimeout(() => registering.delete(email), 60_000)).catch(() => {});
      registering.set(email, job);
    }
    let reg: Reg;
    try {
      reg = await job;
    } catch (e) {
      registering.delete(email);
      if ((e as { invalid?: boolean }).invalid) return bad((e as Error).message);
      throw e;
    }
    const done = await checkIn(reg, day, sessions);
    // registered already: checked in, but their ticket stays in their email (anyone could type an email)
    if (reg._existing) return Response.json({ ok: true, existing: true, ...done });
    return Response.json({ ok: true, existing: false, ticket: reg.ticket_id, code: reg.referral_code, qr: reg._qr, passDays: reg._passDays, emailed: reg.emailed, ...done });
  }

  return bad("Invalid request");
}
