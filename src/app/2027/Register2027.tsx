"use client";

import { useState } from "react";
import Intro from "./Intro";
import { INSTALLATIONS } from "@/game/data/places";
import { field as baseField, label, post } from "@/game/ui/Shell";

// 2027's colour: a deep blue (no theme yet)
const field = baseField.replace("focus:border-gold", "focus:border-blue-600");

// thefeast.wearethenew.org/2027: register for The Feast 2027 (10th to 12th December, 2027) to save your
// seat. The same questions as 2026's form; no theme yet, so nothing of 2026's (The Torch) here.

const DAYS = [
  { id: "fri", label: "Friday", date: "10 Dec" },
  { id: "sat", label: "Saturday", date: "11 Dec" },
  { id: "sun", label: "Sunday", date: "12 Dec" },
];
const COUNTRIES = ["Nigeria", "United Kingdom", "United States", "Canada", "Ghana", "South Africa", "Kenya", "Ireland", "Germany", "United Arab Emirates", "Other"];

const chip = (on: boolean) =>
  `h-12 rounded-[2px] border px-3 text-[15px] font-semibold uppercase tracking-[0.02em] transition ${on ? "border-blue-700 bg-blue-700 text-white" : "border-white/20 bg-white/[0.06] text-white/85 hover:border-white/40"}`;

function YesNo({ title, on, setOn }: { title: string; on: boolean | null; setOn: (v: boolean) => void }) {
  return (
    <div>
      <label className={label}>{title}</label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={chip(on === true)} onClick={() => setOn(true)}>
          Yes
        </button>
        <button type="button" className={chip(on === false)} onClick={() => setOn(false)}>
          No
        </button>
      </div>
    </div>
  );
}

export default function Register2027() {
  const [f, setF] = useState({ firstName: "", lastName: "", email: "", phone: "", country: "Nigeria" });
  const [member, setMember] = useState<boolean | null>(null);
  const [installation, setInstallation] = useState("");
  const [firstTime, setFirstTime] = useState<boolean | null>(null);
  const [attendance, setAttendance] = useState<"onsite" | "online" | null>(null);
  const [days, setDays] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  /** The curtains have opened: the page comes up. */
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState<{ ticket: string; when: string; qr: string; emailed: boolean } | null>(null);

  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const ready =
    !!f.firstName.trim() &&
    !!f.lastName.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) &&
    f.phone.replace(/\D/g, "").length >= 7 &&
    member !== null &&
    (!member || !!installation) &&
    firstTime !== null &&
    attendance !== null &&
    (attendance === "online" || days.length > 0);
  const toggleDay = (id: string) => setDays(days.includes(id) ? days.filter((d) => d !== id) : DAYS.map((d) => d.id).filter((d) => d === id || days.includes(d)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return setErr("Please answer every question first");
    setBusy(true);
    setErr("");
    try {
      const r = await post("/api/register-2027", {
        ...f,
        member,
        installation: member ? installation : "",
        firstTime,
        attendance,
        days: attendance === "onsite" ? days : [],
      });
      setDone({ ticket: r.ticket, when: r.when, qr: r.qr, emailed: r.emailed });
      (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.("track", "CompleteRegistration", { content_name: "The Feast 2027", status: attendance });
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="fixed inset-0 overflow-y-auto overscroll-contain bg-[#03081c] bg-[radial-gradient(ellipse_at_50%_0%,rgba(37,99,235,0.28),transparent_60%)] px-3 pb-10 pt-8 text-white sm:px-6">
      <Intro onOpen={() => setShown(true)} />
      <header className={`mx-auto w-fit text-center transition duration-1000 ${shown ? "scale-100 opacity-100" : "scale-90 opacity-0"}`}>
        {/* The New and The Feast: their logos, white on the blue */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/the-new-white.png" alt="The New" width={480} height={397} className="mx-auto h-12 w-auto sm:h-14" />
        <h1 className="mt-6">
          <span className="sr-only">The Feast 2027</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/the-feast-white.png" alt="" width={474} height={169} className="mx-auto h-16 w-auto sm:h-20" />
          <span aria-hidden className="mt-1 block text-4xl font-black tracking-[0.2em] text-blue-600 sm:text-5xl">2027</span>
        </h1>
        <div className="mt-2 text-[13px] text-white/70">10th to 12th December, 2027</div>
      </header>

      <div className={`mx-auto mt-7 w-full max-w-lg rounded-2xl border border-white/10 bg-black/40 p-5 transition delay-300 duration-700 sm:p-6 ${shown ? "translate-y-0 opacity-100" : "translate-y-8 opacity-0"}`}>
        {done ? (
          <div className="text-center">
            <div className="text-5xl">🍽️</div>
            <h2 className="mt-3 text-2xl font-black">Your seat is saved!</h2>
            <p className="mt-2 text-[15px] text-white/80">
              You&apos;re registered for The Feast 2027{done.when ? (done.when === "online" ? ", joining online" : `: ${done.when}`) : ""}.
              {done.emailed ? ` We've sent your ticket to ${f.email.trim()}.` : ""}
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={done.qr} alt={`QR code ${done.ticket}`} className="mx-auto mt-5 h-44 w-44 rounded-lg bg-white p-2" />
            <div className="mt-3 font-mono text-xl font-bold tracking-wider">{done.ticket}</div>
            <p className="mt-4 text-[14px] text-white/70">Come hungry. There&apos;s a feast prepared for you.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div className="mb-1">
              <h2 className="text-2xl font-black leading-tight">Register to save your seat</h2>
              <p className="mt-1 text-[14px] text-white/70">The table is set. Save your seat for December 2027.</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={label}>First name</label>
                <input className={field} value={f.firstName} onChange={up("firstName")} autoComplete="given-name" required />
              </div>
              <div>
                <label className={label}>Last name</label>
                <input className={field} value={f.lastName} onChange={up("lastName")} autoComplete="family-name" required />
              </div>
            </div>
            <div>
              <label className={label}>Email</label>
              <input className={field} type="email" value={f.email} onChange={up("email")} autoComplete="email" required />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={label}>Phone number</label>
                <input className={field} type="tel" value={f.phone} onChange={up("phone")} autoComplete="tel" required />
              </div>
              <div>
                <label className={label}>Country</label>
                <select className={field} value={f.country} onChange={up("country")}>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c} className="bg-black">
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <YesNo title="Are you a member of The New Church?" on={member} setOn={setMember} />
            {member && (
              <div>
                <label className={label}>Which installation do you attend?</label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {INSTALLATIONS.map((i) => (
                    <button key={i.id} type="button" aria-pressed={installation === i.name} className={chip(installation === i.name)} onClick={() => setInstallation(i.name)}>
                      {i.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <YesNo title="Is this your first time at The Feast?" on={firstTime} setOn={setFirstTime} />
            <div>
              <label className={label}>How will you be attending?</label>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={chip(attendance === "onsite")} onClick={() => setAttendance("onsite")}>
                  Onsite
                </button>
                <button type="button" className={chip(attendance === "online")} onClick={() => setAttendance("online")}>
                  Online only
                </button>
              </div>
            </div>
            {attendance === "onsite" && (
              <div>
                <label className={label}>Which days will you be with us? Pick all that apply</label>
                <div className="grid grid-cols-3 gap-2">
                  {DAYS.map((d) => (
                    <button key={d.id} type="button" aria-pressed={days.includes(d.id)} className={`${chip(days.includes(d.id))} flex h-14 flex-col items-center justify-center gap-0.5 leading-none`} onClick={() => toggleDay(d.id)}>
                      <span>{d.label}</span>
                      <span className="text-[11px] font-medium normal-case opacity-75">{d.date}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="sticky -bottom-5 -mx-5 -mb-5 border-t border-white/10 bg-black/90 px-5 pb-5 pt-3 backdrop-blur sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
              {err && <div className="mb-2 text-xs text-red-300">{err}</div>}
              <button className="w-full rounded-[2px] bg-blue-700 py-3.5 text-[15px] font-bold uppercase tracking-wide text-white transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || !ready}>
                {busy ? "Saving your seat…" : "Save my seat"}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
