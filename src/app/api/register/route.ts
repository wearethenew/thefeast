import { INSTALLATIONS } from "@/game/data/places";
import QRCode from "qrcode";
import { after } from "next/server";
import { emailConfigured, sendEmail } from "@/server/email";
import { confirmation, referralCode, ticketId } from "@/server/register";
import { save } from "@/server/storage";
import { bad, clean, isEmail } from "@/server/validate";
import { daysFull, daysPass, pickedDays } from "@/server/days";

/** "Yes, how many?": 0 when not coming with any. */
function howMany(v: unknown) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(20, n)) : 0;
}

// Get your Torch: register for The Feast, get a referral ID and a check-in QR code, and a
// confirmation email with both.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return bad("Invalid request");
  // first and last name as given (an older page may still send one "name": split at its first space)
  const given = clean(body.name, 120).replace(/\s+/g, " ");
  const firstName = clean(body.firstName, 60).replace(/\s+/g, " ") || given.split(" ")[0];
  const lastName = clean(body.lastName, 60).replace(/\s+/g, " ") || given.split(" ").slice(1).join(" ");
  const email = clean(body.email, 120).toLowerCase();
  const phone = clean(body.phone, 40);
  const country = clean(body.country, 60);
  const referredBy = clean(body.referredBy, 40).toUpperCase();
  if (!firstName) return bad("Please add your first name");
  if (!lastName) return bad("Please add your last name");
  if (!isEmail(email)) return bad("Please add a valid email");
  if (phone.replace(/\D/g, "").length < 7) return bad("Please add a phone number");
  if (!country) return bad("Please add your country");
  // members: which installation they attend (one of ours)
  const installation = body.member === true ? (INSTALLATIONS.find((i) => i.name === body.installation)?.name ?? "") : "";
  if (body.member === true && !installation) return bad("Which installation do you attend?");
  const attendance = body.attendance === "online" ? "online" : body.attendance === "onsite" ? "onsite" : "";
  if (!attendance) return bad("How will you be attending?");
  const picked = attendance === "onsite" ? pickedDays(body.days) : [];
  if (attendance === "onsite" && !picked.length) return bad("Which days will you be with us?");
  const days = picked.map((d) => d.id).join(",");
  const kids = body.kids === true ? howMany(body.kidsCount) : 0;
  const kidsAges = kids ? (Array.isArray(body.kidsAges) ? body.kidsAges : []).slice(0, kids).map((a: unknown) => Math.floor(Number(a))) : [];
  if (kids && (kidsAges.length < kids || kidsAges.some((a: number) => !(a >= 0 && a <= 12)))) return bad("Please add each kid's age (0 to 12)");
  const teens = body.teens === true ? howMany(body.teensCount) : 0;
  if (body.kids === true && kids < 1) return bad("How many kids are coming with you?");
  if (body.teens === true && teens < 1) return bad("How many teenagers are coming with you?");
  const ages = kidsAges.length ? ` (${kidsAges.length === 1 ? "age" : "ages"} ${kidsAges.join(", ")})` : "";
  const company = [kids && `${kids} ${kids === 1 ? "kid" : "kids"}${ages}`, teens && `${teens} ${teens === 1 ? "teenager" : "teenagers"}`].filter(Boolean).join(" and ");
  const when = attendance === "online" ? "You're joining online." : `You're with us onsite: ${daysFull(picked)}.`;
  const plan = [when, company && `You're coming with ${company}.`].filter(Boolean).join(" ");
  const passDays = attendance === "online" ? "Online" : daysPass(picked);
  const [code, ticket] = await Promise.all([referralCode(firstName), ticketId()]);
  const qr = await QRCode.toBuffer(ticket, { type: "png", width: 440, margin: 2, errorCorrectionLevel: "M", color: { dark: "#06134d", light: "#ffffff" } });
  const mail = confirmation(firstName, code, ticket, plan, attendance === "online" ? "Online" : daysFull(picked), attendance === "online");
  // the pass is shown straight away; the email goes after the reply (a slow mail server never
  // keeps anyone waiting on the form)
  const emailed = emailConfigured();
  if (emailed)
    after(() =>
      sendEmail(email, mail.subject, mail.html, mail.text, [{ cid: "checkin-qr", filename: `${ticket}.png`, png: qr }]).catch((e) =>
        console.error("[register] email failed", e),
      ),
    );
  await save("registrations", {
    first_name: firstName,
    last_name: lastName || null,
    email,
    phone,
    country,
    referral_code: code,
    referred_by: referredBy || null,
    emailed,
    attendance,
    days: days || null,
    with_kids: kids > 0,
    with_teens: teens > 0,
    kids_count: kids,
    kids_ages: kidsAges.join(", ") || null,
    teens_count: teens,
    ticket_id: ticket,
    // asked from Nov 2026 (older pages don't send them: left blank rather than turned away)
    church_member: typeof body.member === "boolean" ? body.member : null,
    first_time: typeof body.firstTime === "boolean" ? body.firstTime : null,
    installation,
  });
  return Response.json({ ok: true, code, ticket, passDays, qr: "data:image/png;base64," + qr.toString("base64"), emailed });
}
