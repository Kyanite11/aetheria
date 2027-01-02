// Light Fall: luminous threads pouring through space. Every thread belongs to one
// pitch (bass in the center, treble at the edges, or bass left and treble right in
// the curtains). A struck note is a drop of light that runs down its own thread and
// leaves a glowing tail; the thread bows as it is struck and settles again.
//
// All threads are one instanced draw. The light on a thread is read from Trail:
// the further down, the longer ago it was played.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { SPEC_N } from '../audio/features';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { STRAND_VERT_HEAD, Strands } from './lib/strands';
import { blendAdd, blendOff } from './lib/gfx';

const SEG = 220;
const MAX = 128;

const palettes: Palette[] = [
  // background, center color, edge color, pulse
  { id: 'neon', name: 'Night falls', colors: ['#04040a', '#ff4fd8', '#3fd0ff', '#ffffff'], dark: true },
  { id: 'gold', name: 'Gold', colors: ['#070503', '#ffb347', '#ff6a3d', '#fff1cf'], dark: true },
  { id: 'glacier', name: 'Glacier', colors: ['#03070b', '#8fd8ff', '#2f6fff', '#eefaff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#030806', '#5ff0b8', '#2f9a8a', '#f0fff6'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#090510', '#ffa67a', '#8d63ff', '#ffeedd'], dark: true },
  { id: 'pearl', name: 'Pearl', colors: ['#07080c', '#ecdcc2', '#7f97d8', '#ffffff'], dark: true },
];

const VERT = STRAND_VERT_HEAD + `
// aA: place across (0..1), pitch (0..1), bow (frame units), reach (0..1, how strongly this pitch plays)
// aB: seed, color mix (0 center .. 1 edge), side (-1 left, 1 right), spare
uniform float uA, uPx, uSpread, uFlowT, uHalo, uThin;
uniform int uForm;
uniform highp int uZero_;
uniform float uTurn, uHalf;   // uHalf: 0 draws the whole band, -1 and 1 only its left or right half
out vec4 vL;             // across in line widths, t, alpha, halo width in line widths
flat out vec4 vS;        // pitch, seed, color mix, spare
const float PI = 3.14159265;

// where the thread is at t: x, y, width factor, light factor
vec4 place(float t) {
  float u = aA.x, side = u - 0.5, cx = uA * 0.5, seed = aB.x, reach = aA.w;
  float m = abs(side) * 2.0;
  vec4 o = vec4(0.0, 0.0, 1.0, 1.0);
  if (uForm == 0) {
    // one waterfall, pouring from above and fanning across the floor
    float xT = cx + side * uSpread * uA * 0.5, xE = cx + side * uA * 1.7;
    float f = pow(max(t, 1e-4), 2.6 - 1.2 * abs(side));
    o.x = mix(xT, xE, f) + sin(uFlowT * 0.3 + u * 6.0) * 0.005 * (1.0 - f);
    o.y = 1.06 - 1.13 * t;
    o.z = 0.8 + 1.4 * f; o.w = 0.42 + 0.58 * f;
  } else if (uForm == 1) {
    // twin falls from the left and the right, meeting in the valley
    float right = step(0.5, u), l = fract(u * 2.0) - 0.5, dir = right * 2.0 - 1.0;
    float xA = cx + dir * 0.28 * uA;
    float xT = xA + l * uSpread * uA * 0.32, xE = xA + l * uA * 0.95 - dir * 0.1 * uA;
    float f = pow(max(t, 1e-4), 2.3);
    o.x = mix(xT, xE, f) + sin(uFlowT * 0.4 + l * 5.0) * 0.006 * (1.0 - f);
    o.y = 1.05 - 1.12 * t;
    o.z = 0.85 + 1.25 * f; o.w = 0.42 + 0.58 * f;
  } else if (uForm == 2) {
    // a fountain, arching outward; a thread rises higher while its pitch plays
    // (the inner threads round off at the top and come down beside themselves; none folds back on its own path)
    float out1 = (side < 0.0 ? -1.0 : 1.0) * (0.04 + 0.46 * m);
    float xJ = cx + side * uSpread * uA * 0.16, xL = cx + out1 * uA * 1.18, top = abs(2.0 * t - 1.0);
    float peak = 0.56 + 0.36 * (1.0 - m * 0.45) + 0.075 * reach;
    o.x = mix(xJ, xL, pow(max(t, 1e-4), 1.15));
    o.y = -0.03 + peak * (1.0 - pow(max(top, 1e-4), mix(3.4, 2.0, smoothstep(0.0, 0.55, m))));
    float s = sin(t * PI);
    o.z = 0.75 + 1.2 * s; o.w = 0.3 + 0.7 * s;
  } else if (uForm == 3) {
    // a draped curtain: the folds gather threads into bright pleats and drift along it
    float w = 0.55 + 0.75 * t;
    float fold = sin(u * 25.0 - uFlowT * 0.22 + t * 1.3) * 0.017 + sin(u * 11.0 + uFlowT * 0.13 - t * 2.1) * 0.034;
    float wave = sin(t * 4.2 - uFlowT * 0.8 + u * 8.0) * 0.012 * t;
    o.x = uA * (-0.06 + 1.12 * u + fold * w) + wave;
    o.y = 1.05 - 1.1 * t;
    o.z = 0.85 + 0.6 * t; o.w = 0.55 + 0.45 * sin(t * PI * 0.92);
  } else if (uForm == 4) {
    // rain: loose threads at different depths, each a little slanted
    float z = 0.45 + 0.85 * fract(seed * 7.31);
    o.x = uA * (-0.04 + 1.08 * u) + (t - 0.5) * 0.05 + sin(uFlowT * 0.25 + seed * 40.0) * 0.006;
    o.y = 1.05 - 1.1 * t;
    o.z = 0.55 + 1.1 * z * z; o.w = 0.35 + 0.65 * z;
  } else if (uForm == 5) {
    // a dome of water in space: threads leave one jet in every direction and turn slowly
    float a = u * 2.0 * PI + uTurn, r = pow(max(t, 1e-4), 1.1) * (0.5 + 0.38 * uSpread);
    float h = 0.86 + 0.1 * reach - 0.05 * sin(a * 3.0 - uTurn * 2.0);
    float z = sin(a) * r, per = 1.0 / (1.0 - z * 0.42);
    o.x = cx + cos(a) * r * per * min(1.0, 0.42 + uA * 0.42) * 1.12;
    o.y = 0.06 + (4.0 * h * t * (1.0 - t * 0.98) - 0.02) * 0.86 * mix(1.0, per, 0.35) - z * 0.24 * per;
    float s = sin(t * PI);
    o.z = (0.7 + 0.9 * s) * per; o.w = (0.3 + 0.7 * s) * (0.2 + 0.8 * smoothstep(-1.0, 0.8, sin(a))) * smoothstep(1.0, 0.8, t);
  } else {
    // a twisted fall: threads wound around an axis, narrow in the middle like poured honey
    float a = u * 2.0 * PI + uTurn + (t - 0.5) * 3.6;
    float w = 0.1 + 0.16 * uSpread + 0.95 * pow(abs(t - 0.46), 1.9);
    float z = sin(a), per = 1.0 / (1.0 - z * w * 0.5);
    o.x = cx + cos(a) * w * per * min(1.0, 0.5 + uA * 0.34) * 1.5;
    o.y = 1.08 - 1.16 * t - z * w * 0.1;
    o.z = (0.6 + 0.9 * w) * per * 1.1; o.w = 0.16 + 0.84 * smoothstep(-0.95, 0.75, z);
  }
  // struck: the thread bows like a string, still at both ends
  o.x += aA.z * sin(PI * pow(max(t, 1e-4), 0.8)) * o.z;
  return o;
}
void main() {
  float t = strandT(${SEG}.0), e = 0.006;
  vec2 v = vec2(0.0), tip = vec2(0.0); float bend = 1.0;
  float gTop = 0.5; bool arch = uForm == 2 || uForm == 5;
  if (arch) {
    // the points are spaced by how fast the thread turns, so even an arch seen from its edge is round at the top
    float top = 0.5;
    for (int i = 0; i < 3 + uZero_; i++) {
      vec2 q[3];
      for (int j = 0; j < 3 + uZero_; j++) q[j] = place(top + 0.03 * float(j - 1)).xy;
      bend = max((2.0 * q[1].y - q[0].y - q[2].y) / 0.0009, 0.3); v = (q[2] - q[0]) / 0.06;
      top = clamp(top + v.y / bend, 0.3, 0.7);
    }
    gTop = top;
    float turn = clamp(abs(v.x) / bend, 2e-4, 0.3), k = t * 2.0 - 1.0, far = k < 0.0 ? top : 1.0 - top, z = abs(k) * asinh(far / turn);
    t = clamp(top + sign(k) * turn * sinh(z), 0.0, 1.0);
    e = 0.003;
  }
  vec4 r[4];
  for (int j = 0; j < 4 + uZero_; j++) r[j] = place(j == 3 ? gTop : clamp(t + e * float(j - 1), 0.0, 1.0));
  vec4 p = r[1], a = r[0], b = r[2]; tip = r[3].xy;
  vec2 d = b.xy - a.xy;
  vec2 n = vec2(-d.y, d.x) / max(length(d), 1e-7);
  // a line is never thinner than the pixel grid can carry: it gets fainter instead
  float want = uPx * p.z * uThin, w = max(want, uPx * 0.62);
  float reachPx = w * uHalo + uPx * 2.0, s = uHalf == 0.0 ? strandSide() : uHalf * (0.5 + 0.5 * strandSide());
  if (arch) {
    // the turn at the top can be tighter than the glow is wide, and a wide band would fold over itself there.
    // So only the thin line is drawn here (the glow is a blur of it), and each side of the arch ends halfway
    // to the other one: where they meet they join into one line instead of adding up to a bright dot
    reachPx = w * 2.4 + uPx;
    if (sign(v.x) * s < 0.0) reachPx = min(reachPx, length(vec2(p.x - tip.x, v.x * v.x / bend)));
  }
  vL = vec4(s * reachPx / w, t, p.w * want / w, reachPx / w);
  vS = vec4(aA.y, aB.x, aB.y, aB.w);
  vec2 q = p.xy + n * s * reachPx;
  gl_Position = vec4(q.x / uA * 2.0 - 1.0, q.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec4 vL;\nflat in vec4 vS;') + TRAIL_GLSL + `
uniform float uSecs, uCurve, uRest, uFlowT, uGain, uBase, uDelay;
uniform vec3 uC1, uC2, uC3;
uniform int uForm;
void main() {
  float x = abs(vL.x), t = vL.y;
  float core = exp(-x * x * 0.9);
  float hw = x / vL.w;
  float halo = exp(-hw * hw * 4.5) * smoothstep(1.0, 0.7, hw);
  // how long ago the light at this height left the source
  // (the outer threads carry it a little slower and no two run quite alike, so a chord falls as a soft
  // arrow of drops instead of a ruled line)
  float ago = uSecs * pow(max(t, 0.0), uCurve) * (1.0 + 0.32 * vS.w * vS.w + 0.2 * (vS.y - 0.5)) + uDelay * vS.y;
  vec2 m = 0.4 * trail(vS.x, ago - 0.01) + 0.3 * trail(vS.x, ago + 0.03) + 0.2 * trail(vS.x, ago + 0.07) + 0.1 * trail(vS.x, ago + 0.11);
  float still = 0.5 + 0.5 * sin(t * 7.0 - uFlowT * 1.1 + vS.x * 9.0 + sin(vS.x * 21.0) * 1.6);
  float own = 0.45 + 1.1 * fract(vS.y * 17.3);   // every thread has its own weight
  float glow = uBase * own * (0.75 + 0.5 * still + 0.9 * uRest * still) + (0.72 * m.x * m.x + 0.1 * m.x) * (0.6 + 0.4 * own);
  float drop = m.y * m.y;
  vec3 c = mix(uC1, uC2, vS.z);
  vec3 col = c * (glow + 0.8 * drop) + uC3 * drop * (0.25 + 0.4 * own);
  if (uForm == 2 || uForm == 5) { fragColor = vec4(col, drop) * core * vL.z * uGain; return; }
  float a = core + halo * (0.1 + 0.1 * drop);
  fragColor = vec4(col * a * vL.z * uGain, 1.0);
}`;

// the fountains' glow: the thin lines, blurred (sideways, then up and down) at half size
const BLUR = PRELUDE + `
uniform sampler2D uSrc;
uniform vec2 uStep;      // one sample apart, in texture units: a quarter of the blur's sigma
void main() {
  vec4 c = texture(uSrc, vUv); float sum = 1.0;
  for (int i = 1; i <= 11; i++) {
    float g = exp(-float(i * i) / 32.0); vec2 o = uStep * float(i);
    c += (texture(uSrc, vUv + o) + texture(uSrc, vUv - o)) * g; sum += 2.0 * g;
  }
  fragColor = c / sum;
}`;

const SHOW = PRELUDE + `
uniform sampler2D uSrc, uSoft;
uniform vec3 uBg, uC3;
uniform float uGlow;
void main() {
  vec4 soft = texture(uSoft, vUv) * uGlow;
  vec3 c = uBg + max(texture(uSrc, vUv).rgb, vec3(0.0)) + soft.rgb + uC3 * soft.a;
  fragColor = vec4(c / (1.0 + max(c - 0.62, 0.0) * 0.85), 1.0);
}`;

class LightFall implements ArtworkInstance {
  private pLine: Program; private pShow: Program; private pBlur: Program;
  private strands: Strands;
  private hear = new Hear(0.2, 0.3);
  private trail: Trail;
  private acc: Target | null = null; private softA: Target | null = null; private softB: Target | null = null;
  private pal = palettes[0];
  // each pitch is a string that can be struck: displacement and speed
  private q = new Float32Array(SPEC_N); private qv = new Float32Array(SPEC_N); private was = new Float32Array(SPEC_N);
  private reach = new Float32Array(SPEC_N);
  private flowT = 0; private turn = 0;
  constructor(private ctx: ArtContext) {
    this.pLine = ctx.program('lightfall.threads', FRAG, VERT);
    this.pShow = ctx.program('lightfall.show', SHOW);
    this.pBlur = ctx.program('lightfall.blur', BLUR);
    this.strands = new Strands(ctx.gl, MAX, SEG, 2);
    this.trail = new Trail(ctx.gl, 512);
  }
  resize(w: number, h: number) {
    if (this.acc && this.acc.w === w && this.acc.h === h) return;
    for (const t of [this.acc, this.softA, this.softB]) t?.dispose();
    const gl = this.ctx.gl, fl = this.ctx.caps.floatRT, sw = Math.ceil(w / 2), sh = Math.ceil(h / 2);
    this.acc = new Target(gl, w, h, fl); this.softA = new Target(gl, sw, sh, fl); this.softB = new Target(gl, sw, sh, fl);
  }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, h = this.hear, lively = 0.4 + f.shared.lively * 1.2;
    h.ring = 0.1 + 0.55 * (P.trail ?? 0.4);
    h.rel = 0.14 + 0.35 * (P.trail ?? 0.4);
    h.update(f);
    this.trail.push(h, f.dt);
    this.flowT += f.dt * (0.35 + 0.5 * h.energy) * (0.5 + (P.speed ?? 0.5));
    this.turn += f.dt * (0.05 + 0.13 * h.energy) * (0.5 + (P.speed ?? 0.5));
    const dt = Math.min(f.realDt, 0.05), steps = Math.max(1, Math.ceil(dt / 0.012)), s = dt / steps;
    for (let k = 0; k < SPEC_N; k++) {
      const jump = h.hit[k] - this.was[k];
      this.was[k] = h.hit[k];
      const om = 3.6 + 6 * k / SPEC_N; // low strings swing slowly
      if (jump > 0) this.qv[k] += jump * om * 0.011 * lively * f.motion;
      for (let i = 0; i < steps; i++) {
        this.qv[k] += (-om * om * this.q[k] - 1.9 * this.qv[k]) * s;
        this.q[k] += this.qv[k] * s;
      }
      this.reach[k] += (h.spec[k] - this.reach[k]) * (1 - Math.exp(-dt / (h.spec[k] > this.reach[k] ? 0.12 : 0.6)));
    }

    const form = Math.round(P.form ?? 0);
    // narrow (phone) frames carry fewer threads, so they keep the same spacing
    const fit = Math.min(1, 0.45 + 0.35 * f.aspect);
    const n = Math.min(MAX, 2 * Math.round((14 + 38 * (P.density ?? 0.7)) * fit));
    const d = this.strands.data;
    const at = (a: Float32Array, x: number) => { const p = x * (SPEC_N - 1), i = Math.floor(p), t = p - i; return a[i] + (a[Math.min(SPEC_N - 1, i + 1)] - a[i]) * t; };
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, o = i * 8, seed = (i * 0.61803399 + 0.137) % 1;
      const mirror = Math.abs(u - 0.5) * 2;
      let m = mirror, side = u < 0.5 ? -1 : 1;
      if (form === 1) { const l = (u * 2) % 1; m = side < 0 ? 1 - l : l; }   // bass toward the valley
      else if (form === 3 || form === 4) { m = u; side = i % 2 ? 1 : -1; }
      else if (form >= 5) m = Math.abs(((u + 0.25) % 1) - 0.5) * 2;           // around the axis, bass in front
      const pitch = 0.03 + 0.97 * Math.pow(m, 1.1);
      d[o] = u; d[o + 1] = pitch; d[o + 2] = side * at(this.q, pitch) * (form < 3 ? Math.min(1, m * 5) : 1);   // the middle threads stay together
      d[o + 3] = at(this.reach, pitch);
      d[o + 4] = seed; d[o + 5] = m; d[o + 6] = side; d[o + 7] = form === 3 || form === 4 ? 0 : m;
    }
    const c = this.pal.colors.map(lin), px = 1 / out.h;
    const thin = Math.min(2.2, Math.sqrt(80 / n)) * out.h / 1000 * (form === 4 ? 1.1 : 1);
    this.acc!.clear();
    blendAdd(gl);
    this.pLine.use().f('uA', f.aspect).f('uPx', px).f('uSpread', 0.2 + 0.28 * (P.width ?? 0.5)).f('uFlowT', this.flowT).f('uTurn', this.turn)
      .f('uHalo', 11).f('uThin', Math.max(0.8, thin)).i('uForm', form)
      .f('uSecs', (form === 2 || form === 5 ? 3.4 : form === 4 ? 2.0 : 2.7) / (0.45 + 1.1 * (P.speed ?? 0.5))).f('uCurve', form === 2 || form === 5 ? 1 : 0.78)
      .f('uDelay', form === 4 ? 1.4 : 0)
      .f('uRest', f.rest ?? 0).f('uGain', 1.55).f('uBase', form === 4 ? 0.05 : 0.2)
      .v3('uC1', c[1]).v3('uC2', c[2]).v3('uC3', c[3])
      .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
    // (a band across a tight turn twists over itself, and the same pixel would be lit many times. Its two halves can't.)
    if (form === 2 || form === 5) for (const half of [-1, 1]) { this.pLine.f('uHalf', half); this.strands.draw(n); }
    else { this.pLine.f('uHalf', 0); this.strands.draw(n); }
    blendOff(gl);
    const arch = form === 2 || form === 5, sigma = 4.9 * Math.max(0.8, thin);   // in pixels
    if (arch) {
      const a = this.softA!, b = this.softB!;
      this.pBlur.use().tex('uSrc', this.acc!.tex).f('uStep', sigma / 4 / out.w, 0); blit(gl, a);
      this.pBlur.use().tex('uSrc', a.tex).f('uStep', 0, sigma / 4 / out.h); blit(gl, b);
    }
    this.pShow.use().tex('uSrc', this.acc!.tex).tex('uSoft', this.softB!.tex).f('uGlow', arch ? 0.49 : 0).v3('uBg', c[0]).v3('uC3', c[3]);
    blit(gl, out);
  }
  dispose() { for (const t of [this.acc, this.softA, this.softB]) t?.dispose(); this.strands.dispose(); this.trail.dispose(); }
}

const FORMS = ['Waterfall', 'Twin falls', 'Fountain', 'Curtain', 'Rain', 'Dome', 'Twist'];

export const lightfall: ArtworkDef = {
  id: 'lightfall',
  name: 'Light Fall',
  collection: 'Flow',
  blurb: 'Threads of light pouring as a waterfall, a fountain, a curtain or rain. Every thread is one pitch, and each note you hear runs down it as a drop of light.',
  palettes,
  roles: ['Background', 'Center (bass)', 'Edges (treble)', 'Struck notes'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Form', hint: 'How the threads flow through the frame', min: 0, max: 6, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'density', label: 'Threads', hint: 'How many streams of light', min: 0, max: 1, step: 0.01, default: 0.7 },
    { id: 'speed', label: 'Flow', hint: 'How fast the light pours', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'width', label: 'Width', hint: 'Spread of the source', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => ![3, 4].includes(Math.round(p.form ?? 0)) },
    { id: 'trail', label: 'Trail', hint: 'How long a tail each note leaves on its thread', min: 0, max: 1, step: 0.01, default: 0.4 },
  ],
  finish: { grain: 0.045, bloom: 0.12, vignette: 0.24, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new LightFall(ctx),
  variants: [
    { name: 'Waterfall', params: { form: 0, density: 0.75, width: 0.5, speed: 0.5, trail: 0.4 }, palette: 'neon' },
    { name: 'Twin Cascades', params: { form: 1, density: 0.7, width: 0.45, speed: 0.6, trail: 0.4 }, palette: 'glacier' },
    { name: 'Gold Fountain', params: { form: 2, density: 0.6, width: 0.35, speed: 0.5, trail: 0.5 }, palette: 'gold' },
    { name: 'Jade Curtain', params: { form: 3, density: 1, speed: 0.35, trail: 0.55 }, palette: 'jade' },
    { name: 'Sparse Veil', params: { form: 0, density: 0.1, width: 0.2, speed: 0.4, trail: 0.7 }, palette: 'gold' },
    { name: 'Light Rain', params: { form: 4, density: 0.9, speed: 0.6, trail: 0.2 }, palette: 'glacier' },
    { name: 'Slow Fountain', params: { form: 5, density: 0.9, width: 0.8, speed: 0.25, trail: 0.6 }, palette: 'jade' },
    { name: 'Neon Twist', params: { form: 6, density: 0.8, width: 0.4, speed: 0.4, trail: 0.5 }, palette: 'neon' },
  ],
};
