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
 * the session by the time in Lagos (before noon, before 4 pm, after), and the registrar can change it.
 */
export const SESSIONS = [
  { id: "morning", label: "Morning" },
  { id: "afternoon", label: "Afternoon" },
  { id: "evening", label: "Evening" },
] as const;
export type SessionId = (typeof SESSIONS)[number]["id"];
export const sessionNow = (): SessionId => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "morning" : h < 16 ? "afternoon" : "evening";
};
export const sessionOf = (v: unknown): SessionId => SESSIONS.find((s) => s.id === v)?.id ?? sessionNow();
