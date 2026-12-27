import * as THREE from "three";
import { Builder, ballGeo, boxGeo, buttons, latheGeo, rng, tubeGeo, tuft, type V3 } from "./build";
import { makeMaterials, type Textures } from "./materials";

/** Room interior is a square of side S and height H, measured from the reference video. */
export const S = 4.055;
export const H = 2.7;
export const T = 0.174;
export const SLAB = 0.176;

export const WIN = { x0: 0.43, x1: 2.344, y0: 0.633, y1: 2.175 };
export const GLOBE = { p: [3.2, 1.46, 3.49] as V3, r: 0.135 };
export const BULB = { p: [2.845, 1.27, 0.135] as V3, r: 0.054 };
export const CHAIR: V3 = [0.845, 0, 3.045];
/** direction in which sunlight travels */
export function sunAt(hour: number, out = new THREE.Vector3()) {
  // measured from the light patches at 11:30 and 14:00 in the video
  const k = hour - 11.5;
  return out.set(0.575 - k * 0.3234, -(0.72 - k * 0.0992), 1).normalize();
}
export const SUN_DIR = sunAt(14);

export interface Room {
  root: THREE.Group;
  /** rotating top half of the desk chair */
  chair: THREE.Group;
  vinyl: THREE.Mesh;
  ground: THREE.Mesh;
  backdrop: THREE.Mesh;
  globe: THREE.Mesh;
  bulb: THREE.Mesh;
}

function cone(a: V3, b: V3, ra: number, rb: number, seg = 24, open = false) {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(rb, ra, d.length(), seg, 3, open);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}

/** One continuous wall surface (z = 0) with the middle cell left open for the window. */
function wallFace(xs: number[], ys: number[], res: number) {
  const ticks = (e: number[]) => {
    const v: number[] = [e[0]];
    const hole: boolean[] = [];
    for (let k = 0; k < 3; k++) {
      const n = Math.ceil((e[k + 1] - e[k]) / res);
      for (let i = 1; i <= n; i++) {
        v.push(e[k] + ((e[k + 1] - e[k]) * i) / n);
        hole.push(k === 1);
      }
    }
    return { v, hole };
  };
  const X = ticks(xs);
  const Y = ticks(ys);
  const pos: number[] = [];
  const idx: number[] = [];
  for (const y of Y.v) for (const x of X.v) pos.push(x, y, 0);
  const n = X.v.length;
  for (let j = 0; j < Y.v.length - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      if (X.hole[i] && Y.hole[j]) continue;
      const q = j * n + i;
      idx.push(q, q + 1, q + n, q + 1, q + n + 1, q + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  return g;
}

/* ------------------------------------------------------------------ shell */

function shell(b: Builder) {
  const res = 0.045;
  // slab: floor on top, thick rim in front
  b.span("concrete", [0, -SLAB, 0], [S, 0, S], { res: 0.03, faces: "Y" });
  b.span("concrete", [-T, -SLAB, -T], [S, 0, S], { res: 0.06, faces: "XZ" });
  // left wall
  b.span("concrete", [-T, -SLAB, 0], [0, H, S], { res, faces: "xXYZ" });
  // right wall, built around the window opening
  const { x0, x1, y0, y1 } = WIN;
  b.span("concrete", [-T, -SLAB, -T], [x0, H, 0], { res, faces: "xyYz" });
  b.span("concrete", [x0 - 0.05, y0, -T], [x0, y1, 0], { res, faces: "X" });
  b.span("concrete", [x1, y0, -T], [x1 + 0.05, y1, 0], { res, faces: "x" });
  b.span("concrete", [x1, -SLAB, -T], [S, H, 0], { res, faces: "XyYz" });
  b.span("concrete", [x0, -SLAB, -T], [x1, y0, 0], { res, faces: "Yz" });
  b.span("concrete", [x0, y1, -T], [x1, H, 0], { res, faces: "yYz" });
  b.add("concrete", wallFace([0, x0, x1, S], [0, y0, y1, H], res));

  // window: black sliding frame set back in the wall
  const f = 0.036;
  const z0 = -0.125;
  const z1 = -0.07;
  b.span("black", [x0, y0, z0], [x1, y0 + f, z1], { r: 0.003 });
  b.span("black", [x0, y1 - f, z0], [x1, y1, z1], { r: 0.003 });
  b.span("black", [x0, y0, z0], [x0 + f, y1, z1], { r: 0.003 });
  b.span("black", [x1 - f, y0, z0], [x1, y1, z1], { r: 0.003 });
  b.span("black", [1.375, y0, z0 + 0.01], [1.435, y1, z1 + 0.012], { r: 0.003 });
  b.span("sill", [x0, y0 - 0.002, -0.07], [x1, y0 + 0.014, 0.012], { r: 0.004, res: 0.08 });
  // woven blind, gathered at the top
  const g = boxGeo(x1 - x0 - 0.004, 0.17, 0.05, { res: 0.0075, faces: "Zz", tile: 0.5 });
  const p = g.attributes.position;
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const w = p.getX(i) * 150;
    const row = Math.sin(p.getY(i) * 190) * 0.0015;
    p.setZ(i, p.getZ(i) + Math.sin(w) * 0.004 + row);
    const v = new THREE.Vector3(-Math.cos(w) * 0.6, 0, n.getZ(i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  b.add("blind", g, [(x0 + x1) / 2, y1 - 0.085, -0.035]);
  b.span("blind", [x0, y1 - 0.185, -0.062], [x1, y1 - 0.168, -0.004], { r: 0.006 });
  b.rod("blind", [x0 + 0.02, y1 - 0.17, -0.012], [x0 + 0.02, 0.86, -0.012], 0.0035, 6);
}

/* ------------------------------------------------------------- wall decor */

function decor(b: Builder) {
  // framed mural
  const z0 = 1.85;
  const z1 = 3.242;
  const y0 = 1.13;
  const y1 = 1.897;
  const w = 0.036;
  b.span("black", [0, y0, z0], [0.04, y0 + w, z1], { r: 0.003 });
  b.span("black", [0, y1 - w, z0], [0.04, y1, z1], { r: 0.003 });
  b.span("black", [0, y0, z0], [0.04, y1, z0 + w], { r: 0.003 });
  b.span("black", [0, y0, z1 - w], [0.04, y1, z1], { r: 0.003 });
  b.span("mat", [0, y0 + w, z0 + w], [0.018, y1 - w, z1 - w], { res: 0.06, faces: "X" });
  const m = 0.128;
  const aw = z1 - z0 - 2 * m;
  const ah = y1 - y0 - 2 * m;
  const art = new THREE.PlaneGeometry(aw, ah, 12, 6);
  b.add("art", art, [0.0195, (y0 + y1) / 2, (z0 + z1) / 2], [0, Math.PI / 2, 0]);

  // concrete wall clock
  const c: V3 = [0.012, 1.957, 0.72];
  b.add("clock", new THREE.CylinderGeometry(0.21, 0.214, 0.026, 56, 1), c, [0, 0, -Math.PI / 2]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.box("bark", 0.004, i % 3 ? 0.022 : 0.042, 0.009, [0.027, c[1] + Math.cos(a) * 0.172, c[2] - Math.sin(a) * 0.172], {
      rot: [a, 0, 0],
    });
  }
  const hand = (a: number, len: number, r: number) =>
    b.rod("brass", [0.031, c[1], c[2]], [0.031, c[1] + Math.cos(a) * len, c[2] - Math.sin(a) * len], r, 6);
  hand((2 / 12) * Math.PI * 2, 0.075, 0.0036);
  hand(0.03, 0.115, 0.0028);
  b.add("brass", ballGeo(0.009, 10), [0.031, c[1], c[2]]);

  // bare-bulb wall sconce
  b.add("black", new THREE.CylinderGeometry(0.044, 0.047, 0.03, 28), [2.897, 1.498, 0.015], [Math.PI / 2, 0, 0]);
  b.add(
    "black",
    tubeGeo(
      [
        [2.897, 1.5, 0.02],
        [2.893, 1.545, 0.085],
        [2.868, 1.552, 0.12],
        [2.847, 1.52, 0.134],
        [2.845, 1.4, 0.135],
      ],
      0.0075,
      8,
      36,
      0.5
    )
  );
  b.add("black", new THREE.CylinderGeometry(0.017, 0.021, 0.066, 18), [2.845, 1.355, 0.135]);
}

/* -------------------------------------------------------------------- bed */

function bed(b: Builder) {
  const x1 = 1.715;
  b.span("walnutDark", [0.1, 0.055, 0.76], [x1, 0.168, 1.99], { r: 0.006, res: 0.07, tile: 1.1 });
  b.span("blackMatte", [0.2, 0, 0.88], [x1 - 0.12, 0.056, 1.87], { res: 0.15 });
  b.box("walnutDark", 0.034, 0.5, 1.27, [0.092, 0.285, 1.375], { r: 0.006, res: 0.06, rot: [0, 0, 0.13], tile: 1.1 });
  b.span("mattress", [0.19, 0.166, 0.82], [1.665, 0.275, 1.94], { r: 0.03, res: 0.07 });

  // quilted duvet: 5 x 4 puffs with pleats radiating from the seams
  const NU = 170;
  const NV = 140;
  const a = 0.752;
  const c = 0.628;
  const r = 0.062;
  const hang = 0.012;
  const A = a - r + (Math.PI / 2) * r + hang;
  const C = c - r + (Math.PI / 2) * r + hang;
  const rnd = rng(11);
  const amps = Array.from({ length: 20 }, () => 0.86 + rnd() * 0.3);
  const ph = Array.from({ length: 20 }, () => rnd() * 6.28);
  const fold = (q: number, lim: number) => {
    const s = Math.sign(q);
    const e = Math.abs(q) - (lim - r);
    if (e <= 0) return { o: q, d: 0, s: 0, c: 1 };
    const th = Math.min(e / r, Math.PI / 2);
    const extra = Math.max(0, e - (Math.PI / 2) * r);
    return { o: s * (lim - r + r * Math.sin(th)), d: r * (1 - Math.cos(th)) + extra, s: s * Math.sin(th), c: Math.cos(th) };
  };
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= NV; j++)
    for (let i = 0; i <= NU; i++) {
      const qx = (i / NU) * 2 - 1;
      const qz = (j / NV) * 2 - 1;
      const X = fold(qx * A, a);
      const Z = fold(qz * C, c);
      // wavy seams
      const u = ((qx + 1) / 2) * 5 + 0.09 * Math.sin(qz * 5.2 + 0.8) + 0.05 * Math.sin(qz * 11 + qx * 3);
      const v = ((qz + 1) / 2) * 4 + 0.09 * Math.sin(qx * 6.1 + 2.1) + 0.04 * Math.sin(qx * 13 + 1);
      const cu = Math.max(0, Math.min(4, Math.floor(u)));
      const cv = Math.max(0, Math.min(3, Math.floor(v)));
      const cell = cv * 5 + cu;
      const fu = Math.max(0, Math.min(1, u - cu));
      const fv = Math.max(0, Math.min(1, v - cv));
      const su = Math.sin(Math.PI * fu);
      const sv = Math.sin(Math.PI * fv);
      let puff = Math.pow(Math.max(su, 0), 0.42) * Math.pow(Math.max(sv, 0), 0.38);
      puff *= amps[cell];
      const nearU = Math.exp(-su * 3.4);
      const nearV = Math.exp(-sv * 3.4);
      const pleat =
        nearU * (1 - nearV) * Math.sin(fv * 34 + ph[cell] + Math.sin(fv * 9 + ph[cell]) * 1.6) +
        nearV * (1 - nearU) * Math.sin(fu * 38 + ph[cell] * 2 + Math.sin(fu * 11) * 1.4);
      const lump = 0.012 * Math.sin(u * 4.1 + ph[cell]) * Math.sin(v * 3.7 + ph[(cell + 7) % 20]);
      const amp = 0.083 * puff + 0.0062 * pleat * Math.pow(Math.max(su * sv, 0), 0.22) + lump * puff;
      const pillow = u < 1.05 ? 0.02 * puff : 0;
      const n = new THREE.Vector3(X.s, Math.max(X.c * Z.c, 0.05), Z.s).normalize();
      const k = amp + pillow;
      const drop = Math.min(X.d + Z.d, 0.085);
      pos.push(0.945 + X.o + n.x * k, 0.288 - drop + n.y * k, 1.365 + Z.o + n.z * k);
      uv.push(qx, qz);
    }
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const q = j * (NU + 1) + i;
      idx.push(q, q + NU + 1, q + 1, q + 1, q + NU + 1, q + NU + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.add("duvet", g);
}

/* ------------------------------------------------------------------- desk */

function desk(b: Builder) {
  // walnut drawer unit
  b.span("walnut", [0.1, 0.44, 3.41], [0.62, 0.735, 3.955], { r: 0.004, res: 0.07, tile: 0.8 });
  b.span("deskTop", [0.5, 0.664, 3.41], [1.54, 0.69, 3.95], { r: 0.003, res: 0.045 });
  const xs = [0.311, 1.312];
  const zs = [3.456, 3.895];
  for (const x of xs) for (const z of zs) b.rod("blackMatte", [x, 0, z], [x, 0.665, z], 0.0105, 10);
  for (const x of xs) b.span("blackMatte", [x - 0.006, 0.235, zs[0]], [x + 0.006, 0.28, zs[1]], { res: 0.1 });
  b.span("blackMatte", [xs[0], 0.238, 3.668], [xs[1], 0.278, 3.682], { res: 0.1 });

  // laptop, lid towards the room
  const lx = 0.82;
  b.box("alu", 0.375, 0.011, 0.262, [lx, 0.697, 3.448], { r: 0.004, res: 0.04 });
  b.box("black", 0.33, 0.002, 0.112, [lx, 0.7032, 3.506], { res: 0.05 });
  for (let r = 0; r < 5; r++)
    for (let k = 0; k < 13; k++)
      b.box("blackMatte", 0.0205, 0.003, 0.0175, [lx - 0.15 + k * 0.025, 0.7045, 3.4645 + r * 0.0215], { faces: "xXYzZ" });
  b.box("steel", 0.12, 0.0008, 0.075, [lx, 0.7028, 3.382]);
  const lean = 0.42;
  const hz = 3.582;
  const up = (t: number, off = 0): V3 => [lx, 0.701 + Math.cos(lean) * t - Math.sin(lean) * off, hz + Math.sin(lean) * t + Math.cos(lean) * off];
  b.box("alu", 0.375, 0.252, 0.0065, up(0.126), { r: 0.003, res: 0.04, rot: [lean, 0, 0] });
  b.box("black", 0.36, 0.235, 0.001, up(0.127, -0.0038), { rot: [lean, 0, 0] });

  // glass on a coaster
  const gx = 1.178;
  const gz = 3.547;
  b.add("blackMatte", new THREE.CylinderGeometry(0.044, 0.044, 0.005, 32), [gx, 0.6925, gz]);
  b.add(
    "glass",
    latheGeo([
      [0, 0.003],
      [0.024, 0.003],
      [0.026, 0.02],
      [0.036, 0.075],
      [0.035, 0.108],
      [0.033, 0.108],
      [0.034, 0.075],
      [0.024, 0.024],
      [0, 0.02],
    ]),
    [gx, 0.695, gz]
  );

  // miniature designer chairs
  const top = 0.69;
  const t1: V3 = [1.21, top, 3.86];
  for (const dz of [-0.026, 0.026]) {
    b.path("brass", [[t1[0] - 0.045, top + 0.004, t1[2] + dz], [t1[0] + 0.03, top + 0.004, t1[2] + dz], [t1[0] + 0.03, top + 0.046, t1[2] + dz], [t1[0] - 0.045, top + 0.046, t1[2] + dz], [t1[0] - 0.05, top + 0.085, t1[2] + dz]], 0.0024, 6);
  }
  b.box("blackMatte", 0.055, 0.007, 0.05, [t1[0] - 0.008, top + 0.038, t1[2]], { r: 0.002 });
  b.box("blackMatte", 0.007, 0.036, 0.05, [t1[0] - 0.05, top + 0.075, t1[2]], { r: 0.002 });
  const t2: V3 = [1.285, top, 3.905];
  for (let i = 0; i < 6; i++) b.rod("blackMatte", [t2[0] - 0.021, top, t2[2] - 0.022 + i * 0.0088], [t2[0] - 0.021, top + 0.1, t2[2] - 0.022 + i * 0.0088], 0.0013, 5);
  for (let i = 0; i < 6; i++) b.rod("blackMatte", [t2[0] - 0.021, top + 0.05 + i * 0.009, t2[2] - 0.022], [t2[0] - 0.021, top + 0.05 + i * 0.009, t2[2] + 0.022], 0.0011, 5);
  b.box("green", 0.042, 0.007, 0.044, [t2[0], top + 0.044, t2[2]], { r: 0.002 });
  for (const dz of [-0.02, 0.02]) b.rod("blackMatte", [t2[0] + 0.019, top, t2[2] + dz], [t2[0] + 0.019, top + 0.043, t2[2] + dz], 0.0014, 5);
  const t3: V3 = [1.405, top, 3.79];
  b.box("black", 0.046, 0.006, 0.05, [t3[0] + 0.004, top + 0.034, t3[2]], { r: 0.0029, rot: [0, 0, 0.12] });
  b.box("black", 0.006, 0.026, 0.05, [t3[0] - 0.026, top + 0.063, t3[2]], { r: 0.0029, rot: [0, 0, 0.2] });
  for (const s of [-1, 1]) {
    b.path("chrome", [[t3[0] - 0.022, top + 0.002, t3[2] + s * 0.021], [t3[0] - 0.01, top + 0.03, t3[2] + s * 0.012], [t3[0] + 0.022, top + 0.03, t3[2] + s * 0.012], [t3[0] + 0.03, top + 0.002, t3[2] + s * 0.021]], 0.0016, 6);
  }

  // desk lamp with a conical head
  b.add("black", new THREE.CylinderGeometry(0.056, 0.06, 0.014, 36), [0.33, 0.742, 3.73]);
  b.rod("black", [0.33, 0.745, 3.73], [0.312, 1.0, 3.752], 0.0062, 10);
  b.rod("brass", [0.314, 0.985, 3.75], [0.311, 1.028, 3.754], 0.0085, 10);
  b.add("black", cone([0.215, 1.128, 3.862], [0.288, 1.058, 3.775], 0.01, 0.021));
  b.add("black", cone([0.288, 1.058, 3.775], [0.392, 0.985, 3.65], 0.021, 0.056, 32));
  b.rod("black", [0.311, 1.02, 3.753], [0.3, 1.056, 3.768], 0.006, 8);
}

/* ---------------------------------------------------------- executive chair */

function chairBase(b: Builder) {
  const [cx, , cz] = CHAIR;
  b.rod("chrome", [cx, 0.14, cz], [cx, 0.36, cz], 0.015, 18);
  b.add("black", new THREE.CylinderGeometry(0.025, 0.028, 0.075, 24), [cx, 0.185, cz]);
  b.add("chrome", new THREE.CylinderGeometry(0.036, 0.03, 0.05, 24), [cx, 0.128, cz]);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.98;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const P = (r: number, y: number): V3 => [cx + dx * r, y, cz + dz * r];
    b.path("chrome", [P(0.02, 0.135), P(0.25, 0.108), P(0.298, 0.088), P(0.304, 0.062)], 0.0115, 12);
    const w = P(0.304, 0.034);
    const sw = a + 1.1;
    for (const s of [-1, 1])
      b.add("black", new THREE.CylinderGeometry(0.032, 0.032, 0.017, 26), [w[0] + Math.cos(sw) * 0.0125 * s, 0.033, w[2] - Math.sin(sw) * 0.0125 * s], [0, sw, Math.PI / 2]);
    b.add("chrome", new THREE.SphereGeometry(0.0335, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.27), [w[0], 0.0365, w[2]]);
  }
}

function chairTop(b: Builder) {
  // origin at floor level under the seat, facing +z
  b.box("leather", 0.46, 0.095, 0.45, [0, 0.395, 0.01], { r: 0.042, res: 0.022, top: buttons(0.46, 0.45, [[-0.1, -0.09], [0.1, -0.09], [-0.1, 0.09], [0.1, 0.09]], 0.012) });
  b.box("black", 0.36, 0.04, 0.34, [0, 0.335, 0], { r: 0.012 });
  b.rod("chrome", [0.06, 0.315, 0], [0.21, 0.285, 0.06], 0.005, 8);
  b.add("black", ballGeo(0.011, 10), [0.215, 0.284, 0.062]);
  // back: two pads leaning back
  const lean = -0.17;
  const back = (y: number, h: number) => {
    const g = boxGeo(0.45, 0.085, h, { r: 0.038, res: 0.02, top: buttons(0.45, h, [[-0.1, 0], [0.1, 0]], 0.013) });
    g.rotateX(Math.PI / 2);
    const z = -0.215 - (y - 0.44) * Math.tan(-lean);
    b.add("leather", g, [0, y, z], [lean, 0, 0]);
  };
  back(0.565, 0.235);
  back(0.795, 0.25);
  // cast frame loops and arm pads
  for (const s of [-1, 1]) {
    const x = s * 0.243;
    b.path("chrome", [[x, 0.87, -0.305], [x, 0.63, -0.262], [x, 0.415, -0.215], [x, 0.39, -0.16], [x, 0.4, 0.05], [x, 0.43, 0.085], [x, 0.605, 0.075], [x, 0.625, 0.04], [x, 0.632, -0.262]], 0.0115, 12);
    b.box("leather", 0.066, 0.046, 0.262, [s * 0.252, 0.66, -0.06], { r: 0.022, res: 0.03 });
  }
  // headphones hung over the back
  const hy = 0.885;
  const hz = -0.345;
  const pts: V3[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI * (1.12 - (i / 14) * 1.24);
    pts.push([Math.cos(a) * 0.148 - 0.045, hy + Math.sin(a) * 0.148, hz + 0.004 * Math.sin(a)]);
  }
  const g = tubeGeo(pts, 0.017, 12, 50, 0.5);
  g.translate(0, 0, -hz);
  g.scale(1, 1, 1.75);
  b.add("leather", g, [0, 0, hz]);
  b.add("black", ballGeo(0.014, 12), [-0.115, hy + 0.152, hz]);
  b.rod("black", [0.0, hy + 0.135, hz], [0.026, hy + 0.1, hz + 0.02], 0.006, 8);
  b.add("black", ballGeo(0.0095, 10), [0.027, hy + 0.098, hz + 0.021]);
  for (const s of [-1, 1]) b.add("leather", new THREE.CylinderGeometry(0.05, 0.05, 0.035, 28), [s * 0.138 - 0.045, hy - 0.055, hz], [0, 0, Math.PI / 2]);
}

/* ------------------------------------------------------------------- sofa */

function sofa(b: Builder) {
  const x0 = 2.355;
  const x1 = 3.02;
  const z0 = 2.07;
  const z1 = 3.34;
  const o = { r: 0.009, res: 0.05 };
  b.span("sofa", [x0, 0.132, z0], [x1, 0.27, z1], o);
  b.span("sofa", [x0, 0.132, z0], [x1, 0.47, z0 + 0.076], o);
  b.span("sofa", [x0, 0.132, z1 - 0.076], [x1, 0.47, z1], o);
  b.span("sofa", [x0, 0.132, z0], [x0 + 0.08, 0.47, z1], o);
  const inner = (z1 - z0 - 0.152) / 2;
  for (const k of [0, 1]) {
    const cz = z0 + 0.076 + inner * (k + 0.5);
    b.box("sofa", 0.56, 0.115, inner - 0.004, [x1 - 0.283, 0.318, cz], { r: 0.022, res: 0.017, top: tuft(0.56, inner, 4, 4, 0.0085) });
    const g = boxGeo(0.33, 0.1, inner - 0.006, { r: 0.024, res: 0.017, top: tuft(0.33, inner, 3, 4, 0.01) });
    b.add("sofa", g, [2.5, 0.475, cz], [0, 0, -Math.PI / 2 + 0.2]);
  }
  // chrome sled frame
  const q = 0.0095;
  const fx = [2.385, 2.985];
  const fz = [2.108, 3.302];
  for (const x of fx) for (const z of fz) b.span("steel", [x - q, 0, z - q], [x + q, 0.133, z + q], { res: 0.08 });
  for (const z of fz) b.span("steel", [fx[0], 0.114, z - q], [fx[1], 0.133, z + q], { res: 0.1 });
  for (const x of fx) b.span("steel", [x - q, 0.114, fz[0]], [x + q, 0.133, fz[1]], { res: 0.1 });
}

/* --------------------------------------------------------- rug and table */

function lounge(b: Builder) {
  b.span("rug", [2.254, 0, 1.439], [3.91, 0.012, 3.925], { res: 0.035, faces: "xXYzZ", tile: 0.42 });
  const y = 0.0128;
  const st = (x0: number, z0: number, x1: number, z1: number) =>
    b.span("stripe", [x0, 0, z0], [x1, y, z1], { res: 0.05, faces: "Y", tile: 0.42 });
  st(3.446, 1.439, 3.474, 3.925);
  st(3.771, 2.43, 3.799, 3.925);
  st(2.254, 2.427, 3.654, 2.453);
  st(2.46, 3.208, 3.05, 3.234);

  // glass coffee table
  const cx = 3.56;
  const cz = 3.045;
  b.add("cover", new THREE.CylinderGeometry(0.343, 0.343, 0.008, 72, 1), [cx, 0.276, cz]);
  b.add("glassEdge", new THREE.TorusGeometry(0.343, 0.0024, 6, 96), [cx, 0.276, cz], [Math.PI / 2, 0, 0]);
  const leg = (f: V3, a: V3, c: V3) => {
    b.rod("blackMatte", f, a, 0.0062, 8);
    b.rod("blackMatte", f, c, 0.0062, 8);
  };
  leg([3.307, 0.012, 3.116], [3.3, 0.27, 2.9], [3.44, 0.27, 3.27]);
  leg([3.785, 0.012, 3.128], [3.81, 0.27, 2.9], [3.66, 0.27, 3.27]);
  leg([3.55, 0.012, 2.77], [3.3, 0.27, 2.9], [3.81, 0.27, 2.9]);
  b.add(
    "plate",
    latheGeo(
      [
        [0, 0.004],
        [0.08, 0.004],
        [0.1, 0.01],
        [0.148, 0.02],
        [0.149, 0.0225],
        [0.099, 0.0145],
        [0.078, 0.009],
        [0, 0.0085],
      ] as [number, number][],
      64
    ),
    [3.494, 0.28, 3.125]
  );
  // mug
  b.add(
    "mug",
    latheGeo(
      [
        [0, 0.008],
        [0.039, 0.008],
        [0.04, 0.108],
        [0.0435, 0.109],
        [0.044, 0.005],
        [0.041, 0],
        [0, 0],
      ] as [number, number][],
      36
    ),
    [3.409, 0.28, 2.881]
  );
  b.add("mug", new THREE.TorusGeometry(0.027, 0.0052, 8, 22), [3.36, 0.335, 2.881]);
  // the purple novel stays on the table, the patterned one is picked up
  const rot: V3 = [0, 0.13, 0];
  b.box("paper", 0.176, 0.024, 0.238, [3.7, 0.2965, 2.815], { rot });
  b.box("navy", 0.182, 0.003, 0.244, [3.7, 0.283, 2.815], { rot });
  const cover = new THREE.PlaneGeometry(0.182, 0.244, 4, 4);
  cover.rotateX(-Math.PI / 2);
  cover.rotateY(Math.PI);
  b.box("navy", 0.182, 0.003, 0.244, [3.7, 0.31, 2.815], { rot });
  b.add("bookB", cover, [3.7, 0.3118, 2.815], rot);
  b.box("navy", 0.003, 0.028, 0.244, [3.7 - 0.0905, 0.2965, 2.827], { rot });

  // floor lamp: thin pole, short arm, big opal globe
  b.add("black", latheGeo([[0, 0.022], [0.11, 0.02], [0.124, 0.012], [0.126, 0], [0, 0]] as [number, number][], 56), [3.2, 0.012, 3.64]);
  b.rod("blackMatte", [3.2, 0.03, 3.64], [3.2, 1.3, 3.64], 0.0085, 12);
  b.rod("blackMatte", [3.2, 0.03, 3.64], [3.2, 0.11, 3.64], 0.0125, 12);
  b.rod("steel", [3.2, 1.306, 3.648], [3.2, 1.318, 3.34], 0.0075, 12);
}

/* --------------------------------------------------------------- sideboard */

function sideboard(b: Builder) {
  const x0 = 2.18;
  const x1 = 3.99;
  const y0 = 0.17;
  const y1 = 0.55;
  const z1 = 0.47;
  const s = 0.017;
  const o = { r: 0.0025, res: 0.05 };
  b.span("walnut", [x0, y1 - s, 0.004], [x1, y1, z1], o);
  b.span("walnut", [x0, y0, 0.004], [x1, y0 + s, z1], o);
  b.span("walnut", [x0, y0, 0.004], [x0 + s, y1, z1], o);
  b.span("walnut", [x1 - s, y0, 0.004], [x1, y1, z1], { ...o, tile: 0.7 });
  b.span("blackMatte", [x0 + 0.01, y0 + 0.01, 0.01], [x1 - 0.01, y1 - 0.01, z1 - 0.03], { res: 0.2 });
  const w = (x1 - x0 - 2 * s) / 4;
  for (let i = 0; i < 4; i++)
    b.span("walnut", [x0 + s + i * w + 0.0014, y0 + s + 0.003, z1 - 0.024], [x0 + s + (i + 1) * w - 0.0014, y1 - s - 0.003, z1 - 0.006], { r: 0.0015, res: 0.045, tile: 0.8 });
  for (const x of [2.452, 3.796]) {
    for (const z of [0.07, 0.425]) b.span("blackMatte", [x - 0.0135, 0, z - 0.0135], [x + 0.0135, y0, z + 0.0135], { r: 0.003 });
    b.span("blackMatte", [x - 0.0135, y0 - 0.024, 0.07], [x + 0.0135, y0, 0.425], {});
  }
  b.span("blackMatte", [2.452, y0 - 0.022, 0.415], [3.796, y0, 0.435], { res: 0.2 });
  // slim black panel leaning on the left end
  b.box("blackMatte", 0.008, 0.42, 0.3, [2.135, 0.205, 0.27], { rot: [0, 0, -0.2], res: 0.08 });

  // turntable
  const t: V3 = [2.615, 0.55, 0.222];
  const ry = 0.05;
  b.box("black", 0.425, 0.042, 0.335, [t[0], t[1] + 0.028, t[2]], { r: 0.004, res: 0.04, rot: [0, ry, 0] });
  const at = (dx: number, dy: number, dz: number): V3 => [t[0] + dx * Math.cos(ry) + dz * Math.sin(ry), t[1] + (dy < 0.02 ? dy : dy - 0.009), t[2] - dx * Math.sin(ry) + dz * Math.cos(ry)];
  for (const dx of [-0.17, 0.17]) for (const dz of [-0.13, 0.13]) b.add("blackMatte", new THREE.CylinderGeometry(0.02, 0.022, 0.008, 18), at(dx, 0.004, dz));
  b.add("steel", new THREE.CylinderGeometry(0.141, 0.141, 0.01, 72), at(-0.045, 0.063, 0));
  // tonearm
  b.add("black", new THREE.CylinderGeometry(0.03, 0.032, 0.012, 28), at(0.162, 0.064, -0.085));
  b.add("black", new THREE.CylinderGeometry(0.013, 0.015, 0.035, 20), at(0.162, 0.083, -0.085));
  b.rod("black", at(0.166, 0.1, -0.135), at(0.12, 0.092, 0.075), 0.0036, 10);
  b.rod("black", at(0.12, 0.092, 0.075), at(0.085, 0.086, 0.1), 0.0036, 10);
  b.rod("black", at(0.171, 0.1, -0.155), at(0.165, 0.1, -0.125), 0.0125, 18);
  b.box("black", 0.015, 0.01, 0.03, at(0.079, 0.084, 0.105), { rot: [0, ry - 0.95, 0], r: 0.002 });
  b.box("yellow", 0.012, 0.012, 0.015, at(0.071, 0.079, 0.11), { rot: [0, ry - 0.95, 0], r: 0.001 });
  for (const [dx, dz, r] of [[0.115, 0.135, 0.011], [0.15, 0.135, 0.011], [0.187, 0.13, 0.013], [0.187, 0.075, 0.013], [-0.19, 0.142, 0.007]] as V3[])
    b.add("black", new THREE.CylinderGeometry(r, r * 1.05, 0.013, 20), at(dx, 0.065, dz));
  // open dust cover on two hinges
  for (const dx of [-0.13, 0.13]) b.box("black", 0.03, 0.045, 0.018, at(dx, 0.075, -0.165), { r: 0.003, rot: [-0.3, ry, 0] });
  const lid = (dy: number, dz: number) => at(0, 0.085 + dy, -0.158 + dz);
  b.box("lid", 0.42, 0.3, 0.003, lid(0.13, -0.035), { rot: [-0.27, ry, 0], faces: "zZ" });
  b.box("glassEdge", 0.42, 0.004, 0.005, lid(0.275, -0.075), { rot: [-0.27, ry, 0] });

  // reed diffuser
  const r0: V3 = [3.285, 0.55, 0.249];
  b.add("ceramic", latheGeo([[0, 0], [0.032, 0], [0.035, 0.006], [0.035, 0.05], [0, 0.05]] as [number, number][], 32), r0);
  b.add("glass", new THREE.CylinderGeometry(0.018, 0.034, 0.036, 28, 1, true), [r0[0], r0[1] + 0.068, r0[2]]);
  for (const [dx, dz, h] of [[-0.036, 0.012, 0.2], [-0.012, -0.02, 0.215], [0.018, 0.008, 0.175], [0.04, -0.016, 0.19], [0.006, 0.026, 0.16]] as V3[])
    b.rod("bark", [r0[0] - dx * 0.3, r0[1] + 0.02, r0[2] - dz * 0.3], [r0[0] + dx, r0[1] + h, r0[2] + dz], 0.0036, 6);

  // smoked glass vase with cotton branches
  const v: V3 = [3.665, 0.55, 0.14];
  b.add("smoke", latheGeo([[0, 0.004], [0.068, 0.004], [0.076, 0.02], [0.1, 0.18], [0.103, 0.32], [0.092, 0.47], [0.088, 0.5]], 44), v);
  b.add("black", new THREE.CylinderGeometry(0.069, 0.066, 0.045, 36), [v[0], v[1] + 0.026, v[2]]);
  const rnd = rng(5);
  const stems: [V3, V3][] = [
    [[0.02, 0.02, 0], [0.055, 1.13, 0.05]],
    [[-0.02, 0.02, 0.01], [-0.16, 0.98, 0.09]],
    [[0.01, 0.02, -0.01], [0.23, 0.84, 0.07]],
    [[-0.01, 0.02, 0.02], [-0.05, 0.87, 0.12]],
    [[0, 0.02, 0], [0.13, 0.74, 0.13]],
  ];
  for (const [a, e] of stems) {
    const mid: V3 = [a[0] * 0.5 + e[0] * 0.3, 0.45, a[2] + e[2] * 0.35];
    const pts = [a, mid, [(mid[0] + e[0]) / 2 + 0.01, (mid[1] + e[1]) / 2, (mid[2] + e[2]) / 2] as V3, e].map((q) => [v[0] + q[0], v[1] + q[1], v[2] + q[2]] as V3);
    b.add("bark", tubeGeo(pts, 0.0034, 6, 24, 0.5));
    const c = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
    for (const k of [1, 0.88, 0.76, 0.68]) {
      if (k < 1 && rnd() < 0.18) continue;
      const q = c.getPoint(k);
      const off = k === 1 ? 0 : 0.05;
      const an = rnd() * 6.28;
      const w: V3 = [q.x + Math.cos(an) * off, q.y + off * 0.4, Math.max(0.045, q.z + Math.sin(an) * off)];
      if (off) b.rod("bark", [q.x, q.y, q.z], w, 0.0022, 5);
      for (let i = 0; i < 5; i++) {
        const a2 = (i / 5) * 6.28 + an;
        b.add("cotton", ballGeo(0.019 + rnd() * 0.007, 10), [w[0] + Math.cos(a2) * 0.017, w[1] + (i % 2) * 0.012, w[2] + Math.sin(a2) * 0.017]);
      }
    }
  }
}

/* ------------------------------------------------------------ olive tree */

function plants(b: Builder) {
  const c: V3 = [0.42, 0, 0.4];
  b.add("pot", latheGeo([[0, 0], [0.128, 0], [0.142, 0.012], [0.165, 0.33], [0.166, 0.345], [0.152, 0.345], [0.148, 0.31]] as [number, number][], 52), c);
  const soil = new THREE.CircleGeometry(0.15, 40);
  soil.rotateX(-Math.PI / 2);
  b.add("soil", soil, [c[0], 0.314, c[2]]);
  const rnd = rng(21);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * 6.28;
    const r = Math.sqrt(rnd()) * 0.14;
    b.add("soil", new THREE.IcosahedronGeometry(0.006 + rnd() * 0.009, 0), [c[0] + Math.cos(a) * r, 0.317, c[2] + Math.sin(a) * r]);
  }
  const lp: number[] = [];
  const ln: number[] = [];
  const lu: number[] = [];
  const li: number[] = [];
  const leaf = (p: THREE.Vector3, d: THREE.Vector3) => {
    const len = 0.026 + rnd() * 0.02;
    const side = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(d).normalize();
    const w = len * 0.17;
    const nn = d.clone().cross(side).normalize();
    if (nn.y < 0) nn.negate();
    const k = lp.length / 3;
    const mid = p.clone().addScaledVector(d, len * 0.5);
    const tip = p.clone().addScaledVector(d, len).addScaledVector(nn, -len * 0.12);
    for (const q of [p, mid.clone().addScaledVector(side, w), tip, mid.clone().addScaledVector(side, -w)]) {
      lp.push(q.x, q.y, q.z);
      ln.push(nn.x, nn.y, nn.z);
      lu.push(0, 0);
    }
    li.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const grow = (p: THREE.Vector3, d: THREE.Vector3, len: number, r: number, depth: number) => {
    const e = p.clone().addScaledVector(d, len);
    e.x = Math.max(0.05, e.x);
    e.z = Math.max(0.05, e.z);
    b.rod("bark", [p.x, p.y, p.z], [e.x, e.y, e.z], r, depth > 2 ? 7 : 5);
    if (depth <= 3) {
      const n = depth === 0 ? 10 : 7;
      for (let i = 0; i < n; i++) {
        const t = rnd();
        const q = p.clone().lerp(e, t);
        const o = new THREE.Vector3(rnd() - 0.5, rnd() * 0.7 - 0.12, rnd() - 0.5).normalize();
        leaf(q, o.lerp(d, 0.35).normalize());
      }
    }
    if (depth === 0) return;
    const kids = depth > 2 ? 2 + (rnd() < 0.5 ? 1 : 0) : 2;
    for (let i = 0; i < kids; i++) {
      const o = new THREE.Vector3(rnd() - 0.5, rnd() * 0.5, rnd() - 0.5).multiplyScalar(1.1);
      grow(e, d.clone().add(o).normalize(), len * (0.66 + rnd() * 0.2), r * 0.66, depth - 1);
    }
  };
  for (const [dx, dz, tx, tz] of [[-0.012, 0.01, -0.07, 0.1], [0.018, -0.01, 0.09, -0.02], [0, 0.02, 0.0, 0.03]] as [number, number, number, number][])
    grow(new THREE.Vector3(c[0] + dx, 0.3, c[2] + dz), new THREE.Vector3(tx, 1, tz).normalize(), 0.27 + rnd() * 0.05, 0.0068, 5);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(ln, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(lu, 2));
  g.setIndex(li);
  b.add("leaf", g);

  // watering can: slim spout, tall loop handle
  const w: V3 = [0.83, 0, 0.17];
  b.add("black", latheGeo([[0, 0.002], [0.05, 0.002], [0.053, 0.006], [0.052, 0.125], [0.048, 0.128], [0.03, 0.128], [0.028, 0.115]] as [number, number][], 40), w);
  const hd: [number, number] = [0.8, -0.6]; // handle plane, roughly facing the camera
  const H2 = (a: number, y: number): V3 => [w[0] + hd[0] * a, y, w[2] + hd[1] * a];
  b.add("black", tubeGeo([H2(0.05, 0.045), H2(0.072, 0.05), H2(0.076, 0.14), H2(0.055, 0.205), H2(0.0, 0.232), H2(-0.045, 0.205), H2(-0.052, 0.125)], 0.0046, 8, 60, 0.5));
  b.add("black", cone(H2(-0.045, 0.03), H2(-0.155, 0.205), 0.011, 0.0055, 12));
}

/* --------------------------------------------------------------- assemble */

function groundPlane() {
  const lines = (lo: number, hi: number) => {
    const out: number[] = [];
    let q = lo;
    while (q < hi) {
      out.push(q);
      const d = Math.max(0, -0.4 - q, q - 4.4);
      q += 0.07 + d * 0.09;
    }
    out.push(hi);
    return out;
  };
  const xs = lines(-9, 13);
  const zs = lines(-9, 15);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const z of zs) for (const x of xs) pos.push(x, -SLAB - 0.001, z), nor.push(0, 1, 0), uv.push(x, z);
  const n = xs.length;
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const q = j * n + i;
      idx.push(q, q + n, q + 1, q + 1, q + n, q + n + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function buildRoom(tex: Textures): Room {
  const mats = makeMaterials(tex);
  const root = new THREE.Group();
  const b = new Builder();
  shell(b);
  decor(b);
  bed(b);
  desk(b);
  chairBase(b);
  sofa(b);
  lounge(b);
  sideboard(b);
  plants(b);
  b.finish(root, mats);

  const chair = new THREE.Group();
  chair.position.set(...CHAIR);
  chairTop(b);
  b.finish(chair, mats);
  root.add(chair);

  const vg = new THREE.CylinderGeometry(0.137, 0.137, 0.0035, 80, 1);
  const vinyl = new THREE.Mesh(vg, mats.vinyl);
  vinyl.position.set(2.615 - 0.045 * Math.cos(0.05), 0.6115, 0.222 + 0.045 * Math.sin(0.05));
  vinyl.userData.bake = true;
  root.add(vinyl);

  // squiggle on the laptop lid
  const logo: V3[] = [];
  for (let i = 0; i <= 26; i++) {
    const k = i / 26;
    logo.push([0.03 - k * 0.06, Math.sin(k * Math.PI * 5.2 + 0.5) * 0.017 * (1 - k * 0.45), 0]);
  }
  const mark = new THREE.Mesh(tubeGeo(logo, 0.0028, 6, 70, 0.5), new THREE.MeshBasicMaterial({ color: 0xf4f4f2 }));
  mark.scale.z = 0.25;
  mark.rotation.x = 0.42;
  mark.position.set(0.82, 0.701 + Math.cos(0.42) * 0.13 - Math.sin(0.42) * 0.0038, 3.582 + Math.sin(0.42) * 0.13 + Math.cos(0.42) * 0.0038);
  root.add(mark);

  // plain solid cores that keep sunlight from leaking through wall joints
  const core = new THREE.MeshBasicMaterial({ color: 0x5c5b56, side: THREE.DoubleSide });
  const solid = (a: V3, b: V3) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b[0] - a[0], b[1] - a[1], b[2] - a[2]), core);
    m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.castShadow = true;
    root.add(m);
  };
  const e = 0.012;
  const { x0, x1, y0, y1 } = WIN;
  solid([-T, -SLAB, -T + e], [S - e, y0 - e, -e]);
  solid([-T, y1 + e, -T + e], [S - e, H - e, -e]);
  solid([-T, -SLAB, -T + e], [x0 - e, H - e, -e]);
  solid([x1 + e, -SLAB, -T + e], [S - e, H - e, -e]);
  solid([-T, -SLAB, -T + e], [-e, H - e, S - e]);
  solid([-T, -SLAB, -T + e], [S - e, -e, S - e]);

  const ground = new THREE.Mesh(groundPlane());
  ground.name = "ground";
  ground.userData.bake = true;
  ground.userData.ground = true;
  root.add(ground);

  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(WIN.x1 - WIN.x0, WIN.y1 - WIN.y0),
    new THREE.MeshBasicMaterial({ map: tex.branches ?? null })
  );
  backdrop.position.set((WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, -T + 0.012);
  root.add(backdrop);

  const globe = new THREE.Mesh(new THREE.SphereGeometry(GLOBE.r, 48, 32));
  globe.position.set(...GLOBE.p);
  root.add(globe);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(BULB.r, 32, 22));
  bulb.position.set(...BULB.p);
  root.add(bulb);

  return { root, chair, vinyl, ground, backdrop, globe, bulb };
}
