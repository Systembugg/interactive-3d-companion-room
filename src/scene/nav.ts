import { S } from "./room";

/** Simple floor navigation: straight lines where possible, hand-placed waypoints otherwise. */
type P = [number, number];

const R = 0.18;
const rects: [number, number, number, number][] = [
  [0.1, 3.41, 1.54, 3.95],
  [0.1, 0.74, 1.72, 2.0],
  [2.355, 2.07, 3.02, 3.34],
  [2.1, 0, 3.99, 0.47],
];
const circles: [number, number, number][] = [
  [0.86, 3.02, 0.3],
  [3.56, 3.045, 0.345],
  [3.2, 3.64, 0.1],
  [0.42, 0.4, 0.17],
  [0.83, 0.17, 0.06],
];
const nodes: P[] = [
  [1.55, 2.72], [1.55, 2.38], [2.03, 2.4], [2.03, 1.85], [2.2, 1.76], [3.05, 1.76], [3.24, 1.7], [3.72, 1.14],
  [3.45, 0.86], [2.62, 0.86], [2.03, 0.95], [2.03, 1.4], [3.24, 2.1], [3.23, 2.4], [1.9, 3.1], [1.95, 3.62], [2.65, 3.62], [3.78, 2.3], [3.85, 1.7], [1.3, 0.4],
];

export function free(x: number, z: number, r = R) {
  if (x < 0.2 || z < 0.2 || x > S - 0.17 || z > S - 0.17) return false;
  for (const [a, b, c, d] of rects) {
    const dx = Math.max(a - x, 0, x - c);
    const dz = Math.max(b - z, 0, z - d);
    if (Math.hypot(dx, dz) < r) return false;
  }
  return circles.every(([a, b, c]) => Math.hypot(x - a, z - b) > c + r);
}

function clear(a: P, b: P) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.ceil(d / 0.04);
  for (let i = 1; i < n; i++) if (!free(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, R - 0.03)) return false;
  return true;
}

export function route(from: P, to: P): P[] {
  if (clear(from, to)) return [to];
  const pts = [from, to, ...nodes];
  const dist = pts.map(() => Infinity);
  const prev = pts.map(() => -1);
  const done = pts.map(() => false);
  dist[0] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < pts.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === 1) break;
    done[u] = true;
    for (let v = 0; v < pts.length; v++) {
      if (done[v]) continue;
      const d = dist[u] + Math.hypot(pts[u][0] - pts[v][0], pts[u][1] - pts[v][1]);
      if (d < dist[v] && clear(pts[u], pts[v])) (dist[v] = d), (prev[v] = u);
    }
  }
  if (dist[1] === Infinity) return [to];
  const out: P[] = [];
  for (let k = 1; k > 0; k = prev[k]) out.unshift(pts[k]);
  return out;
}

/** Nearest walkable point to a tap on the floor. */
export function nearest(x: number, z: number): P {
  if (free(x, z)) return [x, z];
  for (let r = 0.05; r < 2; r += 0.05)
    for (let a = 0; a < 24; a++) {
      const p: P = [x + Math.cos((a / 24) * 6.283) * r, z + Math.sin((a / 24) * 6.283) * r];
      if (free(p[0], p[1])) return p;
    }
  return [3.72, 1.14];
}
