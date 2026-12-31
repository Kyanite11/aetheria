// Hot air and sparks, for Embers.
//
// `Air` is a small fluid simulation of heat and smoke: the music feeds a row of
// burners, the heat rises, curls and cools, and flames are simply where it is
// still hot. `Sparks` are thousands of glowing particles flying in that same
// air. They live in textures and move on the graphics card; each remembers
// where it has been, so it can be drawn as one smooth curved streak of light.

import { PRELUDE, PingPong, Target, blit, type GL, type Program } from '../../gl/core';
import type { ArtContext } from '../types';
import { TRAIL_GLSL, type Trail } from './hear';

/** Where a pitch sits along the burners: uPitch = (x of the lowest, x of the highest) in frame heights, or a ring (x goes once around). */
export const PITCH_GLSL = `
uniform vec2 uPitch;
uniform float uRing;
float pitchAt(float x) {
  if (uRing > 0.0) return 1.0 - abs(fract(x / uRing) * 2.0 - 1.0);
  return (x - uPitch.x) / (uPitch.y - uPitch.x);
}
`;

const FORCE = PRELUDE + TRAIL_GLSL + PITCH_GLSL + `
uniform sampler2D uVel, uHeat;
uniform vec2 uCell;          // one grid cell, uv
uniform float uW, uDt, uTime, uRise, uStir, uSwirl, uBase, uFuel, uLively, uUpright;
float curlAt(vec2 p) {
  return textureLod(uVel, p + vec2(uCell.x, 0.0), 0.0).y - textureLod(uVel, p - vec2(uCell.x, 0.0), 0.0).y
       - textureLod(uVel, p + vec2(0.0, uCell.y), 0.0).x + textureLod(uVel, p - vec2(0.0, uCell.y), 0.0).x;
}
void main() {
  vec2 v = textureLod(uVel, vUv, 0.0).xy;
  vec2 p = vUv - v * uDt * vec2(1.0 / uW, 1.0);
  v = textureLod(uVel, p, 0.0).xy;
  // keep the small curls alive
  float c = curlAt(vUv);
  vec2 g = vec2(abs(curlAt(vUv + vec2(uCell.x, 0.0))) - abs(curlAt(vUv - vec2(uCell.x, 0.0))),
                abs(curlAt(vUv + vec2(0.0, uCell.y))) - abs(curlAt(vUv - vec2(0.0, uCell.y))));
  g /= length(g) + 1e-4;
  v += vec2(g.y, -g.x) * c * uDt * 7.0 * uStir;
  vec2 h = textureLod(uHeat, vUv, 0.0).xy;
  vec2 w = vec2(vUv.x * uW, vUv.y);
  vec2 q = uRing > 0.0 ? vec2(cos(w.x / uRing * 6.28318), sin(w.x / uRing * 6.28318)) * uRing * 0.16 * 9.0 + vec2(w.y * 3.0, -uTime * 0.9) : w * 9.0 + vec2(0.0, -uTime * 1.3);
  v.x += (vnoise(q) - 0.5) * uDt * (2.2 * min(h.x, 1.0) + 0.16) * 3.0 * uStir;
  v.y += (uRise * min(h.x, 1.2) + 0.12 * h.y) * uDt;
  v.x += uSwirl * uDt * min(h.x, 1.0);
  // a struck note is a puff of hot air from its own place
  float pt = pitchAt(w.x);
  vec2 m = trail(pt, 0.0);
  float at = exp(-pow((w.y - uBase) / 0.05, 2.0)) * smoothstep(-0.03, 0.02, pt) * smoothstep(1.03, 0.98, pt);
  v.y += at * m.y * uDt * 5.0 * uLively * uFuel;
  v *= exp(-uDt * 0.35);
  // a fire stands up straight unless the wind takes it
  v.x *= exp(-uDt * uUpright);
  // the air calms at the walls of the box (except around a ring, which has none)
  if (uRing <= 0.0) v *= smoothstep(-0.01, 0.05, vUv.x) * smoothstep(1.01, 0.95, vUv.x);
  v.y *= smoothstep(0.0, 0.03, vUv.y);
  float s = length(v);
  v *= min(1.0, 2.4 / max(s, 1e-3));
  if (any(isnan(v)) || any(isinf(v))) v = vec2(0.0);
  fragColor = vec4(v, 0.0, 1.0);
}`;
const DIV = PRELUDE + `
uniform sampler2D uVel;
uniform vec2 uCell;
void main() {
  float l = textureLod(uVel, vUv - vec2(uCell.x, 0.0), 0.0).x, r = textureLod(uVel, vUv + vec2(uCell.x, 0.0), 0.0).x;
  float b = textureLod(uVel, vUv - vec2(0.0, uCell.y), 0.0).y, t = textureLod(uVel, vUv + vec2(0.0, uCell.y), 0.0).y;
  fragColor = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
}`;
const PRESS = PRELUDE + `
uniform sampler2D uP, uDiv;
uniform vec2 uCell;
void main() {
  float l = textureLod(uP, vUv - vec2(uCell.x, 0.0), 0.0).x, r = textureLod(uP, vUv + vec2(uCell.x, 0.0), 0.0).x;
  float b = textureLod(uP, vUv - vec2(0.0, uCell.y), 0.0).x, t = textureLod(uP, vUv + vec2(0.0, uCell.y), 0.0).x;
  if (vUv.y > 1.0 - uCell.y) t = 0.0;
  fragColor = vec4((l + r + b + t - textureLod(uDiv, vUv, 0.0).x) * 0.25, 0.0, 0.0, 1.0);
}`;
const GRAD = PRELUDE + `
uniform sampler2D uP, uVel;
uniform vec2 uCell;
void main() {
  float l = textureLod(uP, vUv - vec2(uCell.x, 0.0), 0.0).x, r = textureLod(uP, vUv + vec2(uCell.x, 0.0), 0.0).x;
  float b = textureLod(uP, vUv - vec2(0.0, uCell.y), 0.0).x, t = textureLod(uP, vUv + vec2(0.0, uCell.y), 0.0).x;
  fragColor = vec4(textureLod(uVel, vUv, 0.0).xy - 0.5 * vec2(r - l, t - b), 0.0, 1.0);
}`;
// heat (r) and smoke (g), at a finer resolution than the wind
const HEAT = PRELUDE + TRAIL_GLSL + PITCH_GLSL + `
uniform sampler2D uVel, uHeat;
uniform vec2 uTexel;
uniform float uW, uDt, uTime, uCool, uBase, uDepth, uFuel, uIdle, uSmoke, uLively, uHeart, uRagged;
// a sharper filter than bilinear, so tongues of flame keep their edges as they travel
vec4 sharp(vec2 uv) {
  vec2 x = uv / uTexel - 0.5, i = floor(x), f = x - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
  vec2 a = (i - 0.5) * uTexel, b = (i + 0.5 + w2 / w12) * uTexel, d = (i + 2.5) * uTexel;
  vec4 s = textureLod(uHeat, vec2(b.x, a.y), 0.0) * w12.x * w0.y + textureLod(uHeat, vec2(a.x, b.y), 0.0) * w0.x * w12.y
         + textureLod(uHeat, b, 0.0) * w12.x * w12.y + textureLod(uHeat, vec2(d.x, b.y), 0.0) * w3.x * w12.y
         + textureLod(uHeat, vec2(b.x, d.y), 0.0) * w12.x * w3.y;
  return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}
void main() {
  vec2 v = textureLod(uVel, vUv, 0.0).xy;
  vec2 mid = vUv - v * uDt * 0.5 * vec2(1.0 / uW, 1.0);
  v = textureLod(uVel, mid, 0.0).xy;
  vec4 h = max(sharp(vUv - v * uDt * vec2(1.0 / uW, 1.0)), vec4(0.0));
  h.x = max(0.0, h.x - uDt * uCool * (0.55 + 0.45 * min(h.x, 1.0)));
  h.y *= exp(-uDt * 0.75);
  vec2 w = vec2(vUv.x * uW, vUv.y);
  float pt = pitchAt(w.x);
  vec2 m = trail(pt, 0.0);
  float ends = smoothstep(-0.02, 0.03, pt) * smoothstep(1.02, 0.97, pt);
  vec2 q = uRing > 0.0 ? vec2(cos(w.x / uRing * 6.28318), sin(w.x / uRing * 6.28318)) * uRing * 0.16 : vec2(w.x, 0.0);
  float n = vnoise(q * 26.0 + vec2(0.0, uTime * 1.7)) * 0.6 + vnoise(q * 11.0 + vec2(7.0, uTime * 0.8)) * 0.4;
  // a campfire burns hottest in its heart
  float heart = mix(1.0, exp(-pow((pt - 0.5) * 2.0, 2.0)) * 1.4, uHeart);
  float feed = (uIdle * heart + (0.8 * pow(m.x + 1e-4, 1.4) + 0.6 * m.y) * uLively * mix(1.0, 0.45 + 0.55 * heart, uHeart)) * uFuel * ends * mix(smoothstep(0.1, 0.8, n), 1.0, 0.25);
  // the flames spring up here and there, not from a ruled line
  float y0 = uBase + (vnoise(q * 7.0 + vec2(3.0, uTime * 0.13)) - 0.5) * uRagged;
  float at = smoothstep(y0 - uDepth, y0, w.y) * smoothstep(y0 + uDepth, y0, w.y);
  h.x = max(h.x, min(mix(1.2, 1.06, uHeart), feed) * at);
  h.y += (0.25 + 2.4 * m.y * uLively + 1.2 * m.x * m.x) * uSmoke * ends * at * uDt * (0.4 + n);
  h.xy *= smoothstep(1.0, 0.94, vUv.y);
  if (any(isnan(h)) || any(isinf(h))) h = vec4(0.0);
  fragColor = vec4(min(h.xy, vec2(2.0)), 0.0, 1.0);
}`;

export interface AirLook {
  /** Width of the simulated air in frame heights (its height is 1). */
  w: number;
  /** x of the lowest and highest pitch. */
  pitch: [number, number];
  /** The air wraps around a ring (its length = w). */
  ring: boolean;
  base: number; depth: number; fuel: number; idle: number; smoke: number;
  rise: number; cool: number; stir: number; swirl: number; lively: number;
  /** 0 = burns evenly along its width, 1 = hottest in the middle. */
  heart: number;
  /** How much the foot of the flames wanders up and down. */
  ragged: number;
}

export class Air {
  vel!: PingPong; heat!: PingPong; private prs!: PingPong; private div!: Target;
  private pF: Program; private pD: Program; private pP: Program; private pG: Program; private pH: Program;
  private w = 0; private h = 0;
  constructor(private ctx: ArtContext) {
    this.pF = ctx.program('fire.force', FORCE);
    this.pD = ctx.program('fire.div', DIV);
    this.pP = ctx.program('fire.press', PRESS);
    this.pG = ctx.program('fire.grad', GRAD);
    this.pH = ctx.program('fire.heat', HEAT);
  }
  /** `w` = width of the air in frame heights. Returns true when it was rebuilt (and so is empty). */
  fit(w: number, ring: boolean) {
    const gl = this.ctx.gl, tier = this.ctx.preview ? 0 : this.ctx.tier;
    const sh = [80, 104, 128, 144][tier] ?? 128, sw = Math.max(32, Math.round(sh * w / 8) * 8), k = [2.5, 3, 3.5, 4][tier] ?? 3;
    if (this.vel && sw === this.w && sh === this.h) { this.wrap(ring); return false; }
    this.drop();
    this.w = sw; this.h = sh;
    const fl = this.ctx.caps.floatRT;
    this.vel = new PingPong(gl, sw, sh, fl); this.prs = new PingPong(gl, sw, sh, fl); this.div = new Target(gl, sw, sh, fl);
    this.heat = new PingPong(gl, Math.round(sw * k), Math.round(sh * k), fl);
    this.clear(); this.wrap(ring);
    return true;
  }
  private wrapped = false;
  private wrap(ring: boolean) {
    const gl = this.ctx.gl;
    if (this.wrapped === ring) return;
    this.wrapped = ring;
    for (const t of [this.vel.a, this.vel.b, this.prs.a, this.prs.b, this.heat.a, this.heat.b, this.div]) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, ring ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    }
  }
  clear() { this.vel.clear(); this.prs.clear(); this.heat.clear(); }
  step(dt: number, time: number, trail: Trail, L: AirLook) {
    const gl = this.ctx.gl, cx = 1 / this.w, cy = 1 / this.h, ring = L.ring ? L.w : 0;
    this.pF.use().tex('uVel', this.vel.read.tex).tex('uHeat', this.heat.read.tex).tex('uTrail', trail.tex).f('uTrailHead', ...trail.head)
      .f('uCell', cx, cy).f('uW', L.w).f('uDt', dt).f('uTime', time).f('uRise', L.rise).f('uStir', L.stir).f('uSwirl', L.swirl).f('uUpright', L.heart)
      .f('uBase', L.base).f('uFuel', L.fuel).f('uLively', L.lively).f('uPitch', L.pitch[0], L.pitch[1]).f('uRing', ring);
    blit(gl, this.vel.write); this.vel.swap();
    this.pD.use().tex('uVel', this.vel.read.tex).f('uCell', cx, cy);
    blit(gl, this.div);
    this.pP.use();
    // velocities are in frame heights per second on square cells, so the grid spacing drops out of the projection
    for (let i = 0; i < 16; i++) { this.pP.use().tex('uP', this.prs.read.tex).tex('uDiv', this.div.tex).f('uCell', cx, cy); blit(gl, this.prs.write); this.prs.swap(); }
    this.pG.use().tex('uP', this.prs.read.tex).tex('uVel', this.vel.read.tex).f('uCell', cx, cy);
    blit(gl, this.vel.write); this.vel.swap();
    this.pH.use().tex('uVel', this.vel.read.tex).tex('uHeat', this.heat.read.tex).tex('uTrail', trail.tex).f('uTrailHead', ...trail.head)
      .f('uTexel', 1 / this.heat.w, 1 / this.heat.h).f('uW', L.w).f('uDt', dt).f('uTime', time).f('uCool', L.cool).f('uBase', L.base).f('uDepth', L.depth)
      .f('uFuel', L.fuel).f('uIdle', L.idle).f('uSmoke', L.smoke).f('uLively', L.lively).f('uHeart', L.heart).f('uRagged', L.ragged).f('uPitch', L.pitch[0], L.pitch[1]).f('uRing', ring);
    blit(gl, this.heat.write); this.heat.swap();
  }
  private drop() { for (const t of [this.vel, this.prs, this.heat, this.div]) t?.dispose(); }
  dispose() { this.drop(); }
}

// ---------------------------------------------------------------- sparks

const COLS = 128, PAST = 16;

const MOVE = PRELUDE.replace('out vec4 fragColor;', 'layout(location=0) out vec4 oPos;\nlayout(location=1) out vec4 oVel;') + `
uniform sampler2D uPos, uVelo, uKind, uAir;
uniform float uDt, uTime, uAirW, uAirOn, uTurb, uFloat, uFall, uWind;
uniform vec4 uAxis;    // whirl: x of the axis, turning speed, strength, height of its foot
uniform vec3 uFunnel;  // whirl: radius at the foot, how much it opens, power
uniform vec3 uFloor;   // height, bounce, on
// value noise with its slope
vec4 noised(vec3 x) {
  vec3 i = floor(x), f = x - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  vec4 lo = fract(sin(mod(vec4(n, n + 1.0, n + 57.0, n + 58.0), 6283.0)) * 43758.5453), hi = fract(sin(mod(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0), 6283.0)) * 43758.5453);
  float a = lo.x, b = lo.y, c = lo.z, d = lo.w, e = hi.x, g = hi.y, h = hi.z, k = hi.w;
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = -a + b + c - d + e - g - h + k;
  return vec4(du * vec3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y),
              a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 P = texelFetch(uPos, at, 0), V = texelFetch(uVelo, at, 0), K = texelFetch(uKind, at, 0);
  oPos = P; oVel = V;
  if (P.w >= V.w) return;                      // burnt out
  float mass = K.z, seed = K.w;
  // the crossing slopes of two noises are a flow without sources: smooth eddies that never bunch sparks up
  vec3 q = P.xyz * 2.6 + vec3(0.0, -uTime * 0.22, uTime * 0.05), wind = vec3(0.0);
  float amp = 1.0;
  for (int o = 0; o < 2 + uZero_; o++) {
    wind += cross(noised(q + 11.3).xyz, noised(q * 1.03 + 47.1).xyz) * amp;
    q = q * 2.3 + 5.0; amp *= 0.55;
  }
  wind *= uTurb * 0.36;
  wind.z *= 0.35;
  wind.x += uWind;
  if (uAirOn > 0.5) wind.xy += texture(uAir, vec2(P.x / uAirW, P.y)).xy * 0.9;
  float left = 1.0 - P.w / V.w;
  // light sparks are carried by the air; heavy ones fly on and fall
  float drag = mix(2.6, 0.75, mass);
  vec3 acc = (wind - V.xyz) * drag * mix(1.0, 0.8, mass);
  acc.y += uFloat * (0.25 + 0.75 * left) * (1.0 - mass) - uFall * mass;
  if (uAxis.z > 0.0) {
    vec2 r = vec2(P.x - uAxis.x, P.z);
    float R = max(length(r), 0.004), hgt = max(P.y - uAxis.w, 0.0);
    vec2 out2 = r / R, tan2 = vec2(-out2.y, out2.x);
    float want = (uFunnel.x + uFunnel.y * pow(hgt + 1e-4, uFunnel.z)) * (0.75 + 0.75 * fract(seed * 7.3));
    float spin = uAxis.y / (0.35 + 0.9 * hgt + R);
    vec2 tv = tan2 * spin * R + out2 * (want - R) * 3.2;
    acc.xz += (tv - V.xz) * 6.0 * uAxis.z;
  }
  V.xyz += acc * min(uDt, 0.05);
  P.xyz += V.xyz * uDt;
  if (uFloor.z > 0.5 && P.y < uFloor.x && V.y < 0.0) { P.y = uFloor.x + (uFloor.x - P.y) * uFloor.y; V.y *= -uFloor.y; V.xz *= 0.6; P.w += uDt * 3.0; }
  P.w += uDt;
  oPos = P; oVel = V;
}`;

// shared by both ways of drawing: where a spark is on screen, how out of focus, how hot
const DRAW_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uPos, uVelo, uKind, uPast;
uniform vec4 uCam;      // center x, center y (the vanishing point), aspect, zoom
uniform vec3 uRing2;    // seen from above: length of the ring, its radius, radius per height (0 = seen from the front)
uniform float uPx, uBokeh, uSize, uTime, uFlick, uCooling, uBehind;
float behind(float z) { return mix(1.0, smoothstep(0.16, -0.12, z) * 0.85 + 0.15, uBehind); }
uniform int uCols, uRows;
ivec2 cell() { return ivec2(gl_InstanceID % uCols, gl_InstanceID / uCols); }
// world to screen (frame heights, x from 0 to aspect); z returns the scale at that depth
vec3 project(vec3 p) {
  float s = 1.0 / max(1.0 + p.z, 0.16);
  if (uRing2.x > 0.0) {
    float a = p.x / uRing2.x * 6.2831853 - 1.5707963, r = uRing2.y + p.y * uRing2.z;
    return vec3(uCam.xy + vec2(cos(a), sin(a)) * r * uCam.w, 1.0 + p.y * 0.8);
  }
  return vec3(uCam.xy + (p.xy - uCam.xy) * s * uCam.w, s * uCam.w);
}
vec4 toClip(vec2 p) { return vec4(p.x / uCam.z * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0); }
float focus(float s) { return uBokeh * (s > 1.0 ? min(max(s - 1.22, 0.0) * 0.032, 0.05) : (1.0 - s) * 0.0012); }
float glow(float left, float seed, float age) {
  // cools as it flies, glints a little, and winks out
  float h = pow(max(left, 0.0), uCooling) * smoothstep(0.0, 0.1, left);
  return h * (1.0 - uFlick * (0.5 + 0.5 * sin(uTime * (5.0 + 9.0 * fract(seed * 3.1)) + seed * 40.0)));
}
`;
const RAMP = `
uniform vec3 uHot, uFlame, uDeep;
// the color of something at this heat: 0 dark, then deep red, flame, white-gold
vec3 heatColor(float t) {
  vec3 c = mix(uDeep, uFlame, smoothstep(0.18, 0.55, t));
  return mix(c, uHot, smoothstep(0.55, 1.0, t));
}
`;
export const HEAT_GLSL = RAMP;

// one curved streak per spark, through the places it has been
const STREAK_V = DRAW_HEAD + `
uniform float uAgo[${PAST}];     // how many seconds ago each remembered place was, newest first
uniform int uSlot, uSegs;
uniform float uLong;          // length of the streak in seconds
out vec2 vL; out vec2 vHeat; out float vW;
vec3 past(ivec2 c, int j) { return texelFetch(uPast, ivec2(c.x, c.y + ((uSlot - j + 32) % ${PAST}) * uRows), 0).xyz; }
int last;                     // the oldest place that is this spark's own
vec3 along(ivec2 c, vec3 now, float age, float ago) {
  ago = min(ago, age);
  if (last < 0) return now;
  if (ago <= uAgo[0]) return mix(now, past(c, 0), ago / max(uAgo[0], 1e-4));
  int j = 0;
  for (int i = 1; i <= last; i++) { if (uAgo[i] > ago) break; j = i; }
  if (j >= last) return past(c, last);
  float t = clamp((ago - uAgo[j]) / max(uAgo[j + 1] - uAgo[j], 1e-4), 0.0, 1.0);
  vec3 a = past(c, max(j - 1, 0)), b = past(c, j), d = past(c, j + 1), e = past(c, min(j + 2, last));
  return b + 0.5 * t * (d - a + t * (2.0 * a - 5.0 * b + 4.0 * d - e + t * (3.0 * (b - d) + e - a)));
}
void main() {
  ivec2 c = cell();
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVelo, c, 0), K = texelFetch(uKind, c, 0);
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vL = vec2(0.0); vHeat = vec2(0.0); vW = 1.0;
  float left = 1.0 - P.w / max(V.w, 1e-3);
  if (left <= 0.0 || K.y <= 0.0) return;
  last = -1;
  for (int i = 0; i < ${PAST}; i++) if (uAgo[i] <= P.w - 1e-4) last = i;
  float s0 = project(P.xyz).z, blur = focus(s0);
  if (blur > 0.012) return;                    // far out of focus: only the soft disc
  float u = float(gl_VertexID / 2) / float(uSegs), side = float(gl_VertexID % 2) * 2.0 - 1.0;
  float span = min(uLong, P.w + 0.001);
  vec3 a = project(along(c, P.xyz, P.w, max(u - 0.5 / float(uSegs), 0.0) * span)), b = project(along(c, P.xyz, P.w, min(u + 0.5 / float(uSegs), 1.0) * span)), m = project(along(c, P.xyz, P.w, u * span));
  vec2 d = a.xy - b.xy;
  float l = length(d), whole = length(project(P.xyz).xy - project(along(c, P.xyz, P.w, span)).xy);
  d = l > 1e-6 ? d / l : vec2(0.0, 1.0);
  // a comet: rounded head, long thinning tail
  float w = (K.x * uSize * m.z + blur) * mix(0.3, 1.0, smoothstep(0.0, 0.14, u)) * (1.0 - 0.8 * u), wide = max(w, 0.55 * uPx) + 1.2 * uPx;
  vL = vec2(side * wide / max(w, 0.55 * uPx), u);
  vW = max(w, 0.55 * uPx) / uPx;
  // thinner than a pixel: dimmer instead
  float thin = min(1.0, w / (0.55 * uPx)) * min(1.0, K.x * uSize * m.z / max(w, 1e-5) * 1.6);
  // a streak shows how it glowed a moment ago, so it cools along its length
  vHeat = vec2(glow(left, K.w, P.w), K.y * thin * behind(P.z) * smoothstep(0.0, 0.05, P.w) * smoothstep(1.5, 7.0, whole / max(w, uPx)));
  vec2 pos = m.xy + vec2(-d.y, d.x) * side * wide + (u <= 0.0 ? d * wide * 0.5 : vec2(0.0));
  gl_Position = toClip(pos);
}`;
const STREAK_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vL;\nin vec2 vHeat;\nin float vW;') + RAMP + `
uniform float uTail;
void main() {
  float e = clamp((1.0 - abs(vL.x)) * vW + 0.5, 0.0, 1.0);
  float core = mix(1.0, exp(-vL.x * vL.x * 1.6), smoothstep(1.0, 3.0, vW));
  float fade = pow(max(1.0 - vL.y, 0.0), uTail);
  float h = vHeat.x * (1.0 - 0.45 * vL.y);
  fragColor = vec4(heatColor(h) * (0.18 + 1.5 * h) * e * core * fade * vHeat.y * smoothstep(0.0, 0.06, vHeat.x), 1.0);
}`;
// the glowing head: a soft point in focus, a gentle disc of light when near and out of focus
const HEAD_V = DRAW_HEAD + `
out vec2 vL; out vec3 vG;
uniform float uHalo;
void main() {
  ivec2 c = cell();
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVelo, c, 0), K = texelFetch(uKind, c, 0);
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vL = vec2(0.0); vG = vec3(0.0);
  float left = 1.0 - P.w / max(V.w, 1e-3);
  if (left <= 0.0 || K.y <= 0.0) return;
  vec3 m = project(P.xyz);
  float blur = focus(m.z), r0 = K.x * uSize * m.z, disc = smoothstep(0.004, 0.012, blur);
  float r = mix(r0 * 3.2 * uHalo + 1.2 * uPx, r0 + blur, disc);
  int k = gl_VertexID % 6;
  vL = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  float area = mix(0.3, min(1.0, 0.00011 / (r * r)) * 0.9 + 0.05, disc);
  vG = vec3(glow(left, K.w, P.w), K.y * area * behind(P.z) * smoothstep(0.0, mix(0.05, 0.5, disc), P.w), disc);
  gl_Position = toClip(m.xy + vL * (r + uPx));
}`;
const HEAD_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vL;\nin vec3 vG;') + RAMP + `
void main() {
  float d = length(vL);
  float dot_ = exp(-d * d * 5.0) * smoothstep(1.0, 0.7, d);
  float disc = smoothstep(1.0, 0.82, d) * (0.62 + 0.38 * smoothstep(0.35, 0.95, d));
  // out of focus light keeps its warm color: a dim white disc would only look gray
  float h = mix(vG.x, min(vG.x, 0.6), vG.z);
  fragColor = vec4(heatColor(h) * (0.18 + 1.5 * vG.x) * vG.y * mix(dot_, disc, vG.z), 1.0);
}`;

export interface SparkMove {
  dt: number; time: number; air: Air | null; airW: number;
  turb: number; float: number; fall: number; wind: number;
  axis?: [number, number, number, number]; funnel?: [number, number, number];
  floor?: [number, number, number];
}
export interface SparkLook {
  cam: [number, number, number, number]; ring?: [number, number, number];
  px: number; bokeh: number; size: number; time: number; flick: number; cooling: number;
  long: number; tail: number; halo: number; segs: number;
  /** How much dimmer what is behind the axis gets (the far wall of a whirl). */
  behind?: number;
  hot: ArrayLike<number>; flame: ArrayLike<number>; deep: ArrayLike<number>;
}

export class Sparks {
  readonly n: number;
  private rows: number;
  private pos: [WebGLTexture, WebGLTexture]; private vel: [WebGLTexture, WebGLTexture]; private fbo: [WebGLFramebuffer, WebGLFramebuffer];
  private kind: WebGLTexture; private past: WebGLTexture; private pastFbo: WebGLFramebuffer;
  private at = 0;
  private slot = 0; private since = 0;
  private ago = new Float32Array(PAST).fill(1e6);
  private gap = 0.03;
  private until: Float32Array; private clock = 0;
  private next = 0;
  // sparks waiting to be sent to the graphics card this frame
  private from = 0; private queued = 0;
  private a: Float32Array; private b: Float32Array; private c: Float32Array;
  private pMove: Program; private pStreak: Program; private pHead: Program;
  constructor(private ctx: ArtContext, n: number) {
    const gl = ctx.gl;
    this.rows = Math.ceil(n / COLS); this.n = this.rows * COLS;
    this.until = new Float32Array(this.n);
    this.a = new Float32Array(this.n * 4); this.b = new Float32Array(this.n * 4); this.c = new Float32Array(this.n * 4);
    const full = !!gl.getExtension('EXT_color_buffer_float'), fmt = full ? gl.RGBA32F : gl.RGBA16F;
    const tex = (h: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt, COLS, h, 0, gl.RGBA, gl.FLOAT, new Float32Array(COLS * h * 4));
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    this.pos = [tex(this.rows), tex(this.rows)]; this.vel = [tex(this.rows), tex(this.rows)];
    this.kind = tex(this.rows); this.past = tex(this.rows * PAST);
    const fbo = (...ts: WebGLTexture[]) => {
      const f = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      if (ts.length > 1) gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return f;
    };
    this.fbo = [fbo(this.pos[0], this.vel[0]), fbo(this.pos[1], this.vel[1])];
    this.pastFbo = fbo(this.past);
    this.pMove = ctx.program('fire.move', MOVE);
    this.pStreak = ctx.program('fire.streak', STREAK_F, STREAK_V);
    this.pHead = ctx.program('fire.head', HEAD_F, HEAD_V);
  }
  /** Throw one spark. Returns false when every place is taken by a spark that still glows. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, bright: number, mass = 0) {
    const i = this.next;
    if (this.until[i] > this.clock || this.queued >= this.n) return false;
    if (!this.queued) this.from = i;
    const o = i * 4;
    this.a[o] = x; this.a[o + 1] = y; this.a[o + 2] = z; this.a[o + 3] = 0;
    this.b[o] = vx; this.b[o + 1] = vy; this.b[o + 2] = vz; this.b[o + 3] = life;
    this.c[o] = size; this.c[o + 1] = bright; this.c[o + 2] = mass; this.c[o + 3] = Math.random();
    this.until[i] = this.clock + life + 0.05;
    this.next = (i + 1) % this.n; this.queued++;
    return true;
  }
  /** Put all sparks out. */
  clear() {
    const gl = this.ctx.gl;
    this.a.fill(0); this.b.fill(0); this.until.fill(0); this.ago.fill(1e6); this.queued = 0; this.next = 0;
    for (const t of [...this.pos, ...this.vel]) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLS, this.rows, gl.RGBA, gl.FLOAT, this.a); }
  }
  private send() {
    const gl = this.ctx.gl;
    let i = this.from, left = this.queued;
    this.queued = 0;
    while (left > 0) {
      // whole rows go in one piece
      const x = i % COLS, y = Math.floor(i / COLS), rows = x === 0 ? Math.min(Math.floor(left / COLS), this.rows - y) : 0;
      const w = rows ? COLS : Math.min(left, COLS - x), h = Math.max(1, rows);
      const put = (t: WebGLTexture, d: Float32Array) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.FLOAT, d, i * 4); };
      put(this.pos[this.at], this.a); put(this.vel[this.at], this.b); put(this.kind, this.c);
      left -= w * h; i = (i + w * h) % this.n;
    }
  }
  move(m: SparkMove) {
    const gl = this.ctx.gl, to = 1 - this.at;
    this.clock += m.dt;
    this.send();
    const p = this.pMove.use().tex('uPos', this.pos[this.at]).tex('uVelo', this.vel[this.at]).tex('uKind', this.kind);
    p.tex('uAir', m.air ? m.air.vel.read.tex : this.kind);
    p.f('uDt', m.dt).f('uTime', m.time).f('uAirW', m.airW).f('uAirOn', m.air ? 1 : 0).f('uTurb', m.turb).f('uFloat', m.float).f('uFall', m.fall).f('uWind', m.wind)
      .f('uAxis', ...(m.axis ?? [0, 0, 0, 0])).f('uFunnel', ...(m.funnel ?? [0, 0, 1])).f('uFloor', ...(m.floor ?? [0, 0, 0]));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[to]);
    gl.viewport(0, 0, COLS, this.rows);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.at = to;
    // remember where everything is, at an even pace
    this.since += m.dt;
    for (let i = 0; i < PAST; i++) this.ago[i] += m.dt;
    if (this.since >= this.gap) {
      this.since = Math.min(this.since - this.gap, this.gap * 0.5);
      this.ago.copyWithin(1, 0, PAST - 1); this.ago[0] = 0;
      this.slot = (this.slot + 1) % PAST;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo[this.at]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.pastFbo);
      gl.blitFramebuffer(0, 0, COLS, this.rows, 0, this.slot * this.rows, COLS, (this.slot + 1) * this.rows, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
  }
  /** Draw into the bound target with additive light. */
  draw(L: SparkLook) {
    const gl = this.ctx.gl;
    this.gap = Math.max(0.02, L.long / (PAST - 3));
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (const p of [this.pStreak, this.pHead]) {
      p.use().tex('uPos', this.pos[this.at]).tex('uVelo', this.vel[this.at]).tex('uKind', this.kind).tex('uPast', this.past);
      p.f('uCam', ...L.cam).f('uRing2', ...(L.ring ?? [0, 0, 0])).f('uPx', L.px).f('uBokeh', L.bokeh).f('uSize', L.size).f('uTime', L.time).f('uFlick', L.flick).f('uCooling', L.cooling).f('uBehind', L.behind ?? 0)
        .f('uLong', L.long).f('uTail', L.tail).f('uHalo', L.halo)
        .i('uCols', COLS).i('uRows', this.rows).i('uSlot', this.slot).i('uSegs', L.segs).v3('uHot', L.hot).v3('uFlame', L.flame).v3('uDeep', L.deep);
      if (p === this.pStreak) p.fv('uAgo', this.ago);
      if (p === this.pStreak) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (L.segs + 1) * 2, this.n);
      else gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.n);
    }
    gl.disable(gl.BLEND);
  }
  dispose() {
    const gl: GL = this.ctx.gl;
    for (const t of [...this.pos, ...this.vel, this.kind, this.past]) gl.deleteTexture(t);
    for (const f of [...this.fbo, this.pastFbo]) gl.deleteFramebuffer(f);
  }
}
