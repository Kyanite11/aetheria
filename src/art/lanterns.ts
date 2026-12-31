// Lanterns: a festival night on still water. Paper lanterns float on the lake,
// hang in garlands above it or rise into the sky, and every one is tuned to a
// pitch, low on the left to high on the right. A struck note lights its lantern
// from within; the glow rings out in the paper, in the mist around it and in the
// long reflection on the water, and a ring runs out from where it floats.
//
// The lanterns are real 3D meshes with a point of fire inside. The paper glows by
// how near it is to the flame and by how close the line of sight passes to it, so
// it looks thin and lit through. Far lanterns become small soft lights.
// Passes: the mirrored scene (half size) → smeared upward, as ripples do →
// sky, water and lanterns, multisampled.

import { Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Instances, RIBBON_FRAG_HEAD, RIBBON_VERT, Ribbon, blendOff, blendPremul } from './lib/gfx';
import { Mesh, SmoothTarget, lookAt, mul, perspective, type M4, type V3 } from './lib/solid';
import { Hear } from './lib/hear';
import { Notes } from './lib/notes';
import { NPRELUDE, NoiseKit } from './lib/noise';
import { env } from '../audio/features';
import { Rng } from '../lib/rng';

const MAXL = 120, MAXF = 420, MAXR = 10;
const SKY = 0, BOX = 1, HANG = 2, LOTUS = 3;
const LAKE = 0, RIVER = 1, GARLAND = 2, CLOSE = 3, ASCENT = 4, ROUND = 5;

// ------------------------------------------------------------- shaders
const COLORS = `uniform vec3 uSky, uMist, uDeep, uPaper, uFlame, uAccent;\n`;
const VIEW = `
uniform vec3 uEye, uRight, uUp, uFwd;      // right and up are scaled to the edge of the frame
vec3 rayAt(vec2 uv) { vec2 q = uv * 2.0 - 1.0; return normalize(uFwd + uRight * q.x + uUp * q.y); }
`;
const SKY_F = NPRELUDE + COLORS + VIEW + `
uniform float uFlip, uPx, uFog, uTime, uHills;
void main() {
  vec3 d = rayAt(vUv); d.y *= uFlip;
  float e = d.y / max(length(d.xz), 1e-3), az = atan(d.x, -d.z), up = max(e, 0.0);
  // night above, and a band of lit mist where the lake ends
  float low = exp(-up * 5.0);
  vec3 c = mix(uSky, uMist, low * 0.85) * (0.85 + 0.3 * fbm(vec2(az * 1.5 + uTime * 0.004, e * 3.0), 4) * smoothstep(0.0, 0.5, e));
  // stars, thinning out toward the mist
  vec2 g = vec2(az, atan(e)) * 26.0, id = floor(g), h = hash22(id + 5.0);
  float m = hash12(id + 31.0), sd = length(fract(g) - 0.2 - 0.6 * h) / 26.0, w = uPx * (0.9 + 0.9 * m);
  c += mix(uFlame, vec3(0.75, 0.85, 1.0), 0.6) * exp(-sd * sd / (w * w)) * m * m * m * m * (0.75 + 0.25 * sin(uTime * (0.3 + h.x) + h.y * 40.0)) * smoothstep(0.12, 0.7, e);
  // hills in four depths, each paler than the one before it
  for (int i = 0; i < 4 + uZero_; i++) {
    float k = float(i), f = 1.6 + k * 0.9;
    float ridge = (0.225 - 0.052 * k) * uHills * (0.45 + 1.1 * fbm(vec2(az * f + k * 7.3, 0.7 + k * 3.1), 5) * fbm(vec2(az * f * 0.45 + k * 3.0, 9.0), 2) * 2.0 + 0.55 * (fbm(vec2(az * f * 3.6 + k * 11.0, 4.0), 5) - 0.45) + 0.10 * (fbm(vec2(az * f * 26.0, k), 3) - 0.4) * step(k, 3.5) * k * 0.4);
    float cov = smoothstep(uPx, -uPx, e - ridge);
    vec3 hc = mix(uSky * 0.62, uMist, 0.62 - 0.17 * k + 0.10);
    hc = mix(hc, uMist, (0.9 - 0.06 * k) * smoothstep(ridge * 0.85, 0.0, e));
    c = mix(c, hc, cov);
  }
  fragColor = vec4(c, 1.0);
}`;

const WATER_F = NPRELUDE + COLORS + VIEW + `
uniform sampler2D uRefl, uStreak;
uniform float uTime, uRough, uFog, uLowY;
uniform vec4 uRing[${MAXR}];     // x, z, radius, strength
uniform vec4 uRingB[${MAXR}];    // wave size, warmth, -, -
uniform int uRings;
void main() {
  vec3 d = rayAt(vUv);
  if (d.y > -0.0004) discard;
  float t = -uEye.y / d.y;
  vec3 P = uEye + d * t;
  float D = t, far = exp(-D * 0.055);
  // a breath of wind: long low waves in patches of calm and rough water, too fine to see far off
  vec2 q = P.xz, g = vec2(0.0);
  q += 0.25 * vec2(sin(P.z * 0.9 + uTime * 0.2), sin(P.x * 0.7 - uTime * 0.17));
  float patch_ = 0.35 + 1.0 * smoothstep(0.32, 0.62, fbm(P.xz * 0.16 + vec2(uTime * 0.012, 0.0), 3));
  for (int i = 0; i < 8 + uZero_; i++) {
    float k = float(i), a = k * 2.39996 + 0.7, f = 2.2 + k * 1.55;
    vec2 u = vec2(cos(a) * 0.55, sin(a));
    g += u * cos(dot(q, u) * f - uTime * 0.55 * sqrt(f) + k * 1.9) * exp(-D * f * 0.0065) / (1.0 + 0.16 * k);
  }
  g *= uRough * patch_ * 0.0085;
  // rings from the notes
  float crest = 0.0;
  for (int i = 0; i < uRings + uZero_; i++) {
    vec4 R = uRing[i]; vec2 v = P.xz - R.xy; float r = length(v), L = uRingB[i].x, x = (r - R.z) / L, x1 = (r - R.z + 2.5 * L) / L;
    if (abs(x + 1.2) > 5.0) continue;
    float s = (4.0 * x * x - 6.0) * x * exp(-x * x) + 0.4 * (4.0 * x1 * x1 - 6.0) * x1 * exp(-x1 * x1);
    g += v / max(r, 1e-3) * s * R.w * 0.028 * smoothstep(0.0, L, r);
    crest += (exp(-9.0 * x * x) + 0.3 * exp(-9.0 * x1 * x1)) * R.w * uRingB[i].y;
  }
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 r = reflect(d, n); r.y = max(r.y, 0.004);
  // where the mirrored picture shows that direction
  vec3 m = vec3(r.x, -r.y, r.z);
  float z = max(dot(m, uFwd), 0.05);
  vec2 uv = vec2(dot(m, uRight) / dot(uRight, uRight), dot(m, uUp) / dot(uUp, uUp)) / z * 0.5 + 0.5;
  uv.y = min(uv.y, uLowY);
  vec3 sharp = textureLod(uRefl, uv, 0.0).rgb, smear = textureLod(uStreak, uv, 0.0).rgb;
  vec3 c = mix(sharp, smear, clamp(0.34 + 0.4 * smoothstep(3.0, 22.0, D) + 0.25 * uRough * (patch_ - 0.5), 0.0, 0.85));
  float fr = pow(1.0 - clamp(dot(-d, n), 0.0, 1.0), 4.0);
  c *= mix(0.42, 0.94, fr);
  c += uSky * 0.10 * (1.0 - fr);
  c += mix(uPaper, uFlame, 0.3) * crest * 0.15;
  c = mix(uMist * 0.97, c, clamp(exp(-D * uFog * 0.75), 0.0, 1.0));
  fragColor = vec4(c, 1.0);
}`;

const STREAK_F = NPRELUDE + `
uniform sampler2D uT;
uniform vec2 uStep;
void main() {
  vec4 c = vec4(0.0); float s = 0.0;
  for (int i = -8; i <= 8 + uZero_; i++) { float x = float(i) / 8.0, w = exp(-x * x * 2.6); c += textureLod(uT, vUv + uStep * float(i), 0.0) * w; s += w; }
  fragColor = c / s;
}`;

const LANTERN_V = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec3 aU;     // around, up, part (0 paper, 1 frame, 2 fire, 3 cord)
layout(location=3) in vec4 aI;     // x, y, z, scale
layout(location=4) in vec4 aJ;     // turn, lean x, lean z, light
layout(location=5) in vec4 aK;     // hue, seed, pivot height, -
uniform mat4 uVP;
uniform vec3 uEye;
uniform float uFlip;
out vec3 vO; out vec3 vN; out vec3 vU; out vec3 vW; flat out vec3 vE; flat out vec4 vJ; flat out vec4 vK; flat out mat3 vR;
void main() {
  float a = aJ.x, c = cos(a), s = sin(a), cx = cos(aJ.y), sx = sin(aJ.y), cz = cos(aJ.z), sz = sin(aJ.z);
  mat3 Y = mat3(c, 0, -s, 0, 1, 0, s, 0, c), X = mat3(1, 0, 0, 0, cx, sx, 0, -sx, cx), Z = mat3(cz, sz, 0, -sz, cz, 0, 0, 0, 1);
  mat3 R = X * Z * Y;
  vec3 pv = vec3(0.0, aK.z, 0.0), w = aI.xyz + (R * (aP - pv) + pv) * aI.w;
  vec3 eye = vec3(uEye.x, uEye.y * uFlip, uEye.z);
  vO = aP; vN = aN; vU = aU; vW = w; vJ = aJ; vK = aK; vR = R;
  vE = transpose(R) * ((eye - aI.xyz) / aI.w - pv) + pv;
  gl_Position = uVP * vec4(w.x, w.y * uFlip, w.z, 1.0);
}`;
const LANTERN_F = NPRELUDE.replace('in vec2 vUv;', 'in vec3 vO; in vec3 vN; in vec3 vU; in vec3 vW; flat in vec3 vE; flat in vec4 vJ; flat in vec4 vK; flat in mat3 vR;') + COLORS + `
uniform vec3 uEye, uFire;
uniform float uKind, uFog, uGlow, uFlip;
void main() {
  vec3 o = vO, n = normalize(vN), v = normalize(vE - o);
  float light = (0.23 + 2.1 * vJ.w) * uGlow, facing = dot(n, v), nv = abs(facing);
  vec3 wn = vR * n, l = uFire - o;
  float d2 = dot(l, l), lam = abs(dot(l, n)) / sqrt(d2 + 1e-4);
  vec3 deep = mix(uDeep, uAccent * 0.75, vK.x), paper = mix(uPaper, mix(uAccent, uPaper, 0.35), vK.x);
  vec3 c;
  float part = vU.z;
  if (part < 0.5) {
    // light on the inside of the paper, and the fire itself seen softly through it
    float E = (0.42 + 0.58 * lam) / (1.0 + 6.5 * d2);
    float t = dot(l, -v); vec3 off = l + v * t; float near = dot(off, off);
    E += (0.34 * exp(-near * 34.0) + 0.20 * exp(-near * 7.0)) * step(0.0, facing);
    float tex = fbm(vec2(vU.x * 9.0 + vK.y * 13.0, vU.y * 7.0 + vK.y * 5.0), 5), fib = fbm(vec2(vU.x * 60.0, vU.y * 22.0 + vK.y * 9.0), 4);
    E *= 0.80 + 0.26 * tex + 0.16 * fib;
    E *= mix(0.55, 1.0, pow(nv + 1e-3, 0.55));
    if (uKind < 0.5) {
      // tissue with soft folds running up it, glued seams, and an open mouth below
      float fold = sin(vU.x * 6.2832 * 11.0 + 5.0 * tex + vU.y * 2.0);
      E *= 1.0 + 0.075 * fold * smoothstep(0.0, 0.3, vU.y);
      float sm = abs(fract(vU.x * 4.0 + 0.5) - 0.5) / 4.0, sw = max(fwidth(vU.x), 1e-4);
      E *= 1.0 - 0.22 * (1.0 - smoothstep(0.0025, 0.0045 + sw, sm)) * smoothstep(0.02, 0.006, sw);
      if (facing < 0.0) E = E * 1.15 + 0.10;
    } else if (uKind < 1.5) {
      // washi in a frame: darker where it is glued to the wood
      vec2 b = abs(fract(vec2(vU.x * 4.0, vU.y)) - 0.5) * 2.0;
      E *= 1.0 - 0.45 * smoothstep(0.72, 1.0, b.x) - 0.3 * smoothstep(0.80, 1.0, b.y);
    } else if (uKind < 2.5) {
      // bamboo ribs: the paper bellies out between them
      float k = vU.y * 15.0, f = fract(k) - 0.5, fw = max(fwidth(k), 1e-3), vis = smoothstep(0.9, 0.3, fw);
      E *= 1.0 + vis * (0.16 * (0.25 - f * f) * 4.0 - 0.10 - 0.34 * (1.0 - smoothstep(0.02, 0.05 + fw, 0.5 - abs(f))) + 0.20 * f * -v.y);
    } else {
      // a petal: veins, and colour gathering toward its tip
      float vein = 0.5 + 0.5 * cos((vU.x - 0.5) * 34.0);
      E *= 0.90 + 0.13 * vein * smoothstep(1.0, 0.2, vU.y);
      E = E * (1.35 - 0.75 * vU.y) + 0.04 + 0.22 * exp(-vU.y * 5.0);
      E *= 1.0 - 0.45 * smoothstep(0.55, 1.0, abs(vU.x - 0.5) * 2.0) * (1.0 - 0.6 * vU.y);
      deep = mix(deep, uAccent, 0.75 * smoothstep(0.1, 0.9, vU.y)); paper = mix(paper, mix(uAccent, uPaper, 0.4), smoothstep(0.35, 1.0, vU.y));
    }
    E /= 1.0 + 0.30 * E;
    c = mix(deep * 0.62, deep, smoothstep(0.02, 0.22, E));
    c = mix(c, paper, smoothstep(0.14, 0.58, E));
    c = mix(c, uFlame, smoothstep(0.50, 0.95, E));
    c *= (0.22 + 1.25 * E) * light;
    c /= 1.0 + 0.22 * max(c.r - 0.8, 0.0);
    // the night on the outside of the paper
    c += uMist * paper * 0.35 * (0.5 + 0.5 * wn.y) * step(0.0, facing);
  } else if (part < 1.5) {
    // dark lacquer or wood, lit from within and by the sky
    vec3 wood = mix(uDeep, uSky, 0.45) * 0.24;
    float grain = 0.75 + 0.5 * fbm(vec2(o.x * 9.0 + o.z * 9.0, o.y * 40.0), 4);
    c = wood * grain * (uMist * 5.0 * (0.35 + 0.65 * max(wn.y, 0.0)) + 0.4);
    c += uPaper * grain * light * 0.26 * max(dot(l, n), 0.0) / (0.12 + 9.0 * d2) + uPaper * light * 0.018 * pow(1.0 - nv, 2.0);
  } else if (part < 2.5) c = mix(uPaper * vec3(1.0, 0.75, 0.5), uFlame, smoothstep(0.15, 0.75, nv)) * (1.0 + 1.1 * light);
  else c = mix(uAccent, uPaper, 0.2) * (0.05 + 0.20 * light * (0.5 + 0.5 * dot(n, normalize(l)))) + uMist * uAccent * 0.4;
  float D = length(vec3(uEye.x, uEye.y * uFlip, uEye.z) - vW);
  c = mix(uMist, c, exp(-D * uFog * 0.55));
  fragColor = vec4(max(c, 0.0), 1.0);
}`;

// halos around the near lanterns, and the far ones as small soft lights
const GLOW_V = `#version 300 es
precision highp float;
layout(location=1) in vec4 aA;     // centre, half height
layout(location=2) in vec4 aB;     // light, hue, body (0 = halo only), blur
uniform mat4 uVP;
uniform vec3 uEye;
uniform vec2 uProj;                // half height in the frame at distance 1
uniform float uFlip, uPx, uFog;
out vec2 vQ; flat out vec4 vB; flat out vec3 vC;
void main() {
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  vec4 p = uVP * vec4(aA.x, aA.y * uFlip, aA.z, 1.0);
  float D = length(uEye - aA.xyz);
  float r = aA.w, small = uPx * 1.7 * p.w / uProj.y, gain = min(1.0, r * r / (small * small)); r = max(r, small);
  float ext = 4.6;
  vQ = c * ext; vB = aB; vC = vec3(exp(-D * uFog * 0.5), gain, ext);
  gl_Position = p + vec4(c * ext * r * uProj, 0.0, 0.0);
}`;
const GLOW_F = `#version 300 es
precision highp float;
in vec2 vQ; flat in vec4 vB; flat in vec3 vC;
` + COLORS + `
uniform float uGlow, uFlip;
out vec4 fragColor;
void main() {
  float r = length(vQ), L = (0.23 + 2.1 * vB.x) * uGlow, end = 1.0 - smoothstep(0.55, 1.0, r / vC.z);
  vec3 paper = mix(uPaper, uAccent, vB.y * 0.6);
  float h = end * end / (1.0 + 2.2 * r * r) * 0.085;
  vec3 c = mix(uDeep, paper, 0.55) * h * L * L * vC.x;
  float a = 0.0;
  if (vB.z > 0.0) {
    vec2 q = vQ * vec2(1.18, 1.0); q.y *= uFlip;
    float s = 0.18, m = pow(pow(abs(q.x), 3.0) + pow(abs(q.y), 3.0) + 1e-5, 1.0 / 3.0);
    a = (1.0 - smoothstep(1.0 - s, 1.0 + s, m)) * vB.z * vC.y;
    float up = clamp(q.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 b = mix(uFlame, mix(paper, uDeep, 0.35), smoothstep(0.05, 0.95, up)) * (1.15 - 0.55 * up) * L * (1.0 - 0.45 * vB.w);
    b = mix(uMist, b, vC.x);
    if (vB.w > 0.5) {
      // out of focus: a round, even disc with a slightly brighter rim
      float d = 1.0 - smoothstep(0.90, 1.06, r);
      c = c * 0.3 + mix(paper, uFlame, 0.25) * L * vC.x * d * (0.13 + 0.09 * smoothstep(0.55, 0.95, r)) * vB.z; a = 0.0;
    } else { c += b * a; a *= 0.96; }
  }
  fragColor = vec4(c, a);
}`;
const CORD_F = RIBBON_FRAG_HEAD + `
uniform vec3 uC; uniform float uPx;
void main() { float a = ribbonCoverage(uPx) * vData.z; fragColor = vec4(uC * a, a); }`;

// ------------------------------------------------------------- the lanterns, built once
class Shape {
  v: number[] = []; idx: number[] = [];
  vert(p: V3, n: V3, u: number, w: number, part: number) { const l = Math.hypot(n[0], n[1], n[2]) || 1; this.v.push(p[0], p[1], p[2], n[0] / l, n[1] / l, n[2] / l, u, w, part); return this.v.length / 9 - 1; }
  /** Turn a profile [radius, height] around the axis. `v0`..`v1` is the paper's own height coordinate. */
  lathe(prof: [number, number][], seg: number, part: number, bulge = (_a: number, _t: number) => 1) {
    const base = this.v.length / 9, m = prof.length;
    for (let j = 0; j < m; j++) {
      const a = prof[Math.max(0, j - 1)], b = prof[Math.min(m - 1, j + 1)], ny = a[0] - b[0], nr = b[1] - a[1];
      for (let i = 0; i <= seg; i++) {
        const th = i / seg * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), r = prof[j][0] * bulge(th, j / (m - 1));
        this.vert([c * r, prof[j][1], s * r], [c * nr, ny, s * nr], i / seg, j / (m - 1), part);
      }
    }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < seg; i++) { const q = base + j * (seg + 1) + i; this.idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1); }
  }
  box(c: V3, h: V3, part: number) {
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
      const n: V3 = [0, 0, 0]; n[ax] = s; const a = (ax + 1) % 3, b = (ax + 2) % 3, q: number[] = [];
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p: V3 = [c[0], c[1], c[2]]; p[ax] += s * h[ax]; p[a] += x * h[a]; p[b] += y * h[b]; q.push(this.vert(p, n, 0, 0, part)); }
      this.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  quad(p: V3[], n: V3, u0: number, u1: number, part: number) {
    const q = [this.vert(p[0], n, u0, 0, part), this.vert(p[1], n, u1, 0, part), this.vert(p[2], n, u1, 1, part), this.vert(p[3], n, u0, 1, part)];
    this.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  mesh(gl: WebGL2RenderingContext) { return new Mesh(gl, new Float32Array(this.v), [3, 3, 3], new Uint32Array(this.idx), [4, 4, 4], MAXL); }
}
const ring = (r: number, y: number, t: number): [number, number][] => Array.from({ length: 7 }, (_, i) => { const a = i / 6 * Math.PI * 2; return [r + Math.cos(a) * t, y - Math.sin(a) * t]; });

function skyLantern() {
  // a tall paper bag: narrow mouth, widest above the middle, a soft dome
  const s = new Shape(), prof: [number, number][] = [];
  for (let j = 0; j <= 34; j++) {
    const v = j / 34;
    if (v < 0.68) { const t = v / 0.68, e = t * t * (3 - 2 * t); prof.push([0.29 + 0.17 * (0.55 * Math.sin(t * Math.PI / 2) + 0.45 * e), t * 0.80]); }
    else { const t = (v - 0.68) / 0.32 * Math.PI / 2; prof.push([0.46 * Math.pow(Math.max(0, Math.cos(t)), 0.62), 0.80 + 0.30 * Math.sin(t)]); }
  }
  s.lathe(prof, 48, 0, (th, t) => 1 + 0.028 * Math.cos(th * 4) * Math.sin(Math.min(1, t * 1.5) * Math.PI * 0.6) + 0.008 * Math.sin(th * 11 + t * 4));
  s.lathe(ring(0.29, 0, 0.009), 40, 1);
  s.box([0, 0.0, 0], [0.29, 0.004, 0.004], 1); s.box([0, 0.0, 0], [0.004, 0.004, 0.29], 1);
  s.lathe([[0, 0.03], [0.022, 0.034], [0.034, 0.05], [0.038, 0.07], [0.034, 0.095], [0.025, 0.12], [0.015, 0.145], [0.007, 0.168], [0, 0.185]], 20, 2);
  return s;
}
function boxLantern() {
  // four sheets of washi in a wooden frame, on a small raft
  const s = new Shape(), y0 = 0.10, y1 = 0.92, a = 0.33, b = 0.365, w = 0.017;
  for (let k = 0; k < 4; k++) {
    const t = k * Math.PI / 2, c = Math.cos(t), z = Math.sin(t), at = (x: number, y: number, d: number): V3 => [c * d - z * x, y, z * d + c * x];
    s.quad([at(-a, y0, a), at(a, y0, a), at(b, y1, b), at(-b, y1, b)], [c, -0.04, z], k / 4, (k + 1) / 4, 0);
    // posts and rails stand a little proud of the paper
    for (const [x0, yy0, x1, yy1, r] of [[-a, y0, -b, y1, w], [-a, y0, a, y0, w], [-b, y1, b, y1, w], [-a - 0.012, 0.62, a + 0.012, 0.62, w * 0.45], [0, y0, 0, y1, w * 0.45]] as number[][]) {
      const d0 = a + (b - a) * (yy0 - y0) / (y1 - y0), d1 = a + (b - a) * (yy1 - y0) / (y1 - y0), up = Math.abs(yy1 - yy0) > 0.1;
      const e: V3 = up ? [r, 0, 0] : [0, r, 0], q = [at(x0 - e[0], yy0 - e[1], d0 + r), at(x1 + (up ? -e[0] : 0), yy1 - e[1], d1 + r), at(x1 + e[0], yy1 + e[1], d1 + r), at(x0 + (up ? e[0] : 0), yy0 + e[1], d0 + r)];
      s.quad(q, [c, 0, z], 0, 0, 1);
      const inn = (p: V3): V3 => [p[0] - c * r * 1.6, p[1], p[2] - z * r * 1.6];
      s.quad([q[0], q[1], inn(q[1]), inn(q[0])], up ? [z, 0, -c] : [0, -1, 0], 0, 0, 1); s.quad([q[3], q[2], inn(q[2]), inn(q[3])], up ? [-z, 0, c] : [0, 1, 0], 0, 0, 1);
    }
  }
  s.box([0, 0.045, 0], [0.45, 0.045, 0.45], 1);
  s.lathe([[0, 0.09], [0.05, 0.09], [0.05, 0.24], [0, 0.245]], 12, 0);
  s.lathe([[0, 0.25], [0.014, 0.258], [0.021, 0.275], [0.020, 0.30], [0.014, 0.33], [0.006, 0.36], [0, 0.385]], 14, 2);
  return s;
}
function hangLantern() {
  // a chochin: a ribbed paper globe between two lacquered rings, with a tassel
  const s = new Shape(), prof: [number, number][] = [], H = 0.43;
  for (let j = 0; j <= 45; j++) { const v = j / 45, x = (v * 2 - 1) * 0.955; prof.push([0.47 * Math.pow(1 - Math.pow(Math.abs(x), 2.5), 1 / 2.2) * (1 + 0.010 * Math.cos(v * 15 * Math.PI * 2 + Math.PI)), 0.5 + x * H]); }
  s.lathe(prof, 36, 0);
  const r = prof[0][0] + 0.012, lo = prof[0][1], hi = prof[45][1];
  s.lathe([[r - 0.02, lo + 0.01], [r, lo + 0.005], [r, lo - 0.05], [r - 0.02, lo - 0.055], [0.02, lo - 0.055]].reverse() as [number, number][], 32, 1);
  s.lathe([[r - 0.02, hi - 0.01], [r, hi - 0.005], [r, hi + 0.05], [r - 0.02, hi + 0.055], [0.02, hi + 0.06]], 32, 1);
  s.lathe([[0.006, hi + 0.05], [0.006, 1.12]], 6, 1);
  s.lathe([[0, lo - 0.45], [0.036, lo - 0.45], [0.026, lo - 0.17], [0.012, lo - 0.145], [0.026, lo - 0.12], [0.020, lo - 0.10], [0.005, lo - 0.09], [0.005, lo - 0.05]], 12, 3);
  return s;
}
function lotusLantern() {
  // two rings of paper petals around a small fire
  const s = new Shape();
  for (const [n, len, lift, off, open] of [[9, 0.60, 0.30, 0, 0.30], [7, 0.50, 0.44, 0.45, 0.12], [5, 0.34, 0.40, 0.2, 0.02]]) for (let k = 0; k < n; k++) {
    const th = (k + off) / n * Math.PI * 2, c = Math.cos(th), z = Math.sin(th), base = s.v.length / 9, M = 18, W = 12;
    const at = (i: number, j: number): V3 => {
      const t = j / M, x = (i / W * 2 - 1), w = 0.72 * len * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(0.05 + 0.95 * t, 0.72))), 0.8) * (1 - 0.35 * Math.pow(t, 6)) * 0.62;
      const out = 0.10 + open * 0.35 + (len * (0.55 + open)) * Math.sin(t * 1.35) - 0.10 * t * t, y = 0.05 + lift * (1 - Math.cos(t * 1.75)) + 0.55 * x * x * w * 0.8, X = x * w, O = out - 0.9 * x * x * w * 0.35;
      return [c * O - z * X, y, z * O + c * X];
    };
    for (let j = 0; j <= M; j++) for (let i = 0; i <= W; i++) {
      const p = at(i, j), pi = at(Math.min(W, i + 0.5), j), pm = at(Math.max(0, i - 0.5), j), qj = at(i, Math.min(M, j + 0.5)), qm = at(i, Math.max(0, j - 0.5));
      const a: V3 = [pi[0] - pm[0], pi[1] - pm[1], pi[2] - pm[2]], b: V3 = [qj[0] - qm[0], qj[1] - qm[1], qj[2] - qm[2]];
      s.vert(p, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], i / W, j / M, 0);
    }
    for (let j = 0; j < M; j++) for (let i = 0; i < W; i++) { const q = base + j * (W + 1) + i; s.idx.push(q, q + 1, q + W + 1, q + 1, q + W + 2, q + W + 1); }
  }
  s.lathe([[0, 0.0], [0.40, 0.0], [0.42, 0.03], [0.36, 0.06], [0, 0.07]], 28, 1);
  s.lathe([[0, 0.10], [0.05, 0.10], [0.05, 0.20], [0.02, 0.24], [0.018, 0.28], [0.006, 0.35], [0, 0.37]], 12, 2);
  return s;
}
const FIRE: V3[] = [[0, 0.17, 0], [0, 0.33, 0], [0, 0.45, 0], [0, 0.26, 0]];
const PIVOT = [0.75, 0, 1.12, 0], TALL = [1.1, 0.95, 0.95, 0.5];

const palettes: Palette[] = [
  // night, mist, paper shade, paper, fire, accent
  { id: 'amber', name: 'Amber night', colors: ['#0b1226', '#3a3550', '#b8381a', '#ff9a3c', '#ffe9b8', '#ff6f59'], dark: true },
  { id: 'indigo', name: 'Indigo and rose', colors: ['#0c0f2c', '#38305f', '#a3305a', '#ff9d86', '#fff0d8', '#ff7fa2'], dark: true },
  { id: 'jade', name: 'Jade lake', colors: ['#061a1f', '#1f4a4a', '#b0501c', '#ffb454', '#fff2c8', '#8fd6a8'], dark: true },
  { id: 'vermilion', name: 'Vermilion', colors: ['#140b14', '#44232c', '#a5170f', '#ff5a32', '#ffdfae', '#ffb03c'], dark: true },
  { id: 'moon', name: 'Moon paper', colors: ['#0a1424', '#33475f', '#8a6a4c', '#f5d6a4', '#fffaf0', '#9ec3e6'], dark: true },
  { id: 'dusk', name: 'Late dusk', colors: ['#1d1a3c', '#7d4a63', '#b23a24', '#ffa04c', '#fff0c4', '#e87aa4'], dark: true },
];

interface Lantern { p: number; x: number; y: number; z: number; s: number; kind: number; seed: number; hue: number; yaw: number; want: number; lv: number; lean: number; leanV: number; roll: number; sx: number; sy: number; u: number; row: number; since: number }
interface Ring { x: number; z: number; t: number; v: number; L: number; warm: number }
interface Setup { eye: number; pitch: number; fov: number; hills: number; mist: number; rough: number }
const SETUPS: Setup[] = [
  { eye: 1.35, pitch: 0.15, fov: 0.80, hills: 1, mist: 0.028, rough: 1 },        // lake
  { eye: 2.3, pitch: -0.20, fov: 0.78, hills: 0.9, mist: 0.030, rough: 0.9 },   // river
  { eye: 1.35, pitch: 0.095, fov: 0.84, hills: 0.75, mist: 0.026, rough: 1 },     // garlands
  { eye: 1.15, pitch: -0.13, fov: 0.70, hills: 0.7, mist: 0.03, rough: 0.7 },    // close
  { eye: 1.5, pitch: 0.80, fov: 0.98, hills: 0.9, mist: 0.016, rough: 1 },       // ascent
  { eye: 3.7, pitch: -0.47, fov: 0.78, hills: 0.8, mist: 0.026, rough: 0.8 },    // round
];

class Lanterns implements ArtworkInstance {
  private pSky: Program; private pWater: Program; private pStreak: Program; private pLantern: Program; private pGlow: Program; private pCord: Program;
  private meshes: Mesh[]; private data: Float32Array[]; private n = [0, 0, 0, 0];
  private glow: Instances; private cord: Ribbon;
  private main: SmoothTarget | null = null; private refl: SmoothTarget | null = null; private streak: Target | null = null; private streak2: Target | null = null;
  private noise: NoiseKit;
  private hear = new Hear(0.3, 0.5); private notes = new Notes(0.09, 0.28, 2);
  private ls: Lantern[] = []; private built = '';
  private rings: Ring[] = []; private ringA = new Float32Array(MAXR * 4); private ringB = new Float32Array(MAXR * 4);
  private far = new Float32Array(MAXF * 4);
  private hist = new Float32Array(64 * 64); private histT = 0; private histI = 0;
  private pal = palettes[0]; private w = 0; private h = 0; private clock = 0; private flow = 0; private idle = 2;
  private rng: Rng;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.noise = new NoiseKit(ctx);
    this.pSky = ctx.program('lanterns.sky', SKY_F);
    this.pWater = ctx.program('lanterns.water', WATER_F);
    this.pStreak = ctx.program('lanterns.streak', STREAK_F);
    this.pLantern = ctx.program('lanterns.paper', LANTERN_F, LANTERN_V);
    this.pGlow = ctx.program('lanterns.glow', GLOW_F, GLOW_V);
    this.pCord = ctx.program('lanterns.cord', CORD_F, RIBBON_VERT);
    this.meshes = [skyLantern(), boxLantern(), hangLantern(), lotusLantern()].map((s) => s.mesh(gl));
    this.data = this.meshes.map(() => new Float32Array(MAXL * 12));
    this.glow = new Instances(gl, MAXL + MAXF, 2);
    this.cord = new Ribbon(gl, 4096);
    this.rng = new Rng(Math.floor(ctx.seed * 1e6) + 3);
    const r = new Rng(77);
    for (let i = 0; i < MAXF; i++) this.far.set([r.next(), r.next(), r.next(), r.next()], i * 4);
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.free();
    const gl = this.ctx.gl, fl = this.ctx.caps.floatRT, k = this.ctx.tier <= 0 ? 0.4 : 0.5;
    this.main = new SmoothTarget(gl, w, h, fl, 4);
    const rw = Math.max(8, Math.round(w * k)), rh = Math.max(8, Math.round(h * k));
    this.refl = new SmoothTarget(gl, rw, rh, fl, 4);
    this.streak = new Target(gl, rw >> 1, rh >> 1, fl); this.streak2 = new Target(gl, rw >> 1, rh >> 1, fl);
  }
  private free() { this.main?.dispose(); this.refl?.dispose(); this.streak?.dispose(); this.streak2?.dispose(); }
  setPalette(p: Palette) { this.pal = p; }

  // ------------------------------------------------------------- the scene
  private halfWidth(z: number, tx: number) { return Math.max(0.5, -z) * tx; }
  private build(lay: number, N: number, tx: number) {
    const r = new Rng(31 + lay), out: Lantern[] = [];
    const add = (o: Partial<Lantern>) => { out.push({ p: 0.5, x: 0, y: 0, z: -5, s: 1, kind: SKY, seed: r.next(), hue: r.chance(0.16) ? 0.55 + 0.45 * r.next() : 0, yaw: r.next() * 6.28, want: 0, lv: 0, lean: 0, leanV: 0, roll: r.next() * 6.28, sx: 0, sy: 0, u: r.next(), row: 0, since: 9, ...o }); };
    if (lay === LAKE) {
      const near = tx < 0.3 ? 3 : 5, afloat = Math.round(N * 0.24), rest = Math.max(4, N - near - afloat), order = [2, 0, 3, 1, 4];
      for (let i = 0; i < near; i++) add({ p: (i + 0.5) / near, z: -5.6 - 0.9 * (i % 2) - 0.4 * r.next(), kind: SKY, s: 1.12 - 0.05 * i, u: (order[i] + 0.4 * r.next()) / near });
      for (let i = 0; i < afloat; i++) { const d = (i * 0.61803 + 0.13) % 1; add({ p: (i + 0.5) / afloat, z: -7.2 - 13 * Math.pow(d, 1.3), kind: i % 4 === 1 ? LOTUS : BOX, s: 0.72 }); }
      for (let i = 0; i < rest; i++) { const d = (i * 0.61803 + 0.37) % 1; add({ p: (i + 0.5) / rest, z: -10 - 30 * Math.pow(d, 1.4), kind: SKY, s: 1.0 + 0.25 * r.next(), u: (i * 0.7549 + 0.3) % 1 }); }
    } else if (lay === RIVER) {
      for (let i = 0; i < N; i++) add({ p: ((i * 0.61803) % 1) * 0.94 + 0.03, u: (i + 0.5) / N, kind: i % 5 === 3 ? LOTUS : BOX, s: 0.76 + 0.12 * r.next() });
    } else if (lay === GARLAND) {
      const rows = Math.max(3, Math.min(6, Math.round(N / 9)));
      let made = 0;
      for (let k = 0; k < rows; k++) { const m = (tx < 0.35 ? 3 : 7) + k * 2; for (let i = -2; i < m + 2 && made < MAXL; i++, made++) add({ p: (i + 0.5) / m, row: k, z: -5.0 * Math.pow(1.5, k), kind: HANG, s: 0.74 - 0.12 * ((i + 0.5) / m) + 0.04 * r.next(), hue: (i + k + 5) % 5 === 2 ? 0.9 : 0 }); }
    } else if (lay === CLOSE) {
      const m = tx < 0.3 ? 4 : 7;
      for (let i = 0; i < m; i++) { const p = (i + 0.5) / m; add({ p, row: 0, u: p, z: -3.35 - 1.5 * (i % 2) - 0.5 * Math.sin(p * 3.14), kind: i % 3 === 1 ? BOX : LOTUS, s: (i % 3 === 1 ? 0.60 : 0.80) + 0.16 * (1 - p), hue: i % 2 ? 0 : 0.35 }); }
      for (let i = 0; i < N * 0.4; i++) { const p = (i * 0.61803 + 0.2) % 1; add({ p, row: 1, u: p, z: -8 - 16 * ((i * 0.7549) % 1), kind: i % 2 ? BOX : LOTUS, s: 0.7 }); }
    } else if (lay === ASCENT) {
      for (let i = 0; i < N * 0.8; i++) add({ p: (i + 0.5) / Math.floor(N * 0.8 + 0.99), z: -(1.6 + 9 * Math.pow((i * 0.61803 + 0.31) % 1, 1.3)), kind: SKY, u: (i * 0.7549 + 0.1) % 1, s: 0.95 + 0.2 * r.next() });
    } else {
      const rings = [[2.0, 9], [3.5, 15], [5.2, 21]], k = Math.max(0.5, N / 46);
      rings.forEach(([rad, c], row) => { const m = Math.min(28, Math.round(c * Math.min(1.25, k))); for (let i = 0; i < m; i++) add({ p: (i + 0.5) / m, row, u: rad, kind: row === 1 ? BOX : LOTUS, s: row === 1 ? 0.46 : 0.62, hue: row === 2 ? 0.8 : 0 }); });
    }
    if (out.length > MAXL) out.length = MAXL;
    this.ls = out;
  }
  private river(z: number) { return 1.5 * Math.sin(-z * 0.19 + 0.2) * Math.min(1, -z / 8) + 3.4 * Math.sin(-z * 0.052 + 2.6) * Math.min(1, Math.max(0, (-z - 6) / 22)); }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, dt = f.dt, lay = Math.max(0, Math.min(5, Math.round(P.scene ?? 0))), S = SETUPS[lay];
    const A = f.aspect, tall = A < 0.85, zoom = (P.zoom ?? 1) * (f.orbit.zoom ?? 1), hear = this.hear;
    this.noise.ready(); hear.update(f); this.clock += dt * f.motion;
    const rest = f.rest ?? 0, wind = P.wind ?? 0.4, speed = P.flow ?? 0.5;
    this.flow += dt * f.motion * (0.35 + 0.8 * hear.energy) * (0.3 + 1.4 * speed);

    // ---- camera
    const ty = Math.tan(Math.min(1.25, S.fov * (tall ? 1.32 : 1) / zoom) / 2), tx = ty * A;
    const soft = (x: number, m: number) => m * Math.tanh(x / m), yaw = soft(f.orbit.yaw, lay === ROUND ? 0.12 : 0.28) + 0.02 * Math.sin(this.clock * 0.07);
    const pit = S.pitch + soft(f.orbit.pitch, lay === ASCENT ? 0.5 : 0.16), eyeY = S.eye * (0.6 + 0.8 * (P.height ?? 0.5)) + 0.02 * Math.sin(this.clock * 0.23);
    const eye: V3 = [0, eyeY, 0], cp = Math.cos(pit), fwd: V3 = [Math.sin(yaw) * cp, Math.sin(pit), -Math.cos(yaw) * cp];
    const right: V3 = [Math.cos(yaw), 0, Math.sin(yaw)], up: V3 = [-Math.sin(yaw) * Math.sin(pit), cp, Math.cos(yaw) * Math.sin(pit)];
    const vp = mul(perspective(2 * Math.atan(ty), A, 0.1, 400), lookAt(eye, [fwd[0], eyeY + fwd[1], fwd[2]]));
    const horizon = 0.5 - 0.5 * Math.tan(pit) / ty;    // where the lake ends, 0 bottom .. 1 top

    // ---- lanterns
    const N = Math.round((P.count ?? 40) * (this.ctx.preview ? 0.7 : 1) * (tall && lay !== GARLAND ? 0.62 : 1)), key = lay + ':' + N + ':' + tall;
    if (key !== this.built) { this.built = key; this.build(lay, N, tx); }
    for (const n of this.notes.update(hear, f.realDt, 1, 62)) if (rest < 0.5) this.strike(Math.min(1, Math.max(0, (n.pitch - 0.04) / 0.84)), 0.45 + 0.55 * n.v, lay);
    this.idle -= dt; if (rest > 0.6 && this.idle <= 0) { this.idle = 1.6 + 2 * this.rng.next(); this.strike(this.rng.next(), 0.3, lay); }
    this.n.fill(0); this.cord.reset();
    let ng = 0;
    const g = this.glow.data, wide = lay === ASCENT ? tx * 0.9 : tx * 0.90;
    const ring = Math.max(0.35, P.ring ?? 1);
    for (const L of this.ls) {
      // light: quick to rise, slow to go
      L.since += f.realDt; L.want *= Math.exp(-f.realDt / (1.15 * ring));
      L.lv = env(L.lv, L.want + 0.10 * hear.at(0.05 + 0.84 * L.p), f.realDt, 0.045, 0.25);
      const t = this.clock, sd = L.seed * 40;
      let x = 0, y = 0, z = L.z, grow = 1, leanX = 0, leanZ = 0, yaw_ = L.yaw;
      const gust = 0.6 * Math.sin(t * 0.41 + L.p * 2.5 + z * 0.25) + 0.4 * Math.sin(t * 0.73 + sd);
      // a struck lantern rocks once and settles
      L.leanV += (-L.lean * 14 - L.leanV * 2.2) * Math.min(dt, 0.05); L.lean += L.leanV * Math.min(dt, 0.05);
      if (L.kind === SKY) {
        // rising: out of the lake, up past the top of the frame, and again
        const lookUp = lay === ASCENT, top = lookUp ? 13 + 3 * L.seed : eyeY + -z * Math.tan(Math.min(1.3, pit + Math.atan(ty))) * 1.04 + 0.4, low = lookUp ? 0.8 + -z * 0.25 : 0;
        const rate = (lookUp ? 0.26 : 0.075 + 0.030 * Math.pow(-z, 0.72)) / Math.max(1, top - low);
        L.u += dt * f.motion * rate * (0.45 + 0.7 * hear.energy + 0.9 * L.want) * (0.35 + 1.3 * speed);
        if (L.u > 1) { L.u -= 1; }
        y = low + L.u * (top - low) + 0.03 * Math.sin(t * 0.5 + sd);
        x = (L.p * 2 - 1) * (lookUp ? (0.5 + 0.09 * y - z * 0.40) * Math.max(0.5, Math.min(1.6, A)) * 1.05 : this.halfWidth(z, wide)) + 0.12 * gust * wind * (1 + y * 0.12);
        grow = Math.min(1, L.u * (lookUp ? 12 : 9)); grow = grow * grow * (3 - 2 * grow);
        if (lookUp) grow *= 1 - Math.max(0, Math.min(1, (L.u - 0.86) / 0.14));
        leanX = 0.05 * Math.sin(t * 0.6 + sd) * (0.4 + wind); leanZ = -0.10 * gust * wind + L.lean * 0.6; yaw_ += t * 0.05 * (L.seed - 0.5) * 2;
      } else if (L.kind === HANG) {
        // along a sagging cord
        const w2 = this.halfWidth(z, tx) * 1.12, q = L.p * 2 - 1, sag = 0.05 * -z, hang = eyeY + -z * Math.tan(S.pitch + Math.atan(ty * [0.99, 0.66, 0.41, 0.23, 0.11, 0.03][L.row]));
        x = q * w2; y = hang - sag * (1 - q * q) - 1.12 * L.s + 0.02 * gust * wind;
        leanZ = 0.16 * gust * wind + L.lean; leanX = 0.09 * Math.sin(t * 0.63 + sd) * wind + L.lean * 0.4;
      } else {
        if (lay === RIVER) {
          // carried away from us, one long winding line of lights
          const u = (L.u + this.flow * 0.011) % 1, zz = -1.2 - 62 * Math.pow(u, 1.75); z = zz;
          const w2 = Math.min(2.2 + 0.035 * -zz, this.halfWidth(zz, tx) * 0.94 + 0.4);
          x = this.river(zz) * Math.min(1, tx * 1.6) + (L.p * 2 - 1) * w2; grow = Math.min(1, (1 - u) * 10);
        } else if (lay === ROUND) {
          const a = (0.75 - L.p) * Math.PI * 2 + f.orbit.yaw + this.flow * 0.055 * (L.row === 1 ? -1 : 1) * (1.5 - 0.3 * L.row), k = Math.min(1, tx * 1.75);
          x = Math.cos(a) * L.u * k; z = -(eyeY / Math.tan(0.44)) * 0.98 + Math.sin(a) * L.u * 0.92 * Math.max(k, 0.7);
        } else {
          x = (L.p * 2 - 1) * this.halfWidth(z, tx) * (L.row ? 1 : 0.84) + 0.10 * Math.sin(t * 0.13 * (0.5 + speed) + sd); z += 0.12 * Math.sin(t * 0.11 + sd * 1.7);
        }
        x += 0.05 * gust * wind; y = -0.02 + 0.012 * Math.sin(t * 0.9 + sd);
        leanX = 0.035 * Math.sin(t * 0.77 + sd) * (0.4 + wind) + L.lean * 0.25; leanZ = 0.035 * Math.sin(t * 0.61 + sd * 2) * (0.4 + wind) + L.lean * 0.35; yaw_ += 0.25 * Math.sin(t * 0.07 + sd);
      }
      L.x = x; L.y = y; L.sx = z;
      const s = L.s * grow, cx = x - eye[0], cz = z - eye[2], c = cx * fwd[0] + (y - eyeY) * fwd[1] + cz * fwd[2];
      if (c < 0.25 || s < 0.01) continue;
      const pxTall = TALL[L.kind] * s / c / (2 * ty) * this.h;
      const flick = 1 + 0.05 * Math.sin(t * 5.3 + sd) * Math.sin(t * 3.1 + sd * 1.3), lv = L.lv * flick;
      if (pxTall > 14 && this.n[L.kind] < MAXL) this.data[L.kind].set([x, y, z, s, yaw_, leanX, leanZ, lv, L.hue, L.seed, PIVOT[L.kind], 0], this.n[L.kind]++ * 12);
      const body = 1 - Math.min(1, Math.max(0, (pxTall - 14) / 12));
      g.set([x, y + TALL[L.kind] * s * 0.48, z, TALL[L.kind] * s * 0.5, lv, L.hue, body, 0], ng++ * 8);
    }
    this.histT += f.realDt; if (this.histT > 1 / 20) { this.histT %= 1 / 20; this.histI = (this.histI + 1) & 63; this.hist.set(hear.hit, this.histI * 64); }
    ng = this.distant(lay, ng, tx, ty, pit, eyeY, P, hear);

    // ---- rings on the water
    let nr = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) { const r = this.rings[i]; r.t += dt; if (r.t > 3.4) this.rings.splice(i, 1); }
    for (const r of this.rings) {
      const u = r.t / 3.4, v = r.v * (1 - Math.exp(-r.t / 0.07)) * Math.pow(1 - u, 1.5);
      this.ringA.set([r.x, r.z, 0.25 + r.t * 0.62, v * (P.ripple ?? 0.5) * 2], nr * 4); this.ringB.set([r.L * (1 + 0.5 * u), r.warm, 0, 0], nr * 4); nr++;
    }

    // ---- draw
    const col = this.pal.colors.map(lin), fog = S.mist * (0.25 + 1.5 * (P.mist ?? 0.5)), glowAmt = 0.45 + 1.1 * (P.glow ?? 0.5), px = 2 * ty / this.h;
    const paint = (p: Program) => p.v3('uSky', col[0]).v3('uMist', col[1]).v3('uDeep', col[2]).v3('uPaper', col[3]).v3('uFlame', col[4]).v3('uAccent', col[5] ?? col[3]);
    const view = (p: Program) => p.v3('uEye', eye).f('uRight', right[0] * tx, right[1] * tx, right[2] * tx).f('uUp', up[0] * ty, up[1] * ty, up[2] * ty).v3('uFwd', fwd);
    const scene = (flip: number, pxs: number) => {
      gl.disable(gl.DEPTH_TEST);
      this.noise.bind(view(paint(this.pSky.use())).f('uFlip', flip).f('uPx', pxs).f('uFog', fog).f('uTime', this.clock).f('uHills', S.hills));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (flip > 0 && horizon > 0) {
        const p = view(paint(this.pWater.use())).tex('uRefl', this.refl!.tex).tex('uStreak', this.streak2!.tex);
        this.noise.bind(p).f('uTime', this.clock).f('uRough', 0.35 + 1.3 * wind * S.rough).f('uFog', fog).f('uLowY', Math.min(0.995, horizon + 0.002)).i('uRings', nr).v4('uRing', this.ringA).v4('uRingB', this.ringB);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (lay === GARLAND && flip > 0) { this.cords(vp, A, ty); blendPremul(gl); const cc = col[1].map((v, i) => v * 0.9 + col[2][i] * 0.12); this.pCord.use().f('uAspect', A).f('uPx', 1 / this.h).v3('uC', cc); this.cord.draw(); blendOff(gl); }
      gl.enable(gl.DEPTH_TEST);
      const q = paint(this.pLantern.use()).tex('uNoise', this.noise.tex);
      const mir = flip < 0 && lay === GARLAND ? -0.42 : flip;   // the garlands' mirror image is lowered into the frame
      this.noise.bind(q).f('uFlip', mir).v3('uEye', eye).f('uFog', fog).f('uGlow', glowAmt); this.mat(q, vp);
      for (let k = 0; k < 4; k++) if (this.n[k]) { q.f('uKind', k).v3('uFire', FIRE[k]); this.meshes[k].setInstances(this.data[k], this.n[k]); this.meshes[k].draw(this.n[k]); }
      blendPremul(gl); gl.depthMask(false);
      const w = paint(this.pGlow.use()).f('uFlip', mir).v3('uEye', eye).f('uFog', fog).f('uGlow', glowAmt).f('uPx', 2 * pxs / px / this.h).f('uProj', 1 / tx, 1 / ty); this.mat(w, vp);
      this.glow.draw(ng);
      gl.depthMask(true); blendOff(gl);
    };
    if (horizon > 0.001) {
      this.refl!.begin(0, 0, 0, 1);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, this.refl!.w, Math.min(this.refl!.h, Math.ceil(horizon * this.refl!.h) + 3));
      scene(-1, px * this.h / this.refl!.h); gl.disable(gl.SCISSOR_TEST); this.refl!.end();
      this.pStreak.use().tex('uT', this.refl!.tex).f('uStep', 0, 0.0095); blit(gl, this.streak);
      this.pStreak.use().tex('uT', this.streak!.tex).f('uStep', 0.0006 / Math.max(A, 0.5), 0.0021); blit(gl, this.streak2);
    }
    this.main!.begin(0, 0, 0, 1); scene(1, px); this.main!.end();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.main!.out.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, out.fbo);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, out.w, out.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  private mat(p: Program, m: M4) { const l = p.loc('uVP'); if (l) this.ctx.gl.uniformMatrix4fv(l, false, m); }

  /** One note lights one lantern: the nearest in pitch, in sight, and preferably not still ringing. */
  private strike(p: number, v: number, lay: number) {
    let best: Lantern | null = null, bc = 9;
    for (const L of this.ls) {
      if (L.sx === 0 || L.kind === SKY && (L.u < 0.06 || L.u > 0.9)) continue;
      const c = Math.abs(L.p - p) * 9 + 0.028 * Math.min(30, -L.sx) + (L.since < 0.5 ? 0.5 : 0) + (lay === RIVER && L.sx > -2.6 ? 1.5 : 0);
      if (c < bc) { bc = c; best = L; }
    }
    if (!best) return;
    best.want = Math.max(best.want, v); best.since = 0; best.leanV += (best.seed > 0.5 ? 1 : -1) * 0.30 * v;
    const float = best.kind === BOX || best.kind === LOTUS;
    if (float || p < 0.42) { if (this.rings.length >= MAXR) this.rings.shift(); this.rings.push({ x: best.x, z: best.sx, t: 0, v: v * (float ? 1 : 0.9), L: 0.10 + 0.11 * (1 - p), warm: float ? 1 : 0.35 }); }
  }
  /** The crowd far away: soft lights that pass each note on into the distance. */
  private distant(lay: number, n: number, tx: number, ty: number, pit: number, eyeY: number, P: Record<string, number>, hear: Hear) {
    const g = this.glow.data, F = this.far, M = Math.round((lay === CLOSE ? 46 : lay === ROUND ? 70 : lay === GARLAND ? 60 : lay === ASCENT ? 120 : lay === RIVER ? 60 : 170) * Math.min(1.5, (P.count ?? 40) / 40) * (this.ctx.preview ? 0.6 : 1));
    for (let i = 0; i < M && i < MAXF; i++) {
      const a = F[i * 4], b = F[i * 4 + 1], c = F[i * 4 + 2], d = F[i * 4 + 3];
      let x: number, y: number, z: number, s = 1, blur = 0, fade = 1;
      if (lay === RIVER || lay === GARLAND) { z = lay === RIVER ? -58 - 90 * b : -30 - 80 * b; x = lay === RIVER ? this.river(-60) + (this.river(z) - this.river(-60)) * 2.2 + (a * 2 - 1) * (d * d) * (3.5 + (-z - 58) * 0.10) : (a * 2 - 1) * -z * tx * 1.05; y = 0.35; s = 0.8; }
      else if (lay === CLOSE) { z = -13 - 24 * b; x = (a * 2 - 1) * -z * tx * 1.1; y = c < 0.6 ? 0.35 : 0.8 + 5 * d; blur = 1; s = 1.0; }
      else if (lay === ROUND) { z = -24 - 60 * b; x = (a * 2 - 1) * -z * tx * 1.05; y = 0.35; s = 0.9; }
      else if (lay === ASCENT) { const u = (c + this.flow * 0.006 * (0.6 + d)) % 1; z = -(14 + 34 * b); x = (a * 2 - 1) * (-z * 1.0 + 14) * Math.min(1.3, tx * 1.5); y = 1 + u * 62; fade = Math.min(1, u * 8, (1 - u) * 8); }
      else {
        const u = (c + this.flow * 0.0045 * (0.6 + 0.8 * d)) % 1; z = -36 - 110 * b; x = (a * 2 - 1) * -z * tx * 1.05;
        // most keep low over the water, a stream of them climbs away to the right
        y = 0.6 + Math.pow(u, 1.5) * (eyeY - z * Math.tan(pit + Math.atan(ty)) * (0.45 + 0.6 * a)); fade = Math.min(1, u * 12, (1 - u) * 6);
      }
      const late = Math.min(60, Math.round((-z - 10) * 0.32)), row = (this.histI - late + 128) & 63;
      const lv = 0.75 * this.hist[row * 64 + Math.min(63, Math.round(3 + a * 53))] + 0.05 * hear.energy;
      g.set([x, y, z, 0.5 * s * (0.8 + 0.4 * d) * (blur ? 0.95 : 1), lv, d > 0.86 ? 0.8 : 0, fade * (blur ? 0.5 + 0.5 * c : 0.95), blur], n * 8); n++;
    }
    return n;
  }
  private cords(vp: M4, A: number, ty: number) {
    const pts: number[] = [], rows = new Map<number, Lantern[]>();
    for (const L of this.ls) { if (!rows.has(L.row)) rows.set(L.row, []); rows.get(L.row)!.push(L); }
    this.cord.reset();
    for (const [row, l] of rows) {
      const n = l.length; pts.length = 0;
      const at = (i: number): V3 => { const L = l[Math.max(0, Math.min(n - 1, i))]; return [L.x, L.y + 1.12 * L.s, L.sx]; };
      const first = at(0), second = at(1), last = at(n - 1), prev = at(n - 2);
      const P = (i: number): V3 => i < 0 ? [first[0] + i * (second[0] - first[0]), first[1] + i * (second[1] - first[1]) * 1.1, first[2]] : i >= n ? [last[0] + (i - n + 1) * (last[0] - prev[0]), last[1] + (i - n + 1) * (last[1] - prev[1]) * 1.1, last[2]] : at(i);
      for (let i = -3; i < n + 2; i++) for (let k = 0; k < 6; k++) {
        const t = k / 6, p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2), c = [0, 1, 2].map((q) => 0.5 * (2 * p1[q] + (p2[q] - p0[q]) * t + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * t * t + (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * t * t * t));
        const w = vp[3] * c[0] + vp[7] * c[1] + vp[11] * c[2] + vp[15], X = (vp[0] * c[0] + vp[4] * c[1] + vp[8] * c[2] + vp[12]) / w, Y = (vp[1] * c[0] + vp[5] * c[1] + vp[9] * c[2] + vp[13]) / w;
        pts.push((X * 0.5 + 0.5) * A, Y * 0.5 + 0.5, 0.0065 / w / ty * 0.5, Math.max(0.25, 0.95 - row * 0.12));
      }
      this.cord.line(pts, 1 / this.h);
    }
  }
  dispose() { this.free(); for (const m of this.meshes) m.dispose(); this.glow.dispose(); this.cord.dispose(); this.noise.dispose(); }
}

const at = (p: Record<string, number>) => Math.round(p.scene ?? 0);
export const lanterns: ArtworkDef = {
  id: 'lanterns',
  name: 'Lanterns',
  collection: 'Landscape',
  blurb: 'Paper lanterns on a dark lake, floating, hanging or rising into the night. Each note lights the lantern tuned to it, low on the left to high on the right.',
  palettes,
  roles: ['Night', 'Mist', 'Paper shade', 'Paper', 'Fire', 'Accent'],
  tint: 3,
  controls: [
    { id: 'scene', label: 'Scene', hint: 'Where the lanterns are', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => ['Lake', 'River', 'Garlands', 'Close', 'Ascent', 'Round'][Math.round(v)] ?? '' },
    { id: 'count', label: 'Lanterns', hint: 'How many lanterns are out tonight', min: 20, max: 90, step: 1, default: 40, format: (v) => String(Math.round(v)) },
    { id: 'glow', label: 'Glow', hint: 'How strongly the lanterns shine', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'ring', label: 'Afterglow', hint: 'How long a struck lantern stays bright', min: 0.4, max: 2.5, step: 0.01, default: 1 },
    { id: 'flow', label: 'Drift speed', hint: 'How fast the lanterns rise or float away', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => at(p) !== 2 },
    { id: 'wind', label: 'Wind', hint: 'Sways the lanterns and ruffles the water', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'mist', label: 'Mist', hint: 'How soon the distance dissolves', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'ripple', label: 'Rings', hint: 'How strongly notes ring out on the water', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => at(p) !== 4 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer to the lanterns or further away', min: 0.75, max: 1.6, step: 0.01, default: 1, group: 'camera' },
    { id: 'height', label: 'Height', hint: 'Near the water or higher above it', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.024, bloom: 0.11, vignette: 0.2, lift: [0.002, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  draggable: true,
  drift: 0.35,
  create: (ctx) => new Lanterns(ctx),
  variants: [
    { name: 'Lantern Lake', params: { scene: 0 }, palette: 'amber' },
    { name: 'Down the River', params: { scene: 1 }, palette: 'jade' },
    { name: 'Garlands', params: { scene: 2, wind: 0.5 }, palette: 'vermilion' },
    { name: 'Lotus Lights', params: { scene: 3, wind: 0.25 }, palette: 'indigo' },
    { name: 'Ascent', params: { scene: 4 }, palette: 'dusk' },
    { name: 'Round Dance', params: { scene: 5, wind: 0.25 }, palette: 'moon' },
  ],
};
