// Sumi: ink on washi. One subject per sheet, composed first and then painted stroke
// by stroke at the pace of the music. What is painted stays alive: bamboo and reeds
// bend in the wind and spring when their note is struck, blossoms swell, ridges
// breathe with the spectrum. The ensō is painted without end, and its bristles are
// the spectrum itself. See lib/brushwork for how the paint works.

import { PRELUDE, type Program, type Target } from '../../gl/core';
import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from '../types';
import { Rng, clamp } from '../../lib/rng';
import { Hear } from '../lib/hear';
import { BLADE, CANE, DROP, LEAF, LINE, MOON, PETAL, Painting, STEM, Session, Sheet, WASH, blendPig, pigment, type RGB } from '../lib/brushwork';
import { Hills, type Ridge } from '../lib/hills';

const SUBJECTS = ['Mountains', 'Bamboo', 'Ensō', 'Plum', 'Reeds', 'Pine'];
const TURN = 512, BANDS = 24;

const ENSO = PRELUDE + `
uniform sampler2D uRing;      // around: pressure, dryness and the bands that were sounding when the brush passed
uniform float uAspect, uPx, uR, uHead, uInk, uWet;
uniform vec3 uPig;
void main() {
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  float r = length(p), turn = fract(0.5 - atan(p.x, p.y) / 6.2831853 * -1.0);
  if (abs(r - uR) > 0.16) { fragColor = vec4(0.0); return; }
  float ago = fract(uHead - turn);                                   // 0 under the brush, 1 where it will be next
  vec2 h = texture(uRing, vec2(turn, 0.5 / ${(BANDS + 1).toFixed(1)})).rg;
  float w = h.r * mix(0.25, 1.0, smoothstep(0.0, 0.014, ago));
  float grain = vnoise(p * 420.0) * 0.6 + vnoise(p * 150.0) * 0.4 - 0.5;
  float x = (r - uR) / w, d = abs(r - uR) - w + grain * 0.0045, s = (turn + floor(uHead - turn)) * 6.2831853 * uR;
  float soft = uPx + 0.0014, cov = 1.0 - smoothstep(-soft, soft, d);
  // every bristle track carries one band, bass inside and treble outside: it runs dry where its band was quiet
  float band = texture(uRing, vec2(turn, (1.5 + clamp(x * 0.5 + 0.5, 0.0, 1.0) * ${(BANDS - 1).toFixed(1)}) / ${(BANDS + 1).toFixed(1)})).r;
  float b = vnoise(vec2(x * 7.0 + 3.0, s * 3.0)) * 0.36 + vnoise(vec2(x * 19.0, s * 6.0 + 9.0)) * 0.38 + vnoise(vec2(x * 47.0 + 5.0, s * 14.0)) * 0.26;
  float dry = clamp(h.g + 0.20 * abs(x) - 0.42 * band, 0.0, 1.0);
  cov *= mix(1.0, smoothstep(dry * 0.80 - 0.05, dry * 0.80 + 0.08, b), smoothstep(0.03, 0.15, dry));
  float body = 0.95 + 0.55 * (b - 0.5) + 0.25 * band + 0.35 * exp(d / 0.0035) * step(d, soft);
  float left = 1.0 - smoothstep(0.80, 0.97, ago + 0.10 * (b - 0.5));   // old ink sinks away ahead of the brush
  float creep = 0.14 * uWet * exp(-max(d, 0.0) / 0.0045) * step(0.0, d) * vnoise(p * 210.0) * left;
  float wet = exp(-ago * 26.0);
  fragColor = vec4(uPig * uInk * (cov * left * body * (1.25 + 0.5 * wet) + creep), 0.0);
}`;

const palettes: Palette[] = [
  // colors: paper, ink, accent, thin ink
  { id: 'washi', name: 'Washi', colors: ['#ece4d4', '#1b1a1c', '#a8432f', '#8a7a68'] },
  { id: 'shu', name: 'Shu', colors: ['#efe6d5', '#24201d', '#b5462a', '#9a7c5c'] },
  { id: 'indigo', name: 'Indigo', colors: ['#e6e3da', '#1b2944', '#b8604a', '#5c6f8f'] },
  { id: 'moss', name: 'Moss', colors: ['#e3e0cf', '#283126', '#a8583a', '#6d7a5e'] },
  { id: 'night', name: 'Night', colors: ['#1e1c19', '#e8dfcc', '#d0a868', '#a89a82'], dark: true },
];

class Sumi implements ArtworkInstance {
  private sheet: Sheet; private hills: Hills; private pEnso: Program;
  private hear = new Hear(0.3, 0.4);
  private session: Session;
  private art: Painting | null = null;
  private made = '';
  private pal = palettes[0];
  private seed: number;
  private ridgeAt: number[] = [];
  private ring: WebGLTexture; private ringData = new Float32Array(TURN * (BANDS + 1) * 2); private head = 0; private press = 0.03; private cell = -1;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.sheet = new Sheet(ctx, false); this.hills = new Hills(ctx); this.pEnso = ctx.program('sumi.enso', ENSO);
    this.session = new Session(!!ctx.preview);
    this.seed = Math.floor(ctx.seed * 1e6);
    this.ring = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.ring);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, TURN, BANDS + 1, 0, gl.RG, gl.FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  resize(w: number, h: number, pxPerCss: number) { this.sheet.resize(w, h, pxPerCss); }
  setPalette(p: Palette) { this.pal = p; }

  render(f: Frame, out: Target) {
    const A = f.aspect, h = this.hear, subject = clamp(Math.round(f.params.subject ?? 0), 0, SUBJECTS.length - 1), size = f.params.brush ?? 1;
    h.update(f);
    const key = `${subject}:${A.toFixed(2)}:${size.toFixed(2)}:${this.pal.colors.join()}`, other = this.made.split(':')[0] !== String(subject);
    if (other) { this.session.restart(); if (subject === 2) this.begin(); }
    if (key !== this.made || this.session.step(f, this.art?.end ?? 1, h)) { this.made = key; this.compose(subject, A, size); }
    if (this.ctx.preview && this.art) this.session.step(f, this.art.end, h);
    const art = this.art!, s = this.sheet, ink = f.params.ink ?? 1, bleed = f.params.bleed ?? 1, clock = this.session.clock;
    art.move(f, h, f.time);
    art.lay(s, clock, 1, ink, bleed);
    s.begin();
    if (this.hills.ridges.length) {
      this.hills.update(h, f.dt, (0.4 + 1.1 * f.shared.lively) * f.motion);
      this.hills.draw({ A, px: 1 / out.h, time: f.time * f.motion, wet: false, ink: ink * (this.pal.dark ? 0.62 : 1), done: (i) => clamp((clock - (this.ridgeAt[i] ?? 0)) / 2.2) });
    }
    if (subject === 2) this.enso(f, A, size, ink, bleed, out);
    s.marks(A);
    s.show(out, { paper: this.pal.colors[0], dark: !!this.pal.dark, A, gran: 0.55, bleed, wash: subject === 2 ? 0 : this.session.wash });
  }

  /** The brush goes around about every fourteen seconds and remembers what was playing where. */
  private begin() {
    this.head = 0.58; this.cell = -1; this.press = 0.034;
    // most of a circle to start with, as if it had just been painted
    for (let i = 0; i < TURN; i++) this.write(i, 0.030 + 0.016 * Math.sin(i * 0.013 + 1) * Math.sin(i * 0.031), (i / TURN + 1 - 0.58) % 1, (k) => 0.35 + 0.3 * Math.sin(k * 0.9 + i * 0.012) * Math.sin(k * 0.37 - i * 0.021));
  }
  private write(i: number, w: number, phase: number, band: (k: number) => number) {
    const d = this.ringData, row = TURN * 2;
    d[i * 2] = w; d[i * 2 + 1] = 0.06 + 0.74 * Math.pow(phase, 1.5);      // full of ink where it starts, dry where it ends
    for (let k = 0; k < BANDS; k++) d[row * (k + 1) + i * 2] = band(k);
  }
  private enso(f: Frame, A: number, size: number, ink: number, bleed: number, out: Target) {
    const gl = this.ctx.gl, h = this.hear, rest = 1 - (f.rest ?? 0), live = 0.5 + f.shared.lively;
    this.head += f.dt * rest * (0.045 + 0.05 * h.energy) * (this.ctx.preview ? 0 : 1);
    const want = Math.min(0.052, 0.014 + 0.030 * h.energy + 0.030 * live * Math.max(h.low * 0.8, f.audio.kick * 0.7, f.audio.energyFast)) * size;
    this.press += (want - this.press) * (1 - Math.exp(-f.realDt / (want > this.press ? 0.09 : 0.35)));
    const to = Math.floor(this.head * TURN);
    if (this.cell < 0) this.cell = to;
    for (; this.cell < to; this.cell++) this.write(this.cell % TURN, this.press, ((this.cell / TURN) + 1 - 0.58) % 1, (k) => h.at((k + 0.5) / BANDS));
    gl.bindTexture(gl.TEXTURE_2D, this.ring);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TURN, BANDS + 1, gl.RG, gl.FLOAT, this.ringData);
    const c = this.pal.colors;
    this.pEnso.use().tex('uRing', this.ring).f('uAspect', A).f('uPx', 1 / out.h).f('uR', 0.31 * Math.min(1, A * 1.12)).f('uHead', this.head).f('uInk', ink).f('uWet', bleed).v3('uPig', pigment(c[1], c[0], this.pal.dark));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private compose(subject: number, A: number, size: number) {
    const c = this.pal.colors, dark = !!this.pal.dark, ink = pigment(c[1], c[0], dark), thin = pigment(c[3], c[0], dark), red = pigment(c[2], c[0], dark), wash = blendPig(ink, thin, 0.55);
    const rng = new Rng(this.seed + this.session.round * 7919 + subject * 131), p = new Painting(rng, A), k = clamp(0.5 + 0.35 * A, 0.62, 1) * size;
    this.hills.set([], A); this.ridgeAt = [];
    const pigs = { ink, thin, red, wash };
    if (subject === 0) this.mountains(p, A, k, pigs);
    else if (subject === 1) this.bamboo(p, A, k, pigs);
    else if (subject === 2) p.seal(A * 0.5 + 0.31 * Math.min(1, A * 1.12) + 0.055, 0.5 - 0.31 * Math.min(1, A * 1.12) - 0.01, 0.019, red);
    else if (subject === 3) this.plum(p, A, k, pigs);
    else if (subject === 4) this.reeds(p, A, k, pigs);
    else this.pine(p, A, k, pigs);
    p.end += 0.5;
    this.art = p;
  }

  private mountains(p: Painting, A: number, k: number, c: Record<'ink' | 'thin' | 'red' | 'wash', RGB>) {
    const r = p.rng, side = r.sign(), at = (u: number) => A * (0.5 + side * u), ridges: Ridge[] = [];
    const row = (y: number, amp: number, x: number, wide: number, dens: number, fall: number, pig: RGB, lift: number) => ridges.push({ y, amp, x: at(x), wide: Math.max(0.13, A * wide), seed: r.range(1, 90), rough: 1, dens, fall, pig, lift });
    row(0.57, 0.16, 0.20, 0.20, 0.13, 0.13, c.wash, 0.030);
    row(0.50, 0.20, -0.20, 0.22, 0.20, 0.12, c.wash, 0.036);
    row(0.40, 0.20, 0.26, 0.20, 0.32, 0.11, c.wash, 0.038);
    row(0.28, 0.15, -0.30, 0.24, 0.52, 0.10, c.ink, 0.030);
    row(0.005, 0.27, 0.40, 0.19, 0.95, 0.09, c.ink, 0.014);
    this.hills.set(ridges, A);
    p.dab(at(-0.04), 0.83, 0.042 * k, 0, DROP, c.red, { ink: 0.75, wet: 0.6, dur: 1.2, cost: 0.9 });
    this.ridgeAt = ridges.map((_, i) => 0.3 + i * 1.5);
    p.end = 7.2;
    // small pines on the near slope
    for (let i = 0; i < 7; i++) {
      const x = at([0.24, 0.27, 0.285, 0.34, 0.41, 0.43, 0.47][i] + r.range(-0.008, 0.008)), y = this.hills.at(4, x, A).y - 0.006, h = k * r.range(0.05, 0.11), lean = r.range(-0.12, 0.12);
      p.part({ x, y, len: h, bend: true, sway: 0.02, kick: 0.5, pitch: 0.2 + 0.1 * i }, () => {
        p.arc(x, y, x + lean * h, y + h, 0.04, 0.0022 * k, STEM, c.ink, { ink: 1.3, dry: 0.1, cost: 0.1 });
        for (let j = 0; j < 7; j++) { const t = 0.22 + 0.78 * j / 6, l = h * 0.42 * (1.12 - t) * r.range(0.8, 1.2), s = j % 2 ? 1 : -1, cx = x + lean * h * t; p.arc(cx - s * l * 0.35, y + h * t, cx + s * l, y + h * t - l * 0.30, 0.14 * s, 0.0052 * k * (1.25 - 0.6 * t), LEAF, c.ink, { ink: 1.2, dry: 0.3, cost: 0.035, dur: 0.15 }); }
      });
    }
    // a boat on the open water, and geese going home
    const bx = at(-0.20), by = 0.135;
    p.part({ x: bx, y: by, len: 0.1, sway: 0.03, kick: 0.25, pitch: 0.1 }, () => {
      p.stroke([bx - 0.045 * k, by + 0.007 * k, bx - 0.02 * k, by - 0.007 * k, bx + 0.02 * k, by - 0.007 * k, bx + 0.05 * k, by + 0.009 * k], 0.0042 * k, LINE, c.ink, { ink: 1.25, cost: 0.3 });
      p.arc(bx + 0.006 * k, by, bx + 0.008 * k, by + 0.022 * k, 0.1, 0.0045 * k, LEAF, c.ink, { ink: 1.1, cost: 0.1 });
      p.arc(bx - 0.012 * k, by + 0.03 * k, bx + 0.045 * k, by - 0.018 * k, 0, 0.0009, LINE, c.ink, { cost: 0.1 });
    });
    for (let i = 0; i < 3; i++) p.arc(bx - r.range(0.05, 0.12) * k, by - 0.022 - 0.014 * i, bx + r.range(0.05, 0.12) * k, by - 0.022 - 0.014 * i, 0.01, 0.0013, LINE, c.wash, { ink: 0.5, dry: 0.7, cost: 0.1 });
    this.geese(p, at(-0.26), 0.80, k, c.ink);
    p.seal(at(-0.44), 0.10, 0.017 * k, c.red);
  }

  private geese(p: Painting, x: number, y: number, k: number, pig: RGB) {
    for (let i = 0; i < 5; i++) {
      const s = k * (0.015 - 0.0012 * i), gx = x + k * (0.045 * i - 0.05) * 0.9, gy = y + k * (i % 2 ? 0.014 : -0.004) * i * 0.7;
      for (const w of [-1, 1]) p.part({ x: gx, y: gy, len: s, sway: 0.28 * w, kick: 1.6 * w, pitch: 0.55 + 0.07 * i }, () => p.stroke([gx, gy, gx + w * s * 0.4, gy + s * 0.5, gx + w * s * 0.9, gy + s * 0.55, gx + w * s * 1.5, gy + s * 0.1], 0.0017 * k, LEAF, pig, { ink: 1.1, dry: 0.1, dur: 0.12, cost: 0.06 }));
    }
  }

  private bamboo(p: Painting, A: number, k: number, c: Record<'ink' | 'thin' | 'red' | 'wash', RGB>) {
    const r = p.rng, side = r.sign(), at = (u: number) => A * (0.5 + side * u);
    const leaves = (x: number, y: number, dir: number, n: number, s: number, ink: number, pig: RGB) => p.part({ x, y, len: s, sway: 0.07, kick: 0.9 }, () => {
      for (let i = 0; i < n; i++) {
        const a = dir + (i - (n - 1) / 2) * r.range(0.34, 0.5) + r.range(-0.1, 0.1), l = s * r.range(0.7, 1.15) * (1 - 0.16 * Math.abs(i - (n - 1) / 2));
        p.arc(x + Math.cos(a) * 0.006, y + Math.sin(a) * 0.006, x + Math.cos(a) * l, y + Math.sin(a) * l - l * 0.10, r.range(0.02, 0.09) * r.sign(), l * r.range(0.060, 0.080), LEAF, pig, { ink: ink * r.range(0.8, 1.2), dry: 0.28, wet: 0.35, dur: 0.20, cost: 0.055 });
      }
    });
    const cane = (x: number, w: number, ink: number, pig: RGB, top: number, lean: number, joints: number, clumps: number, s: number) => {
      p.part({ x, y: -0.05, len: 1.1, bend: true, sway: 0.012, kick: 0.10, pitch: r.range(0.02, 0.25) }, () => {
        let y = -0.03, px = x; const knots: [number, number][] = [];
        for (let i = 0; i < joints; i++) {
          const l = (top + 0.03) / joints * (0.72 + 0.50 * Math.sin(Math.PI * (i + 0.6) / joints)), nx = px + lean * l, ny = y + l;
          p.arc(px, y + 0.004, nx, ny - 0.004, 0.006, w * (1 - 0.035 * i), CANE, pig, { ink: ink * r.range(0.85, 1.1), dry: 0.34, wet: 0.45, dur: 0.5, cost: 0.24 });
          p.arc(nx - w * 1.25, ny + 0.002, nx + w * 1.25, ny + 0.002, -0.16, w * 0.17, LINE, pig, { ink: ink * 1.5, dry: 0.05, dur: 0.1, cost: 0.05 });
          px = nx; y = ny; knots.push([nx, ny]);
        }
        for (let i = 0; i < clumps; i++) {
          const [kx, ky] = knots[Math.min(knots.length - 1, 1 + Math.floor((i + 0.5) / clumps * (knots.length - 1)))], s1 = (i % 2 ? 1 : -1) * (x < A / 2 ? 1 : -1), l = r.range(0.10, 0.19) * s, a = s1 > 0 ? r.range(0.45, 1.0) : Math.PI - r.range(0.45, 1.0);
          const ex = kx + Math.cos(a) * l, ey = ky + Math.sin(a) * l;
          p.arc(kx, ky, ex, ey, 0.10 * s1, 0.0020 * s + 0.0006, STEM, pig, { ink: ink * 1.1, dur: 0.18, cost: 0.1 });
          leaves(ex, ey, -Math.PI / 2 + 0.45 * s1 + r.range(-0.2, 0.2), r.int(4, 6), 0.155 * s, ink, pig);
          if (r.chance(0.75)) leaves((kx + ex) / 2, (ky + ey) / 2, -Math.PI / 2 + 0.2 * s1 + r.range(-0.3, 0.3), r.int(3, 4), 0.125 * s, ink * 0.95, pig);
        }
      });
    };
    // far canes first, in thin ink, then the two that matter
    cane(at(0.33), 0.0085 * k, 0.15, c.wash, 1.08, 0.03 * side, 6, 5, 0.85 * k);
    cane(at(0.08), 0.0065 * k, 0.11, c.wash, 1.08, -0.04 * side, 7, 4, 0.75 * k);
    cane(at(-0.15), 0.0165 * k, 0.62, c.ink, 1.10, 0.035 * side, 5, 7, 1.12 * k);
    cane(at(-0.28), 0.0125 * k, 0.88, c.ink, 1.10, -0.02 * side, 6, 6, 1.0 * k);
    p.seal(at(0.40), 0.11, 0.018 * k, c.red);
  }

  private plum(p: Painting, A: number, k: number, c: Record<'ink' | 'thin' | 'red' | 'wash', RGB>) {
    const r = p.rng, side = r.sign(), X = (u: number) => side > 0 ? u : A - u, tips: [number, number, number][] = [];
    const turn = (a: number) => side > 0 ? a : Math.PI - a, reach = Math.min(1.15, A * 0.80);
    p.part({ x: X(-0.05), y: 0.1, len: 1.4, bend: true, sway: 0.006, kick: 0.05, pitch: 0.06 }, () => {
      const main = p.wood(X(-0.04), 0.25, turn(0.34), reach, 0.030 * k, c.ink, { steps: 6, kink: 0.36, lift: -0.02 * side, dry: 0.46, ink: 0.95 });
      main.forEach(([x, y, a], i) => {
        if (!i) return;
        const n = i < 5 ? 2 : 1;
        for (let j = 0; j < n; j++) {
          const s = (i + j) % 2 ? 1 : -1, b = a + s * r.range(0.45, 0.95), l = k * r.range(0.16, 0.34) * (1.05 - 0.07 * i);
          const twig = p.wood(x, y, b, l, 0.0095 * k * (1.1 - 0.1 * i), c.ink, { steps: 3, kink: 0.28, lift: -0.12 * s, dry: 0.4 });
          twig.forEach((q, m) => { if (m) tips.push(q); });
          if (r.chance(0.7)) { const q = twig[1], t2 = p.wood(q[0], q[1], q[2] - s * r.range(0.5, 0.9), l * 0.55, 0.0042 * k, c.ink, { steps: 2, kink: 0.2, dry: 0.3 }); tips.push(t2[1], t2[2]); }
        }
      });
      for (const [x, y] of tips) {
        if (r.chance(0.20)) continue;
        const ox = x + r.gauss() * 0.012 * k, oy = y + r.gauss() * 0.012 * k;
        if (r.chance(0.26)) { p.dab(ox, oy, 0.0085 * k, 0, DROP, c.red, { ink: 0.95, cost: 0.06 }); continue; }
        this.blossom(p, ox, oy, r.range(0.019, 0.029) * k, c);
      }
      // a few petals on their way down
      for (let i = 0; i < 6; i++) p.dab(X(r.range(0.45, 0.95) * A), r.range(0.08, 0.34), 0.008 * k, r.range(0, 6), PETAL, c.red, { ink: 0.45, cost: 0.08 });
    });
    p.seal(X(A * 0.90), 0.11, 0.018 * k, c.red);
  }
  private blossom(p: Painting, x: number, y: number, s: number, c: Record<'ink' | 'thin' | 'red' | 'wash', RGB>) {
    const r = p.rng, a0 = r.range(0, 6.28), flat = r.range(0.72, 1), tilt = r.range(0, 3.14);
    p.part({ x, y, len: s, sway: 0.03, kick: 0.5, grow: 0.34 }, () => {
      const put = (a: number, d: number): [number, number] => { const u = Math.cos(a) * d, v = Math.sin(a) * d * flat; return [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)]; };
      for (let i = 0; i < 5; i++) { const a = a0 + i * 1.2566, q = put(a, s * 0.60); p.dab(q[0], q[1], s * r.range(0.52, 0.62), Math.atan2(q[1] - y, q[0] - x) - Math.PI / 2, PETAL, c.red, { ink: r.range(0.42, 0.70), wet: 0.55, dur: 0.25, cost: 0.035 }); }
      for (let i = 0; i < 7; i++) { const a = a0 + i * 0.9 + r.range(-0.2, 0.2), q = put(a, s * r.range(0.42, 0.66)); p.arc(x, y, q[0], q[1], 0.05, 0.0007 * s / 0.024, LINE, c.ink, { ink: 1.1, dry: 0, dur: 0.06, cost: 0.008 }); p.dab(q[0], q[1], s * 0.055, 0, DROP, c.ink, { ink: 1.2, dur: 0.06, cost: 0.008 }); }
    });
  }

  private reeds(p: Painting, A: number, k: number, c: Record<'ink' | 'thin' | 'red' | 'wash', RGB>) {
    const r = p.rng, side = r.sign(), at = (u: number) => A * (0.5 + side * u);
    p.dab(at(-0.17), 0.67, 0.135 * k, 0, MOON, c.wash, { ink: 0.34, wet: 1, dur: 3, cost: 2.2 });
    for (let i = 0; i < 9; i++) { const y = 0.20 - 0.017 * i, l = r.range(0.10, 0.34), x = A * r.range(0.05, 0.9); p.arc(x, y, x + l, y + r.range(-0.002, 0.002), 0.006, 0.0016 + 0.0004 * i, LINE, c.wash, { ink: 0.38, dry: 0.75, cost: 0.12 }); }
    const clump = (cx: number, n: number, tall: number, ink: number, pig: RGB, heads: number) => {
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n * 2 - 1, x = cx + t * 0.075 * k + r.gauss() * 0.006, h = tall * r.range(0.5, 1) * (1 - 0.25 * Math.abs(t)), lean = t * 0.55 + r.range(-0.18, 0.18) - 0.16 * side, y = 0.07 + r.range(-0.02, 0.02);
        p.part({ x, y, len: h, bend: true, sway: 0.075, kick: 0.50, pitch: clamp(0.5 + 0.5 * t) }, () => {
          const ex = x + lean * h, ey = y + h * (1 - 0.22 * lean * lean);
          p.stroke([x, y, x + lean * h * 0.08, y + h * 0.42, x + lean * h * 0.42, y + h * 0.86, ex + lean * h * 0.25, ey - Math.abs(lean) * h * 0.22], k * r.range(0.0042, 0.0072), BLADE, pig, { ink: ink * r.range(0.7, 1.15), dry: 0.36, wet: 0.3, dur: 0.35, cost: 0.13 });
        });
      }
      for (let i = 0; i < heads; i++) {
        const t = (i + 0.5) / heads * 2 - 1, x = cx + t * 0.05 * k, h = tall * r.range(1.02, 1.32), lean = t * 0.26 - 0.20 * side + r.range(-0.06, 0.06), y = 0.07;
        p.part({ x, y, len: h, bend: true, sway: 0.085, kick: 0.60 }, () => {
          const ex = x + lean * h, ey = y + h;
          p.stroke([x, y, x + lean * h * 0.15, y + h * 0.4, x + lean * h * 0.5, y + h * 0.8, ex, ey], 0.0021 * k, STEM, pig, { ink: ink * 1.1, dry: 0.15, dur: 0.4, cost: 0.2 });
          // the plume: fine strokes that all fall to the same side
          const s = -side;
          for (let j = 0; j < 17; j++) { const u = j / 16, bx = ex - lean * h * 0.20 * (1 - u), by = ey - h * 0.19 * (1 - u), l = k * 0.052 * (1.15 - 0.7 * u) * r.range(0.8, 1.2); p.stroke([bx, by, bx + s * l * 0.35, by + l * 0.28, bx + s * l * 0.85, by + l * 0.02, bx + s * l * 1.1, by - l * 0.55], 0.0021 * k, LEAF, pig, { ink: ink * 0.75, dry: 0.3, wet: 0.5, dur: 0.1, cost: 0.02 }); }
        });
      }
    };
    clump(at(0.06), 9, 0.26 * k, 0.20, c.wash, 3);
    clump(at(0.24), 17, 0.42 * k, 0.88, c.ink, 5);
    clump(at(0.38), 11, 0.30 * k, 0.60, c.ink, 2);
    this.geese(p, at(-0.05), 0.70, k * 1.25, c.ink);
    p.seal(at(-0.42), 0.10, 0.018 * k, c.red);
  }

  private pine(p: Painting, A: number, k: number, c: Record<'ink' | 'thin' | 'red' | 'wash', RGB>) {
    const r = p.rng, side = r.sign(), X = (u: number) => side > 0 ? u : A - u, turn = (a: number) => side > 0 ? a : Math.PI - a, reach = Math.min(1.2, A * 0.84);
    p.dab(X(A * 0.70), 0.72, 0.085 * k, 0, DROP, c.red, { ink: 0.62, wet: 0.7, dur: 1.6, cost: 1.2 });
    const fan = (x: number, y: number, s: number, ink: number, pig: RGB) => p.part({ x, y, len: s, sway: 0.05, kick: 0.9, grow: 0.16 }, () => {
      const n = 15, tilt = r.range(-0.25, 0.25);
      for (let i = 0; i < n; i++) { const a = Math.PI / 2 + tilt + ((i + 0.5) / n * 2 - 1) * 1.65, l = s * r.range(0.82, 1.06); p.arc(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l * 0.86, r.range(-0.03, 0.03), 0.0017 * k, LEAF, pig, { ink: ink * r.range(0.8, 1.2), dry: 0.12, wet: 0.2, dur: 0.09, cost: 0.018 }); }
    });
    p.part({ x: X(-0.05), y: 0.3, len: 1.4, bend: true, sway: 0.005, kick: 0.04, pitch: 0.05 }, () => {
      const trunk = p.wood(X(-0.05), 0.47, turn(0.05), reach, 0.034 * k, c.ink, { steps: 6, kink: 0.26, lift: -0.015 * side, dry: 0.52, ink: 0.9 });
      const spots: [number, number, number][] = [];
      trunk.forEach(([x, y, a], i) => {
        if (!i) return;
        for (let j = 0; j < (i < 5 ? 2 : 1); j++) {
          const s = (i + j) % 2 ? 1 : -1, twig = p.wood(x, y, a + s * r.range(0.45, 0.85), k * r.range(0.14, 0.27), 0.0085 * k, c.ink, { steps: 3, kink: 0.3, lift: -0.18 * s, dry: 0.45 });
          twig.forEach((q, m) => { if (m) spots.push(q); });
        }
        spots.push([x, y, a]);
      });
      for (const [x, y] of spots) {
        fan(x + r.gauss() * 0.01, y + 0.006, k * r.range(0.060, 0.082), r.range(0.55, 1.0), c.ink);
        if (r.chance(0.55)) fan(x + r.range(-0.045, 0.045) * k, y + r.range(-0.005, 0.03) * k, k * 0.062, 0.26, c.wash);
      }
    });
    p.dab(X(A * 0.55), 0.17, 0.30 * k, 0, WASH, c.wash, { ink: 0.10, wet: 1, thin: 2.2, dur: 2, cost: 0.4 });
    p.seal(X(A * 0.90), 0.11, 0.018 * k, c.red);
  }
  dispose() { this.sheet.dispose(); this.hills.dispose(); this.ctx.gl.deleteTexture(this.ring); }
}

export const sumi: ArtworkDef = {
  id: 'sumi',
  name: 'Sumi',
  collection: 'Painterly',
  blurb: 'Ink on washi, painted stroke by stroke as you listen. Bamboo and reeds sway with the music, and the ensō keeps what was playing in its bristles.',
  palettes,
  roles: ['Paper', 'Ink', 'Accent', 'Thin ink'],
  tint: 2,
  controls: [
    { id: 'subject', label: 'Subject', hint: 'What the brush paints', min: 0, max: SUBJECTS.length - 1, step: 1, default: 0, format: (v) => SUBJECTS[Math.round(v)] ?? '' },
    { id: 'ink', label: 'Ink density', hint: 'How dark each stroke is', min: 0.4, max: 1.3, step: 0.01, default: 1 },
    { id: 'bleed', label: 'Bleed', hint: 'How far wet ink travels into the paper', min: 0.3, max: 1.6, step: 0.01, default: 1 },
    { id: 'brush', label: 'Brush size', hint: 'Size of the brush and the subject', min: 0.6, max: 1.5, step: 0.01, default: 1 },
  ],
  finish: { grain: 0.035, bloom: 0, vignette: 0.14, lift: [0.004, 0.0035, 0.003], gain: [1, 0.995, 0.985], gamma: 1, saturation: 0.96 },
  ambientFps: 30,
  create: (ctx) => new Sumi(ctx),
  variants: [
    { name: 'Mountains in mist', params: { subject: 0 }, palette: 'washi' },
    { name: 'Bamboo grove', params: { subject: 1 }, palette: 'moss' },
    { name: 'Ensō', params: { subject: 2 }, palette: 'shu' },
    { name: 'Plum branch', params: { subject: 3 }, palette: 'washi' },
    { name: 'Reeds and moon', params: { subject: 4 }, palette: 'indigo' },
    { name: 'Old pine', params: { subject: 5 }, palette: 'shu' },
    { name: 'Chalk on slate', params: { subject: 0 }, palette: 'night' },
  ],
};
