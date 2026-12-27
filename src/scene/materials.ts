import * as THREE from "three";

/**
 * Light is split into three baked channels (sky, bounced sun, lamps), stored per
 * vertex by scripts/bake.mjs. The direct sun stays real-time so that the companion
 * can cast and receive shadows. These uniforms mix the channels.
 */
export const light = {
  uSky: { value: new THREE.Color(1, 1, 1) },
  uSunBounce: { value: new THREE.Color(1, 1, 1) },
  uLamp: { value: new THREE.Color(1, 1, 1) },
};

/** Range used when quantising the bake to 8 bits. */
export const BAKE_RANGE = 2;

export function patchBaked(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 bake;\nvarying vec3 vBake;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBake = bake * bake;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vBake;\nuniform vec3 uSky;\nuniform vec3 uSunBounce;\nuniform vec3 uLamp;"
      )
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
        vec3 bk = vBake * ${BAKE_RANGE.toFixed(1)};
        vec3 bakedE = uSky * bk.r + uSunBounce * bk.g + uLamp * bk.b;
        irradiance = PI * bakedE;
        iblIrradiance = vec3(0.0);
        radiance *= clamp(bakedE * mix(1.7, 4.2, metalnessFactor), 0.0, 1.25);`
      )
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nreflectedLight.directSpecular *= mix(0.22, 0.8, metalnessFactor);"
      );
  };
  m.customProgramCacheKey = () => "baked";
  return m;
}

export interface Textures {
  concrete?: THREE.Texture;
  walnut?: THREE.Texture;
  art?: THREE.Texture;
  branches?: THREE.Texture;
  pile?: THREE.Texture;
  leather?: THREE.Texture;
  bookA?: THREE.Texture;
  bookB?: THREE.Texture;
  record?: THREE.Texture;
}

interface Def {
  c: number;
  k?: number;
  rough: number;
  metal?: number;
  map?: THREE.Texture;
  bump?: THREE.Texture;
  bumpScale?: number;
  env?: number;
  side?: THREE.Side;
  opacity?: number;
  /** average albedo used by the bake when a map is present */
  avg?: number;
}

export function makeMaterials(t: Textures): Record<string, THREE.Material> {
  const defs: Record<string, Def> = {
    concrete: { c: 0xffffff, k: 0.93, rough: 0.93, map: t.concrete, env: 0.25, avg: 0.55 },
    sill: { c: 0xffffff, k: 1.25, rough: 0.85, map: t.concrete, env: 0.25, avg: 0.7 },
    walnut: { c: 0xfff2dc, k: 1.95, rough: 0.55, map: t.walnut, env: 0.4, avg: 0.1 },
    walnutDark: { c: 0xf4f6e6, k: 1.3, rough: 0.6, map: t.walnut, env: 0.4, avg: 0.07 },
    black: { c: 0x232322, rough: 0.55, env: 0.6 },
    blackMatte: { c: 0x1c1c1b, rough: 0.85, env: 0.4 },
    deskTop: { c: 0x3f403e, rough: 0.72, env: 0.45 },
    leather: { c: 0x1d1d1d, rough: 0.46, env: 0.75, bump: t.leather, bumpScale: 0.25 },
    sofa: { c: 0x0d0b0c, rough: 0.72, env: 0.2 },
    chrome: { c: 0xd9d8d4, rough: 0.2, metal: 1, env: 1.25 },
    steel: { c: 0xb4b4b1, rough: 0.36, metal: 0.9, env: 1 },
    alu: { c: 0xa3a3a0, rough: 0.42, metal: 0.55, env: 0.8 },
    brass: { c: 0xa8813c, rough: 0.35, metal: 0.8, env: 1 },
    duvet: { c: 0x403f3c, rough: 0.94, env: 0.2 },
    mattress: { c: 0x2c2c2a, rough: 0.95, env: 0.2 },
    rug: { c: 0x1d1e18, rough: 1, env: 0.03, bump: t.pile, bumpScale: 0.8 },
    stripe: { c: 0xb09c7c, rough: 1, env: 0.1, bump: t.pile, bumpScale: 1 },
    pot: { c: 0x8d8c88, rough: 0.9, env: 0.3 },
    soil: { c: 0x3c332b, rough: 1, env: 0.1 },
    bark: { c: 0x5d5448, rough: 0.95, env: 0.2 },
    leaf: { c: 0x6a7057, rough: 0.7, env: 0.4, side: THREE.DoubleSide },
    cotton: { c: 0xd9d4cb, rough: 1, env: 0.2 },
    ceramic: { c: 0xd8d5cd, rough: 0.6, env: 0.5 },
    plate: { c: 0x5f5f5e, rough: 0.42, metal: 0.3, env: 0.9 },
    mug: { c: 0x4b4b49, rough: 0.6, env: 0.6 },
    paper: { c: 0xd9d4c8, rough: 0.95, env: 0.2 },
    navy: { c: 0x2a2436, rough: 0.6, env: 0.5 },
    mat: { c: 0xe0dcd2, rough: 0.95, env: 0.2 },
    clock: { c: 0x8f8b80, rough: 0.9, env: 0.3 },
    blind: { c: 0x3b2b22, rough: 0.85, env: 0.3 },
    red: { c: 0x5a2a22, rough: 0.6, env: 0.4 },
    green: { c: 0x1f4030, rough: 0.6, env: 0.4 },
    vinyl: { c: 0xffffff, rough: 0.5, map: t.record, env: 0.3, avg: 0.03 },
    art: { c: 0xffffff, rough: 0.9, map: t.art, env: 0.2, avg: 0.2 },
    bookA: { c: 0xffffff, rough: 0.6, map: t.bookA, env: 0.4, avg: 0.35 },
    bookB: { c: 0xffffff, rough: 0.6, map: t.bookB, env: 0.4, avg: 0.08 },
    glass: { c: 0xffffff, rough: 0.05, env: 1.6, opacity: 0.13, side: THREE.DoubleSide },
    smoke: { c: 0x34322d, rough: 0.08, env: 1.2, opacity: 0.36, side: THREE.DoubleSide },
    yellow: { c: 0xc9a013, rough: 0.5, env: 0.4 },
    lid: { c: 0xb9bdb8, rough: 0.06, env: 1.2, opacity: 0.13, side: THREE.DoubleSide },
    cover: { c: 0xb9bdb8, rough: 0.06, env: 0.9, opacity: 0.055, side: THREE.DoubleSide },
    glassEdge: { c: 0x7fa596, rough: 0.2, env: 1, opacity: 0.4 },
  };
  const out: Record<string, THREE.Material> = {};
  for (const [name, d] of Object.entries(defs)) {
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(d.c).multiplyScalar(d.k ?? 1),
      roughness: d.rough,
      metalness: d.metal ?? 0,
      envMapIntensity: d.env ?? 0.5,
      side: d.side ?? THREE.FrontSide,
    });
    if (d.map) m.map = d.map;
    if (d.bump) {
      m.bumpMap = d.bump;
      m.bumpScale = d.bumpScale ?? 1;
    }
    if (d.opacity !== undefined) {
      m.transparent = true;
      m.opacity = d.opacity;
      m.depthWrite = false;
    }
    const lum = m.color.r * 0.3 + m.color.g * 0.6 + m.color.b * 0.1;
    m.userData.albedo = d.avg ?? lum * (d.metal ? 0.6 : 1);
    m.userData.clear = d.opacity !== undefined && name !== "smoke";
    out[name] = patchBaked(m);
  }
  return out;
}

/** Extra uniforms for moving things (companion, book) that cannot use the bake. */
export const dyn = {
  uGlobe: { value: new THREE.Vector3() },
  uGlobeR2: { value: 0.02 },
  uFloor: { value: 0 },
  uOcc: { value: 1 },
};

export const DYN_VERT = "varying vec3 vWPos;";
export const DYN_FRAG = `varying vec3 vWPos;
uniform vec3 uSky; uniform vec3 uSunBounce; uniform vec3 uLamp;
uniform vec3 uGlobe; uniform float uGlobeR2; uniform float uFloor; uniform float uOcc;`;
export const DYN_LIGHT = `#include <lights_fragment_maps>
  vec3 wn = inverseTransformDirection(geometryNormal, viewMatrix);
  float amb = 0.42 + 0.17 * dot(wn, normalize(vec3(0.5, 0.75, 0.45)));
  amb *= mix(0.5, 1.0, smoothstep(0.0, 0.17, vWPos.y - uFloor)) * uOcc;
  vec3 toL = uGlobe - vWPos;
  float d2 = max(dot(toL, toL), 0.02);
  float lam = (0.45 + 0.55 * dot(wn, toL / sqrt(d2))) * uGlobeR2 / d2;
  vec3 bakedE = uSky * amb + uSunBounce * 0.07 + uLamp * max(lam, 0.0);
  irradiance = PI * bakedE;
  iblIrradiance = vec3(0.0);
  radiance *= clamp(bakedE * 1.7, 0.0, 1.0);`;

export function patchDynamic(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light, dyn);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\n" + DYN_VERT)
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\n" + DYN_FRAG)
      .replace("#include <lights_fragment_maps>", DYN_LIGHT);
  };
  m.customProgramCacheKey = () => "dynamic";
  return m;
}
