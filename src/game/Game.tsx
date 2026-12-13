"use client";

import { useProgress } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, SMAA, Vignette } from "@react-three/postprocessing";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { unlock } from "./audio";
import { unmuteBillboard } from "./billboardAudio";
import { SongPlayer } from "./ui/SongPlayer";
import { BoothPanels } from "./ui/BoothPanels";
import { useSheetForms, useSmallScreen } from "./ui/useSmallScreen";
import { AvatarPicker } from "./ui/AvatarPicker";
import * as THREE from "three";
import { preloadAvatars, preloadClips } from "./avatar/Avatar";
import { WorldScene } from "./scenes/WorldScene";
import { CrowdBaker, FIRST_WALKERS, useCrowdProgress } from "./crowd/CrowdBaker";

const LOADING = "Bringing great joy to the city…";

/**
 * Phones and tablets draw a lighter frame (see quality.ts): the screen's own pixel density (no
 * supersampling), no shadow pass and no glow pass, each of which needs whole extra screens of
 * graphics memory and drawing every frame.
 */
const LITE = Q.lite;
import { HallScreen } from "./ui/HallScreen";
import { useGame } from "./store";
import { Q } from "./quality";
import { TitleUI } from "./ui/TitleUI";
import { VenueUI } from "./ui/VenueUI";

// Stages outside the main journey (creator, globe, flight, the ride) load only if someone goes there.
const Lab = lazy(() => import("./scenes/Lab").then((m) => ({ default: m.Lab })));
const CreatorScene = lazy(() => import("./scenes/CreatorScene").then((m) => ({ default: m.CreatorScene })));
const GlobeScene = lazy(() => import("./scenes/GlobeScene").then((m) => ({ default: m.GlobeScene })));
const CreatorUI = lazy(() => import("./ui/CreatorUI").then((m) => ({ default: m.CreatorUI })));
const OriginUI = lazy(() => import("./ui/OriginUI").then((m) => ({ default: m.OriginUI })));
const FlightUI = lazy(() => import("./ui/FlightUI").then((m) => ({ default: m.FlightUI })));
const DriveUI = lazy(() => import("./ui/DriveUI").then((m) => ({ default: m.DriveUI })));

// Dev aid: keep a short, readable list of runtime errors on window.__errs.
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  const w = window as unknown as { __errs?: string[]; __game?: typeof useGame };
  w.__game = useGame; // lets scripted playthroughs drive the store
  if (!w.__errs) {
    w.__errs = [];
    const push = (m: unknown) => w.__errs!.length < 50 && w.__errs!.push(String(m).slice(0, 400));
    window.addEventListener("error", (e) => push(e.message));
    const orig = console.error;
    console.error = (...a: unknown[]) => {
      push(a[0] instanceof Error ? a[0].message : a[0]);
      orig(...a);
    };
  }
}

/** The loading card (src/app/page.tsx draws the same card while this code is still downloading). */
function LoaderCard({ progress, label }: { progress: number; label: string }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center bg-royal-deep/90">
      <div className="text-xs tracking-[0.5em] text-white/70">THE FEAST 2026</div>
      <div className="gold-text mt-2 text-5xl font-black tracking-tight">THE TORCH</div>
      <div className="mt-8 h-1 w-56 overflow-hidden rounded-full bg-white/10">
        <div className="h-full bg-gradient-to-r from-flame to-gold transition-all" style={{ width: `${progress}%` }} />
      </div>
      <div className="mt-3 text-xs text-white/50">{label}</div>
      {/* while it loads: can't wait? register now (its own light page); registered already, a breakout session */}
      <div className={`pointer-events-auto mt-10 flex flex-col items-center gap-3 text-center ${useGame.getState().display ? "hidden" : ""}`}>
        <div className="text-[13px] text-white/75">Can&apos;t wait?</div>
        <a href="/register" className="btn-gold px-7 py-3 text-[14px]">
          Register now 🔥
        </a>
        <a href="/breakout" className="text-[12px] text-white/70 underline-offset-4 hover:text-white hover:underline">
          Registered already? Book your breakout session →
        </a>
      </div>
    </div>
  );
}

function Loader() {
  const { active, progress } = useProgress();
  const stage = useGame((s) => s.stage);
  const warm = useGame((s) => s.warm);
  // once a stage is on screen it stays there: things loading in the background (the crowd's
  // people during the opening film) never bring the loader back over it
  const [shown, setShown] = useState<string | null>(null);
  // One card, one bar, from the first moment to the film: the files, the city getting ready
  // (its shaders), and the crowd's walkers, each a share of the bar, which only ever moves on.
  // The film starts once all of it is in, so no second loader ever comes over it. (Never more
  // than a minute and a half on the crowd, though: a very slow phone gets the film anyway.)
  const crowd = useCrowdProgress();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setWaited(true), 90000);
    return () => clearTimeout(id);
  }, []);
  // (only the first few walkers: the rest bake while the film plays)
  const crowdShare = waited ? 1 : Math.min(1, crowd / FIRST_WALKERS);
  // once the city is ready its files are all in: whatever's still loading after that is the crowd's
  // next people, which never hold the film up
  const filesDone = !active || warm;
  const ready = stage !== "title" || (filesDone && warm && crowdShare >= 1);
  useEffect(() => {
    if (ready && stage === "title" && !useGame.getState().ready) useGame.getState().set({ ready: true });
    // the film's on: now the rest of the clips (sitting, waving…), in the background
    if (ready) preloadClips();
  }, [ready, stage]);
  const reached = useRef(4);
  const target = 4 + (filesDone ? 46 : (progress / 100) * 46) + (warm ? 15 : 0) + crowdShare * 35;
  reached.current = Math.max(reached.current, Math.min(100, target));
  // (the world's own stages also wait for their shaders to finish compiling: see WorldScene)
  const done = filesDone && (warm || (stage !== "title" && stage !== "venue")) && ready;
  useEffect(() => {
    if (done && shown !== stage) setShown(stage);
  }, [done, shown, stage]);
  if (done || shown === stage) return null;
  return <LoaderCard progress={reached.current} label={LOADING} />;
}

/** Pick a female or male avatar: over the opening film and while walking (not over a form, nor seated, nor while the usher talks to you). */
function PickAvatar() {
  const stage = useGame((s) => s.stage);
  const panel = useGame((s) => s.panel);
  const seated = useGame((s) => s.seated);
  const breakout = useGame((s) => s.breakout);
  const warm = useGame((s) => s.warm);
  const shot = useGame((s) => s.procShot?.id);
  const small = useSmallScreen();
  if ((stage !== "title" && stage !== "venue") || panel || seated || breakout || !warm) return null;
  // not over the film's flight and campus shots: only from the Fusion Centre on
  if (stage === "title" && shot !== "fusion") return null;
  // centred at the bottom, above the film's bar and the walking prompts; on a phone while walking,
  // bottom left (the arrow pad is on the right)
  const at =
    small && stage === "venue"
      ? "bottom-4 left-4"
      : stage === "title"
        ? small
          ? "bottom-[78px] left-1/2 -translate-x-1/2"
          : "bottom-[92px] left-1/2 -translate-x-1/2"
        : "bottom-[100px] left-1/2 -translate-x-1/2";
  return <AvatarPicker className={at} compact={small} />;
}

/** On phones a booth's form is a sheet over the whole screen (on bigger screens it's on the booth's board). */
function PhonePanel() {
  const small = useSheetForms();
  const panel = useGame((s) => s.panel);
  const stage = useGame((s) => s.stage);
  if (!small || !panel || (stage !== "title" && stage !== "venue")) return null;
  return (
    <div className="fixed inset-0 z-40">
      <BoothPanels />
    </div>
  );
}

/** Dev aid: expose the three.js state for scripted debugging. */
function DevExpose() {
  const three = useThree();
  if (process.env.NODE_ENV !== "production") (window as unknown as { __three?: unknown }).__three = three;
  return null;
}

function Scene() {
  const stage = useGame((s) => s.stage);
  switch (stage) {
    case "title":
      return <WorldScene />;
    case "create":
      return <CreatorScene />;
    case "origin":
    case "flight":
      return <GlobeScene />;
    case "drive":
    case "venue":
      return <WorldScene />;
  }
}

function Overlay() {
  const stage = useGame((s) => s.stage);
  const filmOn = useGame((s) => s.warm && s.ready && !s.waitingCrowd);
  switch (stage) {
    case "title":
      // (not under the loading card: only once the film itself starts)
      return filmOn ? <TitleUI /> : null;
    case "create":
      return <CreatorUI />;
    case "origin":
      return <OriginUI />;
    case "flight":
      return <FlightUI />;
    case "drive":
      return <DriveUI />;
    case "venue":
      return <VenueUI />;
  }
}

/** The hall screen's size in real pixels: { w, h }, or "fit" to fill the window. */
type WallPick = { w: number; h: number } | "fit";
const WALL_KEY = "hall:size";
/** The sizes offered in the hall screen's size picker (top-right corner, on hover). */
const WALL_SIZES: { w: number; h: number; label?: string }[] = [
  { w: 2560, h: 640, label: "LED wall (default)" },
  { w: 1920, h: 480 },
  { w: 3840, h: 960 },
  { w: 1920, h: 1080, label: "Full HD" },
  { w: 3840, h: 2160, label: "4K" },
  { w: 1280, h: 720, label: "HD" },
];
/**
 * The size the hall's screen is drawn at: from its address (?fit, or ?w=…&h=…), else the one picked
 * on this screen (kept on it), else the LED wall's 2560 × 640.
 */
function wallPick(): WallPick {
  const q = new URLSearchParams(window.location.search);
  if (q.has("fit")) return "fit";
  if (Number(q.get("w")) && Number(q.get("h"))) return { w: Number(q.get("w")), h: Number(q.get("h")) };
  try {
    const v = JSON.parse(localStorage.getItem(WALL_KEY) ?? "null");
    if (v === "fit" || (v && Number(v.w) >= 320 && Number(v.h) >= 120)) return v;
  } catch {
    /* nothing kept */
  }
  return { w: 2560, h: 640 };
}
/** In CSS pixels (real pixels ÷ the screen's pixel ratio), or null to fill the window. */
function wallSize(p: WallPick): { w: number; h: number } | null {
  if (p === "fit") return null;
  const dpr = window.devicePixelRatio || 1;
  return { w: p.w / dpr, h: p.h / dpr };
}

/**
 * The hall screen's size picker: nothing on screen until the mouse is over the top-right corner
 * (so the wall never shows it); there, the sizes, a size of your own, or fill the window. Kept on
 * this screen for next time.
 */
function WallSizer({ pick, setPick }: { pick: WallPick; setPick: (p: WallPick) => void }) {
  const [w, setW] = useState(pick === "fit" ? "" : String(pick.w));
  const [h, setH] = useState(pick === "fit" ? "" : String(pick.h));
  const choose = (p: WallPick) => {
    try {
      localStorage.setItem(WALL_KEY, JSON.stringify(p));
    } catch {
      /* this visit only */
    }
    setPick(p);
    if (p !== "fit") {
      setW(String(p.w));
      setH(String(p.h));
    }
  };
  const on = (p: WallPick) => (p === "fit" ? pick === "fit" : pick !== "fit" && pick.w === p.w && pick.h === p.h);
  const btn = (active: boolean) => `block w-full rounded px-2.5 py-1.5 text-left text-[13px] ${active ? "bg-[#f2b81f] font-semibold text-black" : "text-white/85 hover:bg-white/10"}`;
  return (
    <div className="group fixed right-0 top-0 z-[60] h-16 w-16 hover:h-auto hover:w-auto">
      <div className="invisible m-3 w-60 rounded-lg border border-white/15 bg-black/90 p-3 text-white opacity-0 shadow-2xl backdrop-blur transition group-hover:visible group-hover:opacity-100">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-white/60">Screen resolution</div>
        {WALL_SIZES.map((s) => (
          <button key={`${s.w}x${s.h}`} className={btn(on(s))} onClick={() => choose({ w: s.w, h: s.h })}>
            {s.w} × {s.h}
            {s.label ? <span className="ml-1.5 opacity-60">{s.label}</span> : null}
          </button>
        ))}
        <button className={btn(on("fit"))} onClick={() => choose("fit")}>
          Fill the window
        </button>
        <form
          className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const W = Math.round(Number(w));
            const H = Math.round(Number(h));
            if (W >= 320 && H >= 120 && W <= 8192 && H <= 8192) choose({ w: W, h: H });
          }}
        >
          <input className="w-[68px] rounded bg-white/10 px-2 py-1 text-[13px] outline-none" value={w} onChange={(e) => setW(e.target.value)} inputMode="numeric" aria-label="Width" placeholder="W" />
          <span className="text-white/50">×</span>
          <input className="w-[68px] rounded bg-white/10 px-2 py-1 text-[13px] outline-none" value={h} onChange={(e) => setH(e.target.value)} inputMode="numeric" aria-label="Height" placeholder="H" />
          <button className="rounded bg-white/15 px-2 py-1 text-[12px] font-semibold hover:bg-white/25">Set</button>
        </form>
        <div className="mt-1.5 text-[11px] text-white/45">Real pixels, kept on this screen.</div>
      </div>
    </div>
  );
}

export default function Game({ display = false }: { /** The hall's main screen (/hall). */ display?: boolean } = {}) {
  const [lost, setLost] = useState(false);
  // the hall's main screen: straight into the Main Hall, before anything is drawn
  const [shown] = useState(() => {
    if (display) {
      useGame.getState().set({ display: true });
      useGame.getState().debugJump("venue");
    }
    return true;
  });
  const lab = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("lab");
  // pinching (trackpad, ctrl+scroll, two fingers, Safari's gestures) zooms the 3D camera, never the
  // page: the labels and buttons on screen stay put
  useEffect(() => {
    const noPageZoom = (e: Event) => e.preventDefault();
    const wheel = (e: WheelEvent) => e.ctrlKey && e.preventDefault();
    const touch = (e: TouchEvent) => e.touches.length > 1 && e.preventDefault();
    window.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("touchmove", touch, { passive: false });
    for (const g of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(g, noPageZoom, { passive: false });
    return () => {
      window.removeEventListener("wheel", wheel);
      document.removeEventListener("touchmove", touch);
      for (const g of ["gesturestart", "gesturechange", "gestureend"]) document.removeEventListener(g, noPageZoom);
    };
  }, []);
  useEffect(() => {
    // audio may only start after a user gesture
    // the billboard's song is the only music: unmute it with the first tap
    const first = () => {
      unlock();
      unmuteBillboard();
    };
    window.addEventListener("pointerdown", first);
    window.addEventListener("keydown", first, { once: true });
    // arriving from a friend's invite: you'll ride with them, from the pickup they set
    const inv = new URLSearchParams(window.location.search).get("invite");
    if (inv) {
      try {
        const data = JSON.parse(atob(inv.replace(/-/g, "+").replace(/_/g, "/")));
        useGame.getState().set({
          invitedBy: data,
          player: { ...useGame.getState().player, name: data.friend ?? "" },
          origin: data.pickup ? { lat: data.pickup.lat, lon: data.pickup.lon, label: data.pickup.label.split(",")[0], detail: data.pickup.label } : null,
        });
      } catch {
        /* a broken link just starts the normal journey */
      }
    }
    // ?stage=drive etc. jumps straight to a stage (development / demos)
    const st = new URLSearchParams(window.location.search).get("stage");
    if (st) useGame.getState().debugJump(st as never);
  }, []);

  // the hall's main screen is 2560 × 640 (the LED wall): drawn at exactly that many screen pixels,
  // in the middle of the window (black round it). ?fit fills the window instead; ?w=…&h=… another
  // size; or the size picked in the top-right corner (on hover).
  const [pick, setPick] = useState<WallPick | null>(() => (display && typeof window !== "undefined" ? wallPick() : null));
  const wall = pick ? wallSize(pick) : null;

  return (
    <>
    {pick && <WallSizer pick={pick} setPick={setPick} />}
    <div
      className={wall ? "fixed left-1/2 top-1/2 select-none overflow-hidden shadow-[0_0_0_100vmax_#000]" : "fixed inset-0 select-none"}
      // (the transform also makes the box what the fixed overlays inside it fill, not the whole window)
      style={wall ? { width: wall.w, height: wall.h, transform: "translate(-50%, -50%)" } : undefined}
    >
      <Canvas
        shadows={!LITE}
        dpr={LITE ? 1 : [1, 1.5]}
        gl={{ antialias: false, toneMapping: THREE.NeutralToneMapping, outputColorSpace: THREE.SRGBColorSpace, powerPreference: "high-performance" }}
        camera={{ position: [0, 1.6, 4], fov: 40, near: 0.1, far: 30000 }}
        onCreated={({ gl }) => {
          // (once the 3D view and its context exist: the avatars' compressed images are read for it)
          preloadAvatars(useGame.getState().player.avatarId);
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            setLost(true);
          });
        }}
      >
        <Suspense fallback={null}>
          {lab ? <Lab /> : <Scene />}
          {/* real people for the crowds, baked in the background while the opening film plays */}
          <CrowdBaker />
          <DevExpose />
          {!LITE && (
            <EffectComposer multisampling={0}>
              <SMAA />
              <Bloom intensity={0.85} luminanceThreshold={0.9} luminanceSmoothing={0.2} mipmapBlur />
              <Vignette darkness={0.45} offset={0.35} />
            </EffectComposer>
          )}
        </Suspense>
      </Canvas>
      {!lab && shown && !display && (
        // above in-scene HTML (the LED wall), below the loader
        <div className="pointer-events-none fixed inset-0 z-10">
          <Overlay />
        </div>
      )}
      {display && <HallScreen />}
      {!lab && !display && <PhonePanel />}
      {!lab && !display && <PickAvatar />}
      {/* the soundtrack (unseen: its picture and buttons are on the road billboard) */}
      {!lab && !display && <SongPlayer />}
      <Loader />
      {lost && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-royal-deep/95 p-6 text-center">
          <div className="gold-text text-3xl font-black">The graphics took a breather</div>
          <p className="max-w-sm text-sm text-white/80">Your browser reset its 3D graphics. Reload to carry on from the start.</p>
          <button className="btn-gold px-7 py-3 text-xs" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      )}
    </div>
    </>
  );
}
