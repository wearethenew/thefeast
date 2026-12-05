"use client";

import { useEffect, useState } from "react";
import { useHall } from "../world/HallLive";

/** The words over the hall's main screen (/hall): the Feast's name and the latest names. */
export function HallScreen() {
  const { latest, ok } = useHall();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  return (
    <div className="pointer-events-none fixed inset-0 z-10 text-white">
      <div className="absolute left-8 top-6 drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]">
        <div className="text-[13px] tracking-[0.5em] text-white/80">THE FEAST 2026</div>
        <div className="gold-text text-5xl font-black tracking-tight">THE TORCH</div>
      </div>
      {latest.length > 0 && (
        <div className="absolute inset-x-0 bottom-6 flex justify-center px-8">
          <div className="flex max-w-full items-center gap-4 overflow-hidden rounded-full bg-black/55 px-6 py-3 backdrop-blur">
            <span className="shrink-0 text-[14px] font-bold uppercase tracking-[0.2em] text-gold">Welcome</span>
            {latest.map((n, i) => (
              <span key={`${n}-${i}`} className={`shrink-0 font-black ${i === 0 ? "text-2xl text-white" : "text-xl text-white/70"}`}>
                {n}
              </span>
            ))}
          </div>
        </div>
      )}
      {!ok && <div className="absolute bottom-3 right-4 text-[12px] text-white/50">Reconnecting…</div>}
      {!full && (
        <button
          className="pointer-events-auto absolute bottom-6 left-6 rounded-full bg-black/60 px-4 py-2 text-[13px] text-white/85"
          onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
        >
          ⛶ Full screen
        </button>
      )}
    </div>
  );
}
