/** Runtime sprite atlas: painted WebP sprites plus a few procedurally drawn ones. */
import type { GL } from './gl.ts';
import { art, loadPack } from '../core/pack.ts';
import { TAU, rng } from '../core/math.ts';

const SPRITES = ['barrel', 'rocket', 'saw', 'mushroom', 'cannon', 'crawler', 'gem', 'orb', 'star', 'crystal',
  ...['santa', 'tree', 'cap', 'prop', 'duck', 'egg', 'cone', 'cowboy', 'chef', 'cat', 'shroom', 'phones', 'viking', 'wizard', 'pirate', 'unicorn', 'hearts', 'coral'].map((h) => 'hat_' + h)];
export const BIOMES = ['canyon', 'jungle', 'ice', 'factory', 'cosmos'];
const SIZE = 2048;
type Rect = [u0: number, v0: number, u1: number, v1: number];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => fail(new Error('Cannot load ' + src));
    i.src = src;
  });
}

export class Atlas {
  tex!: WebGLTexture;
  map: Record<string, Rect> = {};
  size: Record<string, [number, number]> = {};
  /** UV of a solid white texel. */
  wu = 0; wv = 0;
  fills: WebGLTexture[] = [];
  edges: WebGLTexture[] = [];

  static async load(gl: GL, onProgress: (p: number) => void): Promise<Atlas> {
    const a = new Atlas();
    await loadPack(onProgress);
    const get = (n: string) => loadImage(art(n));
    const [sprites, fills, edges] = await Promise.all([
      Promise.all(SPRITES.map(get)),
      Promise.all(BIOMES.map((b) => get('fill_' + b))),
      Promise.all(BIOMES.map((b) => get('edge_' + b))),
    ]);
    a.fills = fills.map((i) => gl.texture(i, true));
    a.edges = edges.map((i) => gl.texture(i, true));
    a.build(gl, sprites);
    return a;
  }

  private build(gl: GL, sprites: HTMLImageElement[]) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = SIZE;
    const g = cv.getContext('2d')!;
    let x = 4, y = 4, row = 0;
    const place = (name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
      if (x + w + 8 > SIZE) { x = 4; y += row + 8; row = 0; }
      g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(g); g.restore();
      this.map[name] = [x / SIZE, y / SIZE, (x + w) / SIZE, (y + h) / SIZE];
      this.size[name] = [w, h];
      x += w + 8; row = Math.max(row, h);
    };
    SPRITES.forEach((n, i) => place(n, sprites[i].width, sprites[i].height, (c) => c.drawImage(sprites[i], 0, 0)));

    place('white', 16, 16, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 16, 16); });
    const w = this.map.white;
    this.wu = (w[0] + w[2]) / 2; this.wv = (w[1] + w[3]) / 2;
    place('glow', 128, 128, (c) => {
      const r = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.42)'); r.addColorStop(0.7, 'rgba(255,255,255,.1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = r; c.fillRect(0, 0, 128, 128);
    });
    place('dot', 64, 64, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 30, 0, TAU); c.fill(); });
    place('ring', 128, 128, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 9; c.beginPath(); c.arc(64, 64, 56, 0, TAU); c.stroke(); });
    // Flying drop: round head at the right, pointed tail at the left.
    place('drop', 128, 48, (c) => {
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(2, 24); c.quadraticCurveTo(70, 4, 104, 4); c.arc(104, 24, 20, -Math.PI / 2, Math.PI / 2); c.quadraticCurveTo(70, 44, 2, 24); c.fill();
    });
    for (let k = 0; k < 4; k++)
      place('splat' + k, 160, 160, (c) => {
        const r = rng(k * 77 + 5);
        c.fillStyle = '#fff'; c.beginPath();
        const n = 11, p: [number, number][] = [];
        for (let i = 0; i < n * 2; i++) {
          const a = (i / (n * 2)) * TAU, d = i % 2 ? 30 + r() * 10 : 40 + r() * 32;
          p.push([80 + Math.cos(a) * d, 80 + Math.sin(a) * d]);
        }
        const mid = (i: number): [number, number] => { const a = p[i % p.length], b = p[(i + 1) % p.length]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
        c.moveTo(...mid(0));
        for (let i = 1; i <= p.length; i++) c.quadraticCurveTo(...p[i % p.length], ...mid(i));
        c.fill();
        for (let i = 0; i < 6; i++) { const a = r() * TAU, d = 58 + r() * 16; c.beginPath(); c.arc(80 + Math.cos(a) * d, 80 + Math.sin(a) * d, 2 + r() * 5, 0, TAU); c.fill(); }
      });
    // Dashed arrow used by hints and by the aim marker.
    place('arrow', 160, 64, (c) => {
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(108, 6); c.lineTo(154, 32); c.lineTo(108, 58); c.quadraticCurveTo(116, 32, 108, 6); c.fill();
      for (const [px, pw] of [[6, 22], [40, 22], [74, 22]]) { c.beginPath(); c.roundRect(px, 26, pw, 12, 6); c.fill(); }
    });
    place('head', 64, 64, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(12, 4); c.lineTo(60, 32); c.lineTo(12, 60); c.quadraticCurveTo(22, 32, 12, 4); c.fill(); });
    // Soft distant rocks for the parallax layers.
    for (let k = 0; k < 4; k++)
      place('rock' + k, 380, 240, (c) => {
        const r = rng(k * 31 + 9);
        c.filter = `blur(${3 + k}px)`; c.fillStyle = '#fff'; c.beginPath();
        const top = 60 + r() * 40, n = 7;
        c.moveTo(30, top + 20);
        for (let i = 1; i <= n; i++) c.lineTo(30 + (320 * i) / n, top + (r() - 0.5) * 34);
        c.lineTo(300 + r() * 30, 130 + r() * 30); c.lineTo(230 + r() * 30, 170 + r() * 40); c.lineTo(180 + r() * 20, 215); c.lineTo(120 - r() * 20, 170 + r() * 20); c.lineTo(60, 140);
        c.closePath(); c.fill();
      });
    // Swirl for goals and portals.
    place('swirl', 256, 256, (c) => {
      c.translate(128, 128); c.lineCap = 'round'; c.strokeStyle = '#fff';
      for (let a = 0; a < 3; a++) {
        c.rotate(TAU / 3);
        for (let i = 0; i < 26; i++) {
          const t = i / 26, t1 = (i + 1) / 26, q = (u: number) => [Math.cos(u * 3.6) * (18 + u * 92), Math.sin(u * 3.6) * (18 + u * 92)];
          c.lineWidth = 16 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) + 1; c.globalAlpha = 0.35 + 0.65 * Math.sin(Math.PI * t);
          c.beginPath(); c.moveTo(q(t)[0], q(t)[1]); c.lineTo(q(t1)[0], q(t1)[1]); c.stroke();
        }
      }
    });
    place('flake', 48, 48, (c) => {
      c.translate(24, 24); c.strokeStyle = '#fff'; c.lineWidth = 3; c.lineCap = 'round';
      for (let i = 0; i < 6; i++) { c.rotate(TAU / 6); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 20); c.moveTo(-6, 16); c.lineTo(0, 10); c.lineTo(6, 16); c.stroke(); }
    });
    place('leaf', 64, 32, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(2, 16); c.quadraticCurveTo(30, -10, 62, 16); c.quadraticCurveTo(30, 42, 2, 16); c.fill(); });
    place('heart', 64, 60, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(32, 57); c.bezierCurveTo(-14, 26, 8, -10, 32, 14); c.bezierCurveTo(56, -10, 78, 26, 32, 57); c.fill(); });
    this.hats(place);
    if (y + row > SIZE) throw new Error('the atlas is full');
    this.tex = gl.texture(cv);
    this.sheet = cv;
  }
  private sheet!: HTMLCanvasElement;

  /** A sprite as a data URL, for the DOM part of the interface. */
  icon(name: string): string {
    const [u, v] = this.map[name], [w, h] = this.size[name], c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(this.sheet, u * SIZE, v * SIZE, w, h, 0, 0, w, h);
    return c.toDataURL();
  }

  private hats(place: (n: string, w: number, h: number, d: (g: CanvasRenderingContext2D) => void) => void) {
    place('hat_crown', 150, 100, (c) => {
      c.fillStyle = '#ffc933'; c.beginPath(); c.moveTo(18, 92); c.lineTo(8, 26); c.lineTo(46, 54); c.lineTo(75, 8); c.lineTo(104, 54); c.lineTo(142, 26); c.lineTo(132, 92); c.closePath(); c.fill();
      c.fillStyle = '#f09a1a'; c.fillRect(18, 78, 114, 14);
      for (const [x, y, k] of [[8, 24, '#ff5d7a'], [75, 10, '#4fd8ff'], [142, 24, '#ff5d7a']] as const) { c.fillStyle = k; c.beginPath(); c.arc(x, y, 8, 0, TAU); c.fill(); }
    });
    place('hat_sprout', 120, 110, (c) => {
      c.strokeStyle = '#3f9b4f'; c.lineWidth = 8; c.lineCap = 'round'; c.beginPath(); c.moveTo(60, 106); c.quadraticCurveTo(54, 80, 60, 56); c.stroke();
      c.fillStyle = '#7ed957'; c.beginPath(); c.moveTo(60, 58); c.quadraticCurveTo(10, 60, 6, 16); c.quadraticCurveTo(54, 10, 60, 58); c.fill();
      c.fillStyle = '#5bbf45'; c.beginPath(); c.moveTo(60, 58); c.quadraticCurveTo(66, 12, 114, 22); c.quadraticCurveTo(108, 64, 60, 58); c.fill();
    });
    place('hat_top', 160, 130, (c) => {
      c.fillStyle = '#2b2340'; c.beginPath(); c.roundRect(38, 6, 84, 104, 10); c.fill(); c.beginPath(); c.ellipse(80, 110, 76, 15, 0, 0, TAU); c.fill();
      c.fillStyle = '#ff5d7a'; c.fillRect(38, 78, 84, 20);
    });
    place('hat_horns', 170, 90, (c) => {
      for (const s of [1, -1]) {
        c.save(); c.translate(85, 0); c.scale(s, 1); c.fillStyle = '#e8384f'; c.beginPath(); c.moveTo(24, 88); c.quadraticCurveTo(66, 70, 70, 6); c.quadraticCurveTo(98, 64, 62, 88); c.closePath(); c.fill(); c.restore();
      }
    });
    place('hat_halo', 160, 60, (c) => { c.strokeStyle = '#ffe680'; c.lineWidth = 11; c.beginPath(); c.ellipse(80, 30, 66, 18, 0, 0, TAU); c.stroke(); c.strokeStyle = '#fffbe0'; c.lineWidth = 4; c.stroke(); });
    // Prizes of the weekly league: two branches that meet over the forehead.
    ([['#fff0a0', '#f0a51c', '#a8660a'], ['#ffffff', '#b9ccd8', '#6d8494'], ['#ffd0a0', '#d9803f', '#8a451a']] as const).forEach(([light, main, dark], i) => place('hat_laurel' + (i + 1), 180, 92, (c) => {
      for (const s of [1, -1]) {
        c.save(); c.translate(90, 0); c.scale(s, 1);
        c.strokeStyle = dark; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(4, 40); c.quadraticCurveTo(50, 42, 76, 80); c.stroke();
        for (let k = 0; k < 5; k++) for (const up of [0, 1]) {
          const t = 0.94 - k * 0.2, x = 4 * (1 - t) ** 2 + 100 * t * (1 - t) + 76 * t * t, y = 40 * (1 - t) ** 2 + 84 * t * (1 - t) + 80 * t * t;
          c.save(); c.translate(x, y); c.rotate(Math.PI + t * 0.75 + (up ? 0.75 : -0.6));
          c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(14, -13, up ? 34 : 27, 0); c.quadraticCurveTo(14, 13, 0, 0);
          const g = c.createLinearGradient(0, -9, 0, 9); g.addColorStop(0, main); g.addColorStop(1, light);
          c.fillStyle = g; c.fill(); c.strokeStyle = dark; c.lineWidth = 2; c.stroke(); c.restore();
        }
        c.restore();
      }
      c.fillStyle = '#ff4f6d'; c.strokeStyle = dark; c.lineWidth = 4; c.beginPath(); c.arc(90, 38, 10, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = '#ffffffb0'; c.beginPath(); c.arc(87, 35, 3, 0, TAU); c.fill();
    }));
    place('hat_party', 110, 140, (c) => {
      c.fillStyle = '#8f5bff'; c.beginPath(); c.moveTo(55, 14); c.lineTo(100, 130); c.quadraticCurveTo(55, 146, 10, 130); c.closePath(); c.fill();
      c.save(); c.clip(); c.strokeStyle = '#ffd84a'; c.lineWidth = 12; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(0, 60 + i * 34); c.lineTo(110, 30 + i * 34); c.stroke(); } c.restore();
      c.fillStyle = '#ff5d9e'; c.beginPath(); c.arc(55, 14, 13, 0, TAU); c.fill();
    });
  }
}
