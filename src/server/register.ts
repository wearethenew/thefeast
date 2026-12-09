import "server-only";
import { randomInt } from "crypto";
import { column } from "./storage";

// Making a registration: its referral ID, its check-in ticket and its confirmation email. Used by
// the registration form (/api/register) and by the registrars at the door (/api/checkin: someone
// who signed up on Facebook and never finished, registered and checked in there and then).

const SITE = "thefeast.wearethenew.org";

/** FIRSTNAME + ME + a number: 1123 first, then the next free number for a shared first name. */
export async function referralCode(firstName: string) {
  const stem = (firstName.toUpperCase().replace(/[^A-Z]/g, "") || "TORCH") + "ME";
  const taken = new Set((await column("registrations", "referral_code")).map((c) => c.toUpperCase()));
  for (let n = 1123; ; n++) if (!taken.has(stem + n)) return stem + n;
}

/**
 * The check-in pass: TF26-XXXX-XXXX (no 0/O/1/I to misread), unique, good for all three days.
 * For The Feast 2027: TF27-…, unique among the 2027 registrations.
 */
export async function ticketId(year: 2026 | 2027 = 2026) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const taken = new Set(await column(year === 2027 ? "registrations2027" : "registrations", "ticket_id"));
  for (;;) {
    let id = year === 2027 ? "TF27-" : "TF26-";
    for (let i = 0; i < 8; i++) id += (i === 4 ? "-" : "") + abc[randomInt(abc.length)];
    if (!taken.has(id)) return id;
  }
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function confirmation(firstName: string, code: string, ticket: string, plan: string, passDays: string, online: boolean) {
  const gate = online
    ? "You're joining online. If you decide to come onsite, show this QR code at the gate."
    : `Show this QR code at the gate (${passDays}). One code works for all your days.`;
  const subject = `${firstName}, You've Got Your Torch! 🔥`;
  const text = `Hello ${firstName},

You've got your torch! Your registration for The Feast 2026: The Torch is confirmed.
${plan}

Your check-in pass: ${ticket}
${gate} (11th to 13th December 2026, The Fusion Centre, Ogba, Lagos)

Get ready for a powerful experience of faith, community, creativity and transformation as we gather to encounter God and carry the fire forward.

Your referral ID, to pass the torch to your friends and family: ${code}
Encourage them to register here: ${SITE}

The fire continues.
The torch is yours to carry.

With love,
The New Church.`;
  // plain and clean, in The New's style: white, #242424 text, a serif headline in caps, mono
  // eyebrows and yellow rules (no background colours)
  const mono = `font-family:'Geist Mono',ui-monospace,'Courier New',monospace;letter-spacing:1.5px;text-transform:uppercase`;
  const serif = `font-family:'DM Serif Display',Georgia,'Times New Roman',serif;text-transform:uppercase;letter-spacing:-0.5px`;
  const html = `<div style="font-family:Manrope,Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#242424;line-height:1.5;font-size:15px">
  <div style="padding:8px 0 16px;border-bottom:2px solid #ffc634;margin-bottom:24px">
    <div style="${mono};font-size:11px;color:#656565">The Feast 2026 · 11–13 December</div>
    <div style="${serif};font-size:40px;line-height:1;color:#000;margin-top:6px">The Torch</div>
    <div style="${mono};font-size:11px;color:#656565;margin-top:6px">The Fusion Centre · Ogba, Lagos</div>
  </div>
  <p style="margin:0 0 14px">Hello ${esc(firstName)},</p>
  <p style="margin:0 0 14px"><b>You've got your torch!</b> Your registration for The Feast 2026: The Torch is confirmed.${plan ? ` ${esc(plan)}` : ""}</p>
  <div style="text-align:center;margin:26px 0;padding:18px 0;border-top:1px solid #d6d6d6;border-bottom:1px solid #d6d6d6">
    <div style="${mono};font-size:11px;color:#656565">Your check-in pass · ${esc(passDays)}</div>
    <img src="cid:checkin-qr" width="200" height="200" alt="Check-in QR code ${esc(ticket)}" style="display:block;margin:10px auto"/>
    <div style="${mono};font-size:20px;font-weight:600;color:#000">${esc(ticket)}</div>
    <div style="font-size:13px;color:#656565;margin-top:4px">${esc(gate)}</div>
  </div>
  <p style="margin:0 0 14px">Get ready for a powerful experience of faith, community, creativity and transformation as we gather to encounter God and carry the fire forward.</p>
  <div style="${mono};font-size:11px;color:#656565;margin:22px 0 4px">Your referral ID</div>
  <div style="${serif};font-size:28px;line-height:1.1;color:#000;padding-bottom:6px;border-bottom:2px solid #ffc634;display:inline-block">${esc(code)}</div>
  <p style="margin:14px 0 22px">Pass the torch: friends and family can register at <a href="https://${SITE}" style="color:#242424;text-decoration:none;border-bottom:1.5px solid #ffc634">${SITE}</a></p>
  <p style="margin:0">The fire continues.<br/>The torch is yours to carry.</p>
  <p style="margin:18px 0 0">With love,<br/><b>The New Church</b></p>
</div>`;
  return { subject, text, html };
}

