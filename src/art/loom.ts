// Loom: threads of light, one pitch each.
// Woven (Cloth, Hoop, Sash, Tube): the warp threads run from the beam to the
// edge of the cloth, and where a pitch sounds its threads are lifted and light
// up, as the heddles of a real loom do. Row by row the weft ties in what was
// played, so every note enters the cloth, becomes part of its pattern and
// travels on with it. Plain weave: each thread goes over one, under one.
// Strung (Harp, Hyperboloid, Links, Spiral): sculptures after Naum Gabo and
// Barbara Hepworth. Threads are stretched between pins on curved rods; a
// struck note plucks them (they swing, drawn as the long exposure a vibrating
// string looks like) and light runs from pin to pin and back.

import { type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Framer, LightLines, Table, setM3, smooth, turn } from './lib/lightlines';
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
  float swing = c.x * belly * uScale / (${DIST.toFixed(1)} - p.z) / uPx;
  float run = m.y * m.y + 0.35 * back.y * back.y;
  float light = c.z * (uBase * (0.6 + 0.4 * hash11(float(gl_InstanceID) + 0.5)) + 0.7 * b.w * b.w + 4.0 * run) * b.w0;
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

// ---------------------------------------------------------------- the cloth
const FELL = 0.2; // where the threads become cloth
const CLOTH = TRAIL_GLSL + COMMON + `
uniform int uKind;
uniform float uWarps, uRows, uFrac, uOdd, uRowTime, uFolds, uT, uWide, uLift, uBase, uUp;
const float FELL = ${FELL.toFixed(2)};
float wave(float u, float v) {
  return uFolds * smoothstep(FELL * 0.6, 1.0, v) * (sin(u * 5.6 + v * 2.6 - uT * 0.5) + 0.55 * sin(u * 8.3 - v * 3.7 + uT * 0.37 + 1.0));
}
vec3 surf(float u, float v) {
  float c = u - 0.5, a = u * 2.0 * PI;
  if (uKind == 0) {
    float w = wave(u, v) * 0.27;
    return vec3(c * 2.0 * uWide * (1.0 - 0.06 * uFolds * v), 0.86 - 1.62 * v + w * 0.7, -1.0 + 1.9 * v * v + w);
  }
  if (uKind == 1) {
    // rows shrink toward the middle, so the weave stays square
    float r = v < FELL ? mix(1.0, 0.82, v / FELL) : 0.82 * pow(0.2, (v - FELL) / (1.0 - FELL));
    float z = -0.75 * pow(1.0 - r, 1.5) + 0.1 * uFolds * r * smoothstep(1.0, 0.5, r) * 3.0 * sin(a * 3.0 + uT * 0.5 + r * 5.0);
    return vec3(r * sin(a + 0.6 * uFolds * (1.0 - r)), -r * cos(a + 0.6 * uFolds * (1.0 - r)), z);
  }
  if (uKind == 2) {
    float x = v * 2.0 - 1.0, g = v * 5.4 * (0.35 + uFolds) + uT * 0.22, w = 0.56 * (1.0 + 0.15 * sin(v * 6.0));
    vec3 p = vec3(x * uWide * 1.25, 0.2 * sin(v * 5.2 + uT * 0.31) + 0.05, 0.45 * cos(v * 4.1 - uT * 0.23));
    p += (c * 2.0 * w) * vec3(0.0, cos(g), sin(g));
    return uUp > 0.5 ? vec3(p.y * 0.8, -p.x, p.z) : p;
  }
  float y = 1.0 - 2.0 * v, r = 0.5 + 0.17 * y * y + 0.11 * uFolds * sin(a * 3.0 + v * 5.0 - uT * 0.5) * smoothstep(0.1, 0.6, v);
  return vec3(r * sin(a + v * uFolds), y, -r * cos(a + v * uFolds));
}
float pitchAt(float u) { float p = uKind == 1 || uKind == 3 ? 1.0 - abs(u * 2.0 - 1.0) : u; return 0.02 + 0.95 * p; }
// the trail with its corners rounded, for shapes: cloth can't have cliffs
vec2 soft(float p, float ago) {
  return (trail(p, ago) * 2.0 + trail(p - 0.025, ago) + trail(p + 0.025, ago) + trail(p, ago - 0.09) + trail(p, ago + 0.09) + trail(p, ago + 0.18)) / 7.0;
}
// silk catches the light where it faces the window
float sheen(vec3 n) { float d = abs(dot(uView * n, vec3(-0.36, 0.55, 0.75))); return 0.3 + 1.7 * d * d * d * d; }
// how far a thread stands off the cloth: pulled apart before it is woven, a little raised where a note went in
float off(float u, float v, float side) {
  float x = clamp(v / FELL, 0.0, 1.0), open = sin(PI * x) * sin(PI * x);
  float inCloth = step(FELL, v);
  vec2 m = soft(pitchAt(u), mix(0.1, (v - FELL) / (1.0 - FELL) * uRows * uRowTime, inCloth));
  float s = mix(open * (side * 0.035 + uLift * (uKind == 1 ? 0.13 : 0.2) * (m.x + m.y)), uLift * 0.055 * (m.x + m.y) * smoothstep(0.0, 0.12, v - FELL) * (uKind == 1 ? 1.0 - v : 1.0), inCloth);
  return s;
}
// a point on the cloth, the next one along the thread, and which way the cloth faces (loops keep the compiler quick)
void cloth(float u, float v, vec2 step_, float side, out vec3 p, out vec3 q, out vec3 n) {
  vec3 s[4];
  for (int i = 0; i < 4 + uZero_; i++) s[i] = surf(u + (i == 1 ? 0.004 : i == 3 ? step_.x : 0.0), v + (i == 2 ? 0.004 : i == 3 ? step_.y : 0.0));
  n = cross(s[1] - s[0], s[2] - s[0]);
  n = n / max(length(n), 1e-6) * (uKind == 1 || uKind == 2 ? 1.0 : -1.0);
  float o[2];
  for (int i = 0; i < 2 + uZero_; i++) o[i] = off(u + float(i) * step_.x, v + float(i) * step_.y, side);
  p = seen(s[0] + n * o[0]); q = seen(s[3] + n * o[1]);
}
float ends(float v) { return uKind == 1 ? 1.0 - smoothstep(0.45, 1.0, v) : 1.0 - smoothstep(0.62, 1.0, v); }
`;

const WARP = CLOTH + `
void main() {
  float id = float(gl_InstanceID), closed = uKind == 1 || uKind == 3 ? 0.0 : 1.0, u = id / (uWarps - closed);
  float k = float(gl_VertexID >> 1), j = max((k - 20.0) / 3.0 - 1.0 + uFrac, 0.0);
  float v = k < 20.0 ? FELL * k / 20.0 : FELL + (1.0 - FELL) * min(j / uRows, 1.0);
  vec3 p, p1, n;
  cloth(u, v, vec2(0.0, 0.006), mod(id, 2.0) * 2.0 - 1.0, p, p1, n);
  float near = nearness(p.z), pitch = pitchAt(u);
  float ago = v < FELL ? 0.04 * v / FELL : j * uRowTime;
  vec2 m = trail(pitch, ago);
  float over = 0.5 + 0.5 * cos(PI * (j - uFrac + uOdd + id));
  float cloth = smoothstep(0.0, 0.03, v - FELL);
  float played = 1.0 * m.x * m.x + 2.2 * m.y * m.y, base = uBase * sheen(n);
  float light = mix(base * 0.8 + played * 1.1, (base + played) * mix(0.12, 1.0, over), cloth) * ends(v) * smoothstep(-0.01, 0.12, v);
  vec3 col = mix(ramp(uLow, uMid, uHigh, pitch), uLight, clamp(m.y * m.y * 0.55, 0.0, 0.45));
  silk(p.xy, p1.xy - p.xy, uHw * mix(0.8, 1.35, near), blurAt(p.z), 0.0, light * mix(0.4, 1.1, near), col);
}`;

const WEFT = CLOTH + `
void main() {
  float j = float(gl_InstanceID) + uFrac, v = FELL + (1.0 - FELL) * j / uRows, u = lineU();
  vec3 p, p1, n;
  cloth(u, v, vec2(0.004, 0.0), 0.0, p, p1, n);
  float near = nearness(p.z), pitch = pitchAt(u);
  vec2 m = trail(pitch, j * uRowTime);
  float over = 0.5 - 0.5 * cos(PI * (u * (uWarps - (uKind == 1 || uKind == 3 ? 0.0 : 1.0)) + float(gl_InstanceID) + uOdd));
  float played = 1.0 * m.x * m.x + 2.5 * m.y * m.y;
  float light = (uBase * sheen(n) * 0.8 + played) * mix(0.12, 1.0, over) * ends(v) * min(j, 1.0);
  vec3 col = mix(uFrame, ramp(uLow, uMid, uHigh, pitch), clamp(played * 2.0, 0.0, 0.9));
  col = mix(col, uLight, clamp(m.y * m.y * 0.6, 0.0, 0.5));
  silk(p.xy, p1.xy - p.xy, uHw * mix(0.8, 1.35, near), blurAt(p.z), 0.0, light * mix(0.4, 1.1, near), col);
}`;

const palettes: Palette[] = [
  // background, low threads, middle threads, high threads, rods, plucked
  { id: 'linen', name: 'Linen', colors: ['#0e0a08', '#d8522a', '#ffc873', '#5fa8d8', '#8a6a48', '#fff4e0'], dark: true },
  { id: 'indigo', name: 'Indigo', colors: ['#060813', '#4a60e0', '#a8b4ff', '#ff9ec0', '#4a5090', '#f6f0ff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#030a0a', '#1f9a86', '#a0ecd0', '#f2c46d', '#3a6a60', '#f2fff4'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0d0605', '#c83a1c', '#ff9a50', '#ffdf9a', '#80452e', '#fff2dc'], dark: true },
  { id: 'silver', name: 'Silver', colors: ['#08090b', '#7f8fa6', '#d4dae2', '#f0dcc0', '#5a626e', '#ffffff'], dark: true },
  { id: 'plum', name: 'Plum', colors: ['#0c060c', '#8a3a9a', '#e88ab0', '#ffcf9a', '#6a3e62', '#fff0ee'], dark: true },
];

const FORMS = ['Linear', 'Harp', 'Hyperboloid', 'Cardioid', 'Spiral', 'Crystal', 'Links', 'Sail', 'Cloth', 'Hoop', 'Sash', 'Tube'];
const TAU = Math.PI * 2;
type P3 = [number, number, number];
const mirror = (u: number) => { const x = u - Math.floor(u); return x < 0.5 ? x * 2 : 2 - x * 2; };
const mixP = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

class Loom implements ArtworkInstance {
  private silk: LightLines;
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
    this.silk = new LightLines(ctx, 'loom', THREADS, [RODS_VERT, WARP, WEFT]);
    this.trail = new Trail(ctx.gl, 512);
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
      this.rod(top, (u) => u); this.rod((u) => low(tw * 0.4 + u * (1 - tw * 0.8)), (u) => u);
    }
  }

  private woven = 0;
  private clockC = Math.random() * 20;
  private cloth(f: Frame, kind: number, out: Target) {
    const { ctx, silk } = this, P = f.params, gl = ctx.gl, c = this.pal, rest = f.rest ?? 0, t = P.threads ?? 240;
    const most = ctx.preview ? 64 : [90, 130, 220, 220][ctx.tier], fine = ctx.preview ? 1.6 : 1;
    // an even number of threads around, so over and under meet
    const warps = Math.min(most, Math.round(t * [0.76, 0.75, 0.3, 0.75][kind] / 2) * 2), rows = Math.min(most, Math.round(t * [0.62, 0.4, 0.8, 0.6][kind]));
    const memory = [5.5, 4.5, 6.5, 6][kind], rowTime = memory / rows, r = this.woven / rowTime, folds = P.folds ?? 0.5;
    const sway = Math.sin(this.spin * 1.4);
    const yaw = [0.16 * sway, 0.25 * sway, 0.12 * sway, this.spin * 0.5][kind], pitch = [0.12, -0.42, 0.05, 0.22][kind] + 0.05 * Math.sin(this.spin * 1.9) + ((P.tilt ?? 0.5) - 0.5) * [0.6, 0.9, 1.1, 1.0][kind];
    const view = turn(yaw + f.orbit.yaw, pitch + f.orbit.pitch), zoom = (0.76 + 0.6 * (P.zoom ?? 0.4)) * (f.orbit.zoom ?? 1);
    const tall = Math.min(1, f.aspect), scale = zoom * [2.95, 2.75 * tall, 2.6, 2.5 * Math.min(1, f.aspect * 1.25)][kind];
    silk.begin();
    for (let k = 2; k < 4; k++) {
      const segs = k === 2 ? 20 + rows * 3 + 3 : Math.min(warps * 4, 760), p = silk.use(k, segs);
      setM3(gl, p.loc('uView'), view);
      p.f('uCenter', 0, 0).f('uScale', scale).f('uHw', silk.weight * fine * (0.6 + 1.5 * (P.weight ?? 0.35)) * Math.pow(240 / t, 0.7) * [0.78, 1, 1, 1][kind]).f('uFocus', (P.focus ?? 0.35) * silk.weight * 0.45)
        .i('uKind', kind).f('uWarps', warps).f('uRows', rows).f('uFrac', r - Math.floor(r)).f('uOdd', Math.floor(r) % 2).f('uRowTime', rowTime)
        .f('uFolds', folds).f('uT', this.clockC).f('uWide', kind === 2 ? Math.max(f.aspect, 1 / f.aspect) * 0.74 : f.aspect * 0.86).f('uUp', f.aspect < 1 ? 1 : 0)
        .f('uLift', 0.15 + 1.45 * (P.pluck ?? 0.5)).f('uBase', 0.15 + 0.05 * rest)
        .v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uFrame', c[4]).v3('uLight', c[5])
        .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
      silk.draw(k === 2 ? warps : rows, segs);
    }
    silk.end(out, c[0], c[4], c[5], [0, 0.1, 0.7, 0.045], kind === 1 ? 2.6 : 2.1);
  }

  render(f: Frame, out: Target) {
    const { ctx, silk, hear, threads, rods, framer } = this, P = f.params, gl = ctx.gl, rest = f.rest ?? 0;
    hear.update(f);
    const pace = f.dt * (1 - 0.5 * rest);
    this.trail.push(hear, pace);
    this.woven += pace;
    const form = Math.round(P.form ?? 8), live = hear.energy;
    if (form !== this.form) { this.form = form; framer.scale = 0; this.swing.fill(0); this.alive.fill(0); }
    this.clock += f.dt * (0.35 + 1.1 * live) * (P.morph ?? 0.5) * 2 * f.motion;
    this.clockC += f.dt * (0.4 + 0.7 * live) * f.motion;
    this.spin += f.dt * (0.045 + 0.05 * live) * f.motion;
    if (form > 7) { this.cloth(f, form - 8, out); return; }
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
    const zoom = (0.76 + 0.6 * (P.zoom ?? 0.4)) * (f.orbit.zoom ?? 1), scale = framer.scale * zoom, c = this.pal;

    silk.begin();
    for (let k = 0; k < 2; k++) {
      const segs = k ? RPTS - 1 : 48, p = silk.use(k, segs);
      setM3(gl, p.loc('uView'), view);
      p.f('uCenter', framer.x * scale, framer.y * scale).f('uScale', scale)
        .f('uHw', silk.weight * (0.35 + 0.8 * (P.weight ?? 0.35))).f('uFocus', (P.focus ?? 0.35) * silk.weight)
        .f('uBase', (0.2 + 0.08 * rest) * Math.pow(240 / this.n, 0.6)).f('uRun', 0.8)
        .v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uFrame', c[4]).v3('uLight', c[5])
        .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).tex(k ? 'uRods' : 'uThreads', k ? rods.tex : threads.tex);
      silk.draw(k ? this.rodN : this.n, segs);
    }
    silk.end(out, c[0], c[4], c[5], [0, 0, 0.7, 0.045], 1.3);
  }
  dispose() { this.silk.dispose(); this.trail.dispose(); this.threads.dispose(); this.rods.dispose(); }
}

export const loom: ArtworkDef = {
  id: 'loom',
  name: 'Loom',
  collection: 'Line',
  blurb: 'Threads of light on a loom, one for each pitch. Every note lifts its threads, and row by row it is woven into the cloth and travels on.',
  palettes,
  roles: ['Background', 'Low threads', 'Middle threads', 'High threads', 'Rods', 'Plucked'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Loom', hint: 'How the threads are set up', min: 0, max: 11, step: 1, default: 8, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'threads', label: 'Threads', hint: 'How many threads are stretched', min: 80, max: 420, step: 1, default: 240, format: (v) => String(Math.round(v)) },
    { id: 'twist', label: 'Twist', hint: 'How far the pins are shifted against each other', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => p.form < 7.5 },
    { id: 'morph', label: 'Morph', hint: 'How quickly the pins wander and the shape changes', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => p.form < 7.5 },
    { id: 'folds', label: 'Folds', hint: 'Cloth pulled tight, or hanging in soft folds', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => p.form > 7.5 },
    { id: 'pluck', label: 'Pluck', hint: 'How far a note lifts or swings its threads', min: 0, max: 1, step: 0.01, default: 0.5 },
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
    { name: 'Cloth', params: { form: 8 }, palette: 'linen' },
    { name: 'Hoop', params: { form: 9 }, palette: 'plum' },
    { name: 'Sash', params: { form: 10 }, palette: 'jade' },
    { name: 'Tube', params: { form: 11 }, palette: 'indigo' },
    { name: 'Harp', params: { form: 1, threads: 180 }, palette: 'ember' },
    { name: 'Hyperboloid', params: { form: 2, threads: 270 }, palette: 'silver' },
    { name: 'Links', params: { form: 6 }, palette: 'ember' },
    { name: 'Sail', params: { form: 7 }, palette: 'linen' },
  ],
};
