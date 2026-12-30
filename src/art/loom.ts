// Loom: string sculpture, after Naum Gabo and Barbara Hepworth. Straight
// threads are stretched between pins on two curved rods; together they make
// curved sheets with an open eye. Slowly the pins slide along and the sheets
// turn into other shapes.
//   - A thread is a pitch, low to high along the rods.
//   - A struck note plucks its threads: they swing (drawn as the long exposure
//     a vibrating string really looks like, with one to three bellies) and
//     light runs from pin to pin and back.
//   - The pins glow where a pitch is held.

import { type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Framer, Silk, Table, setM3, smooth, turn } from './lib/silk';
import { env } from '../audio/features';

const MAXN = 420, RODS = 6, RPTS = 129, DIST = 6;

const COMMON = `
uniform mat3 uView;
uniform vec2 uCenter;
uniform float uScale, uHw, uFocus;
uniform vec3 uLow, uMid, uHigh, uFrame, uLight;
vec3 seen(vec3 p) { vec3 v = uView * p; float k = uScale / (${DIST.toFixed(1)} - v.z); return vec3(v.xy * k - uCenter, v.z); }
float blurAt(float z) { return uFocus * pow(abs(z - 0.25), 1.5) * 4.0; }
float nearness(float z) { return clamp((z + 1.1) / 2.2, 0.0, 1.0); }
`;

const THREADS = TRAIL_GLSL + COMMON + `
uniform highp sampler2D uThreads;   // a: pin, pitch | b: other pin, how alive | c: swing, bellies, share of light, layer
uniform float uBase, uRun;
void main() {
  vec4 a = texelFetch(uThreads, ivec2(0, gl_InstanceID), 0), b = texelFetch(uThreads, ivec2(1, gl_InstanceID), 0), c = texelFetch(uThreads, ivec2(2, gl_InstanceID), 0);
  float u = lineU();
  vec3 p0 = seen(a.xyz), p1 = seen(b.xyz), p = seen(mix(a.xyz, b.xyz, u));
  float pitch = a.w, near = nearness(p.z);
  vec2 m = trail(pitch, u * uRun);
  vec2 back = trail(pitch, (2.0 - u) * uRun);
  float belly = abs(sin(PI * u * c.y));
  // smooth where the bellies meet
  belly = belly * belly / (belly + 0.12) * 1.12;
  float swing = c.x * belly / (1.0 + 0.0) * uScale / (${DIST.toFixed(1)} - p.z) / uPx;
  float run = m.y * m.y + 0.35 * back.y * back.y;
  float light = c.z * (uBase * (0.6 + 0.4 * hash11(float(gl_InstanceID) + 0.5)) + 0.5 * b.w * b.w + 3.2 * run) * b.w0;
  vec3 col = ramp(uLow, uMid, uHigh, pitch);
  col = mix(col, uLight, clamp(run * 0.7, 0.0, 0.5));
  silk(p.xy, p1.xy - p0.xy, uHw * mix(0.7, 1.25, near) * (1.0 + 0.7 * m.y), blurAt(p.z), swing, light * mix(0.35, 1.15, near * near), col);
}`.replace(' * b.w0', '');

const RODS_VERT = TRAIL_GLSL + COMMON + `
uniform highp sampler2D uRods;      // points along each rod, pitch (or -1 where no thread is tied)
void main() {
  int k = gl_VertexID >> 1, last = ${RPTS - 1};
  vec4 a = texelFetch(uRods, ivec2(k, gl_InstanceID), 0);
  vec3 p = seen(a.xyz), q0 = seen(texelFetch(uRods, ivec2(max(k - 1, 0), gl_InstanceID), 0).xyz), q1 = seen(texelFetch(uRods, ivec2(min(k + 1, last), gl_InstanceID), 0).xyz);
  float near = nearness(p.z);
  vec2 m = a.w >= 0.0 ? trail(a.w, 0.02) : vec2(0.0);
  vec3 col = mix(uFrame, ramp(uLow, uMid, uHigh, max(a.w, 0.0)), clamp(m.x * 1.2, 0.0, 0.85));
  float light = 0.34 + 0.9 * m.x * m.x + 1.6 * m.y * m.y;
  silk(p.xy, q1.xy - q0.xy, uHw * mix(1.6, 2.9, near), blurAt(p.z), 0.0, light * mix(0.3, 1.1, near), col);
}`;

const palettes: Palette[] = [
  // background, low threads, middle threads, high threads, rods, plucked
  { id: 'linen', name: 'Linen', colors: ['#0c0a08', '#c8743a', '#f0d8ac', '#8fb8d0', '#8a6a48', '#fff6e4'], dark: true },
  { id: 'indigo', name: 'Indigo', colors: ['#060813', '#4a60e0', '#a8b4ff', '#ff9ec0', '#4a5090', '#f6f0ff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#030a0a', '#1f9a86', '#a0ecd0', '#f2c46d', '#3a6a60', '#f2fff4'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0d0605', '#c83a1c', '#ff9a50', '#ffdf9a', '#80452e', '#fff2dc'], dark: true },
  { id: 'silver', name: 'Silver', colors: ['#08090b', '#7f8fa6', '#d4dae2', '#f0dcc0', '#5a626e', '#ffffff'], dark: true },
  { id: 'plum', name: 'Plum', colors: ['#0c060c', '#8a3a9a', '#e88ab0', '#ffcf9a', '#6a3e62', '#fff0ee'], dark: true },
];

const FORMS = ['Linear', 'Harp', 'Hyperboloid', 'Cardioid', 'Spiral', 'Crystal', 'Links', 'Sail'];
const TAU = Math.PI * 2;
type P3 = [number, number, number];
const mirror = (u: number) => { const x = u - Math.floor(u); return x < 0.5 ? x * 2 : 2 - x * 2; };
const mixP = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

class Loom implements ArtworkInstance {
  private silk: Silk;
  private hear = new Hear(0.4, 0.55);
  private trail: Trail;
  private threads: Table; private rods: Table;
  private framer = new Framer(DIST);
  private pal = palettes[0].colors.map(lin);
  private swing = new Float32Array(MAXN);
  private alive = new Float32Array(MAXN);
  private clock = Math.random() * 30; private spin = Math.random() * 6;
  private form = -1;
  private n = 0; private rodN = 0;
  constructor(private ctx: ArtContext) {
    this.silk = new Silk(ctx, 'loom', THREADS, [RODS_VERT]);
    this.trail = new Trail(ctx.gl, 256);
    this.threads = new Table(ctx.gl, 3, MAXN);
    this.rods = new Table(ctx.gl, RPTS, RODS);
  }
  resize(w: number, h: number) { this.silk.resize(w, h); }
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }

  private thread(a: P3, b: P3, pitch: number, share = 1) {
    if (this.n >= MAXN) return;
    const i = this.n++, t = this.threads;
    t.set(0, i, a[0], a[1], a[2], 0.02 + 0.95 * pitch);
    t.set(1, i, b[0], b[1], b[2], 0);
    t.set(2, i, 0, 1, share, 0);
  }
  private rod(at: (u: number) => P3, pitch: (u: number) => number) {
    const r = this.rodN++;
    for (let k = 0; k < RPTS; k++) { const u = k / (RPTS - 1), p = at(u); this.rods.set(k, r, p[0], p[1], p[2], pitch(u)); }
  }

  /** Set the pins and tie the threads. n: threads, w: how far the pins are shifted (0..1), breathing slowly on its own. */
  private build(form: number, n: number, w: number) {
    const { sin, cos } = Math;
    this.n = 0; this.rodN = 0;
    if (form === 0) {
      // one closed rod, bent like the seam of a tennis ball, threaded to itself further round
      const seam = (u: number, s = 1): P3 => { const t = u * TAU; return [s * (0.86 * cos(t) + 0.26 * cos(3 * t)), s * (0.86 * sin(t) - 0.26 * sin(3 * t)), s * 0.8 * sin(2 * t)]; };
      const shift = 0.24 + 0.2 * w, m = Math.round(n * 0.62);
      for (let i = 0; i < m; i++) { const u = i / m; this.thread(seam(u), seam(u + shift), mirror(u)); }
      for (let i = 0; i < n - m; i++) { const u = i / (n - m); this.thread(seam(u, 0.62), seam(u + shift * 0.8 + 0.06, 0.62), mirror(u), 0.75); }
      this.rod((u) => seam(u), mirror); this.rod((u) => seam(u, 0.62), mirror);
    } else if (form === 1) {
      // a harp: a curving neck above, a sounding board below, long bass strings to short treble ones
      const neck = (u: number): P3 => [-0.95 + 1.9 * u, 0.86 - 0.95 * u * u + 0.3 * sin(u * TAU) * (0.5 + u), 0.5 * sin(u * Math.PI * 1.5 + 0.4)];
      const board = (u: number): P3 => [-0.8 + 1.75 * u, -0.98 + 0.62 * u, -0.5 * cos(u * Math.PI * (0.8 + 0.5 * w))];
      const m = Math.round(n * 0.6), cross = 0.12 + 0.3 * w;
      for (let i = 0; i < m; i++) { const u = i / (m - 1); this.thread(neck(u), board(u), u); }
      for (let i = 0; i < n - m; i++) { const u = i / (n - m - 1); this.thread(neck(u), board(Math.min(1, Math.max(0, u + cross * sin(u * Math.PI)))), u, 0.6); }
      this.rod(neck, (u) => u); this.rod(board, (u) => u);
      this.rod((u) => mixP(neck(0), board(0), u), () => -1);
    } else if (form === 2) {
      // two rings, twisted against each other
      const ring = (u: number, y: number, r: number): P3 => [r * cos(u * TAU), y, r * sin(u * TAU)];
      const tw = 0.2 + 0.24 * w, m = Math.round(n / 3);
      for (let i = 0; i < m; i++) { const u = i / m; this.thread(ring(u, 1, 0.82), ring(u + tw, -1, 0.82), mirror(u)); }
      for (let i = 0; i < m; i++) { const u = (i + 0.5) / m; this.thread(ring(u, 1, 0.82), ring(u - tw, -1, 0.82), mirror(u), 0.8); }
      for (let i = 0; i < n - 2 * m; i++) { const u = i / (n - 2 * m); this.thread(ring(u, 1, 0.82), ring(u + tw * 0.5 + 0.25, -1, 0.34), mirror(u), 0.6); }
      this.rod((u) => ring(u, 1, 0.82), mirror); this.rod((u) => ring(u, -1, 0.82), mirror); this.rod((u) => ring(u, -1, 0.34), mirror);
    } else if (form === 3) {
      // the times table: every pin on one ring is tied to the pin k times as far round the other
      const k = 2 + 3 * w, ring = (t: number, z: number): P3 => [cos(t), sin(t), z];
      for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, t = (u - 0.5) * TAU; this.thread(ring(t - Math.PI / 2, 0.42), ring(t * k - Math.PI / 2 + (k - 1) * Math.PI, -0.42), 1 - mirror(u)); }
      this.rod((u) => ring((u - 0.5) * TAU - Math.PI / 2, 0.42), (u) => 1 - mirror(u)); this.rod((u) => ring(u * TAU, -0.42), () => -1);
    } else if (form === 4) {
      // a winding stair that narrows: threads from an axis to a rising spiral
      const turns = 1.6 + 1.3 * w, r = (u: number) => 0.95 * Math.pow(1 - 0.86 * u, 1.2);
      const stair = (u: number): P3 => [r(u) * cos(u * turns * TAU), -0.95 + 1.9 * u, r(u) * sin(u * turns * TAU)];
      const axis = (u: number): P3 => [0.05 * cos(u * turns * TAU + 2), -0.75 + 1.85 * u, 0.05 * sin(u * turns * TAU + 2)];
      for (let i = 0; i < n; i++) { const u = i / (n - 1); this.thread(stair(u), axis(u * 0.92 + 0.08 * u * u), u); }
      this.rod(stair, (u) => u); this.rod(axis, (u) => u);
    } else if (form === 5) {
      // a pyramid of six straight rods; threads join the opposite ones, and every sheet is a saddle
      const v: P3[] = [[0, 1.0, 0], [0.94, -0.34, 0], [-0.47, -0.34, 0.82], [-0.47, -0.34, -0.82]];
      const pairs = [[0, 1, 2, 3], [0, 2, 3, 1], [0, 3, 1, 2]], m = Math.floor(n / 3), e = 0.04 + 0.2 * w;
      pairs.forEach(([a, b, c, d]) => { for (let i = 0; i < m; i++) { const u = i / (m - 1), s = u + e * sin(u * TAU); this.thread(mixP(v[a], v[b], u), mixP(v[c], v[d], s), 1 - u); } });
      for (const [a, b] of [[0, 1], [0, 2], [0, 3], [1, 2], [2, 3], [3, 1]]) this.rod((u) => mixP(v[a], v[b], u), a === 0 ? (u) => 1 - u : () => -1);
    } else if (form === 6) {
      // two rings linked like a chain, threaded to each other
      const a = (u: number): P3 => [-0.42 + 0.78 * cos(u * TAU), 0.78 * sin(u * TAU), 0], b = (u: number): P3 => [0.42 - 0.78 * cos(u * TAU), 0, 0.78 * sin(u * TAU)];
      const shift = 0.08 + 0.42 * w;
      for (let i = 0; i < n; i++) { const u = i / n; this.thread(a(u), b(u + shift), mirror(u)); }
      this.rod(a, mirror); this.rod(b, (u) => mirror(u - shift));
    } else {
      // a sail: one rod arched up, one arched away, and threads crossing between them both ways
      const top = (u: number): P3 => { const t = (u - 0.5) * Math.PI * 1.05; return [1.05 * sin(t), 0.15 + 0.8 * cos(t), 0.5 * sin(2 * t)]; };
      const low = (u: number): P3 => { const t = (u - 0.5) * Math.PI * 1.05; return [0.62 * sin(t), -0.95 + 0.25 * cos(t), 0.75 * cos(t * (1 + w)) - 0.35]; };
      const m = Math.round(n / 2), tw = 0.6 * w;
      for (let i = 0; i < m; i++) { const u = i / (m - 1); this.thread(top(u), low(u + (1 - 2 * u) * tw), u); }
      for (let i = 0; i < n - m; i++) { const u = i / (n - m - 1); this.thread(top(u), low(1 - u - (1 - 2 * u) * tw * 0.4), u, 0.7); }
      this.rod(top, (u) => u); this.rod(low, (u) => u);
    }
  }

  render(f: Frame, out: Target) {
    const { ctx, silk, hear, threads, rods, framer } = this, P = f.params, gl = ctx.gl, rest = f.rest ?? 0;
    hear.update(f);
    this.trail.push(hear, f.dt);
    const form = Math.round(P.form ?? 0), live = hear.energy;
    if (form !== this.form) { this.form = form; framer.scale = 0; this.swing.fill(0); this.alive.fill(0); }
    this.clock += f.dt * (0.35 + 1.1 * live) * (P.morph ?? 0.5) * 2 * f.motion;
    this.spin += f.dt * (0.045 + 0.05 * live) * f.motion;
    // the pins wander around where Twist puts them
    const tw = P.twist ?? 0.5, wander = 0.5 + 0.5 * Math.sin(this.clock * 0.13), w = form === 3
      ? (smooth((wander - 0.5) * 2.4 + 0.5) * 0.667 + tw) / 1.667
      : Math.min(1, Math.max(0, tw + (wander - 0.5) * 0.7));
    const N = Math.min(ctx.preview ? 130 : [160, 240, MAXN, MAXN][ctx.tier], Math.round(P.threads ?? 240));
    this.build(form, N, w);

    // plucked threads: quick to start, slow to die; low ones swing wide with one belly, high ones little with more
    const pluck = P.pluck ?? 0.5, d = threads.data;
    for (let i = 0; i < this.n; i++) {
      const o = i * 12, x = d[o + 3], h = hear.hitAt(x), s = hear.at(x);
      this.swing[i] = env(this.swing[i], h * h * 0.8 + 0.25 * s * s, f.realDt, 0.03, 1.1 - 0.65 * x);
      this.alive[i] = env(this.alive[i], s, f.realDt, 0.04, 0.35);
      d[o + 7] = this.alive[i];
      d[o + 8] = this.swing[i] * (0.1 - 0.055 * x) * 2 * pluck;
      d[o + 9] = x < 0.34 ? 1 : x < 0.68 ? 2 : 3;
    }
    threads.upload(this.n); rods.upload(this.rodN);

    const yaw = [this.spin, 0.45 * Math.sin(this.spin * 1.2) - 0.25, this.spin, 0.5 * Math.sin(this.spin), this.spin, this.spin, this.spin, 0.7 * Math.sin(this.spin) + 0.3][form];
    const pitch = [0.12, 0.1, 0.42, 0.22, 0.3, 0.2, 0.42, 0.18][form] + 0.08 * Math.sin(this.spin * 1.7) + ((P.tilt ?? 0.5) - 0.5) * 1.5;
    const view = turn(yaw + f.orbit.yaw, pitch + f.orbit.pitch);
    framer.start();
    for (let i = 0; i < this.n; i += 3) { const o = i * 12; framer.add(view, d[o], d[o + 1], d[o + 2]); framer.add(view, d[o + 4], d[o + 5], d[o + 6]); }
    framer.settle(0.88 * f.aspect, 0.84, f.realDt);
    const zoom = (0.7 + 0.75 * (P.zoom ?? 0.4)) * (f.orbit.zoom ?? 1), scale = framer.scale * zoom, c = this.pal;

    silk.begin();
    for (let k = 0; k < 2; k++) {
      const segs = k ? RPTS - 1 : 48, p = silk.use(k, segs);
      setM3(gl, p.loc('uView'), view);
      p.f('uCenter', framer.x * scale, framer.y * scale).f('uScale', scale)
        .f('uHw', silk.weight * (0.35 + 0.8 * (P.weight ?? 0.35))).f('uFocus', (P.focus ?? 0.35) * silk.weight)
        .f('uBase', (0.13 + 0.06 * rest) * Math.pow(240 / this.n, 0.6)).f('uRun', 0.8)
        .v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uFrame', c[4]).v3('uLight', c[5])
        .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).tex(k ? 'uRods' : 'uThreads', k ? rods.tex : threads.tex);
      silk.draw(k ? this.rodN : this.n, segs);
    }
    silk.end(out, c[0], c[4], c[5], [0, 0, 0.7, 0.03]);
  }
  dispose() { this.silk.dispose(); this.trail.dispose(); this.threads.dispose(); this.rods.dispose(); }
}

export const loom: ArtworkDef = {
  id: 'loom',
  name: 'Loom',
  collection: 'Line',
  blurb: 'A sculpture of threads stretched between curved rods, one pitch each. Every note plucks its threads, and light runs along them from pin to pin.',
  palettes,
  roles: ['Background', 'Low threads', 'Middle threads', 'High threads', 'Rods', 'Plucked'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Sculpture', hint: 'How the rods are bent and threaded', min: 0, max: 7, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'threads', label: 'Threads', hint: 'How many threads are stretched', min: 80, max: 420, step: 1, default: 240, format: (v) => String(Math.round(v)) },
    { id: 'twist', label: 'Twist', hint: 'How far the pins are shifted against each other', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'morph', label: 'Morph', hint: 'How quickly the pins wander and the shape changes', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'pluck', label: 'Pluck', hint: 'How wide a plucked thread swings', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Weight', hint: 'Thickness of threads and rods', min: 0, max: 1, step: 0.01, default: 0.35 },
    { id: 'zoom', label: 'Zoom', hint: 'The whole sculpture, or close to the threads', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'From below or from above', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'focus', label: 'Soft focus', hint: 'How soon near and far threads go out of focus', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.08, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Loom(ctx),
  draggable: true,
  drift: 0.4,
  variants: [
    { name: 'Linear', params: { form: 0 }, palette: 'linen' },
    { name: 'Harp', params: { form: 1, threads: 180 }, palette: 'ember' },
    { name: 'Hyperboloid', params: { form: 2, threads: 270 }, palette: 'silver' },
    { name: 'Cardioid', params: { form: 3, threads: 280 }, palette: 'indigo' },
    { name: 'Spiral', params: { form: 4 }, palette: 'plum' },
    { name: 'Crystal', params: { form: 5, threads: 240 }, palette: 'jade' },
    { name: 'Links', params: { form: 6 }, palette: 'ember' },
    { name: 'Sail', params: { form: 7 }, palette: 'linen' },
  ],
};
