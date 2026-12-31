// How a jellyfish is built and lit: the mesh of one animal (bell, inner bell,
// oral arms, margin lights, tentacles) and the shaders that pose it from a
// data texture the artwork fills every frame.
//
// One row of the data texture holds W texels:
//   row 0      the bell's meridian: r, y, slope of the tangent, how far it is squeezed there
//   row 1      the light this animal gave off, newest first, STEP seconds apart
//   rows 2...  the strands (tentacle guides, then oral arms): world positions, root first

import { PRELUDE, type GL } from '../../gl/core';
import { Mesh } from './solid';
import { TRAIL_GLSL } from './hear';

export const W = 32;
export const STEP = 0.1;
export const GUIDES = 12;
export const INST = [4, 4, 4, 4, 4];

/** What makes one kind of jellyfish different from another. Lengths are in bell radii. */
export interface Species {
  /** Arc length of the meridian, and the angle its rim points to when open and when squeezed. */
  arc: number; open: number; shut: number;
  /** Over 1 = a flatter crown with the curve near the rim. */
  curve: number;
  lappets: number; lappet: number;
  canals: number;
  /** 0 straight canals, 1 branching toward the rim (moon jelly), 2 compass wedges (sea nettle). */
  pattern: number;
  /** The four-leaf glow under the crown. */
  heart: number;
  arms: number; armLen: number; armWide: number; ruffle: number;
  tent: number; tentLen: number; tentWide: number;
  lights: number;
  /** How solid the bell is. */
  body: number;
  /** Seconds one stroke takes, relative. */
  pace: number;
  /** 1 = the tentacles hang in tufts under the bell. */
  mane: number;
  /** How many times the pitch range repeats around the bell. */
  sym: number;
}

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform highp int uZero_;
`;

export const BODY_VERT = HEAD + `
layout(location=0) in vec4 aV;     // part, along, across or azimuth, id
layout(location=1) in vec4 iPos;   // position, bell radius
layout(location=2) in vec4 iUp;    // axis, seed
layout(location=3) in vec4 iSide;  // right hand side, first row in the data texture
layout(location=4) in vec4 iTone;  // lowest pitch, highest pitch, colour mix, presence
layout(location=5) in vec4 iMisc;  // light now, haze, how fast light runs, minimum line width in pixels
uniform sampler2D uData;
uniform mat4 uVP;
uniform vec3 uEye, uRight, uUp;
uniform float uPx, uTime, uGlow;
uniform vec4 uBell;   // lappets, lappet depth, sym, guides
uniform vec4 uArm;    // arms, width, ruffle, length
uniform vec4 uTent;   // tentacles, width, length, lights
uniform float uMane;  // 1 = tentacles in eight thick tufts under the bell instead of along its rim
` + TRAIL_GLSL + `
out vec3 vN;
out vec3 vP;
out vec4 vA;            // part, along, across, id
out vec4 vL;            // light passing here, struck pitch here, peak here, coverage
flat out vec4 vI;       // seed, colour mix, haze, presence
out vec2 vS;            // squeeze, world size of a pixel over the feature
const float TAU = 6.2831853;

float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec4 cell(int row, int i) { return texelFetch(uData, ivec2(clamp(i, 0, ${W - 1}), row), 0); }
vec4 curve(int row, float u) {
  float x = clamp(u, 0.0, 1.0) * ${(W - 1).toFixed(1)};
  int i = min(int(x), ${W - 2});
  float t = x - float(i);
  vec4 b = cell(row, i), c = cell(row, i + 1);
  vec4 a = i > 0 ? cell(row, i - 1) : 2.0 * b - c, d = i < ${W - 2} ? cell(row, i + 2) : 2.0 * c - b;
  return b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)));
}
float lightAt(int row, float ago) {
  float x = max(ago, 0.0) / ${STEP.toFixed(3)};
  if (x > ${(W - 2).toFixed(1)}) return 0.0;
  int i = int(x);
  return mix(cell(row, i).x, cell(row, i + 1).x, x - float(i));
}
float pitchAt(float az) {
  float t = abs(fract(az * uBell.z + 0.25) * 2.0 - 1.0);
  return mix(iTone.x, iTone.y, t);
}
// a point of the bell: s 0 crown .. 1 rim, az 0..1 around
void bell(float s, float az, float depth, out vec3 p, out vec3 n, out float sq) {
  int row = int(iSide.w + 0.5);
  float scal = 0.5 + 0.5 * cos(az * TAU * uBell.x);
  scal = sqrt(max(1.0 - (1.0 - scal) * (1.0 - scal), 0.0));
  float rim = smoothstep(0.78, 1.0, s);
  float se = s * (1.0 - uBell.y * rim * (1.0 - scal));
  vec4 q = curve(row, se);
  sq = q.w;
  // the squeezed bell folds into soft pleats
  float m = uBell.x * 0.5, amp = 0.034 * q.w * smoothstep(0.25, 0.95, s);
  float a = az * TAU, r = max(q.x, 1e-4);
  float dr = amp * cos(a * m), ddr = -amp * m * sin(a * m);
  vec3 R = iSide.xyz * cos(a) + cross(iUp.xyz, iSide.xyz) * sin(a);
  vec3 T = cross(iUp.xyz, iSide.xyz) * cos(a) - iSide.xyz * sin(a);
  float ph = q.z;
  n = normalize(R * sin(ph) + iUp.xyz * cos(ph) - T * (ddr / max(r, 0.15)) * step(0.02, s));
  float inset = depth * (1.0 - 0.75 * s);
  p = iPos.xyz + iPos.w * (R * (q.x + dr) + iUp.xyz * q.y - (R * sin(ph) + iUp.xyz * cos(ph)) * inset);
}
void strand(int row, float u, out vec3 p, out vec3 t) {
  p = curve(row, u).xyz;
  t = curve(row, u + 0.02).xyz - curve(row, u - 0.02).xyz;
}
void main() {
  int part = int(aV.x + 0.5), row = int(iSide.w + 0.5);
  float R = iPos.w, seed = iUp.w;
  vec3 p, n = vec3(0.0, 1.0, 0.0);
  float sq = 0.0, u = aV.y, v = aV.z, id = aV.w, cover = 1.0, hue = iTone.z;
  float run = iMisc.z, light = 0.0;
  vec2 tr = vec2(0.0);
  vS = vec2(0.0);
  if (part == 0) {
    // the glow it throws into the water
    p = iPos.xyz - iUp.xyz * R * 0.25 + (uRight * u + uUp * v) * R * 2.9;
    light = iMisc.x;
  } else if (part <= 3) {
    bell(u, v, part == 2 ? 0.17 : 0.0, p, n, sq);
    float ago = u * 0.42 * run;
    light = lightAt(row + 1, ago);
    tr = trail(pitchAt(v), ago);
  } else if (part == 4) {
    // an oral arm: three frills around one strand, slowly twisting, each longer at its edge than at its root
    vec3 T;
    float leaf = floor(id / 16.0);
    id -= leaf * 16.0;
    int g = row + 2 + int(uBell.w + 0.5) + int(id + 0.5);
    strand(g, u, p, T);
    T = normalize(T + vec3(1e-5));
    float a = (id + 0.5) / max(uArm.x, 1.0) * TAU;
    vec3 E = iSide.xyz * cos(a) + cross(iUp.xyz, iSide.xyz) * sin(a);
    vec3 B0 = E - T * dot(E, T);
    B0 = normalize(B0 + cross(T, vec3(0.13, 0.05, 0.99)) * 0.02);
    vec3 N0 = cross(T, B0);
    float tw = u * 6.0 + id * 1.7 + leaf * 2.1 + 0.35 * sin(uTime * 0.3 + seed + u * 3.0);
    vec3 B = B0 * cos(tw) + N0 * sin(tw), N = cross(T, B);
    float wide = R * uArm.y * smoothstep(-0.02, 0.10, u) * pow(max(1.0 - u, 0.0), 0.8) * (0.8 + 0.2 * sin(u * 13.0 + id * 2.1 + seed));
    float av = v;
    float k = 17.0 * uArm.w;
    float ph = k * u * (1.0 + 0.13 * leaf) + v * 0.9 + id * 2.4 + leaf * 1.9 + seed * 7.0 - uTime * 0.7;
    float ph2 = k * 2.65 * u - v * 1.4 + id * 4.1 + leaf * 2.7 - uTime * 0.9;
    float A = wide * uArm.z * pow(av + 1e-3, 1.5), A2 = 0.32 * A * av;
    float f = A * sin(ph) + A2 * sin(ph2);
    p += B * v * wide + N * f;
    float len = R * uArm.w;
    n = normalize(N - B * (1.5 * uArm.z * sqrt(av + 1e-3) * sin(ph)) - T * ((A * k * cos(ph) + A2 * k * 2.65 * cos(ph2)) / max(len, 1e-3)));
    float ago = (0.12 + u * 1.25) * run;
    light = lightAt(row + 1, ago);
    tr = trail(mix(iTone.x, iTone.y, (id + v * 0.9) / max(uArm.x, 1.0)), ago);
  } else if (part == 5) {
    // one light per pitch along the rim
    float az = (id + 0.5) / uTent.w;
    bell(1.0, az, 0.0, p, n, sq);
    tr = trail(pitchAt(az), 0.42 * run);
    vec2 now = trail(pitchAt(az), 0.0);
    light = max(tr.y, now.y * 0.8);
    tr.x = now.x;
    float dist = length(p - uEye);
    float s = R * (0.012 + 0.030 * now.x + 0.014 * light) * (0.6 + 0.5 * uGlow);
    float s1 = max(s, uPx * dist * 1.6);
    cover = min(1.0, (s * s) / (s1 * s1));
    p += (uRight * u + uUp * v) * s1 * 2.2;
  } else {
    // a tentacle, between two simulated guides
    float G = uBell.w, j = h1(id * 1.31 + seed), az = (id + 0.15 + 0.7 * j) / uTent.x;
    float x = az * G, g0 = floor(x), t = x - g0;
    int ra = row + 2 + int(g0 + 0.5), rb = row + 2 + int(mod(g0 + 1.0, G) + 0.5);
    float j2 = h1(id * 3.77 + seed * 2.0), tl = mix(0.45 + 0.55 * j2, 0.22 + 0.78 * j2 * j2, uMane);
    if (uMane > 0.5) { float q = az * 8.0; az = (floor(q) + 0.5 + (fract(q) - 0.5) * (0.55 + 0.35 * j2)) / 8.0; }
    float w = u * tl;
    vec3 pa, ta, pb, tb, root, rn;
    strand(ra, w, pa, ta); strand(rb, w, pb, tb);
    p = mix(pa, pb, t);
    vec3 T = normalize(mix(ta, tb, t) + vec3(1e-5));
    vec3 r0 = mix(cell(ra, 0).xyz, cell(rb, 0).xyz, t);
    bell(mix(0.985, 0.55 + 0.43 * h1(id * 7.13), uMane), az, 0.10 * uMane, root, rn, sq);
    p += (root - r0) * pow(1.0 - w, 3.0);
    // each hangs its own way
    float am = R * 0.11 * w * (1.0 - 0.3 * w);
    p += am * (iSide.xyz * sin(w * (9.0 + 5.0 * j) - uTime * 0.55 + j * 40.0) + cross(iUp.xyz, iSide.xyz) * cos(w * (8.0 + 6.0 * j) - uTime * 0.47 + j * 71.0));
    vec3 V = uEye - p;
    float dist = length(V);
    vec3 S = cross(T, V / dist);
    float side = length(S);
    S /= max(side, 0.05);
    float hw = R * uTent.y * (0.28 + 0.72 * pow(1.0 - u, 0.8)) * (0.7 + 0.6 * j);
    float mn = uPx * dist * iMisc.w, h2 = max(hw, mn);
    cover = min(1.0, hw / h2) * smoothstep(0.0, 0.015, u) * (1.0 - smoothstep(0.55, 1.0, u)) * (0.55 + 0.45 * j) * smoothstep(0.04, 0.35, side);   // one that points at you is only a dot
    p += S * v * h2 * 1.8;
    n = V / dist;
    float ago = (0.42 + w * 1.7) * run;
    light = lightAt(row + 1, ago);
    tr = trail(pitchAt(az), ago);
    vS = vec2(w * uTent.z, mn / R);
  }
  if (part < 6 && part > 0) { float dist = length(p - uEye); vS = vec2(sq, uPx * dist / R); }
  vN = n; vP = p; vA = vec4(aV.x, u, v, id);
  vL = vec4(light, tr.y, tr.x, cover);
  vI = vec4(seed, hue, iMisc.y, iTone.w);
  gl_Position = uVP * vec4(p, 1.0);
}`;

export const BODY_FRAG = PRELUDE.replace('in vec2 vUv;', '') + `
in vec3 vN;
in vec3 vP;
in vec4 vA;
in vec4 vL;
flat in vec4 vI;
in vec2 vS;
uniform vec3 uEye, uSun;
uniform vec3 uBellA, uBellB, uHeart, uNote, uHaze;
uniform float uTentGain, uGlow, uSolid, uHeartAmt, uPattern, uCanals, uArms;
const float TAU = 6.2831853;
// light of strength x: amber where it is faint, cream where it is strong
vec3 warm(float x) { return mix(mix(uHeart, uNote, 0.35), uNote, smoothstep(0.05, 0.75, x)) * x; }
// a soft line of half width w around d = 0, never thinner than a pixel, fading instead
float line(float d, float w, float px) { float e = max(w, px * 0.8); return exp(-d * d / (e * e)) * min(1.0, w / e); }
void main() {
  int part = int(vA.x + 0.5);
  float u = vA.y, v = vA.z;
  vec3 bellC = mix(uBellA, uBellB, vI.y);
  vec3 V = normalize(uEye - vP), N = normalize(vN);
  float nv = abs(dot(N, V));
  float light = vL.x * uGlow, hit = vL.y * uGlow;
  vec3 c = vec3(0.0);
  float a = 0.0;
  if (part == 0) {
    float d = length(vA.yz);
    float g = pow(max(1.0 - d, 0.0), 2.6);
    c = mix(bellC, uNote, 0.12) * g * (0.012 + 0.07 * light);
  } else if (part == 1) {
    // what the bell hides of the water and the animals behind it
    a = gl_FrontFacing ? uSolid * (0.55 + 0.45 * pow(1.0 - nv, 2.0)) * smoothstep(1.0, 0.93, u) : 0.0;
  } else if (part == 2) {
    // the inner bell and its four-leaf heart
    float shell = 1.0 - exp(-0.10 / (nv + 0.10));
    c = bellC * shell * 0.32 * smoothstep(1.0, 0.7, u);
    float q = fract(v * 4.0) - 0.5;                       // one leaf per quarter
    vec2 lp = vec2(q * TAU * 0.25 * u, u - 0.335);        // a flat patch around the leaf's middle
    float rr = length(lp * vec2(1.0, 1.18));
    float open = smoothstep(-0.02, 0.10, lp.y + 0.13);    // horseshoe, open toward the middle
    float loop = exp(-pow((rr - 0.125) / 0.034, 2.0)) * (0.35 + 0.65 * open);
    float fill = smoothstep(0.17, 0.05, rr) * 0.22;
    float fr = 0.75 + 0.25 * sin(atan(lp.x, lp.y) * 11.0 + vI.x * 9.0);
    c += mix(uHeart, bellC, 0.25) * (loop * fr + fill) * uHeartAmt * (0.26 + 1.1 * light + 0.3 * hit);
    c += mix(uHeart, uNote, 0.3) * exp(-u * u * 26.0) * (0.10 + 0.6 * light) * uHeartAmt;
  } else if (part == 3) {
    float shell = 1.0 - exp(-mix(0.13, 0.07, smoothstep(0.0, 0.8, u)) / (nv + 0.06));
    float rim = pow(1.0 - nv, 4.0);
    float top = 0.5 + 0.5 * dot(N, uSun);
    float flesh = 0.86 + 0.28 * vnoise(vec2(u * 9.0, abs(v - 0.5) * 26.0) + vI.x * 17.0);
    c = bellC * (shell * (0.09 + 0.46 * top * top) + rim * (0.16 + 0.50 * top * top)) * flesh;
    // canals
    float px = fwidth(v) + 1e-5, r = max(sin(min(u * 1.45, 1.57)), 0.05);
    float n = uCanals, x = fract(v * n) - 0.5, wpx = px * n;
    float can;
    if (uPattern < 0.5) can = line(x, 0.05 / r * 0.5, wpx) * smoothstep(0.16, 0.34, u);
    else if (uPattern < 1.5) {
      float b1 = smoothstep(0.34, 0.80, u) * 0.25, b2 = smoothstep(0.62, 0.98, u) * 0.125;
      float d = abs(abs(x) - b1); d = abs(d - b2);
      can = line(d, 0.030 / r, wpx) * smoothstep(0.14, 0.32, u) * (1.0 - 0.35 * u);
    } else {
      // compass wedges: dark-edged V shapes opening toward the rim
      float half_ = 0.10 + 0.24 * smoothstep(0.25, 0.95, u);
      float d = abs(abs(x) - half_);
      can = line(d, 0.045 / r * 0.6, wpx) * smoothstep(0.24, 0.42, u);
      c *= 1.0 - 0.45 * smoothstep(half_ + 0.04, half_ - 0.04, abs(x)) * smoothstep(0.24, 0.5, u);
    }
    can *= smoothstep(1.0, 0.93, u);
    float fade = 1.0 - smoothstep(0.35, 0.9, wpx);
    can = mix(0.12, can, fade);
    c += mix(bellC, uNote, 0.25) * can * 0.11;
    // a struck note: a ring of light on its way to the rim, brightest in the canals of its pitch
    float ring = light * light * 0.7 + light * 0.3;
    c += mix(bellC, uNote, 0.55) * ring * (0.055 + shell * 0.45) * (0.4 + 0.6 * smoothstep(0.0, 0.3, u));
    c += warm(can * (ring * 0.4 + hit * 0.95));
    // the rim
    float hem = line(u - 0.975, 0.010, fwidth(u));
    c += bellC * smoothstep(0.80, 0.96, u) * 0.07 * (0.5 + shell);
    // hair-fine grooves, only up close
    c *= 1.0 + 0.16 * sin(v * TAU * 144.0) * smoothstep(0.2, 0.5, u) * (1.0 - smoothstep(0.12, 0.3, px * 144.0));
    c += mix(bellC, uNote, 0.35) * hem * (0.12 + 0.4 * light + 0.4 * hit);
    // a soft wet sheen where the light falls on the crown
    vec3 H = normalize(V + uSun);
    if (dot(N, V) > 0.0) c += mix(bellC, vec3(1.0), 0.4) * pow(max(dot(N, H), 1e-4), 46.0) * 0.16;
  } else if (part == 4) {
    float shell = 1.0 - exp(-0.05 / (nv + 0.05)), silk = pow(1.0 - nv, 2.2);
    float av = abs(v), pv = fwidth(v) + 1e-4, edge = smoothstep(1.0, 1.0 - max(0.04, pv * 1.5), av);
    float lace = line(av - 0.95, 0.03, pv), fold = 0.65 + 0.35 * vnoise(vec2(u * 70.0, v * 2.0 + vA.w * 9.0));
    vec3 ac = mix(uHeart, bellC, 0.18 + 0.35 * u);
    float along = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.72, u);
    c = ac * ((shell * 0.26 + silk * 0.30) * fold * (0.4 + 0.6 * av) + 0.22 * lace + 0.10 * exp(-av * av * 60.0)) * (0.55 + 0.45 * (0.5 + 0.5 * N.y)) * edge;
    c += mix(ac, uNote, 0.6) * (light * 0.55 + hit * 0.4) * (0.10 + shell * 0.6 + silk * 0.5 + 0.35 * lace) * edge;
    c *= along;
    a = 0.02 * edge * along;
  } else if (part == 5) {
    float d = length(vA.yz);
    float g = exp(-d * d * 9.0) + 0.16 * pow(max(1.0 - d, 0.0), 2.0);
    c = mix(mix(bellC, uNote, 0.5), uNote, min(1.0, light + vL.z)) * g * (0.10 + 0.85 * vL.z + 1.1 * light) * vL.w;
  } else {
    float g = exp(-v * v * 5.0);
    float beads = 0.8 + 0.2 * cos(vS.x * 90.0) * (1.0 - smoothstep(0.004, 0.012, vS.y));
    c = mix(bellC, uHeart, 0.25) * g * 0.17 * beads;
    c += warm(g * (light * light * 0.5 + hit * 1.15)) * uTentGain;
    c *= vL.w;
  }
  // far animals sink into the color of the water
  float lum = dot(c, vec3(0.3, 0.55, 0.15));
  c = mix(c, uHaze * lum * 2.2, vI.z * 0.28) * (1.0 - 0.70 * vI.z);
  fragColor = vec4(max(c, 0.0) * vI.w, clamp(a * vI.w * (1.0 - vI.z * 0.5), 0.0, 1.0));
}`;

/** Everything one animal is made of, in the order it is drawn. `lod` 0 far, 1 near, 2 close up. */
export function buildJelly(gl: GL, sp: Species, lod: number, maxInst: number): Mesh {
  const v: number[] = [], ix: number[] = [];
  let n = 0;
  const vert = (a: number, b: number, c: number, d: number) => { v.push(a, b, c, d); return n++; };
  const quad = (part: number, id: number) => {
    const a = vert(part, -1, -1, id), b = vert(part, 1, -1, id), c = vert(part, 1, 1, id), d = vert(part, -1, 1, id);
    ix.push(a, b, c, a, c, d);
  };
  const grid = (part: number, nu: number, nv: number, map: (i: number, j: number) => [number, number], id = 0) => {
    const base = n;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const [p, q] = map(i / nu, j / nv); vert(part, p, q, id); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = base + i * (nv + 1) + j, b = a + 1, c = a + nv + 1, d = c + 1;
      ix.push(a, b, d, a, d, c);
    }
  };
  // rings crowd toward the rim, where the shape does the most
  const NU = [18, 34, 56][lod], NA = [Math.max(48, sp.lappets * 3), Math.max(96, sp.lappets * 6), Math.max(192, sp.lappets * 10)][lod];
  const polar = (i: number, j: number): [number, number] => [1 - Math.pow(1 - i, 1.35), j];
  quad(0, 0);
  grid(1, NU, NA, polar);
  if (sp.heart > 0 || lod > 0) grid(2, NU >> 1, NA >> 1, polar);
  grid(3, NU, NA, polar);
  for (let k = 0; k < sp.arms; k++) for (let q = 0; q < 3; q++) grid(4, [44, 130, 260][lod], [2, 4, 8][lod], (i, j) => [i, j], k + 16 * q);
  const nt = Math.round(sp.tent * [0.5, 1, 1.4][lod]);
  for (let k = 0; k < sp.tent; k++) if (lod === 2 || k % Math.max(1, Math.round(sp.tent / nt)) === 0) grid(6, [20, 40, 72][lod], 1, (i, j) => [i, j * 2 - 1], k);
  if (lod > 0 || sp.lights <= 24) for (let k = 0; k < sp.lights; k++) quad(5, k);
  return new Mesh(gl, new Float32Array(v), [4], new Uint32Array(ix), INST, maxInst);
}

/** The water: a shaft of light from above, and the animals laid over it. */
export const WATER = PRELUDE + `
uniform sampler2D uNear, uFar;
uniform vec3 uRight, uUp, uFwd, uSun, uDeep, uLight;
uniform float uTime, uTan, uAspect, uShaft, uLook;
vec3 tone(vec3 c) { float m = max(c.r, max(c.g, c.b)); return c * (1.0 - exp(-m * 1.45)) / max(m, 1e-4); }
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  vec3 rd = normalize(uFwd + uTan * (uRight * q.x * uAspect + uUp * q.y));
  float d = dot(rd, uSun);
  // rays fan out from where the sun meets the surface
  vec3 e1 = normalize(cross(uSun, vec3(0.0, 0.0, 1.0))), e2 = cross(uSun, e1);
  vec2 dir = vec2(dot(rd, e1), dot(rd, e2));
  float far = length(dir);
  dir /= max(far, 1e-3);
  float beams = vnoise(dir * 5.5 + vec2(uTime * 0.05, 3.0)) * 0.6 + vnoise(dir * 13.0 - vec2(uTime * 0.07, uTime * 0.03)) * 0.4;
  beams = mix(0.35, smoothstep(0.30, 0.85, beams), smoothstep(0.10, 0.55, far));   // they lose themselves around the sun
  float up = 0.5 + 0.5 * d;
  float body = pow(up, 3.2) * (1.0 - 0.72 * smoothstep(0.35, 0.85, d));
  vec3 col = uDeep * (0.25 + 0.85 * up * up);
  // one soft shaft, with finer rays inside it
  float x = (dir.x - 0.02) / 0.28, shaft = mix(exp(-x * x), 1.0, smoothstep(0.80, 0.30, far)) * smoothstep(-0.9, 0.2, dir.y + smoothstep(0.8, 0.3, far) * 2.0);
  col += uLight * body * (0.05 + (0.18 + 0.62 * beams) * shaft * smoothstep(-0.45, 0.45, d)) * uShaft;
  // looking up: the surface itself, a bright trembling disk
  if (d > 0.35) {
    vec2 s = dir * far / max(d, 0.2) * 3.0;
    float w = vnoise(s * 3.1 + uTime * 0.16) * 0.6 + vnoise(s * 7.3 - uTime * 0.21) * 0.4;
    float web = smoothstep(0.25, 0.85, w);
    float disk = 0.6 * exp((d - 1.0) * 60.0) + 0.4 * exp((d - 1.0) * 16.0);
    col += mix(uLight, vec3(1.0), 0.22 * disk) * disk * (0.85 + 0.5 * web) * uLook;
  }
  vec4 f = texture(uFar, vUv), n = texture(uNear, vUv);
  col = col * (1.0 - f.a) + f.rgb;
  col = col * (1.0 - n.a) + n.rgb;
  fragColor = vec4(tone(col), 1.0);
}`;

/** One direction of a small Gaussian, for the animals out of focus. */
export const SOFTEN = PRELUDE + `
uniform sampler2D uSrc;
uniform vec2 uDir;
void main() {
  vec4 c = textureLod(uSrc, vUv, 0.0) * 0.227;
  c += (textureLod(uSrc, vUv + uDir * 1.385, 0.0) + textureLod(uSrc, vUv - uDir * 1.385, 0.0)) * 0.316;
  c += (textureLod(uSrc, vUv + uDir * 3.231, 0.0) + textureLod(uSrc, vUv - uDir * 3.231, 0.0)) * 0.0703;
  fragColor = c;
}`;

/** Marine snow: specks that sink past, soft where they are out of focus. */
export const SNOW_VERT = HEAD + `
layout(location=0) in vec2 aQ;
uniform mat4 uVP;
uniform vec3 uEye, uRight, uUp, uSink, uBox;
uniform float uPx, uFocus, uTime;
out vec2 vQ;
flat out float vK;
float h1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
void main() {
  float k = float(gl_InstanceID);
  vec3 h = vec3(h1(k + 0.17), h1(k * 1.7 + 3.1), h1(k * 2.3 + 7.7));
  vec3 f = fract(h + uSink / uBox * (0.7 + 0.6 * h1(k * 3.1)));
  vec3 p = (f - 0.5) * uBox + vec3(0.12 * sin(uTime * 0.3 + k), 0.0, 0.12 * cos(uTime * 0.23 + k * 2.0));
  float edge = smoothstep(0.0, 0.12, f.y) * smoothstep(1.0, 0.88, f.y) * smoothstep(0.0, 0.1, f.x) * smoothstep(1.0, 0.9, f.x) * smoothstep(0.0, 0.1, f.z) * smoothstep(1.0, 0.9, f.z);
  float d = max(dot(p - uEye, cross(uUp, uRight)), 0.05);
  float r = 0.006 + 0.012 * h.x * h.y;
  float blur = abs(d - uFocus) / uFocus * 0.020 * smoothstep(0.0, 1.0, abs(d - uFocus));
  float r2 = max(r + blur, uPx * d * 1.1);
  vK = edge * min(1.0, r * r / (r2 * r2)) * smoothstep(0.8, 2.5, d) * (0.4 + 0.6 * h.z) * exp(-d * 0.035);
  vQ = aQ;
  gl_Position = uVP * vec4(p + (uRight * aQ.x + uUp * aQ.y) * r2 * 1.6, 1.0);
}`;
export const SNOW_FRAG = PRELUDE.replace('in vec2 vUv;', '') + `
in vec2 vQ;
flat in float vK;
uniform vec3 uCol;
void main() {
  float d = length(vQ);
  fragColor = vec4(uCol * vK * (1.0 - smoothstep(0.35, 1.0, d)), 0.0);
}`;
