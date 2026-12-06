import "server-only";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getStore } from "@netlify/blobs";
import { DAYS } from "./days";

// The door check-ins (/api/checkin) and the hall's main screen (/api/hall). On Netlify, kept in
// Netlify Blobs: fast, and no Google quota at the door rush. In local development, files in .data.
//   <day>/<session>/<ticket>  who's checked in for that session today, and how (the registrar's
//                      optional picks)
//   feed/<day>/<…>     what the main screen shows of each: first name and look, nothing else. All of
//                      it is in the key itself, so the screen reads a day's arrivals with one listing.

export type Done = { at: string; gender: string; top: string; bottom: string; station: string };
export type Arrival = { at: string; name: string; gender: string; top: string; bottom: string };

/** Today in Lagos: the Feast day (fri, sat, sun) or, on other days (trying it out), the date. */
export function today() {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const i = ["2026-12-11", "2026-12-12", "2026-12-13"].indexOf(date);
  return i >= 0
    ? { id: DAYS[i].id, label: DAYS[i].date, name: `${DAYS[i].name} ${DAYS[i].date.slice(4)}`, feast: true }
    : { id: date, label: date, name: `${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "long", day: "numeric", month: "short" }).format(new Date())} (not a Feast day: trying it out)`, feast: false };
}

function blobs() {
  try {
    return getStore({ name: "checkins", consistency: "strong" });
  } catch {
    return null;
  }
}

const dataDir = path.join(process.cwd(), ".data");
const stateFile = path.join(dataDir, "checkins-state.json");
const feedFile = path.join(dataDir, "hall-feed.jsonl");

async function readLocal(): Promise<Record<string, Done>> {
  try {
    return JSON.parse(await readFile(stateFile, "utf8"));
  } catch {
    return {};
  }
}

export async function getDone(key: string): Promise<Done | null> {
  const store = blobs();
  if (store) return ((await store.get(key, { type: "json" })) as Done | null) ?? null;
  return (await readLocal())[key] ?? null;
}

export async function setDone(key: string, v: Done) {
  const store = blobs();
  if (store) return void (await store.setJSON(key, v));
  const all = await readLocal();
  all[key] = v;
  await mkdir(dataDir, { recursive: true });
  await writeFile(stateFile, JSON.stringify(all));
}

/**
 * Someone from the Facebook sign-ups registered at the door: their ticket, kept by their lead code
 * (so a second tap, on any registrar's phone, finds the same registration rather than a new one).
 */
export async function leadTicket(token: string): Promise<string | null> {
  const d = await getDone(`lead/${token}`);
  return d?.station || null;
}
export async function setLeadTicket(token: string, ticket: string) {
  await setDone(`lead/${token}`, { at: new Date().toISOString(), gender: "", top: "", bottom: "", station: ticket });
}

/** "Ada", from however the first name was typed (one word, capitalised, at most 16 letters). */
const firstName = (v: string) => {
  const w = v.trim().split(/\s+/)[0] ?? "";
  return (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).slice(0, 16);
};
const word = (v: string) => v.replace(/[^a-z]/g, "").slice(0, 12);

export async function addToFeed(day: string, a: Arrival) {
  const item = { at: a.at, name: firstName(a.name), gender: word(a.gender), top: word(a.top), bottom: word(a.bottom) };
  const store = blobs();
  if (store) {
    const key = `feed/${day}/${item.at}~${item.gender}~${item.top}~${item.bottom}~${encodeURIComponent(item.name)}~${randomUUID().slice(0, 6)}`;
    return void (await store.set(key, ""));
  }
  await mkdir(dataDir, { recursive: true });
  await appendFile(feedFile, JSON.stringify({ day, ...item }) + "\n");
}

/** Everyone who's arrived today, in order. */
export async function feed(day: string): Promise<Arrival[]> {
  const store = blobs();
  if (store) {
    const { blobs: list } = await store.list({ prefix: `feed/${day}/` });
    return list
      .map((b) => {
        const [at, gender, top, bottom, name] = b.key.slice(`feed/${day}/`.length).split("~");
        let n = "";
        try {
          n = decodeURIComponent(name ?? "");
        } catch {}
        return { at, name: n, gender, top, bottom };
      })
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }
  try {
    return (await readFile(feedFile, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((r) => r.day === day)
      .map(({ at, name, gender, top, bottom }) => ({ at, name, gender, top, bottom }));
  } catch {
    return [];
  }
}
