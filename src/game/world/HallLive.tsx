"use client";

import { useFrame } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { create } from "zustand";
import { Character } from "../avatar/Character";
import { recolour } from "../avatar/clothes";
import { NameTag } from "../avatar/NameTag";
import { SIT_AVATARS } from "../crowd/CrowdBaker";
import { sitRate } from "../crowd/CrowdRenderer";
import { AVATARS } from "../data/avatars";
import { BOTTOMS, TOPS } from "../data/checkin";
import { COMPOUND, FOOT_Y, toWorld } from "./compound";
import { BEAM_LEVEL } from "./hallRig";
import { TO_SCREEN, hallCrowd, seatPath, seats, type FreeSeat } from "./Venue";

/**
 * The hall's main screen (/hall): everyone checked in at the door today walks in through the Main
 * Hall's doors, their first name over their head, male or female and in the colours the registrar
 * tapped, and sits down in the next free seat. Sat a while, they join the crowd (lighter to draw:
 * a full hall of people walking and sitting is thousands). Those who came in before the screen was
 * opened are in their seats already.
 */

type Arrival = { at: string; name: string; gender: string; top: string; bottom: string };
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
  sitting: number;
};

/** For the words on screen: the latest names. */
export const useHall = create<{ latest: string[]; ok: boolean }>(() => ({ latest: [], ok: true }));

/** At most this many walking (or just sat, name showing) at once; the rest wait their turn. */
const MAX_ACTIVE = 14;
/** Seconds sat, name showing, before joining the crowd. */
const SIT_SHOWN = 25;
const SPEED = 1.15;

const hex = (list: { id: string; hex: string }[], id: string) => list.find((s) => s.id === id)?.hex ?? "";

/** Someone who has a seated look baked for the crowd, of the right sex (either, when not given). */
function pickAvatar(gender: string, n: number) {
  const fit = SIT_AVATARS.filter((i) => !gender || AVATARS[i].sex === gender);
  return fit[n % fit.length];
}

let counter = 0;

export function HallLive() {
  const [people, setPeople] = useState<Person[]>([]);
  const active = useRef<Person[]>([]);
  const queue = useRef<Arrival[]>([]);
  const seen = useRef(new Set<string>());
  const first = useRef(true);
  const nextAt = useRef(0);
  const groups = useRef(new Map<string, THREE.Group | null>());

  const takeSeat = () => {
    const seat = seats.free.find((f) => !f.taken) ?? null;
    if (seat) seat.taken = true;
    // the hall full: someone in the crowd makes way
    return seat ?? hallCrowd.free();
  };
  /** Into the crowd, sitting in `seat`. */
  const toCrowd = (seat: FreeSeat, avatar: number) => {
    const w = toWorld(seat.x, seat.z);
    hallCrowd.add({ x: w.x, z: w.z, h: TO_SCREEN + COMPOUND.rotation, avatar, robe: 0, anim: "sit", phase: Math.random(), rate: sitRate(avatar) });
  };

  // the stage lights' beams turned well down: the people and their names come first
  useEffect(() => {
    BEAM_LEVEL.value = 0.3;
    return () => void (BEAM_LEVEL.value = 1);
  }, []);

  // today's arrivals, every 3 seconds
  useEffect(() => {
    let live = true;
    let timer = 0;
    const poll = async () => {
      try {
        const res = await fetch("/api/hall", { cache: "no-store" });
        const data = (await res.json()) as { ok: boolean; arrivals?: Arrival[] };
        if (!live) return;
        if (data.ok && data.arrivals) {
          const fresh = data.arrivals.filter((a) => !seen.current.has(`${a.at}|${a.name}`));
          for (const a of fresh) seen.current.add(`${a.at}|${a.name}`);
          if (first.current) {
            // already in before the screen opened: in their seats
            first.current = false;
            for (const a of fresh) {
              const seat = takeSeat();
              if (seat) toCrowd(seat, pickAvatar(a.gender, counter++));
            }
          } else queue.current.push(...fresh);
          useHall.setState({ latest: data.arrivals.slice(-6).reverse().map((a) => a.name), ok: true });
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
    // (real time: on a slow machine people still arrive at walking pace, in fewer steps)
    const dt = Math.min(rawDt, 0.2);
    const t = state.clock.elapsedTime;
    let changed = false;
    // a rush at the door: past a long wait, the earliest go straight to their seats
    while (queue.current.length > 40) {
      const a = queue.current.shift()!;
      const seat = takeSeat();
      if (seat) toCrowd(seat, pickAvatar(a.gender, counter++));
    }
    // the next one through the doors (closer together when more are waiting)
    if (queue.current.length && active.current.length < MAX_ACTIVE && t >= nextAt.current) {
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
        });
        changed = true;
      }
      nextAt.current = t + Math.max(0.9, 2.6 - queue.current.length * 0.15);
    }
    for (const p of [...active.current]) {
      if (p.sitting >= 0) {
        p.sitting += dt;
        if (p.sitting > SIT_SHOWN) {
          toCrowd(p.seat, p.avatar);
          active.current.splice(active.current.indexOf(p), 1);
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
      const g = groups.current.get(p.key);
      if (g) {
        g.position.set(p.x, FOOT_Y, p.z);
        g.rotation.y = p.h;
      }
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
          <group position-y={p.sitting >= 0 ? 1.45 : 1.9} scale={3.6}>
            <NameTag name={p.name} y={0.13} />
          </group>
        </group>
      ))}
    </>
  );
}
