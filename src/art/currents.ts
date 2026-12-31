// Currents: hundreds of long lines swimming along a flow, like a wind map or
// iron filings. The flow is worked out every frame, and every line follows it
// from its own place, so a change in the flow bends the lines at once.
//   - Every pitch has a place in the picture: a lane of the river, a ring of
//     the whirlpool, a line of the magnet.
//   - A struck note drops a swirl into the flow at that place. The lines wind
//     around it, light up, and carry it along until it dissolves.
//   - A held pitch is a ridge of brighter, thicker, faster current.
//
// Forms: River, Whirlpool, Magnet (lines between two poles), Wind (a slow
// weather map, low notes left, high right), Stones (a stream that parts
// around three stones, like raked sand), Flower (six poles in a ring).
//
// How it is drawn: one small texture holds the flow (direction, light, pitch)
// for the whole picture. A second holds where each line begins; it is moved
// along the flow each frame. The vertex shader walks from there through the
// flow to find the line's points.

import { PRELUDE, PingPong, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { LightLines } from './lib/lightlines';
import { SPEC_N } from '../audio/features';

const SWIRLS = 18, FW = 256, FH = 160, LIFE = 3.4;

// ---------------------------------------------------------------- the flow
// Places are in frame heights with the middle at 0,0; the texture reaches a little past the frame.
const PLACE = `
uniform float uAspect;
const float PAD = 1.24;
vec2 toMap(vec2 p) { return p / (vec2(uAspect, 1.0) * PAD) + 0.5; }
`;
const FLOW = PRELUDE + PLACE + TRAIL_GLSL + `
uniform int uKind;
uniform float uT, uBend, uScale, uSpan;
uniform vec4 uSwirl[${SWIRLS}];   // place, age 0..1, strength (its sign is the way it turns)
uniform float uSwirlR[${SWIRLS}];  // its size
float hill(vec2 p) { return vnoise(p) - 0.5; }
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) * PAD;
  float r = length(p) + 1e-4;
  // the resting current, as the slope of a height map: water runs along its contours
  float e = 0.02, sc = mix(1.1, 3.0, uScale);
  vec2 q = p * sc + vec2(-uT * 0.05, uT * 0.03);
  float h0 = hill(q), hx = hill(q + vec2(e, 0.0)) - h0, hy = hill(q + vec2(0.0, e)) - h0;
  vec2 eddy = vec2(hy, -hx) / e * mix(0.8, 0.55, uScale);
  vec2 v; float pitch, ago = 0.0, stone = 1.0;
  if (uKind == 0) {
    // the river: left to right, a lane for every pitch, low ones at the bottom
    float side = p.x / uAspect + 0.5;
    v = vec2(1.0, 0.24 * cos(p.x * 2.3 - uT * 0.16 + p.y * 1.2)) + eddy * 0.42;
    pitch = p.y / 0.92 + 0.5 - 0.105 * sin(p.x * 2.3 - uT * 0.16 + p.y * 1.2) / 0.92;
    ago = max(side - 0.02, 0.0) * uSpan * (0.9 + 0.9 * p.y * p.y);
  } else if (uKind == 1) {
    // the whirlpool: around a still middle, low notes outside, high notes inside
    vec2 d = p / r;
    v = vec2(-d.y, d.x) * (0.55 + 0.5 * smoothstep(0.75, 0.1, r)) - d * 0.16 + eddy * 0.22;
    v *= smoothstep(0.02, 0.14, r);
    pitch = 1.0 - (r - 0.07) / (0.5 * max(1.0, uAspect * 0.86));
    ago = abs(fract(atan(p.y, p.x) / 6.2832 + 0.25) * 2.0 - 1.0) * uSpan * 0.5;   // both ways around from the top
  } else if (uKind == 2) {
    // the magnet: from one pole to the other; high notes run straight across, low ones far around
    vec2 pole = vec2(uAspect < 1.0 ? 0.0 : 0.42 * min(uAspect * 0.8, 1.3), uAspect < 1.0 ? 0.3 : 0.0);
    vec2 a = p + pole, b = p - pole;
    float ra = dot(a, a) + 0.0016, rb = dot(b, b) + 0.0016;
    v = a / ra - b / rb;
    v = v / (length(v) + 0.6) + eddy * 0.1;
    // the angle in which a pole pair is seen is the same all along one line
    float s = abs(atan(a.x * b.y - a.y * b.x, dot(a, b))) / 3.14159;
    pitch = pow(clamp(s, 0.0, 1.0), 0.8);
    ago = clamp(dot(a, pole) / dot(pole, pole) * 0.5, 0.0, 1.0) * uSpan * 0.6;
  } else if (uKind == 3) {
    // the wind: broad weather, low notes on the left, high ones on the right
    v = vec2(0.5, 0.12 * sin(p.x * 1.7 + uT * 0.1)) + eddy * 1.15;
    pitch = p.x / uAspect + 0.5;
    ago = 0.1;
  } else if (uKind == 4) {
    // the stones: a stream coming down, parting around round stones
    v = vec2(0.1 * sin(p.y * 3.0 + uT * 0.13), -1.0);
    for (int i = 0; i < 3 + uZero_; i++) {
      float fi = float(i);
      vec2 c = i == 0 ? vec2(-0.27 * uAspect, -0.09) : i == 1 ? vec2(0.12 * uAspect, 0.16) : vec2(0.31 * uAspect, -0.2);
      float R = (i == 0 ? 0.13 : i == 1 ? 0.06 : 0.085) * min(1.0, uAspect);
      vec2 d = p - c; float l = dot(d, d) + 1e-4, k = R * R / l;
      // the flow around a cylinder
      stone *= smoothstep(0.96, 1.06, l / (R * R));
      if (l > R * R) v += vec2(2.0 * d.x * d.y / l, (d.y * d.y - d.x * d.x) / l) * k;
    }
    v += eddy * 0.16;
    pitch = p.x / uAspect + 0.5;
    ago = max(0.47 - p.y, 0.0) * uSpan * 0.85;
  } else {
    // the flower: six poles in a ring, north and south by turns
    v = vec2(0.0);
    float R = 0.31 * min(1.0, uAspect);
    for (int i = 0; i < 6 + uZero_; i++) {
      float a = (float(i) + 0.5) * 1.0472 + 0.07 * uT;
      vec2 d = p - R * vec2(cos(a), sin(a));
      v += (mod(float(i), 2.0) * 2.0 - 1.0) * d / (dot(d, d) + 0.0012);
    }
    v = v / (length(v) + 1.6) + eddy * 0.08;
    pitch = 1.0 - abs(fract(atan(p.x, -p.y) / 6.2832) * 2.0 - 1.0);
    pitch = 1.0 - pitch;
    ago = r * uSpan * 0.7;
  }
  pitch = clamp(pitch, 0.0, 1.0);
  float at = 0.02 + 0.95 * pitch;
  vec2 m = (trail(at, ago) * 2.0 + trail(at, ago + 0.07) + trail(at, max(ago - 0.07, 0.0))) * 0.25;
  float light = 0.85 * m.x * m.x + 0.9 * m.y;
  v *= 1.0 + 0.7 * m.x;
  // the swirls: a turning heart and a ring that runs outward from it
  for (int i = 0; i < ${SWIRLS} + uZero_; i++) {
    vec4 s = uSwirl[i];
    if (s.w == 0.0) continue;
    vec2 d = p - s.xy; float l = length(d) + 1e-4, R = uSwirlR[i], x = l / R;
    float fade = (1.0 - s.z) * (1.0 - s.z), front = 0.35 + 2.3 * sqrt(s.z), g = (x - front) * 2.6;
    float turn_ = s.w * fade * uBend * (2.7 * x * exp(-x * x * 1.1));
    v += vec2(-d.y, d.x) / l * turn_;
    float ring = exp(-g * g) * fade * abs(s.w);
    v += (d / l * 0.25 + vec2(-d.y, d.x) / l * sign(s.w) * 0.55) * ring * uBend;
    light += abs(s.w) * fade * 1.5 * exp(-x * x * 1.3) + ring * 0.65;
  }
  light = light / (1.0 + 0.22 * light);   // where swirls meet, they don't burn
  if (uKind == 4) { v *= stone; light *= stone; }
  fragColor = vec4(v, light, pitch);
}`;

// where each line begins: xy place, z how far through its life, w a number of its own
const MOVE = PRELUDE + PLACE + `
uniform sampler2D uState, uFlow;
uniform float uStep, uAge, uTick, uFresh;
uniform vec2 uGrid;
void main() {
  vec4 s = texelFetch(uState, ivec2(gl_FragCoord.xy), 0);
  vec2 id = floor(gl_FragCoord.xy);
  float own = hash12(id + 0.37);
  vec2 v = textureLod(uFlow, toMap(s.xy), 0.0).xy;
  vec2 v2 = textureLod(uFlow, toMap(s.xy + v * uStep * 0.5), 0.0).xy;
  s.xy += v2 * uStep;
  s.z += uAge * (0.7 + 0.6 * own);
  bool lost = any(greaterThan(abs(s.xy), vec2(uAspect, 1.0) * PAD * 0.5));
  if (uFresh > 0.5 || s.z > 1.0 || lost) {
    // begin again on an uneven grid, so the lines stay evenly spread
    vec2 j = hash22(id * 1.7 + floor(uTick * 13.0) * 0.61 + 7.0);
    float n = id.x + id.y * uGrid.x, all = uGrid.x * uGrid.y;
    vec2 g = fract(vec2(n * 0.7548777 + j.x * 0.03, n * 0.5698403 + j.y * 0.03) + hash22(vec2(floor(uTick * 0.2), 3.0)));
    s = vec4((g - 0.5) * vec2(uAspect, 1.0) * 1.16, uFresh > 0.5 ? hash12(id + 9.1) : 0.0, own);
  }
  fragColor = s;
}`;

const LINES = PLACE.replace('uniform float uAspect;', '') + `
uniform sampler2D uState, uFlow;
uniform int uCols;
uniform float uReach, uHw, uBase, uGlow;
uniform vec3 uLow, uMid, uHigh, uLight;
void main() {
  vec4 s = texelFetch(uState, ivec2(gl_InstanceID % uCols, gl_InstanceID / uCols), 0);
  // the line reaches both ways from its own place
  float u = lineU(), h = uReach * (0.6 + 0.8 * s.w) / uSegs, half_ = uSegs * 0.5, along = float(gl_VertexID >> 1) - half_;
  if (along < 0.0) h = -h;
  int k = int(abs(along) + 0.5);
  vec2 p = s.xy, d = vec2(1.0, 0.0);
  vec4 f = vec4(0.0);
  // walk along the flow; one step too many, for the direction at the point itself
  for (int i = 0; i <= k + uZero_; i++) {
    vec2 a = textureLod(uFlow, toMap(p), 0.0).xy;
    f = textureLod(uFlow, toMap(p + a * h * 0.5), 0.0);
    d = f.xy;
    if (i < k) p += d * h;
  }
  float life = smoothstep(0.0, 0.18, s.z) * (1.0 - smoothstep(0.78, 1.0, s.z));
  float taper = smoothstep(0.0, 0.5, u) * (1.0 - smoothstep(0.8, 1.0, u));
  float speed = length(d), lit = f.z;
  vec3 col = ramp(uLow, uMid, uHigh, f.w);
  col = mix(col, uLight, clamp(lit * 0.42 - 0.18, 0.0, 0.55));
  float light = (uBase * (0.45 + 0.55 * s.w) + uGlow * lit) * taper * life * smoothstep(0.0, 0.12, speed);
  silk(p, d, uHw * (0.75 + 0.5 * s.w + 0.75 * min(lit, 1.6)) * (0.4 + 0.6 * taper), 0.0, 0.0, light, col);
}`;

const palettes: Palette[] = [
  // background, low notes, middle notes, high notes, struck
  { id: 'night', name: 'Night ink', colors: ['#070a14', '#3a62e8', '#9fb4ff', '#ffb08a', '#fff2e6'], dark: true },
  { id: 'gold', name: 'Gold leaf', colors: ['#0e0a06', '#b8541e', '#f0b050', '#ffe9b8', '#fffaec'], dark: true },
  { id: 'sea', name: 'Sea glass', colors: ['#030c10', '#1c7fa8', '#4fd8c0', '#e8f0a8', '#f2fff8'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#0f0709', '#c03a6a', '#ff9a90', '#c8b0ff', '#fff0ec'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0e0605', '#d03a1a', '#ff8a3c', '#ffd890', '#fff4dc'], dark: true },
  { id: 'fern', name: 'Fern', colors: ['#060b08', '#2f8a5a', '#b8d070', '#ffe0a0', '#fbffe8'], dark: true },
];

const FORMS = ['River', 'Whirlpool', 'Magnet', 'Wind', 'Stones', 'Flower'];

class Currents implements ArtworkInstance {
  private lines: LightLines;
  private pFlow: Program; private pMove: Program;
  private flow: Target; private state: PingPong;
  private cols: number; private rows: number;
  private hear = new Hear(0.32, 0.4);
  private trail: Trail;
  private pal = palettes[0].colors.map(lin);
  private swirl = new Float32Array(SWIRLS * 4); private size = new Float32Array(SWIRLS); private spinWay = 1;
  private was = new Float32Array(SPEC_N); private rested = new Float32Array(SPEC_N);
  private t = Math.random() * 50; private tick = 0; private form = -1; private next = 0; private gap = 0;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.lines = new LightLines(ctx, 'currents', LINES);
    this.pFlow = ctx.program('currents.flow', FLOW);
    this.pMove = ctx.program('currents.move', MOVE);
    this.cols = ctx.preview ? 24 : 64; this.rows = ctx.preview ? 16 : [14, 22, 32, 32][ctx.tier];
    this.flow = new Target(gl, FW, FH, ctx.caps.floatRT);
    this.state = new PingPong(gl, this.cols, this.rows, ctx.caps.floatRT, false, true);
    this.trail = new Trail(gl, 512);
  }
  resize(w: number, h: number) { this.lines.resize(w, h); }
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }

  /** Where a pitch (0..1) has its place, for the swirls. */
  private place(form: number, x: number, A: number): [number, number] {
    const r = (a: number) => (Math.random() - 0.5) * a;
    if (form === 0) return [(-0.32 + r(0.2)) * A, (x - 0.5) * 0.86 + r(0.02)];
    if (form === 1) { const R = 0.07 + (1 - x) * 0.4 * Math.max(1, A * 0.8), a = Math.random() * 6.283; return [Math.cos(a) * R * 0.95, Math.min(0.42, Math.max(-0.42, Math.sin(a) * R))]; }
    if (form === 2) { const up = Math.random() < 0.5 ? 1 : -1, y = up * (0.02 + 0.4 * Math.pow(1 - x, 1.1)); return A < 1 ? [y * A, r(0.3)] : [r(0.5), y]; }
    if (form === 3) return [(x - 0.5) * 0.88 * A, r(0.7)];
    if (form === 4) return [(x - 0.5) * 0.88 * A, 0.3 + r(0.16)];
    const a = Math.PI * x * (Math.random() < 0.5 ? 1 : -1), R = 0.31 * Math.min(1, A) * (0.9 + r(0.5));
    return [Math.sin(a) * R, -Math.cos(a) * R];
  }

  /** New notes become swirls, a few at a time: the strongest fresh peaks, never two close together. */
  private strike(f: Frame, form: number, A: number, big: number) {
    const { hear, swirl, was, rested } = this, dt = f.dt;
    for (let i = 0; i < SWIRLS; i++) {
      const o = i * 4; if (!swirl[o + 3]) continue;
      swirl[o + 2] += dt / (LIFE * (0.75 + this.size[i] * 2));
      if (swirl[o + 2] >= 1) { swirl[o + 3] = 0; continue; }
      // carried along by the current
      const x = swirl[o], y = swirl[o + 1], r = Math.hypot(x, y) + 1e-3;
      if (form === 0) swirl[o] += dt * 0.15 * this.pace * A * 0.55;
      else if (form === 1) { swirl[o] += -y / r * dt * 0.09 * this.pace; swirl[o + 1] += x / r * dt * 0.09 * this.pace; }
      else if (form === 4) swirl[o + 1] -= dt * 0.13 * this.pace;
      else if (form === 3) swirl[o] += dt * 0.03 * this.pace;
    }
    this.gap -= f.realDt;
    let best = -1, v = 0.42;
    for (let k = 0; k < SPEC_N; k++) {
      rested[k] -= f.realDt;
      const h = hear.hit[k], rise = h - was[k]; was[k] = h;
      if (rise > 0.012 && h > v && rested[k] <= 0 && h >= hear.hit[Math.max(0, k - 1)] && h >= hear.hit[Math.min(SPEC_N - 1, k + 1)]) { v = h; best = k; }
    }
    if (best < 0 || this.gap > 0) return;
    this.gap = 0.09;
    for (let k = Math.max(0, best - 5); k <= Math.min(SPEC_N - 1, best + 5); k++) rested[k] = 0.32;
    const x = best / (SPEC_N - 1), [px, py] = this.place(form, x, A), i = this.next++ % SWIRLS;
    this.spinWay = -this.spinWay;
    swirl.set([px, py, 0.001, this.spinWay * (0.45 + 0.75 * v)], i * 4);
    this.size[i] = (0.15 - 0.09 * x) * big * [1, 0.85, 0.8, 1.15, 0.8, 0.75][form];
  }
  private pace = 1;

  render(f: Frame, out: Target) {
    const { ctx, hear, lines } = this, gl = ctx.gl, P = f.params, rest = f.rest ?? 0, form = Math.round(P.form ?? 0), A = f.aspect, c = this.pal;
    hear.update(f);
    this.trail.push(hear, f.dt);
    const dt = Math.min(f.dt, 0.05);
    this.t += dt * f.motion; this.tick += dt;
    const speed = P.speed ?? 0.5;
    this.pace = (0.45 + 1.1 * speed) * (0.7 + 0.6 * hear.energy) * (1 - 0.5 * rest) * f.motion;
    if (form !== this.form) this.swirl.fill(0);
    this.strike(f, form, A, 0.7 + 0.7 * (P.size ?? 0.5));

    gl.disable(gl.BLEND);
    this.pFlow.use().f('uAspect', A).i('uKind', form).f('uT', this.t).f('uBend', 0.35 + 1.5 * (P.bend ?? 0.5)).f('uScale', P.scale ?? 0.35)
      .f('uSpan', (form === 0 ? 3.4 : 2.6) / (0.45 + 1.1 * speed)).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
    gl.uniform4fv(this.pFlow.loc('uSwirl[0]'), this.swirl);
    this.pFlow.fv('uSwirlR', this.size);
    blit(gl, this.flow);
    this.pMove.use().f('uAspect', A).f('uStep', dt * 0.15 * this.pace * (form === 2 || form === 5 ? 0.3 : 1)).f('uAge', dt / 4.6).f('uTick', this.tick).f('uFresh', form !== this.form ? 1 : 0)
      .f('uGrid', this.cols, this.rows).tex('uState', this.state.read.tex).tex('uFlow', this.flow.tex);
    blit(gl, this.state.write); this.state.swap();
    this.form = form;

    const all = this.cols * this.rows, small = Math.min(1, Math.max(0.42, A / 1.4)), n = Math.round(all * small * (0.25 + 0.75 * (P.lines ?? 0.5))), segs = ctx.preview ? 26 : [36, 48, 64, 72][ctx.tier];
    // many long thick lines share the light that few short thin ones keep for themselves
    const reach = 0.22 + 0.7 * (P.length ?? 0.5), hw = 0.45 + 0.9 * (P.weight ?? 0.4), load = n / small / 1300 * reach / 0.57 * hw / 0.81, share = Math.min(1.9, Math.max(0.35, Math.pow(load, -0.6)));
    lines.begin();
    const p = lines.use(0, segs);
    p.tex('uState', this.state.read.tex).tex('uFlow', this.flow.tex).i('uCols', this.cols)
      .f('uReach', reach).f('uHw', lines.weight * hw)
      .f('uBase', (0.17 + 0.06 * rest) * share).f('uGlow', 0.95 * share)
      .v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uLight', c[4]);
    lines.draw(n, segs);
    lines.end(out, c[0], c[1], c[4], [0, 0, 0.8, 0.02], 1.4);
  }
  dispose() { this.lines.dispose(); this.flow.dispose(); this.state.dispose(); this.trail.dispose(); }
}

export const currents: ArtworkDef = {
  id: 'currents',
  name: 'Currents',
  collection: 'Line',
  blurb: 'Long lines swimming along a current where every pitch has its place. A struck note is a swirl that bends the lines around it and drifts on, glowing.',
  palettes,
  roles: ['Background', 'Low notes', 'Middle notes', 'High notes', 'Struck notes'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Current', hint: 'The shape of the flow', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'bend', label: 'Swirl', hint: 'How strongly a struck note bends the lines', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Swirl size', hint: 'Small eddies or wide ones', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'lines', label: 'Lines', hint: 'How many lines swim in the current', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'length', label: 'Length', hint: 'Short strokes or long threads', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'speed', label: 'Pace', hint: 'How fast the current runs', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Weight', hint: 'Line thickness', min: 0, max: 1, step: 0.01, default: 0.4 },
  ],
  finish: { grain: 0.045, bloom: 0.08, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Currents(ctx),
  variants: [
    { name: 'River', params: { form: 0 }, palette: 'night' },
    { name: 'Whirlpool', params: { form: 1, length: 0.6 }, palette: 'gold' },
    { name: 'Magnet', params: { form: 2, length: 0.6 }, palette: 'ember' },
    { name: 'Wind', params: { form: 3 }, palette: 'sea' },
    { name: 'Stones', params: { form: 4, length: 0.45 }, palette: 'fern' },
    { name: 'Flower', params: { form: 5, length: 0.45 }, palette: 'rose' },
  ],
};
