// Offline light baker. Path-traces sky, bounced sun and lamp light for every vertex
// of the room and writes src/assets/bake.bin.  Usage: node scripts/bake.mjs [samples]
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildSync } from "esbuild";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RANGE = 2;

async function load() {
  const out = path.join(root, "node_modules/.bake/room.mjs");
  if (isMainThread) {
    mkdirSync(path.dirname(out), { recursive: true });
    buildSync({ entryPoints: [path.join(root, "src/scene/room.ts")], bundle: true, format: "esm", platform: "node", outfile: out, external: ["three", "three/*"], logLevel: "error" });
  }
  return import(out);
}

const M = await load();
const room = M.buildRoom({});
room.root.updateMatrixWorld(true);

const items = [];
room.root.traverse((o) => o.isMesh && o.userData.bake && items.push(o));
const P = [], N = [], I = [], A = [], open = [];
const verts = [];
let base = 0;
for (const m of items) {
  const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, ix = m.geometry.index;
  const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  const v = new THREE.Vector3();
  const clear = !m.userData.ground && m.material.userData.clear;
  const alb = m.userData.ground ? 0.85 : m.material.userData.albedo;
  const two = m.userData.ground || m.material.side === THREE.DoubleSide || m.name === "duvet";
  verts.push({ start: base, count: p.count, ground: !!m.userData.ground, index: ix.array });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); P.push(v.x, v.y, v.z);
    v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z);
  }
  if (!clear) for (let i = 0; i < ix.count; i += 3) { I.push(base + ix.getX(i), base + ix.getX(i + 1), base + ix.getX(i + 2)); A.push(Math.min(alb, 0.9)); open.push(two); }
  base += p.count;
}
const total = base;

if (isMainThread) {
  const spp = +(process.argv[2] ?? 96);
  const T = Math.max(1, os.cpus().length);
  console.log(`verts ${total}  tris ${I.length / 3}  meshes ${items.length}  spp ${spp}  threads ${T}`);
  const shared = new SharedArrayBuffer(total * 3 * 4), bad = new SharedArrayBuffer(total), next = new SharedArrayBuffer(4);
  const t0 = Date.now();
  await Promise.all(Array.from({ length: T }, () => new Promise((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { shared, bad, next, spp } });
    w.on("error", no); w.on("exit", ok);
  })));
  console.log("traced in", ((Date.now() - t0) / 1000).toFixed(0) + "s");
  const E = new Float32Array(shared), B = new Uint8Array(bad);
  for (const it of verts) {
    const adj = new Map(), link = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
    for (let i = 0; i < it.index.length; i += 3) { const [a, b, c] = [it.index[i], it.index[i + 1], it.index[i + 2]].map((q) => q + it.start); link(a, b); link(a, c); link(b, a); link(b, c); link(c, a); link(c, b); }
    // fill vertices buried inside other objects from their neighbours
    for (let pass = 0; pass < 6; pass++) { const fix = []; for (const [a, s] of adj) if (B[a]) { let k = 0, r = [0, 0, 0]; for (const q of s) if (!B[q]) { k++; for (let c = 0; c < 3; c++) r[c] += E[q * 3 + c]; } if (k) fix.push([a, r.map((x) => x / k)]); } for (const [a, r] of fix) { B[a] = 0; E.set(r, a * 3); } }
    // light edge-aware smoothing
    for (let pass = 0; pass < (it.ground ? 1 : 2); pass++) { const src = E.slice(it.start * 3, (it.start + it.count) * 3); for (const [a, s] of adj) { let w = 1, r = [0, 1, 2].map((c) => src[(a - it.start) * 3 + c]); for (const q of s) { const d = N[a * 3] * N[q * 3] + N[a * 3 + 1] * N[q * 3 + 1] + N[a * 3 + 2] * N[q * 3 + 2]; const k = Math.max(0, d - 0.6) * 0.9; w += k; for (let c = 0; c < 3; c++) r[c] += k * src[(q - it.start) * 3 + c]; } for (let c = 0; c < 3; c++) E[a * 3 + c] = r[c] / w; } }
  }
  const out = new Uint8Array(total * 3);
  const mean = [0, 0, 0];
  for (let i = 0; i < total * 3; i++) { out[i] = Math.round(Math.sqrt(Math.min(1, E[i] / RANGE)) * 255); mean[i % 3] += E[i] / total; }
  writeFileSync(path.join(root, "src/assets/bake.bin"), out);
  console.log("bake.bin", (out.length / 1024).toFixed(0) + "KB", "mean", mean.map((x) => x.toFixed(3)).join(" "));
} else {
  const { shared, bad, next, spp } = workerData;
  const E = new Float32Array(shared), Bd = new Uint8Array(bad), ctr = new Int32Array(next);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1));
  const bvh = new MeshBVH(g, { indirect: true, maxLeafTris: 6 });
  const ray = new THREE.Ray();
  const cast = (ox, oy, oz, dx, dy, dz) => { ray.origin.set(ox, oy, oz); ray.direction.set(dx, dy, dz); return bvh.raycastFirst(ray, THREE.DoubleSide); };
  const L = M.SUN_DIR.clone().negate();
  const lamps = [{ p: M.GLOBE.p, r: M.GLOBE.r, e: 2.4 }, { p: M.BULB.p, r: M.BULB.r, e: 17 }];
  const cosDir = (n, u1, u2) => { const r = Math.sqrt(u1), ph = 6.283185307 * u2, x = r * Math.cos(ph), y = r * Math.sin(ph), z = Math.sqrt(Math.max(0, 1 - u1)); const s = n[2] >= 0 ? 1 : -1, a = -1 / (s + n[2]), b = n[0] * n[1] * a; return [x * (1 + s * n[0] * n[0] * a) + y * b + z * n[0], x * s * b + y * (s + n[1] * n[1] * a) + z * n[1], -x * s * n[0] - y * n[1] + z * n[2]]; };
  const lampAt = (p, n) => { let e = 0; for (const l of lamps) { let dx = l.p[0] - p[0], dy = l.p[1] - p[1], dz = l.p[2] - p[2]; const ju = Math.random() * 2 - 1, jp = Math.random() * 6.283, js = Math.sqrt(1 - ju * ju); dx += js * Math.cos(jp) * l.r * 0.8; dy += ju * l.r * 0.8; dz += js * Math.sin(jp) * l.r * 0.8; const d = Math.hypot(dx, dy, dz); const c = (dx * n[0] + dy * n[1] + dz * n[2]) / d; if (c <= 0) continue; const h = cast(p[0], p[1], p[2], dx / d, dy / d, dz / d); if (h && h.distance < d - 0.01) continue; e += (l.e * c * l.r * l.r) / Math.max(d * d, l.r * l.r); } return e; };
  const EPS = 1.5e-3;
  const CH = 256;
  for (;;) {
    const from = Atomics.add(ctr, 0, CH); if (from >= total) break;
    for (let v = from; v < Math.min(total, from + CH); v++) {
      const n = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
      const o = [P[v * 3] + n[0] * EPS, P[v * 3 + 1] + n[1] * EPS, P[v * 3 + 2] + n[2] * EPS];
      const isG = verts.some((q) => q.ground && v >= q.start && v < q.start + q.count);
      const r1 = Math.random(), r2 = Math.random();
      let R = 0, G = 0, B = 0, inside = 0;
      for (let s = 0; s < spp; s++) {
        let u1 = (s + 0.5) / spp + r1; u1 -= Math.floor(u1);
        let x = s, u2 = 0, f = 0.5; while (x) { if (x & 1) u2 += f; x >>= 1; f *= 0.5; } u2 += r2; u2 -= Math.floor(u2);
        let d = cosDir(n, u1, u2), p = o, thr = 1;
        for (let b = 0; b < 4; b++) {
          const h = cast(p[0], p[1], p[2], d[0], d[1], d[2]);
          if (!h) { R += thr * (d[1] > -0.02 ? 1 - 0.38 * Math.max(0, d[2]) : 0.7); break; }
          const fn = h.face.normal; let nn = [fn.x, fn.y, fn.z];
          if (nn[0] * d[0] + nn[1] * d[1] + nn[2] * d[2] > 0) { if (!open[h.faceIndex]) { if (b === 0) inside++; break; } nn = nn.map((q) => -q); }
          if (isG) break;
          thr *= A[h.faceIndex];
          p = [h.point.x + nn[0] * EPS, h.point.y + nn[1] * EPS, h.point.z + nn[2] * EPS];
          const c = nn[0] * L.x + nn[1] * L.y + nn[2] * L.z;
          if (c > 0 && !cast(p[0], p[1], p[2], L.x, L.y, L.z)) G += thr * c;
          B += thr * Math.min(0.25, lampAt(p, nn));
          if (thr < 0.02) break;
          d = cosDir(nn, Math.random(), Math.random());
        }
      }
      R /= spp; G /= spp; B /= spp;
      if (isG) { G = 0; for (let s = 0; s < 32; s++) { const j = 0.022, jx = (Math.random() - 0.5) * j * 2, jy = (Math.random() - 0.5) * j * 2, jz = (Math.random() - 0.5) * j * 2; const l = Math.hypot(L.x + jx, L.y + jy, L.z + jz); if (!cast(o[0], o[1], o[2], (L.x + jx) / l, (L.y + jy) / l, (L.z + jz) / l)) G += 1 / 32; const M2 = M.sunAt(11.5).negate(); const q = Math.hypot(M2.x + jx, M2.y + jy, M2.z + jz); if (!cast(o[0], o[1], o[2], (M2.x + jx) / q, (M2.y + jy) / q, (M2.z + jz) / q)) B += 1 / 32; } R = Math.min(1, R * 1.17); }
      else { let e = 0; for (let s = 0; s < 40; s++) e += lampAt(o, n); B += e / 40; }
      if (inside > spp * 0.35) Bd[v] = 1;
      E[v * 3] = R; E[v * 3 + 1] = G; E[v * 3 + 2] = B;
    }
  }
  parentPort.close();
}
