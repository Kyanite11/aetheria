// Slinky — after the deco posters with tubes of offset shapes, on lib/print.
// The coil is a memory: its near end is now, its far end some seconds ago.
// Around every ring runs the spectrum (low notes on one side, high notes on
// the other, mirrored), so a note swells the coil at its place and the swell
// travels along it. Rings change ink where the color field under them changes.

import type { Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Past, Print, TAU, legible, mixc, type RGB } from './lib/print';
import { env } from '../audio/features';

const palettes: Palette[] = [
  // fields 1-4, near rings, far rings
  { id: 'cream', name: 'Cream', colors: ['#f1e6cf', '#e3cfa8', '#d4482d', '#2c3e50', '#1c1b1a', '#d4482d'] },
  { id: 'poster', name: 'Poster', colors: ['#16161a', '#474552', '#d92a1c', '#e3c98d', '#efe9dc', '#e8c98a'] },
  { id: 'night', name: 'Night', colors: ['#0f1219', '#1d2330', '#2f3b52', '#141820', '#f2e6cc', '#ff7a4a'], dark: true },
  { id: 'mint', name: 'Mint', colors: ['#0d1816', '#1d3a34', '#d9e8dd', '#2a5c52', '#e8f4ee', '#7fe0c0'], dark: true },
  { id: 'apricot', name: 'Apricot', colors: ['#f4d9b0', '#eda55f', '#7b2a35', '#2b1a2c', '#2b1a2c', '#7b2a35'] },
];

class Slinky implements ArtworkInstance {
  private p: Print;
  private hear = new Hear(0.4, 0.6);
  private past = new Past(420);
  private pal = palettes[0];
  private v = new Float32Array(5);
  private t = 0; private bend = 0;
  constructor(private ctx: ArtContext) { this.p = new Print(ctx, 'slinky', 70000); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const h = this.hear, P = f.params, A = f.aspect, p = this.p, c = this.pal.colors.map(lin), path = Math.round(P.path ?? 2), shape = Math.round(P.shape ?? 0);
    h.update(f); this.past.push(h, f.dt); this.t += f.dt * f.motion * (0.6 + 0.5 * h.energy); this.bend = env(this.bend, f.audio.centroid - 0.5, f.realDt, 0.8, 1.2);
    const W = Math.min(1, 0.34 + 0.58 * A), R = 0.24 * (0.65 + 0.65 * (P.size ?? 0.5)) * W, react = 0.3 + 1.4 * (P.react ?? 0.5), n = Math.round((this.ctx.preview ? 40 : 46) + 60 * (P.rings ?? 0.4)), span = 4.6 - 3 * (P.speed ?? 0.5), t = this.t;
    p.begin(f, out, c[0]);
    // the fields: flat color, cut in stripes or discs
    const fields: { ink: RGB; nx: number; ny: number; lo: number; hi: number }[] = [];
    if (path === 3) { [[0.68, 3], [0.42, 1], [0.22, 2]].forEach(([r, i]) => { p.ink(c[i]); p.disc(A / 2, 0.5, r * W); }); }
    else {
      const l = Math.hypot(1, 1.2), nx = path === 2 ? 1 : 1 / l, ny = path === 2 ? 0 : 1.2 / l, k = path === 2 ? A / 1.6 : 0.4 + 0.375 * Math.min(1.6, A), o = nx * A / 2 + ny * 0.5, e = path === 2 ? [-9, -0.35, 0, 0.35, 9] : [-9, -0.28, -0.05, 0.22, 9];
      for (let i = 0; i < 4; i++) { const lo = o + e[i] * k, hi = o + e[i + 1] * k; fields.push({ ink: c[i], nx, ny, lo, hi }); if (i) { p.ink(c[i]); p.v(nx * lo - ny * 5, ny * lo + nx * 5).v(nx * lo + ny * 5, ny * lo - nx * 5).v(nx * (lo + 9) + ny * 5, ny * (lo + 9) - nx * 5).v(nx * (lo + 9) - ny * 5, ny * (lo + 9) + nx * 5).poly(); } }
    }
    p.flush();
    // the rings, far to near
    p.ink([0, 0, 0], 1, [1, 1, 1]);
    const N = shape ? 288 : 144, V = this.v, NV = 5, sides = shape === 1 ? 4 : 6;
    const ring = (cx: number, cy: number, r: number, sq: number, rot: number, u: number, flip: number) => {
      const ago = 0.05 + u * span, ca = Math.cos(rot), sa = Math.sin(rot);
      // five broad parts of the sound; the ring bends smoothly between them, so it stays one clean curve
      let all = 0; for (let j = 0; j < NV; j++) { V[j] = Math.max(this.past.soft(0.05 + 0.2 * j, ago, 0.07), this.past.soft(0.13 + 0.2 * j, ago, 0.07)); all += V[j] / NV; }
      for (let k = 0; k < N; k++) {
        const th = (k / N) * TAU; let q = 1;
        if (shape) { let s = 0; for (let j = 0; j < sides; j++) { const d = Math.cos(th - (j + 0.5) * TAU / sides); if (d > 0) s += Math.pow(d, 22); } q = Math.pow(s, -1 / 22) * (shape === 1 ? 0.86 : 0.94); }
        const m = Math.abs(((k / N + 0.25) % 1) * 2 - 1), g = m * (NV - 1), j0 = Math.min(NV - 2, Math.floor(g)), e = g - j0, v = V[j0] + (V[j0 + 1] - V[j0]) * e * e * (3 - 2 * e), rr = r * q * (0.8 + react * (0.34 * all + 0.17 * v));
        const x = Math.cos(th) * rr, y = Math.sin(th) * rr * sq;
        p.to(cx + (x * ca - y * sa) * flip, cy + x * sa + y * ca, (0.0009 + 0.0011 * v * react) * (1 + 0.9 * Math.pow(1 - u, 14)) * Math.min(1, 0.35 + 2.6 * r), 1 - 0.35 * u, flip < 0 ? 1 - u : u);
      }
      p.stroke(true);
    };
    for (let i = n - 1; i >= 0; i--) {
      const u = i / (n - 1), mel = this.bend * 0.05 * Math.sin(u * 5 - t * 0.6);
      if (path === 0) { const b = 0.1 * Math.sin(t * 0.12) * u * u + mel, k = Math.min(1, A / 1.3); ring(A * 0.5 + k * (-0.27 + 0.56 * u - 0.78 * b), 0.31 + 0.38 * u + 0.62 * b, R, 0.82, 0.66, u, 1); }
      else if (path === 1) { const x = A * (0.13 + 0.74 * u), w = Math.sin(u * Math.PI * 2.5 + t * 0.45) * 0.17 + mel; ring(x, 0.5 + w, R * 0.7, 0.86, u * 1.4, u, 1); ring(x, 0.5 - w, R * 0.7, 0.86, -u * 1.4, u, -1); }
      else if (path === 2) { const a = u * Math.PI * 3.2 + t * 0.35, rad = (0.17 + 0.13 * Math.sin(u * Math.PI)) * Math.min(1, A / 1.2); ring(A * 0.5 + Math.cos(a) * rad * 1.5, 0.15 + 0.7 * u + Math.sin(a) * 0.045, R * 0.78, 0.6, a * 0.25, u, 1); }
      else { const k = 0.22 + 1.4 * Math.pow(1 - u, 1.3); ring(A * 0.5 + this.bend * 0.1 * u, 0.5 + Math.sin(t * 0.25 + u * 3) * 0.03 * u, R * 1.1 * k, 1, u * 0.55 + t * 0.06, u, 1); }
    }
    const near = c[4], far = c[5], spare = [c[0], c[4], c[3], c[5]];
    if (path === 3) { // two passes: inside the middle disc and around it
      const r = 0.22 * W, on = (g: RGB) => [legible(g, near, ...spare), legible(g, far, ...spare)] as [RGB, RGB];
      p.clipDisc(A / 2, 0.5, r, false); p.flush({ keep: true, tint: on(mixc(c[1], c[3], 0.5)) }); p.clipDisc(A / 2, 0.5, r); p.flush({ sent: true, tint: on(c[2]) }); p.noClip();
    } else fields.forEach((g, i) => { p.noClip(); p.cut(g.nx, g.ny, g.lo); p.cut(-g.nx, -g.ny, -g.hi); p.flush({ keep: i < 3, sent: i > 0, tint: [legible(g.ink, near, ...spare), legible(g.ink, far, ...spare)] }); });
    p.noClip(); p.finish(P.border ?? 0, mixc(legible(c[4], c[0], c[3]), [1, 1, 1], this.pal.dark ? 0 : 0.1), c[4]);
  }
  dispose() { this.p.dispose(); }
}

export const slinky: ArtworkDef = {
  id: 'slinky',
  name: 'Slinky',
  collection: 'Poster',
  blurb: 'A coil of rings over flat fields of color. Each note swells the coil at the near end, and the swell travels along it.',
  palettes,
  roles: ['Field 1', 'Field 2', 'Field 3', 'Field 4', 'Near rings', 'Far rings'],
  tint: 2,
  controls: [
    { id: 'path', label: 'Form', hint: 'How the stack travels across the poster', min: 0, max: 3, step: 1, default: 2, hidden: true, format: (v) => ['Diagonal', 'Twin braid', 'Helix', 'Concentric'][Math.round(v)] ?? '' },
    { id: 'shape', label: 'Ring', hint: 'Shape of each ring', min: 0, max: 2, step: 1, default: 0, format: (v) => ['Circle', 'Square', 'Hexagon'][Math.round(v)] ?? '' },
    { id: 'react', label: 'Swell', hint: 'How far notes push the rings out', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Size', hint: 'How large the rings are', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'rings', label: 'Rings', hint: 'A loose coil or a dense one', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'speed', label: 'Pace', hint: 'How quickly notes travel along the coil', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'border', label: 'Border', hint: 'Width of the paper around the picture', min: 0, max: 1, step: 0.01, default: 0 },
  ],
  finish: { grain: 0.06, bloom: 0, vignette: 0.1, lift: [0.004, 0.004, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Slinky(ctx),
  variants: [
    { name: 'Helix coil', params: { path: 2, shape: 0, size: 0.6 }, palette: 'cream' },
    { name: 'Twin braid', params: { path: 1, shape: 0, size: 0.55, speed: 0.6 }, palette: 'night' },
    { name: 'Poster tube', params: { path: 0, shape: 0, size: 0.75 }, palette: 'poster' },
    { name: 'Square stack', params: { path: 3, shape: 1, size: 0.55, rings: 0.1 }, palette: 'mint' },
  ],
};
