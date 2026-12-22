/** Turns a body outline into a lit, textured mesh: halo, fill, cobbled rim, decorations. */
import { TAU, clamp, lerp, noise2, rng } from '../core/math.ts';
import { BOUNCE, ICE, SPIKE } from '../game/shapes.ts';
import type { Body } from '../game/sim.ts';
import { MeshData, mixHex, rgba, shade } from './gl.ts';
import type { GL, Mesh } from './gl.ts';

export interface Palette { top: number; bot: number; glow: number; rock: number; base: number; dark: number; accent: number }
export const PALETTES: Palette[] = [
  { top: 0x1f4a50, bot: 0x112c36, glow: 0x3f8f92, rock: 0x2c5a60, base: 0xe39c60, dark: 0xb8622f, accent: 0xff8a4c },
  { top: 0x17554f, bot: 0x0b2a32, glow: 0x5fd08a, rock: 0x1f6058, base: 0x347961, dark: 0x1d4f45, accent: 0x8fe05a },
  { top: 0x34608f, bot: 0x14274d, glow: 0x9fd8ff, rock: 0x4274a4, base: 0x89cee3, dark: 0x4f96bd, accent: 0xbff2ff },
  { top: 0x2c4257, bot: 0x121a2b, glow: 0xff8f5e, rock: 0x3b5068, base: 0x754966, dark: 0x4a2a45, accent: 0xffb14a },
  { top: 0x2c1f5e, bot: 0x0b0a22, glow: 0xc05cff, rock: 0x3b2c74, base: 0x544073, dark: 0x33255a, accent: 0xf26bff },
];

/** Ear clipping; outlines here are small (≲150 points) and simple. */
export function triangulate(p: Float32Array): number[] {
  const n = p.length / 2, idx = Array.from({ length: n }, (_, i) => i), out: number[] = [];
  const cross = (a: number, b: number, c: number) => (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (p[c * 2] - p[a * 2]);
  let guard = n * n;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(a, b, c) <= 0) continue;
      let ear = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        if (cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0) { ear = false; break; }
      }
      if (ear) { out.push(a, b, c); idx.splice(i, 1); clipped = true; break; }
    }
    if (!clipped) idx.splice(0, 1);
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

export function terrainMesh(gl: GL, b: Body): Mesh {
  const { pts: p, n } = b, pal = PALETTES[b.biome], r = rng(b.seed * 7919 + 13);
  const { wu, wv } = gl.atlas;
  const halo = new MeshData(), fill = new MeshData(), edge = new MeshData(), deco = new MeshData();
  const H = b.y1 - b.y0, W = b.x1 - b.x0, thick = Math.min(W, H);

  // Smoothed outward normals.
  const nx = new Float32Array(n), ny = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, c = (i + 1) % n;
    const tx = p[c * 2] - p[a * 2], ty = p[c * 2 + 1] - p[a * 2 + 1], l = Math.hypot(tx, ty) || 1;
    nx[i] = ty / l; ny[i] = -tx / l;
  }
  // Light comes from above; the underside falls into shade.
  const light = (i: number) => clamp(0.86 - ny[i] * 0.2 - nx[i] * 0.05, 0.6, 1.06);
  const grey = (k: number, a = 1) => { const v = Math.round(clamp(k, 0, 1) * 255); return rgba((v << 16) | (v << 8) | v, a); };
  const flat = (m: MeshData, x: number, y: number, c: number) => m.v(x, y, wu, wv, c);

  // Halo: soft dark aura that lifts the island off the sky.
  const h0 = rgba(0x030d14, 0.34), h1 = rgba(0x030d14, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, d = 46, oy = 12;
    const q = [p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1], p[j * 2] + nx[j] * d, p[j * 2 + 1] + ny[j] * d + oy, p[i * 2] + nx[i] * d, p[i * 2 + 1] + ny[i] * d + oy];
    flat(halo, q[0], q[1], h0); flat(halo, q[2], q[3], h0); flat(halo, q[4], q[5], h1);
    flat(halo, q[0], q[1], h0); flat(halo, q[4], q[5], h1); flat(halo, q[6], q[7], h1);
  }

  const fx = b.hx / 512, fy = b.hy / 512;
  for (const i of triangulate(p)) {
    const x = p[i * 2], y = p[i * 2 + 1];
    fill.v(x, y, x / 512 + fx, y / 512 + fy, grey(clamp(1 - ((y - b.y0) / Math.max(H, 260)) * 0.22, 0.7, 1)));
  }
  // Embedded pebbles, like the ones on the poster.
  const pebbles = Math.min(60, Math.floor((W * H) / 5200));
  for (let k = 0; k < pebbles; k++) {
    const x = b.x0 + r() * W, y = b.y0 + r() * H;
    let inside = false, near = 1e9;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = p[i * 2 + 1], yj = p[j * 2 + 1];
      if (yi > y !== yj > y && x < ((p[j * 2] - p[i * 2]) * (y - yi)) / (yj - yi) + p[i * 2]) inside = !inside;
      near = Math.min(near, Math.hypot(x - p[i * 2], y - yi));
    }
    if (!inside || near < 62) continue;
    const w = 7 + r() * 9, hh = w * 0.55, rot = r() - 0.5, s = 7;
    const col = rgba(pal.dark, 0.55), lit = rgba(shade(pal.dark, 1.25), 0.7);
    const pt = (a: number, m: number): [number, number] => { const ex = Math.cos(a) * w * m, ey = Math.max(-0.7, Math.sin(a)) * hh * m; return [x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot)]; };
    for (const [m, c, dy] of [[1, col, 0], [0.72, lit, -1.5]] as const)
      for (let i = 0; i < s; i++) {
        const [ax, ay] = pt((i / s) * TAU, m), [bx, by] = pt(((i + 1) / s) * TAU, m);
        for (const [vx, vy] of [[x, y + dy], [ax, ay + dy], [bx, by + dy]]) flat(deco, vx, vy, c);
      }
  }

  // Cobbled rim.
  const RIM = Math.min(76, thick * 0.44), OUT = 5;
  let per = 0;
  const at = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; per += Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); at[i + 1] = per; }
  const tiles = Math.max(1, Math.round(per / (RIM * 4))), u0 = r();
  const ring = (i: number, d: number): [number, number] => [p[i * 2] - nx[i] * d, p[i * 2 + 1] - ny[i] * d];
  // Inner rim wanders a little and dissolves into the fill, so islands never look framed.
  const wob = Float32Array.from({ length: n }, (_, i) => 0.86 + 0.28 * noise2(p[i * 2] / 60, p[i * 2 + 1] / 60, b.seed + 5));
  const rows = [[-OUT, 0.01, 1], [RIM * 0.55, 0.56, 1], [RIM * 0.78, 0.76, 0]];
  for (let k = 0; k < 2; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ua = (at[i] / per) * tiles + u0, ub = (at[i + 1] / per) * tiles + u0;
      const [d0, v0, a0] = rows[k], [d1, v1, a1] = rows[k + 1];
      const A = ring(i, d0 * (k ? wob[i] : 1)), B = ring(j, d0 * (k ? wob[j] : 1)), C = ring(j, d1 * wob[j]), D = ring(i, d1 * wob[i]);
      const la = light(i), lb = light(j), ka = k ? lerp(la, 0.92, 0.8) : la, kb = k ? lerp(lb, 0.92, 0.8) : lb;
      edge.v(A[0], A[1], ua, v0, grey(la, a0)); edge.v(B[0], B[1], ub, v0, grey(lb, a0)); edge.v(C[0], C[1], ub, v1, grey(kb, a1));
      edge.v(A[0], A[1], ua, v0, grey(la, a0)); edge.v(C[0], C[1], ub, v1, grey(kb, a1)); edge.v(D[0], D[1], ua, v1, grey(ka, a1));
    }

  // Per-edge materials and biome dressing.
  const strip = (i: number, out: number, inn: number, c0: number, c1: number) => {
    const j = (i + 1) % n, A = ring(i, -out), B = ring(j, -out), C = ring(j, inn), D = ring(i, inn);
    flat(deco, A[0], A[1], c0); flat(deco, B[0], B[1], c0); flat(deco, C[0], C[1], c1);
    flat(deco, A[0], A[1], c0); flat(deco, C[0], C[1], c1); flat(deco, D[0], D[1], c1);
  };
  const spear = (x: number, y: number, dx: number, dy: number, w: number, c: number, lit: number) => {
    const l = Math.hypot(dx, dy), px = (-dy / l) * w, py = (dx / l) * w;
    flat(deco, x - px, y - py, c); flat(deco, x + dx, y + dy, c); flat(deco, x + px * 0.15, y + py * 0.15, c);
    flat(deco, x + px * 0.15, y + py * 0.15, lit); flat(deco, x + dx, y + dy, lit); flat(deco, x + px, y + py, lit);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, m = b.mats[i];
    const mx = (p[i * 2] + p[j * 2]) / 2, my = (p[i * 2 + 1] + p[j * 2 + 1]) / 2, ex = (nx[i] + nx[j]) / 2, ey = (ny[i] + ny[j]) / 2;
    if (m === SPIKE) {
      const base = b.biome === 2 ? 0xc9f1ff : b.biome === 4 ? 0xe9b6ff : 0xfff0cf;
      for (const o of [-6.5, 6.5]) {
        const hgt = 29 + r() * 9, tx = -ey * o, ty = ex * o, lean = (r() - 0.5) * 7;
        spear(mx + tx - ex * 7, my + ty - ey * 7, ex * hgt - ey * lean, ey * hgt + ex * lean, 7.5, rgba(shade(base, 0.72)), rgba(base));
      }
      strip(i, 3, 9, rgba(pal.dark), rgba(pal.dark, 0));
    } else if (m === ICE) {
      strip(i, 7, 9, rgba(0xeafbff, 0.95), rgba(0x9fe4ff, 0.25));
      strip(i, 7.5, -4, rgba(0xffffff), rgba(0xffffff, 0.7));
      if (ey > 0.6 && r() < 0.55) spear(mx, my, 0, 16 + r() * 34, 6, rgba(0x9fdcf2), rgba(0xe6faff));
    } else if (m === BOUNCE) strip(i, 9, 6, rgba(0xff5fa8), rgba(0xff5fa8, 0.4));
    else if (b.kind === 'solid') {
      if (b.biome === 1 && ey < -0.6) {
        const k = 3;
        for (let q = 0; q < k; q++) { const f = (r() - 0.5) * 24, g = mixHex(0x4da04a, 0xa5e35c, r()); spear(mx - ey * f, my + ex * f + 6, (r() - 0.5) * 12, -(14 + r() * 13), 3.4, rgba(shade(g, 0.8)), rgba(g)); }
      } else if (b.biome === 1 && ey > 0.7 && r() < 0.16) {
        let x = mx, y = my; const len = 3 + Math.floor(r() * 5);
        for (let q = 0; q < len; q++) { const x2 = x + (r() - 0.5) * 9, y2 = y + 17; spear(x, y, x2 - x, y2 - y + 3, 3, rgba(0x2f7a4a), rgba(0x4fa05a)); if (q % 2) spear(x, y, (r() < 0.5 ? -1 : 1) * 13, 5, 4, rgba(0x5cb552), rgba(0x7fd45f)); x = x2; y = y2; }
      } else if (b.biome === 0 && ey < -0.7 && r() < 0.13) {
        for (let q = -2; q <= 2; q++) spear(mx + q * 3, my + 5, q * 5, -(16 + r() * 12), 2.6, rgba(0xc98a3a), rgba(0xf0bd62));
      } else if (b.biome === 4 && ey < -0.5 && r() < 0.12) {
        for (const q of [-1, 0, 1]) spear(mx + q * 8, my + 5, q * 9, -(18 + r() * 20 - Math.abs(q) * 6), 6, rgba(0xc03cff), rgba(0xff9bff));
      } else if (b.biome === 3 && r() < 0.2 && !b.crumble) {
        const a = ring(i, 14), s = 5;
        for (let q = 0; q < 6; q++) { const t = (q / 6) * TAU, t1 = ((q + 1) / 6) * TAU; flat(deco, a[0], a[1], rgba(0xd9a06a)); flat(deco, a[0] + Math.cos(t) * s, a[1] + Math.sin(t) * s, rgba(0x8d5a44)); flat(deco, a[0] + Math.cos(t1) * s, a[1] + Math.sin(t1) * s, rgba(0x8d5a44)); }
      }
    }
  }
  if (b.crumble)
    for (let k = 0; k < 4; k++) {
      let x = b.x0 + W * (0.18 + k * 0.21 + (r() - 0.5) * 0.08), y = b.y0 + 5;
      for (let q = 0; q < 4; q++) { const x2 = x + (noise2(k * 9 + q, b.seed) - 0.5) * 30, y2 = y + H * 0.21; spear(x, y, x2 - x, y2 - y, 3.4 - q * 0.6, rgba(0x1a0f16, 0.7), rgba(0x1a0f16, 0.7)); x = x2; y = y2; }
    }
  return gl.mesh([halo, fill, edge, deco]);
}
