"use client";

import * as THREE from "three";
import type { AvatarRig } from "./Avatar";

// Recolouring an avatar's top and bottom (the hall's main screen: the colours the registrar tapped
// at the door). The clothes are painted into the body's one picture, with the skin, so which part
// is which comes from the skeleton: what moves with the chest and arms is the top, what moves with
// the hips and legs the bottom. Skin showing there (necks, bare arms) is left alone by its colour.

const TOP_BONES = /^Bip01_(Spine\d?|[LR]_Clavicle|[LR]_UpperArm|[LR]_Forearm)$/;
const BOTTOM_BONES = /^Bip01_(Pelvis|[LR]_Thigh|[LR]_Calf)$/;

/** Per vertex: how much it belongs to the top (x) and to the bottom (y). Worked out once per model. */
function zones(mesh: THREE.SkinnedMesh) {
  const geo = mesh.geometry;
  const have = geo.getAttribute("aZone");
  if (have) return;
  const idx = geo.getAttribute("skinIndex");
  const wt = geo.getAttribute("skinWeight");
  const bones = mesh.skeleton.bones;
  const top = bones.map((b) => TOP_BONES.test(b.name));
  const bottom = bones.map((b) => BOTTOM_BONES.test(b.name));
  const out = new Float32Array(idx.count * 2);
  for (let v = 0; v < idx.count; v++) {
    let t = 0, b = 0;
    for (let k = 0; k < 4; k++) {
      const i = idx.getComponent(v, k), w = wt.getComponent(v, k);
      if (top[i]) t += w;
      if (bottom[i]) b += w;
    }
    out[v * 2] = t;
    out[v * 2 + 1] = b;
  }
  geo.setAttribute("aZone", new THREE.BufferAttribute(out, 2));
}

/** Dress the avatar's body in `top` and `bottom` (hex colours; "" keeps their own). */
export function recolour(rig: AvatarRig, top: string, bottom: string) {
  if (!top && !bottom) return;
  for (const mesh of rig.meshes) {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (Array.isArray(mesh.material) || !/_body$/.test(mat.name)) continue;
    zones(mesh);
    const uTop = { value: new THREE.Color(top || "#ffffff") };
    const uBottom = { value: new THREE.Color(bottom || "#ffffff") };
    const uUse = { value: new THREE.Vector2(top ? 1 : 0, bottom ? 1 : 0) };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTop = uTop;
      shader.uniforms.uBottom = uBottom;
      shader.uniforms.uUse = uUse;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 aZone;\nvarying vec2 vZone;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvZone = aZone;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uTop;\nuniform vec3 uBottom;\nuniform vec2 uUse;\nvarying vec2 vZone;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          {
            vec3 c = diffuseColor.rgb;
            float hi = max(c.r, max(c.g, c.b));
            float lo = min(c.r, min(c.g, c.b));
            float sat = (hi - lo) / max(hi, 1e-3);
            // skin: warm (red over green over blue), neither grey nor vivid
            float skin = step(c.g, c.r) * step(c.b, c.g) * step(0.16, sat) * step(sat, 0.78) * step(0.025, c.r - c.g);
            float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            // the folds and seams of what they had on, in the new colour
            float shade = mix(0.62, 1.05, smoothstep(0.0, 0.45, lum));
            float t = smoothstep(0.45, 0.6, vZone.x) * uUse.x;
            float b = smoothstep(0.45, 0.6, vZone.y) * uUse.y;
            vec3 tint = t >= b ? uTop : uBottom;
            diffuseColor.rgb = mix(c, tint * shade, max(t, b) * (1.0 - skin));
          }`,
        );
    };
    mat.customProgramCacheKey = () => "clothes";
    mat.needsUpdate = true;
  }
}
