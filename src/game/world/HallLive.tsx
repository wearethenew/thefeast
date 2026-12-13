"use client";

import { useFrame } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { create } from "zustand";
import { preloadAvatar } from "../avatar/Avatar";
import { Character } from "../avatar/Character";
import { recolour } from "../avatar/clothes";
import { NameTag } from "../avatar/NameTag";
import { SIT_AVATARS } from "../crowd/CrowdBaker";
import { sitRate } from "../crowd/CrowdRenderer";
import { AVATARS } from "../data/avatars";
import { BOTTOMS, TOPS } from "../data/checkin";
import { COMPOUND, FOOT_Y, toWorld } from "./compound";
import { BEAM_LEVEL } from "./hallRig";
import { TO_SCREEN, displayView, hallCrowd, hallWatch, seatPath, seats, type FreeSeat } from "./Venue";

/**
 * The hall's main screen (/hall): everyone checked in at the door today walks in through the Main
 * Hall's doors, their first name over their head, male or female and in the colours the registrar
 * tapped, and sits down. Timed to match the real thing: they come through the doors on screen
 * about when they come through the real ones (DOOR_DELAY after their check-in), one at a time,
 * far enough apart that every name can be read, and each to a seat away from the others whose
 * names are showing. Nobody vanishes: they're only shown once they're loaded, they walk all the
 * way to their seat, and stay sat there in their own colours.
 */

type Arrival = { at: string; name: string; gender: string; top: string; bottom: string };
type Waiting = Arrival & { due: number };
type Person = {
  key: string;
  name: string;
  avatar: number;
  top: string;
  bottom: string;
  seat: FreeSeat;
  path: [number, number][];
  seg: number;
  x: number;
  z: number;
  h: number;
  /** Seconds sat, or −1 while walking. */
  sitting: number;
  /** Their look has loaded: shown, and walking. */
  ready: boolean;
  /** Seconds waited for their look to load. */
  waited: number;
  tag: boolean;
};

/** For the words on screen: the latest names through the doors. */
export const useHall = create<{ latest: string[]; ok: boolean }>(() => ({ latest: [], ok: true }));

const param = (name: string, def: number, min: number, max: number) => {
  if (typeof window === "undefined") return def;
  const q = new URLSearchParams(window.location.search);
  const v = Number(q.get(name));
  return q.has(name) && Number.isFinite(v) ? THREE.MathUtils.clamp(v, min, max) : def;
};
/** Seconds from the check-in desk to the hall's doors (/hall?delay=…). */
const DOOR_DELAY = param("delay", 20, 0, 600);
/** Seconds between two people coming through the doors: far enough apart to read both names. */
const GAP = 6;
/** …a little closer when many are waiting (still apart). */
const GAP_BUSY = 4;
/** Past this late (a long queue at the doors), they're in their seat already. */
const TOO_LATE = 4 * 60_000;
/** Seconds sat with their name showing. */
const SIT_SHOWN = 20;
/** How many sit in their own colours; past that, the earliest join the crowd (names long gone). */
const KEEP_SEATED = 30;
/** Seconds to wait for someone's look to load before they walk in anyway. */
const READY_WAIT = 12;
const SPEED = 1.15;

const hex = (list: { id: string; hex: string }[], id: string) => list.find((s) => s.id === id)?.hex ?? "";

/** Someone who has a seated look baked for the crowd, of the right sex (either, when not given). */
function pickAvatar(gender: string, n: number) {
  const fit = SIT_AVATARS.filter((i) => !gender || AVATARS[i].sex === gender);
  return fit[n % fit.length];
}

let counter = 0;
/** The drone along its glide: a seat has to be in the picture from all of these. */
let views: ReturnType<typeof displayView>[] | null = null;
const probe = new THREE.PerspectiveCamera();

export function HallLive() {
  const [people, setPeople] = useState<Person[]>([]);
  const active = useRef<Person[]>([]);
  const queue = useRef<Waiting[]>([]);
  const seen = useRef(new Set<string>());
  const first = useRef(true);
  const nextAt = useRef(0);
  /** Walking time (seconds): the gaps between people are in it, so a slow frame never bunches them up. */
  const clock = useRef(0);
  const groups = useRef(new Map<string, THREE.Group | null>());

  const camera = useRef<THREE.Camera | null>(null);
  /**
   * Would someone walking to seat f, and sat in it, be well inside the picture all the way (not
   * off its edges, nor right under the drone)?
   */
  const inView = (f: FreeSeat) => {
    const cam = camera.current as THREE.PerspectiveCamera | null;
    if (!cam) return true;
    const pts = [...seatPath(f).slice(1), [f.x, f.z] as [number, number]].map(([x, z]) => toWorld(x, z).setY(1.5));
    views ??= [-1, -0.5, 0, 0.5, 1].map(displayView);
    for (const view of views) {
      probe.fov = cam.fov;
      probe.aspect = cam.aspect;
      probe.updateProjectionMatrix();
      probe.position.copy(view.pos);
      probe.lookAt(view.look);
      probe.rotateX(-hallWatch.pitch);
      probe.updateMatrixWorld();
      for (const v of pts) {
        if (v.distanceTo(view.pos) < 7) return false;
        const n = v.clone().project(probe);
        if (Math.abs(n.x) > 0.75 || n.y < hallWatch.floor + 0.05 || n.y > 0.7) return false;
      }
    }
    return true;
  };
  /**
   * A free seat well inside the picture, as far as can be from those whose names are showing (so
   * names don't overlap).
   */
  const takeSeat = (shown = true) => {
    const showing = active.current.filter((p) => p.tag).map((p) => p.seat);
    const free = seats.free.filter((f) => !f.taken);
    const seen = shown ? free.filter(inView) : [];
    // (those already in, not shown walking: the seats out of the picture first, saving the rest)
    const away = shown ? [] : free.filter((f) => !inView(f));
    let best: FreeSeat | null = null;
    let bestD = -1;
    for (const f of seen.length ? seen : away.length ? away : free) {
      let d = Infinity;
      for (const s of showing) d = Math.min(d, Math.hypot(f.x - s.x, f.z - s.z));
      // (nobody showing: the first free one, nearest the centre aisle)
      if (!showing.length) {
        best = f;
        break;
      }
      if (d > bestD + 0.01) {
        best = f;
        bestD = d;
      }
    }
    if (best && (seen.length || !shown)) {
      best.taken = true;
      return best;
    }
    // no free seat left in the picture: someone in the crowd there makes way (and if none, any
    // free seat, then anyone's)
    const made = shown ? hallCrowd.free(inView) : null;
    if (made) return made;
    if (best) best.taken = true;
    return best ?? hallCrowd.free();
  };
  /** Into the crowd, sitting in `seat`. */
  const toCrowd = (seat: FreeSeat, avatar: number) => {
    const w = toWorld(seat.x, seat.z);
    hallCrowd.add({ x: w.x, z: w.z, h: TO_SCREEN + COMPOUND.rotation, avatar, robe: 0, anim: "sit", phase: Math.random(), rate: sitRate(avatar) });
  };

  // everyone's look loaded from the start: ready when they come through the doors
  useEffect(() => {
    for (const i of SIT_AVATARS) preloadAvatar(AVATARS[i].file);
  }, []);

  // the stage lights' beams turned well down: the people and their names come first
  useEffect(() => {
    BEAM_LEVEL.value = 0.3;
    return () => {
      BEAM_LEVEL.value = 1;
      hallWatch.points = [];
    };
  }, []);

  // today's arrivals, every 3 seconds
  useEffect(() => {
    let live = true;
    let timer = 0;
    const poll = async () => {
      try {
        const res = await fetch("/api/hall", { cache: "no-store" });
        const data = (await res.json()) as { ok: boolean; now?: string; arrivals?: Arrival[] };
        if (!live) return;
        if (data.ok && data.arrivals) {
          // (the server's clock, not this computer's: the check-in times are the server's)
          const skew = data.now ? Date.parse(data.now) - Date.now() : 0;
          const now = Date.now();
          const fresh = data.arrivals.filter((a) => !seen.current.has(`${a.at}|${a.name}`));
          for (const a of fresh) {
            seen.current.add(`${a.at}|${a.name}`);
            const at = Date.parse(a.at);
            const due = Number.isFinite(at) ? at - (Number.isFinite(skew) ? skew : 0) + DOOR_DELAY * 1000 : now;
            // in well before the screen opened: in their seats already
            if (first.current && due < now - 30_000) {
              const seat = takeSeat(false);
              if (seat) toCrowd(seat, pickAvatar(a.gender, counter++));
            } else queue.current.push({ ...a, due });
          }
          if (first.current) {
            first.current = false;
            const inside = data.arrivals.filter((a) => !queue.current.some((w) => w.at === a.at && w.name === a.name));
            useHall.setState({ latest: inside.slice(-6).reverse().map((a) => a.name) });
          }
          queue.current.sort((a, b) => a.due - b.due);
          useHall.setState({ ok: true });
        } else useHall.setState({ ok: false });
      } catch {
        if (live) useHall.setState({ ok: false });
      }
      if (live) timer = window.setTimeout(poll, 3000);
    };
    // (a moment for the hall's crowd to be set up first)
    timer = window.setTimeout(poll, 1500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);

  const sync = useCallback(() => setPeople([...active.current]), []);

  useFrame((state, rawDt) => {
    camera.current = state.camera;
    // (real time: on a slow machine people still arrive at walking pace, in fewer steps)
    const dt = Math.min(rawDt, 0.2);
    const now = Date.now();
    clock.current += dt;
    const t = clock.current;
    let changed = false;
    // a long queue at the doors: the very late are in their seats already
    while (queue.current.length && now - queue.current[0].due > TOO_LATE) {
      const a = queue.current.shift()!;
      const seat = takeSeat(false);
      if (seat) toCrowd(seat, pickAvatar(a.gender, counter++));
    }
    // the next one through the doors: once they'd reach them, and one at a time
    const walking = active.current.filter((p) => p.sitting < 0);
    const doorClear = walking.every((p) => p.ready || p.waited > READY_WAIT);
    if (queue.current.length && queue.current[0].due <= now && t >= nextAt.current && doorClear) {
      const a = queue.current.shift()!;
      const seat = takeSeat();
      if (seat) {
        const path = seatPath(seat);
        const [x0, z0] = path[0];
        active.current.push({
          key: `${a.at}|${a.name}|${counter}`,
          name: a.name || "Friend",
          avatar: pickAvatar(a.gender, counter++),
          top: hex(TOPS, a.top),
          bottom: hex(BOTTOMS, a.bottom),
          seat,
          path,
          // from the doorway itself, a step out in the lobby
          seg: 0,
          x: x0 + 1.2,
          z: z0,
          h: 0,
          sitting: -1,
          ready: false,
          waited: 0,
          tag: true,
        });
        changed = true;
      }
      const overdue = queue.current.filter((w) => w.due <= now).length;
      nextAt.current = t + (overdue > 4 ? GAP_BUSY : GAP);
    }
    for (const p of [...active.current]) {
      const g = groups.current.get(p.key);
      if (!p.ready) {
        // not walking in until they've loaded (a name with nobody under it, or someone popping
        // up halfway in, isn't someone coming in)
        p.waited += dt;
        if (g?.getObjectByProperty("isSkinnedMesh", true) || p.waited > READY_WAIT) {
          p.ready = true;
          if (g) g.visible = true;
          useHall.setState((s) => ({ latest: [p.name, ...s.latest].slice(0, 6) }));
          // (the gap to the next one counts from when this one's really through the doors)
          nextAt.current = Math.max(nextAt.current, t + GAP_BUSY);
        }
        continue;
      }
      if (p.sitting >= 0) {
        p.sitting += dt;
        if (p.tag && p.sitting > SIT_SHOWN) {
          p.tag = false;
          changed = true;
        }
        continue;
      }
      const [tx, tz] = p.path[p.seg];
      const dx = tx - p.x, dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      const go = SPEED * dt;
      if (d <= go) {
        p.x = tx;
        p.z = tz;
        if (++p.seg >= p.path.length) {
          p.sitting = 0;
          p.h = TO_SCREEN;
          changed = true;
        }
      } else {
        p.x += (dx / d) * go;
        p.z += (dz / d) * go;
        const want = Math.atan2(dx, dz);
        p.h += Math.atan2(Math.sin(want - p.h), Math.cos(want - p.h)) * Math.min(1, dt * 8);
      }
      if (g) {
        g.position.set(p.x, FOOT_Y, p.z);
        g.rotation.y = p.h;
      }
    }
    // only so many drawn in full: the earliest sat (their names long gone) join the crowd, in the
    // same seat and the same sitting look
    const sat = active.current.filter((p) => p.sitting >= 0 && !p.tag);
    for (const p of sat.slice(0, Math.max(0, sat.length - KEEP_SEATED))) {
      toCrowd(p.seat, p.avatar);
      active.current.splice(active.current.indexOf(p), 1);
      changed = true;
    }
    // for the drone: everyone coming in, and sat with their name showing, kept in the picture
    // (feet to name)
    hallWatch.points = [];
    for (const p of active.current) {
      if (!p.ready || !p.tag) continue;
      const g = groups.current.get(p.key);
      if (!g) continue;
      const feet = g.getWorldPosition(new THREE.Vector3());
      hallWatch.points.push(feet, feet.clone().setY(feet.y + (p.sitting >= 0 ? 2.4 : 2.8)));
    }
    if (changed) sync();
  });

  return (
    <>
      {people.map((p) => (
        <group
          key={p.key}
          ref={(g) => {
            groups.current.set(p.key, g);
            if (g) {
              g.position.set(p.x, FOOT_Y, p.z);
              g.rotation.y = p.h;
              g.visible = p.ready;
            } else groups.current.delete(p.key);
          }}
        >
          <Suspense fallback={null}>
            <Character
              avatarId={AVATARS[p.avatar].id}
              robe={false}
              anim={p.sitting >= 0 ? "sit" : "walk"}
              torch="lit"
              torchLight={false}
              timeScale={p.sitting >= 0 ? 1 : 1.3}
              onDressed={(rig) => recolour(rig, p.top, p.bottom)}
            />
          </Suspense>
          {/* big enough to read from the back of the hall, where the camera is */}
          {p.tag && (
            <group position-y={p.sitting >= 0 ? 1.45 : 1.9} scale={3.6}>
              <NameTag name={p.name} y={0.13} />
            </group>
          )}
        </group>
      ))}
    </>
  );
}
