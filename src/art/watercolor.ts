// Watercolor: a sheet that is never finished. Every flower, clump of grass, branch, hill
// and pool of color is its own thing with its own time. When that is up, water takes it,
// and something new is painted in its place, so the picture is always changing somewhere.
// Flowers belong to pitches: a struck note opens its blossom and bends its stem.
// See lib/brushwork for how the paint works.

import type { Target } from '../gl/core';
import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { Rng, clamp } from '../lib/rng';
import { Hear } from './lib/hear';
import { BLADE, DROP, LEAF, LINE, PETAL, Painting, STEM, Sheet, WASH, blendPig, gone, mixPots, pigment, type Item, type Part } from './lib/brushwork';
import { Hills } from './lib/hills';

const SUBJECTS = ['Branch', 'Wisteria', 'Poppies', 'Irises', 'Hills'];

// colors are recipes over five pots: blossom, leaf, sky, heart, and a brown for wood
const flower = [1, 0, 0, 0, 0], leaf = [0, 1, 0, 0, 0], sky = [0, 0, 1, 0, 0], heart = [0, 0, 0, 1, 0];
const wood = [0, 0.25, 0, 0, 0.75], pale = [0.45, 0, 0, 0, 0];

const palettes: Palette[] = [
  // paper, blossom, leaf, sky & shadow, heart
  { id: 'garden', name: 'Camellia', colors: ['#f3ede1', '#c4506e', '#5f7f38', '#86a8c4', '#d9a23f'] },
  { id: 'plum', name: 'Plum', colors: ['#f2ece0', '#a8304f', '#6b7a3a', '#bdb6a8', '#e2bf55'] },
  { id: 'dusk', name: 'Wisteria', colors: ['#f2ebe0', '#7d55a8', '#6e8a4a', '#d6a6a0', '#e0b050'] },
  { id: 'ochre', name: 'Poppy', colors: ['#f1e9da', '#c8452c', '#7b8a3e', '#d8c49a', '#3a2c2a'] },
  { id: 'sea', name: 'Iris', colors: ['#f1ece2', '#3d5ea6', '#4f7a52', '#9bb8c9', '#d8a838'] },
  { id: 'evening', name: 'Evening', colors: ['#f4ecdf', '#d9795a', '#5f7a4e', '#6f8fb5', '#e3a848'] },
];

/** A place on the sheet. Something stands there for about `life` seconds, fades, and is painted anew. */
interface Place { life: number; gap: number; due: number; wait: number; item: Item; owner: Item | null; leaving: boolean; make: () => void; after?: (i: Item) => void }

class Watercolor implements ArtworkInstance {
  private sheet: Sheet; private hills: Hills;
  private hear = new Hear(0.3, 0.45);
  private p!: Painting; private places: Place[] = [];
  private made = ''; private pal = palettes[0]; private seed: number;
  private clock = 0; private t = 0; private age = 0; private full = false; private first = 1;
  private calm = 0;   // no other big thing leaves before this
  private heads = new Map<number, [number, number]>();
  private ridge: { at: number; item: Item | null; pig: number[] }[] = []; private heaven = { at: 0, item: null as Item | null, seed: 0 };
  constructor(private ctx: ArtContext) {
    this.sheet = new Sheet(ctx, true); this.hills = new Hills(ctx);
    this.seed = Math.floor(ctx.seed * 1e6);
  }
  resize(w: number, h: number, pxPerCss: number) { this.sheet.resize(w, h, pxPerCss); }
  setPalette(p: Palette) { this.pal = p; }

  render(f: Frame, out: Target) {
    const A = f.aspect, h = this.hear, form = clamp(Math.round(f.params.form ?? 0), 0, SUBJECTS.length - 1), key = `${form}:${A.toFixed(2)}`;
    h.update(f);
    if (key !== this.made) {
      // another shape of window gets a new sheet, and stays as finished as it was
      const keep = this.full && this.made.split(':')[0] === String(form);
      this.made = key; this.compose(form, A);
      if (keep || this.ctx.preview) this.fill();
    }
    this.step(f);
    const c = this.pal.colors, pots = [c[1], c[2], c[3], c[4], '#4a3a30'].map((x) => pigment(x, c[0])), p = this.p, s = this.sheet, water = f.params.water ?? 1, clock = this.clock;
    p.basis = pots; p.size = f.params.size ?? 1;
    p.move(f, h, f.time);
    p.lay(s, clock, 1, 1, water);
    s.begin();
    if (this.hills.ridges.length) {
      this.hills.update(h, f.dt, (0.8 + 2.4 * f.shared.lively) * f.motion);
      this.hills.ridges.forEach((r, i) => { r.pig = mixPots(this.ridge[i].pig, pots); });
      const of = (i: number) => i < 0 ? this.heaven : this.ridge[i];
      this.hills.draw({ A, px: 1 / out.h, time: f.time * f.motion, wet: true, ink: 1, done: (i) => clamp((clock - of(i).at) / (i < 0 ? 5 : 2.2)), left: (i) => Math.pow(1 - gone(of(i).item), 1.5), sky: pots[2], glow: pots[0], skyInk: 0.95, skyFrom: 0.42, skySeed: this.heaven.seed });
    }
    s.marks(A);
    s.show(out, { paper: c[0], dark: false, A, gran: 0.20 + 0.75 * (f.params.granulation ?? 0.5), bleed: 1.4 * water, wash: 0 });
  }

  /** The brush paints, things leave, and new ones take their place. All of it waits while the music rests. */
  private step(f: Frame) {
    if (this.ctx.preview) return;
    const p = this.p, dt = f.dt * (1 - 0.95 * (f.rest ?? 0)), music = 0.35 + 0.9 * this.hear.energy + 1.1 * f.audio.energyFast;
    this.age += dt;
    if (!this.full) {
      // quick at first, so there is something to look at
      this.clock += dt * (this.first / 15) * music * (1 + 2.4 * Math.exp(-this.age / 2.2));
      if (this.clock > p.end + 0.5) this.fill();
      return;
    }
    this.t += dt * (0.55 + 0.9 * this.hear.energy);
    this.clock = Math.min(p.end + 5, this.clock + dt * 0.85 * music);
    let leaving = 0, dead = false;
    const seen = new Set<Item>();
    for (const m of p.marks) if (m.item) seen.add(m.item);
    for (const q of this.places) seen.add(q.item);
    for (const i of seen) if (i.fade > 0 && i.fade < 1) { i.fade = Math.min(1, i.fade + dt / 6); if (i.fade >= 1) dead = true; else leaving++; }
    if (dead) p.prune();
    this.places = this.places.filter((q) => !q.owner || q.owner.fade === 0);
    for (const q of [...this.places]) {
      if (q.leaving) { if (q.item.fade >= q.wait) this.paint(q); }
      // one brush: nothing else leaves while it still has a lot to do
      else if (this.t > q.due && (!q.gap || this.t > this.calm) && leaving < 4 && p.end - this.clock < 0.7) { q.item.fade = 1e-3; q.leaving = true; leaving++; if (q.gap) this.calm = this.t + q.gap; }
    }
  }
  private paint(q: Place) {
    this.p.end = Math.max(this.p.end, this.clock);
    q.leaving = false; q.item = this.p.item(q.make, q.owner); q.due = this.t + q.life * this.p.rng.range(0.8, 1.25); q.after?.(q.item);
  }
  /** The first version of the sheet is done. From here on its things leave one after another. */
  private fill() {
    this.full = true; this.clock = this.p.end + 5;
    const order = this.places.map((_, i) => i).sort(() => this.p.rng.next() - 0.5);
    order.forEach((i, n) => { const q = this.places[i]; q.due = this.t + 1 + q.life * n / order.length; });
  }
  private place(life: number, make: () => void, o: { wait?: number; gap?: number; owner?: Item | null; after?: (i: Item) => void } = {}) {
    const q: Place = { life, gap: o.gap ?? 0, due: this.t + life * this.p.rng.range(0.4, 1.2), wait: o.wait ?? 0.5, owner: o.owner ?? null, leaving: false, make, after: o.after, item: null! };
    q.item = this.p.item(make, q.owner); this.places.push(q); q.after?.(q.item);
  }

  private compose(form: number, A: number) {
    const p = this.p = new Painting(new Rng(this.seed + form * 257), A), k = clamp(0.5 + 0.35 * A, 0.62, 1);
    this.places = []; this.heads.clear(); this.calm = 0; this.hills.set([], A); this.ridge = []; this.clock = 0; this.age = 0; this.full = false;
    [this.branches, this.wisteria, this.poppies, this.irises, this.land][form].call(this, p, A, k);
    p.end += 0.5; this.first = p.end;
  }
  /** Big pale pools of color behind everything. They come back a little somewhere else. */
  private air(p: Painting, A: number, pig: number[], spots: [number, number, number, number][], life = 55) {
    const r = p.rng;
    for (const [x, y, size, ink] of spots) this.place(life, () => p.dab((x + r.range(-0.07, 0.07)) * A, y + r.range(-0.03, 0.03), size * r.range(0.85, 1.12), r.range(-0.4, 0.4), WASH, pig, { ink, wet: 1, thin: r.range(1.2, 1.9), dur: 1.8, cost: 0.45 }), { wait: 0.35 });
  }

  /** A spot for flower i: the best of a few tries, away from the other heads. */
  private spot(i: number, pick: () => [number, number]) {
    let best = pick(), far = -1;
    for (let n = 0; n < 3; n++) {
      const q = pick(); let d = 9;
      for (const [j, o] of this.heads) if (j !== i) d = Math.min(d, Math.hypot(q[0] - o[0], q[1] - o[1]));
      if (d > far) { far = d; best = q; }
    }
    this.heads.set(i, best);
    return best;
  }

  private bloom(p: Painting, x: number, y: number, s: number) {
    const r = p.rng, a0 = r.range(0, 6.28), flat = r.range(0.66, 1), tilt = r.range(-0.7, 0.7), deep = blendPig(flower, heart, 0.25);
    p.part({ x, y, len: s, sway: 0.03, kick: 0.45, grow: 0.30, flower: true }, () => {
      const put = (a: number, d: number): [number, number] => { const u = Math.cos(a) * d, v = Math.sin(a) * d * flat; return [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)]; };
      for (let i = 0; i < 5; i++) { const a = a0 + i * 1.2566, q = put(a, s * 0.60); p.dab(q[0], q[1], s * r.range(0.54, 0.64), Math.atan2(q[1] - y, q[0] - x) - Math.PI / 2, PETAL, blendPig(pale, flower, r.range(0.0, 0.7)), { ink: r.range(0.55, 0.85), root: deep, wet: 0.8, thin: 1.05, dur: 0.35, cost: 0.05 }); }
      for (let i = 0; i < 6; i++) { const q = put(a0 + i * 1.047 + r.range(-0.2, 0.2), s * r.range(0.22, 0.46)); p.arc(x, y, q[0], q[1], 0.06, s * 0.016, LINE, deep, { ink: 0.8, dry: 0, dur: 0.07, cost: 0.006 }); p.dab(q[0], q[1], s * 0.062, 0, DROP, heart, { ink: 1.1, dur: 0.08, cost: 0.006 }); }
    });
  }
  private leaf(p: Painting, x: number, y: number, a: number, l: number, w: number, pig: number[], ink = 0.75) {
    p.part({ x, y, len: l, sway: 0.05, kick: 0.5 }, () => {
      const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
      // two strokes side by side, with a line of paper between them for the vein
      p.arc(x, y, ex, ey, 0.16, w * 0.58, LEAF, pig, { ink, dry: 0.04, wet: 0.9, dur: 0.22, cost: 0.05 });
      p.arc(x, y, ex, ey, -0.02, w * 0.58, LEAF, pig, { ink: ink * 0.72, dry: 0.04, wet: 0.9, dur: 0.22, cost: 0.05 });
    });
  }

  private branches(p: Painting, A: number, k: number) {
    const r = p.rng, flip = r.chance(0.5);
    this.air(p, A, sky, [[0.66, 0.66, 0.34, 0.20], [0.28, 0.36, 0.30, 0.15]]);
    this.air(p, A, pale, [[0.48, 0.46, 0.28, 0.16], [0.80, 0.28, 0.22, 0.12]]);
    // boughs reach in from both sides, each at its own height. Blossoms open and fall on them one cluster at a time
    const bough = (fromLeft: boolean, y0: number, dir: number, reach: number, w: number) => {
      const side = fromLeft !== flip ? 1 : -1, X = (u: number) => side > 0 ? u : A - u, turn = (a: number) => side > 0 ? a : Math.PI - a;
      let spots: [number, number, number][] = [], self: Part;
      this.place(70, () => {
        const y = y0 + r.range(-0.05, 0.05); spots = [];
        p.part({ x: X(-0.05), y, len: 1.4, bend: true, sway: 0.010, kick: 0.05, pitch: r.range(0.03, 0.3) }, (part) => {
          self = part;
          const main = p.wood(X(-0.04), y, turn(dir + r.range(-0.08, 0.08)), reach * r.range(0.9, 1.08), w * k, wood, { steps: 5, kink: 0.30, lift: 0.005 * side, dry: 0.30, ink: 0.72, wet: 0.8 });
          main.forEach(([x, yy, a], i) => {
            if (!i) return;
            for (let j = 0; j < 2; j++) { const s = (i + j) % 2 ? 1 : -1, t = p.wood(x, yy, a + s * r.range(0.4, 0.9), k * r.range(0.10, 0.21), 0.0058 * k, wood, { steps: 2, kink: 0.25, lift: -0.08 * s, dry: 0.2, ink: 0.7, wet: 0.8 }); spots.push(t[1], t[2]); }
            spots.push([x, yy, a]);
          });
          for (const [x, yy, a] of spots) if (r.chance(0.6)) this.leaf(p, x, yy, a + r.sign() * r.range(0.5, 1.2), k * r.range(0.055, 0.095), 0.017 * k, blendPig(leaf, heart, r.range(0, 0.25)), r.range(0.5, 0.85));
        });
      }, { wait: 0.85, gap: 32, after: (owner) => {
        // the blossoms are places of their own, on this bough
        const on = self;
        for (const [x, yy] of spots) this.place(r.range(24, 38), () => p.inside(on, () => {
          const n = r.chance(0.28) ? 0 : r.chance(0.28) ? 2 : 1;
          for (let i = 0; i < n; i++) this.bloom(p, x + r.gauss() * 0.030 * k, yy + r.gauss() * 0.030 * k, r.range(0.034, 0.054) * k);
          if (!n || r.chance(0.35)) p.dab(x + r.gauss() * 0.035 * k, yy + r.gauss() * 0.035 * k, 0.011 * k, r.range(0, 6), PETAL, flower, { ink: 1, wet: 0.7, cost: 0.05 });
        }), { owner });
      } });
    };
    if (A < 1) { bough(true, 0.20, 0.30, 0.64 * A + 0.1, 0.014); bough(false, 0.52, 0.22, 0.6 * A + 0.1, 0.013); bough(true, 0.86, 0.02, 0.56 * A + 0.1, 0.012); }
    else { bough(true, 0.22, 0.20, 0.60 * A, 0.016); bough(false, 0.84, -0.02, 0.44 * A, 0.012); }
    for (let i = 0; i < 9; i++) this.place(18, () => p.dab(A * r.range(0.05, 0.95), r.range(0.05, 0.42), 0.011 * k, r.range(0, 6), PETAL, pale, { ink: 0.7, wet: 0.9, cost: 0.06 }));
  }

  private wisteria(p: Painting, A: number, k: number) {
    const r = p.rng, side = r.sign(), n = Math.max(5, Math.round(5 + 4 * A));
    this.air(p, A, pale, [[0.3, 0.55, 0.34, 0.14], [0.72, 0.62, 0.34, 0.16]]);
    this.air(p, A, leaf, [[0.5, 0.93, 0.30, 0.16], [0.15, 0.95, 0.24, 0.14], [0.88, 0.95, 0.24, 0.14]]);
    for (const [s, y, len, w] of [[side, 0.975, 1.08, 0.014], [-side, 0.945, 0.66, 0.0090]]) this.place(70, () => p.wood(s > 0 ? -0.03 : A + 0.03, y, s > 0 ? -0.02 : Math.PI + 0.02, A * len * r.range(0.9, 1.05), w * k, wood, { steps: 7, kink: 0.10, dry: 0.3, ink: 0.7, wet: 0.7 }), { wait: 0.7, gap: 30 });
    for (const i of Array.from({ length: n }, (_, j) => j).sort(() => r.next() - 0.5)) this.place(34, () => {
      const far = r.chance(0.34), x = A * (0.06 + 0.88 * (i + 0.5) / n) + r.range(-0.03, 0.03), y = 0.965 - r.range(0, 0.05), L = (far ? 0.30 : 0.47) * r.range(0.75, 1.3) * k, s = (far ? 0.042 : 0.058) * k, ink = far ? 0.42 : 0.92;
      for (let j = 0; j < 5; j++) this.leaf(p, x + (j - 2) * 0.012, y + 0.01, -Math.PI / 2 + (j - 2) * 0.55 + r.range(-0.15, 0.15), k * r.range(0.07, 0.12), 0.014 * k, leaf, ink * 0.8);
      p.part({ x, y, len: L, bend: true, sway: 0.055, kick: 0.34, pitch: clamp((i + 0.5) / n) }, () => {
        p.stroke([x, y, x + 0.006, y - L * 0.35, x - 0.006, y - L * 0.7, x, y - L], 0.0018 * k, STEM, leaf, { ink: 0.8, dur: 0.3, cost: 0.12 });
        const rows = Math.round(13 + 8 * L);
        for (let j = 0; j < rows; j++) {
          const t = j / (rows - 1), w = s * Math.pow(Math.sin(Math.PI * (0.16 + 0.80 * (1 - t))), 0.8) * (1 - 0.45 * t), m = t < 0.55 ? 4 : t < 0.85 ? 3 : 1, cy = y - L * (0.05 + 0.95 * Math.pow(t, 0.92));
          p.part({ x, y: cy, len: s, sway: 0.02, kick: 0.25, grow: 0.16, flower: true, pitch: clamp((i + 0.5) / n + (t - 0.5) * 0.10) }, () => {
            for (let q = 0; q < m; q++) {
              const u = m === 1 ? 0 : (q / (m - 1)) * 2 - 1, open = 1 - t;
              p.dab(x + u * w * 0.78 + r.gauss() * 0.002, cy - Math.abs(u) * 0.004 + r.gauss() * 0.003, s * (0.20 + 0.16 * open) * r.range(0.9, 1.15), Math.PI - u * 0.9 + r.range(-0.3, 0.3), PETAL,
                blendPig(flower, pale, clamp(open * 0.95 + r.range(-0.25, 0.25))), { ink: ink * r.range(0.6, 1.0), root: open > 0.5 && r.chance(0.35) ? blendPig(pale, heart, 0.5) : blendPig(flower, sky, 0.3), wet: 0.75, dur: 0.16, cost: 0.014 });
            }
          });
        }
      });
    });
  }

  /** Grass in clumps, so a patch of it can grow back. */
  private grass(p: Painting, A: number, k: number, pig: number[], n: number, tall: number, ink: number) {
    const r = p.rng, clumps = Math.max(3, Math.round(4 * A));
    for (let c = 0; c < clumps; c++) this.place(44, () => {
      for (let i = 0; i < n / clumps; i++) {
        const x = A * ((c + r.range(-0.15, 1.15)) / clumps), h = tall * r.range(0.45, 1.1), lean = r.gauss() * 0.28, y = -0.02;
        p.part({ x, y, len: h, bend: true, sway: 0.07, kick: 0.30, pitch: clamp(x / A) }, () => p.stroke([x, y, x + lean * h * 0.1, y + h * 0.4, x + lean * h * 0.4, y + h * 0.8, x + lean * h, y + h], k * r.range(0.0028, 0.0058), BLADE, pig, { ink: ink * r.range(0.6, 1.2), dry: 0.1, wet: 0.8, dur: 0.3, cost: 0.045 }));
      }
    }, { wait: 0.25 });
  }
  private poppies(p: Painting, A: number, k: number) {
    const r = p.rng;
    this.air(p, A, sky, [[0.25, 0.80, 0.40, 0.34], [0.75, 0.86, 0.42, 0.34]]);
    this.air(p, A, leaf, [[0.18, 0.16, 0.30, 0.36], [0.55, 0.12, 0.34, 0.40], [0.88, 0.18, 0.28, 0.36]]);
    // far flowers are only touches of color in the wet grass
    for (let c = 0; c < 7; c++) this.place(30, () => { for (let i = 0; i < 3; i++) { const y = r.range(0.24, 0.37); p.dab(A * ((c + r.next()) / 7), y, 0.011 * k * (1.9 - 3.2 * (y - 0.24)), r.range(-0.3, 0.3), WASH, flower, { ink: 0.62, wet: 0.6, thin: 1.3, dur: 0.4, cost: 0.05 }); } });
    this.grass(p, A, k, blendPig(leaf, sky, 0.3), Math.round(26 * A), 0.34, 0.34);
    const n = Math.round(6 + 4.5 * A);
    for (const i of Array.from({ length: n }, (_, j) => j).sort(() => r.next() - 0.5)) this.place(30, () => {
      const near = r.next(), lean = r.range(-0.22, 0.22), [hx, h] = this.spot(i, () => [A * (0.05 + 0.90 * (i + 0.5) / n) + r.gauss() * 0.05, (0.28 + 0.44 * r.next()) * (0.75 + 0.25 * k)]), x = hx - lean * h, s = (0.055 + 0.044 * near) * k * r.range(0.85, 1.15), y = -0.03;
      p.part({ x, y, len: h, bend: true, sway: 0.060, kick: 0.34, pitch: clamp((i + 0.5) / n) }, () => {
        const ex = x + lean * h, ey = y + h;
        p.stroke([x, y, x + lean * h * 0.05, y + h * 0.4, x + lean * h * 0.45, y + h * 0.8, ex, ey], 0.0028 * k, STEM, leaf, { ink: 0.95, dry: 0.05, wet: 0.7, dur: 0.45, cost: 0.2 });
        if (r.chance(0.16)) { p.dab(ex, ey, s * 0.32, lean, PETAL, blendPig(leaf, flower, 0.25), { ink: 0.9, wet: 0.7, cost: 0.1, thin: 0.75 }); return; }
        p.part({ x: ex, y: ey, len: s, sway: 0.05, kick: 0.5, grow: 0.24, flower: true, pitch: clamp((i + 0.5) / n) }, () => {
          const up = r.range(0.38, 0.88), dark = blendPig(flower, heart, 0.75), a0 = r.range(-0.3, 0.3);
          // petals behind, then in front, overlapping so the color doubles where they cross
          const put = (a: number, d: number, big: number, ink: number) => p.dab(ex + Math.cos(a) * d * s, ey + Math.sin(a) * d * s * up, s * big, Math.atan2(Math.sin(a) * up, Math.cos(a)) - Math.PI / 2, PETAL, blendPig(flower, heart, r.range(0, 0.10)), { ink: ink * r.range(0.85, 1.15), root: dark, wet: 0.9, thin: 1.28, dur: 0.5, cost: 0.14 });
          put(1.15 + a0, 0.56, 0.60, 0.48); put(2.05 + a0, 0.56, 0.60, 0.48);
          put(0.05 + a0, 0.52, 0.60, 0.62); put(3.20 + a0, 0.52, 0.60, 0.62); put(-1.45 + a0, 0.44, 0.62, 0.62);
          p.dab(ex, ey, s * 0.15, 0, DROP, heart, { ink: 1.1, wet: 0.6, cost: 0.05 });
          for (let q = 0; q < 13; q++) { const a = q * 0.483 + r.range(-0.2, 0.2), d = s * r.range(0.22, 0.34); p.dab(ex + Math.cos(a) * d, ey + Math.sin(a) * d * up, s * 0.032, 0, DROP, heart, { ink: 1.1, dur: 0.06, cost: 0.006 }); }
        });
      });
    });
    this.grass(p, A, k, leaf, Math.round(24 * A), 0.24, 0.62);
  }

  private irises(p: Painting, A: number, k: number) {
    const r = p.rng, n = Math.round(3 + 2.6 * A);
    this.air(p, A, sky, [[0.30, 0.62, 0.40, 0.26], [0.74, 0.70, 0.40, 0.28]]);
    this.air(p, A, leaf, [[0.30, 0.10, 0.28, 0.30], [0.72, 0.10, 0.30, 0.32]]);
    const blades = (m: number, ink: number, tall: number) => {
      const clumps = Math.max(3, Math.round(3 * A));
      for (let c = 0; c < clumps; c++) this.place(42, () => { for (let i = 0; i < m / clumps; i++) { const x = A * (0.02 + 0.96 * (c + r.next()) / clumps), h = tall * r.range(0.6, 1.1), lean = r.gauss() * 0.16; p.part({ x, y: -0.03, len: h, bend: true, sway: 0.04, kick: 0.2, pitch: clamp(x / A) }, () => p.stroke([x, -0.03, x, h * 0.4, x + lean * h * 0.4, h * 0.75, x + lean * h, h], k * r.range(0.008, 0.013), LEAF, blendPig(leaf, sky, r.range(0, 0.4)), { ink: ink * r.range(0.7, 1.15), dry: 0.1, wet: 0.9, dur: 0.4, cost: 0.13 })); } }, { wait: 0.3 });
    };
    blades(Math.round(11 * A), 0.34, 0.62);
    for (let i = 0; i < n; i++) this.place(28, () => {
      const lean = r.range(-0.10, 0.10), [hx, h] = this.spot(i, () => [A * (0.08 + 0.84 * (i + 0.5) / n) + r.gauss() * 0.04, r.range(0.44, 0.76)]), x = hx - lean * h, s = 0.098 * k * r.range(0.88, 1.12), deep = blendPig(flower, sky, 0.15), light = blendPig(pale, sky, 0.25);
      p.part({ x, y: -0.03, len: h, bend: true, sway: 0.045, kick: 0.24, pitch: (i + 0.5) / n }, () => {
        const ex = x + lean * h, ey = h;
        p.stroke([x, -0.03, x, h * 0.4, x + lean * h * 0.5, h * 0.8, ex, ey], 0.0046 * k, STEM, leaf, { ink: 0.9, dry: 0.05, wet: 0.8, dur: 0.5, cost: 0.25 });
        p.arc(ex - 0.004, ey - s * 0.95, ex + 0.002, ey - s * 0.05, 0.10, 0.0085 * k, LEAF, blendPig(leaf, heart, 0.3), { ink: 0.7, wet: 0.9, cost: 0.08 });
        p.part({ x: ex, y: ey, len: s, sway: 0.03, kick: 0.4, grow: 0.17, flower: true, pitch: (i + 0.5) / n }, () => {
          const petal = (a: number, d: number, big: number, pig: number[], ink: number, thin: number) => p.dab(ex + Math.cos(a) * d * s, ey + Math.sin(a) * d * s, s * big, a - Math.PI / 2, PETAL, pig, { ink: ink * r.range(0.9, 1.1), root: blendPig(pig, deep, 0.6), wet: 0.9, thin, dur: 0.5, cost: 0.16 });
          // three stand up, three fall
          petal(1.57 + r.range(-0.1, 0.1), 0.52, 0.56, light, 0.66, 0.80); petal(1.12, 0.50, 0.52, light, 0.70, 0.70); petal(2.02, 0.50, 0.52, light, 0.70, 0.70);
          petal(-0.30, 0.52, 0.50, deep, 0.66, 0.74); petal(Math.PI + 0.30, 0.52, 0.50, deep, 0.66, 0.74); petal(-1.57 + r.range(-0.15, 0.15), 0.54, 0.58, deep, 0.84, 0.86);
          for (const a of [-1.57, -0.35, Math.PI + 0.35]) {
            p.arc(ex + Math.cos(a) * s * 0.06, ey + Math.sin(a) * s * 0.06, ex + Math.cos(a) * s * 0.50, ey + Math.sin(a) * s * 0.50, 0.03, s * 0.055, LEAF, heart, { ink: 1, wet: 0.7, dur: 0.12, cost: 0.05 });
            for (let q = -2; q <= 2; q++) p.arc(ex + Math.cos(a + q * 0.08) * s * 0.30, ey + Math.sin(a + q * 0.08) * s * 0.30, ex + Math.cos(a + q * 0.19) * s * 0.78, ey + Math.sin(a + q * 0.19) * s * 0.78, 0.02 * q, s * 0.007, LINE, flower, { ink: 0.8, dry: 0, wet: 0.2, dur: 0.08, cost: 0.012 });
          }
        });
      });
    });
    blades(Math.round(10 * A), 0.72, 0.42);
  }

  private land(p: Painting, A: number, k: number) {
    const r = p.rng, side = r.sign(), at = (u: number) => A * (0.5 + side * u), blue = blendPig(sky, flower, 0.22);
    this.place(75, () => { this.heaven = { at: p.end, item: null, seed: r.range(1, 90) }; p.end += 1.3; }, { wait: 1, gap: 9, after: (item) => { this.heaven.item = item; } });
    const row = (i: number, y: number, amp: number, u: number, wide: number, dens: number, fall: number, pig: number[], lift: number, rough: number, trees: [number, number][]) => {
      this.place(46, () => {
        // the next hill here has its top somewhere else
        this.hills.put(i, { y: y + r.range(-0.015, 0.015), amp: amp * r.range(0.85, 1.2), x: at(u + r.range(-0.14, 0.14)), wide: A * wide, seed: r.range(1, 90), rough, dens, fall, pig: [0, 0, 0], lift }, A);
        this.ridge[i] = { at: p.end, pig, item: null }; p.end += 1.3;
      }, { wait: 1, gap: 9, after: (owner) => {
        this.ridge[i].item = owner;
        for (const [v, s] of trees) this.place(r.range(30, 50), () => this.tree(p, i, at(v + r.range(-0.03, 0.03)), s * k * r.range(0.85, 1.2), A), { owner });
      } });
    };
    row(0, 0.50, 0.12, 0.22, 0.26, 0.62, 0.14, blue, 0.030, 0.8, []);
    row(1, 0.43, 0.13, -0.24, 0.26, 0.75, 0.13, blendPig(blue, leaf, 0.25), 0.032, 0.6, []);
    row(2, 0.34, 0.11, 0.30, 0.30, 0.72, 0.13, blendPig(blue, leaf, 0.6), 0.028, 0.4, []);
    row(3, 0.23, 0.10, -0.28, 0.34, 0.80, 0.14, leaf, 0.006, 0.4, [[-0.36, 0.055], [-0.29, 0.042], [-0.15, 0.036]]);
    row(4, 0.10, 0.09, 0.34, 0.34, 1.05, 0.16, blendPig(leaf, wood, 0.3), 0.004, 0.4, [[0.23, 0.085], [0.33, 0.110], [0.42, 0.075]]);
    this.place(70, () => p.dab(at(r.range(-0.26, 0.05)), r.range(0.66, 0.76), 0.045 * k, 0, DROP, blendPig(flower, heart, 0.4), { ink: 0.55, wet: 1, dur: 1.5, cost: 1 }), { wait: 0.9 });
    this.place(34, () => {
      const x0 = at(r.range(0.05, 0.24)), y0 = r.range(0.78, 0.88);
      for (let i = 0; i < 5; i++) { const s = k * (0.014 - 0.001 * i), x = x0 + i * 0.036 * k, y = y0 + (i % 2 ? 0.013 : 0) * i * 0.6; for (const w of [-1, 1]) p.part({ x, y, len: s, sway: 0.28 * w, kick: 1.5 * w, pitch: 0.5 + 0.08 * i }, () => p.stroke([x, y, x + w * s * 0.4, y + s * 0.5, x + w * s * 0.9, y + s * 0.55, x + w * s * 1.5, y + s * 0.1], 0.0015 * k, LEAF, wood, { ink: 0.8, dur: 0.12, cost: 0.06 })); }
    }, { wait: 0.9 });
  }
  /** A few wet touches with a trunk under them. */
  private tree(p: Painting, i: number, x: number, h: number, A: number) {
    const r = p.rng, y = this.hills.at(i, x, A).y - 0.004, pig = blendPig(leaf, i === 4 ? wood : sky, r.range(0.1, 0.35));
    p.part({ x, y, len: h * 2, bend: true, sway: 0.03, kick: 0.25, pitch: clamp(x / A) }, () => {
      p.arc(x, y, x + 0.004, y + h * 1.2, 0.04, h * 0.045, STEM, wood, { ink: 0.8, cost: 0.1 });
      for (let j = 0; j < 9; j++) { const a = r.range(0, 6.28), d = Math.sqrt(r.next()) * h * 0.52; p.dab(x + Math.cos(a) * d * 0.85, y + h * 1.25 + Math.sin(a) * d, h * r.range(0.30, 0.46), a, WASH, pig, { ink: r.range(0.55, 1.0), wet: 0.35, thin: 1.1, dur: 0.3, cost: 0.05 }); }
    });
  }
  dispose() { this.sheet.dispose(); this.hills.dispose(); }
}

export const watercolor: ArtworkDef = {
  id: 'watercolor',
  name: 'Watercolor',
  collection: 'Painterly',
  blurb: 'Flowers and hills in wet color, and the painting is never finished. Old ones fade, new ones get painted in their place, and each flower opens a little wider when its note is played.',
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
