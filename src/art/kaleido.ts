// Kaleidoscope — a wedge of light between mirrors.
// Inside one wedge the music draws: the spectrum as a glowing feather, a second
// one woven against it, an arc on every beat, and a cut gem for each note that
// is struck. The feedback carries everything outward; the mirrors do the rest.
// "Fan" is two mirrors (one great flower), "Room" is three, as in the real
// instrument: the flower repeats into the distance, a little darker each time.

import type { ArtContext, ArtworkDef, Frame, Palette } from './types';
import { FlowArt, type Warp } from './lib/flow';
import { Hear } from './lib/hear';
import { PRELUDE } from '../gl/core';
import { env, SPEC_N, WAVE_N } from '../audio/features';

const SHOW = PRELUDE + `
uniform sampler2D uSrc, uBlur1, uBlur2;
uniform vec3 uBg;
uniform float uExposure, uAspect, uFolds, uTurn, uRoom, uCell;
vec3 light(vec2 q) {
  vec2 uv = vec2(q.x / uAspect + 0.5, q.y + 0.5);
  return texture(uSrc, uv).rgb + texture(uBlur1, uv).rgb * 0.08 + texture(uBlur2, uv).rgb * 0.1;
}
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float ct = cos(uTurn), st = sin(uTurn), seg = 3.14159265 / uFolds, dim = 1.0;
  p = mat2(ct, st, -st, ct) * p;
  // three mirrors: fold back across the third one until the point is home
  int rounds = uRoom > 0.5 ? 6 : 1;
  for (int i = 0; i < rounds + uZero_; i++) {
    float r = length(p), a = r > 1e-5 ? atan(p.y, p.x) : 0.0;
    a = abs(mod(a + seg, 2.0 * seg) - seg);
    p = vec2(cos(a), sin(a)) * r;
    if (uRoom > 0.5 && p.x > uCell) { p.x = 2.0 * uCell - p.x; dim *= 0.86; }
  }
  vec3 c = light(p) * uExposure * dim * (uRoom > 0.5 ? 0.85 : 1.0);
  c = uBg + c / (1.0 + max(c - 0.6, 0.0) * 0.8);
  // a soft dark eye so the center doesn't burn white
  c = mix(uBg, c, smoothstep(0.012, 0.07, length(p)));
  fragColor = vec4(c, 1.0);
}`;

const palettes: Palette[] = [
  // background, curve, beads, thread
  { id: 'temple', name: 'Temple', colors: ['#0a0607', '#ffb05a', '#ff5e7a', '#fff0d0'], dark: true },
  { id: 'glass', name: 'Stained glass', colors: ['#05060c', '#5fb8ff', '#ff8f4a', '#c79bff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#040907', '#4fe0a8', '#f4d58c', '#e8fff4'], dark: true },
  { id: 'mono', name: 'Moonstone', colors: ['#060607', '#e8e2d6', '#9fb0c8', '#ffffff'], dark: true },
];

/** Light stays between the mirrors: a position past 0..1 bounces back. */
const between = (x: number) => { const m = ((x % 2) + 2) % 2; return m > 1 ? 2 - m : m; };

class Kaleido extends FlowArt {
  private hear = new Hear(0.25, 0.4);
  private sm = new Float32Array(SPEC_N);
  private thr = new Float32Array(SPEC_N);
  private thread = new Float32Array(49);
  private pts: number[] = [];
  private turn = 0;
  private tube = 0;
  private kickPrev = 0;
  private beat = 0;
  private folds = 6;
  private room = 0;
  private cell = 0.4;
  private gem = 0;
  private was = new Float32Array(152);
  private first = true;
  constructor(ctx: ArtContext) { super(ctx, 'kaleido', palettes[0], 16384, SHOW); }
  protected warp(f: Frame): Warp {
    const lively = 0.4 + f.shared.lively * 1.2;
    // things drift outward from the centre and turn slowly
    return { zoom: 1.05 + (0.12 + 0.5 * f.audio.energyFast * lively) * (0.35 + 1.1 * (f.params.flow ?? 0.5)), rot: 0.16 * (f.params.spin ?? 0.5) - 0.08,
      dx: 0, dy: 0, flow: 0.012, flowScale: 3, keep: 0.02 + 0.24 * (f.params.trail ?? 0.5), sharp: 0.9 };
  }
  protected showExtra() {
    this.pShow.f('uAspect', this.aspect).f('uFolds', this.folds).f('uTurn', this.turn).f('uRoom', this.room).f('uCell', this.cell);
  }
  /** Soft cubic curve through an array, x 0..1. */
  private curve(src: Float32Array, x: number) {
    const N = src.length, p = Math.min(1, Math.max(0, x)) * (N - 1), i = Math.floor(p), t = p - i, at = (k: number) => src[Math.min(N - 1, Math.max(0, k))], t2 = t * t, t3 = t2 * t;
    return (at(i - 1) * (1 - 3 * t + 3 * t2 - t3) + at(i) * (4 - 6 * t2 + 3 * t3) + at(i + 1) * (1 + 3 * t + 3 * t2 - 3 * t3) + at(i + 2) * t3) / 6;
  }
  protected draw(f: Frame) {
    const a = f.audio, dt = f.realDt, lively = 0.4 + f.shared.lively * 1.2, h = this.hear;
    h.update(f);
    this.folds = Math.round(f.params.folds ?? 6);
    this.room = Math.round(f.params.mirrors ?? 0);
    this.cell = 0.2 + 0.32 * (f.params.cell ?? 0.6);
    for (let k = 0; k < SPEC_N; k++) this.sm[k] = env(this.sm[k], 0.5 * a.spectrum[k] + 0.55 * h.spec[k], dt, 0.03, 0.16);
    const kickHit = a.kick > 0.35 && a.kick > this.kickPrev + 0.1;
    this.kickPrev = a.kick;
    this.beat = kickHit ? 1 : this.beat * Math.exp(-dt / 0.05);
    this.turn += f.dt * 0.03;
    // turning the tube: the light slowly tumbles from one mirror to the other
    this.tube += f.dt * 0.045 * (f.params.tumble ?? 0.4) * 2;
    const cx = this.aspect / 2, cy = 0.5, seg = Math.PI / this.folds;
    const c1 = this.col(1), c2 = this.col(2), c3 = this.col(3), pts = this.pts;
    const reach = this.room ? Math.min(0.42, this.cell / Math.cos(seg) * 0.95) : 0.42;
    const put = (r: number, u: number, w: number, al: number) => { const ang = seg * between(u); pts.push(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, w, al); };
    // the same light per second on a 30, 60 or 144 Hz screen; lines along the stream pile up on themselves, so they are drawn thin
    const per = Math.min(2, Math.max(0.35, dt * 60)) * (this.room ? 0.5 : 1);
    const base = 0.12 + 0.5 * (0.5 - 0.5 * Math.cos(this.tube)), lean = 0.35 * Math.sin(this.tube * 0.73);
    // 1. the feather: the spectrum as a curve across the wedge, bass at the heart, highs at the edge
    // (drawn in small steps from where it was, so its trail is a smooth plume at any frame rate)
    let move = 0;
    for (let i = 0; i <= 150; i++) { const u = i / 150; move = Math.max(move, Math.abs(base + lean * u + 0.62 * this.curve(this.sm, u) * lively - this.was[i]) * seg * (0.055 + reach * u)); }
    const steps = this.first ? 1 : Math.min(6, Math.max(1, Math.ceil(move / (this.px * 2))));
    for (let st = 1; st <= steps; st++) {
      pts.length = 0;
      for (let i = 0; i <= 150; i++) {
        const u = i / 150, v = this.curve(this.sm, u), lit = this.curve(h.hit, u), ends = Math.min(1, u * 9) * Math.min(1, (1 - u) * 7), to = base + lean * u + 0.62 * v * lively, from = this.first ? to : this.was[i];
        put(0.055 + (reach - 0.055) * u, from + (to - from) * st / steps, this.px * (1 + 0.8 * v + 1.2 * lit), per * ends * (0.045 + 0.12 * v + 0.42 * lit) / Math.pow(steps, 0.8));
        if (st === steps) this.was[i] = to;
      }
      this.line(pts, c1, c1, 0.7, 4, 0);
    }
    this.first = false;
    // 2. woven against it: the same music mirrored, finer
    const weave = f.params.weave ?? 0.4;
    if (weave > 0.02) {
      pts.length = 0;
      for (let i = 0; i <= 150; i++) {
        const u = i / 150, v = this.curve(this.sm, u), lit = this.curve(h.hit, u), ends = Math.min(1, u * 9) * Math.min(1, (1 - u) * 7);
        put(0.055 + (reach - 0.055) * u, 1 - base * 0.6 - lean * u - 0.5 * v * lively, this.px * (0.8 + 0.8 * lit), per * ends * weave * (0.03 + 0.1 * v + 0.42 * lit));
      }
      this.line(pts, c2, c1, 0.7, 3, 1 / reach);
    }
    // 3. a cut gem for every pitch as it is struck; the stream carries it outward
    const gems = f.params.gems ?? 0.5;
    for (let b = 0; b < 16 && gems > 0.02; b++) {
      let v = 0;
      for (let k = b * 4; k < b * 4 + 4; k++) v = Math.max(v, h.hit[k]);
      const armed = this.thr[b] <= 0;
      this.thr[b] -= dt;
      if (v < 0.55 || !armed) continue;
      this.thr[b] = 0.45; this.gem++;
      const r = 0.075 + (reach - 0.12) * (b / 15), sz = (0.005 + 0.009 * v) * (1.25 - 0.6 * b / 15) * (0.5 + gems), ang = seg * (0.14 + 0.72 * ((this.gem * 0.618034) % 1)), dx = Math.cos(ang), dy = Math.sin(ang), x = cx + dx * r, y = cy + dy * r;
      // an almond of glass: a soft body and a bright rim
      pts.length = 0;
      for (let i = 0; i <= 14; i++) { const q = i / 7 - 1; pts.push(x + dx * sz * 1.7 * q, y + dy * sz * 1.7 * q, Math.max(this.px * 0.3, sz * (1 - q * q)), 1); }
      this.line(pts, c2, c2, 0.12 + 0.14 * v, 0, 0);
      pts.length = 0;
      for (let i = 0; i <= 36; i++) { const o = i / 18, q = o <= 1 ? o * 2 - 1 : 3 - o * 2, sd = (o <= 1 ? 1 : -1) * sz * (1 - q * q); pts.push(x + dx * sz * 1.7 * q - dy * sd, y + dy * sz * 1.7 * q + dx * sd, this.px * 1.1, 1); }
      this.line(pts, c2, c3, 1.1 * Math.min(1, v + 0.35), 3, 0);
    }
    // 4. every beat opens a ring of petals around the eye
    const threadAmt = f.params.thread ?? 0.5;
    if (this.beat > 0.2) {
      pts.length = 0;
      for (let i = 0; i <= 40; i++) { const u = i / 40; put(0.082 + 0.03 * Math.pow(Math.sin(u * Math.PI), 0.8) * (this.gem % 2 ? 1 : -0.6), u, this.px * 1.2, this.beat * 0.8); }
      this.line(pts, c3, c2, 0.5, 3, 0);
    }
    // 5. the sound wave itself as a fine thread along the mirror
    for (let i = 0; i < 49; i++) { const w0 = Math.floor(i / 49 * (WAVE_N - 24)); let m = 0; for (let k = 0; k < 24; k++) m += a.wave[w0 + k]; this.thread[i] = env(this.thread[i], m / 24, dt, 0.05, 0.05); }
    const al = 0.26 * per * Math.max(0, threadAmt - 0.25) * (0.25 + 0.75 * Math.min(1, a.energyFast * 1.4));
    if (al > 0.01) {
      pts.length = 0;
      for (let i = 0; i <= 120; i++) { const u = i / 120; put(0.05 + (reach - 0.03) * u, 0.93 - 0.16 * Math.min(1, u * 3) * Math.max(-1, Math.min(1, this.curve(this.thread, u) * 2.2)), this.px * 0.8, al * Math.min(1, u * 8) * Math.min(1, (1 - u) * 5)); }
      this.line(pts, c3, c3, 0.8, 2, 0);
    }
  }
}

export const kaleido: ArtworkDef = {
  id: 'kaleido',
  name: 'Kaleidoscope',
  collection: 'Flow',
  blurb: 'A wedge of light between mirrors. The spectrum is a glowing feather, each struck note leaves a gem and every beat opens a ring of petals; the mirrors turn it all into a flower that flows outward.',
  palettes,
  roles: ['Background', 'Curve', 'Beads', 'Thread'],
  tint: 1,
  controls: [
    { id: 'mirrors', label: 'Mirrors', hint: 'Fan: two mirrors, one great flower. Room: three mirrors, repeating into the distance', min: 0, max: 1, step: 1, default: 0, format: (v) => ['Fan', 'Room'][Math.round(v)] ?? '' },
    { id: 'folds', label: 'Folds', hint: 'How many wedges make the flower', min: 3, max: 12, step: 1, default: 6, format: (v) => String(Math.round(v) * 2) },
    { id: 'cell', label: 'Room size', hint: 'How large each reflection is', min: 0, max: 1, step: 0.01, default: 0.6, when: (p) => (p.mirrors ?? 0) > 0.5 },
    { id: 'flow', label: 'Flow', hint: 'How fast the pattern streams outward', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'spin', label: 'Spin', hint: 'Which way and how fast it turns', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'tumble', label: 'Tumble', hint: 'How fast the light wanders between the mirrors', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'trail', label: 'Trail', hint: 'How long the pattern lingers', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weave', label: 'Weave', hint: 'A second feather crossing the first', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'gems', label: 'Gems', hint: 'Size of the gem each note leaves', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'thread', label: 'Thread', hint: 'A fine line drawn by the sound wave', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.045, bloom: 0.1, vignette: 0.24, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Kaleido(ctx),
  variants: [
    { name: 'Six', params: { folds: 6 }, palette: 'temple' },
    { name: 'Mirror room', params: { mirrors: 1, folds: 6, cell: 0.75, flow: 0.4, trail: 0.5, weave: 0.5, gems: 0.35, thread: 0.4 }, palette: 'glass' },
    { name: 'Rose window', params: { folds: 12, flow: 0.3, trail: 0.7, weave: 0.7, thread: 0.2 }, palette: 'glass' },
    { name: 'Triad', params: { folds: 3, flow: 0.7, spin: 0.8, weave: 0.3 }, palette: 'jade' },
    { name: 'Tiles', params: { mirrors: 1, folds: 4, cell: 0.4, flow: 0.35, trail: 0.45, weave: 0.7, gems: 0.4, thread: 0.4 }, palette: 'temple' },
    { name: 'Lace', params: { folds: 8, thread: 0.9, trail: 0.35, weave: 0.9, gems: 0.2 }, palette: 'mono' },
    { name: 'Star room', params: { mirrors: 1, folds: 3, cell: 0.75, flow: 0.55, trail: 0.7, weave: 0.5 }, palette: 'jade' },
    { name: 'Snow crystal', params: { folds: 6, thread: 1, flow: 0.12, spin: 0.35, trail: 0.2, weave: 0.6 }, palette: 'mono' },
  ],
};
