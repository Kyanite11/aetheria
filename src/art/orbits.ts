// Orbits — deco posters of curve stitching on lib/print: straight lines whose
// ends run round circles, so that together they draw a curve. Every line is a
// pitch; louder ones are bolder and reach further. Four layouts:
//   Deco Print    split field, disc, three orbits, two stitched crescents
//   Two Suns      threads strung between a large and a small disc
//   Cardioid      chords of one circle that fold into a heart, then into petals
//   Nested Moons  circles inside circles; the bass travels in through them

import type { Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Past, Print, TAU, clamp01, ease, legible, mixc, type RGB } from './lib/print';
import { env } from '../audio/features';

const palettes: Palette[] = [
  // field A, field B, disc, light line, ink line
  { id: 'deco', name: 'Deco', colors: ['#2e4a63', '#e2c89c', '#e4482d', '#f6ecda', '#1e2a36'] },
  { id: 'dusk', name: 'Dusk', colors: ['#3a3647', '#f1d58c', '#f39a1f', '#f3e9d6', '#262331'], dark: true },
  { id: 'mars', name: 'Mars', colors: ['#1d1e21', '#c4552f', '#e8d6a8', '#f2e6cc', '#141416'], dark: true },
  { id: 'swiss', name: 'Swiss', colors: ['#c93a1a', '#efe6d4', '#1c1b1a', '#fbf4e6', '#1c1b1a'] },
  { id: 'pine', name: 'Pine', colors: ['#1f4a43', '#d9d5b4', '#e8a13a', '#f5eed8', '#12302c'] },
  { id: 'wine', name: 'Wine', colors: ['#571f2f', '#e9b98f', '#f3dfb8', '#fbeedb', '#2a0f1a'], dark: true },
];

interface Ctx { p: Print; f: Frame; A: number; W: number; a: RGB; b: RGB; D: RGB; L: RGB; I: RGB; size: number; reach: number; count: number }

class Orbits implements ArtworkInstance {
  private p: Print;
  private hear = new Hear(0.4, 0.6);
  private past = new Past(300);
  private pal = palettes[0];
  private ang = [0.75, 2.1, 5.4];
  private beats = new Float32Array(10); private kick = 0;
  private sm = new Float32Array(64);
  private sl = new Float32Array(64); // smoother still, for the outline the line ends draw
  private turn = 0; private split = -0.45; private bass = 0;
  constructor(ctx: ArtContext) { this.p = new Print(ctx, 'orbits', 60000); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const h = this.hear, P = f.params, A = f.aspect, c = this.pal.colors.map(lin);
    h.update(f); this.past.push(h, f.dt);
    this.turn += f.dt * f.motion * (0.02 + 0.03 * h.energy); this.bass = env(this.bass, h.low, f.realDt, 0.08, 0.5);
    this.split = env(this.split, -0.45 + 0.25 * (f.audio.centroid - 0.5), f.realDt, 3, 3);
    // neighboring lines move together, so their ends draw a curve too
    for (let k = 0; k < 64; k++) { let s = 0, w = 0; for (let j = -3; j <= 3; j++) { const i = k + j; if (i < 0 || i > 63) continue; const g = 4 - Math.abs(j); s += h.spec[i] * g; w += g; } this.sm[k] = Math.max(s / w, 0.55 * h.spec[k]); }
    for (let k = 0; k < 64; k++) { let s = 0, w = 0; for (let j = -8; j <= 8; j++) { const i = Math.min(63, Math.max(0, k + j)), g = 1 + Math.cos(Math.PI * j / 9); s += this.sm[i] * g; w += g; } this.sl[k] = s / w; }
    const x: Ctx = { p: this.p, f, A, W: Math.min(1, 0.3 + 0.62 * A), a: c[0], b: c[1], D: c[2], L: c[3], I: c[4], size: 0.82 + 0.36 * (P.size ?? 0.5), reach: 0.3 + 1.4 * (P.reach ?? 0.5), count: P.count ?? 0.5 };
    this.p.begin(f, out, x.a);
    [this.deco, this.two, this.cardioid, this.nested][Math.round(P.form ?? 0)]?.call(this, x);
    this.p.finish(P.border ?? 0, mixc(x.L, [1, 1, 1], 0.1), x.I);
  }
  private at(u: number, a = this.sm) { const x = clamp01(u) * 63, k = Math.min(62, Math.floor(x)); return a[k] + (a[k + 1] - a[k]) * (x - k); }
  /** The second field, beyond a line through `off` from the middle leaning by `lean`. */
  private field(x: Ctx, off: number, lean: number, ink: RGB) { const { p, A } = x, l = Math.hypot(1, lean), nx = 1 / l, ny = lean / l, cx = A / 2 + nx * off, cy = 0.5 + ny * off; p.ink(ink); p.v(cx - ny * 4, cy + nx * 4).v(cx + ny * 4, cy - nx * 4).v(cx + ny * 4 + nx * 5, cy - nx * 4 + ny * 5).v(cx - ny * 4 + nx * 5, cy + nx * 4 + ny * 5).poly(); }

  private deco(x: Ctx) {
    const { p, f, A, W, D, L, I, a: fa, reach } = x, cx = A / 2, cy = 0.5, k = W * x.size, R = 0.205 * k * (1 + 0.05 * this.bass);
    this.field(x, 0, this.split, x.b);
    p.ink(D); p.disc(cx, cy, R);
    // the bass sends rings out through the orbits
    const kick = f.audio.kick; if (kick > 0.45 && kick > this.kick + 0.1) for (let i = 0; i < 5; i++) if (this.beats[i * 2 + 1] <= 0) { this.beats[i * 2] = R; this.beats[i * 2 + 1] = 1; break; }
    this.kick = kick;
    for (let i = 0; i < 5; i++) { const q = this.beats[i * 2 + 1]; if (q <= 0) continue; this.beats[i * 2] += f.dt * 0.2; this.beats[i * 2 + 1] -= f.dt * 0.42; p.ink(L, q * 0.8); p.ring(cx, cy, this.beats[i * 2], 0.0011); }
    p.ink(L, 0.9); p.ring(cx, cy + 0.13 * k, R * 1.1, 0.0011); p.ink(L, 0.7); p.ring(cx, cy - 0.15 * k, R * 0.95, 0.0011);
    // three planets: bass near and heavy, treble far and light. They run as their part plays
    const lv = [this.hear.low, this.hear.mid, this.hear.high], rad = [0.3, 0.365, 0.43], size = [0.022, 0.0145, 0.0095];
    for (let i = 0; i < 3; i++) {
      this.ang[i] += f.dt * f.motion * (0.05 + (0.75 + 0.45 * i) * lv[i] * lv[i]) * (i % 2 ? -1 : 1);
      const r = rad[i] * k, q = this.ang[i], s = size[i] * (0.8 + 0.2 * k) * (0.85 + 0.45 * lv[i]);
      p.ink(L, 0.62 + 0.38 * lv[i]); p.ring(cx, cy, r, 0.001 + 0.0024 * lv[i]);
      // a trail behind each, as long as it is fast
      p.ink(L); const n = 48, len = (0.1 + 1.1 * lv[i]) * (i % 2 ? 1 : -1); for (let j = 0; j <= n; j++) { const u = j / n, t = q + len * u; p.to(cx + Math.cos(t) * r, cy + Math.sin(t) * r, s * 0.55 * Math.pow(1 - u, 1.4) + 0.0005, 1 - 0.4 * u); } p.stroke();
      p.disc(cx + Math.cos(q) * r, cy + Math.sin(q) * r, s); if (i === 0) { p.ink(fa); p.disc(cx + Math.cos(q) * r, cy + Math.sin(q) * r, s * 0.44); }
    }
    const n = Math.round(56 + x.count * 64), fan = (a0: number, sweep: number, twist: number, rB: number, ink: RGB, rev: boolean) => {
      p.ink(ink);
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1), v = this.at(rev ? 1 - u : u), far = this.at(rev ? 1 - u : u, this.sl), t1 = a0 + u * sweep, t2 = t1 + twist, x1 = cx + Math.cos(t1) * R, y1 = cy + Math.sin(t1) * R, x2 = cx + Math.cos(t2) * rB, y2 = cy + Math.sin(t2) * rB;
        const l = Math.min(1.12, 0.38 + 1.3 * reach * far) * ease(0, 0.12, u) * ease(1, 0.88, u) + 0.04; p.seg(x1, y1, x1 + (x2 - x1) * l, y1 + (y2 - y1) * l, 0.0006 + 0.0011 * v, 0.95);
      }
    };
    fan(Math.PI * 0.95 + this.turn, Math.PI * 0.9, 1.98, 0.5 * k, L, false);
    fan(-Math.PI * 0.1 - this.turn * 0.8, Math.PI * 0.82, -1.78, 0.46 * k, I, true);
  }
  private two(x: Ctx) {
    const { p, A, W, D, L, I, a, b, reach } = x, k = W * x.size, big = [A * (A < 1 ? 0.36 : 0.34), 0.38, 0.27 * k], small = [A * (A < 1 ? 0.76 : 0.76), 0.73, 0.105 * k];
    this.field(x, 0.16 * A, 0.32, b);
    const n = Math.round(70 + x.count * 90), draw = () => {
      for (let i = 0; i < n; i++) {
        const u = i / n, m = Math.abs(u * 2 - 1), v = this.at(m), t = u * TAU + this.turn * 1.6, t2 = -t * 1 + 1.5 + this.turn;
        const x1 = big[0] + Math.cos(t) * big[2], y1 = big[1] + Math.sin(t) * big[2], x2 = small[0] + Math.cos(t2) * small[2], y2 = small[1] + Math.sin(t2) * small[2], w = 0.0006 + 0.0026 * v * v * reach;
        p.seg(x1, y1, x2, y2, w, 0.75 + 0.25 * v);
        // and on past the big disc, as far as the pitch plays
        const l = Math.hypot(x2 - x1, y2 - y1), e = 0.34 * reach * v * Math.min(1, 0.4 + v); p.to(x1, y1, w).to(x1 - (x2 - x1) / l * e, y1 - (y2 - y1) / l * e, 0.0004).stroke();
      }
    };
    p.ink(D); p.disc(big[0], big[1], big[2]); p.disc(small[0], small[1], small[2]);
    p.ink(L, 0.6); p.ring(big[0], big[1], big[2] * 1.3, 0.001 + 0.003 * this.bass); p.ring(big[0], big[1], big[2] * 1.42, 0.0009); p.ink(legible(b, L, I), 0.7); p.ring(small[0], small[1], small[2] * 1.7, 0.001 + 0.002 * this.hear.high); p.flush();
    const nl = Math.hypot(1, 0.32), nx = 1 / nl, ny = 0.32 / nl, off = nx * (A / 2 + nx * 0.16 * A) + ny * (0.5 + ny * 0.16 * A), la = legible(a, L, I), lb = legible(b, I, L);
    draw(); p.cut(-nx, -ny, -off); p.flush({ keep: true, tint: [la, la] }); p.noClip(); p.cut(nx, ny, off); p.flush({ sent: true, tint: [lb, lb] }); p.noClip();
  }
  private cardioid(x: Ctx) {
    const { p, A, W, D, L, I, a, b, reach } = x, k = W * x.size, R = Math.min(0.41 * k, A * 0.42), cx = A * 0.5, cy = 0.5;
    this.field(x, -0.02 * A, 0.62, b);
    p.ink(a); p.disc(cx, cy, R * 1.0); p.flush();
    const m = 2.5 - 0.5 * Math.cos(this.hear.travel * 0.045), n = Math.round(150 + x.count * 130), ink = legible(a, L, I);
    // the sun sits where the threads leave room
    p.ink(D); p.disc(cx - R * 0.33 * Math.cos(this.turn), cy - R * 0.33 * Math.sin(this.turn), R * (0.2 + 0.02 * this.bass)); 
    p.ink(ink, 1, mixc(ink, D, 0.85));
    for (let i = 0; i < n; i++) {
      const u = i / n, v = this.at(Math.abs(u * 2 - 1)), t = u * TAU + this.turn, t2 = u * TAU * m + this.turn, w = 0.00055 + 0.0028 * v * v * reach, al = 0.5 + 0.5 * v;
      const fade = ease(0, 0.02, u) * ease(1, 0.98, u); // the last chord never jumps as the fold changes
      p.to(cx + Math.cos(t) * R, cy + Math.sin(t) * R, w, al * fade, v).to(cx + Math.cos(t2) * R, cy + Math.sin(t2) * R, w, al * fade, v).stroke();
    }
    // the rim is the spectrum itself, mirrored: a comb of short lines
    const rim = (t: number) => { const nl = Math.hypot(1, 0.62), s = ((cx + Math.cos(t) * R * 1.1 - A / 2) + (cy + Math.sin(t) * R * 1.1 - 0.5) * 0.62) / nl; return s > -0.02 * A ? legible(b, I, L) : ink; };
    for (let i = 0; i < 128; i++) { const u = (i + 0.5) / 128, v = this.at(Math.abs(u * 2 - 1)), t = u * TAU + this.turn, r0 = R * 1.03, r1 = r0 + 0.006 + 0.13 * reach * v * Math.min(1, 0.35 + v) * k; p.ink(rim(t)); p.seg(cx + Math.cos(t) * r0, cy + Math.sin(t) * r0, cx + Math.cos(t) * r1, cy + Math.sin(t) * r1, 0.0024 * k); }
    p.ink(ink); p.ring(cx, cy, R, 0.0014);
  }
  private nested(x: Ctx) {
    const { p, A, W, D, L, I, b, reach } = x, k = W * x.size, n = Math.round(9 + x.count * 8), R = Math.min(0.46 * k, A * 0.47);
    this.field(x, 0, -0.45, b);
    let cx = A * 0.5, cy = 0.5, r = R; const step = R * 0.94 / n;
    for (let i = 0; i < n; i++) {
      // every circle rolls inside the one around it; a loud pitch pushes its circle to the side
      p.ink(i % 2 === 0 ? L : i % 4 === 1 ? I : legible(L, D, I)); p.disc(cx, cy, r);
      const v = this.past.soft(i / (n - 1) * 0.9, 0.02 + i * 0.045, 0.04), low = this.past.soft(0.1, i * 0.05, 0.04), t = this.turn * 3 + i * (0.34 + 0.1 * Math.sin(this.turn * 1.3)) + 0.5, nr = r - step * (0.98 - 0.1 * v), room = r - nr, push = room * Math.min(0.92, 0.3 + reach * (0.55 * v + 0.25 * low));
      cx += Math.cos(t) * push; cy += Math.sin(t) * push; r = nr;
      if (r < 0.012) break;
    }
  }
  dispose() { this.p.dispose(); }
}

const FORMS = ['Deco Print', 'Two Suns', 'Cardioid', 'Nested Moons'];
export const orbits: ArtworkDef = {
  id: 'orbits',
  name: 'Orbits',
  collection: 'Poster',
  blurb: 'Deco posters drawn with straight lines that add up to curves. Every line is a pitch and reaches further as it plays, and the planets run with the bass, the middle and the treble.',
  palettes,
  roles: ['Field', 'Second field', 'Disc', 'Light line', 'Ink line'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Composition', hint: 'Poster layout', min: 0, max: 3, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'reach', label: 'Reach', hint: 'How far the lines go when their notes play', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'count', label: 'Lines', hint: 'How many lines or circles the picture is made of', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Scale', hint: 'Size of the figure', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'border', label: 'Border', hint: 'Width of the paper around the picture', min: 0, max: 1, step: 0.01, default: 0 },
  ],
  finish: { grain: 0.06, bloom: 0, vignette: 0.1, lift: [0.004, 0.004, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Orbits(ctx),
  variants: [
    { name: 'Deco Print', params: { form: 0 }, palette: 'deco' },
    { name: 'Two Suns', params: { form: 1 }, palette: 'dusk' },
    { name: 'Cardioid', params: { form: 2 }, palette: 'mars' },
    { name: 'Nested Moons', params: { form: 3 }, palette: 'swiss' },
  ],
};
