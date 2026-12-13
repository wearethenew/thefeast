// The registrars' check-in at the door (/checkin). After the QR code, the registrar may tap who
// the person is and what they're wearing: all optional, for the avatar that walks into the hall on
// the main screen.

export type Swatch = { id: string; label: string; hex: string };

export const GENDERS = [
  { id: "m", label: "Male" },
  { id: "f", label: "Female" },
] as const;

/** Colour of the top they're wearing. */
export const TOPS: Swatch[] = [
  { id: "white", label: "White", hex: "#f4f4f2" },
  { id: "black", label: "Black", hex: "#1c1c1e" },
  { id: "red", label: "Red", hex: "#d23a3a" },
  { id: "blue", label: "Blue", hex: "#2f62d0" },
  { id: "green", label: "Green", hex: "#2f9a4f" },
  { id: "yellow", label: "Yellow", hex: "#f2c230" },
  { id: "purple", label: "Purple", hex: "#7b3fc4" },
  { id: "pink", label: "Pink", hex: "#ec8fb8" },
];

/** Colour of what they're wearing below (trousers, skirt). */
export const BOTTOMS: Swatch[] = [
  { id: "black", label: "Black", hex: "#1c1c1e" },
  { id: "blue", label: "Blue / jeans", hex: "#35548a" },
  { id: "white", label: "White", hex: "#f4f4f2" },
  { id: "grey", label: "Grey", hex: "#8a8d93" },
  { id: "brown", label: "Brown / khaki", hex: "#a9875a" },
];

/** "TF26-ABCD-EFGH" from whatever was scanned or typed, or null when it isn't a ticket ID. */
export const readTicket = (v: string) => {
  const m = v.toUpperCase().replace(/[^A-Z0-9]/g, "").match(/^TF26([A-Z0-9]{4})([A-Z0-9]{4})$/);
  return m ? `TF26-${m[1]}-${m[2]}` : null;
};

/**
 * The sessions of a Feast day. Someone is checked in once per session; the registrar's phone picks
 * the session by the timetable (SCHEDULE: only the day's own sessions), and the registrar can change it.
 */
export const SESSIONS = [
  { id: "morning", label: "Morning" },
  { id: "afternoon", label: "Afternoon" },
  { id: "evening", label: "Evening" },
] as const;
export type SessionId = (typeof SESSIONS)[number]["id"];
export const sessionNow = (): SessionId => {
  // a Feast day: the session on now (by the timetable), else the latest open for check-in, else the first
  const today = todaysSessions();
  if (today.day) return (today.sessions.find((s) => s.on) ?? [...today.sessions].reverse().find((s) => s.started) ?? today.sessions[0]).id;
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "morning" : h < 16 ? "afternoon" : "evening";
};
/** The session asked for, if it's one of today's (Friday and Sunday have no afternoon); else the one by the clock. */
export const sessionOf = (v: unknown): SessionId => todaysSessions().sessions.find((s) => s.id === v)?.id ?? sessionNow();

/** The Feast's timetable (Lagos time), day by day: each session's start and end ("24:00": no set end). */
export const SCHEDULE: Record<"fri" | "sat" | "sun", { id: SessionId; from: string; to: string; note?: string }[]> = {
  fri: [
    { id: "morning", from: "07:00", to: "12:30" },
    { id: "evening", from: "18:00", to: "21:00" },
  ],
  sat: [
    { id: "morning", from: "09:00", to: "13:00" },
    { id: "afternoon", from: "14:00", to: "15:30", note: "Breakouts" },
    { id: "evening", from: "16:30", to: "21:00" },
  ],
  sun: [
    { id: "morning", from: "09:00", to: "13:30" },
    { id: "evening", from: "16:00", to: "24:00" },
  ],
};
export const FEAST_DATES = { "2026-12-11": "fri", "2026-12-12": "sat", "2026-12-13": "sun" } as const;
export const DAY_NAMES = { fri: "Friday 11 Dec", sat: "Saturday 12 Dec", sun: "Sunday 13 Dec" } as const;
export type FeastDay = keyof typeof SCHEDULE;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Today in Lagos: its date and, during The Feast, which day it is. */
export function lagosNow(at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const date = `${v("year")}-${v("month")}-${v("day")}`;
  return { date, day: (FEAST_DATES as Record<string, FeastDay>)[date] ?? null, minutes: Number(v("hour")) * 60 + Number(v("minute")) };
}
/** "7:00am", "12:30pm". */
export const clock = (hhmm: string) => {
  const m = minutesOf(hhmm);
  if (m >= 24 * 60) return "late";
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
};

/** Self check-in opens this long (minutes) before each session starts. */
export const CHECKIN_EARLY = 120;

/**
 * Self check-in (/self-checkin): today's sessions (by the timetable), each open or not (from 2 hours
 * before it starts: CHECKIN_EARLY). Any that has opened today can be checked in to (a missed morning, in the evening); later ones can't yet,
 * and other days' never. Not a Feast day (trying it out): every session, started.
 */
export function todaysSessions(at = new Date()) {
  const now = lagosNow(at);
  const list: { id: SessionId; from: string; to: string; note?: string }[] = now.day ? SCHEDULE[now.day] : SESSIONS.map((s) => ({ id: s.id, from: "00:00", to: "24:00" }));
  return {
    day: now.day,
    sessions: list.map((s) => {
      const at = Math.max(0, minutesOf(s.from) - CHECKIN_EARLY);
      const opens = `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
      // "started": open for check-in (from 2 hours before the session starts)
      return { ...s, opens, started: now.minutes >= at, on: now.minutes >= minutesOf(s.from) && now.minutes < minutesOf(s.to) };
    }),
  };
}

/**
 * The session on now, or the next one, across the Feast's three days (for the hall's main screen):
 * its day, start and end (ms), and whether it's on. By the timetable, not the self check-in's grace
 * after the end. null once the Feast is over.
 */
export function sessionAt(at = Date.now()) {
  for (const [date, day] of Object.entries(FEAST_DATES) as [string, FeastDay][]) {
    for (const s of SCHEDULE[day]) {
      const startsAt = Date.parse(`${date}T${s.from}:00+01:00`);
      const endsAt = s.to >= "24:00" ? Date.parse(`${date}T00:00:00+01:00`) + 86_400_000 : Date.parse(`${date}T${s.to}:00+01:00`);
      if (at < endsAt) return { day, ...s, startsAt, endsAt, live: at >= startsAt };
    }
  }
  return null;
}
