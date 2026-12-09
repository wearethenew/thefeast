"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The opening of /2027: closed blue velvet curtains, "The table is set…", a tap to enter. Then two
// drums at the bottom corners beat (no sound), the curtains shiver on each hit, "ARE YOU READY?"
// lands on the last ones, and the curtains draw open like cloth: each fold gathers towards the side,
// the middle ones first, swaying as they go. Plain CSS (smooth on any phone, nothing to download);
// the form is already there behind the curtains. Skip at any time; once seen (this visit), only a
// quick draw; a gentle fade for those who ask for less motion.

type Phase = "gate" | "drums" | "ready" | "open" | "gone";

/** When each drum lands (seconds after the tap), and which: left, right or both (the last). */
const HITS: [number, "l" | "r" | "both"][] = [
  [0, "l"],
  [0.62, "r"],
  [1.24, "l"],
  [1.55, "r"],
  [1.86, "l"],
  [2.08, "r"],
  [2.28, "l"],
  [2.44, "r"],
  [2.58, "l"],
  [2.7, "r"],
  [2.8, "l"],
  [3.1, "both"],
];
/** "ARE YOU READY?" lands with this hit; the curtains open after the last. */
const READY_AT = 2.58;
const OPEN_AT = 3.35;
const SEEN_KEY = "feast27-intro-seen";
/** Folds in each curtain. */
const FOLDS = 9;
/** How long the curtains take to draw (ms). */
const DRAW = 1500;

// velvet: a fine grain over the folds (an SVG noise tile, a few hundred bytes)
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.35 0'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)'/%3E%3C/svg%3E\")";
// one fold: lit on its crest, deep in its valleys; darker at the top and the hem
const FOLD = `${GRAIN}, linear-gradient(180deg, rgba(0,0,0,0.55), transparent 18%, transparent 80%, rgba(0,0,0,0.6)), linear-gradient(90deg, #020820 0%, #0a2276 22%, #2147c9 46%, #3a62e6 52%, #14318f 72%, #020820 100%)`;

/** One curtain: folds that gather towards its side (`side`) as it opens. */
function Curtain({ side, open, quick, hit }: { side: "left" | "right"; open: boolean; quick: boolean; hit: number }) {
  const draw = quick ? 700 : DRAW;
  const el = useRef<HTMLDivElement>(null);
  // a shiver on each drum hit
  useEffect(() => {
    if (!hit || open) return;
    el.current?.animate(
      [{ transform: "none" }, { transform: "translateY(4px) skewX(0.6deg)", offset: 0.3 }, { transform: "translateY(-1px) skewX(-0.3deg)", offset: 0.65 }, { transform: "none" }],
      { duration: 260, easing: "ease-out" },
    );
  }, [hit, open]);
  // the hem swings as the cloth is pulled, and settles
  useEffect(() => {
    if (!open) return;
    const k = side === "left" ? -1 : 1;
    el.current?.animate(
      [{ transform: "none" }, { transform: `skewX(${4 * k}deg)`, offset: 0.35 }, { transform: `skewX(${-1.5 * k}deg)`, offset: 0.7 }, { transform: "none" }],
      { duration: draw, easing: "ease-in-out" },
    );
  }, [open, side, draw]);
  return (
    <div ref={el} className={`absolute inset-y-0 flex w-1/2 ${side === "left" ? "left-0 origin-top-left" : "right-0 flex-row-reverse origin-top-right"}`}>
      {Array.from({ length: FOLDS }, (_, i) => {
        // i = 0 at the side the curtain gathers to; the folds by the middle move first
        const fromMiddle = FOLDS - 1 - i;
        return (
          <div
            key={i}
            className="h-full shrink-0"
            style={{
              width: open ? "1.6%" : `${100 / FOLDS}%`,
              background: FOLD,
              backgroundSize: "120px 120px, 100% 100%, 100% 100%",
              transition: `width ${draw * 0.8}ms cubic-bezier(0.65,0,0.25,1) ${fromMiddle * (draw * 0.025)}ms`,
              // folds bunched up catch less light
              filter: open ? "brightness(0.7)" : "none",
            }}
          />
        );
      })}
      {/* the leading edge (by the middle): a heavier, darker hem */}
      <div className={`absolute inset-y-0 w-3 ${side === "left" ? "right-0" : "left-0"} bg-gradient-to-r from-black/60 via-transparent to-black/60`} style={{ opacity: open ? 0 : 1, transition: "opacity 400ms" }} />
    </div>
  );
}

/** A drum at a bottom corner, beating with the hits for its side. */
function Drum({ side, hit }: { side: "l" | "r"; hit: number }) {
  return (
    <div className={`pointer-events-none absolute bottom-0 ${side === "l" ? "left-0 -translate-x-3" : "right-0 translate-x-3"} w-[34vw] max-w-[230px]`}>
      <div key={hit} className="relative origin-bottom" style={{ animation: hit ? "f27-thump 320ms cubic-bezier(0.2,0.9,0.3,1)" : undefined }}>
        {/* the ring of the beat, off the skin */}
        {hit > 0 && <div className="absolute left-1/2 top-[14%] h-[30%] w-[86%] -translate-x-1/2 rounded-[50%] border-2 border-blue-300/80" style={{ animation: "f27-ring 600ms ease-out forwards" }} />}
        <svg viewBox="0 0 200 190" className={`w-full drop-shadow-[0_0_24px_rgba(37,99,235,0.45)] ${side === "r" ? "-scale-x-100" : ""}`} aria-hidden>
          <defs>
            <linearGradient id={`wood-${side}`} x1="0" x2="1">
              <stop offset="0" stopColor="#2b1608" />
              <stop offset="0.35" stopColor="#7a4a22" />
              <stop offset="0.6" stopColor="#5a3417" />
              <stop offset="1" stopColor="#1e0f05" />
            </linearGradient>
            <radialGradient id={`skin-${side}`} cx="0.45" cy="0.4" r="0.7">
              <stop offset="0" stopColor="#f3e2c0" />
              <stop offset="1" stopColor="#b8976a" />
            </radialGradient>
          </defs>
          {/* body */}
          <path d="M28 52 C28 120 48 160 58 186 L142 186 C152 160 172 120 172 52 Z" fill={`url(#wood-${side})`} />
          {/* ropes */}
          {[40, 62, 84, 106, 128, 150].map((x, i) => (
            <path key={i} d={`M${x} 58 L${x + (i % 2 ? -16 : 16)} 180`} stroke="#d9c39a" strokeOpacity="0.55" strokeWidth="2" />
          ))}
          {/* bands */}
          <path d="M30 70 Q100 86 170 70" stroke="#1d4ed8" strokeWidth="6" fill="none" />
          <path d="M50 150 Q100 162 150 150" stroke="#1d4ed8" strokeWidth="5" fill="none" />
          {/* rim and skin */}
          <ellipse cx="100" cy="52" rx="74" ry="20" fill="#2b1608" />
          <ellipse cx="100" cy="50" rx="68" ry="16" fill={`url(#skin-${side})`} />
          {/* stick */}
          <g style={{ transformOrigin: "176px 6px", animation: hit ? "f27-stick 320ms ease-out" : undefined }}>
            <line x1="176" y1="6" x2="112" y2="44" stroke="#e7c48c" strokeWidth="7" strokeLinecap="round" />
            <circle cx="112" cy="44" r="7" fill="#f1d7a8" />
          </g>
        </svg>
      </div>
    </div>
  );
}

export default function Intro({ onOpen }: { onOpen: () => void }) {
  const [phase, setPhase] = useState<Phase>("gate");
  const [hits, setHits] = useState({ l: 0, r: 0, all: 0 });
  const [calm, setCalm] = useState(false);
  const [quick, setQuick] = useState(false);
  const timers = useRef<number[]>([]);
  const opened = useRef(false);

  const open = useCallback(
    (fast = false) => {
      if (opened.current) return;
      opened.current = true;
      timers.current.forEach(clearTimeout);
      timers.current = [];
      try {
        sessionStorage.setItem(SEEN_KEY, "1");
      } catch {}
      setQuick(fast);
      setPhase("open");
      onOpen();
      timers.current.push(window.setTimeout(() => setPhase("gone"), (fast ? 700 : DRAW) + 400));
    },
    [onOpen],
  );

  // seen already this visit, or less motion asked for: straight in
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let seen = false;
    try {
      seen = sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {}
    if (reduced) setCalm(true);
    if (reduced || seen) {
      const t = window.setTimeout(() => open(true), reduced ? 50 : 350);
      return () => clearTimeout(t);
    }
  }, [open]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const start = () => {
    if (phase !== "gate") return;
    setPhase("drums");
    HITS.forEach(([at, side]) =>
      timers.current.push(
        window.setTimeout(
          () => setHits((h) => ({ l: h.l + (side !== "r" ? 1 : 0), r: h.r + (side !== "l" ? 1 : 0), all: h.all + 1 })),
          at * 1000,
        ),
      ),
    );
    timers.current.push(window.setTimeout(() => setPhase("ready"), READY_AT * 1000));
    timers.current.push(window.setTimeout(() => open(), OPEN_AT * 1000));
  };

  if (phase === "gone") return null;
  const isOpen = phase === "open";
  const drumsOn = phase === "drums" || phase === "ready";

  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden ${isOpen ? "pointer-events-none" : ""}`}
      style={calm ? { opacity: isOpen ? 0 : 1, transition: "opacity 300ms" } : undefined}
      onClick={start}
    >
      <style>{`
        @keyframes f27-glow { 0% { opacity: .95 } 100% { opacity: .3 } }
        @keyframes f27-slam { 0% { opacity: 0; transform: scale(2.4); letter-spacing: .3em } 60% { opacity: 1; transform: scale(.96) } 100% { opacity: 1; transform: scale(1); letter-spacing: .02em } }
        @keyframes f27-pulse { 0%,100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(37,99,235,.6) } 50% { transform: scale(1.05); box-shadow: 0 0 0 14px rgba(37,99,235,0) } }
        @keyframes f27-in { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
        @keyframes f27-thump { 0% { transform: none } 25% { transform: scale(1.06, .93) } 100% { transform: none } }
        @keyframes f27-stick { 0% { transform: rotate(-18deg) } 35% { transform: rotate(6deg) } 100% { transform: rotate(0) } }
        @keyframes f27-ring { from { opacity: .9; transform: translateX(-50%) scale(.7) } to { opacity: 0; transform: translateX(-50%) scale(1.6) } }
        @keyframes f27-drums-in { from { transform: translateY(110%) } to { transform: none } }
      `}</style>

      {/* the stage light behind the curtains: pulses with each drum, floods out as they open */}
      <div
        key={`glow-${hits.all}`}
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_55%,rgba(90,150,255,0.6),rgba(10,30,140,0.3)_40%,transparent_70%)]"
        style={{ animation: hits.all && !isOpen ? "f27-glow 450ms ease-out forwards" : undefined, opacity: isOpen ? 0 : hits.all ? undefined : 0.25, transition: isOpen ? "opacity 1.2s" : undefined }}
      />

      {/* the curtains, and the pelmet across the top */}
      {!calm && (
        <>
          <Curtain side="left" open={isOpen} quick={quick} hit={hits.all} />
          <Curtain side="right" open={isOpen} quick={quick} hit={hits.all} />
        </>
      )}
      {calm && <div className="absolute inset-0" style={{ background: FOLD }} />}
      <div
        className="absolute inset-x-0 top-0 h-[7vh] min-h-10 shadow-[0_10px_30px_rgba(0,0,0,0.7)]"
        style={{ background: `${GRAIN}, linear-gradient(180deg, #0a2276, #03103f)`, transform: isOpen ? "translateY(-110%)" : "none", transition: `transform 900ms ${DRAW * 0.6}ms ease-in` }}
      />

      {/* the drums, up from the bottom corners once it starts */}
      {drumsOn && (
        <div className="absolute inset-x-0 bottom-0" style={{ animation: "f27-drums-in 450ms cubic-bezier(0.2,0.9,0.3,1.1) both" }}>
          <Drum side="l" hit={hits.l} />
          <Drum side="r" hit={hits.r} />
        </div>
      )}

      {/* the words on the curtains */}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-white" style={{ opacity: isOpen ? 0 : 1, transition: "opacity 250ms" }}>
        {phase === "ready" ? (
          <div className="text-5xl font-black leading-none drop-shadow-[0_4px_24px_rgba(0,0,0,0.8)] sm:text-7xl" style={{ animation: "f27-slam 420ms cubic-bezier(0.2,0.9,0.3,1.2) forwards" }}>
            ARE YOU
            <br />
            READY?
          </div>
        ) : (
          <>
            <div className="text-[11px] tracking-[0.5em] text-white/75" style={{ animation: "f27-in 900ms ease-out both" }}>
              THE FEAST 2027
            </div>
            <div className="mt-3 text-3xl font-black drop-shadow-[0_4px_20px_rgba(0,0,0,0.8)] sm:text-5xl" style={{ animation: "f27-in 900ms 300ms ease-out both" }}>
              The table is set…
            </div>
            {phase === "gate" && (
              <button
                className="mt-10 rounded-full bg-blue-700 px-7 py-3.5 text-[15px] font-bold uppercase tracking-wider text-white"
                style={{ animation: "f27-in 700ms 900ms ease-out both, f27-pulse 1.6s 1.6s ease-in-out infinite" }}
                onClick={(e) => (e.stopPropagation(), start())}
              >
                Tap to enter 🍽️
              </button>
            )}
          </>
        )}
      </div>

      {!isOpen && (
        <button
          className="absolute right-5 top-[calc(7vh+12px)] rounded-full bg-black/40 px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-white/70 backdrop-blur hover:text-white"
          onClick={(e) => (e.stopPropagation(), open(true))}
        >
          Skip
        </button>
      )}
    </div>
  );
}
