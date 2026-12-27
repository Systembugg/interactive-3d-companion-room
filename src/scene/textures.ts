import * as THREE from "three";
import { rng } from "./build";
import type { Textures } from "./materials";
import concreteUrl from "../assets/concrete.jpg";
import walnutUrl from "../assets/walnut.jpg";
import artUrl from "../assets/art.jpg";
import branchesUrl from "../assets/branches.jpg";

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, color = true) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noise(size: number, cell: number, seed: number, contrast: number) {
  return canvas(size, size, (c) => {
    const r = rng(seed);
    const img = c.createImageData(size, size);
    const n = Math.floor(size / cell);
    const g = Float32Array.from({ length: n * n }, () => r());
    const at = (x: number, y: number) => g[((x + n) % n) + n * ((y + n) % n)];
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = x / cell, fy = y / cell;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const u = fx - ix, v = fy - iy;
        const s = u * u * (3 - 2 * u), q = v * v * (3 - 2 * v);
        const val = (at(ix, iy) * (1 - s) + at(ix + 1, iy) * s) * (1 - q) + (at(ix, iy + 1) * (1 - s) + at(ix + 1, iy + 1) * s) * q;
        const o = (y * size + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 128 + (val - 0.5) * contrast + (r() - 0.5) * contrast * 0.4;
        img.data[o + 3] = 255;
      }
    c.putImageData(img, 0, 0);
  }, false);
}

const NAVY = "#22243a";
const CREAM = "#dedbd3";

/** Pattern of ever smaller triangles, as on the book in the video. */
function triangles(c: CanvasRenderingContext2D, w: number, h: number, a: string, b: string) {
  c.fillStyle = a;
  c.fillRect(0, 0, w, h);
  const tri = (x: number, y: number, s: number) => {
    c.fillStyle = b;
    c.beginPath();
    c.moveTo(x, y + s);
    c.lineTo(x + s, y);
    c.lineTo(x + s, y + s);
    c.fill();
  };
  const u = w / 4;
  c.fillStyle = b;
  c.fillRect(0, 0, u, u * 2);
  c.fillStyle = a;
  c.beginPath();
  c.moveTo(0, u * 0.9);
  c.lineTo(u, 0);
  c.lineTo(u, u * 0.0);
  c.lineTo(0, 0);
  c.fill();
  c.fillStyle = b;
  c.beginPath();
  c.moveTo(u, u * 2);
  c.lineTo(w, 0);
  c.lineTo(w, u * 2);
  c.fill();
  const split = (x: number, y: number, s: number, d: number) => {
    if (d === 0) return tri(x, y, s);
    const k = s / 2;
    split(x, y, k, 0);
    split(x + k, y, k, 0);
    split(x, y + k, k, 0);
    split(x + k, y + k, k, d - 1);
  };
  split(0, u * 2, u * 2, 1);
  split(u * 2, u * 2, u * 2, 3);
  split(0, u * 4, u * 2, 1);
  split(u * 2, u * 4, u * 2, 2);
}

export const bookCover = () =>
  canvas(300, 410, (c) => {
    triangles(c, 300, 410, CREAM, NAVY);
    c.fillStyle = NAVY;
    c.font = "500 15px 'Archivo Variable', Helvetica, Arial, sans-serif";
    c.fillText("The Shape", 84, 28);
    c.fillText("of Stillness", 84, 46);
  });

export const bookPage = (seed: number) =>
  canvas(300, 410, (c) => {
    c.fillStyle = "#d9d6cd";
    c.fillRect(0, 0, 300, 410);
    if (seed === 0) {
      c.save();
      c.translate(24, 24);
      triangles(c, 252, 362, "#c9c6be", "#77767a");
      c.restore();
    } else {
      c.fillStyle = "#8b8983";
      for (let y = 46; y < 370; y += 13) c.fillRect(34, y, 180 + ((y * 37) % 52), 3);
    }
  });

export function loadTextures(): Promise<Textures> {
  const L = new THREE.TextureLoader();
  const img = (url: string, wrap = true) =>
    L.loadAsync(url).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    });
  const pile = noise(256, 2, 4, 200);
  const leather = noise(256, 8, 9, 120);
  for (const t of [pile, leather]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const bookB = canvas(300, 400, (c) => {
    c.fillStyle = "#2b2438";
    c.fillRect(0, 0, 300, 400);
    c.fillStyle = "#8d888c";
    c.font = "900 78px 'Archivo Variable', 'Arial Black', sans-serif";
    c.save();
    c.translate(18, 92);
    c.scale(1.04, 1.12);
    ["2001", "SPACE", "ODYS", "SEY"].forEach((w, i) => c.fillText(w, 0, i * 72));
    c.restore();
    c.fillStyle = "#2b2438";
    for (let i = 0; i < 26; i++) {
      c.beginPath();
      c.arc((i * 71) % 290, 36 + ((i * 47) % 300), 3 + (i % 4) * 2.2, 0, 7);
      c.fill();
    }
    c.fillStyle = "#8f8a90";
    c.fillRect(18, 372, 190, 7);
  });
  const record = canvas(512, 512, (c) => {
    c.fillStyle = "#121212";
    c.fillRect(0, 0, 512, 512);
    for (let r = 250; r > 92; r -= 2.2) {
      const v = 16 + ((r * 7919) % 17);
      c.strokeStyle = `rgb(${v},${v},${v})`;
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(256, 256, r, 0, 7);
      c.stroke();
    }
    for (const r of [214, 176, 132]) {
      c.strokeStyle = "#090909";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(256, 256, r, 0, 7);
      c.stroke();
    }
    c.fillStyle = "#33332f";
    c.beginPath();
    c.arc(256, 256, 84, 0, 7);
    c.fill();
    c.fillStyle = "#a9a69d";
    c.font = "700 20px 'Archivo Variable', Arial, sans-serif";
    c.fillText("SLOW", 200, 226);
    c.fillText("ROOM", 252, 300);
    c.beginPath();
    c.arc(256, 256, 5, 0, 7);
    c.fill();
  });
  return Promise.all([img(concreteUrl), img(walnutUrl), img(artUrl, false), img(branchesUrl, false)]).then(
    ([concrete, walnut, art, branches]) => ({ concrete, walnut, art, branches, pile, leather, bookA: undefined, bookB, record })
  );
}
