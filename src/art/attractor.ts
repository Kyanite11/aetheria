// Attractor: a strange attractor traced by hundreds of thousands of points of light.
//
// The points live on the GPU (one 32-bit float texel each: position + charge) and
// follow the attractor's flow. Pitch has a height: bass at the bottom, treble on top.
// A struck note charges the points passing that height, and the flow carries the
// light away along its strands. Held peaks push their strands outward on a spring.
// The splats are summed into a density with a short memory and exposed with a log
// curve, so dense strands glow and single points stay fine dust.

import { PRELUDE, PingPong, Target, blit, carry, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { blendAdd, blendOff } from './lib/gfx';
import { lookAt, mul, orbitEye, perspective, setM4 } from './lib/solid';

interface Form { c: [number, number, number]; s: number; rate: number; h: number; warm: number; rot: number[]; pow: number; /** turns to and fro this far instead of all the way round */ sway?: number; yaw?: number; /** 0: the picture faces the viewer, it turns within itself */ spin?: number; tilt?: number }
const T = 1 / Math.sqrt(3), H = 1 / Math.sqrt(2), X = 1 / Math.sqrt(6);
// rot: raw axes to right, up, front (rows). rate: raw time per second at travel 1. pow: exposure.
const FORMS: Form[] = [
  /* 0 Hopf      */ { c: [0, 0, 0], s: 1.72, rate: 0.1, h: 1, warm: 0, rot: [1, 0, 0, 0, 0, 1, 0, -1, 0], pow: 0.7, tilt: 1.8 },
  /* 1 Whirl     */ { c: [0, 0, 0], s: 1.02, rate: 0.1, h: 1, warm: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pow: 0.55, tilt: 1 },
  /* 2 Aizawa    */ { c: [0, 0, 0.68], s: 1.3, rate: 0.3, h: 0.012, warm: 2500, rot: [1, 0, 0, 0, 0, 1, 0, -1, 0], pow: 1 },
  /* 3 Halvorsen */ { c: [-3.3, -3.3, -1.9], s: 11.2, rate: 0.16, h: 0.004, warm: 1500, rot: [H, -H, 0, -X, -X, 2 * X, -T, -T, -T], pow: 0.6, sway: 0.4, tilt: 0.3 },
  /* 4 Smoke     */ { c: [0, 0, 0], s: 1.08, rate: 0.1, h: 1, warm: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pow: 0.42, tilt: 1.9, spin: 0 },
  /* 5 Skirt     */ { c: [0, 0.05, 0], s: 1.12, rate: 0.1, h: 1, warm: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pow: 0.5, tilt: 2.5, spin: 0 },
];

const SPEC_GLSL = `
uniform float uSpec[64];
uniform float uHit[64];
float specAt(float x) { // smooth (B-spline), so a push never has a corner
  float q = clamp(x, 0.0, 1.0) * 63.0; int i = min(int(q), 62); float t = q - float(i), u = 1.0 - t;
  return (u * u * u * uSpec[max(i - 1, 0)] + (3.0 * t * t * t - 6.0 * t * t + 4.0) * uSpec[i] + (3.0 * u * u * u - 6.0 * u * u + 4.0) * uSpec[i + 1] + t * t * t * uSpec[min(i + 2, 63)]) / 6.0;
}
float hitAt(float x) { float q = clamp(x, 0.0, 1.0) * 63.0; int i = min(int(q), 62); return mix(uHit[i], uHit[i + 1], q - float(i)); }
`;
const VIEW_GLSL = `
uniform vec3 uC; uniform float uS; uniform mat3 uRot;
uniform int uForm;
vec3 toView(vec3 p) { return uRot * ((p - uC) / uS); }
// where a pitch lives: a height, or a distance from the axis
float pitchOf(vec3 v) {
  if (uForm == 3) return clamp((length(v.xy) - 0.22) * 1.25, 0.0, 1.0);
  return clamp(v.y * 0.6 + 0.5, 0.0, 1.0);
}
`;

const SIM = PRELUDE + SPEC_GLSL + VIEW_GLSL + TRAIL_GLSL + `
uniform sampler2D uState;
uniform int uSteps, uSeed;
uniform float uLift, uH, uM, uDecay, uFlow, uT, uFrame;
vec3 vel(vec3 p) {
  float x = p.x, y = p.y, z = p.z;
  if (uForm == 2) return vec3((z - 0.7) * x - 3.5 * y, 3.5 * x + (z - 0.7) * y, 0.6 + 0.95 * z - z * z * z / 3.0 - (x * x + y * y) * (1.0 + (0.15 + 0.045 * uM) * z) + 0.1 * z * x * x * x);
  return -(1.38 + 0.08 * uM) * p - 4.0 * p.yzx - 4.0 * p.zxy - p.yzx * p.yzx;
}
vec3 hash33(vec2 p) { return vec3(hash12(p), hash12(p + 71.3), hash12(p + 157.9)); }
// light struck at a pitch some moments ago, that has traveled up to here since
float carried(float pi, float v) {
  float best = 0.0;
  for (int i = 0; i < 9 + uZero_; i++) {
    float ago = (float(i) + 0.5) * 0.17, h = trail(pi - v * ago, ago).y;
    best = max(best, h * h * (1.0 - ago / 1.7));
  }
  return best;
}
const float TAU = 6.2831853;
// woven forms: every row of the texture is one strand. x runs along it
void weave(float along, float row, float n, float j1, float j2, out vec3 p, out float pi, out float ch) {
  if (uForm == 0) {
    // the Hopf fibration: seven nested tori woven from circles that all link each other
    float level = mod(row, 7.0), fib = mod(floor(row / 7.0), 18.0) / 18.0;
    pi = clamp((level + 0.5) / 7.0 + (j1 - 0.5) * 0.03, 0.0, 1.0);
    float eta = mix(1.02, 0.2, pi), ph = (fib + level * 0.37 + 0.006 * j2) * TAU + uFlow * 0.06, a = along * TAU;
    vec4 q = vec4(cos(eta) * cos(a + ph), cos(eta) * sin(a + ph), sin(eta) * cos(a), sin(eta) * sin(a));
    float w = 0.2 * sin(uT * 0.7) + 0.22 * uM; q.xw = mat2(cos(w), sin(w), -sin(w), cos(w)) * q.xw;
    p = q.xyz / max(1.0 - q.w, 0.05);
    p *= 1.6 / sqrt(1.0 + dot(p, p) * 0.45);
    vec2 m = trail(pi, along * 2.4);
    ch = m.y * m.y * (1.0 - along);
  } else if (uForm == 1) {
    // a whirl: strands climb from a wide foot through a narrow waist and open again
    float strand = floor(row / 8.0) / floor(n / 8.0), shell = mod(row, 8.0) / 7.0;
    pi = along;
    float h = along * 2.0 - 1.0, hh = h - 0.06 * uM;
    float r = (0.13 + 1.15 * pow(abs(hh), 2.1)) * (0.5 + 0.5 * sqrt(shell) + 0.02 * j2);
    float th = (strand + 0.004 * j1) * TAU + shell * 0.5 + 1.9 * atan(hh * 3.2) - uFlow * 0.55;
    // the ends roll over, and the axis sways like smoke
    float y = sin(h * 1.35) * 0.98 / sin(1.35);
    p = vec3(r * cos(th) + 0.13 * sin(h * 2.6 + uT * 1.1) * (1.0 - h * h), y, r * sin(th) + 0.13 * cos(h * 2.1 + uT * 0.8) * (1.0 - h * h));
    ch = carried(pi, 0.16);
  } else if (uForm == 4) {
    // a smoke ring: strands wind around a tube. Bass at the front, treble at the back
    float strand = mod(floor(row / 4.0), 36.0) / 36.0 + 0.004 * j1, shell = mod(row, 4.0) < 3.0 ? 1.0 : 0.25;
    float a = along * TAU;
    pi = 1.0 - abs(mod(a + 1.5707963, TAU) - 3.14159265) / 3.14159265;
    pi = 1.0 - pi;
    float ph = strand * TAU + 4.0 * a + uFlow * 0.5 + shell * 1.3, r = (0.02 + 0.3 * shell) * (1.0 + 0.12 * uM + 0.1 * sin(3.0 * a + uT * 0.9));
    p = vec3((0.98 + r * cos(ph)) * cos(a), r * sin(ph) + 0.06 * sin(2.0 * a + uT * 0.6), (0.98 + r * cos(ph)) * sin(a));
    ch = carried(pi, 0.2);
  } else {
    // a skirt of silk, spinning. Notes start at the waist and run out to the hem
    float th0 = (floor(row / 3.0) + 0.3 * j1) / (n / 3.0) * TAU, r = along;
    float th = th0 + 0.9 * r - uFlow * 0.12;
    float a = mod(th - 1.5707963 + 3.14159265, TAU) - 3.14159265;
    pi = abs(a) / 3.14159265;
    vec2 m = trail(pi, r * 2.2);
    float fold = cos(th0 * 9.0 + r * 2.4 - uFlow * 0.5) * 0.085 + cos(th0 * 5.0 - r * 1.7 + uT * 0.8) * 0.09;
    float y = 0.52 - 0.95 * pow(r, 1.45) * (1.0 + 0.2 * uM) + fold * pow(r, 1.3) + uLift * (0.62 * m.x + 0.4 * m.y) * smoothstep(0.03, 0.35, r);
    float R = 0.1 + 1.34 * r * (1.0 - 0.07 * r);
    p = vec3(R * cos(th), y, R * sin(th));
    ch = m.y * m.y * (1.0 - 0.45 * r) * smoothstep(0.0, 0.1, r);
  }
}
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uState, ij, 0);
  vec3 r = hash33(vec2(ij) + 0.5);
  if (uForm != 2 && uForm != 3) {
    float n = float(textureSize(uState, 0).x), row = gl_FragCoord.y - 0.5, pi, ch;
    vec3 p;
    float along = fract((gl_FragCoord.x + hash12(vec2(row, 3.0))) / n + uFlow * (uForm == 5 ? 0.05 : 0.035));
    weave(along, row, n, hash12(vec2(row, 5.0)), hash12(vec2(row, 8.0)), p, pi, ch);
    fragColor = vec4(p, floor(clamp(pi, 0.0, 1.0) * 63.0) + 0.98 * clamp(ch, 0.0, 1.0));
    return;
  }
  vec3 p = s.xyz;
  float ch = fract(s.w), cp = floor(s.w);
  vec3 v0 = toView(p);
  if (uSeed == 1 || !(dot(v0, v0) < 16.0)) {
    p = uC + (r - 0.5) * uS * (uForm == 1 ? 1.8 : 0.5);
    if (uForm == 2) p = vec3((r.xy - 0.5) * 0.8, 0.3 + r.z * 0.5);
    ch = 0.0;
  }
  float hs = uH * (uFrame > 0.0 ? 0.55 + 0.45 * hash12(vec2(ij) + uFrame * 7.7) : 1.0);
  for (int i = 0; i < uSteps + uZero_; i++) {
    vec3 a = vel(p), b = vel(p + a * hs * 0.5), c = vel(p + b * hs * 0.5), d = vel(p + c * hs);
    p += hs / 6.0 * (a + 2.0 * b + 2.0 * c + d);
  }
  float pi = pitchOf(toView(p));
  float h = smoothstep(0.12, 0.85, hitAt(pi));
  ch *= uDecay;
  if (h > ch) { ch = min(0.98, h); cp = floor(pi * 63.0); }
  fragColor = vec4(p, cp + ch);
}`;

const VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uState, uPrev;
uniform mat4 uVP;
uniform float uRand;
uniform vec3 uEye;
uniform int uW;
uniform float uPush, uSize, uDof, uFocus, uGain, uPxH, uMaxPt;
uniform vec3 uLow, uMid, uHigh, uSpark;
${SPEC_GLSL}${VIEW_GLSL}
out vec4 vCol;
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec3 ramp(float x) { return x < 0.5 ? mix(uLow, uMid, smoothstep(0.0, 1.0, x * 2.0)) : mix(uMid, uHigh, smoothstep(0.0, 1.0, x * 2.0 - 1.0)); }
void main() {
  int id = gl_VertexID;
  vec4 s = texelFetch(uState, ivec2(id % uW, id / uW), 0);
  // somewhere along the way since the last frame: threads instead of beads
  vec3 was = texelFetch(uPrev, ivec2(id % uW, id / uW), 0).xyz - s.xyz;
  if (dot(was, was) < uS * uS * 0.09) s.xyz += was * h11(float(id) * 0.731 + uRand);
  vec3 v = toView(s.xyz);
  float ch = fract(s.w), cp = floor(s.w) / 63.0;
  bool woven = uForm != 2 && uForm != 3;
  float pi = woven ? cp : pitchOf(v);
  float e = specAt(pi);
  // the strand swells away from the axis, and settles back
  if (uForm == 3) {
    v.xy *= 1.0 + uPush * 0.38 * e;
    v.z += uPush * 0.55 * e;
  } else if (uForm == 4) {
    vec3 c = vec3(normalize(v.xz + vec2(1e-5, 0.0)) * 0.98, 0.0).xzy;
    v = c + (v - c) * (1.0 + uPush * 2.6 * e);
  } else if (uForm != 5) {
    v.xz *= 1.0 + uPush * e;
    v += normalize(v + vec3(0.0, 0.0, 1e-4)) * uPush * 0.16 * e;
  }
  vec4 clip = uVP * vec4(v, 1.0);
  float z = max(clip.w, 0.05);
  float rnd = h11(float(id) + 0.37);
  float star = step(0.9965, rnd);
  float px = uPxH / z;                               // pixels per unit at this depth
  float coc = uDof * abs(z - uFocus) * px * 0.028;   // circle of confusion
  float want = uSize * (1.0 + star * 0.9 + ch * 0.7) + coc;
  float size = clamp(want, 2.0, uMaxPt);
  gl_PointSize = size;
  gl_Position = clip;
  float dep = clamp(1.35 - 0.3 * (z - uFocus), 0.35, 1.8);
  float w = (0.2 + 1.15 * max(e, 0.0) + 4.5 * ch * (0.4 + 0.6 * ch)) * dep * (1.0 + star * 5.0);
  float hue = clamp(pi * 0.86 + 0.14 * rnd, 0.0, 1.0);
  vec3 col = mix(ramp(hue), mix(ramp(cp), uSpark, 0.15 + 0.6 * ch), clamp(ch * 1.6, 0.0, 1.0));
  w *= uGain / (size * size);
  if (uForm == 1) w *= smoothstep(0.0, 0.2, cp) * smoothstep(1.0, 0.8, cp);
  if (uForm == 5) { float r = length(v.xz); w *= smoothstep(0.1, 0.3, r) * (1.0 - 0.75 * smoothstep(1.2, 1.36, r)) * (0.35 + 0.9 * r); }
  // whatever comes very close to the lens dissolves
  w *= smoothstep(0.25, 0.9, z);
  vCol = vec4(col * w, w);
}`;
const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec4 vCol;') + `
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = max(0.0, 1.0 - dot(q, q));
  fragColor = vCol * (a * a * 2.4);
}`;
const FADE = PRELUDE + `
uniform sampler2D uSrc; uniform float uK;
void main() { fragColor = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0) * uK; }`;
const TONE = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg, uLow, uHigh;
uniform float uAspect, uExpo;
void main() {
  vec4 d = texture(uSrc, vUv);
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec3 bg = uBg * (1.25 - 0.8 * smoothstep(0.0, 0.95, length(p)));
  vec3 hue = d.rgb / max(d.a, 1e-5);
  float x = d.a * uExpo;
  float l = 1.25 * pow(x, 1.12) / (pow(x, 1.12) + 1.6 + 0.35 * sqrt(x));
  // the densest strands lean toward their own light, never plain white
  vec3 c = hue * l;
  float hot = smoothstep(0.7, 1.25, l);
  c = mix(c, vec3(max(hue.r, max(hue.g, hue.b))) * l * vec3(1.0, 0.95, 0.88), hot * 0.35);
  c = 1.0 - exp(-c * 1.25);
  fragColor = vec4(bg * (1.0 - 0.6 * min(l, 1.0)) + c * 0.92, 1.0);
}`;

const palettes: Palette[] = [
  { id: 'dusk', name: 'Dusk', colors: ['#0b0a14', '#ff7a4d', '#c65b9e', '#6d7dff', '#ffe9c4'], dark: true },
  { id: 'smoke', name: 'Smoke', colors: ['#0a0c10', '#d9a77c', '#c9c2bd', '#7fa4bf', '#fff3dc'], dark: true },
  { id: 'lagoon', name: 'Lagoon', colors: ['#050f14', '#2f7dc9', '#3fc4b4', '#d9efb0', '#ffb27a'], dark: true },
  { id: 'rose', name: 'Rose gold', colors: ['#120a0c', '#b8485a', '#f08c78', '#f6cf9c', '#fff1e0'], dark: true },
  { id: 'iris', name: 'Iris', colors: ['#0a0816', '#5a48d8', '#a877f0', '#f3a6d0', '#ffe08a'], dark: true },
  { id: 'moss', name: 'Moss', colors: ['#080d0a', '#4f8f5b', '#b9c46a', '#f0d9a0', '#ff9d66'], dark: true },
];

class Attractor implements ArtworkInstance {
  private pSim: Program; private pPts: Program; private pFade: Program; private pTone: Program;
  private vao: WebGLVertexArrayObject;
  private state: PingPong | null = null;
  private acc: PingPong | null = null;
  private side: number;
  private form = -1;
  private hear = new Hear(0.34, 0.4);
  private trail: Trail;
  private pos = new Float32Array(64); private vel = new Float32Array(64); private goal = new Float32Array(64); private struck = new Float32Array(64);
  private last = 0; private turn = 0; private frame = 0; private settle = 0; private reach = 0.3; private morph = 0;
  private w = 0; private h = 0;
  constructor(private ctx: ArtContext) {
    this.pSim = ctx.program('attractor.sim', SIM);
    this.pPts = ctx.program('attractor.points', FRAG, VERT);
    this.pFade = ctx.program('attractor.fade', FADE);
    this.pTone = ctx.program('attractor.tone', TONE);
    this.vao = ctx.gl.createVertexArray()!;
    this.side = ctx.preview ? 288 : [288, 400, 576, 768][ctx.tier];
    this.state = new PingPong(ctx.gl, this.side, this.side, ctx.caps.floatRT, false, true);
    this.trail = new Trail(ctx.gl, 256);
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h && this.acc) return;
    this.w = w; this.h = h;
    const old = this.acc;
    this.acc = new PingPong(this.ctx.gl, w, h, this.ctx.caps.floatRT);
    this.acc.clear();
    if (old) { carry(this.ctx.gl, old.read, this.acc.read); old.dispose(); }
  }
  private sim(fm: Form, k: number, steps: number, h: number, decay: number, seed: boolean) {
    const st = this.state!;
    this.pSim.use().tex('uState', st.read.tex).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head)
      .i('uForm', k).i('uSteps', steps).i('uSeed', seed ? 1 : 0).f('uH', h).f('uM', this.morph).f('uDecay', decay).f('uFlow', this.last).f('uLift', this.reach).f('uT', this.turn * 10).f('uFrame', steps > 40 ? ++this.frame % 97 : 0)
      .v3('uC', fm.c).f('uS', fm.s).fv('uHit', seed || steps > 40 ? ZERO : this.struck);
    this.setRot(this.pSim, fm);
    blit(this.ctx.gl, st.write);
    st.swap();
  }
  private setRot(p: Program, fm: Form) {
    const l = p.loc('uRot'), r = fm.rot;
    if (l) this.ctx.gl.uniformMatrix3fv(l, false, [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]]);
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, hear = this.hear;
    hear.update(f);
    this.trail.push(hear, f.dt);
    const rest = f.rest ?? 0;
    // each pitch on its own spring: out fast, a little past, and back
    for (let k = 0, n = Math.max(1, Math.ceil(f.realDt / 0.01)), dt = Math.min(0.1, f.realDt) / n; k < 64; k++) for (let i = 0; i < n; i++) {
      if (i === 0) { let m = 0; for (let j = -3; j <= 3; j++) m += GAUSS[j + 3] * hear.spec[Math.max(0, Math.min(63, k + j))]; this.goal[k] = Math.min(1.2, m * 1.25); }
      this.vel[k] += ((this.goal[k] - this.pos[k]) * 210 - this.vel[k] * 13) * dt;
      this.pos[k] += this.vel[k] * dt;
    }
    // only what stands out from everything else struck at the same time
    let mean = 0; for (let k = 0; k < 64; k++) mean += hear.hit[k] / 64;
    for (let k = 0; k < 64; k++) this.struck[k] = Math.max(0, hear.hit[k] - mean * 0.75) * 1.15 * (1 - rest);
    this.reach = 0.75 * (P.push ?? 0.5);
    const k = Math.round(P.form ?? 0), fm = FORMS[k] ?? FORMS[0];
    const flow = (hear.travel - this.last) * (0.35 + 1.3 * (P.flow ?? 0.5)) * f.motion;
    this.last = hear.travel;
    this.turn += f.dt * f.motion * (0.035 + 0.045 * hear.energy);
    this.morph = Math.max(-1, Math.min(1, (P.shape ?? 0) * 0.7 + 0.35 * Math.sin(f.time * 0.21 + 1)));
    gl.disable(gl.BLEND);
    if (k !== this.form) {
      this.form = k;
      this.sim(fm, k, 1, fm.h, 0, true);
      for (let i = 0; i < fm.warm / 60; i++) this.sim(fm, k, 60 + (i % 3) * 7, fm.h * 0.9, 0, false);
      this.settle = fm.warm ? 60 : 0;
      this.acc!.clear();
    }
    // the points keep mixing along the strands while the picture fades in
    if (this.settle > 0) { this.settle--; this.sim(fm, k, 60 + this.settle, fm.h * 0.9, 0, false); }
    const raw = flow * fm.rate, steps = Math.max(1, Math.min(12, Math.ceil(raw / fm.h)));
    this.sim(fm, k, steps, raw / steps, Math.exp(-f.dt / (0.35 + 2.6 * (P.echo ?? 0.5))), false);

    // camera
    const asp = f.aspect, portrait = Math.min(1, asp * 0.92);
    const yaw = (fm.sway ? (fm.yaw ?? 0) + fm.sway * Math.sin(this.turn * 3) : this.turn * 3 * (fm.spin ?? 1)) + f.orbit.yaw, pitch = Math.max(-1.3, Math.min(1.3, (0.1 + (P.tilt ?? 0.3) * 1.2) * (fm.tilt ?? 1) + f.orbit.pitch));
    const dist = 4.6 / Math.pow(portrait, 0.8) / ((0.72 + 0.95 * (P.zoom ?? 0.35)) * (f.orbit.zoom ?? 1));
    const eye = orbitEye([0, 0, 0], dist, yaw, pitch), fov = 0.62;
    const vp = mul(perspective(fov, asp, 0.05, 30), lookAt(eye, [0, 0, 0]));
    const pxH = this.h / (2 * Math.tan(fov / 2));

    // memory, then this frame's points on top
    const tau = 0.05 + 0.3 * (P.silk ?? 0.5), keep = Math.exp(-f.realDt / tau), acc = this.acc!;
    this.pFade.use().tex('uSrc', acc.read.tex).f('uK', keep);
    blit(gl, acc.write);
    const n = this.side * this.side, pal = this.pal, dpx = this.h / 1000;
    const p = this.pPts.use().tex('uState', this.state!.read.tex).tex('uPrev', this.state!.write.tex).f('uRand', Math.random() * 100).i('uW', this.side).i('uForm', k)
      .v3('uC', fm.c).f('uS', fm.s).fv('uSpec', this.pos).f('uPush', 0.62 * (P.push ?? 0.5))
      .f('uSize', Math.max(2, 2.1 * dpx)).f('uDof', P.focus ?? 0.35).f('uFocus', dist - 0.15).f('uMaxPt', 26 * dpx)
      .f('uGain', (1 - keep) * this.w * this.h / n * 1.0 / Math.pow(dist / 4.6, -2) * fm.pow).f('uPxH', pxH)
      .v3('uLow', pal[1]).v3('uMid', pal[2]).v3('uHigh', pal[3]).v3('uSpark', pal[4]);
    this.setRot(p, fm); setM4(gl, p.loc('uVP'), vp);
    gl.bindVertexArray(this.vao); blendAdd(gl);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.bindVertexArray(null); blendOff(gl);
    acc.swap();

    this.pTone.use().tex('uSrc', acc.read.tex).v3('uBg', pal[0]).v3('uLow', pal[1]).v3('uHigh', pal[3]).f('uAspect', asp).f('uExpo', (0.6 + 0.9 * (P.glow ?? 0.5)) * (1 - 0.15 * rest) * (1 - this.settle / 60) ** 2);
    blit(gl, out);
  }
  private pal = palettes[0].colors.map(lin);
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }
  dispose() { this.state?.dispose(); this.acc?.dispose(); this.trail.dispose(); this.ctx.gl.deleteVertexArray(this.vao); }
}
const GAUSS = [0.03, 0.1, 0.22, 0.3, 0.22, 0.1, 0.03];
const ZERO = new Float32Array(64);

export const attractor: ArtworkDef = {
  id: 'attractor',
  name: 'Attractor',
  collection: 'Flow',
  blurb: 'Hundreds of thousands of points of light follow a chaotic flow that never repeats. Bass lives at the bottom and treble at the top: a struck note lights its strand, and the flow carries the light away.',
  palettes,
  roles: ['Background', 'Low notes', 'Middle', 'High notes', 'Struck light'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'Which attractor', min: 0, max: 5, step: 1, default: 2, hidden: true },
    { id: 'flow', label: 'Flow', hint: 'How fast the points travel', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'push', label: 'Reach', hint: 'How far a loud pitch pushes its strands outward', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'echo', label: 'Echo', hint: 'How long a struck note keeps glowing as it travels', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'shape', label: 'Shape', hint: 'Bends the flow into a slightly different figure', min: -1, max: 1, step: 0.01, default: 0 },
    { id: 'silk', label: 'Silk', hint: 'From separate points to smooth threads', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further away', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look from the side or from above', min: 0, max: 1, step: 0.01, default: 0.2, group: 'camera' },
    { id: 'focus', label: 'Lens blur', hint: 'Softens what is nearer or further than the middle', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1.02 },
  ambientFps: 30,
  create: (ctx) => new Attractor(ctx),
  draggable: true,
  drift: 0.4,
  variants: [
    { name: 'Globe', params: { form: 2 }, palette: 'dusk' },
    { name: 'Whirl', params: { form: 1 }, palette: 'lagoon' },
    { name: 'Trefoil', params: { form: 3 }, palette: 'rose' },
    { name: 'Smoke ring', params: { form: 4 }, palette: 'smoke' },
    { name: 'Linked rings', params: { form: 0 }, palette: 'iris' },
    { name: 'Silk', params: { form: 5 }, palette: 'dusk' },
  ],
};
