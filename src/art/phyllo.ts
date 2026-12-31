// Sunflower: phyllotaxis, the golden-angle spiral every flower head is built on, as flat prints.
//
// Seed number k (0 = just born) sits at distance c·√k and turns by the golden angle from the
// one before it. New ones are born in the center and everything moves outward for ever. The
// music starts in the center too and runs outward as a wave: three leaves of the same music,
// low notes along one side of each and high notes along the other. A struck note fills the
// seeds or petals it passes with the accent color. When the angle drifts by thousandths of a
// degree the spirals regroup.
//
// Everything is one instanced draw of flat shapes with exact edges: no camera, no shadows.

import { PRELUDE, type GL, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Mesh } from './lib/solid';
import { blendAlpha, blendOff } from './lib/gfx';

const GOLD = Math.PI * (3 - Math.sqrt(5));
const FORMS = ['Seeds', 'Dahlia', 'Sunflower', 'Diamonds'];

const VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location=0) in vec2 aP;                 // the shape's own square: -1..1 across, -1..1 along
layout(location=1) in float aK;                // instance, drawn from the back to the front
uniform highp int uZero_;
${TRAIL_GLSL}
uniform int uForm;
uniform vec2 uView;                            // units to clip space
uniform float uFrac, uBase, uPhase, uAngle, uN, uWave, uReach, uSize, uRays, uTurn, uPx;
uniform vec3 uC1, uC2, uC3;
out vec2 vQ;
out vec3 vCol;
out vec4 vE;                                   // struck, energy, how much is left, length to width
flat out int vShape;                           // 0 seed, 1 petal, 2 diamond
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec3 ramp(float x) { return x < 0.5 ? mix(uC1, uC2, smoothstep(0.0, 1.0, x * 2.0)) : mix(uC2, uC3, smoothstep(0.0, 1.0, x * 2.0 - 1.0)); }
// three leaves of the same music, turning a little toward the rim
vec2 music(float th, float t) { float b = mod(th + 1.1 * t, 2.0943951) / 2.0943951; return trail(1.0 - abs(2.0 * b - 1.0), t * uWave); }
void main() {
  float th, s, len, wid, base;                 // where it stands, its half length and half width, and where it is held
  bool ray = uForm == 2 && aK < uRays;
  float leave = 1.0;
  vec2 m; vec3 col;
  if (ray) {
    // two rows of petals that stand still and stretch with the note at their place
    float half_ = uRays * 0.5, row = aK < half_ ? 0.0 : 1.0, j = mod(aK, half_), r = h11(aK + 3.5);
    th = (j + 0.5 * row) / half_ * 6.2831853; m = music(th, 0.62);
    float e = m.x * 0.7 + m.y * 0.8;
    len = (0.215 - 0.02 * row + 0.022 * r) * (0.94 + 0.34 * e * uReach); wid = 0.056 * uSize; s = 0.50; base = 1.0;
    col = mix(uC3, uC2, row < 0.5 ? 0.22 : 0.0);
    vShape = 1;
  } else {
    float k = uN - 1.0 - (uForm == 2 ? aK - uRays : aK) + uFrac, id = uBase - floor(k), r = h11(mod(id, 1024.0) + 0.5);
    float R = uForm == 2 ? 0.575 : uForm == 1 ? 0.86 : 1.0, c = R / sqrt(uN), t = clamp(sqrt(max(k, 0.0) / uN), 0.0, 1.0);
    s = R * t; th = uPhase - k * uAngle; m = music(th, t);
    float e = (m.x * 0.7 + m.y * 0.8) * smoothstep(0.0, 0.12, t) * (1.0 - 0.3 * t);
    leave = smoothstep(-0.5, 5.0, k) * (1.0 - smoothstep(uN * (uForm == 1 ? 0.93 : 0.88), uN, k));
    if (uForm == 1) {
      len = mix(0.062, 0.185, smoothstep(0.0, 0.9, t)) * (1.0 + 0.30 * e * uReach); wid = mix(0.032, 0.092, smoothstep(0.0, 0.9, t)) * uSize; base = 1.0;
      len *= mix(0.6, 1.0, leave); vShape = 1;
    } else {
      float z = c * uSize * (0.66 + 0.34 * smoothstep(0.0, uN * 0.4, k)) * (0.62 + 0.95 * e * uReach) * leave;
      if (uForm == 3) { len = z * 1.42; wid = z * 0.92; vShape = 2; } else { len = z * 1.12; wid = z * 0.80; vShape = 0; }
      base = 0.0;
    }
    col = ramp(clamp(t * 1.02 + (r - 0.5) * 0.12, 0.0, 1.0));
    if (uForm == 2) col = mix(uC1, uC2, 0.35 * t + 0.12 * r);
  }
  th += uTurn;
  vec2 dir = vec2(sin(th), cos(th)), side = vec2(dir.y, -dir.x), pad = 1.0 + 2.0 * uPx / max(vec2(wid, len), 1e-4);
  vec2 q = aP * pad;
  vec2 p = dir * (s + base * len + q.y * len) + side * q.x * wid;
  vQ = q; vCol = col; vE = vec4(m.y, m.x, leave, len / max(wid, 1e-4));
  gl_Position = vec4(p * uView, 0.0, 1.0);
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec2 vQ; in vec3 vCol; in vec4 vE; flat in int vShape;') + `
uniform vec3 uBg, uC1, uAcc;
float cover(float d) { return clamp(d / max(fwidth(d), 1e-5) + 0.5, 0.0, 1.0); }
void main() {
  vec3 c = vCol;
  float a;
  if (vShape == 1) {
    // a petal: held at a narrow foot, widest past the middle, a soft point. One half is a shade deeper, as if folded.
    float v = clamp(vQ.y * 0.5 + 0.5, 0.0, 1.0);
    float w = pow(max(sin(3.14159265 * pow(v, 1.25)), 0.0), 0.72);
    float d = w - abs(vQ.x), inEdge = 0.13;
    a = cover(d) * step(abs(vQ.y), 1.0);
    c *= mix(0.74, 1.0, smoothstep(-0.5, 0.5, vQ.x / max(fwidth(vQ.x), 1e-5)));
    // a struck note fills it from the foot to the tip
    float fill = smoothstep(0.15, 0.75, vE.x);
    c = mix(c, uAcc, cover(fill * 1.15 - v - 0.10 * abs(vQ.x)) * smoothstep(0.0, 0.12, fill));
    // a cut line between neighbors
    c = mix(mix(uBg, uC1, 0.25), c, cover(d - inEdge));
  } else {
    float d = vShape == 2 ? 1.0 - abs(vQ.x) - abs(vQ.y) : 1.0 - length(vec2(vQ.x * (1.0 + 0.22 * vQ.y), vQ.y));
    a = cover(d);
    c = mix(c, uAcc, smoothstep(0.2, 0.7, vE.x));
  }
  fragColor = vec4(mix(uBg, c, clamp(vE.z * 1.5, 0.0, 1.0)), a);
}`;

const palettes: Palette[] = [
  // background, heart, middle, rim (petals), struck
  { id: 'poster', name: 'Poster', colors: ['#f0e6d2', '#26303c', '#e8a33a', '#2f6670', '#d8432a'], dark: false },
  { id: 'dahlia', name: 'Dahlia', colors: ['#f1e2d3', '#5c1030', '#b82f4a', '#e98a78', '#f2b440'], dark: false },
  { id: 'august', name: 'August', colors: ['#20303a', '#3a2418', '#a8581e', '#f0b02a', '#fbe7b4'], dark: true },
  { id: 'agave', name: 'Agave', colors: ['#e6eadb', '#1f4a4a', '#5f9a88', '#b9cfa4', '#e8704f'], dark: false },
  { id: 'lagoon', name: 'Lagoon', colors: ['#0f2233', '#f2c98c', '#2fa8a4', '#3a62b4', '#ff7a52'], dark: true },
  { id: 'plum', name: 'Plum', colors: ['#1d1430', '#f2b8a0', '#a052a0', '#5a48b0', '#ffd48a'], dark: true },
];

const MAXN = 1500, RAYS = 56, COUNT = [1000, 330, 520, 760];

class Phyllo implements ArtworkInstance {
  private pDraw: Program;
  private quad: Mesh;
  private hear = new Hear(0.3, 0.42);
  private trail: Trail;
  private born = 2000; private phase = 0; private last = 0; private turn = 0;
  private pal = palettes[0].colors.map(lin);
  constructor(private ctx: ArtContext) {
    this.pDraw = ctx.program('phyllo', FRAG, VERT);
    const ks = new Float32Array(MAXN); for (let i = 0; i < MAXN; i++) ks[i] = i;
    this.quad = new Mesh(ctx.gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), [2], new Uint16Array([0, 1, 2, 2, 1, 3]), [1], MAXN);
    this.quad.setInstances(ks, MAXN);
    this.trail = new Trail(ctx.gl, 512);
  }
  resize() {}
  render(f: Frame, out: Target) {
    const gl: GL = this.ctx.gl, P = f.params, hear = this.hear, m = f.motion;
    hear.update(f); this.trail.push(hear, f.dt);
    const form = Math.max(0, Math.min(3, Math.round(P.form ?? 0))), N = COUNT[form], rays = form === 2 ? RAYS : 0;
    const step = (hear.travel - this.last) * (1 + 11 * (P.bloom ?? 0.35)) * m * (N / 900);
    this.last = hear.travel;
    // two slow sways that never line up; the rim answers most
    const t = f.time * m, sway = 0.62 * Math.sin(t * 0.071 + 0.6) + 0.38 * Math.sin(t * 0.043 + 2.0);
    const ang = GOLD + (P.unwind ?? 0.45) * 0.0021 * sway * (700 / N) * (form === 1 ? 0.35 : 1);
    this.born += step; this.phase = (this.phase + ang * step) % (Math.PI * 2);
    if (this.born > 60000) this.born -= 1024 * 50;
    this.turn = (this.turn + f.dt * m * (0.012 + 0.02 * hear.energy)) % (Math.PI * 2);
    const zoom = (0.74 + 0.42 * (P.zoom ?? 0.35)) * (f.orbit.zoom ?? 1) * Math.min(1, f.aspect) * (form === 1 ? 0.86 : 1);
    const bg = this.pal[0];
    out.bind(); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
    blendAlpha(gl);
    this.pDraw.use().tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).i('uForm', form).f('uView', zoom / f.aspect, zoom)
      .f('uFrac', this.born % 1).f('uBase', Math.floor(this.born) + 4096).f('uPhase', this.phase).f('uAngle', ang).f('uN', N).f('uRays', rays)
      .f('uWave', 1.8 + 4.8 * (P.wave ?? 0.35)).f('uReach', 0.35 + 1.3 * (P.reach ?? 0.5)).f('uSize', P.size ?? 0.95).f('uTurn', this.turn - f.orbit.yaw).f('uPx', 2 / (out.h * zoom))
      .v3('uC1', this.pal[1]).v3('uC2', this.pal[2]).v3('uC3', this.pal[3]).v3('uAcc', this.pal[4]).v3('uBg', bg);
    this.quad.draw(N + rays);
    blendOff(gl);
  }
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }
  dispose() { this.quad.dispose(); this.trail.dispose(); }
}

export const phyllo: ArtworkDef = {
  id: 'phyllo',
  name: 'Sunflower',
  collection: 'Poster',
  blurb: 'Flat prints of a flower head that never stops blooming. New seeds are born in the center, and every note runs outward and colors the ones it passes.',
  palettes,
  roles: ['Background', 'Heart', 'Middle', 'Rim', 'Struck note'],
  tint: 3,
  controls: [
    { id: 'form', label: 'Composition', hint: 'Which print', min: 0, max: 3, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'reach', label: 'Swell', hint: 'How much a note swells what it passes', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'wave', label: 'Travel', hint: 'How long a note takes from the center to the rim', min: 0, max: 1, step: 0.01, default: 0.35 },
    { id: 'bloom', label: 'Bloom', hint: 'How fast new seeds are born', min: 0, max: 1, step: 0.01, default: 0.35 },
    { id: 'unwind', label: 'Spirals', hint: 'How far the angle drifts, so the spirals regroup', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'size', label: 'Size', hint: 'Small and airy, or packed tight', min: 0.65, max: 1.2, step: 0.01, default: 0.95 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further away', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
  ],
  finish: { grain: 0.035, bloom: 0.02, vignette: 0.08, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1.03 },
  ambientFps: 30,
  create: (ctx) => new Phyllo(ctx),
  draggable: true,
  variants: [
    { name: 'Seeds', params: { form: 0 }, palette: 'poster' },
    { name: 'Dahlia', params: { form: 1 }, palette: 'dahlia' },
    { name: 'Sunflower', params: { form: 2 }, palette: 'august' },
    { name: 'Diamonds', params: { form: 3, size: 0.9 }, palette: 'lagoon' },
  ],
};
