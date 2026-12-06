import "server-only";
import { BREAKOUTS } from "@/game/data/breakouts";
import { SESSIONS } from "@/game/data/checkin";
import { DAYS } from "./days";
import { appendRow, ensureColumns, readRowsOrThrow, sheetsConfigured, updateCells } from "./sheets";

// Who's checked in, kept in the Google Sheet: the Attendance tab, made by the site the first time
// it's needed (no other tab is changed). One row per person (by ticket ID), one column per session
// of each day ("Fri 11 Dec · Morning", "Sat 12 Dec · Breakout: Serene"…); checking someone in puts
// the time (Lagos) in their row, under that session: a new row the first time they come.
//
// Reads: what's checked in is the last read of the tab, kept a few seconds (the door phones and the
// hall's screen all ask, and Google allows about a minute's worth of reads at once). Checking someone
// in reads the tab fresh first, so two phones can't check one person in twice, and finds their row.

type Row = Record<string, string>;
export type Day = { id: string; date: string; label: string; feast: boolean };
/** Where someone's checked in: a session of the day (morning…) or a breakout ("breakout-serene"). */
export type Place = string;

const TAB = "Attendance";
const BASE = ["ticket_id", "first_name", "last_name", "gender", "top", "bottom", "station"];
const placeName = (place: Place) =>
  place.startsWith("breakout-")
    ? `Breakout: ${BREAKOUTS.find((b) => `breakout-${b.id}` === place)?.name ?? place.slice(9)}`
    : (SESSIONS.find((s) => s.id === place)?.label ?? place);
/** The column of a day's session, as it's headed in the sheet. */
export const columnOf = (day: Pick<Day, "label">, place: Place) => `${day.label} · ${placeName(place)}`;
/** The Feast's columns, in order, made with the tab: each day's sessions, Saturday's breakouts. */
const FEAST_COLUMNS = DAYS.flatMap((d) => [
  ...SESSIONS.map((s) => columnOf({ label: d.date }, s.id)),
  ...(d.id === "sat" ? BREAKOUTS.map((b) => columnOf({ label: d.date }, `breakout-${b.id}`)) : []),
]);

/** Fresh enough to answer from: the hall's screen and lookups. */
const FRESH = 5000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slow = () => Object.assign(new Error("Couldn't reach the check-in list (Google Sheets). Try again in a moment."), { slow: true });

let mem: { rows: Row[]; at: number } | null = null;
let reading: Promise<Row[]> | null = null;
let readingSince = 0;

function readTab(): Promise<Row[]> {
  if (!sheetsConfigured()) return Promise.reject(new Error("Check-in needs the Google Sheet (GOOGLE_* settings)"));
  if (reading && Date.now() - readingSince > 12_000) reading = null;
  if (reading) return reading;
  readingSince = Date.now();
  const mine = (async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        await ensureColumns(TAB, [...BASE, ...FEAST_COLUMNS]);
        const rows = await readRowsOrThrow(TAB);
        mem = { rows, at: Date.now() };
        return rows;
      } catch (e) {
        console.error("[attendance] reading the tab", String(e).slice(0, 300));
        if (attempt === 0 && /: (429|5\d\d) /.test(String(e))) {
          await sleep(1200);
          continue;
        }
        throw slow();
      }
    }
  })().finally(() => {
    if (reading === mine) reading = null;
  });
  reading = mine;
  return mine;
}

async function rows(fresh = false) {
  if (!fresh && mem && Date.now() - mem.at < FRESH) return mem.rows;
  return readTab();
}

const same = (r: Row, ticket: string) => String(r.ticket_id ?? "").trim().toUpperCase() === ticket;

/** Everything in someone's row (rows of theirs merged, in case there are two): column → value. */
function merged(all: Row[], ticket: string): Row {
  const out: Row = {};
  for (const r of all) if (same(r, ticket)) for (const [k, v] of Object.entries(r)) if (v) out[k] = v;
  return out;
}

/** "09:42:13" (Lagos) as the moment it was on `day`. */
function momentOf(day: Day, cell: string) {
  const t = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(cell.trim());
  if (!t) return null;
  return new Date(`${day.date}T${t[1]}:${t[2]}:${t[3] ?? "00"}+01:00`).toISOString();
}
const lagosTime = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(d);

/** When someone was checked in to each place today (by `places`), or null. */
export async function checkedIn(day: Day, ticket: string, places: Place[], fresh = false): Promise<Record<Place, string | null>> {
  const mine = merged(await rows(fresh), ticket.toUpperCase());
  return Object.fromEntries(places.map((p) => [p, mine[columnOf(day, p)] ? momentOf(day, mine[columnOf(day, p)]) : null]));
}

type Who = { ticket: string; firstName: string; lastName: string };
type Picks = { gender: string; top: string; bottom: string; station: string };

/**
 * Checks someone in to `place` today: the time in their row, under that column (their row made
 * the first time). When they're in already: when, and nothing written.
 */
export async function markIn(day: Day, who: Who, place: Place, picks: Picks): Promise<{ at: string; already: boolean }> {
  const ticket = who.ticket.toUpperCase();
  const col = columnOf(day, place);
  const all = await rows(true);
  const before = merged(all, ticket)[col];
  if (before) return { at: momentOf(day, before) ?? new Date().toISOString(), already: true };

  const now = new Date();
  const time = lagosTime(now) + (picks.station ? ` · ${picks.station}` : "");
  const values: Row = { [col]: time };
  // the look they were checked in with (for the hall's screen), when the registrar tapped one
  for (const k of ["gender", "top", "bottom", "station"] as const) if (picks[k]) values[k] = picks[k];
  const headers = [...BASE, ...FEAST_COLUMNS, col];

  // their row, as just read (the sheet row: 1 is the headers)
  const i = all.findLastIndex((r) => same(r, ticket));
  const at = i >= 0 ? i + 2 : -1;
  try {
    if (at > 0) await updateCells(TAB, headers, at, values);
    else await appendRow(TAB, headers, { ticket_id: ticket, first_name: who.firstName, last_name: who.lastName, ...values });
  } catch (e) {
    console.error("[attendance] writing", String(e).slice(0, 300));
    throw slow();
  }
  // in what's remembered at once (this phone's next scan, and the hall's screen)
  if (mem) {
    const row = at > 0 ? mem.rows[at - 2] : undefined;
    if (row && same(row, ticket)) Object.assign(row, values);
    else mem.rows.push({ ticket_id: ticket, first_name: who.firstName, last_name: who.lastName, ...values });
  }
  return { at: now.toISOString(), already: false };
}

export type Arrival = { at: string; name: string; gender: string; top: string; bottom: string };

/** "Ada", from however the first name was typed (one word, capitalised, at most 16 letters). */
const firstName = (v: string) => {
  const w = v.trim().split(/\s+/)[0] ?? "";
  return (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).slice(0, 16);
};
const word = (v: string) => String(v ?? "").replace(/[^a-z]/g, "").slice(0, 12);

/** Everyone who's come into the main hall today (each session they're checked in to), in order. */
export async function arrivals(day: Day): Promise<Arrival[]> {
  const cols = SESSIONS.map((s) => columnOf(day, s.id));
  const out: Arrival[] = [];
  const seen = new Set<string>();
  for (const r of await rows()) {
    const t = String(r.ticket_id ?? "").trim().toUpperCase();
    for (const c of cols) {
      const at = r[c] ? momentOf(day, r[c]) : null;
      if (!at || seen.has(`${t}/${c}`)) continue;
      seen.add(`${t}/${c}`);
      out.push({ at, name: firstName(r.first_name ?? ""), gender: word(r.gender), top: word(r.top), bottom: word(r.bottom) });
    }
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
