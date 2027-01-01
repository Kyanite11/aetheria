// Watercolor: one subject per sheet, laid in with wet washes first and then petal by
// petal as the music plays. Flowers belong to pitches: a struck note opens its blossom
// and bends its stem. See lib/brushwork for how the paint works.

import type { Target } from '../gl/core';
import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { Rng, clamp } from '../lib/rng';
import { Hear } from './lib/hear';
import { BLADE, DROP, LEAF, LINE, PETAL, Painting, STEM, Session, Sheet, WASH, blendPig, pigment, type RGB } from './lib/brushwork';
import { Hills, type Ridge } from './lib/hills';

const SUBJECTS = ['Branch', 'Wisteria', 'Poppies', 'Irises', 'Hills'];
interface Pigs { flower: RGB; leaf: RGB; sky: RGB; heart: RGB; wood: RGB; pale: RGB }

const palettes: Palette[] = [
  // paper, blossom, leaf, sky & shadow, heart
  { id: 'garden', name: 'Camellia', colors: ['#f3ede1', '#c4506e', '#5f7f38', '#86a8c4', '#d9a23f'] },
  { id: 'plum', name: 'Plum', colors: ['#f2ece0', '#a8304f', '#6b7a3a', '#bdb6a8', '#e2bf55'] },
  { id: 'dusk', name: 'Wisteria', colors: ['#f2ebe0', '#7d55a8', '#6e8a4a', '#d6a6a0', '#e0b050'] },
  { id: 'ochre', name: 'Poppy', colors: ['#f1e9da', '#c8452c', '#7b8a3e', '#d8c49a', '#3a2c2a'] },
  { id: 'sea', name: 'Iris', colors: ['#f1ece2', '#3d5ea6', '#4f7a52', '#9bb8c9', '#d8a838'] },
  { id: 'evening', name: 'Evening', colors: ['#f4ecdf', '#d9795a', '#5f7a4e', '#6f8fb5', '#e3a848'] },
];

class Watercolor implements ArtworkInstance {
  private sheet: Sheet; private hills: Hills; private session: Session;
  private hear = new Hear(0.3, 0.45);
  private art: Painting | null = null; private made = ''; private pal = palettes[0]; private seed: number;
  private pigs!: Pigs;
  constructor(ctx: ArtContext) {
    this.sheet = new Sheet(ctx, true); this.hills = new Hills(ctx); this.session = new Session(!!ctx.preview);
    this.seed = Math.floor(ctx.seed * 1e6);
  }
  resize(w: number, h: number, pxPerCss: number) { this.sheet.resize(w, h, pxPerCss); }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const A = f.aspect, h = this.hear, form = clamp(Math.round(f.params.form ?? 0), 0, SUBJECTS.length - 1), size = f.params.size ?? 1;
    h.update(f);
    const key = `${form}:${A.toFixed(2)}:${size.toFixed(2)}:${this.pal.colors.join()}`;
    if (this.made.split(':')[0] !== String(form)) this.session.restart();
    if (key !== this.made || this.session.step(f, this.art!.end, h)) { this.made = key; this.compose(form, A, size); this.session.step({ ...f, dt: 0 }, this.art!.end, h); }
    const art = this.art!, s = this.sheet, water = f.params.water ?? 1, clock = this.session.clock;
    art.move(f, h, f.time);
    art.lay(s, clock, 1, 1, water);
    s.begin();
    if (this.hills.ridges.length) {
      this.hills.update(h, f.dt, (0.8 + 2.4 * f.shared.lively) * f.motion);
      this.hills.draw({ A, px: 1 / out.h, time: f.time * f.motion, wet: true, ink: 1, done: (i) => clamp((clock - (i + 1) * 1.3) / 2.2), sky: this.pigs.sky, glow: this.pigs.flower, skyInk: 0.95, skyFrom: 0.42 });
    }
    s.marks(A);
    s.show(out, { paper: this.pal.colors[0], dark: false, A, gran: 0.20 + 0.75 * (f.params.granulation ?? 0.5), bleed: 1.4 * water, wash: this.session.wash });
  }

  private compose(form: number, A: number, size: number) {
    const c = this.pal.colors, pig = (x: string) => pigment(x, c[0]), flower = pig(c[1]), leaf = pig(c[2]);
    const g: Pigs = { flower, leaf, sky: pig(c[3]), heart: pig(c[4]), wood: blendPig(pig('#4a3a30'), leaf, 0.25), pale: blendPig([0, 0, 0], flower, 0.45) };
    this.pigs = g;
    const p = new Painting(new Rng(this.seed + this.session.round * 7919 + form * 257), A), k = clamp(0.5 + 0.35 * A, 0.62, 1);
    this.hills.set([], A);
    [this.branch, this.wisteria, this.poppies, this.irises, this.land][form].call(this, p, A, k, g, size);
    p.end += 0.5;
    this.art = p;
  }
  /** Big pale pools of color behind everything. */
  private air(p: Painting, A: number, pig: RGB, spots: [number, number, number, number][]) { for (const [x, y, r, ink] of spots) p.dab(x * A, y, r, p.rng.range(-0.4, 0.4), WASH, pig, { ink, wet: 1, thin: p.rng.range(1.2, 1.9), dur: 1.8, cost: 0.45 }); }

  private bloom(p: Painting, x: number, y: number, s: number, g: Pigs, o: { petals?: number; ink?: number } = {}) {
    const r = p.rng, a0 = r.range(0, 6.28), flat = r.range(0.66, 1), tilt = r.range(-0.7, 0.7), n = o.petals ?? 5, ink = o.ink ?? 1, deep = blendPig(g.flower, g.heart, 0.25);
    p.part({ x, y, len: s, sway: 0.03, kick: 0.45, grow: 0.30 }, () => {
      const put = (a: number, d: number): [number, number] => { const u = Math.cos(a) * d, v = Math.sin(a) * d * flat; return [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)]; };
      for (let i = 0; i < n; i++) { const a = a0 + i * 6.2832 / n, q = put(a, s * 0.60); p.dab(q[0], q[1], s * r.range(0.54, 0.64), Math.atan2(q[1] - y, q[0] - x) - Math.PI / 2, PETAL, blendPig(g.pale, g.flower, r.range(0.0, 0.7)), { ink: ink * r.range(0.55, 0.85), root: deep, wet: 0.8, thin: n > 5 ? 0.9 : 1.05, dur: 0.35, cost: 0.05 }); }
      for (let i = 0; i < 9; i++) { const q = put(a0 + i * 0.698 + r.range(-0.2, 0.2), s * r.range(0.22, 0.46)); p.arc(x, y, q[0], q[1], 0.06, s * 0.016, LINE, deep, { ink: 0.8, dry: 0, dur: 0.07, cost: 0.006 }); p.dab(q[0], q[1], s * 0.062, 0, DROP, g.heart, { ink: 1.1, dur: 0.08, cost: 0.006 }); }
    });
  }
  private leaf(p: Painting, x: number, y: number, a: number, l: number, w: number, pig: RGB, ink = 0.75) {
    p.part({ x, y, len: l, sway: 0.05, kick: 0.5 }, () => {
      const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
      // two strokes side by side, with a line of paper between them for the vein
      p.arc(x, y, ex, ey, 0.16, w * 0.58, LEAF, pig, { ink, dry: 0.04, wet: 0.9, dur: 0.22, cost: 0.05 });
      p.arc(x, y, ex, ey, -0.02, w * 0.58, LEAF, pig, { ink: ink * 0.72, dry: 0.04, wet: 0.9, dur: 0.22, cost: 0.05 });
    });
  }

  private branch(p: Painting, A: number, k: number, g: Pigs, size: number) {
    const r = p.rng, side = r.sign(), X = (u: number) => side > 0 ? u : A - u, turn = (a: number) => side > 0 ? a : Math.PI - a;
    this.air(p, A, g.sky, [[side > 0 ? 0.62 : 0.38, 0.62, 0.36, 0.20], [side > 0 ? 0.30 : 0.70, 0.40, 0.30, 0.13]]);
    this.air(p, A, g.pale, [[side > 0 ? 0.48 : 0.52, 0.42, 0.28, 0.16]]);
    p.part({ x: X(-0.05), y: 0.2, len: 1.4, bend: true, sway: 0.008, kick: 0.05, pitch: 0.06 }, () => {
      const main = p.wood(X(-0.04), 0.27, turn(0.30), Math.min(1.25, A * 0.86), 0.017 * k, g.wood, { steps: 6, kink: 0.30, lift: 0.005 * side, dry: 0.30, ink: 0.72, wet: 0.8 }), spots: [number, number, number][] = [];
      main.forEach(([x, y, a], i) => {
        if (!i) return;
        for (let j = 0; j < 2; j++) { const s = (i + j) % 2 ? 1 : -1, t = p.wood(x, y, a + s * r.range(0.4, 0.9), k * r.range(0.12, 0.26), 0.0062 * k, g.wood, { steps: 3, kink: 0.25, lift: -0.08 * s, dry: 0.2, ink: 0.7, wet: 0.8 }); spots.push(t[1], t[2], t[3]); }
        spots.push([x, y, a]);
      });
      for (const [x, y, a] of spots) if (r.chance(0.6)) { const b = a + r.sign() * r.range(0.5, 1.2); this.leaf(p, x, y, b, k * r.range(0.055, 0.095), 0.017 * k, blendPig(g.leaf, g.heart, r.range(0, 0.25)), r.range(0.5, 0.85)); }
      for (const [x, y] of spots) {
        const n = r.chance(0.18) ? 0 : r.chance(0.35) ? 2 : 1;
        for (let i = 0; i < n; i++) this.bloom(p, x + r.gauss() * 0.030 * k, y + r.gauss() * 0.030 * k, r.range(0.034, 0.056) * k * size, g);
        if (r.chance(0.4)) p.dab(x + r.gauss() * 0.04 * k, y + r.gauss() * 0.04 * k, 0.011 * k * size, r.range(0, 6), PETAL, g.flower, { ink: 1, wet: 0.7, cost: 0.05 });
      }
    });
    for (let i = 0; i < 9; i++) p.dab(A * r.range(0.1, 0.9), r.range(0.06, 0.30), 0.011 * k, r.range(0, 6), PETAL, g.pale, { ink: 0.6, wet: 0.9, cost: 0.06 });
  }

  private wisteria(p: Painting, A: number, k: number, g: Pigs, size: number) {
    const r = p.rng, side = r.sign(), X = (u: number) => side > 0 ? u : A - u, n = Math.max(5, Math.round(5 + 4 * A));
    this.air(p, A, g.pale, [[0.3, 0.55, 0.34, 0.14], [0.72, 0.62, 0.34, 0.16]]);
    this.air(p, A, g.leaf, [[0.5, 0.93, 0.30, 0.16], [0.15, 0.95, 0.24, 0.14], [0.88, 0.95, 0.24, 0.14]]);
    p.wood(X(-0.03), 0.985, side > 0 ? -0.05 : Math.PI + 0.05, A * 1.08, 0.014 * k, g.wood, { steps: 7, kink: 0.14, dry: 0.3, ink: 0.7, wet: 0.7 });
    p.wood(X(-0.03), 0.90, side > 0 ? 0.03 : Math.PI - 0.03, A * 0.62, 0.0085 * k, g.wood, { steps: 5, kink: 0.20, dry: 0.3, ink: 0.65, wet: 0.7 });
    const order = Array.from({ length: n }, (_, i) => i).sort(() => r.next() - 0.5);
    for (const i of order) {
      const far = i % 3 === 1, x = A * (0.06 + 0.88 * (i + 0.5) / n) + r.range(-0.02, 0.02), y = 0.965 - r.range(0, 0.05), L = (far ? 0.30 : 0.46) * r.range(0.75, 1.25) * k, s = (far ? 0.042 : 0.058) * k * size, ink = far ? 0.42 : 0.92;
      for (let j = 0; j < 5; j++) { const a = -Math.PI / 2 + (j - 2) * 0.55 + r.range(-0.15, 0.15); this.leaf(p, x + (j - 2) * 0.012, y + 0.01, a, k * r.range(0.07, 0.12), 0.014 * k, g.leaf, ink * 0.8); }
      p.part({ x, y, len: L, bend: true, sway: 0.055, kick: 0.34, pitch: clamp((i + 0.5) / n) }, () => {
        p.stroke([x, y, x + 0.006, y - L * 0.35, x - 0.006, y - L * 0.7, x, y - L], 0.0018 * k, STEM, g.leaf, { ink: 0.8, dur: 0.3, cost: 0.12 });
        const rows = Math.round(13 + 8 * L);
        for (let j = 0; j < rows; j++) {
          const t = j / (rows - 1), w = s * Math.pow(Math.sin(Math.PI * (0.16 + 0.80 * (1 - t))), 0.8) * (1 - 0.45 * t), m = t < 0.55 ? 4 : t < 0.85 ? 3 : 1, cy = y - L * (0.05 + 0.95 * Math.pow(t, 0.92));
          p.part({ x, y: cy, len: s, sway: 0.02, kick: 0.25, grow: 0.16, pitch: clamp((i + 0.5) / n + (t - 0.5) * 0.10) }, () => {
            for (let q = 0; q < m; q++) {
              const u = m === 1 ? 0 : (q / (m - 1)) * 2 - 1, open = 1 - t;
              p.dab(x + u * w * 0.78 + r.gauss() * 0.002, cy - Math.abs(u) * 0.004 + r.gauss() * 0.003, s * (0.20 + 0.16 * open) * r.range(0.9, 1.15), Math.PI - u * 0.9 + r.range(-0.3, 0.3), PETAL,
                blendPig(g.flower, g.pale, clamp(open * 0.95 + r.range(-0.25, 0.25))), { ink: ink * r.range(0.6, 1.0), root: open > 0.5 && r.chance(0.35) ? blendPig(g.pale, g.heart, 0.5) : blendPig(g.flower, g.sky, 0.3), wet: 0.75, dur: 0.16, cost: 0.014 });
            }
          });
        }
      });
    }
  }

  private grass(p: Painting, A: number, k: number, pig: RGB, n: number, tall: number, ink: number) {
    const r = p.rng;
    for (let i = 0; i < n; i++) {
      const x = A * r.range(-0.02, 1.02), h = tall * r.range(0.45, 1.1), lean = r.gauss() * 0.28, y = -0.02;
      p.part({ x, y, len: h, bend: true, sway: 0.07, kick: 0.30, pitch: clamp(x / A) }, () => p.stroke([x, y, x + lean * h * 0.1, y + h * 0.4, x + lean * h * 0.4, y + h * 0.8, x + lean * h, y + h], k * r.range(0.0028, 0.0058), BLADE, pig, { ink: ink * r.range(0.6, 1.2), dry: 0.1, wet: 0.8, dur: 0.3, cost: 0.045 }));
    }
  }
  private poppies(p: Painting, A: number, k: number, g: Pigs, size: number) {
    const r = p.rng;
    this.air(p, A, g.sky, [[0.25, 0.80, 0.40, 0.34], [0.75, 0.86, 0.42, 0.34]]);
    this.air(p, A, g.leaf, [[0.18, 0.16, 0.30, 0.36], [0.55, 0.12, 0.34, 0.40], [0.88, 0.18, 0.28, 0.36]]);
    // far flowers are only touches of color in the wet grass
    for (let i = 0; i < 20; i++) { const y = r.range(0.24, 0.37); p.dab(A * r.range(0.02, 0.98), y, 0.011 * k * size * (1.9 - 3.2 * (y - 0.24)), r.range(-0.3, 0.3), WASH, g.flower, { ink: 0.62, wet: 0.6, thin: 1.3, dur: 0.4, cost: 0.05 }); }
    this.grass(p, A, k, blendPig(g.leaf, g.sky, 0.3), Math.round(26 * A), 0.34, 0.34);
    const n = Math.round(6 + 4.5 * A), slots = Array.from({ length: n }, (_, i) => i).sort(() => r.next() - 0.5);
    slots.forEach((i, j) => {
      const near = j / n, x = A * (0.05 + 0.90 * (i + 0.5) / n) + r.gauss() * 0.02, h = (0.30 + 0.36 * r.next() + 0.05 * near) * (0.75 + 0.25 * k), s = (0.050 + 0.040 * near) * k * size * r.range(0.85, 1.15), lean = r.range(-0.22, 0.22), y = -0.03;
      p.part({ x, y, len: h, bend: true, sway: 0.060, kick: 0.34, pitch: clamp((i + 0.5) / n) }, () => {
        const ex = x + lean * h, ey = y + h;
        p.stroke([x, y, x + lean * h * 0.05, y + h * 0.4, x + lean * h * 0.45, y + h * 0.8, ex, ey], 0.0028 * k, STEM, g.leaf, { ink: 0.95, dry: 0.05, wet: 0.7, dur: 0.45, cost: 0.2 });
        if (r.chance(0.18)) { p.dab(ex, ey, s * 0.32, lean, PETAL, blendPig(g.leaf, g.flower, 0.25), { ink: 0.9, wet: 0.7, cost: 0.1, thin: 0.75 }); return; }
        p.part({ x: ex, y: ey, len: s, sway: 0.05, kick: 0.5, grow: 0.24, pitch: clamp((i + 0.5) / n) }, () => {
          const up = r.range(0.38, 0.88), dark = blendPig(g.flower, g.heart, 0.75), a0 = r.range(-0.3, 0.3);
          // petals behind, then in front, overlapping so the color doubles where they cross
          const put = (a: number, d: number, big: number, ink: number) => { const px = ex + Math.cos(a) * d * s, py = ey + Math.sin(a) * d * s * up; p.dab(px, py, s * big, Math.atan2(Math.sin(a) * up, Math.cos(a)) - Math.PI / 2, PETAL, blendPig(g.flower, g.heart, r.range(0, 0.10)), { ink: ink * r.range(0.85, 1.15), root: dark, wet: 0.9, thin: 1.28, dur: 0.5, cost: 0.14 }); };
          put(1.15 + a0, 0.56, 0.60, 0.48); put(2.05 + a0, 0.56, 0.60, 0.48);
          put(0.05 + a0, 0.52, 0.60, 0.62); put(3.20 + a0, 0.52, 0.60, 0.62); put(-1.45 + a0, 0.44, 0.62, 0.62);
          p.dab(ex, ey, s * 0.15, 0, DROP, g.heart, { ink: 1.1, wet: 0.6, cost: 0.05 });
          for (let q = 0; q < 13; q++) { const a = q * 0.483 + r.range(-0.2, 0.2), d = s * r.range(0.22, 0.34); p.dab(ex + Math.cos(a) * d, ey + Math.sin(a) * d * up, s * 0.032, 0, DROP, g.heart, { ink: 1.1, dur: 0.06, cost: 0.006 }); }
        });
      });
    });
    this.grass(p, A, k, g.leaf, Math.round(24 * A), 0.24, 0.62);
  }

  private irises(p: Painting, A: number, k: number, g: Pigs, size: number) {
    const r = p.rng, n = Math.round(3 + 2.6 * A);
    this.air(p, A, g.sky, [[0.30, 0.62, 0.40, 0.26], [0.74, 0.70, 0.40, 0.28]]);
    this.air(p, A, g.leaf, [[0.30, 0.10, 0.28, 0.30], [0.72, 0.10, 0.30, 0.32]]);
    const blades = (m: number, ink: number, tall: number) => { for (let i = 0; i < m; i++) { const x = A * (0.03 + 0.94 * r.next()), h = tall * r.range(0.6, 1.1), lean = r.gauss() * 0.16; p.part({ x, y: -0.03, len: h, bend: true, sway: 0.04, kick: 0.2, pitch: clamp(x / A) }, () => p.stroke([x, -0.03, x, h * 0.4, x + lean * h * 0.4, h * 0.75, x + lean * h, h], k * r.range(0.008, 0.013), LEAF, blendPig(g.leaf, g.sky, r.range(0, 0.4)), { ink: ink * r.range(0.7, 1.15), dry: 0.1, wet: 0.9, dur: 0.4, cost: 0.13 })); } };
    blades(Math.round(11 * A), 0.34, 0.62);
    for (let i = 0; i < n; i++) {
      const x = A * (0.08 + 0.84 * (i + 0.5) / n) + r.gauss() * 0.015, h = (0.50 + 0.22 * ((i * 0.618 + 0.3) % 1)), s = 0.098 * k * size * r.range(0.88, 1.12), lean = r.range(-0.10, 0.10), deep = blendPig(g.flower, g.sky, 0.15), pale = blendPig(g.pale, g.sky, 0.25);
      p.part({ x, y: -0.03, len: h, bend: true, sway: 0.045, kick: 0.24, pitch: (i + 0.5) / n }, () => {
        const ex = x + lean * h, ey = h;
        p.stroke([x, -0.03, x, h * 0.4, x + lean * h * 0.5, h * 0.8, ex, ey], 0.0046 * k, STEM, g.leaf, { ink: 0.9, dry: 0.05, wet: 0.8, dur: 0.5, cost: 0.25 });
        p.arc(ex - 0.004, ey - s * 0.95, ex + 0.002, ey - s * 0.05, 0.10, 0.0085 * k, LEAF, blendPig(g.leaf, g.heart, 0.3), { ink: 0.7, wet: 0.9, cost: 0.08 });
        p.part({ x: ex, y: ey, len: s, sway: 0.03, kick: 0.4, grow: 0.17, pitch: (i + 0.5) / n }, () => {
          const petal = (a: number, d: number, big: number, pig: RGB, ink: number, thin: number) => p.dab(ex + Math.cos(a) * d * s, ey + Math.sin(a) * d * s, s * big, a - Math.PI / 2, PETAL, pig, { ink: ink * r.range(0.9, 1.1), root: blendPig(pig, deep, 0.6), wet: 0.9, thin, dur: 0.5, cost: 0.16 });
          // three stand up, three fall
          petal(1.57 + r.range(-0.1, 0.1), 0.52, 0.56, pale, 0.66, 0.80); petal(1.12, 0.50, 0.52, pale, 0.70, 0.70); petal(2.02, 0.50, 0.52, pale, 0.70, 0.70);
          petal(-0.30, 0.52, 0.50, deep, 0.66, 0.74); petal(Math.PI + 0.30, 0.52, 0.50, deep, 0.66, 0.74); petal(-1.57 + r.range(-0.15, 0.15), 0.54, 0.58, deep, 0.84, 0.86);
          for (const a of [-1.57, -0.35, Math.PI + 0.35]) {
            p.arc(ex + Math.cos(a) * s * 0.06, ey + Math.sin(a) * s * 0.06, ex + Math.cos(a) * s * 0.50, ey + Math.sin(a) * s * 0.50, 0.03, s * 0.055, LEAF, g.heart, { ink: 1, wet: 0.7, dur: 0.12, cost: 0.05 });
            for (let q = -2; q <= 2; q++) p.arc(ex + Math.cos(a + q * 0.08) * s * 0.30, ey + Math.sin(a + q * 0.08) * s * 0.30, ex + Math.cos(a + q * 0.19) * s * 0.78, ey + Math.sin(a + q * 0.19) * s * 0.78, 0.02 * q, s * 0.007, LINE, g.flower, { ink: 0.8, dry: 0, wet: 0.2, dur: 0.08, cost: 0.012 });
          }
        });
      });
    }
    blades(Math.round(10 * A), 0.72, 0.42);
  }

  private land(p: Painting, A: number, k: number, g: Pigs) {
    const r = p.rng, side = r.sign(), at = (u: number) => A * (0.5 + side * u), ridges: Ridge[] = [];
    const row = (y: number, amp: number, x: number, wide: number, dens: number, fall: number, pig: RGB, lift: number, rough = 0.4) => ridges.push({ y, amp, x: at(x), wide: A * wide, seed: r.range(1, 90), rough, dens, fall, pig, lift });
    const blue = blendPig(g.sky, g.flower, 0.22);
    row(0.50, 0.12, 0.22, 0.26, 0.62, 0.14, blue, 0.030, 0.8);
    row(0.43, 0.13, -0.24, 0.26, 0.75, 0.13, blendPig(blue, g.leaf, 0.25), 0.032, 0.6);
    row(0.34, 0.11, 0.30, 0.30, 0.72, 0.13, blendPig(blue, g.leaf, 0.6), 0.028);
    row(0.23, 0.10, -0.28, 0.34, 0.80, 0.14, g.leaf, 0.006);
    row(0.10, 0.09, 0.34, 0.34, 1.05, 0.16, blendPig(g.leaf, g.wood, 0.3), 0.004);
    this.hills.set(ridges, A);
    p.dab(at(-0.16), 0.70, 0.045 * k, 0, DROP, blendPig(g.flower, g.heart, 0.4), { ink: 0.55, wet: 1, dur: 1.5, cost: 1 });
    p.end = 8.2;
    // trees: a few wet touches each, with a trunk under them
    for (const [i, u, s] of [[3, -0.36, 0.055], [3, -0.31, 0.040], [3, -0.17, 0.036], [4, 0.24, 0.085], [4, 0.32, 0.110], [4, 0.41, 0.075]] as const) {
      const x = at(u + r.range(-0.012, 0.012)), y = this.hills.at(i, x, A).y - 0.004, h = s * k * r.range(0.9, 1.15), pig = blendPig(g.leaf, i === 4 ? g.wood : g.sky, r.range(0.1, 0.35));
      p.part({ x, y, len: h * 2, bend: true, sway: 0.03, kick: 0.25, pitch: clamp(0.5 + u) }, () => {
        p.arc(x, y, x + 0.004, y + h * 1.2, 0.04, h * 0.045, STEM, g.wood, { ink: 0.8, cost: 0.1 });
        for (let j = 0; j < 9; j++) { const a = r.range(0, 6.28), d = Math.sqrt(r.next()) * h * 0.52; p.dab(x + Math.cos(a) * d * 0.85, y + h * 1.25 + Math.sin(a) * d, h * r.range(0.30, 0.46), a, WASH, pig, { ink: r.range(0.55, 1.0), wet: 0.35, thin: 1.1, dur: 0.3, cost: 0.05 }); }
      });
    }
    for (let i = 0; i < 5; i++) { const s = k * (0.014 - 0.001 * i), x = at(0.06) + i * 0.036 * k, y = 0.80 + (i % 2 ? 0.013 : 0) * i * 0.6; for (const w of [-1, 1]) p.part({ x, y, len: s, sway: 0.28 * w, kick: 1.5 * w, pitch: 0.5 + 0.08 * i }, () => p.stroke([x, y, x + w * s * 0.4, y + s * 0.5, x + w * s * 0.9, y + s * 0.55, x + w * s * 1.5, y + s * 0.1], 0.0015 * k, LEAF, g.wood, { ink: 0.8, dur: 0.12, cost: 0.06 })); }
  }
  dispose() { this.sheet.dispose(); this.hills.dispose(); }
}

export const watercolor: ArtworkDef = {
  id: 'watercolor',
  name: 'Watercolor',
  collection: 'Painterly',
  blurb: 'Flowers and hills in wet color, laid down petal by petal while the music plays. Each flower belongs to a note, and opens a little wider when that note is played.',
  palettes,
  roles: ['Paper', 'Blossom', 'Leaf', 'Sky & shadow', 'Heart'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Subject', hint: 'What the music paints', min: 0, max: SUBJECTS.length - 1, step: 1, default: 0, format: (v) => SUBJECTS[Math.round(v)] ?? '' },
    { id: 'water', label: 'Water', hint: 'How wet the paper is and how far color runs', min: 0.4, max: 1.6, step: 0.01, default: 1 },
    { id: 'granulation', label: 'Granulation', hint: 'How much pigment settles into the paper grain', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Flower size', hint: 'How large the blossoms open', min: 0.6, max: 1.6, step: 0.01, default: 1 },
  ],
  finish: { grain: 0.03, bloom: 0, vignette: 0.12, lift: [0.004, 0.0035, 0.003], gain: [1, 0.995, 0.985], gamma: 1, saturation: 0.97 },
  ambientFps: 30,
  create: (ctx) => new Watercolor(ctx),
  variants: [
    { name: 'Cherry branch', params: { form: 0, water: 1.1, granulation: 0.5, size: 1 }, palette: 'garden' },
    { name: 'Wisteria', params: { form: 1, water: 1.1, granulation: 0.4, size: 1 }, palette: 'dusk' },
    { name: 'Poppy meadow', params: { form: 2, water: 1, granulation: 0.6, size: 1.1 }, palette: 'ochre' },
    { name: 'Iris', params: { form: 3, water: 1.1, granulation: 0.45, size: 1 }, palette: 'sea' },
    { name: 'Evening hills', params: { form: 4, water: 1.1, granulation: 0.6, size: 1 }, palette: 'evening' },
    { name: 'Plum blossom', params: { form: 0, water: 0.8, granulation: 0.8, size: 0.75 }, palette: 'plum' },
  ],
};
