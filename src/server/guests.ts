import "server-only";
import { rowsOfOrThrow } from "./storage";

// Everyone registered, for finding a ticket: at the door (/api/checkin), and when someone comes
// back for their torch or a breakout. The Google Sheet is the one source of truth: nothing is
// copied anywhere. Each server only remembers the last read of it for a minute (reading all of it
// takes a second or two, too slow for every scan at a door rush), reads it again in the
// background once that's old, and reads it fresh whenever a ticket isn't in what it remembers
// (someone who registered a minute ago, or a row just fixed in the sheet).
// A read that fails is never "not registered": it's a clear "try again". No time limits: a slow
// read is waited for.

type Reg = Record<string, unknown>;

/** How long a read of the sheet is used for, before it's read again (in the background). */
const FRESH = 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slow = () => Object.assign(new Error("Couldn't reach the guest list (Google Sheets). Try again in a moment."), { slow: true });

let mem: { rows: Reg[]; at: number } | null = null;
let reading: Promise<Reg[]> | null = null;
let readingSince = 0;

/** The sheet read now (one read at a time, however many scans ask), once more if Google's busy. */
function readSheet(): Promise<Reg[]> {
  // a read that's been going a long time is stuck (a server frozen halfway through it): a new one
  if (reading && Date.now() - readingSince > 12_000) reading = null;
  if (!reading) readingSince = Date.now();
  reading ??= (async () => {
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const rows = await rowsOfOrThrow("registrations");
          // (an empty answer from a sheet that has people in it is a hiccup, not everyone leaving)
          if (!rows.length && mem?.rows.length) return mem.rows;
          mem = { rows, at: Date.now() };
          return rows;
        } catch (e) {
          console.error("[guests] reading the sheet", String(e).slice(0, 300));
          // Google's limit on reads, or a hiccup on their side: once more, a moment later
          if (attempt === 0 && /: (429|5\d\d) /.test(String(e))) {
            await sleep(1200);
            continue;
          }
          throw slow();
        }
      }
    } finally {
      if (Date.now() - readingSince < 12_000) reading = null;
    }
  })();
  return reading;
}

/** Everyone registered: at once from the last read; from the sheet when there's none yet. */
export async function guests(): Promise<Reg[]> {
  if (!mem) return readSheet();
  if (Date.now() - mem.at > FRESH) readSheet().catch(() => {});
  return mem.rows;
}

/** Everyone registered, read from the sheet now (not the last read). */
export const guestsNow = () => readSheet();

/** Someone registered just now (at the door): in what this server remembers at once. */
export function addGuest(row: Reg) {
  mem?.rows.push(row);
}

const same = (r: Reg, ticket: string) => String(r.ticket_id ?? "").trim().toUpperCase() === ticket;

/**
 * The registration with this ticket ID (TF26-XXXX-XXXX), or null when the sheet truly has none.
 * Throws (a clear "try again") when the sheet can't be read, never a false "not found".
 */
export async function findGuest(ticket: string): Promise<Reg | null> {
  const t = ticket.toUpperCase();
  const known = [...(await guests())].reverse().find((r) => same(r, t));
  if (known) return known;
  // not in the last read: the sheet itself, now (unless it was read this very moment)
  if (mem && Date.now() - mem.at < 3000) return null;
  return [...(await readSheet())].reverse().find((r) => same(r, t)) ?? null;
}
