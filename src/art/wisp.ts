// Wisp: silk ribbons of light flying forward through space, with a chase camera
// banking behind them. The ribbons share the music between them, the lowest pitches
// on the first and the highest on the last, and every thread of a ribbon is one
// pitch. A ribbon opens wide while its part plays, and a struck note is a bead of
// light that leaves the tip and runs back along its own thread.
//
// Each ribbon keeps the path it has flown (evenly spaced points in a texture), so
// the vertex shader can draw it as smooth threads at any frame rate.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env, SPEC_N } from '../audio/features';
import { noise1 } from '../lib/rng';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { STRAND_VERT_HEAD, Strands } from './lib/strands';
import { Instances, QUAD_VERT_HEAD, blendAdd, blendOff } from './lib/gfx';

const RIBBONS = 5;
const NS = 120;        // points kept per ribbon
const GAP = 0.04;      // distance between them
const CAP = NS + 4;
const REC = 6;         // x, y, z, time, spread, twist
const MOTES = 220;
const SEG = 110;

const palettes: Palette[] = [
  // background, wisp colors…
  { id: 'night', name: 'Night', colors: ['#05060b', '#ffb36b', '#8fd3ff', '#ff7aa2', '#c9f27a', '#b79bff'], dark: true },
  { id: 'gold', name: 'Gold', colors: ['#070604', '#ffd27a', '#ffb050', '#fff1cf', '#e98b4a', '#ffe7a8'], dark: true },
  { id: 'ice', name: 'Ice', colors: ['#03070c', '#cfefff', '#7fc6ff', '#a8b8ff', '#e8fbff', '#6fe3d6'], dark: true },
  { id: 'koi', name: 'Koi', colors: ['#080507', '#ff6a3d', '#ffe2c8', '#ff9b6a', '#ffffff', '#ff4d5e'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#080510', '#ff9d7a', '#a88bff', '#ffd9b8', '#e86fa8', '#7f9dff'], dark: true },
];

// view space → frame: uR, uU, uF are the camera's axes, positions are relative to the camera
const VERT = STRAND_VERT_HEAD + `
// aA: ribbon, place across the ribbon (-1..1), pitch, seed    aB: threads in this ribbon, spare
uniform highp sampler2D uPath;
uniform float uA, uPx, uFov, uLen, uSheet, uHalo, uWide;
uniform vec3 uR, uU, uF;
out vec4 vL;             // across in line widths, along 0..1, alpha, halo width in line widths
out vec2 vT;             // seconds ago, spread
flat out vec4 vS;        // pitch, seed, ribbon, place across
void spline(int row, float x, out vec4 a, out vec4 b) {
  float i = floor(x), f = x - i, g = 1.0 - f;
  vec4 w = vec4(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, 3.0 * g * g * g - 6.0 * g * g + 4.0, f * f * f) / 6.0;
  a = vec4(0.0); b = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    int c = clamp(int(i) + k - 1, 0, ${NS - 1});
    a += texelFetch(uPath, ivec2(c, row * 2), 0) * w[k];
    b += texelFetch(uPath, ivec2(c, row * 2 + 1), 0) * w[k];
  }
}
vec3 view(vec3 p) { return vec3(dot(p, uR), dot(p, uU), dot(p, uF)); }
vec3 place(float s, float j, out vec4 a, out vec4 b) {
  spline(int(aA.x + 0.5), s / ${GAP}, a, b);
  // it opens from a single point, round like the head of a brush
  float w = b.x * uWide * sqrt(1.0 - exp(-s * s * 5.0 / (0.25 + s))), th = b.y + s * 0.35;
  vec2 n = vec2(cos(th), sin(th)), m = vec2(-n.y, n.x);
  // the ribbon is a little cupped, like silk carrying air
  vec2 o = n * j * w + m * (j * j - 0.4) * w * (0.32 + 0.2 * sin(s * 2.0 + b.y));
  return view(a.xyz + vec3(o, 0.0));
}
vec2 proj(vec3 v) { return vec2(uA * 0.5, 0.5) + v.xy / max(v.z, 0.12) * uFov; }
void main() {
  float t = strandT(${SEG}.0), s = uLen * pow(t, 1.15), side = strandSide();
  float j = uSheet > 0.5 ? side : aA.y;
  vec4 a, b, a2, b2;
  vec3 v = place(s, j, a, b), v2 = place(s + 0.03, j, a2, b2);
  vec2 q = proj(v), d = proj(v2) - q;
  // dissolves before it reaches the lens, and toward the end of the tail
  float near = smoothstep(0.32, 1.35, v.z);
  float fade = near * near * (1.0 - smoothstep(0.45, 1.0, t));
  // all threads run together into the tip, so each gives a smaller part of its light there
  fade *= uSheet > 0.5 ? 1.0 : mix(0.10, 1.0, smoothstep(0.0, 0.42, s));
  // seen end on, a thread has no direction to draw along: let it go instead of sparkling
  fade *= smoothstep(uPx * 0.4, uPx * 3.0, length(d));
  float want = 0.0017 / max(v.z, 0.3) * (1.0 + 0.8 * b.x), w = max(want, uPx * 0.62);
  float reachPx = w * uHalo + uPx * 2.0;
  w *= mix(0.55, 1.0, smoothstep(0.0, 0.2, s));
  if (uSheet < 0.5) q += vec2(-d.y, d.x) / max(length(d), 1e-6) * side * reachPx;
  vL = vec4(uSheet > 0.5 ? side : side * reachPx / w, t, fade * min(1.0, 0.35 + 0.65 * want / w), uHalo);
  vT = vec2(a.w, b.x);
  vS = vec4(aA.z, aA.w, aA.x, aA.y);
  gl_Position = vec4(q.x / uA * 2.0 - 1.0, q.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec4 vL;\nin vec2 vT;\nflat in vec4 vS;') + TRAIL_GLSL + `
uniform float uSheet, uGain, uGlow, uCount;
uniform vec3 uCol[6];
uniform vec3 uHot;
void main() {
  int r = int(vS.z + 0.5);
  vec3 c = mix(uCol[r], uCol[r + 1], smoothstep(0.05, 0.9, vL.y) * 0.55);
  float x = abs(vL.x), ago = max(vT.x, 0.0) + 0.05 * (vS.y - 0.5), a;
  vec3 col;
  if (uSheet > 0.5) {
    // the silk between the threads: a faint veil, lit where that part of the music plays
    float pitch = (vS.z + 0.5 + 0.42 * vL.x) / uCount;
    vec2 m = trail(pitch, ago);
    col = c * (0.05 + 0.3 * m.x + 0.3 * m.y);
    a = (1.0 - x * x) * 0.16 * uGlow;
  } else {
    vec2 m = 0.4 * trail(vS.x, ago - 0.01) + 0.3 * trail(vS.x, ago + 0.02) + 0.2 * trail(vS.x, ago + 0.05) + 0.1 * trail(vS.x, ago + 0.08);
    float drop = m.y * m.y, own = 0.5 + fract(vS.y * 17.3), edge = 0.75 + 0.6 * vS.w * vS.w;
    col = c * (0.2 * own * edge + 0.75 * m.x * m.x + 0.12 * m.x + 1.1 * drop) + mix(c, uHot, 0.7) * drop * 0.9;
    float h = x / vL.w;
    a = exp(-x * x * 0.9) + exp(-h * h * 4.5) * smoothstep(1.0, 0.7, h) * uGlow * (0.13 + 0.16 * drop);
  }
  fragColor = vec4(col * a * vL.z * uGain, 1.0);
}`;

// specks of light: one soft streak each, from where it is now to where it was a moment ago
const MOTE_V = QUAD_VERT_HEAD + `
out vec3 vL; flat out vec4 vC;
void main() {
  vec2 c = cornerOf(gl_VertexID), a = aA.xy, b = aA.zw, d = b - a;
  float len = length(d), w = aB.x;
  vec2 x = len > 1e-5 ? d / len : vec2(1.0, 0.0), y = vec2(-x.y, x.x);
  float along = c.x > 0.0 ? len + w * 2.5 : -w * 2.5;
  vL = vec3(along / w, c.y * 2.5, len / w);
  vC = aB;
  gl_Position = toClip(a + x * along + y * c.y * w * 2.5);
}`;
const MOTE_F = PRELUDE.replace('in vec2 vUv;', 'in vec3 vL;\nflat in vec4 vC;') + `
uniform vec3 uCol, uHot;
void main() {
  float over = vL.x - clamp(vL.x, 0.0, vL.z);
  float d2 = over * over + vL.y * vL.y;
  float tail = 1.0 - 0.94 * clamp(vL.x / max(vL.z, 1e-3), 0.0, 1.0);
  fragColor = vec4(mix(uCol, uHot, vC.z) * exp(-d2 * 1.4) * tail * tail * vC.y, 1.0);
}`;

const SHOW = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg;
void main() {
  vec3 c = uBg + max(texture(uSrc, vUv).rgb, vec3(0.0));
  fragColor = vec4(c / (1.0 + max(c - 0.62, 0.0) * 0.85), 1.0);
}`;

interface W {
  ox: number; oy: number; oz: number; vx: number; vy: number;
  seed: number; swoop: number; spread: number; twist: number; was: number; loud: number;
  rec: Float64Array;   // newest first
  zLast: number;       // z of the newest kept point
}

class Wisp implements ArtworkInstance {
  private pLine: Program; private pMote: Program; private pShow: Program;
  private threads: Strands; private sheets: Strands; private motes: Instances;
  private hear = new Hear(0.22, 0.3);
  private trail: Trail;
  private acc: Target | null = null;
  private pathTex: WebGLTexture;
  private path = new Float64Array(NS * RIBBONS * 2 * 4); private path32 = new Float32Array(NS * RIBBONS * 2 * 4);
  private pal = palettes[0];
  private ws: W[] = [];
  private zHead = 0; private t = 0; private clock = 0;
  private cam = [0, 0, -2.8]; private look = [0, 0, 1.2]; private roll = 0;
  private mx = new Float64Array(MOTES); private my = new Float64Array(MOTES); private mz = new Float64Array(MOTES);
  private cols = new Float32Array(18);
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pLine = ctx.program('wisp.threads', FRAG, VERT);
    this.pMote = ctx.program('wisp.mote', MOTE_F, MOTE_V);
    this.pShow = ctx.program('wisp.show', SHOW);
    this.threads = new Strands(gl, 128, SEG, 2);
    this.sheets = new Strands(gl, RIBBONS, SEG, 2);
    this.motes = new Instances(gl, MOTES, 2);
    this.trail = new Trail(gl, 512);
    this.pathTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.pathTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, NS, RIBBONS * 2, 0, gl.RGBA, gl.FLOAT, this.path32);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    for (let i = 0; i < MOTES; i++) this.resetMote(i, Math.random() * 18);
  }
  resize(w: number, h: number) {
    if (this.acc && this.acc.w === w && this.acc.h === h) return;
    this.acc?.dispose();
    this.acc = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT);
  }
  setPalette(p: Palette) { this.pal = p; }
  /** The winding corridor everything flies through: its center at distance z. */
  private pathAt(z: number): [number, number] {
    return [Math.sin(z * 0.16) * 2.1 + Math.cos(z * 0.073 + 1.1) * 1.4, Math.cos(z * 0.13 + 0.6) * 1.35 + Math.sin(z * 0.061) * 0.95];
  }
  private resetMote(i: number, dz: number) {
    const z = this.zHead + dz, [px, py] = this.pathAt(z), ang = Math.random() * Math.PI * 2, rad = 0.7 + Math.random() * 3.8;
    this.mx[i] = px + Math.cos(ang) * rad; this.my[i] = py + Math.sin(ang) * rad; this.mz[i] = z;
  }
  private keep(w: W, x: number, y: number, z: number, time: number, spread = w.spread, twist = w.twist) {
    w.rec.copyWithin(REC, 0, (CAP - 1) * REC);
    w.rec[0] = x; w.rec[1] = y; w.rec[2] = z; w.rec[3] = time; w.rec[4] = spread; w.rec[5] = twist;
    w.zLast = z;
  }
  private ensure(n: number) {
    while (this.ws.length < n) {
      const i = this.ws.length, ang = i * 2.39996, rad = 0.3 + 0.1 * (i % 3);
      const w: W = { ox: Math.cos(ang) * rad, oy: Math.sin(ang) * rad, oz: 0, vx: 0, vy: 0, seed: i * 13.7 + 1, swoop: 0, spread: 0.12, twist: i * 1.3, was: 0, loud: 0, rec: new Float64Array(CAP * REC), zLast: 0 };
      // a new ribbon arrives with a path behind it
      for (let k = CAP - 1; k >= 0; k--) {
        const z = this.zHead - k * GAP, [px, py] = this.pathAt(z);
        this.keep(w, px + w.ox, py + w.oy, z, this.clock - k * GAP / 2.5);
      }
      this.ws.push(w);
    }
    if (this.ws.length > n) this.ws.length = n;
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, a = f.audio, h = this.hear, A = f.aspect;
    const lively = 0.4 + f.shared.lively * 1.2, dt = Math.min(f.dt, 0.05) * f.motion, rdt = Math.min(f.realDt, 0.05);
    const count = Math.max(1, Math.min(RIBBONS, Math.round(P.count ?? 3))), form = Math.round(P.form ?? 0);
    h.update(f);
    this.trail.push(h, f.dt); this.clock += Math.min(f.dt, 0.1);
    this.ensure(count);
    this.t += dt;
    const t = this.t, narrow = Math.min(1, 0.4 + 0.45 * A);   // phones: keep the flock inside the frame
    const speed = (1.7 + 1.2 * h.energy + 1.1 * a.energyFast * lively * (1 - (f.rest ?? 0))) * (0.45 + 1.15 * (P.speed ?? 0.5));
    const zWas = this.zHead;
    this.zHead += speed * dt;

    let fx = 0, fy = 0, fz = 0;
    this.ws.forEach((w, i) => {
      // what this ribbon hears: its own slice of the pitches
      const k0 = Math.floor(i / count * SPEC_N), k1 = Math.max(k0 + 1, Math.floor((i + 1) / count * SPEC_N));
      let loud = 0, hit = 0, sum = 0;
      for (let k = k0; k < k1; k++) { loud = Math.max(loud, h.spec[k]); hit = Math.max(hit, h.hit[k]); sum += h.spec[k]; }
      loud = w.loud = env(w.loud, Math.min(1, 0.55 * loud + 1.6 * sum / (k1 - k0)), rdt, 0.06, 0.16);   // smooth, so the ribbon's edge never ripples
      if (hit > w.was + 0.25) w.swoop = Math.min(1, w.swoop + 0.7 * (hit - w.was));
      w.was = Math.max(hit, w.was - rdt * 2);
      w.swoop *= Math.exp(-dt / 0.55);
      // low ribbons are broad and slow, high ones slim and quick
      const reg = count > 1 ? i / (count - 1) : 0.4, size = (1.2 - 0.45 * reg) * (count === 1 ? 1.25 : count > 3 ? 0.8 : 1);
      w.spread = env(w.spread, (0.07 + (0.34 * loud + 0.12 * w.swoop) * Math.min(1.3, lively)) * size, rdt, 0.07, 0.6);
      w.twist += dt * (0.35 + 0.5 * reg + 1.5 * w.swoop) * (i % 2 ? -1 : 1);

      const s = w.seed, v = loud;
      let tx = 0, ty = 0, lead = 0;
      if (form === 1) {          // helix: corkscrews around each other
        const ang = t * 2.3 + (i / count) * Math.PI * 2, rad = 0.46 + 0.24 * v * lively + 0.14 * w.swoop;
        tx = Math.cos(ang) * rad; ty = Math.sin(ang) * rad; lead = (i - (count - 1) / 2) * 0.12;
      } else if (form === 2) {   // slipstream: side by side, low left and high right
        const span = (i - (count - 1) / 2) * 0.42;
        tx = span + Math.sin(t * 1.4 + s) * 0.18; ty = Math.sin(t * 1.9 + i * 0.9) * (0.24 + 0.2 * v * lively) + w.swoop * 0.32; lead = -Math.abs(span) * 0.6;
      } else if (form === 4) {   // braid: over and under
        const ang = t * 1.25 + (i / count) * Math.PI * 2;
        tx = Math.sin(ang) * 0.66; ty = Math.sin(ang * 2) * 0.27 + w.swoop * 0.16; lead = 0.1 * Math.cos(ang);
      } else {                   // a free flock, or a close pursuit
        const wide = form === 3 ? 0.55 : 0.95, q = Math.sin(t * 1.45 + s);
        tx = ((noise1(t * 0.42 + s, 1) - 0.5) * 1.8 + q * 0.45 + Math.sin(t * 3.1 + s) * w.swoop * 0.5) * wide;
        ty = ((noise1(t * 0.38 + s, 2) - 0.5) * 1.5 + Math.cos(t * 1.25 + s * 1.6) * 0.4 + Math.cos(t * 3.1 + s) * w.swoop * 0.5) * wide;
        lead = Math.sin(t * 0.7 + s) * 0.35;
      }
      tx *= narrow;
      w.vx += ((tx - w.ox) * 14 - w.vx * 6.2) * dt; w.vy += ((ty - w.oy) * 14 - w.vy * 6.2) * dt;
      w.ox += w.vx * dt; w.oy += w.vy * dt;
      w.oz += (lead - w.oz) * (1 - Math.exp(-dt * 2));
      const z = this.zHead + w.oz, [px, py] = this.pathAt(z), x = px + w.ox, y = py + w.oy;
      // keep evenly spaced points of the path it flew
      const lz = w.zLast, lx = w.rec[0], ly = w.rec[1], lt = w.rec[3], ls = w.rec[4], lw = w.rec[5], n = Math.min(CAP, Math.floor((z - lz) / GAP));
      for (let k = 1; k <= n; k++) { const u = k * GAP / (z - lz); this.keep(w, lx + (x - lx) * u, ly + (y - ly) * u, lz + k * GAP, lt + (this.clock - lt) * u, ls + (w.spread - ls) * u, lw + (w.twist - lw) * u); }
      w.zLast = w.rec[2];
      const live = [x, y, z, this.clock, w.spread, w.twist], over = Math.min(1, Math.max(0, (z - w.zLast) / GAP));
      for (let j = 0; j < NS; j++) {
        const p = Math.max(0, j - over), i0 = Math.floor(p), u = p - i0, o0 = i0 * REC, o1 = o0 + REC;
        const o = (i * 2 * NS + j) * 4, o2 = ((i * 2 + 1) * NS + j) * 4;
        for (let c = 0; c < 4; c++) this.path[o + c] = j === 0 ? live[c] : w.rec[o0 + c] + (w.rec[o1 + c] - w.rec[o0 + c]) * u;
        for (let c = 0; c < 2; c++) this.path[o2 + c] = j === 0 ? live[4 + c] : w.rec[o0 + 4 + c] + (w.rec[o1 + 4 + c] - w.rec[o0 + 4 + c]) * u;
      }
      fx += x / count; fy += y / count; fz += z / count;
    });

    // chase camera, banking into the turns
    const follow = P.follow ?? 0.5, camZ = this.zHead - (3.6 - 2 * follow);
    const [cx, cy] = this.pathAt(camZ), [ax, ay] = this.pathAt(this.zHead + 1.2), [mid] = this.pathAt(camZ + 1);
    const bank = Math.max(-0.55, Math.min(0.55, -(ax - 2 * mid + cx) * (0.28 + 0.55 * follow))), k = 1 - Math.exp(-dt * (2.2 + 3.2 * follow));
    this.cam[0] += (cx + (fx - cx) * (0.18 + 0.35 * follow) - this.cam[0]) * k;
    this.cam[1] += (cy + (fy - cy) * (0.18 + 0.35 * follow) + 0.14 * (1 - follow) - this.cam[1]) * k;
    this.cam[2] = camZ;
    this.look[0] += (fx * 0.65 + ax * 0.35 - this.look[0]) * k; this.look[1] += (fy * 0.65 + ay * 0.35 - this.look[1]) * k; this.look[2] = fz + 1.4;
    this.roll += (bank - this.roll) * k;
    let F = [this.look[0] - this.cam[0], this.look[1] - this.cam[1], this.look[2] - this.cam[2]];
    const fl = Math.hypot(F[0], F[1], F[2]) || 1; F = F.map((v) => v / fl);
    const rl = Math.hypot(F[2], F[0]) || 1, r0 = [F[2] / rl, 0, -F[0] / rl], u0 = [F[1] * r0[2], F[2] * r0[0] - F[0] * r0[2], -F[1] * r0[0]];
    const cr = Math.cos(this.roll), sr = Math.sin(this.roll), R = r0.map((v, i) => v * cr - u0[i] * sr), U = r0.map((v, i) => v * sr + u0[i] * cr);
    const fov = 0.82 + 0.28 * follow;
    for (let i = 0; i < count; i++) for (let j = 0; j < NS; j++) {
      const o = (i * 2 * NS + j) * 4;
      this.path[o] -= this.cam[0]; this.path[o + 1] -= this.cam[1]; this.path[o + 2] -= this.cam[2];
      this.path[o + 3] = this.clock - this.path[o + 3];
    }
    gl.bindTexture(gl.TEXTURE_2D, this.pathTex);
    this.path32.set(this.path);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NS, RIBBONS * 2, gl.RGBA, gl.FLOAT, this.path32);

    const c = this.pal.colors.map(lin), px = 1 / out.h;
    this.acc!.clear();
    blendAdd(gl);
    // specks streaming past
    const md = this.motes.data, moteN = Math.round(MOTES * (P.motes ?? 1)), back = 0.03 + Math.max(0, this.zHead - zWas) / Math.max(dt, 1e-3) * 0.11;
    let m = 0;
    const see = (x: number, y: number, z: number): [number, number, number] => {
      const dx = x - this.cam[0], dy = y - this.cam[1], dz = z - this.cam[2], cz = dx * F[0] + dy * F[1] + dz * F[2];
      return [A / 2 + (dx * R[0] + dy * R[1] + dz * R[2]) / Math.max(cz, 0.1) * fov, 0.5 + (dx * U[0] + dy * U[1] + dz * U[2]) / Math.max(cz, 0.1) * fov, cz];
    };
    for (let i = 0; i < moteN; i++) {
      if (this.mz[i] < this.cam[2] + 0.25) this.resetMote(i, 13 + Math.random() * 7);
      const [sx, sy, cz] = see(this.mx[i], this.my[i], this.mz[i]);
      if (cz <= 0.35 || cz > 19 || sx < -0.3 || sx > A + 0.3 || sy < -0.3 || sy > 1.3) continue;
      const [ex, ey] = see(this.mx[i], this.my[i], this.mz[i] + back);
      const fade = Math.min(1, (cz - 0.35) / 1.4) * Math.max(0, 1 - cz / 19), hit = h.hitAt(0.62 + 0.38 * (i / MOTES)), o = m * 8;
      md[o] = sx; md[o + 1] = sy; md[o + 2] = ex; md[o + 3] = ey;
      md[o + 4] = Math.max(px * 0.9, Math.min(0.0022, 0.0042 / cz)); md[o + 5] = fade * (0.3 + 0.9 * hit * hit); md[o + 6] = hit * hit * 0.6; md[o + 7] = 0;
      m++;
    }
    if (m) { this.pMote.use().f('uAspect', A).v3('uCol', c[2]).v3('uHot', [0.95, 0.93, 0.88]); this.motes.draw(m); }

    // ribbons: a veil of silk, then its threads
    const per = Math.round(count === 1 ? 54 : count === 2 ? 38 : count === 3 ? 28 : 84 / count), d = this.threads.data, sd = this.sheets.data;
    let n = 0;
    for (let i = 0; i < count; i++) {
      sd[i * 8] = i; sd[i * 8 + 3] = 0.5;
      for (let j = 0; j < per; j++, n++) {
        const u = (j + 0.5) / per, o = n * 8;
        d[o] = i; d[o + 1] = u * 2 - 1; d[o + 2] = 0.02 + 0.98 * (i + u) / count; d[o + 3] = (n * 0.61803399 + 0.137) % 1;
      }
    }
    for (let i = 0; i < 6; i++) this.cols.set(c[1 + (i % 5)], i * 3);
    const glow = P.glow ?? 0.5, wide = P.width ?? 0.75;
    this.pLine.use().f('uA', A).f('uPx', px).f('uFov', fov).f('uLen', (NS - 3) * GAP * (0.45 + 0.55 * (P.trail ?? 0.5)))
      .v3('uR', R).v3('uU', U).v3('uF', F).f('uHalo', 7 + 12 * glow).f('uGlow', 0.45 + 1.1 * glow).f('uWide', wide).f('uGain', 1.35 * Math.sqrt(28 / per) * Math.min(1.1, Math.pow(wide, 0.4))).f('uCount', count)
      .v3('uCol', this.cols).v3('uHot', [0.95, 0.93, 0.88])
      .tex('uPath', this.pathTex).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).f('uSheet', 1);
    this.sheets.draw(count);
    this.pLine.f('uSheet', 0);
    this.threads.draw(n);
    blendOff(gl);
    this.pShow.use().tex('uSrc', this.acc!.tex).v3('uBg', c[0]);
    blit(gl, out);
  }
  dispose() {
    this.acc?.dispose(); this.threads.dispose(); this.sheets.dispose(); this.motes.dispose(); this.trail.dispose();
    this.ctx.gl.deleteTexture(this.pathTex);
  }
}

export const wisp: ArtworkDef = {
  id: 'wisp',
  name: 'Wisp',
  collection: 'Line',
  blurb: 'Ribbons of light flying through space, with you right behind them. Each ribbon plays its own part of the music: it opens as that part gets louder, and every note runs back along it as a bead of light.',
  palettes,
  roles: ['Background', 'Wisp 1', 'Wisp 2', 'Wisp 3', 'Wisp 4', 'Wisp 5'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Formation', hint: 'Flight pattern of the ribbons', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => ['Free flock', 'Helix', 'Slipstream', 'Pursuit', 'Braid'][Math.round(v)] ?? '' },
    { id: 'count', label: 'Wisps', hint: 'How many ribbons fly together', min: 1, max: 5, step: 1, default: 3, format: (v) => String(Math.round(v)) },
    { id: 'width', label: 'Width', hint: 'Narrow threads of light or broad, open ribbons', min: 0.12, max: 1.6, step: 0.01, default: 0.75 },
    { id: 'speed', label: 'Speed', hint: 'How fast the ribbons fly forward', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'glow', label: 'Glow', hint: 'How wide their light spreads', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'trail', label: 'Trail', hint: 'How long the ribbons are', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'motes', label: 'Particles', hint: 'The specks of light streaming past you. Down to none for clean wisps', min: 0, max: 1, step: 0.01, default: 1 },
    { id: 'follow', label: 'Chase', hint: 'Far and steady, or tight banking pursuit right behind them', min: 0, max: 1, step: 0.01, default: 0.55, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.12, vignette: 0.24, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Wisp(ctx),
  variants: [
    { name: 'Chase Trio', params: { form: 0, count: 3, follow: 0.55, speed: 0.5, glow: 0.5, trail: 0.5 }, palette: 'night' },
    { name: 'Solo Ribbon', params: { form: 0, count: 1, follow: 0.7, glow: 0.85, trail: 0.7 }, palette: 'gold' },
    { name: 'Double Helix', params: { form: 1, count: 2, follow: 0.65, speed: 0.6, glow: 0.6, trail: 0.55 }, palette: 'koi' },
    { name: 'Swarm Flock', params: { form: 0, count: 5, follow: 0.35, speed: 0.75, glow: 0.38, trail: 0.45 }, palette: 'ice' },
    { name: 'Slipstream', params: { form: 2, count: 4, follow: 0.85, speed: 0.7, glow: 0.5, trail: 0.4 }, palette: 'night' },
    { name: 'Silk Braid', params: { form: 4, count: 3, follow: 0.45, speed: 0.4, glow: 0.6, trail: 0.7 }, palette: 'dusk' },
  ],
};
