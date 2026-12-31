// Solstice — flat Japanese and Swiss prints around one sun, on lib/print:
//   Rising Sun    the sun's reflection is a stack of bars, a pitch per bar
//   Line Sun      a sheet of fine lines; the sun is where they thicken, and
//                 every note runs outward along its own line
//   Split Totem   half discs either side of a split, stretching as they play
//   Cut Target    a target cut into strips that slide out of line and back
//   Moon Phases   low to high across, the newest sound at the bottom; every
//                 moon waxes with its pitch and the wave climbs the sheet
//   Orbital Arch  arches that reach round as far as their pitch plays

import type { Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Past, Print, legible, mixc, slot, type RGB } from './lib/print';

const palettes: Palette[] = [
  // paper, field, sun, ink, accent
  { id: 'kyoto', name: 'Kyoto print', colors: ['#efe6d5', '#1d2d3d', '#e44d2e', '#171615', '#e8b64c'] },
  { id: 'bauhaus', name: 'Bauhaus', colors: ['#f2ece0', '#233a5c', '#d93c26', '#181818', '#eab838'] },
  { id: 'midnight', name: 'Midnight litho', colors: ['#141722', '#25314a', '#f0744a', '#efe7d6', '#72c8b8'], dark: true },
  { id: 'matcha', name: 'Matcha', colors: ['#eee8d8', '#2f4538', '#d96b38', '#1b201c', '#d8b464'] },
  { id: 'persimmon', name: 'Persimmon', colors: ['#e8873c', '#6d2430', '#fbe9c6', '#2a1320', '#f6c66a'] },
  { id: 'plum', name: 'Plum', colors: ['#2b1a2b', '#4a2a45', '#f0907a', '#f6e6d2', '#e2b25c'], dark: true },
];

interface Ctx { p: Print; f: Frame; A: number; W: number; P: RGB; F: RGB; S: RGB; I: RGB; C: RGB; scale: number; reach: number; count: number }

class Solstice implements ArtworkInstance {
  private p: Print;
  private hear = new Hear(0.4, 0.6);
  private past = new Past(420);
  private pal = palettes[0];
  private slide = new Float32Array(48);
  private runs = new Float32Array(52 * 200);
  constructor(ctx: ArtContext) { this.p = new Print(ctx, 'solstice', 60000); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    this.hear.update(f); this.past.push(this.hear, f.dt);
    const c = this.pal.colors.map(lin), P = f.params, A = f.aspect;
    const x: Ctx = { p: this.p, f, A, W: Math.min(1, 0.3 + 0.62 * A), P: c[0], F: c[1], S: c[2], I: c[3], C: c[4], scale: 0.8 + 0.4 * (P.scale ?? 0.5), reach: 0.3 + 1.4 * (P.spacing ?? 0.5), count: P.count ?? 0.5 };
    this.p.begin(f, out, x.P);
    [this.rising, this.totem, this.phases, this.arch, this.lines, this.target][Math.round(P.mode ?? 0)]?.call(this, x);
    this.p.finish(P.border ?? 0, mixc(x.P, [1, 1, 1], this.pal.dark ? 0.02 : 0.25), x.I);
  }
  private rising(x: Ctx) {
    const { p, A, W, F, S, I, C, reach } = x, hz = 0.44, R = 0.29 * W * x.scale, cx = A / 2, cy = hz + R * 0.27;
    // rings of light; the bass runs out through them
    for (let i = 0; i < 5; i++) { const v = Math.max(this.past.soft(0.06, 0.05 + i * 0.13, 0.05), this.past.soft(0.18, 0.05 + i * 0.13, 0.05)); p.ink(I, 0.62 - i * 0.1); p.ring(cx, cy, R + 0.052 * (i + 1) * (0.7 + 0.3 * W) + 0.012 * v * reach, 0.0011 + 0.0034 * v * reach); }
    p.ink(S); p.disc(cx, cy, R);
    p.ink(F); p.rect(-1, -1, A + 1, hz);
    const n = Math.round(9 + x.count * 10), top = hz - 0.002, h = (top - 0.075) / n;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), v = slot(this.hear.spec, i, n), y1 = top - i * h, w = Math.min(A * 0.46, R * (0.95 - 0.42 * u) * 0.72 + R * 1.15 * reach * v * Math.min(1, 0.35 + v));
      p.ink(mixc(S, C, u)); p.rect(cx - w, y1 - h * (0.985 - 0.26 * u), cx + w, y1);
    }
    p.ink(I); p.rect(A * 0.07, hz - 0.0016, A * 0.93, hz + 0.0016);
  }
  private lines(x: Ctx) {
    const { p, A, W, S, I, C, P, reach } = x, n = Math.round(26 + x.count * 24), R = 0.33 * W * x.scale, cx = A * (A < 1 ? 0.5 : 0.4), cy = 0.54, gap = 1.04 / n, M = Math.round(70 + 60 * Math.min(1, A)), V = this.runs;
    // one run of the music per line, outward from the sun
    for (let i = 0; i < n; i++) for (let k = 0; k <= M; k++) V[i * 200 + k] = this.past.soft(i / (n - 1), 0.12 + Math.abs(-0.01 + (A + 0.02) * k / M - cx) / 0.62, 0.12);
    const draw = (inside: boolean) => {
      for (let i = 0; i < n; i++) {
        const y0 = -0.02 + (i + 0.5) * gap, skip = inside && Math.abs(y0 - cy) > R + 3 * gap; if (skip) continue;
        p.ink(I);
        for (let k = 0; k <= M; k++) {
          const q = -0.01 + (A + 0.02) * k / M, d = Math.abs(q - cx), v = V[i * 200 + k], fall = 1 / (1 + 1.1 * d * d);
          p.to(q, y0 + gap * 2.1 * reach * fall * v * Math.min(1, 0.25 + 1.2 * v), gap * (inside ? 0.31 + 0.12 * v : 0.05 + 0.3 * Math.min(1, v * v * 1.4 * reach) * fall));
        }
        p.stroke();
      }
    };
    draw(false); p.clipDisc(cx, cy, R, false); p.flush();
    p.clipDisc(cx, cy, R); p.ink(mixc(P, S, 0.16)); p.disc(cx, cy, R * 1.05); p.flush(); draw(true); p.flush({ tint: [S, S] }); p.noClip();
    // a small second body, for scale
    p.ink(C); p.disc(A * (A < 1 ? 0.82 : 0.83), 0.8, 0.032 * W); p.flush();
  }
  private totem(x: Ctx) {
    const { p, A, F, P, S, I, C, reach } = x, sx = A * 0.5, n = 5 + Math.round(x.count * 4), H = 0.92 / n, r = H * 0.5 * Math.min(1, 0.85 + 0.15 * x.scale), room = A * 0.5 - r - 0.03;
    p.ink(F); p.rect(sx, -1, A + 1, 2);
    const left = [I, S, C], right = [P, C, S];
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const y = 0.04 + (i + 0.5) * H, k = i * 2 + (s > 0 ? 1 : 0), v = slot(this.hear.spec, k, n * 2), want = 0.7 * reach * v * Math.min(1, 0.3 + v) * x.scale, out = room * (1 - Math.exp(-want / Math.max(0.05, room)));
      const ground = s < 0 ? P : F, a = (s < 0 ? left : right)[i % 3], b = legible(a, ground, P, I);
      const half = (rr: number, len: number, ink: RGB) => { p.ink(ink); const N = p.segs(rr, Math.PI); p.v(sx, y - rr); for (let q = 0; q <= N; q++) { const t = -Math.PI / 2 + Math.PI * q / N; p.v(sx + s * (len + Math.cos(t) * rr), y + Math.sin(t) * rr); } p.v(sx, y + rr); p.poly(); };
      half(r, out, a); half(r * 0.62, out, b); half(r * 0.3, out, (s < 0 ? left : right)[(i + 1) % 3]);
    }
  }
  private phases(x: Ctx) {
    const { p, A, F, P, S, C, reach } = x, cols = Math.max(4, Math.round((6 + x.count * 6) * Math.min(1, 0.25 + 0.5 * A))), cell = Math.min((A - Math.min(0.14, 0.12 * A)) / cols, 0.2), rows = Math.max(3, Math.min(9, Math.floor(0.9 / cell))), r = cell * 0.4 * Math.min(1.12, x.scale);
    const x0 = A / 2 - (cols - 1) / 2 * cell, y0 = 0.5 - (rows - 1) / 2 * cell, ground = this.pal.dark ? P : F, back = this.pal.dark ? mixc(P, F, 0.9) : mixc(F, P, 0.07);
    p.ink(ground); p.rect(-1, -1, A + 1, 2);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const v = this.past.soft((i + 0.5) / cols, j * 0.17, 0.05), cx = x0 + i * cell, cy = y0 + j * cell, q = Math.min(1, 0.1 + 0.95 * reach * Math.pow(v, 0.8)), s = 1, t = Math.cos(Math.PI * q);
      p.ink(back); p.disc(cx, cy, r); p.ink((i + j) % 2 ? C : S);
      const N = p.segs(r, Math.PI); for (let k = 0; k <= N; k++) { const a = -Math.PI / 2 + Math.PI * k / N, co = Math.cos(a) * r, si = Math.sin(a) * r; p.a(cx + s * co, cy + si).b(cx + s * co * t, cy + si); } p.fill();
    }
  }
  private arch(x: Ctx) {
    const { p, A, P, F, S, I, C, reach } = x, n = Math.round(7 + x.count * 7), R = Math.min(0.8 * x.scale, A * 0.47), cx = A / 2, by = 0.5 - R * 0.47, r0 = R * 0.17, step = (R - r0 - R * 0.035) / n;
    const N = p.segs(R, Math.PI) & ~1; p.ink(F); for (let k = 0; k <= N; k++) { const a = Math.PI * k / N; p.v(cx + Math.cos(a) * R, by + Math.sin(a) * R); } p.poly();
    for (let i = 0; i < n; i++) {
      const r = r0 + (i + 0.5) * step, u = i / (n - 1), v = slot(this.hear.spec, i, n), sweep = Math.PI * Math.min(0.985, 0.1 + 0.05 * Math.sin(this.hear.travel * 0.5 + i * 0.7) + 0.95 * reach * v * Math.min(1, 0.45 + v)), w = step * 0.33, a1 = Math.PI - sweep, ink = mixc(S, C, u);
      p.ink(mixc(F, legible(F, P, I), 0.07)); p.arc(cx, by, r, w, 0, Math.PI);
      p.ink(ink); p.arc(cx, by, r, w, a1, Math.PI); p.disc(cx + Math.cos(a1) * r, by + Math.sin(a1) * r, w);
      p.ink(legible(ink, F, P, I)); p.disc(cx + Math.cos(a1) * r, by + Math.sin(a1) * r, w * 0.46);
    }
    p.ink(P); p.rect(-1, -1, A + 1, by); p.ink(I); p.rect(cx - R - 0.05, by - 0.006, cx + R + 0.05, by);
  }
  private target(x: Ctx) {
    const { p, A, W, P, F, S, I, C, reach } = x, n = Math.round(9 + x.count * 10), R = Math.min(0.42 * W, A * 0.38) * x.scale, cx = A / 2, cy = 0.5, dt = x.f.realDt, h = 2 * R / n, room = Math.max(0.04, A / 2 - R - 0.03);
    p.ink(F); p.rect(-1, -1, A + 1, 2);
    const rings: RGB[] = [S, P, S, P, C, P, I === P ? F : S];
    for (let i = 0; i < n; i++) {
      const v = slot(this.hear.spec, i, n), want = 0.75 * reach * v * Math.min(1, 0.25 + v), to = room * (1 - Math.exp(-want / room)) * (i % 2 ? 1 : -1);
      this.slide[i] += (to - this.slide[i]) * (1 - Math.exp(-dt / (Math.abs(to) > Math.abs(this.slide[i]) ? 0.06 : 0.35)));
      const y0 = cy - R + i * h, y1 = y0 + h, ox = cx + this.slide[i];
      rings.forEach((ink, j) => { const r = R * (1 - j / rings.length), a = Math.max(y0, cy - r), b = Math.min(y1, cy + r); if (b - a < 1e-6) return; p.ink(ink); for (let k = 0; k <= 16; k++) { const y = a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * k / 16)), c = Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy))); p.a(ox - c, y).b(ox + c, y); } p.fill(); });
    }
    p.ink(F, 0.9); for (let i = 1; i < n; i++) { const y = cy - R + i * h; p.rect(-1, y - 0.0011, A + 1, y + 0.0011); }
  }
  dispose() { this.p.dispose(); }
}

const MODES = ['Rising Sun', 'Split Totem', 'Moon Phases', 'Orbital Arch', 'Line Sun', 'Cut Target'];
export const solstice: ArtworkDef = {
  id: 'solstice',
  name: 'Solstice',
  collection: 'Poster',
  blurb: 'Flat prints around one sun. Its reflection, its lines, its moons and arches each belong to a pitch, low to high, and move when that pitch plays.',
  palettes,
  roles: ['Paper', 'Field', 'Primary', 'Ink', 'Accent'],
  tint: 2,
  controls: [
    { id: 'mode', label: 'Composition', hint: 'Poster layout', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => MODES[Math.round(v)] ?? '' },
    { id: 'scale', label: 'Scale', hint: 'Size of the main shape', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'spacing', label: 'Reach', hint: 'How far the shapes move when their notes play', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'count', label: 'Divisions', hint: 'How many bars, lines or moons share the music', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'border', label: 'Border', hint: 'Width of the paper around the picture', min: 0, max: 1, step: 0.01, default: 0 },
  ],
  finish: { grain: 0.06, bloom: 0, vignette: 0.1, lift: [0.004, 0.004, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Solstice(ctx),
  variants: [
    { name: 'Rising Sun', params: { mode: 0 }, palette: 'kyoto' },
    { name: 'Line Sun', params: { mode: 4 }, palette: 'kyoto' },
    { name: 'Split Totem', params: { mode: 1 }, palette: 'bauhaus' },
    { name: 'Cut Target', params: { mode: 5 }, palette: 'persimmon' },
    { name: 'Moon Phases', params: { mode: 2 }, palette: 'midnight' },
    { name: 'Orbital Arch', params: { mode: 3 }, palette: 'matcha' },
  ],
};
