"use client";

import { useEffect, useState } from "react";
import { INSTALLATIONS } from "../data/places";
import { DAY_NAMES, SESSIONS, clock, lagosNow, sessionNow, todaysSessions, type FeastDay, type SessionId } from "../data/checkin";
import { useGame } from "../store";
import { PageFrame } from "./PageFrame";
import { Shell, field, label, post } from "./Shell";

// thefeast.wearethenew.org/self-checkin: for people already in the hall when the registrars
// started. Their ticket ID (filled in from this phone when they registered on it), and today's
// sessions with where they stand in each: checked in already (and when), one they can check in to
// (it has started: a missed morning in the evening too), or one that hasn't started yet. Not
// registered: a short form (no kids or teenagers questions), registered and checked in at once.
// From the QR code on the hall's screen (/self-checkin/qr) the address carries the day (?day=sat):
// another day's code says so.

const COUNTRIES = ["Nigeria", "United Kingdom", "United States", "Canada", "Ghana", "South Africa", "Kenya", "Ireland", "Germany", "United Arab Emirates", "Other"];
const chip = (on: boolean, size = "px-3 text-[15px]") => `h-12 rounded-[2px] border ${size} font-semibold uppercase tracking-[0.02em] transition ${on ? "border-gold bg-gold text-black" : "border-white/20 bg-white/[0.06] text-white/85 hover:border-white/40"}`;
const timeOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).replace(" ", "");
const sessionLabel = (id: SessionId) => SESSIONS.find((s) => s.id === id)?.label ?? id;
const andList = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} & ${l[l.length - 1]}` : (l[0] ?? ""));

type Today = ReturnType<typeof todaysSessions>;
type Status = Partial<Record<SessionId, string | null>>;
type Done = {
  firstName: string;
  results: { session: SessionId; at: string; already: boolean }[];
  status: Status;
  existing?: boolean;
  ticket?: string;
  qr?: string;
  code?: string;
  passDays?: string;
  emailed?: boolean;
};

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

/** Today's sessions, checked every half minute: one becomes open when it starts. */
function useToday() {
  const [today, setToday] = useState<Today>(() => todaysSessions());
  useEffect(() => {
    const t = setInterval(() => setToday(todaysSessions()), 30_000);
    return () => clearInterval(t);
  }, []);
  return today;
}

const hours = (s: Today["sessions"][number], day: FeastDay | null) => (day ? `${clock(s.from)}${s.to < "24:00" ? `–${clock(s.to)}` : " onwards"}` : "");

/**
 * Today's sessions and where they stand in each: checked in (when), to tick (started, not checked
 * in), or not started yet. `picked` null: status only, nothing to tick.
 */
function Sessions({ today, status, picked, setPicked }: { today: Today; status: Status | null; picked: SessionId[] | null; setPicked?: (v: SessionId[]) => void }) {
  if (!today.sessions.length) return null;
  return (
    <div className="space-y-2">
      {today.sessions.map((s) => {
        const at = status?.[s.id];
        const name = `${sessionLabel(s.id)}${s.note ? ` · ${s.note}` : ""}`;
        if (at)
          return (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-[2px] border border-emerald-400/40 bg-emerald-400/10 px-3 py-2.5">
              <div>
                <div className="text-[15px] font-semibold">{name}</div>
                <div className="text-[12px] text-white/60">{hours(s, today.day)}</div>
              </div>
              <div className="shrink-0 text-right text-[13px] font-semibold text-emerald-300">✓ Checked in · {timeOf(at)}</div>
            </div>
          );
        if (!s.started)
          return (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-[2px] border border-white/10 bg-white/[0.02] px-3 py-2.5 opacity-50">
              <div>
                <div className="text-[15px] font-semibold">{name}</div>
                <div className="text-[12px] text-white/60">{hours(s, today.day)}</div>
              </div>
              <div className="shrink-0 text-[13px]">Check-in opens {clock(s.opens)}</div>
            </div>
          );
        if (!picked)
          return (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-[2px] border border-white/15 bg-white/[0.04] px-3 py-2.5">
              <div>
                <div className="text-[15px] font-semibold">{name}</div>
                <div className="text-[12px] text-white/60">{hours(s, today.day)}</div>
              </div>
              <div className="shrink-0 text-[13px] text-white/70">Not checked in</div>
            </div>
          );
        const on = picked.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={on}
            onClick={() => setPicked?.(on ? picked.filter((x) => x !== s.id) : today.sessions.map((x) => x.id).filter((x) => x === s.id || picked.includes(x)))}
            className={`flex w-full items-center justify-between gap-3 rounded-[2px] border px-3 py-2.5 text-left transition ${on ? "border-gold bg-gold text-black" : "border-white/20 bg-white/[0.06] hover:border-white/40"}`}
          >
            <div>
              <div className="text-[15px] font-semibold">{name}</div>
              <div className={`text-[12px] ${on ? "text-black/70" : "text-white/60"}`}>{hours(s, today.day)}</div>
            </div>
            <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border-2 text-[14px] font-black ${on ? "border-black" : "border-white/40"}`}>{on ? "✓" : ""}</div>
          </button>
        );
      })}
    </div>
  );
}

export default function SelfCheckinPage() {
  const saved = useGame((s) => s.registered);
  const register = useGame((s) => s.register);
  const today = useToday();
  // the day on the hall's QR code (?day=sat), when it came from one
  const [qrDay] = useState(() => {
    const d = new URLSearchParams(window.location.search).get("day");
    return d && d in DAY_NAMES ? (d as FeastDay) : null;
  });
  const day = today.day ?? lagosNow().day;
  const wrongDay = qrDay && day && qrDay !== day ? qrDay : null;
  const dayWord = day ? DAY_NAMES[day].split(" ")[0] : "Today";

  const [mode, setMode] = useState<"ticket" | "register">("ticket");
  // the ticket on this phone (registered here, or got their torch back here), unless they'd rather type one
  const [useSaved, setUseSaved] = useState(!!saved?.ticket);
  const [ticket, setTicket] = useState("");
  const theTicket = useSaved && saved?.ticket ? saved.ticket : ticket;
  const ticketReady = theTicket.replace(/[^a-z0-9]/gi, "").length >= 12;

  // where they stand today, once there's a whole ticket ID
  const [status, setStatus] = useState<{ ticket: string; firstName: string; status: Status } | null>(null);
  const [looking, setLooking] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (mode !== "ticket" || !ticketReady) return setStatus(null);
    let gone = false;
    const t = setTimeout(() => {
      setLooking(true);
      setErr("");
      post("/api/self-checkin", { action: "status", ticket: theTicket, day: qrDay })
        .then((r) => !gone && setStatus(r))
        .catch((x) => !gone && (setStatus(null), setErr((x as Error).message)))
        .finally(() => !gone && setLooking(false));
    }, 400);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [mode, theTicket, ticketReady, qrDay]);

  // to tick: those open and not checked in; the one on now (or the latest) ticked to begin with
  const known = mode === "register" ? {} : (status?.status ?? null);
  const can = today.sessions.filter((s) => s.started && !known?.[s.id]).map((s) => s.id);
  const [picked, setPicked] = useState<SessionId[]>([]);
  const canKey = can.join(",");
  useEffect(() => {
    const ids = canKey ? (canKey.split(",") as SessionId[]) : [];
    setPicked((p) => {
      const keep = p.filter((x) => ids.includes(x));
      if (keep.length) return keep;
      // the session on now (by the timetable) when it's one to tick, else the latest
      const now = sessionNow();
      return ids.includes(now) ? [now] : ids.slice(-1);
    });
  }, [canKey]);

  const [f, setF] = useState({ firstName: "", lastName: "", email: "", phone: "", country: "Nigeria" });
  const [member, setMember] = useState<boolean | null>(null);
  const [installation, setInstallation] = useState("");
  const [firstTime, setFirstTime] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const formReady =
    !!f.firstName.trim() &&
    !!f.lastName.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) &&
    f.phone.replace(/\D/g, "").length >= 7 &&
    member !== null &&
    (!member || !!installation) &&
    firstTime !== null;

  const checkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked.length) return setErr("Tick the session you're checking in for");
    setBusy(true);
    setErr("");
    try {
      setDone(await post("/api/self-checkin", { action: "checkin", ticket: theTicket, sessions: picked, day: qrDay }));
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const registerAndCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked.length) return setErr("Tick the session you're checking in for");
    if (!formReady) return setErr("Please answer every question first");
    setBusy(true);
    setErr("");
    try {
      const r = await post("/api/self-checkin", { action: "register", ...f, member, installation: member ? installation : "", firstTime, sessions: picked, day: qrDay });
      setDone(r);
      if (!r.existing) {
        (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.("track", "CompleteRegistration", { content_name: "The Feast 2026", status: "onsite" });
        // their torch and pass on this phone, as when registering on /register
        register({ code: r.code, ticket: r.ticket, qr: r.qr, days: r.passDays, online: false, firstName: r.firstName, at: Date.now() });
        setUseSaved(true);
      }
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const someoneElse = () => {
    setDone(null);
    setErr("");
    setMode("ticket");
    setUseSaved(false);
    setTicket("");
    setStatus(null);
  };
  // back to their sessions, to check in to one still open (the same ticket)
  const more = () => {
    if (done?.ticket && !useSaved) setTicket(done.ticket);
    setDone(null);
    setErr("");
    setMode("ticket");
    setStatus(null);
  };

  const newly = done?.results.filter((r) => !r.already).map((r) => sessionLabel(r.session)) ?? [];
  const before = done?.results.filter((r) => r.already) ?? [];
  const stillOpen = done ? today.sessions.filter((s) => s.started && !done.status[s.id]) : [];
  const title = done ? (newly.length ? "You're checked in! 🎉" : "Checked in already ✅") : mode === "register" ? "Register & check in" : "Self check-in";

  return (
    <PageFrame footer={false}>
      <Shell kicker="The Feast 2026 · Check-in" title={title} onClose={() => (window.location.href = "/")}>
        {day && <div className="-mt-2 mb-3 text-[13px] font-semibold uppercase tracking-wider text-gold">{DAY_NAMES[day]}</div>}
        {wrongDay ? (
          <p className="text-[16px]">
            This check-in code is for <b>{DAY_NAMES[wrongDay]}</b>. Scan today&apos;s code on the screen in the hall to check in.
          </p>
        ) : done ? (
          <div>
            <p className="text-[16px]">
              {newly.length ? (
                <>
                  Welcome{done.firstName ? `, ${done.firstName}` : ""}! You&apos;re checked in for{" "}
                  <b>
                    {dayWord} {andList(newly)}
                  </b>
                  . Enjoy The Feast! 🔥
                </>
              ) : (
                <>{done.firstName ? `${done.firstName}, you` : "You"} were checked in already. Nothing more to do: enjoy The Feast!</>
              )}
            </p>
            {newly.length > 0 && before.length > 0 && <p className="mt-2 text-[14px] text-white/75">{andList(before.map((r) => sessionLabel(r.session)))}: checked in already.</p>}
            <div className="mt-4 text-[12px] font-semibold uppercase tracking-wider text-white/60">Your check-ins · {dayWord}</div>
            <div className="mt-2">
              <Sessions today={today} status={done.status} picked={null} />
            </div>
            {stillOpen.length > 0 && (!done.existing || done.ticket) && (
              <button className="btn-gold mt-3 w-full py-3 text-xs" onClick={more}>
                Check in for {andList(stillOpen.map((s) => sessionLabel(s.id)))} too →
              </button>
            )}
            {done.existing && <p className="mt-3 text-[14px] text-white/75">You were registered already with this email: your pass and ticket ID are in your confirmation email.</p>}
            {done.ticket && done.qr && (
              <>
                <p className="mt-4 text-[14px] text-white/75">You&apos;re registered too{done.emailed ? ", and your pass is on its way to your email" : ""}. Use this pass for the rest of The Feast.</p>
                <div className="mt-3 flex items-center gap-4 rounded bg-white p-3 text-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={done.qr} alt={`Check-in QR code ${done.ticket}`} className="h-28 w-28 shrink-0" />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.2em]">Check-in pass · {done.passDays}</div>
                    <div className="mt-1 text-lg font-black tracking-wider">{done.ticket}</div>
                    <div className="mt-1 text-[11px] leading-snug">Show this QR code at the gate, or check yourself in here next session.</div>
                  </div>
                </div>
                {done.code && (
                  <>
                    <div className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-white/60">Your referral ID</div>
                    <div className="mt-1 rounded-xl bg-gold px-4 py-3 text-center text-2xl font-black tracking-[0.15em] text-black">{done.code}</div>
                  </>
                )}
              </>
            )}
            <button className="btn-ghost mt-5 w-full py-3 text-xs" onClick={someoneElse}>
              Check someone else in →
            </button>
          </div>
        ) : mode === "ticket" ? (
          <form onSubmit={checkIn} className="space-y-4">
            {useSaved && saved?.ticket ? (
              <div className="rounded-xl border border-gold/50 bg-gold/10 px-3 py-3">
                <div className="text-[12px] uppercase tracking-wider text-white/60">Checking in as</div>
                <div className="mt-0.5 text-[16px] font-bold">
                  {saved.firstName || "You"} · <span className="tracking-wider">{saved.ticket}</span>
                </div>
                <button type="button" className="mt-1 text-[13px] text-gold underline-offset-4 hover:underline" onClick={() => setUseSaved(false)}>
                  Not you? Use another ticket ID
                </button>
              </div>
            ) : (
              <div>
                <label className={label}>Your ticket ID</label>
                <input className={`${field} font-bold uppercase tracking-wider`} value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="TF26-ABCD-EFGH" autoCapitalize="characters" autoCorrect="off" spellCheck={false} required />
                <div className="mt-1.5 text-[12px] text-white/60">{status?.firstName ? `Hi ${status.firstName}! 👋` : "It's on your pass in your confirmation email. Can't find it? Search your email for TF26."}</div>
              </div>
            )}
            <div>
              <label className={label}>
                {dayWord}&apos;s sessions{looking ? " · checking…" : " · tick the ones you're here for"}
              </label>
              <Sessions today={today} status={status?.status ?? null} picked={picked} setPicked={setPicked} />
            </div>
            {err && <div className="text-[13px] text-red-300">{err}</div>}
            {ticketReady && status && !can.length ? (
              <div className="rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-3 py-3 text-[14px]">You&apos;re checked in for every session so far today. 🙌</div>
            ) : (
              <button className="btn-gold w-full py-3.5 text-[15px] disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || looking || !ticketReady || !picked.length}>
                {busy ? "Checking you in…" : picked.length ? `Check me in for ${andList(picked.map(sessionLabel))} ✓` : "Check me in ✓"}
              </button>
            )}
            <button type="button" className="w-full rounded-xl border border-white/15 bg-white/[0.04] px-3 py-3 text-[14px] font-semibold text-white/90" onClick={() => (setMode("register"), setErr(""))}>
              Didn&apos;t register? Register and check in →
            </button>
          </form>
        ) : (
          <form onSubmit={registerAndCheckIn} className="space-y-3">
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
              <label className={label}>{dayWord}&apos;s sessions · tick the ones you&apos;re here for</label>
              <Sessions today={today} status={null} picked={picked} setPicked={setPicked} />
            </div>
            {err && <div className="text-[13px] text-red-300">{err}</div>}
            <button className="btn-gold w-full py-3.5 text-[15px] disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || !formReady || !picked.length}>
              {busy ? "Registering…" : "Register & check me in ✓"}
            </button>
            {!formReady && <div className="text-center text-[11px] text-white/55">Answer every question to check in</div>}
            <button type="button" className="w-full py-2 text-[13px] text-white/70 underline-offset-4 hover:underline" onClick={() => (setMode("ticket"), setErr(""))}>
              ← I have a ticket ID
            </button>
          </form>
        )}
      </Shell>
    </PageFrame>
  );
}
