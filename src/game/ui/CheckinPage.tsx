"use client";

import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState } from "react";
import { BOTTOMS, GENDERS, SESSIONS, TOPS, readTicket, sessionNow, todaysSessions, type SessionId, type Swatch } from "../data/checkin";
import { BREAKOUTS } from "../data/breakouts";
import { field, label } from "./Shell";

/**
 * thefeast.wearethenew.org/checkin: the registrars' check-in at the door. Unlocked with the
 * registrars' PIN (kept on this device). The camera reads the QR code on someone's pass (or the
 * registrar searches by name or phone); their name and days show, the registrar may tap male or
 * female and the colours they're wearing (all optional, for their avatar on the main screen), and
 * Check in. One check-in per person per session (morning, afternoon, evening) of the day: the day
 * is today's (in Lagos), shown at the top with the session, which the registrar can change.
 */

type Person = { ticket: string; firstName: string; lastName: string; attendance?: string; days?: string[]; passDays: string; kids?: number; teens?: number; phoneEnd?: string; /** Signed up on Facebook, never registered: their lead code. */ lead?: string };
type Done = { at: string; gender: string; top: string; bottom: string };
type Day = { id: string; label: string; name: string; feast: boolean };
type Look = { today?: Day; session?: SessionId; breakout?: { id: string; booked: boolean; bookedFor: string | null }; sessions?: Record<SessionId, Done | null>; person: Person; validToday: boolean | null; checkedIn: Done | null; already?: boolean; registeredNow?: boolean };

const PIN_KEY = "feast-checkin-pin";
const STATION_KEY = "feast-checkin-station";
/** Where this phone checks people in: the main hall ("hall") or one breakout's door (its id). */
const PLACE_KEY = "feast-checkin-place";
const breakoutName = (id?: string | null) => BREAKOUTS.find((b) => b.id === id)?.name ?? "";

async function call<T>(pin: string, body: unknown): Promise<T> {
  const res = await fetch("/api/checkin", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-checkin-pin": pin },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error("No internet connection. Try again.");
  });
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
  /** What the camera's square says: looking, checking a ticket, or why it didn't work. */
  const [scan, setScan] = useState<ScanState>({ kind: "looking" });
  const scanning = !look && !welcome && scan.kind === "looking";
  /** The day being checked in (today in Lagos, from the server) and the session. */
  const [day, setDay] = useState<Day | null>(null);
  const [session, setSession] = useState<SessionId>("morning");
  const [sessionPicked, setSessionPicked] = useState(false);
  const [place, setPlace] = useState("hall");
  useEffect(() => {
    const v = localStorage.getItem(PLACE_KEY);
    if (v && BREAKOUTS.some((b) => b.id === v)) setPlace(v);
  }, []);
  /** What's sent with a lookup or check-in: the session, or the breakout at whose door this is. */
  const where = place === "hall" ? { session } : { breakout: place };
  // the session by the clock, until the registrar picks one
  useEffect(() => {
    if (sessionPicked) return;
    setSession(sessionNow());
    const t = setInterval(() => setSession(sessionNow()), 30_000);
    return () => clearInterval(t);
  }, [sessionPicked]);
  // the guest list read on the server as the desk opens (the first scan is quick), and today
  useEffect(() => {
    call<{ today: Day }>(pin, { action: "ping" })
      .then((r) => setDay(r.today))
      .catch(() => {});
  }, [pin]);
  // a ticket not found (or not a ticket): shown a moment, then back to looking
  useEffect(() => {
    if (scan.kind !== "bad") return;
    const t = setTimeout(() => setScan({ kind: "looking" }), 3500);
    return () => clearTimeout(t);
  }, [scan]);

  const fail = useCallback(
    (x: unknown) => {
      const e = x as Error & { status?: number };
      if (e.status === 401) return onLock();
      beep(false);
      setErr(e.message);
    },
    [onLock],
  );

  const lookups = useRef(0);
  const open = useCallback(
    async (ticket: string) => {
      setErr("");
      setScan({ kind: "checking", ticket });
      const mine = ++lookups.current;
      // Until there's an answer, found or not found: a slow or failed try just tries again.
      for (let tries = 0; mine === lookups.current; tries++) {
        try {
          const l = await call<Look>(pin, { action: "lookup", ticket, ...where });
          if (mine !== lookups.current) return;
          beep(true);
          setScan({ kind: "looking" });
          setLook(l);
          return;
        } catch (x) {
          if (mine !== lookups.current) return;
          const e = x as Error & { status?: number };
          if (e.status === 401) return onLock();
          if (e.status === 404 || e.status === 400) {
            beep(false);
            setScan({ kind: "bad", ticket, title: "Ticket not found", text: e.status === 404 ? "No one registered with this ticket. Search by their name or phone below." : e.message });
            return;
          }
          // said on screen: no connection (or slow), and that it's still trying; Cancel stops it
          const offline = (typeof navigator !== "undefined" && navigator.onLine === false) || /connection/i.test(e.message);
          setScan({ kind: "checking", ticket, trouble: offline ? "No internet connection. Still trying…" : "The server is slow to answer. Still trying…" });
          await new Promise((r) => setTimeout(r, Math.min(800 + tries * 400, 3000)));
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pin, onLock, session, place],
  );

  const onCode = useCallback(
    (text: string) => {
      const t = readTicket(text);
      if (!t) {
        beep(false);
        setScan({ kind: "bad", title: "Not a Feast ticket", text: "This QR code isn't from a Feast 2026 pass. Ask for their ticket ID or search by name." });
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
        ? await call<Look>(pin, { action: "lead-checkin", lead: look.person.lead, ...pick, station, ...where })
        : await call<Look>(pin, { action: "checkin", ticket: look.person.ticket, ...pick, station, ...where });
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

      <DayBanner
        day={day}
        session={session}
        place={place}
        onPlace={(v) => {
          setPlace(v);
          localStorage.setItem(PLACE_KEY, v);
        }}
        locked={!!look || !!welcome || scan.kind === "checking"}
        onSession={(s) => {
          setSession(s);
          setSessionPicked(true);
        }}
      />

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 py-4">
        {welcome ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-green-600/90 p-8 text-center">
            <div className="text-7xl">✓</div>
            <div className="mt-3 text-3xl font-black">Welcome, {welcome.name}!</div>
            <div className="mt-1 text-white/85">
              Checked in · {place === "hall" ? `${day?.feast ? day.name : "today"} · ${SESSIONS.find((x) => x.id === session)?.label}` : `${breakoutName(place)} breakout`}
            </div>
            {welcome.ticket && (
              <div className="mt-3 text-[15px] text-white/90">
                Registered now · ticket <span className="font-mono font-bold">{welcome.ticket}</span>, emailed to them
              </div>
            )}
          </div>
        ) : look ? (
          <Card look={look} session={session} place={place} busy={busy} onCheckIn={checkIn} onClose={() => (setLook(null), setErr(""))} />
        ) : (
          <>
            <Scanner active={scanning} state={scan} onCode={onCode} onDismiss={() => (lookups.current++, setScan({ kind: "looking" }))} />
            {err && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-center text-[14px] text-red-200">{err}</p>}
            <TicketEntry disabled={scan.kind === "checking"} onTicket={open} />
            <Search pin={pin} onPick={(r) => (r.lead ? (setErr(""), setLook({ person: r, validToday: null, checkedIn: null })) : open(r.ticket))} onError={fail} />
          </>
        )}
        {look && err && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-center text-[14px] text-red-200">{err}</p>}
      </div>
    </main>
  );
}

/** What's being checked in, always in sight: the day (today, in Lagos) and the session. */
function DayBanner({
  day,
  session,
  place,
  locked,
  onSession,
  onPlace,
}: {
  day: Day | null;
  session: SessionId;
  place: string;
  locked: boolean;
  onSession: (s: SessionId) => void;
  onPlace: (p: string) => void;
}) {
  const tab = (on: boolean) => `h-9 flex-1 rounded-[2px] text-[13px] font-bold uppercase tracking-wider ${on ? "bg-white/15 text-white" : "text-white/50 disabled:opacity-35"}`;
  return (
    <div className={`border-b border-white/10 px-4 py-3 ${day && !day.feast ? "bg-amber-500/15" : "bg-gold/10"}`}>
      <div className="mx-auto w-full max-w-xl">
        <div className="mb-3 flex gap-1 rounded-[3px] bg-black/25 p-1">
          <button className={tab(place === "hall")} disabled={locked && place !== "hall"} onClick={() => onPlace("hall")}>
            Main hall
          </button>
          <button className={tab(place !== "hall")} disabled={locked && place === "hall"} onClick={() => place === "hall" && onPlace(BREAKOUTS[0].id)}>
            Breakout door
          </button>
        </div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60">Checking in for</div>
        <div className="mt-0.5 text-2xl font-black leading-tight">{place === "hall" ? (day ? day.name : "…") : `${breakoutName(place)} breakout`}</div>
        {place !== "hall" && <div className="mt-0.5 text-[13px] text-white/65">Only those who booked a place in {breakoutName(place)} can come in</div>}
        {place !== "hall" ? (
          <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Breakout">
            {BREAKOUTS.map((b) => (
              <button
                key={b.id}
                role="radio"
                aria-checked={place === b.id}
                disabled={locked && place !== b.id}
                className={`h-11 rounded-[2px] border px-1 text-[13px] font-bold leading-tight transition ${
                  place === b.id ? "border-gold bg-gold text-royal-deep" : "border-white/20 bg-white/[0.05] text-white/80 disabled:opacity-35"
                }`}
                onClick={() => onPlace(b.id)}
              >
                {b.name}
              </button>
            ))}
          </div>
        ) : (
        <div className={`mt-2 grid gap-2 ${todaysSessions().sessions.length === 2 ? "grid-cols-2" : "grid-cols-3"}`} role="radiogroup" aria-label="Session">
          {/* only the day's own sessions (Friday and Sunday have no afternoon) */}
          {SESSIONS.filter((s) => todaysSessions().sessions.some((x) => x.id === s.id)).map((s) => (
            <button
              key={s.id}
              role="radio"
              aria-checked={session === s.id}
              disabled={locked && session !== s.id}
              className={`h-11 rounded-[2px] border text-[15px] font-bold transition ${
                session === s.id ? "border-gold bg-gold text-royal-deep" : "border-white/20 bg-white/[0.05] text-white/80 disabled:opacity-35"
              }`}
              onClick={() => onSession(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        )}
      </div>
    </div>
  );
}

type ScanState = { kind: "looking" } | { kind: "checking"; ticket: string; /** why it's still trying (no connection, slow) */ trouble?: string } | { kind: "bad"; title: string; text: string; ticket?: string };

/** Scans a second: how often the camera's picture is read for a QR code. */
const SCAN_EVERY = 90;
/** Read the same way this many times in a row, held steady: it's locked. */
const STEADY = 3;

const Spinner = ({ size = 44 }: { size?: number }) => (
  <span className="inline-block animate-spin rounded-full border-[4px] border-white/25 border-t-gold" style={{ width: size, height: size }} />
);

/**
 * The camera, reading QR codes while `active`. Like a phone camera: a box follows the code it
 * sees, and once it's held steady a moment the box locks (green, a beep) and the picture holds
 * while the ticket's checked: a spinner, then who it is, or why not.
 */
function Scanner({ active, state, onCode, onDismiss }: { active: boolean; state: ScanState; onCode: (text: string) => void; onDismiss: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<SVGPolygonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [camErr, setCamErr] = useState("");
  const [seen, setSeen] = useState(false);
  const live = useRef({ active, onCode, facing, last: "", done: "", same: 0, seenAt: 0, cx: 0, cy: 0 });
  live.current.active = active;
  live.current.onCode = onCode;
  live.current.facing = facing;

  // the picture holds while a ticket is checked (or why it didn't work shows), and moves again after
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (active) {
      v.play().catch(() => {});
      live.current.same = 0;
    } else v.pause();
  }, [active]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let next = 0;
    const hide = () => {
      if (box.current) box.current.setAttribute("points", "");
      setSeen(false);
    };
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const L = live.current;
      const v = video.current;
      const f = frame.current;
      if (!v || !f || !ctx || v.readyState < 2 || t < next || !L.active) return;
      next = t + SCAN_EVERY;
      const w = Math.min(720, v.videoWidth);
      const h = Math.round((v.videoHeight / v.videoWidth) * w);
      if (!w || !h) return;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(v, 0, 0, w, h);
      const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "attemptBoth" });
      const now = Date.now();
      if (!code?.data) {
        // (a frame or two missed while it's held up doesn't count)
        if (now - L.seenAt > 350) {
          L.same = 0;
          hide();
        }
        // (taken away from the camera: it may be read again)
        if (now - L.seenAt > 1200) L.done = "";
        return;
      }
      // the box round the code, on the picture as it's shown (cropped to fill, mirrored for the front camera)
      const cw = f.clientWidth, ch = f.clientHeight;
      const k = Math.max(cw / v.videoWidth, ch / v.videoHeight);
      const ox = (cw - v.videoWidth * k) / 2, oy = (ch - v.videoHeight * k) / 2;
      const s = v.videoWidth / w;
      const at = (p: { x: number; y: number }) => {
        let x = p.x * s * k + ox;
        if (L.facing === "user") x = cw - x;
        return [x, p.y * s * k + oy];
      };
      const l = code.location;
      const pts = [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner].map(at);
      svg.current?.setAttribute("viewBox", `0 0 ${cw} ${ch}`);
      box.current?.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
      setSeen(true);
      // held steady: the same code, hardly moved, a few reads in a row
      const cx = pts.reduce((a, p) => a + p[0], 0) / 4, cy = pts.reduce((a, p) => a + p[1], 0) / 4;
      const still = Math.hypot(cx - L.cx, cy - L.cy) < cw * 0.06;
      L.same = code.data === L.last && still && now - L.seenAt < 400 ? L.same + 1 : 1;
      L.cx = cx;
      L.cy = cy;
      L.seenAt = now;
      L.last = code.data;
      // (a code just looked up and still in front of the camera isn't looked up again until it's
      // been taken away: no "not found" over and over)
      if (L.same >= STEADY && code.data !== L.done) {
        L.done = code.data;
        L.same = 0;
        L.onCode(code.data);
      }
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
        setCamErr("The camera isn't available. Allow camera access for this site, or type their ticket ID below.");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  const tone = state.kind === "checking" ? "#22c55e" : state.kind === "bad" ? "#ef4444" : "#f2b544";
  return (
    <div>
      <div ref={frame} className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
        <video ref={video} className={`h-full w-full object-cover ${facing === "user" ? "-scale-x-100" : ""}`} muted playsInline />
        {/* where to hold it: the four corners of the square, until a code's seen */}
        {!seen && state.kind === "looking" && (
          <div className="pointer-events-none absolute inset-[18%]">
            {["left-0 top-0 border-l-4 border-t-4 rounded-tl-xl", "right-0 top-0 border-r-4 border-t-4 rounded-tr-xl", "left-0 bottom-0 border-l-4 border-b-4 rounded-bl-xl", "right-0 bottom-0 border-r-4 border-b-4 rounded-br-xl"].map((c) => (
              <span key={c} className={`absolute h-10 w-10 border-gold/90 ${c}`} />
            ))}
          </div>
        )}
        {/* the box round the code it sees: gold following it, green locked, red no good */}
        <svg ref={svg} className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none">
          <polygon ref={box} fill={`${tone}33`} stroke={tone} strokeWidth={5} strokeLinejoin="round" style={{ transition: "stroke 0.15s" }} />
        </svg>
        {state.kind === "looking" && (
          <div className="absolute inset-x-0 bottom-2 text-center text-[14px] font-semibold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            {seen ? "Hold it steady…" : "Point the camera at the QR code on their pass"}
          </div>
        )}
        {state.kind === "checking" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 text-center">
            <Spinner />
            <div className="mt-3 text-[18px] font-black">Checking ticket…</div>
            <div className="mt-1 font-mono text-[15px] text-white/85">{state.ticket}</div>
            {state.trouble && (
              <>
                <div className="mt-3 max-w-xs rounded-lg bg-amber-500/25 px-3 py-1.5 text-[14px] font-semibold text-amber-100">{state.trouble}</div>
                <button className="mt-3 rounded-full bg-white/15 px-5 py-2 text-[14px] font-semibold" onClick={onDismiss}>
                  Cancel
                </button>
              </>
            )}
          </div>
        )}
        {state.kind === "bad" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/80 p-5 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-3xl font-black">✕</div>
            <div className="mt-3 text-[22px] font-black">{state.title}</div>
            {state.ticket && <div className="mt-0.5 font-mono text-[15px] text-white/85">{state.ticket}</div>}
            <div className="mt-1.5 max-w-xs text-[14px] text-white/85">{state.text}</div>
            <button className="mt-4 rounded-full bg-white/15 px-5 py-2 text-[14px] font-semibold" onClick={onDismiss}>
              Scan again
            </button>
          </div>
        )}
        {state.kind === "looking" && (
          <button
            className="absolute right-2 top-2 rounded-full bg-black/60 px-3 py-1.5 text-[12px] text-white"
            onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
          >
            ⟲ Switch camera
          </button>
        )}
        {camErr && state.kind === "looking" && <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center text-[14px] text-white/85">{camErr}</div>}
      </div>
    </div>
  );
}

/** No QR code (or it won't scan): they read out their ticket ID, the registrar types it. */
function TicketEntry({ disabled, onTicket }: { disabled: boolean; onTicket: (ticket: string) => void }) {
  const [v, setV] = useState("");
  // the 8 letters and digits after TF26 (pasted with TF26 or dashes, or in lower case, all fine)
  const raw = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const chars = (raw.length > 8 && raw.startsWith("TF26") ? raw.slice(4) : raw).slice(0, 8);
  const shown = chars.length > 4 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : chars;
  const done = chars.length === 8;
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!done || disabled) return;
        onTicket(`TF26-${chars.slice(0, 4)}-${chars.slice(4)}`);
        setV("");
      }}
    >
      <div className="mb-1.5 text-[13px] text-white/70">No QR code? Type the ticket ID they read out</div>
      <div className="flex gap-2">
        <div className="flex h-12 flex-1 items-center rounded-[2px] border border-white/15 bg-white/[0.06] px-3 focus-within:border-gold">
          <span className="font-mono text-[18px] text-white/50">TF26-</span>
          <input
            className="w-full bg-transparent font-mono text-[18px] uppercase tracking-wider outline-none placeholder:text-white/25"
            placeholder="XXXX-XXXX"
            value={shown}
            onChange={(e) => setV(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
          />
        </div>
        <button className="btn-gold shrink-0 px-5 text-[14px]" disabled={!done || disabled}>
          Check
        </button>
      </div>
    </form>
  );
}

/** No ticket at all: find them by name or phone (a ticket ID typed here works too). */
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
        <input className={field} placeholder="Or search by name or phone" value={q} onChange={(e) => (setQ(e.target.value), setResults(null))} />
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
function Card({ look, session, place, busy, onCheckIn, onClose }: { look: Look; session: SessionId; place: string; busy: boolean; onCheckIn: (pick: { gender: string; top: string; bottom: string }) => void; onClose: () => void }) {
  const [gender, setGender] = useState("");
  const [top, setTop] = useState("");
  const [bottom, setBottom] = useState("");
  const p = look.person;
  const sessionName = (id?: string) => SESSIONS.find((x) => x.id === id)?.label ?? "";
  // their other sessions today
  const earlier = SESSIONS.filter((x) => x.id !== session && look.sessions?.[x.id]).map((x) => `${x.label} at ${time(look.sessions![x.id]!.at)}`);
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
  // at a breakout's door: only those who booked a place in it
  if (place !== "hall") {
    const booked = !p.lead && look.breakout?.id === place && look.breakout.booked;
    const other = look.breakout?.bookedFor && look.breakout.bookedFor !== place ? breakoutName(look.breakout.bookedFor) : "";
    return (
      <div className={`rounded-2xl border p-5 ${booked ? "border-white/15 bg-white/[0.04]" : "border-red-500/60 bg-red-950/40"}`}>
        {p.ticket && <div className="font-mono text-[12px] text-white/50">{p.ticket}</div>}
        <div className="mt-1 text-3xl font-black leading-tight">
          {p.firstName} {p.lastName}
        </div>
        {!booked ? (
          <div className="mt-4 rounded-lg bg-red-600/90 px-4 py-4 text-center">
            <div className="text-4xl font-black">✕</div>
            <div className="mt-1 text-xl font-black">Not booked for {breakoutName(place)}</div>
            <div className="mt-1 text-[15px] text-white/90">
              {p.lead ? "They never finished registering, so they have no breakout place." : other ? `Their place is in ${other}. Send them there.` : "They haven't booked a place in any breakout."}
            </div>
          </div>
        ) : look.checkedIn ? (
          <div className="mt-4 rounded-lg bg-amber-500/20 px-3 py-3 text-[15px] font-semibold text-amber-100">
            Already checked in to {breakoutName(place)} at {time(look.checkedIn.at)}
          </div>
        ) : (
          <div className="mt-3 rounded-lg bg-green-600/20 px-3 py-2 text-[15px] font-semibold text-green-200">✓ Booked a place in {breakoutName(place)}</div>
        )}
        {booked && !look.checkedIn ? (
          <>
            <button className="btn-gold mt-5 w-full py-4 text-[18px] font-black" disabled={busy} onClick={() => onCheckIn({ gender: "", top: "", bottom: "" })}>
              {busy ? "Checking in…" : `Check in to ${breakoutName(place)} ✓`}
            </button>
            <button className="mt-3 w-full py-2 text-[14px] text-white/60 hover:text-white" onClick={onClose}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn-gold mt-4 w-full py-3.5 text-[16px]" onClick={onClose}>
            Next person
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-5">
      <div className="font-mono text-[12px] text-white/50">{p.ticket}</div>
      <div className="mt-1 text-3xl font-black leading-tight">
        {p.firstName} {p.lastName}
      </div>
      <div className={`mt-3 rounded-lg px-3 py-2 text-[14px] ${status.cls}`}>{status.text}</div>
      {company && <div className="mt-2 text-[14px] text-white/75">Coming with {company}</div>}
      {earlier.length > 0 && <div className="mt-2 text-[14px] text-white/75">Checked in today already for {earlier.join(", ")}</div>}

      {look.checkedIn ? (
        <>
          <div className="mt-4 rounded-lg bg-amber-500/20 px-3 py-3 text-[15px] font-semibold text-amber-100">Already checked in for {sessionName(look.session ?? session)} at {time(look.checkedIn.at)}</div>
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
            {busy ? (p.lead ? "Registering…" : "Checking in…") : p.lead ? `Register & check in · ${sessionName(session)} ✓` : `Check in · ${sessionName(session)} ✓`}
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
