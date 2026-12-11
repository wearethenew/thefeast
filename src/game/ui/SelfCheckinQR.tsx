"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { DAY_NAMES, SCHEDULE, SESSIONS, clock, lagosNow, type FeastDay } from "../data/checkin";

// thefeast.wearethenew.org/self-checkin/qr: the QR code for the screens in the hall. It opens
// /self-checkin for one day (?day=sat), so a photo of it passed around doesn't work on another day.
// Today's by default (it changes over at midnight on its own); ?day=fri|sat|sun for a given day
// (to print ahead).

export default function SelfCheckinQR() {
  const [day, setDay] = useState<FeastDay | null>(() => {
    const d = new URLSearchParams(window.location.search).get("day");
    return d && d in DAY_NAMES ? (d as FeastDay) : lagosNow().day;
  });
  const fixed = new URLSearchParams(window.location.search).has("day");
  useEffect(() => {
    if (fixed) return;
    const t = setInterval(() => setDay(lagosNow().day), 60_000);
    return () => clearInterval(t);
  }, [fixed]);
  const url = `${window.location.origin}/self-checkin${day ? `?day=${day}` : ""}`;
  const [img, setImg] = useState("");
  useEffect(() => {
    QRCode.toDataURL(url, { width: 900, margin: 2, errorCorrectionLevel: "M", color: { dark: "#06134d", light: "#ffffff" } }).then(setImg);
  }, [url]);
  const label = (id: string) => SESSIONS.find((s) => s.id === id)?.label ?? id;

  return (
    <main className="fixed inset-0 flex flex-col items-center justify-center gap-6 overflow-hidden bg-royal-deep bg-[radial-gradient(ellipse_at_50%_0%,rgba(242,184,31,0.18),transparent_60%)] p-6 text-center text-white">
      <div>
        <div className="text-[13px] tracking-[0.5em] text-white/70">THE FEAST 2026 · THE TORCH</div>
        <div className="gold-text mt-2 text-5xl font-black tracking-tight sm:text-6xl">SELF CHECK-IN</div>
        {day && <div className="mt-2 text-xl font-semibold uppercase tracking-wider text-gold">{DAY_NAMES[day]}</div>}
      </div>
      {img && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt="QR code for self check-in" className="aspect-square w-[min(70vw,52vh)] rounded-xl" />
      )}
      <div className="text-lg text-white/85">Scan with your phone camera, enter your ticket ID, and you&apos;re checked in.</div>
      {day && (
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-1 text-[15px] text-white/65">
          {SCHEDULE[day].map((s) => (
            <span key={s.id}>
              {label(s.id)}
              {s.note ? ` · ${s.note}` : ""}: {clock(s.from)}
              {s.to < "24:00" ? `–${clock(s.to)}` : " onwards"}
            </span>
          ))}
        </div>
      )}
    </main>
  );
}
