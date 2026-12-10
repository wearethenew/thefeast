import QRCode from "qrcode";
import { after } from "next/server";
import { INSTALLATIONS } from "@/game/data/places";
import { emailConfigured, sendEmail } from "@/server/email";
import { contactOf, findGuest } from "@/server/guests";
import { ticketId } from "@/server/register";
import { save } from "@/server/storage";
import { bad, clean, isEmail } from "@/server/validate";

// Registration for The Feast 2027 (10th to 12th December, 2027), from /2027: 2026's questions (without kids and teenagers)
// form, kept in their own tab of the sheet (Registrations 2027) with TF27- tickets, so nothing about
// 2026 (its passes, the door, the hall) ever sees them.

const DAYS = [
  { id: "fri", name: "Friday", date: "10 Dec" },
  { id: "sat", name: "Saturday", date: "11 Dec" },
  { id: "sun", name: "Sunday", date: "12 Dec" },
];

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Someone registered for 2026 on this phone: their 2026 answers, by their 2026 ticket (kept on the
 * phone: it's their pass, not something anyone could guess), so the 2027 form is filled in for them.
 */
async function prefill(raw: unknown) {
  const m = clean(raw, 40).toUpperCase().replace(/[^A-Z0-9]/g, "").match(/^TF26([A-Z0-9]{4})([A-Z0-9]{4})$/);
  if (!m) return bad("Not a 2026 ticket");
  const r = await findGuest(`TF26-${m[1]}-${m[2]}`).catch(() => undefined);
  if (!r) return bad("Not found", 404);
  const yes = (v: unknown) => (/^true$/i.test(String(v)) ? true : /^false$/i.test(String(v)) ? false : null);
  const attendance = String(r.attendance) === "online" ? "online" : String(r.attendance) === "onsite" ? "onsite" : null;
  const days = String(r.days ?? "")
    .split(/[,\s]+/)
    .filter((d) => DAYS.some((x) => x.id === d));
  return Response.json({
    ok: true,
    firstName: String(r.first_name ?? ""),
    lastName: String(r.last_name ?? ""),
    // their email and phone stay on the server (anyone with the ticket would see them): the form
    // leaves them blank, and the 2026 ones are used when it's sent with them still blank
    emailOnFile: isEmail(String(r.email ?? "").trim()),
    phoneOnFile: String(r.phone ?? "").replace(/\D/g, "").length >= 7,
    country: String(r.country ?? ""),
    member: yes(r.church_member),
    installation: String(r.installation ?? ""),
    attendance,
    days: attendance === "onsite" ? days : [],
  });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  if (body.action === "prefill") return prefill(body.ticket);
  const firstName = clean(body.firstName, 60).replace(/\s+/g, " ");
  const lastName = clean(body.lastName, 60).replace(/\s+/g, " ");
  // left blank by someone registered for 2026 on this phone: their 2026 email and phone
  const was = !clean(body.email, 120) || !clean(body.phone, 40) ? await contactOf(body.from2026).catch(() => null) : null;
  const email = (clean(body.email, 120) || was?.email || "").toLowerCase();
  const phone = clean(body.phone, 40) || was?.phone || "";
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
