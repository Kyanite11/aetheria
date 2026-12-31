// Crystals: quartz points grown over a small planet (and into geodes, crowns and caves).
// Every crystal belongs to a pitch. A struck note sends light up through its crystals, root to tip,
// and they grow and settle, so the skyline around the edge is the spectrum.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, TRAIL_GLSL, Trail } from './lib/hear';
import { Mesh, SmoothTarget, lookAt, mul, orbitEye, perspective, setM4, type V3 } from './lib/solid';
import { DEPTH_FRAG, INST, NOISE_FRAG, QUARTZ_FRAG, QUARTZ_VERT, QuartzShapes, RUN, SHAPES, STUDIO_FRAG } from './lib/quartz';
import { Rng, clamp, lerp } from '../lib/rng';

const BANDS = 64;
const MAX = 3600;

const palettes: Palette[] = [
  // background, root, tip, light inside, light inside (treble), rim light
  { id: 'amethyst', name: 'Amethyst', colors: ['#130f1a', '#bfb0dc', '#5f2bb8', '#ffb070', '#ffc9b8', '#8fa8ff'], dark: true },
  { id: 'citrine', name: 'Smoky citrine', colors: ['#17110c', '#d8c4a4', '#b8691c', '#ff9c42', '#ffd08a', '#9fb4c8'], dark: true },
  { id: 'aura', name: 'Aqua aura', colors: ['#0c1419', '#c4dbe2', '#3aa0c8', '#ffc890', '#9ff0ff', '#c79cff'], dark: true },
  { id: 'rose', name: 'Rose quartz', colors: ['#1b1115', '#ecd2d0', '#e08a9a', '#ffb888', '#ffd0dc', '#a8b4e8'], dark: true },
  { id: 'tourmaline', name: 'Tourmaline', colors: ['#0e1512', '#3fa06e', '#d8508a', '#ffc27a', '#ff9ab8', '#8fe0c8'], dark: true },
  { id: 'clear', name: 'Clear quartz', colors: ['#1a130d', '#dcd2c4', '#dfe0dc', '#ffa650', '#ffe0b0', '#a8c4e0'], dark: true },
];

const BACK = PRELUDE + `
uniform vec3 uBg, uSky, uHaze;
uniform float uAspect, uFlat;
uniform vec2 uC;
uniform sampler2D uNoise;
void main() {
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / min(1.0, uAspect) - uC;
  float r = length(q);
  vec3 c = uBg * (0.55 + 0.5 * vUv.y) + uSky * 0.75 * exp(-r * r * 3.2);
  c *= 0.93 + 0.14 * texture(uNoise, q * 0.055 + 0.3).r;
  fragColor = vec4(mix(c, uHaze, uFlat), 1.0);
}`;

// The stone the crystals grow from: the planet's core, the geode's shell with its agate rings, the cave wall.
const ROCK_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec2 aQ;   // pitch, place in the agate (0 inside .. 1 rind, -1 plain rock)
uniform mat4 uVP; uniform mat3 uRot; uniform vec3 uEye; uniform float uShift;
out vec3 vN, vL, vV; out vec2 vQ;
void main() { vL = aP; vec3 w = uRot * (aP + vec3(0.0, 0.0, uShift)); vN = uRot * aN; vV = uEye - w; vQ = aQ; gl_Position = uVP * vec4(w, 1.0); }`;
const ROCK_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec3 vN, vL, vV; in vec2 vQ;
out vec4 fragColor;
uniform sampler2D uBand, uNoise;
uniform vec3 uRootCol, uTipCol, uGlowA, uGlowB, uBg, uHaze, uKeyCol;
uniform float uInner, uHazeK;
${TRAIL_GLSL}
const vec3 KEY = vec3(-0.5145, 0.7203, 0.4654);
float ns(vec2 p) { return texture(uNoise, p / 32.0).r; }
void main() {
  vec3 N = normalize(vN), V = normalize(vV), glow = mix(uGlowA, uGlowB, vQ.x);
  float side = 0.15 + 0.85 * smoothstep(-0.55, 0.9, dot(N, KEY));
  vec3 q = vL * 9.0;
  float gr = ns(q.xy + q.z) * 0.6 + ns(q.yz * 2.3 + q.x) * 0.4;
  float s = textureLod(uBand, vec2((vQ.x * 63.0 + 0.5) / 64.0, 0.5), 0.0).g;
  vec3 col = mix(uRootCol, uTipCol, 0.65) * 0.07 * side * (0.3 + 1.4 * gr) + mix(uTipCol, glow, uHazeK > 0.0 ? 0.15 : 0.5) * s * s * uInner * 0.5 * step(-1.5, vQ.y);
  if (vQ.y > -0.5) {
    // agate: bands laid down one after another, following every bump of the hollow
    float th = atan(vL.y, vL.x), u = vQ.y;
    vec2 c = vec2(cos(th), sin(th));
    float bump = (ns(c * 5.0 + 9.0) - 0.5) * 0.11 + (ns(c * 14.0 + u * 2.0) - 0.5) * 0.035;
    float v = u + bump * smoothstep(0.0, 0.25, u) * (1.0 - 0.5 * u);
    float w = fwidth(v) * 1.5;
    float broad = ns(vec2(v * 9.0, 3.5)), fine = ns(vec2(v * 34.0, 11.5)), hair = ns(vec2(v * 95.0, 21.5));
    hair = mix(hair, 0.5, smoothstep(0.003, 0.009, w));
    float clear = smoothstep(0.35, 0.7, broad);
    vec3 stone = mix(uTipCol * 0.55, uRootCol, smoothstep(0.25, 0.75, fine * 0.65 + broad * 0.35));
    stone = mix(stone, uRootCol * 1.1, 0.5 * smoothstep(0.55, 0.8, hair));
    stone = mix(stone, uBg * 1.5, 0.55 * smoothstep(0.62, 0.8, broad));
    col = stone * (0.10 + 0.26 * side) * (0.75 + 0.5 * hair);
    // polished: a soft sheen, and light soaking outwards through the bands
    vec3 R = reflect(-V, N);
    col += uKeyCol * 0.14 * pow(max(dot(R, KEY), 0.0) + 1e-3, 6.0);
    vec2 tr = trail(vQ.x, 0.35 + v * 1.7);
    col += (stone * 0.6 + 0.4 * glow) * glow * (pow(tr.g + 1e-4, 1.3) * 1.1 + tr.r * tr.r * 0.10) * uInner * (0.35 + 0.9 * clear) * (0.5 + hair) * (1.0 - 0.75 * u);
    // the rind
    float edge = u + bump * 0.6 + (gr - 0.5) * 0.02;
    col = mix(col, mix(uTipCol, uRootCol, 0.35) * (0.05 + 0.12 * side) * (0.35 + 1.3 * gr), smoothstep(0.915 - w, 0.93 + w, edge));
    col *= 1.0 - 0.5 * smoothstep(0.02, 0.0, abs(edge - 0.918));
    col *= 0.35 + 0.65 * smoothstep(0.0, 0.12, u);
  }
  col = mix(uHaze, col, exp(-uHazeK * max(0.0, length(vV) - 0.8)));
  fragColor = vec4(max(col, 0.0), 1.0);
}`;

const FINAL = PRELUDE + `
uniform sampler2D uSrc;
void main() { fragColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;
// a dark polished floor: the mirrored crystals drown in it
const FLOOR = PRELUDE + `
uniform vec3 uBg, uSky;
uniform float uAspect, uA;
void main() {
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / min(1.0, uAspect);
  float r = dot(q, q);
  fragColor = vec4((uBg * (0.55 + 0.5 * vUv.y) + uSky * 0.75 * exp(-r * 3.2)), uA);
}`;

const G = Math.PI * (3 - Math.sqrt(5)), TAU = Math.PI * 2;
const unit = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

interface Grow { R: number; len: number; pitch: number; rank?: number; up?: V3; delay?: number; lead?: number; reach?: number; pale?: number; shape?: number; roll?: number; seed?: number }
/** What a form is made of: its crystals, and the stone they stand on. */
class Bed {
  d = new Float32Array(MAX * INST); n = 0;
  rock: number[] = [];
  constructor(public rng: Rng) {}
  add(root: V3, axis: V3, o: Grow) {
    if (this.n >= MAX) return;
    const r = this.rng, u = o.up ?? axis;
    this.d.set([...root, o.R, ...unit(axis), o.roll ?? r.next() * TAU, o.len, clamp(o.pitch), o.shape ?? r.int(0, SHAPES - 1), o.rank ?? 0, ...unit(u), o.delay ?? 0, o.lead ?? 1, o.seed ?? r.next(), o.reach ?? 1, o.pale ?? 0], this.n++ * INST);
  }
  /** A direction leaning away from a by a random amount. */
  tilt(a: V3, k: number): V3 { const r = this.rng; return unit([a[0] + r.gauss() * k, a[1] + r.gauss() * k, a[2] + r.gauss() * k]); }
  /** A grid of rock: p(i, j) gives position, normal, pitch, agate coordinate. */
  sheet(nu: number, nv: number, p: (u: number, v: number) => [V3, V3, number, number]) {
    const put = (i: number, j: number) => { const [a, b, c, d] = p(i / nu, j / nv); this.rock.push(...a, ...b, c, d); };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { put(i, j); put(i + 1, j); put(i + 1, j + 1); put(i, j); put(i + 1, j + 1); put(i, j + 1); }
  }
  ball(c: V3, r: V3, pitch: (d: V3) => number) {
    this.sheet(64, 40, (u, v) => { const a = u * TAU, t = v * Math.PI, d: V3 = [Math.cos(a) * Math.sin(t), Math.cos(t), Math.sin(a) * Math.sin(t)]; return [[c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], unit([d[0] / r[0], d[1] / r[1], d[2] / r[2]]), pitch(d), -1]; });
  }
}

/** Bass on top of the globe, treble at the bottom; clusters of points with fine ones between them. */
function planet(b: Bed) {
  const rng = b.rng;
  const spot = (i: number, n: number, jit: number): V3 => {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * G;
    return unit([Math.cos(a) * r + rng.gauss() * jit, y + rng.gauss() * jit, Math.sin(a) * r + rng.gauss() * jit]);
  };
  const pitchOf = (p: V3) => 0.5 - Math.asin(clamp(p[1], -1, 1)) / Math.PI;
  const lean = (p: V3, c: V3, k: number): V3 => b.tilt([p[0] + (p[0] - c[0]) * k, p[1] + (p[1] - c[1]) * k, p[2] + (p[2] - c[2]) * k], 0.09);
  const N = 128;
  for (let i = 0; i < N; i++) {
    const c = spot(i, N, 0.05), x = pitchOf(c), big = lerp(1, 0.46, Math.pow(x, 0.8)) * rng.range(0.75, 1.2), delay = rng.next() * 0.08;
    b.add(c, lean(c, c, 0), { R: 0.084 * big * rng.range(0.85, 1.15), len: 0.54 * big * (rng.chance(0.16) ? 1.35 : 1), pitch: x, rank: rng.next() * 0.25, up: c, delay });
    const t = unit(cross(c, Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), u = cross(c, t), m = rng.int(5, 9);
    for (let k = 0; k < m; k++) {
      const s = 0.12 * big * rng.range(0.7, 1.5), a = rng.next() * TAU, ca = Math.cos(a) * s, sa = Math.sin(a) * s;
      const p = unit([c[0] + t[0] * ca + u[0] * sa, c[1] + t[1] * ca + u[1] * sa, c[2] + t[2] * ca + u[2] * sa]), f = rng.range(0.35, 0.8);
      b.add(p, lean(p, c, rng.range(1.2, 3.2)), { R: 0.057 * big * f * rng.range(0.8, 1.5), len: 0.5 * big * f, pitch: pitchOf(p), rank: 0.1 + rng.next() * 0.7, up: p, delay: delay + 0.05 + rng.next() * 0.08, lead: 0.75, reach: 0.9, pale: 0.2 });
    }
  }
  const D = 2100;
  for (let i = 0; i < D; i++) {
    const p = spot(i, D, 0.02), x = pitchOf(p), f = lerp(1, 0.7, x) * rng.range(0.6, 1.3);
    b.add(p, b.tilt(p, 0.14), { R: 0.056 * f, len: 0.16 * f, pitch: x, rank: rng.next() * 0.6, up: p, delay: rng.next() * 0.1, lead: 0.5, reach: 0.5, pale: 0.5 });
  }
  b.ball([0, 0, 0], [0.985, 0.985, 0.985], pitchOf);
}

/** A cut geode, looked into: the scale runs around the hollow, bass at the bottom, treble at the top. */
const rim = (a: number) => 1 + 0.06 * Math.sin(2 * a + 1) + 0.045 * Math.sin(3 * a + 2.4) + 0.025 * Math.sin(5 * a + 0.6);
const rind = (a: number) => rim(a) + 0.5 + 0.07 * Math.sin(2 * a + 4) + 0.03 * Math.sin(7 * a) + 0.015 * Math.sin(13 * a + 1);
/** Pitch around a ring: low at the bottom, high at the top, the same on both sides. */
const around = (a: number) => { let d = Math.abs(((a + Math.PI / 2) % TAU + TAU) % TAU); if (d > Math.PI) d = TAU - d; return 0.02 + 0.96 * d / Math.PI; };
const BOWL = 1.35;
function geode(b: Bed) {
  const rng = b.rng;
  const at = (a: number, t: number): [V3, V3] => {
    const r = rim(a), c = Math.cos(t), s = Math.sin(t);
    return [[Math.cos(a) * r * c, Math.sin(a) * r * c, -s * BOWL], unit([-Math.cos(a) * c * BOWL, -Math.sin(a) * c * BOWL, s])];
  };
  // light starts deep in the hollow, runs out along the wall and on through the agate
  const add = (a: number, t: number, size: number, thick: number, k: Partial<Grow>) => {
    const [w, n] = at(a, t), p: V3 = [w[0] * 1.045, w[1] * 1.045, w[2] * 1.02], x = around(a), f = size * lerp(1.12, 0.62, x);
    // the points lean out towards us a little
    const ax = b.tilt([n[0], n[1], n[2] + 0.12 + 0.25 * Math.sin(t)], 0.13);
    b.add(p, ax, { R: thick * f, len: 0.42 * f, pitch: x, up: n, delay: 0.32 * (1 - t / 1.57) + rng.next() * 0.05, ...k });
  };
  for (let i = 0; i < 118; i++) add((i + rng.range(-0.3, 0.3)) / 118 * TAU, 0.09 + 0.12 * rng.next(), rng.range(0.75, 1.3) * (i % 4 === 0 ? 1.25 : 0.85), 0.088, { rank: (i % 4) * 0.14, reach: 1.15 });
  const N = 520;
  for (let i = 0; i < N; i++) { const t = Math.asin((i + 0.5) / N); add(i * G * 1.0, t * 0.97 + 0.02, rng.range(0.4, 1.05), 0.085, { rank: rng.next() * 0.8, lead: 0.85, reach: 0.8, pale: 0.2 }); }
  const D = 1700;
  for (let i = 0; i < D; i++) { const t = Math.asin((i + 0.5) / D); add(i * G + 1.3, t * 0.98 + 0.01, rng.range(0.16, 0.4), 0.13, { rank: rng.next() * 0.6, lead: 0.5, reach: 0.4, pale: 0.5 }); }
  b.sheet(96, 24, (u, v) => { const [p, n] = at(u * TAU, v * 1.5707); return [p, n, around(u * TAU), -1]; });
  b.sheet(256, 12, (u, v) => { const a = u * TAU, r = lerp(rim(a) * 0.99, rind(a), v); return [[Math.cos(a) * r, Math.sin(a) * r, 0.0], [0, 0, 1], around(a), v]; });
  // the rough outside of the stone, seen when it turns
  b.sheet(128, 12, (u, v) => { const a = u * TAU, t = v * 1.5707, r = rind(a) * Math.cos(t), l = 0.995 - 0.03 * Math.sin(t) * (1 + Math.sin(a * 9 + t * 7)); return [[Math.cos(a) * r * l, Math.sin(a) * r * l, -Math.sin(t) * 1.9 * l], unit([Math.cos(a) * Math.cos(t), Math.sin(a) * Math.cos(t), -Math.sin(t)]), around(a), -2]; });
}

/** A crystal cave without an end; light runs away from us, along the walls. */
function cave(b: Bed) {
  const rng = b.rng, W = TAU / RUN;
  const wall = (a: number, z: number) => 1.12 + 0.1 * Math.sin(2 * a + z * W) + 0.07 * Math.sin(3 * a - z * 2 * W + 1);
  const add = (a: number, z: number, size: number, thick: number, k: Partial<Grow>) => {
    const r = wall(a, z), n: V3 = [-Math.cos(a), -Math.sin(a), 0], x = around(a), f = size * lerp(1.1, 0.65, x);
    // rooted well inside the rock, so no crystal ever shows where it ends
    const sink = 1.1 * thick * f + 0.03;
    b.add([-n[0] * (r + sink), -n[1] * (r + sink), z], b.tilt([n[0], n[1], 0.25], 0.13), { R: thick * f, len: 0.5 * f + sink, pitch: x, up: n, delay: rng.next() * 0.05, ...k });
  };
  b.sheet(72, 90, (u, v) => { const a = u * TAU, z = -v * RUN, r = wall(a, z) * 1.01; return [[Math.cos(a) * r, Math.sin(a) * r, z], [-Math.cos(a), -Math.sin(a), 0], around(a), -1]; });
  // each big one stands in a collar of small ones
  for (let i = 0; i < 560; i++) {
    const a = i * G, z = -RUN * ((i * 0.7549) % 1), s = rng.range(0.55, 1.1) * (rng.chance(0.12) ? 1.4 : 1), rank = rng.next() * 0.85;
    add(a, z, s, 0.09, { rank, reach: 0.9 });
    for (let k = 0; k < 3; k++) { const q = (k + rng.next() * 0.7) / 3 * TAU, d = 0.115 * s; add(a + Math.cos(q) * d, z + Math.sin(q) * d, s * rng.range(0.3, 0.55), 0.15, { rank: Math.min(rank, 0.6), lead: 0.7, reach: 0.6, pale: 0.2 }); }
  }
  for (let i = 0; i < 1360; i++) add(i * G + 0.5, -RUN * ((i * 0.7549 + 0.31) % 1), rng.range(0.2, 0.46), 0.19, { rank: rng.next() * 0.5, lead: 0.5, reach: 0.4, pale: 0.3 });
}

/** One tall point on a bed of small ones. The whole scale is stacked inside it, bass at the root, treble at the tip. */
function point(b: Bed) {
  const rng = b.rng, c: V3 = [0, -1.12, 0], r: V3 = [0.9, 0.17, 0.8], pitchOf = (d: V3) => clamp((Math.atan2(d[2], d[0]) / TAU + 1) % 1);
  b.add([0, -1.05, 0], [0.03, 1, 0.02], { R: 0.35, len: 2.2, pitch: 0.3, shape: 2, up: [0, 1, 0], reach: 0, pale: -1, roll: 0.35, seed: 0.37 });
  const put = (d: V3, k: Partial<Grow> & { len: number; R: number }, sp: number) => {
    const p: V3 = [c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], n = unit([d[0] / r[0], d[1] / r[1], d[2] / r[2]]);
    b.add(p, b.tilt([n[0] * 0.7 + d[0] * sp, n[1], n[2] * 0.7 + d[2] * sp], 0.1), { pitch: pitchOf(d), up: n, ...k });
  };
  const N = 54;
  for (let i = 0; i < N; i++) {
    const a = i * G, q = 0.42 + 0.5 * (i / N) + rng.gauss() * 0.04, s = Math.pow(1 - i / N, 0.6) * rng.range(0.55, 1.15) + 0.12;
    put([Math.cos(a) * q, Math.sqrt(Math.max(0, 1 - q * q)), Math.sin(a) * q], { R: 0.1 * s + 0.02, len: 0.78 * s + 0.1, rank: 0.8 * i / N, delay: rng.next() * 0.06, lead: 0.95, reach: 0.9, pale: 0.2 }, 0.35);
  }
  const D = 620;
  for (let i = 0; i < D; i++) {
    const y = 0.98 - 1.3 * (i + 0.5) / D, q = Math.sqrt(1 - y * y), a = i * G + 0.7, f = rng.range(0.6, 1.4);
    put([Math.cos(a) * q, y, Math.sin(a) * q], { R: 0.04 * f, len: 0.13 * f, rank: rng.next() * 0.55, delay: rng.next() * 0.1, lead: 0.6, reach: 0.6, pale: 0.5 }, 0.1);
  }
  b.ball(c, [r[0] * 0.98, r[1] * 0.98, r[2] * 0.98], pitchOf);
}

/** A crown on dark glass: a ring of points is the scale, and two smaller rings answer a moment later. */
function crown(b: Bed) {
  const rng = b.rng, up: V3 = [0, 1, 0];
  // bass at the back, where the tall ones don't hide anything
  const add = (a: number, r: number, h: number, thick: number, k: Partial<Grow>) => {
    const x = around(a), f = h * lerp(1, 0.42, Math.pow(x, 0.9)), c = Math.cos(a), s = Math.sin(a);
    b.add([c * r, -0.01, s * r], b.tilt([c * 0.1, 1, s * 0.1], 0.03), { R: thick * lerp(1, 0.62, x), len: f, pitch: x, up, ...k });
  };
  const N = 72;
  for (let i = 0; i < N; i++) add(i / N * TAU, 1, 0.62 * rng.range(0.88, 1.1), 0.046, { rank: (i % 2) * 0.3, reach: 1.5 });
  for (let i = 0; i < 96; i++) add((i + 0.5) / 96 * TAU, 1.2 + rng.gauss() * 0.012, 0.34 * rng.range(0.7, 1.2), 0.036, { rank: 0.1 + (i % 3) * 0.2, delay: 0.16, lead: 0.9, reach: 1.2 });
  for (let i = 0; i < 128; i++) add((i + 0.5) / 128 * TAU, 1.36 + rng.gauss() * 0.02, 0.15 * rng.range(0.6, 1.3), 0.027, { rank: 0.2 + rng.next() * 0.5, delay: 0.32, lead: 0.8, reach: 1 });
  for (let i = 0; i < 110; i++) add((i + 0.5) / 110 * TAU, 0.86 + rng.gauss() * 0.015, 0.2 * rng.range(0.5, 1.3), 0.03, { rank: 0.2 + rng.next() * 0.5, delay: 0.1, lead: 0.8, reach: 1 });
  for (let i = 0; i < 700; i++) add(i * G, 0.8 + 0.66 * ((i * 0.7549) % 1), 0.07 * rng.range(0.4, 1.3), 0.026 * rng.range(0.6, 1.2), { rank: rng.next() * 0.8, delay: 0.2, lead: 0.5, reach: 0.6, pale: 0.4 });
}

/** A snowflake of quartz: bass in the middle, treble at the ends of the six arms. */
function flake(b: Bed) {
  const rng = b.rng, R = 1.45;
  // one arm, grown once and repeated six times, as in the real thing
  const twigs: { q: number; len: number; dir: number; side: number; R: number; z: number }[] = [];
  for (let i = 0; i < 13; i++) {
    const q = 0.2 + 0.78 * (i / 12), env = Math.sin(Math.PI * Math.pow(q, 0.8)) * (0.72 + 0.28 * Math.cos(i * 2.1));
    for (const side of [-1, 1]) twigs.push({ q: q * R * 0.9, len: Math.min(0.1 + 0.46 * env, 0.62 * q * R * 0.9), dir: Math.PI / 3, side, R: 0.024 + 0.026 * env, z: 0 });
  }
  for (let arm = 0; arm < 6; arm++) {
    const a = arm / 6 * TAU + Math.PI / 6, c = Math.cos(a), s = Math.sin(a);
    const at = (r: number): V3 => [c * r, s * r, 0];
    for (let i = 0; i < 5; i++) { const r = i * 0.27 * 1.02, x = r / R; b.add(at(r), [c, s, 0], { R: lerp(0.085, 0.045, i / 4), len: 0.42, pitch: x + 0.06, up: [0, 0, 1], delay: x * 0.35, reach: i === 4 ? 1.4 : 0.15, roll: Math.PI / 6 }); }
    for (const t of twigs) {
      const da = a + t.side * t.dir, x = t.q / R;
      b.add(at(t.q), [Math.cos(da), Math.sin(da), 0], { R: t.R, len: t.len, pitch: x, up: [0, 0, 1], delay: x * 0.35, reach: 0.9, rank: ((t.q * 37) % 1) * 0.5, lead: 0.95, roll: Math.PI / 6 });
    }
    // fine points standing off the arms, towards and away from us
    for (let i = 0; i < 46; i++) { const r = 0.12 + 1.2 * (i / 46), f = rng.range(0.5, 1.2) * (1.1 - 0.55 * r); b.add(at(r), b.tilt([c * 0.35, s * 0.35, i % 2 ? 1 : -1], 0.3), { R: 0.024 * f, len: 0.17 * f, pitch: r / R, delay: r / R * 0.35, rank: 0.15 + rng.next() * 0.7, lead: 0.8, reach: 0.9, pale: 0.2 }); }
  }
  for (let i = 0; i < 90; i++) { const y = 1 - 2 * (i + 0.5) / 90, q = Math.sqrt(1 - y * y), d: V3 = [Math.cos(i * G) * q, Math.sin(i * G) * q, y]; b.add([0, 0, 0], d, { R: 0.035, len: 0.24 * rng.range(0.6, 1.2) * (0.5 + 0.5 * Math.abs(y)) + 0.05, pitch: 0.03 + 0.08 * rng.next(), rank: rng.next() * 0.7, reach: 0.8 }); }
}

const PLANET = 0, GEODE = 1, CAVE = 2, POINT = 3, CROWN = 4, FLAKE = 5;
const FORMS = [planet, geode, cave, point, crown, flake];

class Crystals implements ArtworkInstance {
  private pD: Program; private pG: Program; private pB: Program; private pR: Program; private pF: Program; private pS: Program; private pN: Program; private pW: Program;
  private shapes: QuartzShapes; private bed: Mesh; private rock: Mesh | null = null;
  private studio: Target; private noise: Target; private baked = '';
  private n = 0; private form = -1;
  private rt: SmoothTarget | null = null;
  private hear = new Hear(0.4, 0.6);
  private trail: Trail;
  private soft1 = { spec: new Float32Array(BANDS), hit: new Float32Array(BANDS) };
  private soft = { spec: new Float32Array(BANDS), hit: new Float32Array(BANDS) } as Pick<Hear, 'spec' | 'hit'>;
  private band: WebGLTexture; private bd = new Float32Array(BANDS * 4);
  private g = new Float32Array(BANDS); private gv = new Float32Array(BANDS); private sp = new Float32Array(BANDS);
  private yaw = 0; private t = 0; private fly = 0; private pal = palettes[0]; private w = 0; private h = 0;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pD = ctx.program('crystals.depth', DEPTH_FRAG, QUARTZ_VERT);
    this.pG = ctx.program('crystals.glass', QUARTZ_FRAG, QUARTZ_VERT);
    this.pB = ctx.program('crystals.back', BACK);
    this.pR = ctx.program('crystals.rock', ROCK_FRAG, ROCK_VERT);
    this.pF = ctx.program('crystals.final', FINAL);
    this.pS = ctx.program('crystals.studio', STUDIO_FRAG);
    this.pN = ctx.program('crystals.noise', NOISE_FRAG);
    this.pW = ctx.program('crystals.floor', FLOOR);
    this.shapes = new QuartzShapes(gl);
    this.bed = this.shapes.mesh(MAX);
    this.studio = new Target(gl, 512, 512, ctx.caps.floatRT);
    this.noise = new Target(gl, 256, 256, false, true, gl.REPEAT);
    this.trail = new Trail(gl, 256);
    this.band = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.band);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, BANDS, 1, 0, gl.RGBA, gl.FLOAT, this.bd);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h && this.rt) return;
    this.w = w; this.h = h;
    this.rt?.dispose();
    const k = this.ctx.tier >= 2 || this.ctx.preview ? 1 : 0.8, gl = this.ctx.gl;
    this.rt = new SmoothTarget(gl, Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), this.ctx.caps.floatRT, 4);
    // the glass looks through to the last picture, softly: it needs mipmaps
    gl.bindTexture(gl.TEXTURE_2D, this.rt.tex); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.rt.out.clear();
  }
  setPalette(p: Palette) { this.pal = p; }
  private listen(f: Frame) {
    const H = this.hear, dt = Math.min(0.05, f.realDt);
    H.update(f);
    // the front of the climbing light is soft: a fast but rounded attack
    const q = 1 - Math.exp(-dt / 0.05), a = this.soft1, b = this.soft, rest = f.rest ?? 0;
    for (let k = 0; k < BANDS; k++) {
      // in silence a slow, faint light keeps wandering up and down the scale
      const idle = rest * (0.15 + 0.27 * (0.5 + 0.5 * Math.sin(k * 0.2 - this.t * 0.5)) ** 2);
      a.hit[k] += (Math.max(H.hit[k], idle) - a.hit[k]) * q; a.spec[k] += (H.spec[k] - a.spec[k]) * q;
      b.hit[k] += (a.hit[k] - b.hit[k]) * q; b.spec[k] += (a.spec[k] - b.spec[k]) * q;
      // each pitch grows on a spring: quick up, a small overshoot, a slow settle
      const want = Math.max(idle * 0.9, Math.min(1, 0.75 * H.spec[k] + 0.45 * H.hit[k])), up = want > this.g[k], w = up ? 15 : 5.5, z = up ? 0.7 : 0.95;
      this.gv[k] += ((want - this.g[k]) * w * w - 2 * z * w * this.gv[k]) * dt;
      this.g[k] = clamp(this.g[k] + this.gv[k] * dt, -0.1, 1.25);
    }
    this.trail.push(b as Hear, f.realDt);
    for (let k = 0; k < BANDS; k++) {
      let s = 0, q = 0;
      for (let j = -5; j <= 5; j++) { const i = k + j; if (i < 0 || i >= BANDS) continue; const w = Math.exp(-j * j / 9); s += w * (b.hit[i] + 0.12 * b.spec[i]); q += w; }
      this.sp[k] = s / q;
      this.bd[k * 4] = this.g[k]; this.bd[k * 4 + 1] = this.sp[k]; this.bd[k * 4 + 2] = b.spec[k]; this.bd[k * 4 + 3] = b.hit[k];
    }
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.band); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BANDS, 1, gl.RGBA, gl.FLOAT, this.bd);
  }
  private build(form: number) {
    const b = new Bed(new Rng(11));
    FORMS[form](b);
    this.n = b.n; this.bed.setInstances(b.d, b.n); this.form = form;
    this.rock?.dispose(); this.rock = b.rock.length ? new Mesh(this.ctx.gl, new Float32Array(b.rock), [3, 3, 2]) : null;
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, rt = this.rt!, P = f.params, form = clamp(Math.round(P.form ?? 0), 0, FORMS.length - 1);
    if (form !== this.form) this.build(form);
    this.listen(f);
    this.t += f.dt * f.motion;
    this.yaw += f.dt * (0.05 + 0.06 * this.hear.energy) * f.motion;
    this.fly = (this.fly + f.dt * (0.12 + 0.35 * this.hear.energy) * f.motion) % RUN;
    const c = this.pal.colors.map(lin), mixc = (k: (i: number) => number) => [0, 1, 2].map(k) as V3;
    const sky = mixc((i) => c[0][i] * 1.6 + 0.035 * c[5][i] + 0.02 * c[2][i]);
    const warm = mixc((i) => lerp([1, 0.965, 0.92][i], c[4][i], 0.12));
    const haze = mixc((i) => c[0][i] * 1.5 + 0.045 * c[2][i] + 0.012 * c[5][i]);
    const key = JSON.stringify([c[0], c[2], c[4], c[5]]);
    if (this.baked !== key) {
      if (!this.baked) { this.pN.use(); blit(gl, this.noise); }
      this.pS.use().v3('uBg', c[0]).v3('uSky', sky).v3('uKeyCol', warm).v3('uRimCol', c[5]); blit(gl, this.studio);
      gl.bindTexture(gl.TEXTURE_2D, this.studio.tex); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.baked = key;
    }

    // camera, one framing per form
    const oy = f.orbit.yaw, op = f.orbit.pitch, zoom = lerp(0.78, 1.35, P.zoom ?? 0.51) * (f.orbit.zoom ?? 1), tilt = P.tilt ?? 0.4, wide = f.aspect;
    let fov = 0.92, eye: V3 = [0, 0, 1], at: V3 = [0, 0, 0], ya = 0, ti = 0, ro = 0;
    const back = (half: number, halfW: number, z: number) => Math.max(half, halfW / wide) / (Math.tan(fov / 2) * z);
    if (form === PLANET) { eye = [0, 0.12, back(1.95, 1.75, zoom) + 0.35]; at = [0, 0.12, 0]; ya = this.yaw + oy; ti = lerp(-0.2, 1.1, tilt) + op; }
    else if (form === GEODE) {
      fov = 0.8; eye = [0, 0, back(1.66, 1.6, zoom) + 0.1];
      const bend = (x: number, m: number) => m * Math.tanh(x / m);
      ya = bend(oy + 0.13 * Math.sin(this.t * 0.11), 1.1); ti = bend(op + (tilt - 0.4) * 0.8 + 0.07 * Math.sin(this.t * 0.083 + 1), 0.9); ro = 0.05 * Math.sin(this.t * 0.05);
    } else if (form === CAVE) {
      fov = 1.05 / Math.min(1.25, Math.max(0.8, zoom)); const y = 0.7 * Math.sin(oy) + 0.12 * Math.sin(this.t * 0.13), p = 0.6 * op + (tilt - 0.4) * 0.5 + 0.06 * Math.sin(this.t * 0.17 + 2);
      eye = [0.1 * Math.sin(this.t * 0.09), 0.08 * Math.sin(this.t * 0.12), -0.05]; at = [eye[0] + Math.sin(y), eye[1] + p, eye[2] - Math.cos(y)];
    } else if (form === POINT) { fov = 0.62; at = [0, -0.12, 0]; eye = [0, -0.12, back(1.72, 1.3, zoom)]; ya = this.yaw * 0.8 + oy; ti = lerp(-0.05, 0.75, tilt) + clamp(op, -0.5, 0.9); }
    else if (form === CROWN) { fov = 0.62; at = [0, 0.14, 0]; eye = orbitEye(at, back(1.62, 1.95, zoom), 0, clamp(lerp(0.16, 1.05, tilt) + op, 0.1, 1.45)); ya = oy + 0.5 * Math.sin(this.t * 0.04); }
    else { fov = 0.62; eye = [0, 0, back(1.95, 1.85, zoom)]; ya = 0.55 * Math.sin(this.t * 0.13) + oy; ti = (tilt - 0.4) * 1.2 + 0.3 * Math.sin(this.t * 0.1 + 1) + op; ro = this.yaw * 0.7; }
    const near = form === CAVE ? 0.02 : 0.1, vp = mul(perspective(fov, wide, near, 40), lookAt(eye, at));
    // turn: roll in the picture plane, then yaw, then tilt
    const cy = Math.cos(ya), sy = Math.sin(ya), cx = Math.cos(ti), sx = Math.sin(ti), cz = Math.cos(ro), sz = Math.sin(ro);
    const X: V3 = [cy, sx * sy, -cx * sy], Y: V3 = [0, cx, sx], Z: V3 = [sy, -sx * cy, cx * cy];
    const rot = new Float32Array([...mixc((i) => X[i] * cz + Y[i] * sz), ...mixc((i) => Y[i] * cz - X[i] * sz), ...Z]);
    const hazeK = form === CAVE ? 0.5 : form === CROWN ? 0.35 / Math.hypot(...eye) : 0, sharp = lerp(0.75, 2.3, P.sharp ?? 0.4), inner = lerp(0.2, 1.5, P.inner ?? 0.62);
    const pxA = 2 * Math.tan(fov / 2) / rt.h;

    rt.begin(0, 0, 0, 1);
    gl.disable(gl.DEPTH_TEST);
    this.pB.use().tex('uNoise', this.noise.tex).f('uAspect', wide).f('uC', 0, 0).f('uFlat', form === CAVE ? 1 : 0).v3('uBg', c[0]).v3('uSky', sky).v3('uHaze', haze);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    const place = (p: Program, flip: number) => {
      this.shapes.bind(p.use().tex('uBand', this.band), sharp);
      setM4(gl, p.loc('uVP'), vp); gl.uniformMatrix3fv(p.loc('uRot'), false, rot);
      p.v3('uEye', eye).f('uHeight', lerp(0.62, 1.65, P.height ?? 0.42)).f('uReach', lerp(0.25, 1.3, P.reach ?? 0.6)).f('uCount', lerp(form === CAVE ? 0.55 : 0.34, 1.06, P.count ?? 0.67)).f('uThick', lerp(0.6, 1.6, P.thick ?? 0.4))
        .f('uHide', form === PLANET ? 0.97 : 0).f('uWrap', form === CAVE ? RUN : 0).f('uTravel', this.fly).f('uFlip', flip).f('uFar', form === CAVE ? 0.16 : 0);
      return p;
    };
    if (this.rock) {
      const p = this.pR.use().tex('uBand', this.band).tex('uNoise', this.noise.tex).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head)
        .v3('uEye', eye).v3('uRootCol', c[1]).v3('uTipCol', c[2]).v3('uGlowA', c[3]).v3('uGlowB', c[4]).v3('uBg', c[0]).v3('uHaze', haze).v3('uKeyCol', warm).f('uInner', inner).f('uHazeK', hazeK);
      setM4(gl, p.loc('uVP'), vp); gl.uniformMatrix3fv(p.loc('uRot'), false, rot);
      for (const s of form === CAVE ? [this.fly - RUN, this.fly] : [0]) { gl.uniform1f(p.loc('uShift'), s); this.rock.draw(); }
    }
    gl.enable(gl.CULL_FACE);
    const crystals = (flip: number) => {
      // depth first, then every pixel is shaded once
      gl.cullFace(flip ? gl.FRONT : gl.BACK);
      gl.colorMask(false, false, false, false); gl.depthMask(true);
      place(this.pD, flip); this.bed.draw(this.n);
      gl.colorMask(true, true, true, true); gl.depthMask(false);
      place(this.pG, flip).tex('uTrail', this.trail.tex).tex('uPrev', rt.tex).tex('uStudio', this.studio.tex).tex('uNoise', this.noise.tex).f('uTrailHead', ...this.trail.head)
        .v3('uSky', sky).v3('uKeyCol', warm).v3('uRootCol', c[1]).v3('uTipCol', c[2]).v3('uGlowA', c[3]).v3('uGlowB', c[4]).v3('uHaze', haze)
        .f('uClear', P.clear ?? 0.5).f('uInner', inner).f('uClimb', form === GEODE || form === CAVE ? 0.4 : form === FLAKE ? 0.3 : 0.6).f('uPx', pxA).f('uNear', form === CAVE ? 1 : 0).f('uIrid', this.pal.id === 'aura' ? (form === CAVE ? 0.4 : 0.75) : 0).f('uHazeK', hazeK)
        .f('uCrowd', [2.2, 2.6, 2.6, 2.6, 4, 9][form]).i('uBounce', this.ctx.preview || this.ctx.tier < 1 || flip || form === CAVE ? 2 : 3);
      this.bed.draw(this.n);
      gl.depthMask(true);
    };
    if (form === CROWN) {
      crystals(1);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.pW.use().v3('uBg', c[0]).v3('uSky', sky).f('uAspect', wide).f('uA', 0.72); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    crystals(0);
    rt.end();
    gl.bindTexture(gl.TEXTURE_2D, rt.tex); gl.generateMipmap(gl.TEXTURE_2D);
    this.pF.use().tex('uSrc', rt.tex);
    blit(gl, out);
  }
  dispose() {
    const gl = this.ctx.gl;
    this.rt?.dispose(); this.shapes.dispose(); this.bed.dispose(); this.rock?.dispose(); this.trail.dispose(); this.studio.dispose(); this.noise.dispose(); gl.deleteTexture(this.band);
  }
}

export const crystals: ArtworkDef = {
  id: 'crystals',
  name: 'Crystals',
  collection: 'Form',
  blurb: 'A small planet grown over with quartz. Every crystal has its own note: when it plays, light climbs through it and it grows, so the skyline is the music.',
  palettes,
  roles: ['Background', 'Root', 'Tip', 'Light (bass)', 'Light (treble)', 'Rim light'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'How the crystals have grown', min: 0, max: 5, step: 1, default: 0, hidden: true },
    { id: 'count', label: 'Crystals', hint: 'How many have grown', min: 0, max: 1, step: 0.01, default: 0.67 },
    { id: 'height', label: 'Height', hint: 'Short stubs to tall spires', min: 0, max: 1, step: 0.01, default: 0.42 },
    { id: 'sharp', label: 'Sharpness', hint: 'Blunt tips to long needles', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'clear', label: 'Clarity', hint: 'Cloudy mineral to clear glass', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'inner', label: 'Inner light', hint: 'How brightly a note glows inside its crystals', min: 0, max: 1, step: 0.01, default: 0.62 },
    { id: 'reach', label: 'Growth', hint: 'How far a crystal grows when its note plays', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'zoom', label: 'Zoom', hint: 'How close the camera is', min: 0, max: 1, step: 0.01, default: 0.51, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look from the side or onto the top', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
  ],
  finish: { grain: 0.03, bloom: 0.09, vignette: 0.2, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Crystals(ctx),
  drift: 0.4,
  draggable: true,
  variants: [
    { name: 'Little Planet', params: { form: 0 }, palette: 'amethyst' },
    { name: 'Geode', params: { form: 1 }, palette: 'citrine' },
    { name: 'Cave', params: { form: 2 }, palette: 'aura' },
    { name: 'Point', params: { form: 3, tilt: 0.25 }, palette: 'clear' },
    { name: 'Crown', params: { form: 4 }, palette: 'tourmaline' },
    { name: 'Snowflake', params: { form: 5 }, palette: 'aura' },
  ],
};
