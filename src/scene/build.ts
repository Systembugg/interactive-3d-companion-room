import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Deterministic PRNG: the offline bake and the browser must build identical meshes. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type V3 = [number, number, number];
type HeightFn = (x: number, z: number) => number;

export interface BoxOpts {
  /** corner radius */
  r?: number;
  /** max edge length of the tessellation */
  res?: number;
  /** which faces to emit, e.g. "XYZ" for positive faces, "xyz" for negative */
  faces?: string;
  rot?: V3;
  /** metres covered by one texture tile */
  tile?: number;
  /** displacement of the top face (tufting) */
  top?: HeightFn;
}

function axis(size: number, r: number, res: number): number[] {
  const h = size / 2;
  const out: number[] = [];
  const inner = size - 2 * r;
  const n = Math.max(1, Math.ceil(inner / res));
  if (r > 0) out.push(-h, -h + r * 0.28, -h + r * 0.62);
  for (let i = 0; i <= n; i++) out.push(-h + r + (inner * i) / n);
  if (r > 0) out.push(h - r * 0.62, h - r * 0.28, h);
  return out;
}

let uvSeed = 0;

/** Tessellated (optionally rounded, optionally tufted) box centred on the origin. */
export function boxGeo(w: number, h: number, d: number, o: BoxOpts = {}): THREE.BufferGeometry {
  const size = [w, h, d];
  const r = Math.min(o.r ?? 0, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const res = o.res ?? 0.12;
  const faces = o.faces ?? "xXyYzZ";
  const tile = o.tile ?? 0.9;
  const ax = size.map((s) => axis(s, r, res));
  const long = size.indexOf(Math.max(...size));
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  uvSeed = (uvSeed + 0.377) % 1;
  for (let a = 0; a < 3; a++) {
    for (const s of [-1, 1]) {
      const ch = "xyz"[a];
      if (!faces.includes(s < 0 ? ch : ch.toUpperCase())) continue;
      const u = (a + 1) % 3;
      const v = (a + 2) % 3;
      const U = ax[u];
      const V = ax[v];
      const base = pos.length / 3;
      for (const pv of V)
        for (const pu of U) {
          const p = [0, 0, 0];
          p[a] = (s * size[a]) / 2;
          p[u] = pu;
          p[v] = pv;
          let n = [0, 0, 0];
          n[a] = s;
          if (r > 0) {
            const c = p.map((q, i) => Math.max(-(size[i] / 2 - r), Math.min(size[i] / 2 - r, q)));
            const e = p.map((q, i) => q - c[i]);
            const l = Math.hypot(e[0], e[1], e[2]);
            n = e.map((q) => q / l);
            for (let i = 0; i < 3; i++) p[i] = c[i] + n[i] * r;
          }
          if (o.top && n[1] > 0.02) {
            const k = n[1];
            const e = 0.002;
            const gx = (o.top(p[0] + e, p[2]) - o.top(p[0] - e, p[2])) / (2 * e);
            const gz = (o.top(p[0], p[2] + e) - o.top(p[0], p[2] - e)) / (2 * e);
            p[1] += o.top(p[0], p[2]) * k;
            const m = [n[0] - gx * k, n[1], n[2] - gz * k];
            const l = Math.hypot(m[0], m[1], m[2]);
            n = m.map((q) => q / l);
          }
          pos.push(p[0], p[1], p[2]);
          nor.push(n[0], n[1], n[2]);
          const alongV = v === long;
          uv.push((alongV ? pv : pu) / tile + uvSeed, (alongV ? pu : pv) / tile + uvSeed * 2.3);
        }
      const nu = U.length;
      for (let j = 0; j < V.length - 1; j++)
        for (let i = 0; i < nu - 1; i++) {
          const q = base + j * nu + i;
          if (s > 0) idx.push(q, q + 1, q + nu, q + 1, q + nu + 1, q + nu);
          else idx.push(q, q + nu, q + 1, q + 1, q + nu, q + nu + 1);
        }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Button-tufted height profile with nx by nz cells. */
export function tuft(w: number, d: number, nx: number, nz: number, depth: number): HeightFn {
  return (x, z) => {
    const u = (x / w + 0.5) * nx;
    const v = (z / d + 0.5) * nz;
    const su = Math.abs(Math.sin(Math.PI * u));
    const sv = Math.abs(Math.sin(Math.PI * v));
    const seam = Math.min(1, Math.pow(su, 0.55)) * Math.min(1, Math.pow(sv, 0.55));
    const button = (1 - su) * (1 - sv);
    return depth * (seam - 0.75) - depth * 1.1 * Math.pow(button, 5);
  };
}

/** Smooth upholstery with a few deep buttons. */
export function buttons(w: number, d: number, pts: [number, number][], depth: number): HeightFn {
  return (x, z) => {
    const u = (2 * x) / w;
    const v = (2 * z) / d;
    let h = -0.006 * (u * u + v * v);
    for (const [a, b] of pts) {
      const q = Math.hypot(x - a, z - b);
      h -= depth * Math.exp(-(q * q) / 0.0011) + depth * 0.5 * Math.exp(-(q * q) / 0.00008);
    }
    return h;
  };
}

export function rodGeo(a: V3, b: V3, r: number, seg = 10, flat = 1): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, Math.max(1, Math.ceil(len / 0.12)));
  if (flat !== 1) g.scale(flat, 1, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}

export function tubeGeo(pts: V3[], r: number, seg = 10, steps = 40, tension = 0.3): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(...p)),
    false,
    "catmullrom",
    tension
  );
  return new THREE.TubeGeometry(c, steps, r, seg, false);
}

export function latheGeo(points: [number, number][], seg = 40): THREE.BufferGeometry {
  // orient the profile so that the surface always faces outwards
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    area += x0 * y1 - x1 * y0;
  }
  const profile = area < 0 ? [...points].reverse() : points;
  return new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)),
    seg
  );
}

export function ballGeo(r: number, seg = 16): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)));
}

/** Collects geometry per material and merges it into a few meshes. */
export class Builder {
  private parts = new Map<string, THREE.BufferGeometry[]>();

  add(key: string, g: THREE.BufferGeometry, at: V3 = [0, 0, 0], rot?: V3) {
    let geo = g;
    if (!geo.index) geo = mergeVertices(geo);
    for (const n of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(n)) geo.deleteAttribute(n);
    if (rot) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    geo.translate(...at);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key)!.push(geo);
    return geo;
  }

  box(key: string, w: number, h: number, d: number, at: V3, o: BoxOpts = {}) {
    return this.add(key, boxGeo(w, h, d, o), at, o.rot);
  }

  /** box from min/max corners */
  span(key: string, a: V3, b: V3, o: BoxOpts = {}) {
    return this.box(
      key,
      b[0] - a[0],
      b[1] - a[1],
      b[2] - a[2],
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      o
    );
  }

  rod(key: string, a: V3, b: V3, r: number, seg = 10, flat = 1) {
    return this.add(key, rodGeo(a, b, r, seg, flat));
  }

  path(key: string, pts: V3[], r: number, seg = 10) {
    for (let i = 0; i < pts.length - 1; i++) this.rod(key, pts[i], pts[i + 1], r, seg);
    for (const p of pts) this.add(key, ballGeo(r, 10), p);
  }

  finish(parent: THREE.Object3D, mats: Record<string, THREE.Material>) {
    for (const [key, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      if (!merged) throw new Error("merge failed: " + key);
      if (key === "concrete" || key === "sill") worldUV(merged, 1.7);
      const mesh = new THREE.Mesh(merged, mats[key]);
      mesh.name = key;
      mesh.castShadow = !["glass", "smoke", "rug", "stripe", "cover", "lid"].includes(key);
      mesh.receiveShadow = true;
      mesh.userData.bake = true;
      parent.add(mesh);
    }
    this.parts.clear();
  }
}

function worldUV(g: THREE.BufferGeometry, tile: number) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    if (ay >= ax && ay >= az) uv.setXY(i, x / tile, z / tile);
    else if (ax >= az) uv.setXY(i, z / tile + 0.37, y / tile + 0.21);
    else uv.setXY(i, x / tile + 0.63, y / tile + 0.48);
  }
}
