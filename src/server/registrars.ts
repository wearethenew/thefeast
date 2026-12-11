import "server-only";
import { timingSafeEqual } from "node:crypto";
import { readRowsOrThrow } from "./sheets";

// Who may use /checkin: the registrars' PIN on the server (CHECKIN_PIN), and the codes in the
// main sheet's "Registrars" tab (columns: code, name, note). A code added there works within a
// few seconds, with no redeploy; delete its row (or clear its code) and it stops within a minute.
// The tab is read at most once a minute, and again (at most every 15 seconds) when someone types a
// code that isn't in the last read, so a new code works at once and wrong guesses cost no reads.

const TAB = "Registrars";
const FRESH = 60_000;
const RETRY = 15_000;

let mem: { codes: string[]; at: number } | null = null;
let reading: Promise<string[]> | null = null;

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function read(): Promise<string[]> {
  reading ??= (async () => {
    try {
      const rows = await readRowsOrThrow(TAB);
      const codes = rows.map((r) => String(r.code ?? "").trim()).filter((c) => c.length >= 6);
      mem = { codes, at: Date.now() };
      return codes;
    } catch (e) {
      // no tab yet, or Google busy: the last read (or none) for now
      console.error("[registrars] reading the tab", String(e).slice(0, 200));
      if (mem) mem.at = Date.now() - FRESH + RETRY;
      else mem = { codes: [], at: Date.now() - FRESH + RETRY };
      return mem.codes;
    } finally {
      reading = null;
    }
  })();
  return reading;
}

/** null: no way in is set up at all; otherwise whether this PIN / code lets a registrar in. */
export async function registrarOk(pin: string): Promise<boolean | null> {
  const got = pin.trim();
  const env = process.env.CHECKIN_PIN?.trim();
  if (env && same(got, env)) return true;
  if (!got) return env ? false : null;
  let codes = mem && Date.now() - mem.at < FRESH ? mem.codes : await read();
  if (codes.some((c) => same(got, c))) return true;
  // not in the last read: the tab again (a code just added), unless it was read moments ago
  if (mem && Date.now() - mem.at >= RETRY) codes = await read();
  if (codes.some((c) => same(got, c))) return true;
  return env || codes.length ? false : null;
}
