"use client";

import { useEffect } from "react";

// On every page (/2027 and /checkin too): an older visit kept someone's email, phone and full
// name with their torch on this phone. Only what's on the pass stays (ticket, referral ID, QR,
// first name, days); the rest is removed the first time any page of the site opens.
const KEYS = ["code", "firstName", "at", "ticket", "qr", "days", "online"];

export function ForgetContact() {
  useEffect(() => {
    try {
      const raw = localStorage.getItem("torch:registration");
      if (!raw) return;
      const r = JSON.parse(raw) as Record<string, unknown>;
      if (!Object.keys(r).some((k) => !KEYS.includes(k))) return;
      localStorage.setItem("torch:registration", JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => KEYS.includes(k)))));
    } catch {
      /* storage unavailable or unreadable: nothing to clean */
    }
  }, []);
  return null;
}
