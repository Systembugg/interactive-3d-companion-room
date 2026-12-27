import * as THREE from "three";
import { rng } from "./build";
import { DYN_FRAG, DYN_LIGHT, DYN_VERT, dyn, light, patchDynamic } from "./materials";

/* ----------------------------------------------------------- body volume */

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const ell = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
  const k0 = Math.hypot(x / rx, y / ry, z / rz);
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
const cap = (x: number, y: number, z: number, a: number[], b: number[], ra: number, rb: number) => {
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
};

const SH = [0.148, 0.4, -0.004];
const EL = [0.216, 0.29, 0];
const HA = [0.25, 0.19, 0.012];
const FACE_Y = 0.57;
const FW = 0.145;
const FH = 0.11;
const FP = 2.35;

/** front surface of the smooth face plate */
const faceZ = (x: number, y: number) =>
  0.157 * Math.sqrt(Math.max(0, 1 - (x / 0.2) ** 2 - ((y - FACE_Y) / 0.235) ** 2)) + 0.0095;
const faceR = (x: number, y: number) => Math.pow(Math.pow(Math.abs(x) / FW, FP) + Math.pow(Math.abs(y - FACE_Y) / FH, FP), 1 / FP);

function torso(x: number, y: number, z: number) {
  let d = ell(x, y - 0.268, z, 0.186, 0.19, 0.166);
  d = smin(d, ell(x, y - 0.41, z, 0.162, 0.2, 0.148), 0.07);
  d = smin(d, ell(x, y - 0.572, z + 0.004, 0.158, 0.162, 0.152), 0.07);
  return d;
}

function limb(ax: number, y: number, z: number) {
  let arm = cap(ax, y, z, SH, EL, 0.044, 0.043);
  arm = smin(arm, cap(ax, y, z, EL, HA, 0.043, 0.05), 0.02);
  return smin(arm, cap(ax, y, z, [0.226, 0.2, 0.034], [0.212, 0.174, 0.048], 0.015, 0.013), 0.014);
}

function body(x: number, y: number, z: number) {
  const ax = Math.abs(x);
  let d = torso(x, y, z);
  let leg = cap(ax, y, z, [0.071, 0.12, 0], [0.074, 0.05, 0.004], 0.054, 0.052);
  leg = smin(leg, ell(ax - 0.074, y - 0.036, z - 0.012, 0.055, 0.04, 0.062), 0.02);
  leg = Math.max(leg, 0.006 - y);
  d = smin(d, leg, 0.018);
  return smin(d, limb(ax, y, z), 0.03);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Surface nets: turns the volume above into a clean, evenly sized mesh. */
function meshBody() {
  const c = 0.0118;
  const lo = [-0.34, -0.03, -0.22];
  const n = [58, 68, 39];
  const id = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const f = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++) f[id(i, j, k)] = body(lo[0] + i * c, lo[1] + j * c, lo[2] + k * c);
  const vid = new Int32Array(f.length).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++)
      for (let i = 0; i < n[0] - 1; i++) {
        let sx = 0, sy = 0, sz = 0, m = 0;
        const v: number[] = [];
        for (let q = 0; q < 8; q++) v.push(f[id(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]);
        for (let a = 0; a < 8; a++)
          for (const b of [1, 2, 4]) {
            if (a & b) continue;
            const e = a | b;
            if (v[a] < 0 === v[e] < 0) continue;
            const t = v[a] / (v[a] - v[e]);
            sx += (a & 1) + (b === 1 ? t : 0);
            sy += ((a >> 1) & 1) + (b === 2 ? t : 0);
            sz += (a >> 2) + (b === 4 ? t : 0);
            m++;
          }
        if (!m) continue;
        vid[id(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / m) * c, lo[1] + (j + sy / m) * c, lo[2] + (k + sz / m) * c);
      }
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = 1; i < n[0] - 1; i++) {
        const a = f[id(i, j, k)] < 0;
        const quad = (p: number, q: number, r: number, s: number, flip: boolean) => {
          if (p < 0 || q < 0 || r < 0 || s < 0) return;
          if (flip) idx.push(p, r, q, p, s, r);
          else idx.push(p, q, r, p, r, s);
        };
        if (a !== f[id(i + 1, j, k)] < 0) quad(vid[id(i, j - 1, k - 1)], vid[id(i, j, k - 1)], vid[id(i, j, k)], vid[id(i, j - 1, k)], !a);
        if (a !== f[id(i, j + 1, k)] < 0) quad(vid[id(i - 1, j, k - 1)], vid[id(i - 1, j, k)], vid[id(i, j, k)], vid[id(i, j, k - 1)], !a);
        if (a !== f[id(i, j, k + 1)] < 0) quad(vid[id(i - 1, j - 1, k)], vid[id(i, j - 1, k)], vid[id(i, j, k)], vid[id(i - 1, j, k)], !a);
      }
  const count = pos.length / 3;
  const nor = new Float32Array(count * 3);
  const len = new Float32Array(count);
  const si = new Uint16Array(count * 4);
  const sw = new Float32Array(count * 4);
  const grad = (x: number, y: number, z: number) => {
    const e = 0.004;
    const g = [body(x + e, y, z) - body(x - e, y, z), body(x, y + e, z) - body(x, y - e, z), body(x, y, z + e) - body(x, y, z - e)];
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    return g.map((q) => q / l);
  };
  for (let v = 0; v < count; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    for (let s = 0; s < 2; s++) {
      const g = grad(x, y, z);
      const d = body(x, y, z) * 0.8;
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    nor.set(grad(x, y, z), v * 3);
    // fur length: none under the face plate or soles, shorter on the feet
    const r = faceR(x, y);
    let L = 1;
    if (z > 0.02) L *= smooth(0.9, 1.07, r) * (1 + 0.3 * smooth(0.95, 1.12, r) * smooth(1.5, 1.2, r));
    L *= 0.45 + 0.55 * smooth(0.03, 0.12, y);
    L *= smooth(0.004, 0.016, y) * 0.9 + 0.1;
    len[v] = L;
    // skinning: 0 hips 1 spine 2 head 3/4 left arm 5/6 right arm 7/8 legs
    const ax = Math.abs(x);
    const w = new Array(9).fill(0);
    const t1 = smooth(0.13, 0.31, y);
    const t2 = smooth(0.37, 0.52, y);
    const arm = ax > 0.09 ? smooth(-0.012, 0.03, torso(x, y, z) - Math.max(limb(ax, y, z), 0)) : 0;
    L *= 1 - 0.3 * arm;
    len[v] = L;
    const leg = smooth(0.13, 0.08, y) * smooth(0.034, 0.004, cap(ax, y, z, [0.072, 0.12, 0], [0.075, 0.03, 0.01], 0.055, 0.056));
    const rest = 1 - Math.max(arm, leg);
    w[0] = (1 - t1) * rest;
    w[1] = t1 * (1 - t2) * rest;
    w[2] = t2 * rest;
    const fore = smooth(EL[1] + 0.035, EL[1] - 0.035, y);
    const s = x < 0 ? 0 : 1;
    w[3 + s * 2] = arm * (1 - fore);
    w[4 + s * 2] = arm * fore;
    w[7 + s] = leg * (1 - arm);
    const top = w.map((q, i) => [q, i]).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const sum = top.reduce((a, b) => a + b[0], 0);
    top.forEach(([q, i], k) => { si[v * 4 + k] = i; sw[v * 4 + k] = q / sum; });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("furLen", new THREE.BufferAttribute(len, 1));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
  g.setIndex(idx);
  return g;
}

/** Tileable 3D map of individual hairs: R = hair height, G = random tint. */
function strandTexture() {
  const N = 64;
  const C = 16;
  const rnd = rng(3);
  const cells: number[][] = Array.from({ length: C ** 3 }, () => [rnd(), rnd(), rnd(), 0.5 + rnd() * 0.5, rnd()]);
  const data = new Uint8Array(N ** 3 * 2);
  const s = C / N;
  for (let k = 0, o = 0; k < N; k++)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++, o += 2) {
        const p = [(i + 0.5) * s, (j + 0.5) * s, (k + 0.5) * s];
        const b = p.map(Math.floor);
        let best = 0, tint = 0;
        for (let dz = -1; dz <= 1; dz++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const q = [b[0] + dx, b[1] + dy, b[2] + dz];
              const c = cells[((q[0] + C) % C) + C * (((q[1] + C) % C) + C * ((q[2] + C) % C))];
              const d2 = (q[0] + c[0] - p[0]) ** 2 + (q[1] + c[1] - p[1]) ** 2 + (q[2] + c[2] - p[2]) ** 2;
              const h = c[3] * (1 - d2 / 0.72);
              if (h > best) { best = h; tint = c[4]; }
            }
        data[o] = Math.min(255, best * 255);
        data[o + 1] = tint * 255;
      }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGFormat;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------------ pose */

export interface Pose {
  lean: number; side: number; twist: number;
  headX: number; headY: number; headZ: number;
  armLx: number; armLz: number; foreL: number;
  armRx: number; armRz: number; foreR: number;
  legL: number; legR: number; splay: number;
  squash: number;
}

export const REST: Pose = {
  lean: 0, side: 0, twist: 0, headX: 0, headY: 0, headZ: 0,
  armLx: 0, armLz: 0, foreL: 0, armRx: 0, armRz: 0, foreR: 0,
  legL: 0, legR: 0, splay: 0, squash: 0,
};

const KEYS = Object.keys(REST) as (keyof Pose)[];

export class Companion {
  root = new THREE.Group();
  pose: Pose = { ...REST };
  target: Pose = { ...REST };
  /** additive, unsmoothed layer for walking and typing */
  add: Partial<Pose> = {};
  stiffness = 9;
  /** where the eyes point, -1..1 */
  gaze = new THREE.Vector2();
  sleepy = 0;
  private bones: THREE.Bone[] = [];
  private eyes: THREE.Mesh[] = [];
  private lids: THREE.Mesh[] = [];
  private blinkT = 1.6;
  private blink = 0;
  private gazeNow = new THREE.Vector2();
  private vel: Record<string, number> = {};
  proxy: THREE.SkinnedMesh;
  chest: THREE.Bone;

  constructor(shells: number) {
    const g = meshBody();
    const at = [
      [0, 0.12, 0], [0, 0.24, 0], [0, 0.44, 0],
      [-SH[0], SH[1], SH[2]], [-EL[0], EL[1], EL[2]], [SH[0], SH[1], SH[2]], [EL[0], EL[1], EL[2]],
      [-0.072, 0.115, 0], [0.072, 0.115, 0],
    ];
    const parent = [-1, 0, 1, 1, 3, 1, 5, 0, 0];
    at.forEach((p, i) => {
      const b = new THREE.Bone();
      const q = parent[i] < 0 ? [0, 0, 0] : at[parent[i]];
      b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (parent[i] >= 0) this.bones[parent[i]].add(b);
      this.bones.push(b);
    });
    this.bones[2].rotation.order = "YXZ";
    this.chest = this.bones[1];
    this.root.add(this.bones[0]);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);

    const skin = new THREE.MeshBasicMaterial({ color: 0x0b0b0b });
    this.proxy = new THREE.SkinnedMesh(g, skin);
    this.proxy.castShadow = true;
    this.proxy.frustumCulled = false;
    this.root.add(this.proxy);
    this.proxy.bind(skeleton, new THREE.Matrix4());

    const sg = new THREE.InstancedBufferGeometry();
    sg.index = g.index;
    for (const [k, a] of Object.entries(g.attributes)) sg.setAttribute(k, a);
    sg.instanceCount = shells;
    sg.setAttribute("shell", new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: shells }, (_, i) => (i + 1) / shells)), 1));
    const fur = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, envMapIntensity: 0.2, alphaToCoverage: true });
    // keep the canvas opaque: coverage comes from alpha, but alpha itself is never written
    fur.blending = THREE.CustomBlending;
    fur.blendSrc = THREE.OneFactor;
    fur.blendDst = THREE.ZeroFactor;
    fur.blendSrcAlpha = THREE.ZeroFactor;
    fur.blendDstAlpha = THREE.OneFactor;
    const strands = strandTexture();
    fur.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, light, dyn, { uStrand: { value: strands } });
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>
          ${DYN_VERT}
          attribute float shell; attribute float furLen;
          varying vec3 vRest; varying float vShell; varying float vLen;`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vRest = position; vShell = shell; vLen = furLen;
          vec3 comb = vec3(0.0, -1.0, 0.0) + 0.28 * sin(position.yzx * 41.0 + vec3(0.0, 2.0, 4.0)) + 0.2 * sin(position.zxy * 97.0);
          comb -= normal * dot(comb, normal);
          comb *= 1.0 - 0.8 * smoothstep(0.1, 0.75, -normal.y);
          float L = 0.0235 * furLen;
          transformed += normal * L * shell * (1.0 - 0.3 * shell) + comb * L * shell * shell * 1.3;`)
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>
          precision highp sampler3D;
          ${DYN_FRAG}
          uniform sampler3D uStrand;
          varying vec3 vRest; varying float vShell; varying float vLen;`)
        .replace("#include <map_fragment>", `
          vec2 st = texture(uStrand, vRest * 12.0).rg;
          float cut = st.r - vShell * 0.86;
          if (vLen < 0.06 || cut < 0.0) discard;
          float w = max(fwidth(st.r), 0.03);
          diffuseColor.a = clamp(cut / w, 0.0, 1.0);
          float depthShade = mix(0.1, 1.0, pow(vShell, 1.5));
          diffuseColor.rgb = vec3(0.0165, 0.0162, 0.0155) * depthShade * (0.3 + 2.0 * st.g * st.g * st.g) * mix(0.35, 1.0, smoothstep(0.05, 0.8, vLen));`)
        .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularColor *= 0.22 + 0.5 * st.g * vShell;")
        .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 0.55;\nreflectedLight.directSpecular *= 0.04;")
        .replace("#include <lights_fragment_maps>", DYN_LIGHT);
    };
    fur.customProgramCacheKey = () => "fur";
    const shell = new THREE.SkinnedMesh(sg, fur);
    shell.frustumCulled = false;
    shell.receiveShadow = true;
    this.root.add(shell);
    shell.bind(skeleton, new THREE.Matrix4());

    this.buildFace();
  }

  private buildFace() {
    const head = this.bones[2];
    const off = [0, 0.44, 0];
    const rings = 20;
    const seg = 72;
    const pos: number[] = [0, FACE_Y - off[1], faceZ(0, FACE_Y)];
    const idx: number[] = [];
    const col: number[] = [1, 1, 1];
    for (let r = 1; r <= rings + 1; r++)
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const k = 1 / Math.pow(Math.pow(Math.abs(c), FP) + Math.pow(Math.abs(s), FP), 1 / FP);
        const t = Math.min(1, r / rings);
        const edge = r > rings ? 1.03 : t;
        const x = c * k * FW * edge;
        const y = FACE_Y + s * k * FH * edge;
        // roll the rim backwards so the plate looks like a soft pebble
        const z = faceZ(x, y) - 0.02 * Math.pow(t, 9) - (r > rings ? 0.03 : 0);
        pos.push(x, y - off[1], z);
        const shade = 1 - 0.72 * smooth(0.82, 1, t);
        col.push(shade, shade, shade);
      }
    for (let i = 0; i < seg; i++) idx.push(0, 1 + i, 1 + ((i + 1) % seg));
    for (let r = 0; r < rings; r++)
      for (let i = 0; i < seg; i++) {
        const a = 1 + r * seg + i, b = 1 + r * seg + ((i + 1) % seg);
        idx.push(a, a + seg, b, b, a + seg, b + seg);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = patchDynamic(new THREE.MeshStandardMaterial({ color: 0x20201f, roughness: 0.9, envMapIntensity: 0.05, vertexColors: true }));
    const face = new THREE.Mesh(g, m);
    face.receiveShadow = true;
    head.add(face);

    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.CircleGeometry(1, 36), white);
      const lid = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0024, 8, 24, Math.PI * 0.8), white);
      lid.visible = false;
      eye.userData.s = lid.userData.s = s;
      head.add(eye, lid);
      this.eyes.push(eye);
      this.lids.push(lid);
    }
  }

  snap() {
    Object.assign(this.pose, this.target);
    this.vel = {};
  }

  update(dt: number, t: number) {
    // spring towards the target pose
    const w = this.stiffness;
    for (const k of KEYS) {
      const v = this.vel[k] ?? 0;
      const a = w * w * (this.target[k] - this.pose[k]) - 1.75 * w * v;
      this.vel[k] = v + a * dt;
      this.pose[k] += this.vel[k] * dt;
    }
    const p = (k: keyof Pose) => this.pose[k] + (this.add[k] ?? 0);
    const breathe = Math.sin(t * 1.9);
    const [hips, spine, head, aL, fL, aR, fR, lL, lR] = this.bones;
    const sq = p("squash");
    hips.scale.set(1 + sq * 0.45, 1 - sq, 1 + sq * 0.45);
    hips.rotation.set(p("lean") * 0.35, p("twist") * 0.4, p("side") * 0.5);
    spine.rotation.set(p("lean") * 0.65 + breathe * 0.008, p("twist") * 0.6, p("side") * 0.5);
    spine.scale.setScalar(1 + breathe * 0.0055);
    head.rotation.set(p("headX") - breathe * 0.006, p("headY"), p("headZ"));
    aL.rotation.set(p("armLx"), 0, p("armLz") + breathe * 0.015);
    aR.rotation.set(p("armRx"), 0, -p("armRz") - breathe * 0.015);
    fL.rotation.set(p("foreL"), 0, 0);
    fR.rotation.set(p("foreR"), 0, 0);
    lL.rotation.set(p("legL"), 0, -p("splay"));
    lR.rotation.set(p("legR"), 0, p("splay"));
    // seated legs slide out in front of the belly
    const sit = Math.max(0, Math.min(1, -(this.pose.legL + this.pose.legR) / 2.8));
    lL.position.z = lR.position.z = sit * 0.09;
    lL.position.y = lR.position.y = -0.005 + sit * 0.018;

    // blinking and gaze
    this.blinkT -= dt;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 3.6;
    const want = this.blinkT < 0.13 || this.sleepy > 0.5 ? 1 : 0;
    this.blink += (want - this.blink) * Math.min(1, dt * 26);
    this.gazeNow.lerp(this.gaze, Math.min(1, dt * 7));
    for (let i = 0; i < 2; i++) {
      const e = this.eyes[i], l = this.lids[i];
      const x = e.userData.s * 0.0705 + this.gazeNow.x * 0.024;
      const y = FACE_Y + 0.004 + this.gazeNow.y * 0.022;
      const z = faceZ(x, y);
      const nx = (faceZ(x - 0.004, y) - faceZ(x + 0.004, y)) / 0.008;
      const ny = (faceZ(x, y - 0.004) - faceZ(x, y + 0.004)) / 0.008;
      e.position.set(x + nx * 0.0016, y - 0.44 + ny * 0.0016, z + 0.0016);
      e.rotation.set(-Math.atan(ny), Math.atan(nx), 0);
      const o = Math.max(0.08, 1 - this.blink * 1.1);
      e.scale.set(0.0136 * (1 + this.blink * 0.15), 0.0155 * o, 1);
      const shut = this.blink > 0.72;
      e.visible = !shut;
      l.visible = shut;
      l.position.set(e.position.x, e.position.y + 0.006, e.position.z);
      l.rotation.set(-Math.atan(ny), Math.atan(nx), Math.PI * 1.1);
    }
  }
}
