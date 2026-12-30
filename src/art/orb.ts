// Orb — sculptures of fine light, turning slowly in the dark. The bass sits
// at the south pole and the treble at the north, unless the form says
// otherwise. A struck note lights its own part of the wire, pushes it outward
// and sends a swell through its neighbours.
//
// Every form is a GLSL function (where does curve c run at u?), so each
// sculpture is one draw call and perfectly smooth at any size.

import { PRELUDE, Target, type Program } from '../gl/core';
import type { ArtContext, ArtworkDef, Frame, Palette } from './types';
import { FlowArt, type Warp } from './lib/flow';
import { Hear } from './lib/hear';
import { Echo } from './lib/echo';
import { WIRE_FRAG, Wires, turn, wireVert } from './lib/wires';

const palettes: Palette[] = [
  // background, south (bass), north (treble)
  { id: 'orchid', name: 'Orchid', colors: ['#09060b', '#c77dff', '#ffd6f0'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0a0708', '#ff8a5c', '#ffe7c2'], dark: true },
  { id: 'glacier', name: 'Glacier', colors: ['#04070b', '#58a6ff', '#e9f6ff'], dark: true },
  { id: 'gold', name: 'Gold', colors: ['#080705', '#c9a24a', '#fff4d1'], dark: true },
  { id: 'lagoon', name: 'Lagoon', colors: ['#03090b', '#2fb8a6', '#ffd9b0'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#0b0810', '#6f7dff', '#ffb08a'], dark: true },
];

// What all forms share. Pitch v is 0 (lowest) to 1 (highest).
const COMMON = `
uniform vec3 uLo, uHi;
uniform float uAmt, uCalm;
const float PI = 3.14159265;
float tri(float x) { return abs(fract(x) * 2.0 - 1.0); }          // 1 0 1, no jump
// a swell that leaves each struck pitch and runs to both sides
float swell(float v) {
  float s = 0.0;
  for (int i = 0; i < 10 + uZero_; i++) {
    float w = (float(i) + 0.5) / 10.0, d = abs(v - w);
    s += trail(w, 0.04 + d * 2.2).y * exp(-d * 4.0) * smoothstep(0.0, 0.05, d + 0.03);
  }
  return min(s, 1.6);
}
float near(float z) { return 0.5 + 0.5 * clamp(z / 1.05, -1.0, 1.0); }
vec3 tone(float v, float hot) { return mix(mix(uLo, uHi, v), vec3(1.0, 0.97, 0.94), clamp(hot, 0.0, 1.0) * 0.28); }
`;

interface Form { name: string; seg: number; count: number; width: number; glow: number; gain: number; size?: number; glsl: string }

const FORMS: Form[] = [
  { // latitude rings and faint meridians, inside a halo whose rings carry the last second of music outward
    name: 'Globe', seg: 200, count: 34 + 16 + 5, width: 0.8, glow: 0.32, gain: 1, glsl: `
float swellAt(float v, float a) {
  vec2 m = trail(v, 0.02 + 0.22 * tri(a / (2.0 * PI)));
  return m.x * (0.6 + 0.4 * sin(a * 4.0 + v * 9.0 + uTime * 0.9)) * 0.19 + swell(v) * 0.07;
}
vec3 ball(float v, float a) {
  float lat = (v - 0.5) * PI * 0.94;
  float r = 1.0 + uAmt * swellAt(v, a) * cos(lat);
  return vec3(cos(lat) * cos(a), sin(lat), cos(lat) * sin(a)) * r;
}
vec3 curve(float c, float u) {
  if (c < 34.0) return ball((c + 0.5) / 34.0, u * 2.0 * PI);
  if (c < 50.0) return ball(0.015 + 0.97 * u, (c - 34.0) / 16.0 * 2.0 * PI);
  float k = c - 50.0, a = u * 2.0 * PI, v = 1.0 - tri(u);
  float m = trail(v, k * 0.11).x;
  float r = 1.36 + k * 0.045, y = uAmt * m * 0.13 * (1.0 - k * 0.12);
  return vec3(cos(a) * r, sin(a) * 0.22 * r + y, sin(a) * r * 0.975);
}
vec4 ink(float c, float u, vec3 p, float z) {
  float n = near(z), depth = 0.1 + 0.9 * n * n;
  if (c < 34.0) {
    float v = (c + 0.5) / 34.0;
    vec2 m = trail(v, 0.03 + 0.4 * tri(u + 0.25));
    return vec4(tone(v, m.y) * depth * (0.24 + 0.65 * m.x + 0.8 * m.y), 0.8 + 0.6 * m.y);
  }
  if (c < 50.0) return vec4(mix(uLo, uHi, u) * depth * (0.05 + 0.1 * trail(u, 0.05).x) * smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.88, u), 0.6);
  float k = c - 50.0, v = 1.0 - tri(u);
  vec2 m = trail(v, k * 0.11);
  return vec4(tone(v, m.y) * (0.25 + 0.75 * n) * (0.2 + 0.7 * m.x + 0.5 * m.y) * (1.0 - k / 6.0), 0.8 + 0.5 * m.x);
}` },
  { // three gimbals of close hoops, turning against each other: bass inside, treble outside
    name: 'Gyroscope', seg: 220, count: 33, width: 0.95, glow: 0.3, gain: 1, glsl: `
uniform vec4 uSpin;
mat3 rx(float a) { float c = cos(a), s = sin(a); return mat3(1, 0, 0, 0, c, s, 0, -s, c); }
mat3 ry(float a) { float c = cos(a), s = sin(a); return mat3(c, 0, -s, 0, 1, 0, s, 0, c); }
mat3 rz(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0, -s, c, 0, 0, 0, 1); }
float pitchOf(float c) { return (c + 0.5) / 33.0; }
vec3 curve(float c, float u) {
  float g = floor(c / 11.0), i = c - g * 11.0, e = (i - 5.0) / 5.0, a = u * 2.0 * PI;
  float v = pitchOf(c);
  vec2 m = trail(v, 0.02 + 0.3 * tri(u + 0.25));
  float R = g < 0.5 ? 0.46 : g < 1.5 ? 0.82 : 1.2;
  float lat = e * (0.3 - 0.03 * g);
  float r = R * (1.0 + uAmt * (0.2 * m.x * (0.6 + 0.4 * sin(a * 3.0 + uTime * 0.7 + c)) + 0.1 * m.y));
  vec3 p = vec3(cos(a) * cos(lat), sin(lat) * (1.0 + 0.5 * uAmt * m.x), sin(a) * cos(lat)) * r;
  if (g < 0.5) return ry(uSpin.x) * rx(1.1) * p;
  if (g < 1.5) return rz(0.5 + uSpin.y) * rx(uSpin.w) * p;
  return ry(-uSpin.z) * rx(1.5708 + 0.35 * sin(uSpin.z * 0.7)) * p;
}
vec4 ink(float c, float u, vec3 p, float z) {
  float n = near(z), v = pitchOf(c), i = mod(c, 11.0), e = abs(i - 5.0) / 5.0;
  vec2 m = trail(v, 0.02 + 0.45 * tri(u + 0.25));
  float rail = smoothstep(0.75, 1.0, e);   // the outer hoops of each gimbal are its frame
  return vec4(tone(v, m.y) * (0.12 + 0.88 * n * n) * (0.16 + 0.3 * rail + 0.95 * m.x + 1.0 * m.y), 0.75 + 0.35 * rail + 0.8 * m.y);
}` },
  { // one wire wound from pole to pole, and a finer one wound the other way inside it
    name: 'Spiral', seg: 3600, count: 2, width: 1.25, glow: 0.34, gain: 1, glsl: `
const float TURNS = 15.0;
vec3 curve(float c, float u) {
  float lat = (u - 0.5) * PI * 0.95, turns = c < 0.5 ? TURNS : -9.0, a = u * 2.0 * PI * turns + c * PI;
  vec2 m = trail(u, 0.02);
  float r = 1.0 + uAmt * (0.22 * m.x * (0.65 + 0.35 * sin(a * 4.0 + u * 20.0 + uTime * 0.9) * cos(lat)) + 0.08 * swell(u)) * cos(lat);
  if (c > 0.5) r = 0.8 - 0.12 * uAmt * m.x;
  return vec3(cos(lat) * cos(a), sin(lat), cos(lat) * sin(a)) * r;
}
vec4 ink(float c, float u, vec3 p, float z) {
  float n = near(z), end = smoothstep(0.0, 0.012, u) * smoothstep(1.0, 0.988, u);
  float a = u * TURNS;
  // the light of a struck note runs around its coil
  vec2 m = trail(u, 0.02 + 0.5 * tri(a + 0.25));
  if (c > 0.5) return vec4(mix(uLo, uHi, 0.15) * (0.1 + 0.9 * n) * (0.2 + 0.55 * m.x) * end, 0.5);
  return vec4(tone(u, m.y) * (0.07 + 0.93 * n * n) * (0.3 + 0.75 * m.x + 1.0 * m.y) * end, 0.72 + 0.3 * m.x + 0.65 * m.y);
}` },
  { // hoops threaded on a ring: each swells with its pitch, low at the front and high at the back
    name: 'Torus', seg: 120, count: 120, width: 0.8, glow: 0.28, gain: 1, glsl: `
vec3 curve(float c, float u) {
  float th = (c / 120.0) * 2.0 * PI + 0.0, v = tri(c / 60.0), a = u * 2.0 * PI;
  vec2 m = trail(v, 0.02 + 0.2 * tri(u));
  float r = 0.3 * (0.78 + uAmt * (0.62 * m.x + 0.22 * swell(v)));
  float R = 0.9 + cos(a) * r;
  return vec3(cos(th) * R, sin(a) * r * 1.12, sin(th) * R);
}
vec4 ink(float c, float u, vec3 p, float z) {
  float v = tri(c / 60.0), n = near(z);
  vec2 m = trail(v, 0.03 + 0.35 * tri(u));
  return vec4(tone(v, m.y) * (0.1 + 0.9 * n * n) * (0.16 + 0.5 * m.x + 0.6 * m.y), 0.75 + 0.5 * m.y);
}` },
  { // a globe of fine rings with a skin like water: every note drops in at its own place and rings travel over it
    name: 'Tide', seg: 300, count: 60, width: 0.72, glow: 0.2, gain: 1.05, glsl: `
uniform vec4 uDrop[12];
float skin(vec3 n) {
  float h = 0.0;
  for (int i = 0; i < 12 + uZero_; i++) {
    float d = acos(clamp(dot(n, uDrop[i].xyz), -0.9999, 0.9999)), v = uDrop[i].w, ago = d * 0.72;
    float crest = trail(v, ago).y - 0.75 * trail(v, ago + 0.16).y;
    h += crest * exp(-d * 1.05) * smoothstep(0.0, 0.3, d) + trail(v, 0.0).x * 0.55 * exp(-d * d * 26.0);
  }
  return clamp(h, -0.9, 1.5);
}
vec3 dir(float c, float u) {
  float lat = ((c + 0.5) / 60.0 - 0.5) * PI * 0.99, a = u * 2.0 * PI;
  return vec3(cos(lat) * cos(a), sin(lat), cos(lat) * sin(a));
}
vec3 curve(float c, float u) { vec3 n = dir(c, u); return n * (1.0 + 0.26 * uAmt * skin(n)); }
vec4 ink(float c, float u, vec3 p, float z) {
  vec3 n = dir(c, u);
  float h = length(p) - 1.0, face = (uTurn * n).z;
  float vis = smoothstep(-0.12, 0.3, face);
  float l = clamp(h / 0.26, -1.0, 1.5);
  return vec4(tone(clamp((c + 0.5) / 60.0, 0.0, 1.0), l * 0.8) * (0.025 + vis * (0.17 + 1.0 * max(l, 0.0) + 0.1 * min(l, 0.0))), 0.8 + 0.5 * max(l, 0.0));
}` },
  { // strings from pole to pole, one per pitch, low to high and back around it: a struck string swings
    name: 'Lantern', seg: 90, count: 96 * 5, width: 0.7, glow: 0.24, gain: 1, glsl: `
vec3 curve(float c, float u) {
  float s = floor(c / 5.0), k = c - s * 5.0 - 2.0, th = s / 96.0 * 2.0 * PI, v = tri(s / 32.0);
  float lat = (u - 0.5) * PI;
  vec2 m = trail(v, 0.015);
  float bow = sin(u * PI);
  // the five threads of a string lie on each other at rest and fan out over the width of its swing
  float swing = m.y * (sin(u * PI) + 0.35 * sin(u * 3.0 * PI + uTime * 2.0));
  float r = cos(lat) * (0.86 + 0.3 * uAmt * m.x * bow) + bow * uAmt * swing * (0.05 + 0.07 * k);
  float a = th + 0.35 * sin(lat) + 0.012 * k * bow * m.y;
  return vec3(cos(a) * r, sin(lat) * 1.12, sin(a) * r);
}
vec4 ink(float c, float u, vec3 p, float z) {
  float s = floor(c / 5.0), k = c - s * 5.0 - 2.0, v = tri(s / 32.0), n = near(z);
  vec2 m = trail(v, abs(u - 0.5) * 0.9);
  float edge = k == 2.0 || k == -2.0 ? 0.55 : 0.36;
  return vec4(tone(v, m.y * 0.8) * (0.08 + 0.92 * n * n) * (0.07 + 0.26 * m.x + 0.7 * m.y * edge) * (0.35 + 0.65 * sin(u * PI)), 0.75 + 0.4 * m.y);
}` },
  { // a trefoil knot of parallel threads: the music enters at one point and runs through the whole knot
    name: 'Knot', seg: 640, count: 30, width: 0.72, glow: 0.22, gain: 1, size: 1.0, glsl: `
vec3 knot(float t) { return vec3(sin(t) + 2.0 * sin(2.0 * t), cos(t) - 2.0 * cos(2.0 * t), -1.35 * sin(3.0 * t)) * 0.36; }
vec3 curve(float c, float u) {
  float t = u * 2.0 * PI;
  vec3 p = knot(t), T = normalize(knot(t + 0.01) - knot(t - 0.01));
  vec3 out_ = normalize(p - T * dot(p, T) + vec3(1e-4)), B = cross(T, out_);
  float a = c / 30.0 * 2.0 * PI + t * 2.0, v = tri(c / 30.0), ago = (1.0 - tri(u + 0.5)) * 2.6;
  vec2 m = trail(v, ago);
  float r = 0.13 + uAmt * (0.13 * m.x + 0.07 * m.y);
  return p + (cos(a) * out_ + sin(a) * B) * r;
}
vec4 ink(float c, float u, vec3 p, float z) {
  float v = tri(c / 30.0), ago = (1.0 - tri(u + 0.5)) * 2.6, n = 0.2 + 0.8 * near(z * 1.2);
  vec2 m = trail(v, ago);
  return vec4(tone(v, m.y) * (0.08 + 0.92 * n * n) * (0.15 + 0.55 * m.x + 0.7 * m.y), 0.75 + 0.55 * m.y);
}` },
  { // hundreds of filaments with a seed of light at the tip, wound like a sunflower from the low pole to the high one
    name: 'Dandelion', seg: 40, count: 1100, width: 0.6, glow: 0.2, gain: 1, glsl: `
vec3 curve(float c, float u) {
  float v = (c + 0.5) / 1100.0, y = v * 2.0 - 1.0, q = sqrt(max(1.0 - y * y, 0.0)), a = c * 2.39996323;
  vec3 n = vec3(cos(a) * q, y, sin(a) * q);
  vec2 m = trail(v, 0.02 + 0.12 * tri(a / (2.0 * PI)));
  float len = 0.8 + uAmt * (0.42 * m.x + 0.14 * m.y + 0.05 * swell(v)) + 0.03 * sin(c * 7.1);
  vec3 sway = vec3(sin(uTime * 0.5 + y * 3.0), 0.0, cos(uTime * 0.43 + y * 2.0)) * 0.05;
  u = 1.0 - (1.0 - u) * (1.0 - u) * (1.0 - u);   // most steps near the seed, so it is round
  return n * mix(0.2, len, u) + sway * u * u;
}
vec4 ink(float c, float u, vec3 p, float z) {
  float v = (c + 0.5) / 1100.0, n = near(z);
  u = 1.0 - (1.0 - u) * (1.0 - u) * (1.0 - u);
  vec2 m = trail(v, 0.02 + 0.3 * (1.0 - u));
  float b = (u - 0.93) / 0.07, tip = sqrt(max(1.0 - b * b, 0.0));
  return vec4(tone(v, m.y) * (0.06 + 0.94 * n * n) * (0.02 + 0.08 * u * u + 0.16 * (m.x + m.y) * u * u + step(0.001, tip) * (0.2 + 0.7 * m.x + 0.8 * m.y)) * smoothstep(0.0, 0.3, u), tip > 0.0 ? 0.3 + tip * (1.8 + 1.5 * m.y) : 0.6);
}` },
];

const COPY = PRELUDE + `uniform sampler2D uSrc; void main() { fragColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;
const DROPS = 12;

class Orb extends FlowArt {
  private hear = new Hear(0.3, 0.5);
  private echo: Echo;
  private wires: Wires;
  private prog: Program[];
  private yaw = 0;
  private spin = new Float32Array(4);
  private m = new Float32Array(9);
  private drops = new Float32Array(DROPS * 4);
  private form = 2;
  private layer: Target | null = null;
  private pCopy: Program;
  constructor(ctx: ArtContext) {
    super(ctx, 'orb', palettes[0], 64);
    this.echo = new Echo(ctx.gl, 256);
    this.wires = new Wires(ctx.gl);
    this.pCopy = ctx.program('orb.copy', COPY);
    this.prog = FORMS.map((k) => ctx.program('orb.' + k.name, WIRE_FRAG, wireVert(COMMON + k.glsl)));
    // where each pitch falls on the Tide: spread evenly over the ball, low notes south, high notes north
    for (let i = 0; i < DROPS; i++) {
      const v = (i + 0.5) / DROPS, y = (v * 2 - 1) * 0.86, q = Math.sqrt(1 - y * y), a = i * 2.39996;
      this.drops.set([Math.cos(a) * q, y, Math.sin(a) * q, v], i * 4);
    }
  }
  resize(w: number, h: number, pxPerCss: number) {
    if (w !== this.w || h !== this.h) { this.layer?.dispose(); this.layer = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT); }
    super.resize(w, h, pxPerCss);
  }
  private keep(f: Frame) { return 0.0003 + 0.008 * (f.params.trail ?? 0.4); }
  protected warp(f: Frame): Warp {
    return { zoom: 1.015, rot: 0.018, dx: 0, dy: 0, flow: 0.004, flowScale: 2, keep: this.keep(f), soften: 0.12, glow: 0.2, haze: 7 };
  }
  protected draw(f: Frame) {
    const h = this.hear;
    h.update(f);
    this.echo.push(h, f);
    this.form = Math.max(0, Math.min(FORMS.length - 1, Math.round(f.params.form ?? 2)));
    const F = FORMS[this.form];
    this.yaw += f.dt * (0.13 + 0.3 * h.energy) * f.motion;
    const e = f.dt * (0.35 + 0.9 * h.energy) * f.motion;
    this.spin[0] += e * 0.55; this.spin[1] = 0.35 * Math.sin(this.t * 0.21); this.spin[2] += e * 0.3; this.spin[3] += e * 0.42;
    // the knot shows its face and sways; the others turn all the way round
    const face = this.form === 6;
    turn((face ? 0.55 * Math.sin(this.yaw * 0.7) : this.yaw) + f.orbit.yaw, (face ? 0.12 : 0.36) + 0.12 * Math.sin(this.t * 0.12) + f.orbit.pitch, this.m);
    const lo = this.col(1), hi = this.col(2);
    // on a narrow screen the sculpture still fits
    const fit = Math.min(1, this.aspect / (this.form === 0 ? 1.12 : 0.92));
    const size = 0.3 * (F.size ?? 1) * (f.params.size ?? 1) * (f.orbit.zoom ?? 1) * fit;
    const px = Math.max(1, this.h / 1000);
    const p = this.echo.bind(this.prog[this.form].use())
      .f('uAspect', this.aspect).f('uPx', this.px).f('uSize', size).f('uCentre', this.aspect / 2, 0.5)
      .f('uWidth', F.width * px * (0.5 + (f.params.line ?? 0.5))).f('uHalo', 5).f('uGlow', F.glow).f('uTime', this.t)
      .f('uAmt', (0.35 + 0.65 * f.shared.lively * 2) * (0.35 + 1.3 * (f.params.reach ?? 0.5)))
      .f('uAdd', F.gain * 1.05).v3('uLo', lo).v3('uHi', hi).v4('uSpin', this.spin);
    const gl = this.ctx.gl, um = p.loc('uTurn'), ud = p.loc('uDrop[0]');
    if (um) gl.uniformMatrix3fv(um, false, this.m);
    if (ud) gl.uniform4fv(ud, this.drops);
    // the wires are drawn on their own sheet and laid over their echo, brightest wins:
    // so the light is the same at every frame rate and a slow frame never flickers
    this.layer!.clear();
    this.wires.draw(p, F.seg, F.count);
    this.fb.read.bind();
    gl.blendEquation(gl.MAX);
    this.pCopy.use().tex('uSrc', this.layer!.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendEquation(gl.FUNC_ADD);
  }
  dispose() { super.dispose(); this.layer?.dispose(); this.echo.dispose(); this.wires.dispose(); }
}

export const orb: ArtworkDef = {
  id: 'orb',
  name: 'Orb',
  collection: 'Form',
  blurb: 'A sculpture of fine light, turning in the dark. Low notes live at the bottom and high notes at the top, and each one lights and bends its own part of the wire.',
  palettes,
  roles: ['Background', 'South (bass)', 'North (treble)'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Form', hint: 'The shape of the sculpture', min: 0, max: FORMS.length - 1, step: 1, default: 2, hidden: true, format: (v) => FORMS[Math.round(v)]?.name ?? '' },
    { id: 'reach', label: 'Reach', hint: 'How far a note pushes the wire outward', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'line', label: 'Line', hint: 'From hair fine to bold', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'trail', label: 'Trail', hint: 'How long its light lingers', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'size', label: 'Zoom', hint: 'Closer or further away', min: 0.55, max: 1.45, step: 0.01, default: 1, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.1, vignette: 0.22, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Orb(ctx),
  drift: 0.55,
  draggable: true,
  variants: [
    { name: 'Spiral Shell', params: { form: 2, size: 0.95, trail: 0.5 }, palette: 'orchid' },
    { name: 'Classic Globe', params: { form: 0, size: 1.0, trail: 0.4 }, palette: 'ember' },
    { name: 'Tide', params: { form: 4, size: 1.1, trail: 0.2 }, palette: 'dusk' },
    { name: 'Lantern', params: { form: 5, size: 1.05, trail: 0.4 }, palette: 'lagoon' },
    { name: 'Gyroscope', params: { form: 1, size: 1.0, trail: 0.4 }, palette: 'glacier' },
    { name: 'Harmonic Torus', params: { form: 3, size: 1.05, trail: 0.5 }, palette: 'gold' },
    { name: 'Knot', params: { form: 6, size: 1.0, trail: 0.4 }, palette: 'dusk' },
    { name: 'Dandelion', params: { form: 7, size: 1.05, trail: 0.3 }, palette: 'gold' },
  ],
};
