import QRCode from "qrcode";
import { after } from "next/server";
import { INSTALLATIONS } from "@/game/data/places";
import { emailConfigured, sendEmail } from "@/server/email";
import { ticketId } from "@/server/register";
import { save } from "@/server/storage";
import { bad, clean, isEmail } from "@/server/validate";

// Registration for The Feast 2027 (10th to 12th December, 2027), from /2027: the same questions as 2026's
// form, kept in their own tab of the sheet (Registrations 2027) with TF27- tickets, so nothing about
// 2026 (its passes, the door, the hall) ever sees them.

const DAYS = [
  { id: "fri", name: "Friday", date: "10 Dec" },
  { id: "sat", name: "Saturday", date: "11 Dec" },
  { id: "sun", name: "Sunday", date: "12 Dec" },
];

/** "Yes, how many?": 0 when not coming with any. */
function howMany(v: unknown) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(20, n)) : 0;
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  const firstName = clean(body.firstName, 60).replace(/\s+/g, " ");
  const lastName = clean(body.lastName, 60).replace(/\s+/g, " ");
  const email = clean(body.email, 120).toLowerCase();
  const phone = clean(body.phone, 40);
  const country = clean(body.country, 60);
  if (!firstName) return bad("Please add your first name");
  if (!lastName) return bad("Please add your last name");
  if (!isEmail(email)) return bad("Please add a valid email");
  if (phone.replace(/\D/g, "").length < 7) return bad("Please add a phone number");
  if (!country) return bad("Please add your country");
  if (typeof body.member !== "boolean") return bad("Are you a member of The New Church?");
  const installation = body.member ? (INSTALLATIONS.find((i) => i.name === body.installation)?.name ?? "") : "";
  if (body.member && !installation) return bad("Which installation do you attend?");
  if (typeof body.firstTime !== "boolean") return bad("Is this your first time at The Feast?");
  const attendance = body.attendance === "online" ? "online" : body.attendance === "onsite" ? "onsite" : "";
  if (!attendance) return bad("How will you be attending?");
  const asked: string[] = Array.isArray(body.days) ? body.days.map(String) : [];
  const picked = attendance === "onsite" ? DAYS.filter((d) => asked.includes(d.id)) : [];
  if (attendance === "onsite" && !picked.length) return bad("Which days will you be with us?");
  const kids = body.kids === true ? howMany(body.kidsCount) : 0;
  const kidsAges = kids ? (Array.isArray(body.kidsAges) ? body.kidsAges : []).slice(0, kids).map((a: unknown) => Math.floor(Number(a))) : [];
  if (body.kids === true && kids < 1) return bad("How many kids are coming with you?");
  if (kids && (kidsAges.length < kids || kidsAges.some((a: number) => !(a >= 0 && a <= 12)))) return bad("Please add each kid's age (0 to 12)");
  const teens = body.teens === true ? howMany(body.teensCount) : 0;
  if (body.teens === true && teens < 1) return bad("How many teenagers are coming with you?");

  const when = attendance === "online" ? "online" : picked.map((d) => `${d.name} ${d.date}`).join(", ");
  const ticket = await ticketId(2027);
  const emailed = emailConfigured();
  await save("registrations2027", {
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    country,
    emailed,
    attendance,
    days: picked.map((d) => d.id).join(",") || null,
    with_kids: kids > 0,
    with_teens: teens > 0,
    kids_count: kids,
    kids_ages: kidsAges.join(", ") || null,
    teens_count: teens,
    ticket_id: ticket,
    church_member: body.member,
    first_time: body.firstTime,
    installation,
  });

  // a plain confirmation (no theme yet): the ticket ID and its QR code, after the reply
  const qr = await QRCode.toBuffer(ticket, { type: "png", width: 440, margin: 2, errorCorrectionLevel: "M" });
  if (emailed) {
    const how = attendance === "online" ? "You're joining online." : `You're with us onsite: ${when}.`;
    const subject = `${firstName}, your seat at The Feast 2027 is saved`;
    const text = `Hello ${firstName},\n\nYour seat at the table is saved! You're registered for The Feast 2027, 10th to 12th December, 2027. ${how}\n\nYour ticket ID: ${ticket}\n\nCome hungry. There's a feast prepared for you.\n\nWith love,\nThe New Church`;
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#242424;line-height:1.5;font-size:15px">
  <p>Hello ${esc(firstName)},</p>
  <p><b>Your seat at the table is saved!</b> You're registered for <b>The Feast 2027</b>, 10th to 12th December, 2027. ${esc(how)}</p>
  <div style="text-align:center;margin:24px 0;padding:16px 0;border-top:1px solid #d6d6d6;border-bottom:1px solid #d6d6d6">
    <img src="cid:ticket-qr" width="180" height="180" alt="QR code ${esc(ticket)}" style="display:block;margin:0 auto 8px"/>
    <div style="font-family:ui-monospace,'Courier New',monospace;font-size:20px;font-weight:600">${esc(ticket)}</div>
  </div>
  <p>Come hungry. There's a feast prepared for you.</p>
  <p style="margin:18px 0 0">With love,<br/><b>The New Church</b></p>
</div>`;
    after(() => sendEmail(email, subject, html, text, [{ cid: "ticket-qr", filename: `${ticket}.png`, png: qr }]).catch((e) => console.error("[register-2027] email failed", e)));
  }
  return Response.json({ ok: true, ticket, when, qr: "data:image/png;base64," + qr.toString("base64"), emailed });
}
