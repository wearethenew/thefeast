"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { useGame } from "../store";
import { crowdFile, preloadAvatar, type AvatarHandle } from "../avatar/Avatar";
import { Character } from "../avatar/Character";
import { AVATARS } from "../data/avatars";
import { bakeSteps, simplifierReady, type Baked } from "./vat";
import { Q } from "../quality";

// Bakes every avatar's walk (torch in hand), sitting and standing poses for some, once, in the
// background while the opening film plays. Everyday clothes, no robes. Each Character is mounted out of sight, posed through its clip, baked, unmounted.

export type CrowdAnim = "walk" | "sit" | "idle" | "wave";
/** Everyone walks; a mix of casual and corporate people also sit, and some stand at the desks. */
export const WALK_AVATARS = AVATARS.map((_, i) => i);
/**
 * The order the walkers are built in: women and men in turn, so the first few are a mix. The film
 * starts once FIRST_WALKERS are in (the rest bake while it plays; until they're in, the crowd draws
 * a built person of the same sex in their place: see CrowdRenderer).
 */
const WALK_ORDER = (() => {
  const f = WALK_AVATARS.filter((i) => AVATARS[i].sex === "f");
  const m = WALK_AVATARS.filter((i) => AVATARS[i].sex === "m");
  return Array.from({ length: Math.max(f.length, m.length) }, (_, k) => [f[k], m[k]]).flat().filter((i) => i !== undefined);
})();
export const FIRST_WALKERS = 4;
export const SIT_AVATARS = [0, 3, 6, 8, 10, 12];
export const STANDING_AVATARS = [1, 4, 7, 11];
const ALL_JOBS = [
  ...WALK_ORDER.map((i) => ({ avatar: AVATARS[i], i, anim: "walk" as CrowdAnim })),
  ...SIT_AVATARS.map((i) => ({ avatar: AVATARS[i], i, anim: "sit" as CrowdAnim })),
  ...STANDING_AVATARS.flatMap((i) => (["idle", "wave"] as CrowdAnim[]).map((anim) => ({ avatar: AVATARS[i], i, anim }))),
];
// everyone in the hall is registered, so the seated hold their torches too
const TORCH: Record<CrowdAnim, boolean> = { walk: true, sit: true, idle: true, wave: false };
const models = new Map<string, Baked>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const modelKey = (avatar: number, anim: CrowdAnim) => `${avatar}:${anim}`;
export const getModel = (avatar: number, anim: CrowdAnim) => models.get(modelKey(avatar, anim));
/** Number of baked models; everything is ready at CROWD_MODELS. */
export const useCrowdProgress = () => useSyncExternalStore(subscribe, () => models.size, () => 0);
export const CROWD_MODELS = ALL_JOBS.length;
/** Walk and sit for every avatar: enough to draw the crowd (standing poses join when baked). */
export const CORE_MODELS = WALK_AVATARS.length + SIT_AVATARS.length;

/**
 * Once a texture is on the GPU the page's own copy of it (a decoded image, or the baked animation's
 * float array) is only kept in case it has to be sent again, which it never is: let it go. Phones
 * close a tab that holds on to all of them (hundreds of MB for the whole crowd). The picture is
 * the same; it's the copy in memory that goes.
 */
function dropPageCopy(t: THREE.Texture) {
  const img = t.image as { close?: () => void; data?: unknown; width: number; height: number } | null;
  if (!img || t.version === 0) return;
  // compressed: the data is its mip levels
  if ((t as THREE.CompressedTexture).isCompressedTexture) {
    (t as THREE.CompressedTexture).mipmaps = [];
    return;
  }
  // (anything that asks for its size later gets the size it had)
  const size = { width: img.width, height: img.height };
  if (typeof img.close === "function") img.close();
  else if (!("data" in img)) return;
  t.image = size;
}


/** The hall's main screen only ever seats people: their seated looks first. */
const DISPLAY_JOBS = [...ALL_JOBS.filter((j) => j.anim === "sit"), ...ALL_JOBS.filter((j) => j.anim !== "sit")];

export function CrowdBaker() {
  const [JOBS] = useState(() => (useGame.getState().display ? DISPLAY_JOBS : ALL_JOBS));
  const [job, setJob] = useState(0);
  const [ready, setReady] = useState(false);
  const root = useRef<THREE.Group>(null);
  const handle = useRef<AvatarHandle>(null);
  const settled = useRef(0);
  const running = useRef<Generator<void, Baked> | null>(null);
  // textures of baked people go up to the GPU one a frame, so the crowd's first frame doesn't stall
  const uploads = useRef<THREE.Texture[]>([]);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    simplifierReady().then(() => setReady(true));
  }, []);
  // the next person's model on its way while this one bakes (one ahead, never the whole cast)
  useEffect(() => {
    const next = JOBS[job + 1];
    if (next) preloadAvatar(crowdFile(next.avatar.file));
  }, [job, JOBS]);
  useFrame(() => {
    const next = uploads.current.shift();
    if (next) {
      gl.initTexture(next);
      dropPageCopy(next);
    }
    const J = JOBS[job];
    if (!J || !ready || !root.current || !handle.current) return;
    if (models.has(modelKey(J.i, J.anim))) return setJob(job + 1);
    // wait until the avatar is in (and, for torch-bearers, the torch is in hand)
    let robe = false;
    let flame = false;
    root.current.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) robe = true;
      if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.ShaderMaterial).isShaderMaterial) flame = true;
    });
    if (!robe || (TORCH[J.anim] && !flame)) return;
    if (!running.current) {
      if (++settled.current < 2) return;
      settled.current = 0;
      running.current = bakeSteps(root.current, handle.current, J.anim, J.anim === "walk" ? 24 : 18);
    }
    // a slice of each frame for baking: generous while the crowd isn't drawable yet (the jets are
    // a light scene, and the film waits on it), a few milliseconds once it is
    const t0 = performance.now();
    // (a phone gets smaller slices: its frames have less to spare)
    const budget = (models.size < CORE_MODELS ? 10 : 4) * (Q.lite ? 0.5 : 1);
    let r = running.current.next();
    while (!r.done && performance.now() - t0 < budget) r = running.current.next();
    if (!r.done) return;
    running.current = null;
    models.set(modelKey(J.i, J.anim), r.value);
    for (const part of r.value.parts) {
      const m = part.material as THREE.MeshStandardMaterial;
      for (const t of [m.map, m.normalMap]) if (t && !uploads.current.includes(t)) uploads.current.push(t);
    }
    // and the animation itself (big float textures): up now, not on the crowd's first frame
    uploads.current.push(r.value.pos, r.value.nrm);
    listeners.forEach((l) => l());
    setJob(job + 1);
  });
  const J = JOBS[job];
  if (!J) return null;
  return (
    <group ref={root} position={[0, -400, 0]} visible={false}>
      {/* its own boundary: a person still loading must never hide the scene that's on screen */}
      <Suspense fallback={null}>
        <Character key={job} ref={handle} avatarId={J.avatar.id} lite robe={false} anim={J.anim} torch={TORCH[J.anim] ? "lit" : "none"} torchLight={false} />
      </Suspense>
    </group>
  );
}
