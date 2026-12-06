import "server-only";
import { DAYS } from "./days";

// The day at the door (/api/checkin) and on the hall's main screen (/api/hall). Who's checked in is
// kept in the Google Sheet's Attendance tab (see attendance.ts).

/** Today in Lagos: the Feast day (fri, sat, sun) or, on other days (trying it out), the date. */
export function today() {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const i = ["2026-12-11", "2026-12-12", "2026-12-13"].indexOf(date);
  return i >= 0
    ? { id: DAYS[i].id, date, label: DAYS[i].date, name: `${DAYS[i].name} ${DAYS[i].date.slice(4)}`, feast: true }
    : {
        id: date,
        date,
        label: date,
        name: `${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "long", day: "numeric", month: "short" }).format(new Date())} (not a Feast day: trying it out)`,
        feast: false,
      };
}
