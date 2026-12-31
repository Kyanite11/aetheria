// Quartz: hundreds of six-sided crystals as real geometry, drawn like glass.
//
// Every crystal is an instance of one of a few hand-tuned shapes (a tapering six-sided prism closed by six
// uneven rhombohedral faces, as in real quartz). The geometry gives smooth multisampled silhouettes; inside
// each facet the fragment shader then follows the view ray through the crystal analytically: it bends on the
// way in, bounces off the inner facets, soaks up colour on the way, picks up the light that is climbing
// inside, and leaves towards the studio lights or the picture behind.

import { PRELUDE, type GL, type Program } from '../../gl/core';
import { Rng } from '../../lib/rng';
import { Mesh } from './solid';

export const SHAPES = 8;
const FACES = 12;           // 6 prism faces, 6 tip faces
const TAPER = 0.028;
const BASE = 2;             // where the stored shapes are cut off below the shoulder
export const RUN = 9;           // length of the cave before it repeats
export const INST = 20;     // floats per crystal

type P3 = [number, number, number];

/** Eight quartz points: plane equations and the triangles they enclose. */
export class QuartzShapes {
  tex: WebGLTexture;
  planes = new Float32Array(SHAPES * FACES * 4);
  scaled = new Float32Array(SHAPES * FACES * 4);
  verts = 0;
  constructor(private gl: GL) {
    const rng = new Rng(77), all: number[][] = [];
    for (let s = 0; s < SHAPES; s++) {
      const pl: number[][] = [];
      const flat = s % 4 === 3 ? 0.72 : 1; // now and then a flattened crystal
      const off: number[] = [];
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3, w = 0.9 * (0.88 + 0.22 * rng.next()) * (j % 3 === 0 ? flat : 1);
        off.push(w); pl.push([Math.cos(a), Math.sin(a), TAPER * w, w]);
      }
      // three large faces meet near the axis, the three between them sit a little further out
      const beta = (51.8 * Math.PI) / 180, ax = 0.16 * rng.gauss() * 0.5, ay = 0.16 * rng.gauss() * 0.5, top = 1.16;
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3, n: P3 = [Math.sin(beta) * Math.cos(a), Math.sin(beta) * Math.sin(a), Math.cos(beta)];
        const out = (j % 2 === s % 2 ? 0.0 + 0.1 * rng.next() : 0.06 + 0.2 * rng.next());
        pl.push([...n, n[0] * ax + n[1] * ay + n[2] * (top + out)]);
      }
      const tris: number[] = [];
      for (let i = 0; i < FACES; i++) {
        const poly = face(pl, i);
        for (let k = 1; k + 1 < poly.length; k++) for (const q of [poly[0], poly[k], poly[k + 1]]) tris.push(q[0], q[1], q[2], i);
      }
      all.push(tris);
      pl.forEach((p, i) => this.planes.set(p, (s * FACES + i) * 4));
    }
    this.verts = Math.max(...all.map((t) => t.length / 4));
    const d = new Float32Array(this.verts * SHAPES * 4);
    all.forEach((t, s) => { d.set(t, s * this.verts * 4); for (let v = t.length / 4; v < this.verts; v++) d.set(t.slice(0, 4), (s * this.verts + v) * 4); });
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.verts, SHAPES, 0, gl.RGBA, gl.FLOAT, d);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  /** Plane equations with the points stretched by k (same stretch as the vertex shader). */
  sharp(k: number) {
    const a = this.planes, b = this.scaled;
    for (let i = 0; i < a.length; i += 4) {
      const z = a[i + 2] / k, l = 1 / Math.hypot(a[i], a[i + 1], z);
      b[i] = a[i] * l; b[i + 1] = a[i + 1] * l; b[i + 2] = z * l; b[i + 3] = a[i + 3] * l;
    }
    return b;
  }
  mesh(max: number) {
    const id = new Float32Array(this.verts).map((_, i) => i);
    return new Mesh(this.gl, id, [1], undefined, [4, 4, 4, 4, 4], max);
  }
  bind(p: Program, k: number) {
    p.tex('uShape', this.tex).f('uSharp', k);
    const l = p.loc('uPlane[0]'); if (l) this.gl.uniform4fv(l, this.sharp(k));
    return p;
  }
  dispose() { this.gl.deleteTexture(this.tex); }
}

/** The polygon of plane i, clipped by all the others. */
function face(pl: number[][], i: number): P3[] {
  const n = pl[i], l = Math.hypot(n[0], n[1], n[2]), u: P3 = [n[0] / l, n[1] / l, n[2] / l];
  const h: P3 = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const cr = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let t = cr(h, u); const tl = Math.hypot(...t); t = [t[0] / tl, t[1] / tl, t[2] / tl];
  const b = cr(u, t), o: P3 = [u[0] * n[3] / l, u[1] * n[3] / l, u[2] * n[3] / l], S = 20;
  let poly: P3[] = ([[-S, -S], [S, -S], [S, S], [-S, S]] as const).map(([x, y]) => [o[0] + t[0] * x + b[0] * y, o[1] + t[1] * x + b[1] * y, o[2] + t[2] * x + b[2] * y]);
  for (const c of [...pl.filter((_, k) => k !== i), [0, 0, -1, BASE]]) {
    const d = (p: P3) => c[3] - (c[0] * p[0] + c[1] * p[1] + c[2] * p[2]), next: P3[] = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length], a = d(p), e = d(q);
      if (a >= 0) next.push(p);
      if (a > 0 !== e > 0 && a !== e) { const s = a / (a - e); next.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[2] + (q[2] - p[2]) * s]); }
    }
    poly = next; if (poly.length < 3) return [];
  }
  return poly;
}

/** Shared by the depth pass and the glass pass, so both put every corner in exactly the same place. */
export const QUARTZ_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location=0) in float aId;
layout(location=1) in vec4 iA;   // root, radius
layout(location=2) in vec4 iB;   // axis, roll
layout(location=3) in vec4 iC;   // length, pitch, shape, rank (shown while rank < uCount)
layout(location=4) in vec4 iD;   // up (away from the ground), delay
layout(location=5) in vec4 iE;   // how much it answers, seed, reach, how pale
uniform sampler2D uShape, uBand;
uniform mat4 uVP;
uniform mat3 uRot;
uniform vec3 uEye;
uniform float uSharp, uHeight, uReach, uCount, uThick, uHide, uWrap, uTravel, uFlip, uFar;
invariant gl_Position;
centroid out vec3 vObj;
flat out float vFace;
flat out vec4 vS;      // L, shape, pitch, seed
flat out vec3 vCam, vT, vB, vA;
flat out vec4 vRoot;   // root, radius
flat out vec4 vUp;     // up, answer
flat out vec3 vM;      // delay, height in radii, pale
void main() {
  vec4 sv = texelFetch(uShape, ivec2(int(aId), int(iC.z)), 0);
  vec4 band = textureLod(uBand, vec2((iC.y * 63.0 + 0.5) / 64.0, 0.5), 0.0);
  float show = smoothstep(0.0, 0.06, uCount - iC.w);
  vec3 root = iA.xyz;
  if (uWrap > 0.0) root.z = mod(root.z + uTravel, uWrap) - uWrap;
  if (uWrap > 0.0) show *= mix(0.55, 1.0, smoothstep(-0.7, -1.7, root.z));
  root = uRot * root;
  vec3 up = uRot * iD.xyz, ax = uRot * normalize(iB.xyz);
  float len = iC.x * uHeight * show * max(0.25, 1.0 + uReach * iE.z * band.r);
  float R = min(iA.w * uThick * show * (1.0 + 0.10 * uReach * iE.z * band.r), len * 0.36) + 1e-5;
  vec3 h0 = abs(iB.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t0 = normalize(cross(h0, normalize(iB.xyz))), b0 = cross(normalize(iB.xyz), t0);
  float cr = cos(iB.w), sr = sin(iB.w);
  vec3 T = uRot * (t0 * cr + b0 * sr), B = uRot * (b0 * cr - t0 * sr);
  float L = max(len / R - 1.2 * uSharp, 0.55 * uSharp);
  vec3 o = sv.z < -${(BASE - 0.001).toFixed(3)} ? vec3(sv.xy * (1.0 + ${TAPER} * L / uSharp) / ${(1 + TAPER * BASE).toFixed(4)}, -L) : vec3(sv.xy, max(sv.z * uSharp, -L));
  vec3 w = root + R * (T * o.x + B * o.y + ax * (o.z + L));
  vec3 rel = uEye - root;
  vObj = o; vFace = sv.w; vS = vec4(L, iC.z, iC.y, iE.y); vT = T; vB = B; vA = ax;
  vCam = vec3(dot(rel, T), dot(rel, B), dot(rel, ax)) / R - vec3(0.0, 0.0, L);
  vRoot = vec4(root, R); vUp = vec4(up, iE.x); vM = vec3(iD.w - root.z * uFar, L + 1.2 * uSharp, iE.w);
  w.y *= 1.0 - 2.0 * uFlip;
  gl_Position = uVP * vec4(w, 1.0);
  // the far side of the planet is behind its core: don't draw it
  vec3 ru = normalize(root + 1e-5); float c = dot(ru, normalize(uEye));
  if (show <= 0.001 || (uHide > 0.0 && c < -0.05 && length(root + ax * len) * sqrt(max(0.0, 1.0 - c * c)) < uHide)) gl_Position = vec4(0.0, 0.0, -9.0, 1.0);
}`;

export const DEPTH_FRAG = `#version 300 es
precision mediump float;
out vec4 fragColor;
void main() { fragColor = vec4(0.0); }`;

/** The studio around the crystals, drawn once into a square map (every direction folded onto it). */
export const STUDIO_FRAG = PRELUDE + `
uniform vec3 uBg, uSky, uKeyCol, uRimCol;
float softbox(vec3 d, vec3 K, vec2 size, float soft) {
  vec3 U = normalize(cross(vec3(0.0, 1.0, 0.0), K)), V = cross(K, U);
  float z = dot(d, K);
  vec2 q = abs(vec2(dot(d, U), dot(d, V))) / max(z, 1e-3);
  vec2 m = smoothstep(size + soft, size - soft, q);
  return z > 0.0 ? m.x * m.y : 0.0;
}
const vec3 KEY = vec3(-0.5145, 0.7203, 0.4654);
const vec3 RIM = vec3(0.8018, 0.2673, -0.5345);
vec3 studio(vec3 d) {
  vec3 c = mix(uBg * 0.25, uSky, smoothstep(-0.7, 0.9, d.y));
  float k = max(dot(d, KEY), 0.0), r = max(dot(d, RIM), 0.0);
  c += uKeyCol * (0.10 * k * k + 3.4 * softbox(d, KEY, vec2(0.34, 0.55), 0.14) * (0.4 + 0.9 * k * k * k * k));
  c += uRimCol * (0.16 * r * r + 2.6 * softbox(d, RIM, vec2(0.16, 1.2), 0.1));
  c += uKeyCol * 0.9 * softbox(d, normalize(vec3(0.62, 0.5, 0.6)), vec2(0.07, 0.7), 0.06);
  c += uRimCol * 0.9 * softbox(d, normalize(vec3(-0.85, -0.1, -0.5)), vec2(0.10, 0.9), 0.08);
  // lights behind the crystals, which only show through them: this is what makes glass look clear
  c += uKeyCol * 1.5 * softbox(d, normalize(vec3(-0.42, 0.25, -0.88)), vec2(0.13, 0.75), 0.12);
  c += mix(uKeyCol, uRimCol, 0.5) * 1.1 * softbox(d, normalize(vec3(0.38, -0.12, -0.92)), vec2(0.07, 0.8), 0.07);
  c += uKeyCol * 1.2 * softbox(d, normalize(vec3(0.05, 0.72, -0.7)), vec2(0.7, 0.13), 0.12);
  c += uRimCol * 0.7 * softbox(d, normalize(vec3(0.1, -0.75, -0.65)), vec2(0.6, 0.1), 0.1);
  return c;
}
void main() {
  vec2 f = vUv * 2.0 - 1.0;
  vec3 d = vec3(f, 1.0 - abs(f.x) - abs(f.y));
  float t = max(-d.z, 0.0);
  d.xy += vec2(d.x >= 0.0 ? -t : t, d.y >= 0.0 ? -t : t);
  fragColor = vec4(studio(normalize(d)), 1.0);
}`;
/** Soft noise as a tiling texture: 32 cells across, r and g independent. */
export const NOISE_FRAG = PRELUDE + `
float cell(vec2 p, float s) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h; for (int k = 0; k < 4 + uZero_; k++) { vec2 c = mod(i + vec2(float(k & 1), float(k >> 1)), 32.0); h[k] = hash12(c + s); }
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
void main() { vec2 p = vUv * 32.0; fragColor = vec4(cell(p, 0.0), cell(p, 71.0), 0.0, 1.0); }`;

export const QUARTZ_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform highp int uZero_;
centroid in vec3 vObj;
flat in float vFace;
flat in vec4 vS;
flat in vec3 vCam, vT, vB, vA;
flat in vec4 vRoot;
flat in vec4 vUp;
flat in vec3 vM;
out vec4 fragColor;
uniform vec4 uPlane[${SHAPES * FACES}];
uniform sampler2D uBand, uTrail, uPrev;
uniform vec2 uTrailHead;
uniform mat4 uVP;
uniform vec3 uRootCol, uTipCol, uGlowA, uGlowB, uHaze;
uniform float uClear, uInner, uClimb, uPx, uIrid, uHazeK, uCrowd, uNear;
uniform int uBounce;
uniform sampler2D uStudio, uNoise;
uniform vec3 uSky, uKeyCol;
const vec3 KEY = vec3(-0.5145, 0.7203, 0.4654);
// turn: how many of the map's texels one pixel spans. A thin rounded edge sweeps past the whole studio, so it gets
// the average light there: an even, dimmer line instead of a row of bright dots.
vec3 studio(vec3 d, float turn) {
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 f = d.z >= 0.0 ? d.xy : (1.0 - abs(d.yx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.y >= 0.0 ? 1.0 : -1.0);
  return textureLod(uStudio, f * 0.5 + 0.5, log2(1.0 + turn)).rgb;
}
float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
vec2 noise22(vec2 p) { return textureLod(uNoise, p / 32.0, 0.0).rg; }
float noise2(vec2 p) { return noise22(p).r; }
vec3 world(vec3 o) { return vT * o.x + vB * o.y + vA * o.z; }
// the light inside at height h (0 root .. 1 tip): what this pitch played, climbing
vec2 climb(float h) {
  float ago = vM.x + (h * 0.9 + 0.02) * uClimb * mix(1.35, 0.75, vS.z);
  float r = uTrailHead.x - 1.5 - ago * 60.0;
  vec2 v = textureLod(uTrail, vec2((vS.z * 63.0 + 0.5) / 64.0, (r + 0.5) / uTrailHead.y), 0.0).rg;
  return vec2(v.r, pow(v.g + 1e-4, 1.4)) * vUp.w;
}
vec2 inside(vec3 q, float h) {
  if (vM.z < 0.0) {
    float f = -1e3;
    int b0 = int(vS.y) * ${FACES} + 6;
    for (int j = 0; j < 6 + uZero_; j++) { vec4 k = uPlane[b0 + j]; f = max(f, (dot(k.xyz, q) - k.w) / k.z); }
    // f is 0 on the tip faces and falls towards the root
    float x = 1.0 + f / (vM.y - 0.6);
    vec3 v = textureLod(uBand, vec2((clamp(x, 0.0, 1.0) * 63.0 + 0.5) / 64.0, 0.5), 0.0).gba;
    return vec2(0.0, 0.7 * v.z * v.z + 0.35 * v.x + 0.12 * v.y * v.y) * smoothstep(-0.02, 0.05, x);
  }
  return climb(h);
}
// a little light inside a crystal shows its own colour, a lot of it the colour of the light
vec3 lit(float x) { vec3 g = mix(uGlowA, uGlowB, vS.z); return mix(uTipCol * 1.3 + 0.12 * g, g, smoothstep(0.05, 0.9, x)) * x; }
float gSide;  // how much this place on the ground faces the key light
vec3 ground(float spill) { return mix(uRootCol, uTipCol, 0.45) * 0.09 * gSide + lit(spill); }
// what light arrives from direction d at height z above the root (both in world units)
vec3 around(vec3 d, vec3 s, float hz, float spill) {
  float g = dot(d, vUp.xyz);
  float open = smoothstep(-0.25, 0.65, g + (hz - 0.45) * uCrowd);
  // low rays end among the neighbours: patches of light and dark
  float n = noise2(vec2(d.x + 0.6 * d.z, d.y - 0.5 * d.z) * 5.0 + vS.w * 60.0);
  return mix(ground(spill) * (0.25 + 1.6 * n * n * 1.6), s * mix(0.55, 1.0, gSide), open);
}
void main() {
  int base = int(vS.y) * ${FACES}, fi = int(vFace + 0.5);
  float L = vS.x, H = vM.y, seed = vS.w;
  gSide = 0.12 + 0.88 * smoothstep(-0.55, 0.9, dot(vUp.xyz, KEY));
  vec3 p = vObj, rd = normalize(vObj - vCam);
  float dist = length(vObj - vCam), px = dist * uPx;          // one pixel, in crystal radii
  vec4 F0 = uPlane[base + fi];
  // the nearest edge of this facet, and the facet beyond it
  float e = 1e3; vec3 nn = F0.xyz;
  for (int j = 0; j < ${FACES} + uZero_; j++) {
    if (j == fi) continue;
    vec4 q = uPlane[base + j];
    float c = dot(q.xyz, F0.xyz), s = (q.w - dot(q.xyz, p)) / sqrt(max(1e-4, 1.0 - c * c));
    if (s < e) { e = s; nn = q.xyz; }
  }
  e = max(e, 0.0);
  float bw = max(0.035, px * 1.8);
  // (only between two facets we can see: at the outline a rounded edge would be thinner than a pixel)
  float bev = (1.0 - smoothstep(0.0, bw, e)) * smoothstep(0.02, 0.3, dot(nn, -rd));
  vec3 n = F0.xyz;
  // fine growth lines across the prism faces
  if (fi < 6) n.z += 0.05 * (noise2(vec2(p.z * 9.0 + seed * 50.0, vFace)) - 0.5) * smoothstep(0.12, 0.02, px);
  // no real facet is perfectly flat: a slow waviness lets the reflections slide across it
  vec2 wv = noise22(vec2(p.x + p.y, p.z) * 1.7 + seed * 70.0 + vFace * 3.0) - 0.5;
  n = normalize(n + 0.13 * (cross(n, vec3(0.31, 0.2, 0.93)) * wv.x + vec3(0.0, 0.0, 1.0) * wv.y));
  vec3 nb = normalize(n + nn * bev);
  float cosi = max(dot(-rd, nb), 0.02);
  float F = 0.045 + 0.955 * pow(1.0 - cosi, 5.0);
  float hs = clamp((p.z + L) / H, 0.0, 1.0);
  float lenW = H * vRoot.w;
  vec4 band = textureLod(uBand, vec2((vS.z * 63.0 + 0.5) / 64.0, 0.5), 0.0);
  float spill = band.g * band.g * uInner * 0.8;
  vec3 rw = world(reflect(rd, nb));
  vec3 refl = around(rw, studio(rw, 170.0 * px / bw * smoothstep(0.0, 0.25, bev)), hs * lenW, spill * 0.5);
  // in the cave the nearest facets would mirror the lamps as flat bright shapes
  if (uNear > 0.0) refl *= mix(1.0, smoothstep(0.7, 2.6, dist * vRoot.w), 0.85 * (1.0 - bev));
  vec3 film = vec3(1.0);
  if (uIrid > 0.0) { float ph = 5.0 * cosi + 1.6 * hs + seed * 2.0; film = mix(vec3(1.0), 0.55 + 0.75 * cos(ph + vec3(0.0, 2.1, 4.2)), uIrid); F = mix(F, max(F, 0.16), uIrid); }
  vec3 col = refl * F * film;

  // inside; the ray starts a hair below a rounded edge, so edges stay whole
  p -= nn * bev * bw * 0.6;
  vec3 T = vec3(1.0 - F), d = refract(rd, nb, 0.647);
  vec3 sigR = -log(clamp(uRootCol, 0.02, 0.98)), sigT = -log(clamp(uTipCol, 0.02, 0.98));
  if (vM.z < 0.0) { sigR += vec3(0.42, 0.47, 0.5); sigT += vec3(0.42, 0.47, 0.5); }  // the big one is deep and a little smoky
  float dens = mix(0.95, 0.3, uClear), milkK = mix(1.5, 0.08, uClear) * (0.7 + 0.6 * seed) * (vM.z < 0.0 ? 0.45 : 1.0 + vM.z * 0.5);
  vec3 glowC = mix(uGlowA, uGlowB, vS.z), amb = 0.2 * uSky + 0.07 * uKeyCol;
  // one cloudy veil per crystal, a healed fracture
  vec3 vn = normalize(vec3(hash1(seed) - 0.5, hash1(seed + 1.7) - 0.5, 0.9 * hash1(seed + 3.1) + 0.15));
  float vz = -L + H * (0.15 + 0.45 * hash1(seed + 5.3));
  for (int b = 0; b < uBounce + uZero_; b++) {
    float t1 = 1e3, t2 = 1e3; vec3 n1 = vec3(0.0, 0.0, 1.0), n2 = n1;
    for (int j = 0; j < ${FACES} + uZero_; j++) {
      vec4 q = uPlane[base + j];
      float dn = dot(q.xyz, d);
      if (dn > 1e-3) {
        float t = max(0.0, (q.w - dot(q.xyz, p)) / dn);
        if (t < t1) { t2 = t1; n2 = n1; t1 = t; n1 = q.xyz; } else if (t < t2) { t2 = t; n2 = q.xyz; }
      }
    }
    float tb = d.z < -1e-3 ? max(0.0, (-L - p.z) / d.z) : 1e3;
    float t = min(min(t1, tb), 40.0);
    // colour and cloudiness along the way
    vec3 qa = p + d * t * 0.25, qb = p + d * t * 0.75;
    float ha = clamp((qa.z + L) / H, 0.0, 1.0), hb = clamp((qb.z + L) / H, 0.0, 1.0), hm = 0.5 * (ha + hb);
    vec3 A = exp(-mix(sigR, sigT, smoothstep(0.1, 0.9, hm)) * dens * t);
    float cloud = noise2(vec2(qa.x + qb.z * 0.7, qa.y - qa.z * 0.55) * 2.3 + seed * 30.0);
    float milk = 1.0 - exp(-t * milkK * (0.04 + 1.5 * cloud * exp(-hm * 4.5)));
    // the climbing light, brightest along the axis
    float gl = 0.0, core = vM.z < 0.0 ? 1.2 : 4.0;
    for (int k = 0; k < 2 + uZero_; k++) {
      vec3 q = k == 0 ? qa : qb; float h = k == 0 ? ha : hb; vec2 g = inside(q, h);
      gl += 0.5 * t * exp(-dot(q.xy, q.xy) * core) * (1.7 * g.g + 0.16 * g.r * g.r) * (1.0 - 0.5 * h);
    }
    gl += 0.5 * t * band.g * exp(-hm * 4.0) * 0.5;
    vec3 body = mix(uRootCol, uTipCol, hm);
    vec3 em = lit(gl * uInner * 1.6);
    vec3 fog = (body * 0.5 + 0.5 * uRootCol) * (amb * gSide + 0.4 * gSide * uKeyCol * smoothstep(0.0, 0.8, hm * lenW * uCrowd) + lit(spill) * 0.4);
    float tv = (vz - dot(vn, p) * 1.0) / (abs(dot(vn, d)) < 1e-3 ? 1e-3 : dot(vn, d));
    if (tv > 0.0 && tv < t && b < 2) {
      vec3 q = p + d * tv; float v = noise2(q.xy * 3.0 + seed * 40.0) * 0.65 + noise2(q.xy * 8.0 - seed * 20.0) * 0.35;
      milk = mix(milk, 1.0, smoothstep(0.42, 0.75, v) * 0.4 * (1.0 - 0.7 * uClear));
    }
    col += T * (em + fog * milk);
    T *= A * (1.0 - milk);
    p += d * t;
    if (tb < t1) { col += T * ground(spill * 1.6 + 0.6 * uInner * climb(0.0).g); T = vec3(0.0); break; }
    // leaving: soften the inner edges over a pixel or two, so they never step
    float w = max(0.06, px * 5.0) / max(0.15, dot(n1, d));
    float inner = 1.0 - smoothstep(0.0, w, t2 - t1), turn = 90.0 * px / max(0.06, px * 5.0) * smoothstep(0.0, 0.25, inner);
    vec3 nq = normalize(mix(n1, n2, 0.5 * inner));
    float ci = max(dot(nq, d), 0.0), s2 = 2.386 * (1.0 - ci * ci);
    float Fi = 1.0, ct = sqrt(max(0.0, 1.0 - s2));
    if (s2 < 1.0) Fi = 0.045 + 0.955 * pow(1.0 - ct, 5.0);
    float hq = clamp((p.z + L) / H, 0.0, 1.0);
    if (Fi < 0.995) {
      // three slightly different bends give the fringes of colour
      vec3 dt = d - nq * ci;
      vec3 oR = dt * 1.515 + nq * sqrt(max(0.0, 1.0 - 2.295 * (1.0 - ci * ci))), oB = dt * 1.575 + nq * sqrt(max(0.0, 1.0 - 2.481 * (1.0 - ci * ci)));
      vec3 wR = world(oR), wB = world(oB), cR = studio(wR, turn), cB = studio(wB, turn);
      vec3 ex = around(wR, vec3(cR.r, 0.5 * (cR.g + cB.g), cB.b), hq * lenW, spill);
      // the picture behind, seen through the crystal
      vec3 wp = vRoot.xyz + vRoot.w * (world(p) + vA * L) + normalize(wR + wB) * 0.3;
      vec4 cp = uVP * vec4(wp, 1.0);
      vec2 uv = cp.xy / max(cp.w, 1e-3) * 0.5 + 0.5;
      vec2 m = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(1.0), vec2(0.94), uv);
      ex += 0.4 * textureLod(uPrev, uv, 2.0).rgb * m.x * m.y * step(0.01, cp.w);
      col += T * (1.0 - Fi) * ex;
    }
    T *= Fi;
    d = reflect(d, nq);
  }
  col += T * (0.35 * mix(uRootCol, uTipCol, hs) * gSide * (amb + 0.2 * uKeyCol) + ground(spill) * 0.4);
  // bright, slightly rounded edges
  float edge = bev * min(1.0, 0.05 / bw);
  col += edge * (0.012 * uKeyCol + 0.32 * refl) * smoothstep(0.0, 0.4, hs) + edge * glowC * climb(hs).g * uInner * 0.5;
  // dark where they grow out of the ground
  float root = smoothstep(0.0, 0.32, hs * lenW * uCrowd * 1.5);
  col *= 0.25 + 0.75 * root;
  // in the cave they melt into the rock they come out of
  if (uNear > 0.0) col = mix(mix(uRootCol, uTipCol, 0.65) * 0.07 * gSide + mix(uTipCol, glowC, 0.15) * spill * 0.625, col, smoothstep(0.0, 0.34, hs * lenW - 1.1 * vRoot.w - 0.02));
  if (uNear > 0.0) col = mix(uHaze * 0.7, col, smoothstep(0.3, 1.1, dist * vRoot.w));
  col = mix(uHaze, col, exp(-uHazeK * max(0.0, dist * vRoot.w - 0.8)));
  fragColor = vec4(max(col, 0.0), 1.0);
}`;
