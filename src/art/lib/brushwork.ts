// Paint on paper, for Sumi and Watercolor.
//
// A painting is a list of marks: strokes (a curve with a brush profile) and dabs
// (a petal, a drop, a wash). Nothing is ever baked in: every frame draws all of
// them again, each as far as the brush has come. So the edges stay crisp at any size,
// and a finished painting can still move: every mark belongs to a part of a plant
// that bends in the wind and springs when its pitch is struck.
//
// Color works like real pigment. Marks add up how much light they take away, per
// channel, in one 16-bit target, and the last pass puts that on the paper. Where two
// strokes cross it gets darker by itself.

import { PRELUDE, Target, blit, type GL, type Program } from '../../gl/core';
import { lin, type ArtContext, type Frame } from '../types';
import { Rng, clamp } from '../../lib/rng';
import type { Hear } from './hear';

export type RGB = [number, number, number];
/** How much light a pigment takes away on this paper (on dark paper: how much it adds). */
export function pigment(color: string, paper: string, dark = false): RGB {
  const c = lin(color), p = lin(paper);
  return [0, 1, 2].map((i) => -Math.log(clamp(dark ? (1 - c[i]) / (1 - p[i]) : c[i] / p[i], 0.012, 1))) as RGB;
}
/** Mix two pigments, or two recipes (see `Painting.basis`). */
export const blendPig = <T extends number[]>(a: T, b: T, t: number): T => a.map((v, i) => v + (b[i] - v) * t) as T;
/** A recipe: how much of each pot goes into the color. Mixed at the last moment, so a painting can change its palette. */
export const mixPots = (w: number[], pots: RGB[]): RGB => { const o: RGB = [0, 0, 0]; for (let i = 0; i < w.length; i++) for (let k = 0; k < 3; k++) o[k] += w[i] * pots[i][k]; return o; };

const SEG = 26;
const STROKE_V = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA;   // the curve: four points
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;   // half width, strength, dryness, seed
layout(location = 3) in vec4 aD;   // how far the brush has come, profile, where this piece starts and ends on the whole stroke
layout(location = 4) in vec4 aE;   // pigment, wetness
uniform float uAspect, uPx;
out vec4 vS;                       // along 0..1, distance from the middle line, half width here, distance traveled
out vec2 vP;
flat out vec4 vC, vE;
flat out float vKind;
float prof(float k, float u) {
  if (k < 0.5) return smoothstep(-0.02, 0.30, u) * pow(max(1.0 - u, 0.0), 0.8) * 1.45;                        // a pointed leaf
  if (k < 1.5) return (0.22 + 0.95 * pow(max(sin(3.1416 * pow(u, 0.8)), 0.0), 0.8)) * (1.0 - 0.42 * exp(-pow((u - 0.55) / 0.10, 2.0))) * smoothstep(1.0, 0.7, u); // a blade of grass: it thins where it turns over
  if (k < 2.5) return 1.0 + 0.13 * pow(abs(2.0 * u - 1.0), 7.0);                                                // a length of cane
  if (k < 3.5) return mix(1.0, 0.28, u) * (0.90 + 0.16 * sin(u * 31.0 + aC.w * 40.0) * sin(u * 13.0 + aC.w * 9.0));  // wood
  if (k < 4.5) return pow(max(sin(3.1416 * clamp(u, 0.0, 1.0)), 0.0), 0.45);                                   // an even line, lifted at both ends
  return mix(1.0, 0.55, u);                                                                                    // a stem
}
void main() {
  float i = float(gl_VertexID / 2), side = float(gl_VertexID % 2) * 2.0 - 1.0, t = i / ${SEG.toFixed(1)} * aD.x, m = 1.0 - t;
  vec2 a = aA.xy, b = aA.zw, c = aB.xy, d = aB.zw;
  vec2 p = m * m * m * a + 3.0 * m * m * t * b + 3.0 * m * t * t * c + t * t * t * d;
  vec2 v = m * m * (b - a) + 2.0 * m * t * (c - b) + t * t * (d - c);
  v = length(v) < 1e-5 ? vec2(0.0, 1.0) : normalize(v);
  float u = mix(aD.z, aD.w, t), w = aC.x * prof(aD.y, u);
  if (aD.x < 0.999) w *= sqrt(clamp((aD.x - t) * 9.0, 0.0, 1.0));       // the tip of the brush while it is moving
  float pad = 2.0 * uPx + aE.w * 0.008;
  vS = vec4(u, side * (w + pad), w, t * (length(b - a) + length(c - b) + length(d - c)));
  p += vec2(-v.y, v.x) * side * (w + pad);
  // a little past both ends, for round tips
  p += v * (i < 0.5 ? -pad * 0.5 : i > ${(SEG - 0.5).toFixed(1)} ? pad * 0.5 : 0.0);
  vP = p; vC = aC; vE = aE; vKind = aD.y;
  gl_Position = vec4(p.x / uAspect * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, aD.x > 0.0 ? 1.0 : 0.0);
}`;
const STROKE_F = PRELUDE.replace('in vec2 vUv;', 'in vec4 vS;\nin vec2 vP;\nflat in vec4 vC, vE;\nflat in float vKind;') + `
uniform float uPx;
void main() {
  float w = vS.z, x = vS.y / max(w, 1e-5), wet = vE.w, seed = vC.w * 91.7;
  // the edge follows the grain of the paper, more so when the brush is wet
  float grain = vnoise(vP * 420.0) * 0.6 + vnoise(vP * 150.0 + 7.0) * 0.4 - 0.5;
  float d = abs(vS.y) - w + grain * min(0.0016 + 0.0035 * wet, w * 0.5);
  float soft = uPx * 0.8 + 0.0016 * wet * wet, cov = 1.0 - smoothstep(-soft, soft, d);
  cov *= min(1.0, w / (uPx * 0.9));
  // bristles: streaks along the stroke that open up as the brush runs dry
  float b = vnoise(vec2(x * 5.0 + seed, vS.w * 5.0)) * 0.45 + vnoise(vec2(x * 15.0 - seed, vS.w * 11.0 + seed)) * 0.35 + vnoise(vec2(x * 33.0 + seed, vS.w * 26.0)) * 0.20;
  float dry = vC.z * smoothstep(0.05, 0.95, vS.x);
  cov *= mix(1.0, smoothstep(dry * 0.78 - 0.07, dry * 0.78 + 0.09, b), smoothstep(0.02, 0.12, dry));
  // ink sits heavier on one side of the brush, and gathers at the rim while it dries
  float load = 1.0 + 0.30 * x * (fract(vC.w * 7.0) > 0.5 ? 1.0 : -1.0) + 0.45 * (b - 0.5);
  float rim = exp(d / (0.0022 + 0.0018 * wet)) * step(d, soft) * (0.18 + 0.30 * wet);
  float pool = vKind < 1.5 ? mix(1.15, 0.82, vS.x) : 1.0;
  float ink = cov * (load * pool + rim);
  // a breath of ink that crept into the fibers
  ink += wet * 0.10 * exp(-max(d, 0.0) / 0.0028) * step(0.0, d) * vnoise(vP * 260.0);
  fragColor = vec4(vE.rgb * ink * vC.y, 0.0);
}`;
const DAB_V = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA;   // x, y, radius, turn
layout(location = 1) in vec4 aB;   // kind, strength, seed, how far it has spread
layout(location = 2) in vec4 aC;   // pigment, wetness
layout(location = 3) in vec4 aD;   // pigment at the root, width against height
uniform float uAspect;
out vec2 vQ, vP;
flat out vec4 vB, vC, vD;
flat out float vR;
void main() {
  vec2 q = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  q *= aB.x > 3.5 ? 4.0 : 1.45;
  float c = cos(aA.w), s = sin(aA.w), g = aB.w;
  float r = aA.z * (0.35 + 0.65 * g);
  vec2 l = vec2(q.x * aD.w, q.y) * r, p = aA.xy + vec2(c * l.x - s * l.y, s * l.x + c * l.y);
  vQ = q; vP = p; vB = aB; vC = aC; vD = aD; vR = r;
  gl_Position = vec4(p.x / uAspect * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, g > 0.0 ? 1.0 : 0.0);
}`;
const DAB_HEAD = PRELUDE.replace('in vec2 vUv;', 'in vec2 vQ, vP;\nflat in vec4 vB, vC, vD;\nflat in float vR;') + `
uniform float uPx;
void main() {
  float k = vB.x, seed = vB.z * 57.3, wet = vC.w, px = uPx / vR;
  vec2 q = vQ;
  float ink = 0.0, root = 0.0;
`;
const DAB_END = `
  vec3 pig = mix(vC.rgb, vD.rgb, clamp(root, 0.0, 1.0));
  fragColor = vec4(pig * max(ink, 0.0) * vB.y * smoothstep(0.0, 0.35, vB.w), 0.0);
}`;
// petals are their own program: there are hundreds of them, and the others would only slow its build
const PETAL_F = DAB_HEAD + `
    // a petal: narrow at the root (below), broad and a little notched at the top
    q.x /= mix(0.42, 1.0, smoothstep(-1.1, 0.35, q.y));
    float n = vnoise(vQ * 1.7 + seed) * 0.7 + vnoise(vQ * 4.5 - seed) * 0.3 - 0.5;
    float d = length(q) - 0.93 + n * 0.26 - 0.09 * exp(-q.x * q.x * 30.0) * smoothstep(0.3, 1.0, q.y) * -1.0;
    float soft = px + 0.02 + 0.05 * wet, cov = 1.0 - smoothstep(-soft, soft, d);
    float bloom = fbm(vQ * 1.6 + seed, 3), vein = vnoise(vec2(atan(q.x, q.y + 1.3) * 16.0 + seed, length(vec2(q.x, q.y + 1.3)) * 1.3));
    float rim = exp(-pow((d + 0.05) / 0.055, 2.0));
    root = smoothstep(0.1, -0.95, q.y);
    ink = cov * (0.42 + 0.62 * bloom + 0.20 * (vein - 0.5) + 0.42 * rim * (0.4 + wet * 0.6) + 0.30 * root);
` + DAB_END;
const DAB_F = DAB_HEAD + `
  if (k < 1.5) {
    // a wash: a pool of thin color with a wandering edge, paler where more water ran in
    float n = fbm(vQ * 1.3 + seed, 4), d = length(q) - 1.22 + n * 0.85, bloom = fbm(vQ * 2.6 - seed, 4);
    float s = mix(0.07, 0.30, wet), rim = exp(-pow((d + 0.03) / 0.028, 2.0));
    ink = (1.0 - smoothstep(-s, 0.02, d)) * (0.35 + 1.1 * bloom) + rim * 0.22 * (1.0 - wet) * bloom;
  } else if (k < 2.5) {
    // the seal: a carved square
    vec2 e = abs(q); float box = max(e.x, e.y) - 0.95 + (vnoise(vQ * 9.0 + seed) - 0.5) * 0.10;
    vec2 g = q * vec2(2.1, 2.1) + vec2(0.0, 0.2);
    float line = min(min(abs(q.x + 0.30), abs(q.y - 0.45) + step(0.62, abs(q.x))), min(abs(q.x - 0.38) + step(0.45, q.y), abs(q.y + 0.30) + step(0.38, q.x + 0.3) * step(q.x, -0.3)));
    float carve = 1.0 - smoothstep(0.055, 0.10, line), frame = 1.0 - smoothstep(0.03, 0.07, abs(max(e.x, e.y) - 0.76));
    ink = (1.0 - smoothstep(-px, px, box)) * (1.0 - 0.9 * max(carve * step(max(e.x, e.y), 0.7), frame)) * (0.7 + 0.5 * vnoise(vQ * 14.0));
  } else if (k < 3.5) {
    // a drop
    float d = length(q) - 0.9 + (vnoise(vQ * 2.5 + seed) - 0.5) * mix(0.30, 0.07, smoothstep(0.012, 0.035, vR)) + (vnoise(vP * 300.0) - 0.5) * 0.02, soft = px + 0.03;
    ink = (1.0 - smoothstep(-soft, soft, d)) * (0.62 + 0.45 * fbm(vQ * 1.4 + seed, 3) + 0.35 * exp(-pow((d + 0.05) / 0.06, 2.0)));
  } else {
    // the moon: bare paper, with the night washed in around it
    float r = length(q), n = fbm(vQ * 0.9 + seed, 4);
    ink = smoothstep(1.0 - px, 1.0 + px + 0.01, r + (vnoise(vP * 300.0) - 0.5) * 0.02) * exp(-(r - 1.0) * 1.25) * (0.35 + 1.1 * n) * smoothstep(4.0, 2.6, r);
  }
` + DAB_END;

/** The paper: cloudiness, fibers, tooth, and how easily ink creeps. Made once per size. */
const PAPER_F = PRELUDE + `
uniform vec2 uRes;
uniform float uCss, uSeed, uCold;
float ridge(vec2 p) { return 1.0 - abs(2.0 * vnoise(p) - 1.0); }
void main() {
  vec2 q = gl_FragCoord.xy / uCss + uSeed * 37.0;
  float cloud = fbm(q * 0.0045, 5) * 0.65 + fbm(q * 0.018, 3) * 0.35, fib = 0.0;
  for (int i = 0; i < 4 + uZero_; i++) {
    float a = float(i) * 2.399 + uSeed;
    vec2 w = q + 40.0 * vec2(fbm(q * 0.004 + float(i) * 7.1, 2), fbm(q * 0.004 - float(i) * 3.3, 2)), p = mat2(cos(a), -sin(a), sin(a), cos(a)) * w;
    fib = max(fib, pow(ridge(vec2(p.x * 0.012, p.y * 0.30)), 18.0) * smoothstep(0.35, 0.75, vnoise(p * vec2(0.004, 0.05) + float(i))));
  }
  // washi has long fibers, watercolor paper has a deep tooth
  float fine = vnoise(q * 0.55) * 0.6 + vnoise(q * 1.3) * 0.4, pits = vnoise(q * 0.30 + 3.0) * 0.5 + vnoise(q * 0.62 + 9.0) * 0.5;
  fragColor = vec4(cloud, fib * (1.0 - 0.85 * uCold), mix(fine, pits, uCold), vnoise(q * 0.11) * 0.5 + vnoise(q * 0.27) * 0.5);
}`;
const SHOW_F = PRELUDE + `
uniform sampler2D uInk, uPaper;
uniform vec3 uPaperCol;
uniform float uDark, uCold, uGran, uBleed, uWash, uAspect;
uniform vec2 uTexel;
void main() {
  vec4 p = texture(uPaper, vUv);
  // ink creeps along the fibers, a pixel or two
  vec2 o = (vec2(p.a, p.b) - 0.5) * uTexel * uBleed;
  vec3 a = texture(uInk, vUv + o).rgb * 0.5 + texture(uInk, vUv - o * 0.6).rgb * 0.5;
  // when a painting leaves, water takes it: the thin parts first, in patches
  if (uWash > 0.0) a *= 1.0 - smoothstep(0.0, 0.45, uWash * 1.45 - fbm(vUv * vec2(uAspect, 1.0) * 2.2 + 4.0, 4));
  float deep = dot(a, vec3(0.333)), thin = 1.0 - smoothstep(0.2, 1.6, deep);
  a *= 1.0 + uGran * (p.b - 0.5) * (0.35 + 1.0 * thin) + 0.30 * (p.r - 0.5) * thin;
  a *= 1.0 - 0.30 * p.g * (1.0 - smoothstep(0.6, 2.5, deep));
  vec3 paper = uPaperCol * (0.955 + 0.09 * p.r);
  paper *= 1.0 + p.g * (uDark > 0.5 ? 0.30 : 0.035) + (p.b - 0.5) * mix(0.03, 0.055, uCold);
  a = max(a, 0.0);
  vec3 col = uDark > 0.5 ? 1.0 - (1.0 - paper) * exp(-a) : paper * exp(-a);
  fragColor = vec4(col, 1.0);
}`;

/** An instanced strip with any number of vec4s per instance. */
class Strips {
  data: Float32Array; n = 0;
  private vao: WebGLVertexArrayObject; private buf: WebGLBuffer;
  constructor(private gl: GL, public max: number, private vec4s: number, private verts: number) {
    this.data = new Float32Array(max * vec4s * 4);
    this.vao = gl.createVertexArray()!; this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < vec4s; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, vec4s * 16, k * 16); gl.vertexAttribDivisor(k, 1); }
    gl.bindVertexArray(null);
  }
  draw() {
    if (!this.n) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * this.vec4s * 4);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.verts, this.n);
    gl.bindVertexArray(null);
  }
  dispose() { this.gl.deleteBuffer(this.buf); this.gl.deleteVertexArray(this.vao); }
}

export const LEAF = 0, BLADE = 1, CANE = 2, WOOD = 3, LINE = 4, STEM = 5;
export const PETAL = 0, WASH = 1, SEAL = 2, DROP = 3, MOON = 4;

interface Mark {
  dab: boolean; p: number[]; w: number; kind: number; ink: number; dry: number; seed: number; pig: number[]; root: number[]; wet: number; u0: number; u1: number; thin: number;
  at: number; dur: number; g: Part | null; item: Item | null;
}
/** Something that was painted in one go and can leave on its own: `fade` goes from 0 to 1 while water takes it. */
export interface Item { fade: number; owner: Item | null }
export const gone = (i: Item | null): number => i ? Math.max(i.fade, gone(i.owner)) : 0;
/** A part that moves as one. `bend` leans from its root like a stem; otherwise it turns around its root. */
export interface Part { x: number; y: number; len: number; bend: boolean; pitch: number; sway: number; kick: number; parent: Part | null; grow: number; flower: boolean; ang: number; vel: number; open: number; was: number; now: number; item: Item | null }

export class Painting {
  marks: Mark[] = [];
  parts: Part[] = [];
  /** Brush time, in seconds: how long the whole painting takes at an easy pace. */
  end = 0;
  /** When set, colors are recipes over these pots. */
  basis: RGB[] | null = null;
  /** Size of every part marked as a flower. */
  size = 1;
  private g: Part | null = null; private it: Item | null = null;
  constructor(public rng: Rng, public A: number) {}
  /** Everything painted inside `fn` belongs to this part. */
  part(o: Partial<Part> & { x: number; y: number }, fn: (p: Part) => void) {
    const keep = this.g, p: Part = { len: 0.3, bend: false, pitch: this.rng.next(), sway: 0.03, kick: 0.5, grow: 0, flower: false, parent: keep, ang: 0, vel: 0, open: 0, was: 0, now: 0, item: this.it, ...o };
    this.parts.push(p); this.inside(p, () => fn(p));
  }
  /** Paint something more onto a part that is already there. */
  inside(p: Part, fn: () => void) { const keep = this.g; this.g = p; fn(); this.g = keep; }
  /** Everything painted inside `fn` can fade on its own, and goes when its owner goes. */
  item(fn: () => void, owner: Item | null = null) { const keep = this.it, i: Item = { fade: 0, owner }; this.it = i; fn(); this.it = keep; return i; }
  /** Forget what has faded completely. */
  prune() { this.marks = this.marks.filter((m) => gone(m.item) < 1); this.parts = this.parts.filter((p) => gone(p.item) < 1); }
  /** A stroke through four points. `cost` is how long the brush waits before the next mark. */
  stroke(p: number[], w: number, kind: number, pig: number[], o: { ink?: number; dry?: number; wet?: number; dur?: number; cost?: number; u0?: number; u1?: number } = {}) {
    const len = Math.hypot(p[6] - p[0], p[7] - p[1]), dur = o.dur ?? 0.12 + len * 1.1;
    this.marks.push({ dab: false, p, w, kind, ink: o.ink ?? 1, dry: o.dry ?? 0.15, seed: this.rng.next(), pig, root: pig, wet: o.wet ?? 0.4, u0: o.u0 ?? 0, u1: o.u1 ?? 1, thin: 1, at: this.end, dur, g: this.g, item: this.it });
    this.end += o.cost ?? dur * 0.55;
  }
  dab(x: number, y: number, r: number, turn: number, kind: number, pig: number[], o: { ink?: number; wet?: number; root?: number[]; thin?: number; dur?: number; cost?: number } = {}) {
    const dur = o.dur ?? 0.35;
    this.marks.push({ dab: true, p: [x, y, turn], w: r, kind, ink: o.ink ?? 1, dry: 0, seed: this.rng.next(), pig, root: o.root ?? pig, wet: o.wet ?? 0.5, u0: 0, u1: 1, thin: o.thin ?? 1, at: this.end, dur, g: this.g, item: this.it });
    this.end += o.cost ?? 0.05;
  }
  /** A stroke from a to b that bows sideways by `bow` of its length. */
  arc(x0: number, y0: number, x1: number, y1: number, bow: number, w: number, kind: number, pig: number[], o: Parameters<Painting['stroke']>[4] = {}) {
    const dx = x1 - x0, dy = y1 - y0, nx = -dy * bow, ny = dx * bow;
    this.stroke([x0, y0, x0 + dx * 0.33 + nx, y0 + dy * 0.33 + ny, x0 + dx * 0.67 + nx, y0 + dy * 0.67 + ny, x1, y1], w, kind, pig, o);
  }
  /** Old wood: a run of short strokes that changes its mind at every knot. Returns the points it passed, with the direction there. */
  wood(x: number, y: number, dir: number, len: number, w: number, pig: number[], o: { steps?: number; kink?: number; lift?: number; ink?: number; dry?: number; wet?: number } = {}) {
    const n = o.steps ?? 4, pts: [number, number, number][] = [[x, y, dir]];
    let px = x, py = y, a = dir;
    for (let i = 0; i < n; i++) {
      const l = len / n * this.rng.range(0.8, 1.2), b = dir + (a - dir) * 0.45 + this.rng.range(-1, 1) * (o.kink ?? 0.3) + (o.lift ?? 0) * (i + 1), q = [px + Math.cos(b) * l, py + Math.sin(b) * l];
      const back = i ? w * 0.55 * (1 - 0.7 * i / n) : 0;   // each stroke starts a little inside the last one
      this.arc(px - Math.cos(b) * back, py - Math.sin(b) * back, q[0], q[1], this.rng.range(-0.10, 0.10), w, WOOD, pig, { u0: i / n, u1: (i + 1) / n, ink: o.ink ?? 1, dry: o.dry ?? 0.45, wet: o.wet ?? 0.35 });
      px = q[0]; py = q[1]; a = b; pts.push([px, py, a]);
    }
    return pts;
  }
  seal(x: number, y: number, r: number, pig: RGB) { this.dab(x, y, r, this.rng.range(-0.04, 0.04), SEAL, pig, { ink: 0.9, dur: 0.1, cost: 0.4 }); }

  /** Wind and struck notes. */
  move(f: Frame, hear: Hear, t: number) {
    const dt = Math.min(0.05, f.dt), live = (0.45 + 0.9 * f.shared.lively) * f.motion, gust = 0.45 + 1.1 * hear.energy;
    for (const g of this.parts) {
      const hit = hear.hitAt(0.04 + 0.92 * g.pitch), rise = Math.max(0, hit - g.was); g.was = hit;
      g.vel += rise * g.kick * live * 5.5 * (g.ang > 0 ? 1 : -1);
      g.vel += (-38 * g.ang - 3.4 * g.vel) * dt; g.ang += g.vel * dt;
      g.open += ((hit > g.open ? hit : 0) - g.open) * (1 - Math.exp(-dt / (hit > g.open ? 0.05 : 0.5)));
      // wind comes through as slow waves, so neighbors lean after one another
      g.now = g.ang + g.sway * gust * f.motion * (Math.sin(t * 0.9 - g.x * 3.1) + 0.5 * Math.sin(t * 1.7 - g.x * 6.3 + g.pitch * 4));
    }
  }
  private shift(g: Part | null, x: number, y: number): [number, number, number, number] {
    let turn = 0, size = 1;
    while (g) {
      const a: number = g.now, dx = x - g.x, dy = y - g.y;
      if (g.bend) { const d = Math.hypot(dx, dy), k = a * Math.min(2, d / g.len); x = g.x + dx * Math.cos(k) - dy * Math.sin(k); y = g.y + dx * Math.sin(k) + dy * Math.cos(k); turn += k; }
      else { const s = (1 + g.grow * g.open) * (g.flower ? this.size : 1); x = g.x + (dx * Math.cos(a) - dy * Math.sin(a)) * s; y = g.y + (dx * Math.sin(a) + dy * Math.cos(a)) * s; turn += a; size *= s; }
      g = g.parent;
    }
    return [x, y, turn, size];
  }
  /** Fill the instance lists for a moment of brush time. */
  lay({ strokes, petals, dabs }: Sheet, clock: number, brush: number, ink: number, wet: number) {
    strokes.n = petals.n = dabs.n = 0;
    for (const m of this.marks) {
      const g = Math.min(1, (clock - m.at) / m.dur);
      if (g <= 0) break;
      // leaving: mark by mark, each one paler and a little wider, as if water had run into it
      const f = gone(m.item), out = f > 0 ? clamp(f * 1.7 - 0.7 * m.seed) : 0;
      if (out >= 1) continue;
      const fresh = (m.g ? 1 + 0.25 * m.g.open : 1) * (1 - out) * (1 - out), b = this.basis, c = b ? mixPots(m.pig, b) : m.pig;
      if (m.dab) {
        const to = m.kind === PETAL ? petals : dabs;
        if (to.n >= to.max) continue;
        const [x, y, a, s] = this.shift(m.g, m.p[0], m.p[1]);
        const q = b && m.root !== m.pig ? mixPots(m.root, b) : b ? c : m.root;
        to.data.set([x, y, m.w * s * (1 + 0.14 * out), m.p[2] + a, m.kind, m.ink * ink * fresh, m.seed, 1 - (1 - g) * (1 - g), c[0], c[1], c[2], Math.min(1, m.wet * wet + 0.5 * out), q[0], q[1], q[2], m.thin], to.n++ * 16);
      } else {
        if (strokes.n >= strokes.max) continue;
        const o = strokes.n++ * 20, d = strokes.data;
        for (let k = 0; k < 4; k++) { const q = this.shift(m.g, m.p[k * 2], m.p[k * 2 + 1]); d[o + k * 2] = q[0]; d[o + k * 2 + 1] = q[1]; }
        d.set([m.w * brush, m.ink * ink * fresh, m.dry, m.seed, g, m.kind, m.u0, m.u1, c[0], c[1], c[2], Math.min(1.5, m.wet * wet + out)], o + 8);
      }
    }
  }
}

/** Paper, pigment target and the passes around a painting. */
export class Sheet {
  strokes: Strips; petals: Strips; dabs: Strips;
  ink!: Target;
  private paper: Target | null = null; private fresh = false; private css = 1;
  private pS: Program; private pD: Program; private pPetal: Program; private pP: Program; private pShow: Program;
  constructor(private ctx: ArtContext, private cold: boolean) {
    const gl = ctx.gl;
    this.strokes = new Strips(gl, 1400, 5, (SEG + 1) * 2); this.petals = new Strips(gl, 1900, 4, 4); this.dabs = new Strips(gl, 1000, 4, 4);
    this.pS = ctx.program('brush.stroke', STROKE_F, STROKE_V); this.pD = ctx.program('brush.dab', DAB_F, DAB_V); this.pPetal = ctx.program('brush.petal', PETAL_F, DAB_V);
    this.pP = ctx.program('brush.paper', PAPER_F); this.pShow = ctx.program('brush.show', SHOW_F);
  }
  resize(w: number, h: number, css: number) {
    if (this.paper?.w === w && this.paper.h === h) return;
    this.paper?.dispose(); this.ink?.dispose();
    this.paper = new Target(this.ctx.gl, w, h, false); this.ink = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT);
    this.css = css; this.fresh = false;
  }
  /** Bind the empty pigment target with adding on. Draw washes of your own here, then `marks`. */
  begin() {
    const gl = this.ctx.gl;
    if (!this.fresh) { this.pP.use().f('uRes', this.ink.w, this.ink.h).f('uCss', this.css).f('uSeed', (this.ctx.seed * 100) % 50).f('uCold', this.cold ? 1 : 0); blit(gl, this.paper!); this.fresh = true; }
    gl.disable(gl.BLEND); this.ink.clear(); this.ink.bind();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  }
  marks(A: number) {
    const px = 1 / this.ink.h;
    for (const [p, list] of [[this.pD, this.dabs], [this.pPetal, this.petals]] as const) if (list.n) { p.use().f('uAspect', A).f('uPx', px); list.draw(); }
    this.pS.use().f('uAspect', A).f('uPx', px); this.strokes.draw();
  }
  show(out: Target, o: { paper: string; dark: boolean; A: number; gran: number; bleed: number; wash: number }) {
    const gl = this.ctx.gl;
    gl.disable(gl.BLEND);
    this.pShow.use().tex('uInk', this.ink.tex).tex('uPaper', this.paper!.tex).v3('uPaperCol', lin(o.paper)).f('uDark', o.dark ? 1 : 0).f('uCold', this.cold ? 1 : 0)
      .f('uGran', o.gran).f('uBleed', o.bleed * 2.2 * out.h / 900).f('uWash', o.wash).f('uAspect', o.A).f('uTexel', 1 / out.w, 1 / out.h);
    blit(gl, out);
  }
  dispose() { this.strokes.dispose(); this.petals.dispose(); this.dabs.dispose(); this.paper?.dispose(); this.ink?.dispose(); }
}

/**
 * When to paint, when to look, when to start over. The brush moves with the music and rests with it;
 * a finished painting stays for about a minute, then water takes it and the next one begins.
 */
export class Session {
  clock = 0; wash = 0; round = 0;
  private done = 0; private age = 0;
  constructor(private preview: boolean) {}
  restart() { this.clock = 0; this.wash = 0; this.done = 0; this.age = 0; }
  /** Returns true when a new painting should be made. */
  step(f: Frame, end: number, hear: Hear) {
    if (this.preview) { this.clock = end + 9; return false; }
    const dt = f.dt * (1 - 0.95 * (f.rest ?? 0)); this.age += dt;
    // quick at first, so there is something to look at, then at the pace of the music
    const pace = (end / 15) * (0.35 + 0.9 * hear.energy + 1.1 * f.audio.energyFast) * (1 + 2.4 * Math.exp(-this.age / 2.2));
    if (this.wash > 0) { this.wash += dt / 5; if (this.wash >= 1) { this.restart(); this.round++; return true; } return false; }
    this.clock += dt * pace;
    if (this.clock > end + 1 && (this.done += dt) > 65) this.wash = 1e-3;
    return false;
  }
}
