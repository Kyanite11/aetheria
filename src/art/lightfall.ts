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

const SEG = 150;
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
uniform float uTurn;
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
    // a fountain: one arch in many sizes, each inside the next, so no thread ever crosses another.
    // They rise together as one jet and open at the top.
    float dir = side < 0.0 ? -1.0 : 1.0, k = mix(0.16, 1.0, m) * (1.0 + 0.07 * reach);
    o.x = cx + dir * (0.004 + uSpread * uA * 0.05 * (1.0 - m) + k * uA * 0.57 * pow(max(t, 1e-4), 1.75));
    o.y = -0.03 + 3.72 * k * t * (1.0 - t);
    float s = sin(t * PI);
    o.z = 0.75 + 1.2 * s; o.w = (0.3 + 0.7 * s) * mix(0.75, 1.0, m);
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
  float t = strandT(${SEG}.0), e = 0.006, edgeOn = 1.0;
  if (uForm == 2 || uForm == 5) {
    // most of the points go where the thread turns over, so a narrow arch is as round as a wide one
    float y0 = place(0.42).y, y1 = place(0.5).y, y2 = place(0.58).y;
    float top = clamp(0.5 + 0.04 * (y0 - y2) / min(y0 - 2.0 * y1 + y2, -1e-5), 0.3, 0.7);
    float k = t * 2.0 - 1.0, q = 0.16 * k + 0.84 * k * k * k;
    t = q < 0.0 ? top * (1.0 + q) : top + (1.0 - top) * q;
    e = 0.0006 + 0.005 * min(abs(q) * 3.0, 1.0);
    // seen edge on, both sides of an arch share one line: it dims toward the tip instead of ending in a bright dot
    edgeOn = mix(smoothstep(0.0, 0.35, abs(q)), 1.0, smoothstep(0.0, 0.05, abs(place(top + 0.15).x - place(top - 0.15).x)));
  }
  vec4 p = place(t), a = place(max(t - e, 0.0)), b = place(min(t + e, 1.0));
  vec2 d = b.xy - a.xy;
  vec2 n = vec2(-d.y, d.x) / max(length(d), 1e-7);
  // a line is never thinner than the pixel grid can carry: it gets fainter instead
  float want = uPx * p.z * uThin, w = max(want, uPx * 0.62);
  float reachPx = w * uHalo + uPx * 2.0, s = strandSide();
  vL = vec4(s * reachPx / w, t, p.w * want / w * edgeOn, reachPx / w);
  vS = vec4(aA.y, aB.x, aB.y, aB.w);
  vec2 q = p.xy + n * s * reachPx;
  gl_Position = vec4(q.x / uA * 2.0 - 1.0, q.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec4 vL;\nflat in vec4 vS;') + TRAIL_GLSL + `
uniform float uSecs, uCurve, uRest, uFlowT, uGain, uBase, uDelay;
uniform vec3 uC1, uC2, uC3;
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
  float a = core + halo * (0.1 + 0.1 * drop);
  fragColor = vec4(col * a * vL.z * uGain, 1.0);
}`;

const SHOW = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg;
void main() {
  vec3 c = uBg + max(texture(uSrc, vUv).rgb, vec3(0.0));
  fragColor = vec4(c / (1.0 + max(c - 0.62, 0.0) * 0.85), 1.0);
}`;

class LightFall implements ArtworkInstance {
  private pLine: Program; private pShow: Program;
  private strands: Strands;
  private hear = new Hear(0.2, 0.3);
  private trail: Trail;
  private acc: Target | null = null;
  private pal = palettes[0];
  // each pitch is a string that can be struck: displacement and speed
  private q = new Float32Array(SPEC_N); private qv = new Float32Array(SPEC_N); private was = new Float32Array(SPEC_N);
  private reach = new Float32Array(SPEC_N);
  private soft = new Float32Array(SPEC_N);
  private flowT = 0; private turn = 0;
  constructor(private ctx: ArtContext) {
    this.pLine = ctx.program('lightfall.threads', FRAG, VERT);
    this.pShow = ctx.program('lightfall.show', SHOW);
    this.strands = new Strands(ctx.gl, MAX, SEG, 2);
    this.trail = new Trail(ctx.gl, 512);
  }
  resize(w: number, h: number) {
    if (this.acc && this.acc.w === w && this.acc.h === h) return;
    this.acc?.dispose();
    this.acc = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT);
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
    // in the fountains a whole neighborhood of threads rises together: one thread rising by itself would cross all the others at the top
    const reach = form === 2 || form === 5 ? this.soft : this.reach;
    if (reach === this.soft) for (let k = 0; k < SPEC_N; k++) { let v = 0, w = 0; for (let j = -14; j <= 14; j++) { const q = Math.min(SPEC_N - 1, Math.max(0, k + j)), g = Math.exp(-j * j / 72); v += this.reach[q] * g; w += g; } reach[k] = v / w; }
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
      d[o + 3] = at(reach, pitch);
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
    this.strands.draw(n);
    blendOff(gl);
    this.pShow.use().tex('uSrc', this.acc!.tex).v3('uBg', c[0]);
    blit(gl, out);
  }
  dispose() { this.acc?.dispose(); this.strands.dispose(); this.trail.dispose(); }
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
