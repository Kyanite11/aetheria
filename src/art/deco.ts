// Voyage — travel posters for places that don't exist yet, drawn as flat
// shapes on lib/print. In every one the spectrum is part of the drawing, low
// notes to high notes in order:
//   Striped Sun    slats of the sun shoot out into the sky as long streaks
//   Ringed Planet  every ring is a pitch; its notes swell and travel round the planet
//   Night Express  rails running to a star; notes ride down them toward you
//   Harp Bridge    every stay is a string that thickens and swings when struck
//   Palm Coast     a fan palm whose leaflets reach as far as their pitch
//   Skyline        towers whose windows light up from the street, a pitch per column
//   Ocean Liner    the smoke is the music streaming away, the bow waves answer it
//   Summit         rays behind a peak, each as long as its pitch is loud

import type { Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Past, Print, TAU, clamp01, ease, legible, lum, mixc, slot, type RGB } from './lib/print';
import { env } from '../audio/features';

const palettes: Palette[] = [
  // sky, ground, accent, second, dark, light
  { id: 'cream', name: 'Riviera', colors: ['#efe1c4', '#1f5560', '#dc4a2c', '#eba63f', '#182a36', '#fbf3e1'] },
  { id: 'midnight', name: 'Midnight', colors: ['#17233f', '#0e182c', '#ee6a40', '#f3bc5a', '#090f1c', '#f5ead2'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#e9a24c', '#7c2f33', '#f9e3b4', '#cf4f33', '#2b1623', '#fdf0d2'] },
  { id: 'teal', name: 'Lagoon', colors: ['#c9dccb', '#1f6e68', '#f2a531', '#e0603c', '#11302f', '#f8f1dd'] },
  { id: 'swiss', name: 'Signal', colors: ['#d8351f', '#1b1a1a', '#f5eddc', '#f1b63f', '#161515', '#f8f2e4'] },
  { id: 'rose', name: 'Rosewood', colors: ['#4a2033', '#2a1220', '#f0866a', '#f4c58f', '#1a0b15', '#fbead6'], dark: true },
];

interface Ctx { p: Print; f: Frame; A: number; W: number; S: RGB; G: RGB; C: RGB; B: RGB; D: RGB; L: RGB; count: number; reach: number; weight: number; size: number; t: number; night: boolean }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

class Voyage implements ArtworkInstance {
  private p: Print;
  private hear = new Hear(0.42, 0.6);
  private past = new Past(420);
  private pal = palettes[0];
  private boatY = 0; private boatA = 0; private boatSet = false;
  private armA = 0.2; private armB = 0.2;
  constructor(ctx: ArtContext) { this.p = new Print(ctx, 'deco', 70000); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    this.hear.update(f); this.past.push(this.hear, f.dt);
    const c = this.pal.colors.map(lin), P = f.params, A = f.aspect;
    const x: Ctx = { p: this.p, f, A, W: Math.min(1, 0.42 + 0.5 * A), S: c[0], G: c[1], C: c[2], B: c[3], D: c[4], L: c[5] ?? mixc(c[0], [1, 1, 1], 0.5),
      count: P.count ?? 0.5, reach: 0.35 + 1.3 * (P.reach ?? 0.5), weight: 0.5 + (P.weight ?? 0.5), size: 0.78 + 0.44 * (P.size ?? 0.5), t: this.hear.travel, night: lum(c[0]) < 0.3 };
    this.p.begin(f, out, x.S);
    [this.sun, this.planet, this.express, this.bridge, this.palm, this.city, this.liner, this.summit][Math.round(P.form ?? 0)]?.call(this, x);
    this.p.finish(P.border ?? 0, mixc(this.pal.dark ? x.D : x.L, x.S, 0.12), x.D);
  }

  // ---------------------------------------------------------------- striped sun
  /** Height of a sea layer: notes enter at the right and roll to the left as swell. */
  private swell(j: number, x: number, A: number, reach: number, t: number) {
    const pitch = [0.6, 0.36, 0.1][j], ago = 0.34 + Math.max(0, (A * 1.02 - x) / (0.42 + 0.1 * j));
    const v = (this.past.soft(pitch - 0.03, ago, 0.34) + this.past.soft(pitch + 0.03, ago, 0.34)) * 0.5;
    return [0.05, 0.07, 0.085][j] * v * reach + (0.004 + 0.003 * j) * Math.sin(x * (9 - 2 * j) + t * 0.8 + j * 2.1) + 0.003 * Math.sin(x * 17 - t * 0.6 + j);
  }
  private sun(x: Ctx) {
    const { p, A, W, S, G, C, B, D, L, reach } = x, hz = 0.27, R = Math.min(0.37 * W, A * 0.38) * x.size, cx = A * (A < 1 ? 0.52 : 0.6), cy = hz + R * 0.8, room = Math.max(0.03, Math.min(R * 0.62, A - 0.04 - cx - R));
    p.ink(mixc(S, B, 0.14)); p.disc(cx, cy, R * 1.62);
    p.ink(mixc(S, B, 0.3)); p.disc(cx, cy, R * 1.29);
    const n = 9 + x.count * 11, H = (cy + R - hz) / n, chord = (y: number) => Math.sqrt(Math.max(0, R * R - (y - cy) * (y - cy)));
    for (let i = 0; i < Math.ceil(n); i++) {
      const u = (i + 0.5) / n, half = H * (0.5 - 0.2 * Math.pow(1 - u, 1.4) * (1.5 - 0.5 * x.weight) - 0.035), yc = hz + (i + 0.5) * H;
      const y0 = yc - half, y1 = Math.min(cy + R - 1e-5, yc + half); if (y1 <= y0) continue;
      const v = slot(this.hear.spec, i, Math.ceil(n)), h = slot(this.hear.hit, i, Math.ceil(n)), ink = mixc(C, B, 0.75 * ease(0.35, 1, u));
      // at rest its ends are the circle itself; as its pitch plays the whole bar slides out, and the ends turn round
      const loud = (Math.max(0, v - 0.22) / 0.78) * clamp01((1 - u) * 4), want = R * 1.1 * reach * (loud * loud + 0.35 * h * loud), out = room * (1 - Math.exp(-want / room)), k1 = ease(0, half * 1.2, out), hh = (y1 - y0) / 2, ym = (y0 + y1) / 2, cm = chord(ym);
      p.ink(ink);
      for (let k = 0; k <= 28; k++) { const q = -Math.cos(Math.PI * k / 28), c = lerp(chord(ym + q * hh), cm - hh * 0.5 + hh * Math.sqrt(Math.max(0, 1 - q * q)), k1) + out; p.a(cx - c, ym + q * hh).b(cx + c, ym + q * hh); } p.fill();
    }
    // a long island on the horizon
    p.ink(mixc(G, S, 0.42)); const isle = (q: number) => 0.075 * Math.exp(-Math.pow((q - 0.36) / 0.13, 2)) + 0.045 * Math.exp(-Math.pow((q - 0.62) / 0.1, 2)) + 0.018 * Math.exp(-Math.pow((q - 0.82) / 0.1, 2));
    for (let k = 0; k <= 80; k++) { const q = k / 80; p.a(A * 0.46 * q - A * 0.04, hz - 0.002).b(A * 0.46 * q - A * 0.04, hz + isle(q) * ease(0, 0.1, q) * ease(1, 0.93, q) * W); } p.fill();
    // the sea, and the sun lying on it
    p.ink(G); p.rect(-1, -1, A + 1, hz);
    for (let j = 0; j < 8; j++) {
      const u = (j + 0.6) / 8, v = slot(this.hear.spec, 7 - j, 9), y = hz - 0.013 - 0.15 * Math.pow(u, 1.25), w = R * (0.86 - 0.5 * u) * (0.5 + 0.75 * v * reach), hh = 0.0028 + 0.0036 * u * x.weight;
      p.ink(mixc(C, B, u * 0.8)); const d = 0.008 * Math.sin(x.t * 0.9 + j * 1.9);
      for (let k = 0; k <= 32; k++) { const q = k / 16 - 1; p.to(cx + d + q * w, y, hh * Math.pow(Math.max(0, 1 - q * q), 0.6)); } p.stroke();
    }
    const base = [0.155, 0.1, 0.045], ink = [mixc(G, D, 0.34), mixc(G, D, 0.68), D];
    for (let j = 0; j < 3; j++) {
      const wave = (q: number) => base[j] + this.swell(j, q, A, reach, x.t);
      if (j === 1) {
        const back = (q: number) => base[0] + this.swell(0, q, A, reach, x.t), bx = A * 0.235, s = 0.215 * W;
        this.boat(x, bx, back);
        // it floats in the water: the wave it rides closes over the lower half of the hull, with a little foam where they meet
        const line = (q: number) => back(q) - 0.05 * s + 0.012 * s * Math.sin((q - bx) * 60 + x.t * 1.3);
        p.ink(ink[0]); for (let k = 0; k <= 40; k++) { const q = bx + (k / 20 - 1) * 0.75 * s; p.a(q, back(q) - 0.4 * s).b(q, line(q)); } p.fill();
        p.ink(mixc(G, L, 0.75)); for (let k = 0; k <= 40; k++) { const u = k / 20 - 1, q = bx + (0.02 + u * 0.62) * s; p.to(q, line(q), 0.0017 * Math.pow(Math.max(0, 1 - u * u), 0.7)); } p.stroke();
        p.ink(mixc(G, L, 0.4)); for (let k = 0; k <= 24; k++) { const u = k / 12 - 1, q = bx + (-0.12 + u * 0.42) * s; p.to(q, line(q) - 0.045 * s, 0.0011 * Math.pow(Math.max(0, 1 - u * u), 0.7)); } p.stroke();
      }
      p.ink(ink[j]); const N = 160; for (let k = 0; k <= N; k++) { const q = -0.01 + (A + 0.02) * k / N; p.a(q, -0.1).b(q, wave(q)); } p.fill();
      p.ink(mixc(G, L, 0.5 - 0.1 * j)); for (let k = 0; k <= N; k++) { const q = -0.01 + (A + 0.02) * k / N; p.to(q, wave(q), 0.0009 + 0.0005 * j); } p.stroke();
    }
  }
  private boat(x: Ctx, bx: number, wave: (q: number) => number) {
    const { p, S, L, D, C, W } = x, s = 0.215 * W, y = wave(bx), a = Math.atan2(wave(bx + 0.05) - wave(bx - 0.05), 0.1) * 0.7 - 0.05, dt = x.f.realDt;
    if (!this.boatSet) { this.boatSet = true; this.boatY = y; this.boatA = a; }
    this.boatY = env(this.boatY, y, dt, 0.12, 0.2); this.boatA = env(this.boatA, a, dt, 0.35, 0.35);
    const ca = Math.cos(this.boatA), sa = Math.sin(this.boatA), X = (u: number, v: number) => bx + (u * ca - v * sa) * s, Y = (u: number, v: number) => this.boatY + (u * sa + v * ca) * s;
    // mainsail with a full leech, its shaded side by the mast; then the jib
    const shade = mixc(L, mixc(S, D, 0.35), 0.45);
    p.ink(L); for (let k = 0; k <= 20; k++) { const q = k / 20; p.a(X(-0.012, 1.02 - 0.88 * q), Y(-0.012, 1.02 - 0.88 * q)).b(X(-0.012 - 0.44 * Math.pow(q, 0.82) - 0.035 * Math.sin(q * 3.14), 1.02 - 0.87 * q), Y(-0.012 - 0.44 * Math.pow(q, 0.82), 1.02 - 0.87 * q)); } p.fill();
    p.ink(shade); for (let k = 0; k <= 20; k++) { const q = k / 20; p.a(X(-0.012, 1.02 - 0.88 * q), Y(-0.012, 1.02 - 0.88 * q)).b(X(-0.012 - 0.13 * Math.pow(q, 0.9) - 0.03 * Math.sin(q * 3.14), 1.02 - 0.88 * q), Y(-0.012 - 0.13 * q, 1.02 - 0.88 * q)); } p.fill();
    p.ink(C); for (let k = 0; k <= 20; k++) { const q = k / 20, r = 0.9 - 0.78 * q; p.a(X(0.02 + 0.37 * q, r), Y(0.02 + 0.37 * q, r)).b(X(0.02 + 0.06 * Math.sin(q * 3.14) + 0.05 * q, r + 0.02 * q), Y(0.02 + 0.05 * q, r + 0.02 * q)); } p.fill();
    p.ink(D); p.seg(X(0, 0.05), Y(0, 0.05), X(0, 1.06), Y(0, 1.06), 0.0011); p.seg(X(0.01, 0.115), Y(0.01, 0.115), X(-0.47, 0.13), Y(-0.47, 0.13), 0.0011);
    for (let k = 0; k <= 24; k++) { const q = k / 24, u = -0.46 + 0.98 * q, top = 0.05 + 0.07 * Math.pow(q, 2.2) + 0.03 * Math.pow(1 - q, 3), bot = top - (0.17 + 0.03 * q) * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * Math.pow(q, 0.75))), 0.6) * (q > 0.999 ? 0 : 1); p.a(X(u, top), Y(u, top)).b(X(u, bot), Y(u, bot)); } p.fill();
    p.ink(L); for (let k = 0; k <= 20; k++) { const q = k / 20, u = -0.45 + 0.95 * q, top = 0.032 + 0.07 * Math.pow(q, 2.2) + 0.03 * Math.pow(1 - q, 3); p.to(X(u, top), Y(u, top), 0.0008); } p.stroke();
  }

  // ---------------------------------------------------------------- ringed planet
  private planet(x: Ctx) {
    const { p, A, W, S, G, C, B, D, L, reach } = x, cx = A * (A < 1 ? 0.46 : 0.335), cy = 0.43, R = 0.235 * W * x.size, tilt = 0.36, e = 0.235, ct = Math.cos(tilt), st = Math.sin(tilt);
    // stars, sparse, and a few with points
    p.ink(mixc(S, legible(S, L, D), 0.8)); for (let i = 0; i < 70; i++) p.disc(rnd(i) * A, rnd(i + 200), 0.0009 + 0.0016 * Math.pow(rnd(i + 400), 4));
    for (let i = 0; i < 5; i++) this.star(p, A * [0.09, 0.9, 0.56, 0.72, 0.2][i], [0.86, 0.3, 0.9, 0.1, 0.12][i], [0.026, 0.02, 0.014, 0.012, 0.012][i], legible(S, L, D), legible(S, L, D), 4);
    const n = 12 + x.count * 26, r0 = 1.34 * R, r1 = 2.95 * R, step = (r1 - r0) / n;
    const at = (r: number, th: number, front: boolean, hwr: (u: number) => number, N: number, a0: number, a1: number) => {
      for (let k = 0; k <= N; k++) { const q = a0 + (a1 - a0) * k / N, c = Math.cos(q), s = Math.sin(q), px = r * c, py = r * e * s; let u = (q - th) / TAU; u -= Math.floor(u); p.to(cx + px * ct - py * st, cy + px * st + py * ct, hwr(u) * e / Math.sqrt(s * s + e * e * c * c)); } p.stroke(!front);
    };
    const pale = legible(S, L, D), rings = (front: boolean) => {
      for (let i = 0; i < Math.ceil(n); i++) {
        const u = (i + 0.5) / n; if (u > 0.5 && u < 0.5 + 1.6 / n) continue; // the dark gap between the two broad rings
        const pitch = (i + 0.5) / Math.ceil(n), r = r0 + (i + 0.5) * step, grow = clamp01(n - i);
        p.ink(u < 0.18 ? mixc(S, pale, 0.5) : u < 0.5 ? legible(S, B, C) : u < 0.86 ? pale : legible(S, C, B, D), grow);
        const w = (q: number) => { const v = this.past.soft(pitch, q * 4.2, 0.07) * (1 - 0.7 * q) * ease(0, 0.03, q) * ease(1, 0.9, q); return step * Math.min(0.46, 0.05 * x.weight + 0.62 * reach * v * Math.min(1, 0.35 + 1.3 * v)); };
        const N = Math.min(220, Math.max(60, Math.round(r / p.px * 0.4)));
        if (front) at(r, -0.35, true, w, N >> 1, Math.PI, TAU); else at(r, -0.35, false, w, N, 0, TAU * (1 - 1 / (N + 1)));
      }
    };
    rings(false); p.flush();
    // the planet's shadow lies across the far side of the rings
    p.clipDisc(cx, cy, R * 0.999, false); p.cut(-st, ct, -st * cx + ct * cy); p.ink(S, 0.84); { const dx = Math.cos(tilt + 0.62), dy = Math.sin(tilt + 0.62), nx = -dy * R * 0.97, ny = dx * R * 0.97, l = 1.75 * R; p.v(cx - nx, cy - ny).v(cx - nx + dx * l * 0.55, cy - ny + dy * l * 0.55); for (let k = 0; k <= 16; k++) { const q = -1 + k / 8; p.v(cx + nx * q + dx * l * (0.55 + 0.3 * Math.sqrt(1 - q * q)), cy + ny * q + dy * l * (0.55 + 0.3 * Math.sqrt(1 - q * q))); } p.v(cx + nx, cy + ny).poly(); }
    p.flush(); p.noClip();
    p.ink(C); p.disc(cx, cy, R); p.flush();
    // cloud belts follow the tilt; the low notes widen them
    p.clipDisc(cx, cy, R);
    const belt = (l0: number, l1: number, ink: RGB) => { p.ink(ink); for (let k = 0; k <= 60; k++) { const q = Math.PI * (1 + k / 60), P = (l: number) => { const m = Math.sqrt(Math.max(0, 1 - l * l)) * R * 1.01, u = m * Math.cos(q), v = l * R * 0.97 + m * e * Math.sin(q); return [cx + u * ct - v * st, cy + u * st + v * ct]; }; const a = P(l0), b = P(l1); p.a(a[0], a[1]).b(b[0], b[1]); } p.fill(); };
    const lo = this.hear.low * reach;
    belt(0.62, 0.78 + 0.05 * lo, mixc(C, B, 0.7)); belt(0.26 - 0.05 * lo, 0.46 + 0.05 * lo, B); belt(0.12, 0.16, B); belt(-0.34 - 0.07 * lo, -0.1, mixc(C, B, 0.55)); belt(-0.6, -0.52, B);
    p.flush();
    p.clipDisc(cx - R * 0.3, cy - R * 0.16, R * 1.03, false); p.ink(mixc(D, G, 0.4), 0.9); p.disc(cx, cy, R); p.flush();
    p.clipDisc(cx, cy, R * 1.002); // the near rings, in front of the ball (with a fine shadow on it)
    p.ink(D, 0.5); rings(true); p.flush(); p.noClip();
    // moons
    const m1 = [A * 0.8, 0.8, 0.052 * W], m2 = [A * (0.13 + 0.01 * Math.sin(x.t * 0.05)), 0.63, 0.014];
    p.ink(L); p.disc(m1[0], m1[1], m1[2]); p.ink(C); p.disc(m2[0], m2[1], m2[2]); p.flush();
    p.clipDisc(m1[0] - 0.018 * W, m1[1] - 0.012 * W, m1[2] * 1.02, false); p.ink(mixc(S, D, 0.4)); p.disc(m1[0], m1[1], m1[2] * 1.01); p.flush(); p.noClip();
  }
  /** A star of thin faceted points: one side of each light, the other in shade. */
  private star(p: Print, x: number, y: number, r: number, a: RGB, b: RGB, points: number, len?: (i: number) => number, rot = 0) {
    const inner = r * (points > 4 ? 0.13 : 0.12);
    for (let i = 0; i < points; i++) {
      const t = rot + Math.PI / 2 + (i / points) * TAU, l = r * (len ? len(i) : 1), h = Math.PI / points;
      const tx = x + Math.cos(t) * l, ty = y + Math.sin(t) * l;
      for (const s of [1, -1]) { p.ink(s > 0 ? a : b); p.v(x, y).v(tx, ty).v(x + Math.cos(t + s * h) * inner, y + Math.sin(t + s * h) * inner).poly(); }
    }
  }

  // ---------------------------------------------------------------- night express
  private express(x: Ctx) {
    const { p, A, W, S, G, C, B, D, L, reach } = x, hy = 0.7, vx = A * 0.66;
    for (let i = 0; i < 6; i++) { p.ink(mixc(S, C, 0.035 + 0.055 * i * (1 + 0.12 * i))); p.disc(vx, hy, (0.86 - 0.14 * i) * (0.9 + 0.1 * W)); }
    // hills either side of the pass
    p.ink(mixc(G, S, 0.45)); for (let k = 0; k <= 120; k++) { const q = -0.02 + (A + 0.04) * k / 120, d = (q - vx) / A; const h = (0.035 + 0.05 * Math.sin(q * 5.1 + 1) * Math.sin(q * 2.3) + 0.09 * ease(0.1, 0.6, Math.abs(d))) * ease(0.0, 0.22, Math.abs(d)); p.a(q, hy - 0.002).b(q, hy + Math.max(0, h)); } p.fill();
    p.ink(G); p.rect(-1, -1, A + 1, hy);
    // the rails: each a pitch; notes start at the star and ride toward us
    const n = 15 + x.count * 22, spread = 4.6, m = (Math.ceil(n) - 1) / 2, gap = spread / n;
    for (let i = 0; i < Math.ceil(n); i++) {
      const dx = (i - m) * gap + 0.12, pitch = i / (Math.ceil(n) - 1);
      p.ink(mixc(G, L, 0.3), 1, mixc(C, B, pitch));
      for (let k = 0; k <= 110; k++) {
        const q = k / 110, s = 0.006 + 1.1 * Math.pow(q, 1.7), v = this.past.soft(pitch, q * 2.3, 0.1) * ease(0, 0.06, q);
        p.to(vx + dx * s, hy - hy * s, gap * s * (0.085 * x.weight + 0.15 * v * reach), 1, clamp01(v * 2.1 - 0.1));
      }
      p.stroke();
    }
    p.ink(mixc(G, L, 0.42)); p.rect(-1, hy - 0.0012, A + 1, hy + 0.0012);
    // the star
    const s = 0.25 * W * x.size;
    p.ink(L, 0.5); p.ring(vx, hy, s * 0.5, 0.0009); p.ink(L, 0.3); p.ring(vx, hy, s * 0.74, 0.0009);
    this.star(p, vx, hy, s, L, mixc(L, B, 0.55), 16, (i) => (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.62 : 0.36) * (0.72 + 0.4 * reach * slot(this.hear.spec, Math.min(i, 16 - i), 9)));
    p.ink(L); p.disc(vx, hy, s * 0.085);
    // a signal mast close by; its arms follow the bass and the middle
    const mx = A * 0.15, top = 0.93, dt = x.f.realDt, arm = (y: number, ang: number, l: number, ink: RGB) => {
      const c = Math.cos(ang), sn = Math.sin(ang), X = (u: number, v: number) => mx + u * c - v * sn, Y = (u: number, v: number) => y + u * sn + v * c;
      p.ink(D); p.disc(X(-0.028, 0), Y(-0.028, 0), 0.021); p.ink(ink); p.disc(X(-0.028, 0), Y(-0.028, 0), 0.0125);
      p.ink(ink); p.v(X(0, -0.0135), Y(0, -0.0135)).v(X(l, -0.0185), Y(l, -0.0185)).v(X(l, 0.0185), Y(l, 0.0185)).v(X(0, 0.0135), Y(0, 0.0135)).poly();
      p.ink(L); p.v(X(l * 0.74, -0.0172), Y(l * 0.74, -0.0172)).v(X(l * 0.84, -0.0177), Y(l * 0.84, -0.0177)).v(X(l * 0.84, 0.0177), Y(l * 0.84, 0.0177)).v(X(l * 0.74, 0.0172), Y(l * 0.74, 0.0172)).poly();
    };
    this.armA = env(this.armA, clamp01(this.hear.low * reach), dt, 0.16, 0.7); this.armB = env(this.armB, clamp01(this.hear.mid * reach), dt, 0.16, 0.7);
    p.ink(D); p.v(mx - 0.0075, -0.02).v(mx + 0.0075, -0.02).v(mx + 0.005, top).v(mx - 0.005, top).poly(); p.v(mx - 0.008, top).v(mx + 0.008, top).v(mx, top + 0.045).poly(); p.disc(mx, top + 0.047, 0.0065);
    arm(0.865, -0.12 + 0.95 * this.armB, 0.15 * W, B); arm(0.745, -0.12 + 0.95 * this.armA, 0.19 * W, C);
    p.ink(D); p.disc(mx, 0.865, 0.011); p.disc(mx, 0.745, 0.011);
    p.flush();
  }

  // ---------------------------------------------------------------- harp bridge
  private bridge(x: Ctx) {
    const { p, A, W, S, G, C, B, D, L, reach } = x, hz = 0.175, sx = A * 0.61, sy = 0.5, R = 0.3 * W * x.size;
    p.ink(mixc(S, C, 0.28)); p.disc(sx, sy, R * 1.36); p.ink(C); p.disc(sx, sy, R);
    p.ink(mixc(S, G, 0.3)); for (let k = 0; k <= 140; k++) { const q = -0.02 + (A + 0.04) * k / 140; p.a(q, hz - 0.01).b(q, hz + 0.04 + 0.045 * Math.pow(Math.sin(q * 2.2 + 0.4), 2) + 0.018 * Math.sin(q * 6.7)); } p.fill();
    p.ink(mixc(S, G, 0.55)); for (let k = 0; k <= 140; k++) { const q = -0.02 + (A + 0.04) * k / 140; p.a(q, hz - 0.01).b(q, hz + 0.018 + 0.04 * Math.pow(Math.sin(q * 1.7 + 2.0), 2) + 0.008 * Math.sin(q * 11)); } p.fill();
    p.ink(G); p.rect(-1, -1, A + 1, hz);
    for (let j = 0; j < 7; j++) { const u = (j + 0.5) / 7, v = slot(this.hear.spec, j, 9), y = hz - 0.018 - 0.145 * Math.pow(u, 1.15), w = R * (0.95 - 0.35 * u) * (0.45 + 0.8 * v * reach); p.ink(mixc(C, G, 0.12)); const d = 0.01 * Math.sin(x.t * 0.8 + j * 2.4); for (let k = 0; k <= 32; k++) { const q = k / 16 - 1; p.to(sx + d + q * w, y, (0.0022 + 0.0034 * u) * Math.pow(Math.max(0, 1 - q * q), 0.6)); } p.stroke(); }
    p.flush();
    // stays, each a string: thicker while its pitch sounds, swinging after it is struck
    const fx = A * 0.285, tx = A * 0.135, fy = 0.225, ty = 1.02, deck = (q: number) => 0.232 + 0.016 * Math.sin(Math.PI * clamp01(q / A)), n = 18 + x.count * 26;
    for (let i = 0; i < Math.ceil(n); i++) {
      const u = (i + 0.5) / n, k0 = 0.3 + 0.68 * u, ax = lerp(fx, tx, k0), ay = lerp(fy, ty, k0), bx = lerp(fx + 0.09 * A, A * 1.1, Math.pow(u, 0.96)), by = deck(bx) + 0.004;
      const pitch = 1 - u, v = this.hear.at(pitch), h = this.hear.hitAt(pitch), amp = 0.017 * h * reach * (0.5 + 0.5 * u), l = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / l, ny = (bx - ax) / l, sw = Math.sin(x.f.time * (17 + 9 * pitch) + i), a = clamp01(n - i);
      if (amp > 0.0006) { for (let k = 0; k <= 24; k++) { const q = k / 24; p.to(lerp(ax, bx, q), lerp(ay, by, q), amp * Math.sin(Math.PI * q), 0.2 * a); } p.stroke(); }
      for (let k = 0; k <= 24; k++) { const q = k / 24, o = amp * sw * Math.sin(Math.PI * q); p.to(lerp(ax, bx, q) + nx * o, lerp(ay, by, q) + ny * o, 0.0009 * x.weight + 0.0052 * v * Math.min(1, 0.25 + 1.2 * v) * reach, a); } p.stroke();
    }
    p.clipDisc(sx, sy, R, false); p.flush({ keep: true, tint: x.night ? [mixc(L, S, 0.2), L] : [D, D] }); p.clipDisc(sx, sy, R); p.flush({ tint: [mixc(D, C, 0.08), D], sent: true }); p.noClip();
    // deck, a tram, lamp posts
    p.ink(D); for (let i = 0; i < 16; i++) { const q = fx + 0.06 * A + (i * A * 0.9) / 14; p.seg(q, deck(q), q, deck(q) + 0.036, 0.0009); p.seg(q - 0.0005, deck(q) + 0.036, q + 0.008, deck(q) + 0.038, 0.0009); }
    const span = A + 0.4, tq = A + 0.2 - ((x.t * 0.055 + 0.55 * A) % span);
    for (let c = 0; c < 3; c++) { const q0 = tq + c * 0.066, y = deck(q0 + 0.03) + 0.005; p.ink(L); p.v(q0 + 0.002, y).v(q0 + 0.0615, y).v(q0 + 0.0615, y + 0.021).v(q0 + 0.058 , y + 0.0245).v(q0 + 0.0055, y + 0.0245).v(q0 + 0.002, y + 0.021).poly(); p.ink(B); p.rect(q0 + 0.002, y + 0.003, q0 + 0.0615, y + 0.0075); p.ink(D); for (let k = 0; k < 5; k++) p.rect(q0 + 0.007 + k * 0.0106, y + 0.0112, q0 + 0.0145 + k * 0.0106, y + 0.0195); }
    p.ink(D); for (let k = 0; k <= 60; k++) { const q = -0.02 + (A + 0.04) * k / 60; p.a(q, deck(q) + 0.005).b(q, deck(q) - 0.02 - 0.006 * Math.cos((q - fx) * 3)); } p.fill();
    p.ink(L); for (let k = 0; k <= 60; k++) { const q = -0.02 + (A + 0.04) * k / 60; p.to(q, deck(q) + 0.0035, 0.0014); } p.stroke();
    // the pylon: one leaning blade, its lit side and its shaded side
    const N = 40, wid = (q: number) => lerp(0.052, 0.013, Math.pow(q, 0.8)) * (0.8 + 0.2 * W), X = (q: number) => lerp(fx, tx, q) + 0.03 * Math.pow(1 - q, 3);
    for (const s of [0, 1]) { p.ink(s ? (x.night ? L : mixc(D, G, 0.8)) : x.night ? mixc(L, S, 0.45) : D); for (let k = 0; k <= N; k++) { const y = lerp(-0.02, ty, k / N), q = (y - fy) / (ty - fy), xx = X(q), w = wid(clamp01(q)) * (1 + 0.5 * Math.pow(Math.max(0, -q), 1)); p.a(xx - w * 0.6, y).b(xx + w * (s ? -0.14 : 0.55), y); } p.fill(); }
    p.flush();
  }

  // ---------------------------------------------------------------- palm coast
  private palm(x: Ctx) {
    const { p, A, W, S, G, C, D, L, reach } = x, hz = 0.2, sx = A * 0.71, sy = 0.56, R = 0.26 * W * x.size;
    p.ink(mixc(S, L, 0.6)); p.disc(sx, sy, R * 1.4); p.ink(C); p.disc(sx, sy, R);
    p.ink(mixc(G, S, 0.22)); p.rect(-1, -1, A + 1, hz);
    for (let j = 0; j < 9; j++) { const u = (j + 0.5) / 9, v = slot(this.hear.spec, 8 - j, 10), y = hz - 0.012 - 0.17 * Math.pow(u, 1.2), w = R * (0.9 - 0.3 * u) * (0.45 + 0.8 * v * reach), d = 0.01 * Math.sin(x.t * 0.8 + j * 2.4); p.ink(j % 2 ? C : L); for (let k = 0; k <= 32; k++) { const q = k / 16 - 1; p.to(sx + d + q * w, y, (0.002 + 0.003 * u) * Math.pow(Math.max(0, 1 - q * q), 0.6)); } p.stroke(); }
    const n = Math.round(20 + x.count * 20);
    // far leaf in shade, then the big one the music plays
    this.leaf(x, A * 1.0, 0.03, 2.35, 0.40 * W, 17, 3.0, mixc(D, G, 0.35), D, D, 0.0, [A * 1.1, -0.2]);
    this.leaf(x, A * (A < 1 ? 0.4 : 0.37), 0.42, 1.05, 0.40 * W, n, 4.9, x.night ? mixc(G, L, 0.26) : mixc(G, S, 0.2), x.night ? mixc(G, L, 0.08) : mixc(G, D, 0.6), L, reach, [A * 0.1, -0.12]);
    p.flush();
  }
  private leaf(x: Ctx, hx: number, hy: number, dir: number, len: number, n: number, sweep: number, la: RGB, lb: RGB, rib: RGB, reach: number, root: number[]) {
    const { p, D, B } = x, sway = 0.02 * Math.sin(x.t * 0.55 + hx * 3);
    p.ink(lb); for (let k = 0; k <= 30; k++) { const q = k / 30, cx = hx - Math.cos(dir) * 0.28, cy = hy - Math.sin(dir) * 0.28, X = (1 - q) * (1 - q) * root[0] + 2 * q * (1 - q) * cx + q * q * hx, Y = (1 - q) * (1 - q) * root[1] + 2 * q * (1 - q) * cy + q * q * hy; p.to(X, Y, lerp(0.011, 0.005, q)); } p.stroke();
    const order: number[] = []; for (let i = 0; i < n; i++) order.push(i); order.sort((a, b) => Math.abs(b - (n - 1) / 2) - Math.abs(a - (n - 1) / 2));
    for (const i of order) {
      const u = i / (n - 1), pitch = 1 - u, v = reach ? this.hear.at(pitch) : 0, h = reach ? this.hear.hitAt(pitch) : 0;
      const a = dir + (u - 0.5) * sweep + sway * (1 + 0.6 * Math.sin(i * 1.7 + x.t * 0.7)), r = len * (0.62 + 0.24 * Math.cos((u - 0.5) * 2.4) + 0.5 * reach * (0.8 * v + 0.2 * h)) * (0.94 + 0.12 * rnd(i + 7)), half = (sweep / (n - 1)) * 0.62;
      const droop = 0.16 + 0.1 * rnd(i + 31), c = Math.cos(a), s = Math.sin(a), N = 26, mid: number[] = [];
      for (let k = 0; k <= N; k++) { const q = k / N; mid.push(hx + c * r * q, hy + s * r * q - droop * r * q * q * (0.55 + 0.45 * Math.abs(c))); }
      for (const side of [1, -1]) {
        p.ink(side > 0 ? la : lb);
        for (let k = 0; k <= N; k++) { const q = k / N, k0 = Math.max(0, k - 1), k1 = Math.min(N, k + 1); let tx = mid[k1 * 2] - mid[k0 * 2], ty = mid[k1 * 2 + 1] - mid[k0 * 2 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l; const w = len * Math.tan(half) * 0.62 * Math.min(1, q / 0.42) * Math.pow(1 - Math.max(0, (q - 0.3) / 0.7), 0.85) * (0.75 + 0.25 * x.weight); p.a(mid[k * 2], mid[k * 2 + 1]).b(mid[k * 2] - ty * w * side, mid[k * 2 + 1] + tx * w * side); }
        p.fill();
      }
      if (reach) { p.ink(mixc(rib, B, 0.35)); for (let k = 1; k <= N; k++) { const q = k / N; p.to(mid[k * 2], mid[k * 2 + 1], (0.0006 + 0.0042 * h) * Math.pow(1 - q, 0.5), 0.55 + 0.45 * h); } p.stroke(); }
    }
    p.ink(reach ? mixc(B, D, 0.2) : lb); p.disc(hx, hy, 0.011);
  }

  // ---------------------------------------------------------------- skyline
  private city(x: Ctx) {
    const { p, A, W, S, G, C, B, D, L, reach } = x, mx = A * 0.735, my = 0.665, R = 0.205 * W * x.size;
    // searchlights from behind the towers
    p.ink(mixc(S, C, 0.1)); p.disc(mx, my, R * 2.3); p.ink(mixc(S, C, 0.22)); p.disc(mx, my, R * 1.6);
    for (let i = 0; i < 2; i++) { const v = slot(this.hear.spec, i * 2 + 1, 8), ox = A * [0.12, 0.46][i], a = [1.2, 2.02][i] + 0.12 * Math.sin(x.t * 0.16 + i * 2), h = 0.035 + 0.06 * v * reach; p.ink(mixc(S, L, 0.09 + 0.012 * i), 0.85); p.v(ox, 0.1).v(ox + Math.cos(a - h) * 1.6, 0.1 + Math.sin(a - h) * 1.6).v(ox + Math.cos(a + h) * 1.6, 0.1 + Math.sin(a + h) * 1.6).poly(); }
    p.ink(C); p.disc(mx, my, R);
    p.ink(L); for (let i = 0; i < 26; i++) { const q = rnd(i + 3) * A, y = 0.55 + 0.44 * rnd(i + 90); if (Math.hypot(q - mx, y - my) > R * 1.2) p.disc(q, y, 0.0009 + 0.0012 * rnd(i + 50)); }
    // the far city, one flat tone
    p.ink(mixc(S, L, 0.045)); for (let i = 0; i < 22; i++) { const q = (i + 0.2 * rnd(i)) / 21 * A, w = A * (0.018 + 0.016 * rnd(i + 5)), h = 0.24 + 0.26 * rnd(i + 11) * (0.6 + 0.4 * Math.sin(i * 0.9)) ; p.rect(q - w, -0.02, q + w, h); if (rnd(i + 17) > 0.45) p.rect(q - w * 0.6, h - 0.01, q + w * 0.6, h + 0.03); if (rnd(i + 23) > 0.6) p.seg(q, h, q, h + 0.09, 0.0013); }
    // the near city: x, half width, height, crown, columns of windows
    const T = [[0.02, 0.045, 0.40, 1, 5], [0.112, 0.036, 0.56, 2, 4], [0.2, 0.044, 0.44, 0, 5], [0.31, 0.054, 0.71, 3, 6], [0.415, 0.041, 0.50, 1, 4], [0.5, 0.036, 0.62, 4, 4], [0.59, 0.05, 0.38, 0, 5], [0.69, 0.04, 0.45, 2, 4], [0.785, 0.049, 0.33, 1, 5], [0.885, 0.037, 0.53, 2, 4], [0.975, 0.045, 0.37, 0, 5]];
    const total = T.reduce((a, t) => a + t[4], 0); let col = 0;
    for (const [tx, hw, h, crown, cols] of T) {
      const q = tx * A, w = hw * A * (A < 1 ? 1.12 : 1), body = mixc(G, S, 0.1), dark = mixc(D, G, 0.35), edge = q + w * 0.56, k = w;
      const block = (half: number, y0: number, y1: number) => { p.ink(body); p.rect(q - half, y0, q + half, y1); p.ink(dark); p.rect(q + half * 0.62, y0, q + half, y1); };
      if (crown === 1) { block(k * 0.8, h - 0.001, h + 0.028); block(k * 0.5, h + 0.027, h + 0.055); }
      if (crown === 2) { block(k * 0.72, h - 0.001, h + 0.045); block(k * 0.46, h + 0.044, h + 0.085); block(k * 0.22, h + 0.084, h + 0.115); p.ink(dark); p.seg(q, h + 0.11, q, h + 0.19, 0.0016, 1, 0.0006); }
      if (crown === 3) { // the tall one: stepped shoulders, a tapering crown of arches, a needle
        block(k * 0.8, h - 0.001, h + 0.03); block(k * 0.62, h + 0.029, h + 0.062);
        for (const s of [0, 1]) { p.ink(s ? dark : body); for (let i = 0; i <= 24; i++) { const u = i / 24, ww = k * 0.5 * Math.pow(1 - u, 0.62) + 0.0014, y = h + 0.061 + 0.13 * u; p.a(q + (s ? 0.25 * ww : -ww), y).b(q + (s ? ww : 0.25 * ww), y); } p.fill(); }
        p.ink(B); for (let j = 0; j < 4; j++) { const y = h + 0.07 + 0.022 * j, r = k * (0.33 - 0.07 * j); for (let i = 0; i <= 14; i++) { const a = Math.PI * i / 14; p.to(q + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, 0.0009); } p.stroke(); }
        p.ink(dark); p.seg(q, h + 0.18, q, h + 0.285, 0.0022, 1, 0.0005);
      }
      if (crown === 4) { block(k * 0.78, h - 0.001, h + 0.022); p.ink(body); for (let i = 0; i <= 24; i++) { const a = Math.PI * i / 24; p.a(q + Math.cos(a) * k * 0.6, h + 0.021).b(q + Math.cos(a) * k * 0.6, h + 0.021 + Math.sin(a) * k * 0.72); } p.fill(); p.ink(dark); p.seg(q, h + 0.02 + k * 0.7, q, h + 0.09 + k * 0.7, 0.0016, 1, 0.0006); }
      p.ink(body); p.rect(q - w, -0.02, q + w, h);
      p.ink(dark); p.rect(edge, -0.02, q + w, h);
      // windows: every column is a pitch and lights from the street up
      const x0 = q - w * 0.86, x1 = edge - w * 0.12, cw = (x1 - x0) / cols, top = h - 0.03;
      for (let j = 0; j < cols; j++, col++) {
        const v = clamp01(this.hear.at((col + 0.5) / total) * (0.55 + 0.6 * reach)), cx = x0 + (j + 0.5) * cw, wh = cw * (0.17 + 0.1 * x.weight);
        const pill = (y1: number) => { p.v(cx - wh, -0.02).v(cx + wh, -0.02); for (let i = 0; i <= 8; i++) { const a = Math.PI * i / 8; p.v(cx + Math.cos(a) * wh, y1 - wh + Math.sin(a) * wh); } p.poly(); };
        p.ink(dark); pill(top); p.ink(mixc(mixc(C, B, 0.5), L, 0.25 + 0.5 * v)); pill(0.03 + (top - 0.03) * Math.min(1, 0.06 + 0.98 * v));
      }
    }
    p.flush();
  }

  // ---------------------------------------------------------------- ocean liner
  private liner(x: Ctx) {
    const { p, A, W, S, G, C, D, L, reach } = x, cx = A * (A < 1 ? 0.56 : 0.635), wy = 0.15, s = 0.77 * x.size * (A < 1 ? 0.8 : 1), X = (u: number) => cx + u * s, Y = (v: number) => wy + v * s;
    // smoke: strands of the spectrum blown away from the funnel, low notes underneath
    const fx = X(0), fy = Y(0.955), n = 10 + x.count * 14;
    const smoke = x.night ? L : D;
    for (let i = 0; i < Math.ceil(n); i++) {
      const k = (i + 0.5) / n - 0.5, pitch = (i + 0.5) / Math.ceil(n);
      p.ink(mixc(smoke, S, i % 2 ? 0.34 : 0.08), clamp01(n - i));
      for (let j = 0; j <= 90; j++) {
        const q = j / 90, open = 0.03 * s + (0.36 + 0.05 * Math.sin(x.t * 0.2)) * Math.pow(q, 1.15), v = this.past.soft(pitch, q * 3.4, 0.09) * ease(0, 0.08, q);
        const X1 = fx - 0.02 * s - q * (fx + 0.12), Y1 = fy - 0.004 + 0.012 * Math.sin(q * 3) - 0.26 * Math.pow(q, 1.7) + k * open + 0.022 * q * Math.sin(q * 9 - x.t * 0.9 + k * 1.5);
        p.to(X1, Y1, (open / n) * Math.min(0.62, 0.07 * x.weight + 0.95 * v * Math.min(1, 0.3 + 1.4 * v) * reach) + 0.0004, 1 - 0.25 * q);
      }
      p.stroke();
    }
    // superstructure, seen from dead ahead: light on the left, shade on the right
    const shade = mixc(L, D, 0.3), box = (h: number, y0: number, y1: number, split = 0.28) => { p.ink(L); p.rect(X(-h), Y(y0), X(h), Y(y1)); p.ink(shade); p.rect(X(h * split), Y(y0), X(h), Y(y1)); };
    p.ink(D); p.seg(X(0), Y(0.7), X(0), Y(1.0), 0.0022, 1, 0.0012);
    // funnel
    const fun = (y0: number, y1: number, a: RGB, b: RGB) => { const w = (y: number) => 0.088 - 0.012 * (y - 0.7) / 0.26; for (const t of [0, 1]) { p.ink(t ? b : a); const N = 14; for (let k = 0; k <= N; k++) { const q = k / N, u = t ? lerp(0.22, 1, q) : lerp(-1, 0.22, q), dip = 0.016 * Math.sqrt(Math.max(0, 1 - u * u)); p.a(X(u * w(y0)), Y(y0 - dip)).b(X(u * w(y1)), Y(y1 - dip)); } p.fill(); } };
    p.ink(D); p.ellipse(X(0), Y(0.955), 0.076 * s, 0.014 * s); fun(0.72, 0.9, C, mixc(C, D, 0.4)); fun(0.9, 0.955, mixc(D, G, 0.3), D); p.ink(mixc(D, S, 0.25)); p.ellipse(X(0), Y(0.955), 0.072 * s, 0.0105 * s);
    box(0.13, 0.66, 0.74); box(0.17, 0.6, 0.675); p.ink(D); for (let k = 0; k < 11; k++) { const u = -0.1125 + k * 0.0225; p.rect(X(u - 0.008), Y(0.705), X(u + 0.008), Y(0.724)); }
    p.ink(L); p.rect(X(-0.245), Y(0.655), X(0.245), Y(0.668)); p.ink(shade); p.rect(X(0.05), Y(0.655), X(0.245), Y(0.668)); p.ink(D); p.rect(X(-0.245), Y(0.6525), X(0.245), Y(0.6555));
    p.ink(D); for (let k = 0; k < 9; k++) { const u = -0.14 + k * 0.035; p.rect(X(u - 0.011), Y(0.622), X(u + 0.011), Y(0.636)); }
    box(0.215, 0.47, 0.602, 0.22);
    // hull: a tall black prow. The deck edge climbs to the stem, the sides flare and run down to the water
    const M = 80, edge = (t: number): [number, number] => { if (t < 0.4) { const q = t / 0.4; return [0.262 * Math.sin(q * Math.PI / 2), 0.6 - 0.085 * Math.pow(q, 1.6)]; } const q = (t - 0.4) / 0.6; return [0.262 - 0.012 * q - 0.115 * Math.pow(q, 2.6), 0.515 * (1 - q) - 0.01]; };
    for (const t of [-1, 1]) { p.ink(t < 0 ? (x.night ? mixc(G, L, 0.17) : mixc(D, G, 0.42)) : x.night ? mixc(G, L, 0.04) : D); for (let k = 0; k <= M; k++) { const e = edge(k / M); p.a(X(t < 0 ? 0 : 0), Y(e[1])).b(X(t * e[0]), Y(e[1])); } p.fill(); }
    // boot topping, a white line, the bright stem, anchors
    for (const t of [-1, 1]) { p.ink(t < 0 ? C : mixc(C, D, 0.42)); for (let k = 0; k <= 10; k++) { const q = 0.9 + 0.1 * k / 10, e = edge(q); p.a(X(0), Y(e[1] - 0.004)).b(X(t * e[0]), Y(e[1])); } p.fill(); }
    p.ink(L, 0.95); for (const t of [-1, 1]) { for (let k = 0; k <= 24; k++) { const e = edge(0.385 * k / 24); p.to(X(t * e[0]), Y(e[1] - 0.006), 0.0022 * s); } p.stroke(); }
    p.ink(L, 0.9); p.seg(X(0), Y(0.045), X(0), Y(0.592), 0.0007, 1, 0.0021);
    for (const t of [-1, 1]) { const ax = X(t * 0.085), ay = Y(0.395); p.ink(t < 0 ? D : mixc(D, G, 0.4)); p.disc(ax, ay + 0.012, 0.0085 * s); p.ink(mixc(L, D, t < 0 ? 0.25 : 0.5)); p.seg(ax, ay + 0.012, ax, ay - 0.026, 0.0022); for (let k = 0; k <= 12; k++) { const a = Math.PI * (1.12 + 0.76 * k / 12); p.to(ax + Math.cos(a) * 0.017, ay - 0.01 + Math.sin(a) * 0.017, 0.0021 * (0.5 + Math.sin((k / 12) * Math.PI))); } p.stroke(); }
    // the sea and the wave the bow throws up: every streak is a pitch
    p.ink(G); p.rect(-1, -1, A + 1, wy);
    for (const t of [-1, 1]) for (let i = 0; i < 9; i++) {
      const v = slot(this.hear.spec, i, 9), u = i / 8, w0 = 0.012 + 0.125 * (1 - u), len = (0.1 + 0.16 * u + 0.62 * reach * v) * (0.7 + 0.3 * W), y0 = wy - 0.004 - 0.135 * Math.pow(u, 1.1), rise = 0.012 + 0.018 * v;
      p.ink(i % 3 === 1 ? mixc(G, L, 0.5) : L);
      for (let k = 0; k <= 36; k++) { const q = k / 36; p.to(X(0) + t * (w0 * s * 1.1 + q * len), y0 + rise * 3.1 * q * Math.pow(1 - q, 2.2) - 0.03 * q * u, (0.0013 + 0.0032 * u + 0.004 * v) * Math.pow(Math.sin(Math.PI * Math.pow(q, 0.55)), 0.8)); } p.stroke();
    }
    p.ink(mixc(smoke, S, 0.12)); for (let i = 0; i < 6; i++) { const q = A * [0.1, 0.165, 0.2, 0.275, 0.9, 0.945][i], y = [0.4, 0.46, 0.36, 0.42, 0.52, 0.47][i] + 0.008 * Math.sin(x.t * 0.7 + i), z = [0.03, 0.022, 0.019, 0.016, 0.022, 0.017][i], fl = 0.22 + 0.16 * Math.sin(x.f.time * 2.6 + i * 1.9); for (const t of [-1, 1]) { for (let k = 0; k <= 14; k++) { const u = k / 14; p.to(q + t * z * u, y + z * (fl * 1.7 * Math.sin(u * 2.2) - 0.5 * u * u), 0.0024 * Math.pow(1 - u, 0.7) * (z / 0.024)); } p.stroke(); } }
    p.flush();
  }

  // ---------------------------------------------------------------- summit
  private summit(x: Ctx) {
    const { p, A, W, S, G, C, B, D, L, reach } = x, k = Math.min(1, 0.62 + 0.24 * A), X = (u: number) => A * 0.4 + (u - 0.4) * 1.6 * k, sx = X(0.545), sy = 0.56, R = 0.13 * W * x.size;
    // rays: low notes near the ground on both sides, high notes overhead. The sky is cut in rays already, music fills them
    const n = 19 + Math.round(x.count * 12) * 2, half = Math.PI * 1.2;
    p.ink(mixc(S, D, 0.13)); for (let i = 0; i < n; i++) { const a = Math.PI / 2 + (0.5 - i / (n - 1)) * half, w = (half / (n - 1)) * 0.25; p.v(sx, sy).v(sx + Math.cos(a - w) * 2.4, sy + Math.sin(a - w) * 2.4).v(sx + Math.cos(a + w) * 2.4, sy + Math.sin(a + w) * 2.4).poly(); }
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), a = Math.PI / 2 + (0.5 - u) * half, pitch = 1 - Math.abs(u - 0.5) * 2, v = this.hear.at(pitch * 0.94 + 0.02), h = this.hear.hitAt(pitch * 0.94 + 0.02);
      const w = (half / (n - 1)) * 0.25, r0 = R * (1.34 - 0.08 * x.weight), r1 = r0 + 0.05 + reach * (0.6 * v + 0.14 * h);
      p.ink(i % 2 ? C : B); p.v(sx + Math.cos(a - w) * r0, sy + Math.sin(a - w) * r0).v(sx + Math.cos(a - w) * r1, sy + Math.sin(a - w) * r1); for (let j = 1; j < 6; j++) { const q = a - w + 2 * w * j / 6; p.v(sx + Math.cos(q) * r1, sy + Math.sin(q) * r1); } p.v(sx + Math.cos(a + w) * r1, sy + Math.sin(a + w) * r1).v(sx + Math.cos(a + w) * r0, sy + Math.sin(a + w) * r0).poly();
    }
    p.ink(C); p.disc(sx, sy, R);
    const face = (l: number[], r: number[], ink: RGB) => { p.ink(ink); const at = (P: number[], y: number) => { for (let i = 0; i + 3 < P.length; i += 2) if (y <= P[i + 1] && y >= P[i + 3]) return P[i] + (P[i + 2] - P[i]) * (P[i + 1] - y) / Math.max(1e-6, P[i + 1] - P[i + 3]); return P[P.length - 2]; }; const top = Math.min(l[1], r[1]), bot = Math.max(l[l.length - 1], r[r.length - 1]), ys: number[] = []; for (const P of [l, r]) for (let i = 1; i < P.length; i += 2) if (P[i] <= top && P[i] >= bot) ys.push(P[i]); ys.sort((a, b) => b - a); for (const y of ys) p.a(X(at(l, y)), y).b(X(at(r, y)), y); p.fill(); };
    // the back range
    face([0.88, 0.5, 0.8, 0.4, 0.74, 0.36, 0.62, 0.2, 0.5, 0.05], [0.88, 0.5, 0.93, 0.43, 0.99, 0.4, 1.12, 0.22, 1.3, 0.05], mixc(S, D, 0.55));
    face([0.88, 0.5, 0.86, 0.44, 0.89, 0.4, 0.86, 0.34, 0.91, 0.26, 0.88, 0.05], [0.88, 0.5, 0.93, 0.43, 0.99, 0.4, 1.12, 0.22, 1.3, 0.05], mixc(L, S, 0.25));
    // the peak: shaded west face, bright east face, a broken ridge between them
    const west = [0.37, 0.9, 0.345, 0.845, 0.35, 0.82, 0.3, 0.72, 0.262, 0.665, 0.21, 0.6, 0.165, 0.51, 0.07, 0.38, -0.02, 0.29, -0.2, 0.1, -0.3, 0.0], east = [0.37, 0.9, 0.393, 0.86, 0.42, 0.79, 0.468, 0.715, 0.5, 0.64, 0.56, 0.56, 0.6, 0.47, 0.68, 0.37, 0.76, 0.25, 0.9, 0.1, 1.0, 0.0], ridge = [0.37, 0.9, 0.366, 0.85, 0.386, 0.79, 0.362, 0.72, 0.392, 0.655, 0.372, 0.58, 0.425, 0.49, 0.392, 0.4, 0.452, 0.3, 0.42, 0.2, 0.47, 0.1, 0.45, 0.0];
    face(west, east, D); face(ridge, east, L);
    // lesser ridges run down from every turn of the main one, each with a lit and a shaded side
    const plane = (P: number[], ink: RGB) => { p.ink(ink); for (let i = 0; i < P.length; i += 2) p.v(X(P[i]), P[i + 1]); p.poly(); };
    const mid = mixc(D, S, 0.2), pale = mixc(L, S, 0.2);
    plane([0.366, 0.85, 0.386, 0.79, 0.362, 0.72, 0.285, 0.565], mid); plane([0.362, 0.72, 0.392, 0.655, 0.372, 0.58, 0.225, 0.345], mid); plane([0.372, 0.58, 0.425, 0.49, 0.392, 0.4, 0.21, 0.13], mid); plane([0.392, 0.4, 0.452, 0.3, 0.42, 0.2, 0.32, 0.03], mid);
    plane([0.25, 0.62, 0.262, 0.545, 0.155, 0.36, 0.17, 0.46], mid); plane([0.128, 0.42, 0.14, 0.35, 0.02, 0.17, 0.045, 0.28], mid);
    plane([0.386, 0.79, 0.362, 0.72, 0.392, 0.655, 0.485, 0.555], pale); plane([0.392, 0.655, 0.372, 0.58, 0.425, 0.49, 0.585, 0.3], pale); plane([0.425, 0.49, 0.392, 0.4, 0.452, 0.3, 0.64, 0.09], pale);
    plane([0.505, 0.625, 0.52, 0.565, 0.69, 0.33, 0.6, 0.465], pale); plane([0.66, 0.375, 0.66, 0.31, 0.83, 0.1, 0.76, 0.24], pale);
    // foothills
    for (let j = 0; j < 2; j++) { p.ink(j ? G : mixc(G, S, 0.35)); for (let i = 0; i <= 140; i++) { const q = -0.02 + (A + 0.04) * i / 140, u = q / A; p.a(q, -0.05).b(q, j ? 0.085 + 0.05 * Math.sin(u * 4.2 + 2.6) + 0.012 * Math.sin(u * 11) : 0.17 + 0.05 * Math.sin(u * 5.5 + 0.4) + 0.012 * Math.sin(u * 13 + 1)); } p.fill(); }
    p.flush();
  }
  dispose() { this.p.dispose(); }
}

const FORMS = ['Striped Sun', 'Ringed Planet', 'Night Express', 'Harp Bridge', 'Palm Coast', 'Skyline', 'Ocean Liner', 'Summit'];
export const deco: ArtworkDef = {
  id: 'deco',
  name: 'Voyage',
  collection: 'Poster',
  blurb: 'Travel posters for places that don\'t exist yet. The music is part of each drawing: the slats of a sun, the rings of a planet, the strings of a bridge, the smoke of a ship.',
  palettes,
  roles: ['Sky', 'Ground', 'Accent', 'Second color', 'Dark', 'Light'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Poster', hint: 'Which poster', min: 0, max: 7, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'reach', label: 'Reach', hint: 'How far the shapes move when their notes play', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'count', label: 'Lines', hint: 'How many slats, rings, strings or rays the music is split into', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Weight', hint: 'Fine lines or bold ones', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Scale', hint: 'Size of the main shape', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'border', label: 'Border', hint: 'Width of the paper around the picture', min: 0, max: 1, step: 0.01, default: 0 },
  ],
  finish: { grain: 0.06, bloom: 0, vignette: 0.1, lift: [0.004, 0.004, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Voyage(ctx),
  variants: [
    { name: 'Striped Sun', params: { form: 0 }, palette: 'cream' },
    { name: 'Ringed Planet', params: { form: 1 }, palette: 'midnight' },
    { name: 'Night Express', params: { form: 2 }, palette: 'midnight' },
    { name: 'Harp Bridge', params: { form: 3 }, palette: 'dusk' },
    { name: 'Palm Coast', params: { form: 4 }, palette: 'teal' },
    { name: 'Skyline', params: { form: 5 }, palette: 'rose' },
    { name: 'Ocean Liner', params: { form: 6 }, palette: 'cream' },
    { name: 'Summit', params: { form: 7 }, palette: 'swiss' },
  ],
};
