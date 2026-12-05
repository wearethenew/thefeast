"use client";

import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState } from "react";
import { BOTTOMS, GENDERS, TOPS, readTicket, type Swatch } from "../data/checkin";
import { field, label } from "./Shell";

/**
 * thefeast.wearethenew.org/checkin: the registrars' check-in at the door. Unlocked with the
 * registrars' PIN (kept on this device). The camera reads the QR code on someone's pass (or the
 * registrar searches by name or phone); their name and days show, the registrar may tap male or
 * female and the colours they're wearing (all optional, for their avatar on the main screen), and
 * Check in. One check-in per person per day.
 */

type Person = { ticket: string; firstName: string; lastName: string; attendance?: string; days?: string[]; passDays: string; kids?: number; teens?: number; phoneEnd?: string; /** Signed up on Facebook, never registered: their lead code. */ lead?: string };
type Done = { at: string; gender: string; top: string; bottom: string };
type Look = { today?: { id: string; label: string; feast: boolean }; person: Person; validToday: boolean | null; checkedIn: Done | null; already?: boolean; registeredNow?: boolean };

const PIN_KEY = "feast-checkin-pin";
const STATION_KEY = "feast-checkin-station";

async function call<T>(pin: string, body: unknown): Promise<T> {
  const res = await fetch("/api/checkin", { method: "POST", headers: { "Content-Type": "application/json", "x-checkin-pin": pin }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ ok: false, error: "No connection. Try again." }));
  if (!res.ok || !data.ok) throw Object.assign(new Error(data.error || "Something went wrong"), { status: res.status });
  return data as T;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

/** A short beep (and a buzz, on phones) when a code is read. */
function beep(ok = true) {
  try {
    navigator.vibrate?.(ok ? 60 : [60, 60, 60]);
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1046 : 330;
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.12);
    o.onended = () => ctx.close();
  } catch {}
}

export default function CheckinPage() {
  const [pin, setPin] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setPin(localStorage.getItem(PIN_KEY));
    setReady(true);
  }, []);
  if (!ready) return <main className="min-h-dvh bg-royal-deep" />;
  return pin ? <Desk pin={pin} onLock={() => (localStorage.removeItem(PIN_KEY), setPin(null))} /> : <Unlock onPin={(p) => (localStorage.setItem(PIN_KEY, p), setPin(p))} />;
}

function Unlock({ onPin }: { onPin: (pin: string) => void }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await call(v.trim(), { action: "ping" });
      onPin(v.trim());
    } catch (x) {
      setErr((x as Error).message);
    }
    setBusy(false);
  };
  return (
    <main className="fixed inset-0 flex items-center justify-center bg-royal-deep px-5 text-white">
      <form onSubmit={go} className="w-full max-w-sm">
        <div className="text-center text-[11px] tracking-[0.5em] text-white/70">THE FEAST 2026</div>
        <div className="gold-text mt-1 text-center text-4xl font-black">CHECK-IN</div>
        <p className="mt-3 text-center text-[13px] text-white/65">For registrars at the door. Enter the registrars&apos; PIN.</p>
        <label className={`${label} mt-6`} htmlFor="pin">
          PIN
        </label>
        <input id="pin" className={field} type="password" inputMode="numeric" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} autoFocus />
        {err && <p className="mt-2 text-[13px] text-red-300">{err}</p>}
        <button className="btn-gold mt-4 w-full py-3.5 text-[15px]" disabled={busy || !v.trim()}>
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    </main>
  );
}

function Desk({ pin, onLock }: { pin: string; onLock: () => void }) {
  const [station, setStation] = useState("");
  useEffect(() => setStation(localStorage.getItem(STATION_KEY) ?? ""), []);
  const [look, setLook] = useState<Look | null>(null);
  const [welcome, setWelcome] = useState<{ name: string; ticket?: string } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const scanning = !look && !welcome && !busy;

  const fail = useCallback(
    (x: unknown) => {
      const e = x as Error & { status?: number };
      if (e.status === 401) return onLock();
      beep(false);
      setErr(e.message);
    },
    [onLock],
  );

  const open = useCallback(
    async (ticket: string) => {
      setErr("");
      setBusy(true);
      try {
        const l = await call<Look>(pin, { action: "lookup", ticket });
        beep(true);
        setLook(l);
      } catch (x) {
        fail(x);
      }
      setBusy(false);
    },
    [pin, fail],
  );

  const onCode = useCallback(
    (text: string) => {
      const t = readTicket(text);
      if (!t) {
        beep(false);
        setErr("That QR code isn't a Feast ticket");
        return;
      }
      open(t);
    },
    [open],
  );

  const checkIn = async (pick: { gender: string; top: string; bottom: string }) => {
    if (!look) return;
    setBusy(true);
    setErr("");
    try {
      // a Facebook sign-up: registered there and then (ticket emailed), and checked in
      const l = look.person.lead
        ? await call<Look>(pin, { action: "lead-checkin", lead: look.person.lead, ...pick, station })
        : await call<Look>(pin, { action: "checkin", ticket: look.person.ticket, ...pick, station });
      if (l.already) {
        setLook(l);
      } else {
        setLook(null);
        setCount((c) => c + 1);
        setWelcome({ name: l.person.firstName || look.person.firstName || "friend", ticket: l.registeredNow ? l.person.ticket : undefined });
        setTimeout(() => setWelcome(null), l.registeredNow ? 4000 : 1800);
      }
    } catch (x) {
      fail(x);
    }
    setBusy(false);
  };

  return (
    <main className="fixed inset-0 flex flex-col overflow-y-auto bg-royal-deep text-white">
      <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
        <div>
          <div className="text-[10px] tracking-[0.4em] text-white/60">THE FEAST 2026</div>
          <div className="gold-text text-xl font-black leading-tight">CHECK-IN</div>
        </div>
        <div className="flex items-center gap-2">
          <input
            className="h-9 w-28 rounded-[2px] border border-white/15 bg-white/[0.06] px-2 text-[13px] outline-none placeholder:text-white/35 focus:border-gold"
            placeholder="Desk (e.g. Gate A)"
            value={station}
            onChange={(e) => {
              setStation(e.target.value);
              localStorage.setItem(STATION_KEY, e.target.value);
            }}
          />
          <span className="rounded bg-white/10 px-2 py-1 text-[12px] text-white/75" title="Checked in on this device since the page opened">
            {count} in
          </span>
          <button className="text-[12px] text-white/55 underline-offset-4 hover:underline" onClick={onLock}>
            Lock
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 py-4">
        {welcome ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-green-600/90 p-8 text-center">
            <div className="text-7xl">✓</div>
            <div className="mt-3 text-3xl font-black">Welcome, {welcome.name}!</div>
            <div className="mt-1 text-white/85">Checked in</div>
            {welcome.ticket && (
              <div className="mt-3 text-[15px] text-white/90">
                Registered now · ticket <span className="font-mono font-bold">{welcome.ticket}</span>, emailed to them
              </div>
            )}
          </div>
        ) : look ? (
          <Card look={look} busy={busy} onCheckIn={checkIn} onClose={() => (setLook(null), setErr(""))} />
        ) : (
          <>
            <Scanner active={scanning} onCode={onCode} />
            {busy && <p className="mt-3 text-center text-white/75">Looking up…</p>}
            {err && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-center text-[14px] text-red-200">{err}</p>}
            <Search pin={pin} onPick={(r) => (r.lead ? (setErr(""), setLook({ person: r, validToday: null, checkedIn: null })) : open(r.ticket))} onError={fail} />
          </>
        )}
        {look && err && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-center text-[14px] text-red-200">{err}</p>}
      </div>
    </main>
  );
}

/** The camera, reading QR codes while `active`. */
function Scanner({ active, onCode }: { active: boolean; onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [camErr, setCamErr] = useState("");
  const live = useRef({ active, onCode, last: "", lastAt: 0 });
  live.current.active = active;
  live.current.onCode = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let next = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const v = video.current;
      if (!v || !ctx || v.readyState < 2 || t < next || !live.current.active) return;
      next = t + 150;
      const w = Math.min(640, v.videoWidth);
      const h = Math.round((v.videoHeight / v.videoWidth) * w);
      if (!w || !h) return;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(v, 0, 0, w, h);
      const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      if (!code?.data) return;
      // the same code held in front of the camera counts once (until 4 seconds have passed)
      const now = Date.now();
      if (code.data === live.current.last && now - live.current.lastAt < 4000) return;
      live.current.last = code.data;
      live.current.lastAt = now;
      live.current.onCode(code.data);
    };
    (async () => {
      try {
        setCamErr("");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play().catch(() => {});
        }
        raf = requestAnimationFrame(tick);
      } catch {
        setCamErr("The camera isn't available. Allow camera access for this site, or search by name below.");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  return (
    <div>
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
        <video ref={video} className={`h-full w-full object-cover ${facing === "user" ? "-scale-x-100" : ""}`} muted playsInline />
        <div className="pointer-events-none absolute inset-[18%] rounded-xl border-2 border-gold/80" />
        <div className="absolute inset-x-0 bottom-2 text-center text-[13px] font-semibold text-white drop-shadow">{active ? "Hold the QR code inside the square" : "…"}</div>
        <button
          className="absolute right-2 top-2 rounded-full bg-black/60 px-3 py-1.5 text-[12px] text-white"
          onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
        >
          ⟲ Switch camera
        </button>
        {camErr && <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center text-[14px] text-white/85">{camErr}</div>}
      </div>
    </div>
  );
}

/** No QR code: find them by name, phone or ticket ID. */
function Search({ pin, onPick, onError }: { pin: string; onPick: (person: Person) => void; onError: (e: unknown) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = readTicket(q);
    if (t) return onPick({ ticket: t, firstName: "", lastName: "", passDays: "" });
    setBusy(true);
    try {
      setResults((await call<{ results: Person[] }>(pin, { action: "search", q })).results);
    } catch (x) {
      onError(x);
    }
    setBusy(false);
  };
  return (
    <div className="mt-5">
      <form onSubmit={go} className="flex gap-2">
        <input className={field} placeholder="No QR code? Name, phone or ticket ID" value={q} onChange={(e) => (setQ(e.target.value), setResults(null))} />
        <button className="btn-gold shrink-0 px-5 text-[14px]" disabled={busy || q.trim().length < 2}>
          {busy ? "…" : "Find"}
        </button>
      </form>
      {results && (
        <div className="mt-2 space-y-1.5">
          {!results.length && <p className="text-[13px] text-white/60">No one found. Check the spelling, or try their phone number.</p>}
          {results.map((r) => (
            <button
              key={r.lead ?? r.ticket}
              className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left hover:border-gold ${r.lead ? "border-amber-400/40 bg-amber-400/[0.06]" : "border-white/15 bg-white/[0.04]"}`}
              onClick={() => onPick(r)}
            >
              <span>
                <span className="font-bold">
                  {r.firstName} {r.lastName}
                </span>
                <span className="block text-[12px] text-white/55">
                  {r.passDays}
                  {r.phoneEnd ? ` · phone …${r.phoneEnd}` : ""}
                </span>
              </span>
              {r.lead ? (
                <span className="shrink-0 rounded bg-amber-400/20 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-200">Facebook</span>
              ) : (
                <span className="font-mono text-[12px] text-white/60">{r.ticket}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Who was scanned: their name and days, the optional avatar picks, and Check in. */
function Card({ look, busy, onCheckIn, onClose }: { look: Look; busy: boolean; onCheckIn: (pick: { gender: string; top: string; bottom: string }) => void; onClose: () => void }) {
  const [gender, setGender] = useState("");
  const [top, setTop] = useState("");
  const [bottom, setBottom] = useState("");
  const p = look.person;
  const company = [p.kids && `${p.kids} ${p.kids === 1 ? "kid" : "kids"}`, p.teens && `${p.teens} ${p.teens === 1 ? "teen" : "teens"}`].filter(Boolean).join(" & ");
  const status = p.lead
    ? { cls: "bg-amber-500/20 text-amber-100", text: "Signed up on Facebook but never finished registering. Checking them in registers them now and emails their ticket." }
    : look.validToday === true
      ? { cls: "bg-green-600/20 text-green-200", text: `✓ Pass valid today (${look.today?.label ?? ""})` }
      : p.attendance === "online"
        ? { cls: "bg-amber-500/20 text-amber-200", text: "Registered to join online. They can still come in." }
        : look.validToday === false
          ? { cls: "bg-amber-500/20 text-amber-200", text: `Registered for ${p.passDays}, not today. They can still come in.` }
          : { cls: "bg-white/10 text-white/75", text: `Pass: ${p.passDays}` };
  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-5">
      <div className="font-mono text-[12px] text-white/50">{p.ticket}</div>
      <div className="mt-1 text-3xl font-black leading-tight">
        {p.firstName} {p.lastName}
      </div>
      <div className={`mt-3 rounded-lg px-3 py-2 text-[14px] ${status.cls}`}>{status.text}</div>
      {company && <div className="mt-2 text-[14px] text-white/75">Coming with {company}</div>}

      {look.checkedIn ? (
        <>
          <div className="mt-4 rounded-lg bg-amber-500/20 px-3 py-3 text-[15px] font-semibold text-amber-100">Already checked in today at {time(look.checkedIn.at)}</div>
          <button className="btn-gold mt-4 w-full py-3.5 text-[16px]" onClick={onClose}>
            Next person
          </button>
        </>
      ) : (
        <>
          <div className="mt-5 text-[11px] font-semibold uppercase tracking-[0.15em] text-white/50">For their avatar · optional</div>
          <div className="mt-2 flex gap-2">
            {GENDERS.map((g) => (
              <button
                key={g.id}
                className={`h-11 flex-1 rounded-lg border text-[15px] font-bold ${gender === g.id ? "border-gold bg-gold text-black" : "border-white/20 bg-white/[0.05]"}`}
                onClick={() => setGender(gender === g.id ? "" : g.id)}
              >
                {g.label}
              </button>
            ))}
          </div>
          <Swatches title="Top" list={TOPS} value={top} onChange={setTop} />
          <Swatches title="Bottom" list={BOTTOMS} value={bottom} onChange={setBottom} />
          <button className="btn-gold mt-5 w-full py-4 text-[18px] font-black" disabled={busy} onClick={() => onCheckIn({ gender, top, bottom })}>
            {busy ? (p.lead ? "Registering…" : "Checking in…") : p.lead ? "Register & check in ✓" : "Check in ✓"}
          </button>
          <button className="mt-3 w-full py-2 text-[14px] text-white/60 hover:text-white" onClick={onClose}>
            Cancel
          </button>
        </>
      )}
    </div>
  );
}

function Swatches({ title, list, value, onChange }: { title: string; list: Swatch[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="mt-3">
      <div className="mb-1.5 text-[12px] text-white/60">{title}</div>
      <div className="flex flex-wrap gap-2">
        {list.map((s) => (
          <button
            key={s.id}
            title={s.label}
            aria-label={`${title}: ${s.label}`}
            aria-pressed={value === s.id}
            className={`h-10 w-10 rounded-full border-2 transition ${value === s.id ? "scale-110 border-gold ring-2 ring-gold/50" : "border-white/25"}`}
            style={{ background: s.hex }}
            onClick={() => onChange(value === s.id ? "" : s.id)}
          />
        ))}
      </div>
    </div>
  );
}
