// Caustics: looking straight down into calm, clear water. Every struck note
// drops one ring at its pitch's place, low notes large and slow, high notes
// small and quick. The ring bends the sunlight, so a bright line with a soft
// shadow travels over the floor beneath it, and it bends the view and the
// reflected sky too. Between notes the pool clears.
//
// The rings are drawn, not simulated: each is an exact little wave (one crest,
// two faint followers) with its own size, speed and fade, added into a slope
// map. That keeps every one of them readable however busy the music is.
// The caustics are real: a fine grid of rays is bent by the slope map and lands
// on the floor, and light piles up where rays crowd together.
//
// Passes: floor and sky (baked once) → slope map (swell + rings) → rays →
// soften → koi over the floor → the water, seen from above → leaves and flowers.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Instances, blendAdd, blendOff, blendPremul } from './lib/gfx';
import { Hear } from './lib/hear';
import { Notes } from './lib/notes';
import { NOISE_FN, NPRELUDE, NoiseKit } from './lib/noise';
import { env } from '../audio/features';
import { Rng } from '../lib/rng';

const PAD = 1.08;         // every map reaches a little past the frame
const MAXR = 16, MAXK = 9, MAXP = 26;
const KOI_SEG = 36;

// World units: the frame is 1 high at zoom 1, centred on 0. uView = half the visible size.

// ------------------------------------------------------------- baked floors
const BAKE = NPRELUDE + `
uniform vec2 uView;
uniform vec3 uFloor, uShade, uWater, uLight, uAccent;
uniform float uBasin, uSeed;
`;
const BAKE_MAIN = `
void main() { fragColor = vec4(floorAt((vUv * 2.0 - 1.0) * uView), 1.0); }`;

const SAND = BAKE + `
float h(vec2 p) {
  // ripple marks: warped ridges with a sharp crest and a wide trough, dying out in places
  vec2 w = vec2(vnoise(p * 2.3 + uSeed), vnoise(p * 2.3 + 40.0)) - 0.5;
  float ph = (p.y + 0.28 * p.x) * 118.0 + w.x * 24.0 + (vnoise(p * 6.0 + 9.0) - 0.5) * 5.0;
  float r = 0.5 + 0.5 * sin(ph);
  float some = smoothstep(0.1, 0.65, vnoise(p * 1.7 + 21.0 + uSeed));
  return pow(r, 1.6) * (0.35 + 0.65 * some) * 0.0125 + fbm(p * 5.0, 3) * 0.014;
}
vec3 floorAt(vec2 p) {
  float e = 0.0016; vec3 v = vec3(0.0);
  for (int i = 0; i < 3 + uZero_; i++) { float x = h(p + (i == 1 ? vec2(e, 0.0) : i == 2 ? vec2(0.0, e) : vec2(0.0))); v += x * (i == 0 ? vec3(1.0, 0.0, 0.0) : i == 1 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0)); }
  vec2 g = (v.yz - v.x) / e;
  float lit = 0.5 + dot(g, normalize(vec2(0.35, -0.8))) * 0.62;
  float grain = vnoise(p * 620.0) * 0.6 + hash12(floor(p * 900.0)) * 0.4;
  float mott = fbm(p * 1.6 + 7.0 + uSeed, 4);
  vec3 c0 = mix(uShade, uFloor, clamp(0.66 + 0.6 * (lit - 0.5) + 0.34 * (mott - 0.5), 0.0, 1.15));
  c0 *= 0.94 + 0.12 * grain;
  // a few small pebbles and bits of shell, half sunk
  vec2 q = p * 5.5, i = floor(q), f = fract(q);
  vec2 rnd = hash22(i + 3.7 + uSeed), at = 0.25 + 0.5 * rnd;
  float a = rnd.x * 6.283, s = 0.03 + 0.055 * rnd.y * rnd.y;
  vec2 d = mat2(cos(a), sin(a), -sin(a), cos(a)) * (f - at);
  float ell = length(d / vec2(1.0, 0.68)) / s, on = step(0.72, hash12(i + 11.0 + uSeed));
  float shadow = 1.0 - smoothstep(0.4, 1.8, length((f - at - vec2(0.014, -0.03)) / s));
  c0 *= 1.0 - 0.34 * shadow * on;
  vec3 stone = mix(uShade * 0.85, uFloor * 1.12, hash12(i + 5.0)) * (0.72 + 0.42 * sqrt(max(0.0, 1.0 - ell * ell)) + 0.25 * dot(d / s, normalize(vec2(-0.3, 0.8))));
  return mix(c0, stone, (1.0 - smoothstep(0.86, 1.04, ell)) * on);
}` + BAKE_MAIN;

const POOL = BAKE + `
vec3 floorAt(vec2 p) {
  // small glazed tiles, and a border of darker ones with a row of diamonds
  float T = 0.0334;
  vec2 t = p / T + 0.5, id = floor(t), f = fract(t) - 0.5;
  vec2 rim = floor(uView / ${PAD.toFixed(2)} / T - 1.6) - abs(id);
  float e = min(rim.x, rim.y), along = rim.x < rim.y ? id.y : id.x;
  float rnd = hash12(id + 3.0), rnd2 = hash12(id * 1.7 + 31.0);
  float band = max(1.0 - step(0.5, abs(e - 1.0)), (1.0 - step(0.5, abs(e - 3.0))) * step(mod(along, 2.0), 0.5));
  float soft = fbm(id * 0.13 + 3.0, 3);
  vec3 deep = mix(uFloor, uShade, 0.85), col = mix(uFloor, mix(uFloor, uShade, 0.3), clamp(0.4 + 1.1 * (soft - 0.45) + 0.8 * (rnd - 0.5), 0.0, 1.0));
  col = mix(col, deep * (0.85 + 0.35 * rnd2), band);
  col = mix(col, mix(uFloor, vec3(1.0), 0.45), 0.35 * step(0.975, rnd2) * (1.0 - band));
  // each tile: rounded, slightly domed, set in pale grout
  vec2 b = abs(f) - 0.37;
  float d = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.075;
  float px = uView.y * 2.0 / T / 1000.0;
  col *= 0.8 + 0.35 * smoothstep(1.1, 0.2, length(p / uView));
  float in_ = 1.0 - smoothstep(-px, px + 0.03, d);
  col *= 0.95 + 0.16 * dot(f, normalize(vec2(-0.4, 1.0))) + 0.05 * (rnd - 0.5);
  vec3 grout = mix(uFloor, vec3(0.8), 0.25) * 0.66 * (0.94 + 0.12 * vnoise(p * 300.0));
  return mix(grout, col, in_) * (0.95 + 0.1 * fbm(p * 2.0, 3));
}` + BAKE_MAIN;

const STONES = BAKE + `
// one layer of rounded stones: of the stones over a point the highest shows
vec4 stones(vec2 p, float sc, float seed, out float ao) {
  vec2 q = p * sc, i = floor(q), f = fract(q);
  float best = 0.0; vec4 r = vec4(0.0); ao = 9.0;
  for (int k = 0; k < 25 + uZero_; k++) {
    vec2 g = vec2(float(k % 5) - 2.0, float(k / 5) - 2.0);
    vec2 h1 = hash22(i + g + seed), h2 = hash22(i + g + seed + 57.0);
    vec2 d = f - g - 0.15 - 0.7 * h1;
    float a = h2.x * 6.283;
    vec2 e = mat2(cos(a), sin(a), -sin(a), cos(a)) * d;
    float sz = 0.42 + 0.42 * h2.y;
    vec2 u = e / (sz * vec2(1.0, 0.62 + 0.3 * h1.x));
    float m = pow(pow(abs(u.x) + 1e-4, 2.4) + pow(abs(u.y) + 1e-4, 2.4), 1.0 / 2.4);
    ao = min(ao, m);
    if (m < 1.0) {
      float dome = sqrt(1.0 - m * m), top = dome * (0.4 + 0.6 * sz) + 0.75 * h1.y;
      if (top > best) { best = top; r = vec4(d / sz, dome, 0.05 + 0.9 * h2.x); }
    }
  }
  return r;
}
vec3 floorAt(vec2 p) {
  p += 0.012 * vec2(vnoise(p * 17.0), vnoise(p * 17.0 + 8.0));
  float ao; vec4 s = stones(p, 9.0, uSeed, ao);
  float silt = fbm(p * 2.4 + 5.0, 4);
  vec3 col = mix(uShade * 0.55, uShade * 0.9, silt) * (0.55 + 0.45 * smoothstep(0.95, 1.4, ao)) * (0.9 + 0.2 * vnoise(p * 240.0));
  if (s.w > 0.0) {
    float lam = clamp(0.12 + 0.72 * s.z + 0.62 * dot(s.xy, normalize(vec2(-0.45, 0.8))), 0.0, 1.35);
    vec3 st = mix(uShade, uFloor, 0.16 + 0.84 * s.w * s.w) * mix(vec3(1.08, 1.0, 0.9), vec3(0.92, 1.0, 1.08), fract(s.w * 7.7));
    st *= 0.7 + 0.6 * fbm(p * 34.0 + s.w * 50.0, 4);
    col = st * lam * smoothstep(0.0, 0.3, s.z);
  }
  // mud has settled over parts of the bed, and the bed is deeper in the middle
  float mud = smoothstep(0.38, 0.72, fbm(p * 1.9 + 31.0 + uSeed, 3));
  return mix(col * 0.8, mix(uShade * 0.42, uShade * 0.8, silt), 0.42 + 0.46 * mud);
}` + BAKE_MAIN;

const BASIN = BAKE + `
float granite(vec2 p) { return 0.5 * fbm(p * 26.0, 3) + 0.3 * vnoise(p * 190.0) + 0.2 * vnoise(p * 420.0); }
vec3 floorAt(vec2 p) {
  float r = length(p), R = uBasin, th = atan(p.y, p.x);
  vec2 ld = normalize(vec2(-0.45, 0.8)), n = p / max(r, 1e-4);
  float wob = 0.006 * (vnoise(vec2(th * 2.0 + 9.0, 1.0)) - 0.5);
  float gr = granite(p), px = uView.y / 500.0;
  // inside: a smooth hollow, darker toward the middle, its wall catching light on the far side
  float u = clamp(r / R, 0.0, 1.0), wall = smoothstep(0.55, 1.0, u);
  vec3 bowl = mix(uShade * 0.62, uFloor, 0.16 + 0.26 * (gr - 0.5) + 0.1 * u) * (0.8 + 0.25 * u);
  bowl *= 1.0 - wall * 0.55 * dot(n, ld);
  // faint chisel marks turning around the centre
  bowl *= 1.0 + 0.045 * sin(r * 330.0 + th * 3.0 + 5.0 * vnoise(p * 9.0)) * smoothstep(0.08, 0.3, u);
  // the rim: a broad rounded lip
  float W = 0.17 * R, v = (r - R) / W;
  float bev = clamp(v, 0.0, 1.0) * 2.0 - 1.0;
  float speck = smoothstep(0.55, 0.75, fbm(p * 120.0 + 7.0, 2)) - smoothstep(0.55, 0.75, fbm(p * 95.0 + 40.0, 2));
  vec3 rim = mix(uShade, uFloor, 0.34 + 0.5 * (gr - 0.5) + 0.34 * speck) * (0.70 + 0.70 * dot(n, ld) * bev * abs(bev) + 0.16 * sqrt(max(0.0, 1.0 - bev * bev)));
  rim *= 0.55 + 0.45 * smoothstep(0.0, 0.14, v);
  // outside: gravel raked in circles around the basin
  float k = 190.0, wave = sin((r + 0.004 * vnoise(p * 5.0)) * k), crest = cos((r + 0.004 * vnoise(p * 5.0)) * k + 0.35 * wave);
  float g2 = vnoise(p * 330.0), g3 = hash12(floor(p * 420.0));
  float rake = 0.12 * crest * dot(n, ld) + 0.07 * wave;
  vec3 gravel = mix(uShade, uFloor, clamp(0.84 + 2.1 * rake + 0.26 * (g2 - 0.5) + 0.2 * (g3 - 0.5), 0.0, 1.2));
  float sh = length(p + ld * 0.028) - (R + W);
  gravel *= 0.5 + 0.5 * smoothstep(-0.02, 0.05, sh);
  vec3 col = mix(bowl, rim, smoothstep(-px, px, r + wob - R));
  return mix(col, gravel, smoothstep(-px, px, r + wob * 0.6 - R - W));
}` + BAKE_MAIN;

// what the water mirrors: a day sky with soft clouds, or the night with a moon
const SKY = BAKE + `
uniform float uNight;
uniform vec3 uMoonAt;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * uView;
  float cl = fbm(p * vec2(2.2, 3.4) + uSeed + 0.7 * fbm(p * 3.0, 3), 4);
  vec3 day = mix(mix(uWater, vec3(0.45, 0.66, 0.9), 0.5) * 0.55, vec3(1.1), smoothstep(0.45, 0.75, cl));
  // night
  vec3 col = uShade * (0.55 + 0.9 * smoothstep(0.9, 0.0, length(p - uMoonAt.xy)));
  float r = length(p - uMoonAt.xy) / uMoonAt.z, px = uView.y / 500.0 / uMoonAt.z;
  col += mix(uLight, uWater, 0.6) * (0.045 * exp(-max(r - 1.0, 0.0) * 1.6) + 0.004 / (0.35 + r * r * 0.25));
  for (int k = 0; k < 2 + uZero_; k++) {
    float sc = k == 0 ? 11.0 : 24.0;
    vec2 q = p * sc, i = floor(q), h = hash22(i + 3.0 + float(k) * 40.0);
    float d = length(fract(q) - 0.2 - 0.6 * h) / sc, m = hash12(i + 71.0);
    float w = uView.y / 500.0 * (0.8 + 1.3 * m);
    col += mix(uLight, vec3(1.0), 0.4) * exp(-d * d / (w * w)) * m * m * m * (k == 0 ? 1.3 : 0.7) * smoothstep(1.2, 2.2, r);
  }
  float haze = smoothstep(0.35, 0.8, cl);
  col = mix(col, uShade * 1.7 + uLight * 0.012, 0.4 * haze);
  vec2 q = (p - uMoonAt.xy) / uMoonAt.z;
  float maria = smoothstep(0.40, 0.60, fbm(q * 1.25 + 2.6 + 0.35 * fbm(q * 3.0, 4), 5)), rays = fbm(q * 9.0, 5);
  vec3 moon = uLight * (1.0 - 0.55 * maria) * (0.62 + 0.72 * rays) * (0.6 + 0.4 * sqrt(max(0.0, 1.0 - r * r)));
  col = mix(col, moon, 1.0 - smoothstep(1.0 - px * 3.0, 1.0 + px * 3.0, r));
  fragColor = vec4(mix(day, col, uNight), 1.0);
}`;

// ------------------------------------------------------------- the surface
// slope map: xy = slope of the surface, z = the dark lines beside each ring's crest, w = the light on it
const SWELL = PRELUDE + `
uniform vec2 uView;
uniform float uTime, uAmp, uScale;
void main() {
  // a breath of wind: long waves from all around, bent by a slow warp so no pattern shows
  vec2 p = (vUv * 2.0 - 1.0) * uView * uScale;
  p += 0.035 * vec2(sin(p.y * 7.3 + uTime * 0.21) + sin(p.x * 4.1 - uTime * 0.17), sin(p.x * 6.7 - uTime * 0.19) + sin(p.y * 5.3 + uTime * 0.13));
  vec2 g = vec2(0.0);
  for (int i = 0; i < 9 + uZero_; i++) {
    float fi = float(i), ang = fi * 2.39996 + 0.4;
    float k = 24.0 + fi * 5.6, c = 1.0 / (k * k);
    vec2 d = vec2(cos(ang), sin(ang));
    float ph = dot(p, d) * k - uTime * 0.24 * sqrt(k) + fi * 1.7;
    g += d * k * c * cos(ph);
  }
  fragColor = vec4(g * uAmp, 0.0, 0.0);
}`;

const RING_V = `#version 300 es
precision highp float;
layout(location=1) in vec4 aA;   // x, y, radius, wave size
layout(location=2) in vec4 aB;   // curvature, life left, -, -
uniform vec2 uView;
out vec2 vP; flat out vec4 vA; flat out vec4 vB;
void main() {
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  vP = c * (aA.z + aA.w * 3.2); vA = aA; vB = aB;
  gl_Position = vec4((aA.xy + vP) / uView, 0.0, 1.0);
}`;
const RING_F = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vA; flat in vec4 vB;
uniform vec3 uFrom;   // where the light comes from: a direction, or a place (z = 1)
out vec4 fragColor;
void main() {
  float r = length(vP), L = vA.w;
  // one crest between two shallow troughs, and two fainter crests following it
  float x = (r - vA.z) / L, x1 = (r - vA.z + 2.5 * L) / (0.86 * L), x2 = (r - vA.z + 4.6 * L) / (0.74 * L);
  float e0 = exp(-x * x), e1 = exp(-x1 * x1), e2 = exp(-x2 * x2);
  float s = (4.0 * x * x - 6.0) * x * e0 + 0.36 * (4.0 * x1 * x1 - 6.0) * x1 * e1 + 0.13 * (4.0 * x2 * x2 - 6.0) * x2 * e2;
  s *= smoothstep(0.0, 1.2 * L, r);
  float A = vB.x * L / 6.0 * 1.55;   // the water bends what lies below it; that bend is what you see, not a drawn line
  // what the eye follows: a thin bright crest between two soft dark lines, brightest where it faces the light
  vec2 d = vP / max(r, 1e-4), to = uFrom.z > 0.5 ? normalize(uFrom.xy - vA.xy + 1e-5) : uFrom.xy;
  float c = dot(d, to), lit = uFrom.z > 0.5 ? 0.42 + 0.58 * c * c : 0.4 + 0.6 * smoothstep(-0.7, 0.7, c);
  float y = abs(x) - 0.92, k = vB.y * smoothstep(0.0, 0.8 * L, vA.z);
  float crest = (exp(-11.0 * x * x) + 0.2 * exp(-11.0 * x1 * x1)) * lit;
  fragColor = vec4(vP / max(r, 1e-5) * s * A, exp(-4.5 * y * y) * k * 0.4, crest * k * (uFrom.z > 0.5 ? 0.32 : 0.2));
}`;

// ------------------------------------------------------------- the rays
const RAY_V = `#version 300 es
precision highp float;
layout(location=0) in vec2 aP;
uniform sampler2D uS;
uniform vec2 uView;
uniform float uDepth;
out vec2 vOld;
void main() {
  vec2 p = aP * uView;
  vec2 q = p + textureLod(uS, aP * 0.5 + 0.5, 0.0).xy * uDepth;
  vOld = p;
  gl_Position = vec4(q / uView, 0.0, 1.0);
}`;
const RAY_F = `#version 300 es
precision highp float;
in vec2 vOld;
uniform float uPxArea;
out vec4 fragColor;
void main() {
  // light on this pixel: how much water surface sends its rays here
  vec2 a = dFdx(vOld), b = dFdy(vOld);
  fragColor = vec4(min(abs(a.x * b.y - a.y * b.x) * uPxArea, 14.0));
}`;
const SOFT = PRELUDE + `
uniform sampler2D uT;
uniform vec2 uStep;
void main() {
  // the sun is a disc, so its caustics are soft
  vec4 c = textureLod(uT, vUv, 0.0) * 0.227;
  for (int i = 1; i < 4 + uZero_; i++) {
    float w = i == 1 ? 0.21 : i == 2 ? 0.125 : 0.052;
    c += (textureLod(uT, vUv + uStep * float(i), 0.0) + textureLod(uT, vUv - uStep * float(i), 0.0)) * w;
  }
  fragColor = c;
}`;

// ------------------------------------------------------------- koi
// A strip along the fish: s = 0 nose, 1 end of the body, 1.34 tip of the tail; v across, in body lengths.
const KOI_V = `#version 300 es
precision highp float;
layout(location=0) in vec2 aP;                       // s, v
layout(location=1) in vec4 aA;                       // x, y, heading, length
layout(location=2) in vec4 aB;                       // bend, swim phase, swim strength, seed
layout(location=3) in vec4 aC;                       // kind, -, -, alpha
uniform vec2 uView, uOff;
out vec2 vS; flat out vec4 vB; flat out vec4 vC; flat out vec2 vHead;
void main() {
  float s = aP.x, x = 0.42 - s;
  // the spine: a slow turn plus a wave that grows toward the tail
  float amp = aB.z * (0.012 + 0.085 * s * s);
  float ph = s * 5.2 - aB.y;
  float y = aB.x * x * x * 0.55 * sign(-x) * -1.0 + amp * sin(ph);
  float e = 0.02, x2 = x - e;
  float amp2 = aB.z * (0.012 + 0.085 * (s + e) * (s + e));
  float y2 = aB.x * x2 * x2 * 0.55 * sign(-x2) * -1.0 + amp2 * sin(ph + e * 5.2);
  vec2 t = normalize(vec2(e, y - y2)), n = vec2(-t.y, t.x);
  vec2 q = vec2(x, y) + n * aP.y;
  float c = cos(aA.z), si = sin(aA.z);
  vec2 w = aA.xy + mat2(c, si, -si, c) * q * aA.w + uOff;
  vS = aP; vB = aB; vC = aC;
  vec2 tw = mat2(c, si, -si, c) * t; vHead = tw;
  gl_Position = vec4(w / uView, 0.0, 1.0);
}`;
const KOI_F = `#version 300 es
precision highp float;
in vec2 vS; flat in vec4 vB; flat in vec4 vC; flat in vec2 vHead;
uniform highp int uZero_;
uniform float uShadow, uPx;
uniform vec3 uBody, uRed, uInk, uLit;
out vec4 fragColor;
${NOISE_FN.replace('float vnoise', 'float vn')}
// a fin: a soft paddle from its root along a direction, wider toward its rounded end
float fin(vec2 p, vec2 root, vec2 dir, float len, float w, float soft, out vec2 loc) {
  vec2 d = p - root, u = normalize(dir);
  float a = dot(d, u) / len, b = dot(d, vec2(-u.y, u.x)) / w;
  b += 0.35 * a * a;                                  // swept back
  loc = vec2(a, b);
  float wid = 0.24 + 0.86 * sqrt(clamp(a, 0.0, 1.0)) * (1.0 - 0.18 * a);
  float e = max(abs(b) - wid, (a - (1.0 - 0.42 * b * b)) * len / w);
  return (1.0 - smoothstep(-soft, soft, e * w)) * smoothstep(-0.12, 0.04, a);
}
void main() {
  float s = vS.x, v = vS.y, av = abs(v), sd = vB.w;
  float soft = uShadow > 0.5 ? 0.024 : uPx * 0.8;
  // body outline from above: blunt nose, widest behind the gills, a slim wrist before the tail
  float sc = clamp(s, 0.0, 1.0);
  float w = 0.262 * pow(sc + 1e-4, 0.47) * pow(1.035 - sc, 0.88);
  w *= 1.0 - 0.10 * exp(-pow((s - 0.17) / 0.05, 2.0));  // the neck behind the head
  float ends = smoothstep(-soft, soft, s) * (1.0 - smoothstep(0.985, 1.02, s));
  float body = (1.0 - smoothstep(-soft, soft, av - w)) * ends;
  // fins
  vec2 l1, l2, l3; vec2 m = vec2(s, av);
  float beat = 0.12 * sin(vB.y * 0.5 + (v > 0.0 ? 0.6 : 0.0));
  float pec = fin(m, vec2(0.225, 0.085), vec2(0.78 + beat, 1.0), 0.17, 0.062, soft, l1);
  float pel = fin(m, vec2(0.55, 0.075), vec2(1.35 + beat, 1.0), 0.095, 0.036, soft, l2);
  // the tail: two flowing lobes
  float ts = (s - 0.93) / 0.40, lobe = 0.017 + 0.105 * pow(clamp(ts, 0.0, 1.0), 0.8) * (1.0 - 0.22 * ts);
  float fork = 1.0 - 0.27 * (1.0 - smoothstep(0.0, 0.085, av));
  float tail = (1.0 - smoothstep(-soft, soft, av - lobe)) * smoothstep(0.0, 0.05, ts) * (1.0 - smoothstep(fork - 0.16, fork, ts + 9.0 * av * av));
  float fins = max(max(pec, pel), tail);
  float a = max(body, fins * 0.8) * vC.w;
  if (uShadow > 0.5) { fragColor = vec4(0.0, 0.0, 0.0, max(body, fins * 0.55) * vC.w * 0.5); return; }
  if (a < 0.002) discard;
  // colour: patches of red (and ink) over a pale body, or one plain metallic tone
  vec2 q = vec2(s * 4.4, v * 6.0) + sd * 37.0;
  float n1 = 0.0, n2 = 0.0;
  for (int i = 0; i < 5 + uZero_; i++) {
    float x = vn(q * (i == 0 ? 1.0 : i == 1 ? 2.3 : i == 2 ? 6.0 : i == 3 ? 1.7 : 4.0) + float(i) * 6.3);
    n1 += x * (i == 0 ? 0.65 : i == 1 ? 0.25 : i == 2 ? 0.1 : 0.0); n2 += x * (i == 3 ? 0.7 : i == 4 ? 0.3 : 0.0);
  }
  float headSpot = 1.0 - smoothstep(0.045, 0.06, length(vec2(s - 0.115, v * 1.05)));
  vec3 pale = uBody, col = pale;
  float kind = vC.x;
  float red = smoothstep(0.50, 0.535, n1 + 0.06 * (1.0 - s));
  if (kind < 0.5) col = mix(pale, uRed, red);                                         // kohaku
  else if (kind < 1.5) { col = mix(pale, uRed, red); col = mix(col, uInk, smoothstep(0.60, 0.63, n2)); }  // sanke
  else if (kind < 2.5) col = mix(pale, uRed, headSpot);                                // tancho
  else if (kind < 3.5) col = uRed * vec3(1.02, 1.12, 0.85);                            // plain gold
  else { col = mix(uInk, uRed, red); col = mix(col, pale, smoothstep(0.62, 0.66, n2)); } // showa
  // roundness, scales, the ridge of the back
  float t = clamp(v / max(w, 1e-3), -1.0, 1.0), nz = sqrt(max(0.0, 1.0 - t * t));
  vec2 side = vec2(-vHead.y, vHead.x);
  float lam = 0.46 + 0.5 * nz + 0.28 * t * dot(side, normalize(vec2(-0.45, 0.8)));
  vec2 sg = vec2(s * 46.0, asin(t) * 9.0); sg.x += 0.5 * mod(floor(sg.y), 2.0);
  vec2 sf = fract(sg) - vec2(0.15, 0.5);
  float scale = smoothstep(0.25, 0.75, length(sf * vec2(0.9, 1.15)));
  float scaled = smoothstep(0.2, 0.27, s) * (1.0 - smoothstep(0.88, 0.98, s)) * smoothstep(0.012, 0.004, uPx);
  vec3 bc = col * lam * (1.0 - 0.17 * scale * scaled);
  bc += uLit * 0.22 * pow(nz, 14.0) * (0.6 + 0.4 * scaled * (1.0 - scale));
  float dors = (1.0 - smoothstep(0.004, 0.011, abs(v - 0.006 * sin(vB.y)))) * smoothstep(0.33, 0.38, s) * (1.0 - smoothstep(0.62, 0.72, s));
  bc = mix(bc, mix(col, pale, 0.4) * 0.62, 0.7 * dors);
  // gill line, nostrils and eyes
  float gill = exp(-pow((s - 0.19 - 0.35 * t * t * 0.1) / 0.006, 2.0)) * smoothstep(0.35, 0.8, abs(t));
  bc *= 1.0 - 0.3 * gill;
  float eye = 1.0 - smoothstep(0.0085 - uPx, 0.0085 + uPx, length(vec2(s - 0.083, av - 0.0605)));
  bc = mix(bc, uInk * 0.35, eye);
  // fins: thin and lit through, with fine rays
  vec2 fl = pec > max(pel, tail) ? l1 : pel > tail ? l2 : vec2(ts, v / 0.03);
  float ray = 0.5 + 0.5 * cos(fl.y / (0.3 + 0.75 * sqrt(clamp(fl.x, 0.0, 1.0))) * 15.0);
  vec3 fc = mix(pale, col, tail > 0.5 ? 0.45 : 0.18) * (0.72 + 0.2 * ray * smoothstep(0.02, 0.005, uPx));
  float fa = fins * mix(0.88, 0.5, clamp(fl.x, 0.0, 1.0)) * (0.8 + 0.2 * ray);
  vec3 c = mix(fc, bc, body);
  float al = max(body, fa) * vC.w;
  fragColor = vec4(c * al, al);
}`;
const COPY = PRELUDE + `uniform sampler2D uT; void main() { fragColor = vec4(textureLod(uT, vUv, 0.0).rgb, 1.0); }`;

// ------------------------------------------------------------- the view from above
const SHOW = PRELUDE + `
uniform sampler2D uS, uUnder, uC, uSky;
uniform vec2 uView, uSunOff;
uniform float uDepth, uAmb, uNet, uSun, uMirror, uBasin, uGlint, uBend;
uniform vec2 uTint;
uniform float uSkyBend, uCrest;
uniform vec3 uWater, uLight, uAccent;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * uView;
  vec2 m = p / (uView * ${PAD.toFixed(2)}) * 0.5 + 0.5, toUv = 0.5 / (uView * ${PAD.toFixed(2)});
  vec4 S = textureLod(uS, m, 0.0);
  vec2 g = S.xy;
  float wet = 1.0;
  if (uBasin > 0.0) wet = 1.0 - smoothstep(-0.002, 0.002, length(p) - uBasin * 1.004);
  // the water bends what lies under it
  vec2 b = g * uDepth * uBend * wet;
  vec3 alb = textureLod(uUnder, m + b * toUv, 0.0).rgb;
  vec2 cu = m + (b - uSunOff * uDepth) * toUv, sp = uSunOff * uDepth * 0.045 * toUv + g * uDepth * 0.02 * toUv;
  vec3 c = vec3(textureLod(uC, cu + sp, 0.0).r, textureLod(uC, cu, 0.0).r, textureLod(uC, cu - sp, 0.0).r);
  c = max(vec3(0.0), 1.0 + (c - 1.0) * uNet);
  c = c / (1.0 + max(c - 1.6, 0.0) * 0.28);
  vec3 lit = uLight * mix(vec3(1.0), uAmb + (1.0 - uAmb) * c, wet) * uSun;
  vec3 col = alb * lit;
  // deeper toward the lower right: the water takes on more of its own colour
  float deep = mix(uTint.x, uTint.y, smoothstep(-0.55, 0.6, p.x * 0.55 - p.y * 0.75 + 0.05 * sin(p.x * 5.0 + 1.0)));
  float lum = dot(col, vec3(0.3, 0.6, 0.1));
  vec3 w = mix(col * mix(vec3(1.0), uWater, deep), uWater * uWater * lum * 1.25, 0.62 * deep) + uWater * uWater * 0.03 * deep;
  // the surface: sky in the slopes, a rim of light on the side facing the sun
  vec2 ld = normalize(vec2(-0.45, 0.8));
  float face = dot(g, ld), crest = S.w, trough = min(S.z, 1.0);
  vec3 sky = textureLod(uSky, clamp(m - g * uSkyBend * toUv, 0.002, 0.998), 0.0).rgb;
  float F = uMirror * (1.0 + 2.2 * smoothstep(0.02, 0.3, length(g)));
  w = mix(w, sky, clamp(F, 0.0, 0.94));
  w += mix(uLight, uAccent, 0.25) * uGlint * (smoothstep(0.05, 0.5, -face) * 0.30 + pow(clamp(-face * 2.2, 0.0, 1.0), 6.0) * 0.5);
  w *= 1.0 - 0.32 * uGlint * smoothstep(0.03, 0.45, face);
  // the crest itself: a thin line of light, brighter on the sunny side
  // the crest itself: a thin line of light, with a soft shadow on both sides
  w *= 1.0 - uCrest * 0.62 * trough;
  w += mix(uLight, uWater, 0.35) * uCrest * crest;
  fragColor = vec4(mix(col, w, wet), 1.0);
}`;

// ------------------------------------------------------------- leaves and flowers on the water
const PAD_V = `#version 300 es
precision highp float;
layout(location=1) in vec4 aA;   // x, y, turn, size
layout(location=2) in vec4 aB;   // kind (0 leaf, 1 flower), seed, tilt x, tilt y
uniform vec2 uView, uOff;
uniform float uGrow;
out vec2 vP; flat out vec4 vA; flat out vec4 vB;
void main() {
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0) * 1.18 * uGrow;
  vP = c; vA = aA; vB = aB;
  float cs = cos(aA.z), sn = sin(aA.z);
  gl_Position = vec4((aA.xy + uOff + mat2(cs, sn, -sn, cs) * c * aA.w) / uView, 0.0, 1.0);
}`;
const PAD_F = NPRELUDE.replace('in vec2 vUv;', 'in vec2 vP; flat in vec4 vA; flat in vec4 vB;') + `
uniform float uShadow, uPx;
uniform vec3 uMaple, uLeaf, uLeafDark, uFlower, uHeart, uLight;
void main() {
  float r = length(vP), th = atan(vP.y, vP.x), sd = vB.y;
  float px = uPx / vA.w, soft = uShadow > 0.01 ? uShadow : px;
  vec2 wdir = normalize(vec2(-0.45, 0.8));
  float cs = cos(vA.z), sn = sin(vA.z);
  vec2 l = vec2(cs * wdir.x + sn * wdir.y, -sn * wdir.x + cs * wdir.y);   // the sun, in the leaf's own frame
  if (vB.x < 0.5) {
    // a lily pad: nearly round, a slit to its middle, veins fanning out and forking
    float edge = 1.0 + 0.018 * sin(th * 5.0 + sd * 9.0) + 0.012 * sin(th * 11.0 + sd * 5.0);
    float slit = abs(th) - (0.03 + 0.12 * smoothstep(0.2, 1.05, r) * (0.3 + 0.9 * fract(sd * 7.3)));
    float d = max(r - edge, -slit * r);
    float a = 1.0 - smoothstep(-soft, soft, d);
    if (uShadow > 0.01) { fragColor = vec4(0.0, 0.0, 0.0, a * 0.42); return; }
    if (a < 0.002) discard;
    float n = 19.0, vt = (th / 6.2832 + 0.5) * n, vf = abs(fract(vt) - 0.5) / n * 6.2832 * r;
    float vw = 0.016 * (1.0 - 0.75 * r);
    float vein = (1.0 - smoothstep(vw, vw + 0.012 + px, vf)) * smoothstep(0.03, 0.12, r);
    float f2 = abs(abs(fract(vt) - 0.5) - 0.5 * smoothstep(0.45, 1.15, r) * 0.55) / n * 6.2832 * r;
    vein = max(vein, 0.55 * (1.0 - smoothstep(0.004, 0.014 + px, f2)) * smoothstep(0.5, 0.62, r));
    float mott = fbm(vP * 3.2 + sd * 20.0, 4);
    vec3 c = mix(uLeafDark, uLeaf, clamp(0.9 * mott + 0.3 * r + 0.35 * (fract(sd * 5.1) - 0.5), 0.0, 1.0));
    c = mix(c, uLeaf * 1.5 + 0.03, vein * 0.42);
    c = mix(c, mix(uLeaf, uFlower, 0.4) * 0.9, 0.5 * smoothstep(0.86, 1.0, r / edge) * fract(sd * 3.7));
    // the leaf dips between its veins and lifts a little at the rim; it tilts when a ring passes under it
    float cell = sin((fract(vt) - 0.5) * 6.2832) * smoothstep(0.2, 0.9, r);
    vec2 tan_ = vec2(-vP.y, vP.x) / max(r, 1e-3);
    vec2 nrm = tan_ * cell * 0.16 + vP / max(r, 1e-3) * (0.42 * smoothstep(0.8, 1.0, r / edge) - 0.05) + vB.zw * 2.6;
    float lam = 0.82 + dot(nrm, l) * 0.75;
    c *= max(lam, 0.2);
    c += uLight * 0.16 * pow(clamp(0.55 + dot(nrm, l) * 1.3 + 0.28 * (mott - 0.5), 0.0, 1.0), 5.0);
    c *= 1.0 - 0.35 * smoothstep(0.03, 0.0, -d) ;
    fragColor = vec4(c * uLight * a, a);
    return;
  }
  if (vB.x > 1.5) {
    // a maple leaf: seven pointed lobes with toothed edges and a thin stem
    float d = 9.0, rib = 9.0, tipd = 0.0;
    for (int k = 0; k < 7 + uZero_; k++) {
      float j = float(k) - 3.0, aj = abs(j), an = j * (0.60 + 0.055 * aj) + 0.05 * sin(sd * 40.0 + j * 2.0);
      float len = aj < 0.5 ? 1.0 : aj < 1.5 ? 0.93 : aj < 2.5 ? 0.72 : 0.42;
      vec2 u = vec2(cos(an), sin(an)), q = vec2(dot(vP, u), dot(vP, vec2(-u.y, u.x)));
      q.y -= 0.05 * j * q.x * q.x;
      float t = clamp(q.x / len, 0.0, 1.0);
      float w = len * (0.05 + 0.20 * pow(t + 0.02, 0.8)) * pow(1.0 - t, 0.9) * 1.9 * (1.0 + 0.10 * sin(t * 34.0 - abs(q.y) * 30.0));
      float dd = max(abs(q.y) - w, q.x - len) - 0.012 * (1.0 - t);
      dd = max(dd, -q.x - 0.06);
      if (dd < d) { d = dd; tipd = t; }
      rib = min(rib, max(abs(q.y) - 0.010 * (1.0 - 0.7 * t), max(-q.x, q.x - len * 0.92)));
    }
    float stem = max(abs(vP.y + 0.10 * vP.x * vP.x) - 0.013, max(vP.x, -vP.x - 0.78));
    d = min(d, stem);
    float a = 1.0 - smoothstep(-soft, soft, d);
    if (uShadow > 0.01) { fragColor = vec4(0.0, 0.0, 0.0, a * 0.45); return; }
    if (a < 0.002) discard;
    float mt = fbm(vP * 3.0 + sd * 30.0, 3);
    vec3 c = mix(uMaple * vec3(0.55, 0.32, 0.4), uMaple * vec3(1.1, 1.25, 0.9), clamp(1.25 * mt - 0.1 + 0.3 * (fract(sd * 3.3) - 0.5), 0.0, 1.0));
    c = mix(c, uMaple * vec3(0.5, 0.25, 0.3), 0.35 * smoothstep(0.6, 1.0, tipd));
    c = mix(c, uMaple * vec3(1.25, 1.7, 1.4) + 0.05, 0.5 * (1.0 - smoothstep(0.0, 0.012 + px, rib)));
    c *= 0.8 + 0.4 * dot(vP, l) + 0.35 * (mt - 0.5) + dot(vB.zw, l) * 2.0;
    fragColor = vec4(max(c, 0.0) * uLight * a, a);
    return;
  }
  // a water lily: rings of pointed petals, the inner ones smaller, paler and on top
  float A = 0.0; vec3 C = vec3(0.0);
  for (int k = 0; k < 4 + uZero_; k++) {
    float fk = float(k), n = 11.0 - fk * 1.5; n = floor(n);
    float R = 1.02 - 0.22 * fk, step_ = 6.2832 / n;
    float a = th + sd * 6.0 + fk * 0.71, id = floor(a / step_); a = (fract(a / step_) - 0.5) * step_;
    float RR = R * (0.92 + 0.1 * hash12(vec2(id, fk + sd * 10.0)));
    float u = r * cos(a) / RR, v = r * sin(a) / RR;
    float w = 0.235 * pow(max(sin(3.14159 * pow(clamp(u, 0.0, 1.0), 0.85)), 0.0), 0.75) * (1.0 + 0.12 * fk);
    float e = abs(v) - w;
    float cov = (1.0 - smoothstep(-soft, soft, e)) * step(0.02, u) * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, u));
    // shade: hollow petals, light on the side that faces the sun, dark where they tuck under the next ring
    float ct = v / max(w, 1e-3);
    vec2 pd = vP / max(r, 1e-3), sdv = vec2(-pd.y, pd.x);
    float lam = 0.84 + 0.22 * ct * dot(sdv, l) - 0.16 * dot(pd, l) * (1.0 - u);
    lam *= mix(0.5, 1.0, smoothstep(0.52, 0.92, u + 0.12 * fk));
    vec3 pc = mix(mix(uFlower, vec3(1.0), 0.72), uFlower, smoothstep(0.35, 1.0, u) * (0.85 - 0.18 * fk));
    pc *= lam * (0.965 + 0.035 * cos(ct * 16.0)) ;
    pc = mix(pc, pc * 0.72, smoothstep(0.72, 1.0, abs(ct)) * 0.4);
    C = mix(C, pc, cov); A = max(A, cov);
  }
  if (uShadow > 0.01) { fragColor = vec4(0.0, 0.0, 0.0, A * 0.45); return; }
  float h = 1.0 - smoothstep(0.17 - soft, 0.19 + soft, r + 0.018 * sin(th * 17.0));
  vec3 hc = uHeart * (0.72 + 0.4 * (0.5 + 0.5 * cos(th * 17.0)) * smoothstep(0.03, 0.16, r)) * (0.8 + 0.35 * dot(vP / 0.19, l));
  C = mix(C, hc, h); A = max(A, h);
  if (A < 0.002) discard;
  fragColor = vec4(C * uLight * A, A);
}`;

// ------------------------------------------------------------- palettes: floor, floor shade, water, light, accent
const palettes: Palette[] = [
  { id: 'jade', name: 'Jade', colors: ['#8d9a86', '#16322f', '#9fd6c4', '#fff0d6', '#e8562f'] },
  { id: 'shallows', name: 'Shallows', colors: ['#f0dfc2', '#a98f6c', '#c2ebe4', '#fff4e0', '#f0a48c'] },
  { id: 'pool', name: 'Pool', colors: ['#8fdcdf', '#1a6f92', '#a8ecee', '#fff8ea', '#ffd27a'] },
  { id: 'granite', name: 'Granite', colors: ['#d3cdc0', '#33403f', '#8cc8c2', '#fff1dc', '#d9603a'] },
  { id: 'dusk', name: 'Dusk', colors: ['#b98f93', '#35243f', '#c9a6cf', '#ffd9b8', '#ff8f6b'], dark: true },
  { id: 'moon', name: 'Moonlit', colors: ['#56687f', '#0a1322', '#7fa6c9', '#dfe8fb', '#e8c98a'], dark: true },
];

interface Ring { x: number; y: number; t: number; life: number; c: number; L: number; amp: number; fade: number }
interface Koi { x: number; y: number; a: number; len: number; bend: number; ph: number; sp: number; seed: number; kind: number; turn: number; wob: number }
interface Leaf { fx: number; fy: number; x: number; y: number; vx: number; vy: number; tx: number; ty: number; rot: number; s: number; kind: number; seed: number }

/** What each scene is made of. */
const SCENES = [
  { floor: 2, koi: 1, pads: 0, basin: 0, night: 0, sun: 1.5, amb: 0.4, tint: [0.45, 0.6], mirror: 0.02, swell: 0.6, crest: 0.16 },    // koi pond
  { floor: 0, koi: 0, pads: 0, basin: 0, night: 0, sun: 1.0, amb: 0.5, tint: [0.1, 1], mirror: 0.02, swell: 0.6, crest: 0.12 },   // sand, shelving into deeper water
  { floor: 1, koi: 0, pads: 0, basin: 0, night: 0, sun: 1.0, amb: 0.5, tint: [0.1, 1], mirror: 0.02, swell: 0.4, crest: 0.1 },   // mosaic
  { floor: 2, koi: 0.5, pads: 1, basin: 0, night: 0, sun: 1.5, amb: 0.36, tint: [0.5, 0.75], mirror: 0.03, swell: 0.5, crest: 0.18 }, // lilies
  { floor: 3, koi: 0, pads: 2, basin: 1, night: 0, sun: 1.05, amb: 0.4, tint: [0.55, 0.55], mirror: 0.05, swell: 0.6, crest: 0.14 },   // stone basin
  { floor: 2, koi: 0, pads: 0, basin: 0, night: 1, sun: 0.5, amb: 0.5, tint: [1, 1], mirror: 0.85, swell: 0.16, crest: 0.42 },        // moon
];

class Caustics implements ArtworkInstance {
  private pFloor: Program[]; private pSky: Program; private pSwell: Program; private pRing: Program; private pRay: Program; private pSoft: Program;
  private pKoi: Program; private pCopy: Program; private pShow: Program; private pPad: Program;
  private slope: Target | null = null; private rays: Target | null = null; private rays2: Target | null = null;
  private floor: Target | null = null; private under: Target | null = null; private sky: Target | null = null;
  private grid: WebGLVertexArrayObject; private gridV: WebGLBuffer; private gridI: WebGLBuffer; private gridN: number;
  private koiVao: WebGLVertexArrayObject; private koiV: WebGLBuffer; private koiI: WebGLBuffer; private koiN = KOI_SEG * 6;
  private ringInst: Instances; private padInst: Instances;
  private koiData = new Float32Array(MAXK * 12);
  private hear = new Hear(0.3, 0.4);
  private notes = new Notes(0.1, 0.3, 1);
  private rings: Ring[] = [];
  private koi: Koi[] = []; private pads: Leaf[] = [];
  private rng: Rng; private noise: NoiseKit;
  private pal = palettes[0];
  private baked = '';
  private w = 0; private h = 0; private aspect = 1.6;
  private swell = 0.6; private clock = 0; private idle = 1.5;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pFloor = [SAND, POOL, STONES, BASIN].map((s, i) => ctx.program('caustics.floor' + i, s));
    this.pSky = ctx.program('caustics.sky', SKY);
    this.pSwell = ctx.program('caustics.swell', SWELL);
    this.pRing = ctx.program('caustics.ring', RING_F, RING_V);
    this.pRay = ctx.program('caustics.rays', RAY_F, RAY_V);
    this.pSoft = ctx.program('caustics.soft', SOFT);
    this.pKoi = ctx.program('caustics.koi', KOI_F, KOI_V);
    this.pCopy = ctx.program('caustics.copy', COPY);
    this.pShow = ctx.program('caustics.show', SHOW);
    this.pPad = ctx.program('caustics.pads', PAD_F, PAD_V);
    this.noise = new NoiseKit(ctx);
    this.rng = new Rng(Math.floor(ctx.seed * 1e6) + 7);
    // the grid of light rays
    const GX = ctx.preview ? 200 : ctx.tier <= 0 ? 320 : 440, GY = Math.round(GX * 0.64);
    const v = new Float32Array((GX + 1) * (GY + 1) * 2), idx = new Uint32Array(GX * GY * 6);
    let o = 0;
    for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) { v[o++] = -1.04 + 2.08 * i / GX; v[o++] = -1.04 + 2.08 * j / GY; }
    o = 0;
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const a = j * (GX + 1) + i, b = a + 1, c = a + GX + 1, d = c + 1;
      idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c;
    }
    this.gridN = idx.length;
    this.grid = gl.createVertexArray()!; this.gridV = gl.createBuffer()!; this.gridI = gl.createBuffer()!;
    gl.bindVertexArray(this.grid);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridV); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.gridI); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    // the koi strip, with per-fish data
    const kv = new Float32Array((KOI_SEG + 1) * 4), ki = new Uint16Array(this.koiN);
    for (let i = 0; i <= KOI_SEG; i++) { const s = -0.02 + 1.40 * i / KOI_SEG; kv.set([s, -0.27, s, 0.27], i * 4); }
    for (let i = 0; i < KOI_SEG; i++) ki.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
    this.koiVao = gl.createVertexArray()!; this.koiV = gl.createBuffer()!; this.koiI = gl.createBuffer()!;
    gl.bindVertexArray(this.koiVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.koiV);
    gl.bufferData(gl.ARRAY_BUFFER, kv.byteLength + this.koiData.byteLength, gl.DYNAMIC_DRAW); gl.bufferSubData(gl.ARRAY_BUFFER, 0, kv);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 48, kv.byteLength + i * 16); gl.vertexAttribDivisor(1 + i, 1); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.koiI); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ki, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.koiBase = kv.byteLength;
    this.ringInst = new Instances(gl, MAXR, 2);
    this.padInst = new Instances(gl, MAXP, 2);
  }
  private koiBase = 0;
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    const first = !this.w, turned = !first && (w / h > 0.9) !== (this.aspect > 0.9);
    this.w = w; this.h = h; this.aspect = w / h;
    this.free();
    const gl = this.ctx.gl, fl = this.ctx.caps.floatRT;
    const W = Math.round(w * PAD), H = Math.round(h * PAD), k = this.ctx.preview ? 1 : Math.min(1, 620 / H);
    this.slope = new Target(gl, Math.round(W * k), Math.round(H * k), fl);
    const q = this.ctx.preview ? 1 : Math.min(1, 760 / H);
    this.rays = new Target(gl, Math.round(W * q), Math.round(H * q), fl);
    this.rays2 = new Target(gl, this.rays.w, this.rays.h, fl);
    this.floor = new Target(gl, W, H, fl);
    this.under = new Target(gl, W, H, fl);
    this.sky = new Target(gl, W, H, fl);
    this.baked = '';
    if (first || turned) { this.koi = []; this.pads = []; }
  }
  private free() { for (const t of [this.slope, this.rays, this.rays2, this.floor, this.under, this.sky]) t?.dispose(); }
  setPalette(p: Palette) { this.pal = p; this.baked = ''; }

  // where a pitch lives on the water (in half-view units, -1..1)
  private place(pitch: number, how: number, out: [number, number]) {
    const p = Math.min(1, Math.max(0, (pitch - 0.05) / 0.8)), tall = this.aspect < 0.85;
    if (how === 1) {          // around a circle, low at the bottom, turning clockwise
      const a = -Math.PI / 2 - p * Math.PI * 1.86, r = Math.min(this.aspect, 1);
      out[0] = Math.cos(a) * 0.56 * r / this.aspect; out[1] = Math.sin(a) * 0.56 * r;
      return;
    }
    // along a gentle S from low left to high right (bottom to top on a phone)
    const u = -0.76 + 1.52 * p, s = 0.42 * Math.sin(p * Math.PI * 2.0 + 0.35 + 0.35 * Math.sin(this.clock * 0.05));
    if (tall) { out[0] = -s * 1.1; out[1] = u; } else { out[0] = u; out[1] = -s; }
  }
  private at: [number, number] = [0, 0];
  private drop(pitch: number, v: number, how: number, vx: number, vy: number, f: Frame) {
    const max = Math.round(f.params.rings ?? 6);
    if (this.rings.filter((r) => r.fade >= 1).length >= max) {
      // the pool holds only so many: the oldest lets go early, a weak note is let past
      if (v < 0.5) return;
      for (const r of this.rings) if (r.fade >= 1) { r.fade = 0.999; break; }
    }
    if (this.rings.length >= MAXR) return;
    this.place(pitch, how, this.at);
    const lo = 1 - Math.min(1, Math.max(0, (pitch - 0.05) / 0.8)), size = f.params.size ?? 1;
    this.rings.push({
      x: this.at[0] * vx, y: this.at[1] * vy, t: 0, fade: 1,
      life: (1.7 + 2.3 * lo) * (0.7 + 0.5 * v),
      c: (0.105 + 0.03 * lo) * (0.6 + 0.4 * size),
      L: (0.0125 + 0.021 * Math.pow(lo, 1.2)) * size,
      amp: 0.6 + 0.75 * v,
    });
    // koi turn away from a drop that lands close to them
    for (const k of this.koi) {
      const dx = k.x - this.at[0] * vx, dy = k.y - this.at[1] * vy, d = Math.hypot(dx, dy);
      if (d < 0.36) { const side = Math.sin(Math.atan2(dy, dx) - k.a); k.turn += (side > 0 ? 1 : -1) * (1 - d / 0.36) * 0.8 * v; k.sp += (1 - d / 0.36) * 0.035 * v; }
    }
  }
  private radius(r: Ring) { return r.c * r.t * (1 + 0.55 / (1 + r.t * 3)); }
  private height(r: Ring) { const u = Math.min(1, r.t / r.life); return r.amp * r.fade * (1 - Math.exp(-r.t / 0.05)) * Math.pow(1 - u, 1.35); }

  private makeKoi(vx: number, vy: number) {
    const r = this.rng, kinds = [0, 1, 0, 3, 2, 4, 0, 1, 3];
    for (let i = 0; i < MAXK; i++) {
      const a = i / MAXK * 6.283 * 1.6 + r.next();
      this.koi.push({ x: Math.cos(a) * vx * (0.35 + 0.4 * r.next()), y: Math.sin(a) * vy * (0.35 + 0.4 * r.next()), a: a + Math.PI / 2 + (r.next() - 0.5), len: 0.17 + 0.09 * r.next(), bend: 0, ph: r.next() * 6, sp: 0.03, seed: r.next(), kind: kinds[i], turn: 0, wob: r.next() * 100 });
    }
  }
  private padKind = 0;
  private makeMaple(vx: number, vy: number, R: number) {
    // a few fallen leaves: two afloat, the rest on the gravel
    const r = new Rng(11), put = (x: number, y: number, s: number, rot: number) => this.pads.push({ fx: x, fy: y, x, y, vx: 0, vy: 0, tx: 0, ty: 0, rot, s, kind: 2, seed: r.next() });
    put(R * 0.52, R * 0.42, 0.036, 0.7); put(R * 0.38, R * 0.60, 0.027, 2.6);
    if (vx > R * 1.25) { const e = (vx + R * 1.17) / 2; put(e + 0.04, vy * 0.42, 0.046, 4.0); put(e - 0.05, vy * 0.73, 0.036, 1.1); put(-e - 0.03, -vy * 0.62, 0.044, 5.4); put(-e * 0.86, -vy * 0.84, 0.032, 2.2); }
    else { put(vx * 0.4, vy * 0.72, 0.044, 4.0); put(vx * 0.62, vy * 0.6, 0.032, 1.1); put(-vx * 0.5, -vy * 0.74, 0.042, 5.4); }
  }
  private makePads(vx: number, vy: number) {
    // clusters in opposite corners, clear water between them
    const r = new Rng(23), put = (cx: number, cy: number, n: number, spread: number) => {
      for (let i = 0, tries = 0; i < n && tries < 400; tries++) {
        const a = r.next() * 6.283, d = Math.sqrt(r.next()) * spread, s = 0.055 + 0.075 * r.next() * r.next() + (i < 2 ? 0.035 : 0);
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.9;
        if (this.pads.some((p) => Math.hypot(p.fx - x, p.fy - y) < (p.s + s) * 0.95)) continue;
        this.pads.push({ fx: x, fy: y, x, y, vx: 0, vy: 0, tx: 0, ty: 0, rot: r.next() * 6.283, s, kind: 0, seed: r.next() });
        i++;
      }
    };
    const m = Math.min(vx, vy);
    put(-vx * 0.86, vy * 0.72, 9, m * 0.62); put(vx * 0.9, -vy * 0.76, 8, m * 0.56); put(vx * 0.66, vy * 0.98, 3, m * 0.3);
    const flower = (near: number, dx: number, dy: number, s: number) => { const p = this.pads[near]; if (p) this.pads.push({ ...p, fx: p.fx + dx, fy: p.fy + dy, x: p.x + dx, y: p.y + dy, s, kind: 1, seed: r.next(), rot: r.next() * 6 }); };
    flower(0, 0.07, -0.06, 0.066); flower(9, -0.075, 0.05, 0.072); flower(3, 0.05, 0.02, 0.05);
  }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, dt = f.dt, A = this.aspect;
    const sc = SCENES[Math.min(SCENES.length - 1, Math.max(0, Math.round(P.scene ?? 0)))], how = Math.round(P.place ?? 0);
    const zoom = P.zoom ?? 1, vy = 0.5 / zoom, vx = vy * A, px = 2 * vy / this.h;
    const PV: [number, number] = [vx * PAD, vy * PAD];
    const basin = sc.basin ? Math.min(0.405, 0.43 * A) : 0, col = this.pal.colors.map(lin);
    this.clock += dt; this.noise.ready();
    const hear = this.hear; hear.update(f);

    // ---- what the music drops
    const rx = basin ? basin * 1.3 : vx, ry = basin ? basin * 1.3 : vy;
    for (const n of this.notes.update(hear, f.realDt, 2, 60)) if ((f.rest ?? 0) < 0.5) this.drop(n.pitch, n.v, how, basin ? rx * Math.max(1, A) / A : rx, ry, f);
    this.idle -= dt;
    if ((f.rest ?? 0) > 0.6 && this.idle <= 0) { this.idle = 3 + 3 * this.rng.next(); this.drop(0.1 + 0.6 * this.rng.next(), 0.35, how, rx, ry, f); }
    let n = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt;
      if (r.fade < 1) r.fade = Math.max(0, r.fade - f.realDt * 1.8);
      if (r.t >= r.life || r.fade <= 0) this.rings.splice(i, 1);
    }
    const depth = 0.07 + 0.11 * (P.depth ?? 0.5), focus = 1.25 / depth;
    for (const r of this.rings) {
      this.ringInst.data.set([r.x, r.y, this.radius(r), r.L * (1 + 0.4 * r.t / r.life), this.height(r) * focus, this.height(r), 0, 0], n * 8); n++;
    }
    this.swell = env(this.swell, 0.75 + 0.5 * hear.energy, f.realDt, 1.5, 3);

    const moon = [A > 0.85 ? vx * 0.16 : 0, vy * 0.1];
    // ---- baked: the floor and the sky
    const night = sc.night, key = [this.pal.id, this.pal.colors.join(), sc.floor, night, basin.toFixed(4), zoom.toFixed(3), this.w, this.h].join('|');
    blendOff(gl);
    if (key !== this.baked) {
      this.baked = key;
      const bake = (p: Program, t: Target) => {
        this.noise.bind(p.use()).f('uView', PV[0], PV[1]).v3('uFloor', col[0]).v3('uShade', col[1]).v3('uWater', col[2]).v3('uLight', col[3]).v3('uAccent', col[4])
          .f('uBasin', basin).f('uSeed', 3.7).f('uNight', night).f('uMoonAt', moon[0], moon[1], Math.min(0.165, 0.3 * A));
        blit(gl, t);
      };
      bake(this.pFloor[sc.floor], this.floor!); bake(this.pSky, this.sky!);
    }

    // ---- the surface: swell, then the rings
    this.pSwell.use().f('uView', PV[0], PV[1]).f('uTime', this.clock * (0.7 + 0.6 * f.motion) * 0.8).f('uAmp', this.swell * (P.swell ?? 0.5) * 0.30 / depth * sc.swell).f('uScale', 1);
    blit(gl, this.slope);
    if (n) { blendAdd(gl); this.pRing.use().f('uView', PV[0], PV[1]).f('uFrom', night ? moon[0] : -0.49, night ? moon[1] : 0.87, night); this.ringInst.draw(n); blendOff(gl); }

    // ---- the light on the floor
    const R = this.rays!;
    R.clear(0, 0, 0, 0); blendAdd(gl);
    this.pRay.use().tex('uS', this.slope!.tex).f('uView', PV[0], PV[1]).f('uDepth', depth).f('uPxArea', (R.w * R.h) / (4 * PV[0] * PV[1]));
    gl.bindVertexArray(this.grid); gl.drawElements(gl.TRIANGLES, this.gridN, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
    blendOff(gl);
    const blur = (this.ctx.preview ? 0.5 : 0.85) * R.h / 760;
    this.pSoft.use().tex('uT', R.tex).f('uStep', blur / R.w, 0); blit(gl, this.rays2);
    this.pSoft.use().tex('uT', this.rays2!.tex).f('uStep', 0, blur / R.h); blit(gl, R);

    // ---- koi, between the floor and the light
    let under = this.floor!;
    const nk = Math.round((P.koi ?? 6) * sc.koi);
    if (nk > 0) {
      if (!this.koi.length) this.makeKoi(vx, vy);
      this.swim(nk, vx, vy, dt * f.motion, hear.energy);
      under = this.under!;
      this.pCopy.use().tex('uT', this.floor!.tex); blit(gl, under);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.koiV); gl.bufferSubData(gl.ARRAY_BUFFER, this.koiBase, this.koiData, 0, nk * 12);
      blendPremul(gl);
      const pale = [0.8, 0.76, 0.68], k = this.pKoi.use().tex('uNoise', this.noise.tex).f('uView', PV[0], PV[1]).f('uPx', px / 0.2).v3('uBody', pale).v3('uRed', col[4]).v3('uInk', [0.018, 0.02, 0.026]).v3('uLit', [1, 0.96, 0.9]);
      gl.bindVertexArray(this.koiVao);
      k.f('uShadow', 1).f('uOff', 0.026, -0.05); gl.drawElementsInstanced(gl.TRIANGLES, this.koiN, gl.UNSIGNED_SHORT, 0, nk);
      k.f('uShadow', 0).f('uOff', 0, 0); gl.drawElementsInstanced(gl.TRIANGLES, this.koiN, gl.UNSIGNED_SHORT, 0, nk);
      gl.bindVertexArray(null); blendOff(gl);
    }
    // ---- leaves: their shadows lie on the floor
    let np = 0;
    if (sc.pads) {
      if (!this.pads.length || this.padKind !== sc.pads) { this.pads = []; this.padKind = sc.pads; if (sc.pads === 2) this.makeMaple(vx, vy, basin); else this.makePads(vx, vy); }
      np = this.float(dt);
      if (under !== this.under) { under = this.under!; this.pCopy.use().tex('uT', this.floor!.tex); blit(gl, under); }
      under.bind(); blendPremul(gl);
      this.leafProgram(col, px).f('uView', PV[0], PV[1]).f('uShadow', sc.pads === 2 ? 0.09 : 0.13).f('uOff', sc.pads === 2 ? 0.006 : 0.03, sc.pads === 2 ? -0.011 : -0.055).f('uGrow', 1.12);
      this.padInst.draw(np); blendOff(gl);
    }

    // ---- seen from above
    const light = P.light ?? 0.5;
    this.pShow.use().tex('uS', this.slope!.tex).tex('uUnder', under.tex).tex('uC', R.tex).tex('uSky', this.sky!.tex)
      .f('uView', vx, vy).f('uSunOff', 0.05, -0.11).f('uDepth', depth).f('uAmb', sc.amb).f('uNet', 0.35 + 1.1 * light)
      .f('uTint', sc.tint[0], sc.tint[1]).f('uSun', sc.sun).f('uMirror', Math.min(0.9, sc.mirror * (0.25 + 1.5 * (P.mirror ?? 0.5)))).f('uBasin', basin).f('uGlint', (night ? 0.5 : 0.85)).f('uBend', 0.92).f('uSkyBend', night ? 0.075 : 0.5).f('uCrest', sc.crest)
      .v3('uWater', col[2]).v3('uLight', col[3]).v3('uAccent', col[4]);
    blit(gl, out);
    if (np) { blendPremul(gl); this.leafProgram(col, px).f('uView', vx, vy).f('uShadow', 0).f('uOff', 0, 0).f('uGrow', 1); this.padInst.draw(np); blendOff(gl); }
  }
  private leafProgram(col: number[][], px: number) {
    const w = col[2], s = col[1];
    return this.noise.bind(this.pPad.use()).f('uPx', px).v3('uLeaf', [w[0] * 0.26, w[1] * 0.36, w[2] * 0.17]).v3('uLeafDark', [s[0] * 0.8 + 0.008, s[1] * 1.0 + 0.03, s[2] * 0.6]).v3('uFlower', [0.5 + 0.5 * col[4][0], 0.12 + 0.5 * col[4][1], 0.22 + 0.55 * col[4][2]])
      .v3('uMaple', col[4]).v3('uHeart', [0.95, 0.62, 0.12]).v3('uLight', col[3]);
  }
  private swim(n: number, vx: number, vy: number, dt: number, energy: number) {
    for (let i = 0; i < n; i++) {
      const k = this.koi[i];
      k.wob += dt;
      // a lazy wander, a pull back toward open water, and keeping a little apart
      let want = 0.5 * Math.sin(k.wob * 0.31 + k.seed * 9) + 0.35 * Math.sin(k.wob * 0.17 + k.seed * 31);
      const ex = k.x / (vx * 0.82), ey = k.y / (vy * 0.8), e = Math.hypot(ex, ey);
      if (e > 0.75) { const to = Math.atan2(-k.y, -k.x); want += Math.sin(to - k.a) * Math.min(2.2, (e - 0.75) * 3.2); }
      for (let j = 0; j < n; j++) if (j !== i) {
        const o = this.koi[j], dx = k.x - o.x, dy = k.y - o.y, d = Math.hypot(dx, dy), R = (k.len + o.len) * 0.9;
        if (d < R && d > 1e-4) want += Math.sin(Math.atan2(dy, dx) - k.a) * (1 - d / R) * 2.8;
      }
      k.turn += (want * 0.42 - k.turn) * (1 - Math.exp(-dt * 1.1));
      k.a += k.turn * dt;
      k.sp += (0.026 + 0.03 * energy - k.sp) * (1 - Math.exp(-dt * 0.8));
      k.x += Math.cos(k.a) * k.sp * dt; k.y += Math.sin(k.a) * k.sp * dt;
      k.bend += (Math.max(-1, Math.min(1, k.turn * 1.5)) - k.bend) * (1 - Math.exp(-dt * 1.6));
      k.ph += dt * (1.6 + k.sp * 60);
      this.koiData.set([k.x, k.y, k.a, k.len, k.bend, k.ph, 0.55 + k.sp * 7, k.seed, k.kind, 0, 0, 1], i * 12);
    }
  }
  /** Leaves ride the rings: pushed a little outward, tilted, then settling back. */
  private float(dt: number) {
    const st = Math.min(dt, 0.05);
    let n = 0;
    for (const p of this.pads) {
      let gx = 0, gy = 0;
      for (const r of this.rings) {
        const dx = p.x - r.x, dy = p.y - r.y, d = Math.hypot(dx, dy) + 1e-4, w = r.L * 2.4 + p.s * 0.5, x = (d - this.radius(r)) / w;
        if (Math.abs(x) > 3) continue;
        const g = Math.exp(-x * x) * this.height(r) * Math.min(1, r.L / 0.02);
        gx += dx / d * g; gy += dy / d * g;
      }
      const drift = 0.004;
      const hx = p.fx + drift * Math.sin(this.clock * 0.23 + p.seed * 20), hy = p.fy + drift * Math.cos(this.clock * 0.19 + p.seed * 30);
      p.vx += (gx * 0.10 + (hx - p.x) * 2.2 - p.vx * 1.5) * st; p.vy += (gy * 0.10 + (hy - p.y) * 2.2 - p.vy * 1.5) * st;
      p.x += p.vx * st; p.y += p.vy * st;
      const ea = 1 - Math.exp(-st * 7);
      p.tx += (gx * 0.16 + 0.02 * Math.sin(this.clock * 0.5 + p.seed * 9) - p.tx) * ea; p.ty += (gy * 0.16 + 0.02 * Math.cos(this.clock * 0.43 + p.seed * 7) - p.ty) * ea;
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      this.padInst.data.set([p.x, p.y, p.rot + 0.03 * Math.sin(this.clock * 0.15 + p.seed * 12), p.s, p.kind, p.seed, c * p.tx + s * p.ty, -s * p.tx + c * p.ty], n * 8); n++;
      if (n >= MAXP) break;
    }
    return n;
  }
  dispose() {
    const gl = this.ctx.gl;
    this.free(); this.noise.dispose();
    gl.deleteVertexArray(this.grid); gl.deleteBuffer(this.gridV); gl.deleteBuffer(this.gridI);
    gl.deleteVertexArray(this.koiVao); gl.deleteBuffer(this.koiV); gl.deleteBuffer(this.koiI);
    this.ringInst.dispose(); this.padInst.dispose();
  }
}

const scene = (p: Record<string, number>) => Math.round(p.scene ?? 0);
export const caustics: ArtworkDef = {
  id: 'caustics',
  name: 'Caustics',
  collection: 'Landscape',
  blurb: 'Clear, still water seen from above. Each note drops one ring at its own place, and its light travels across the floor.',
  palettes,
  roles: ['Floor', 'Floor shade', 'Water', 'Light', 'Accent'],
  tint: 2,
  controls: [
    { id: 'scene', label: 'Pool', hint: 'What the water lies in', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => ['Koi pond', 'Shallows', 'Mosaic', 'Lilies', 'Stone basin', 'Moon'][Math.round(v)] ?? '' },
    { id: 'place', label: 'Notes fall', hint: 'Along a curve from low to high, or around a circle', min: 0, max: 1, step: 1, default: 0, hidden: true, format: (v) => ['Curve', 'Circle'][Math.round(v)] ?? '' },
    { id: 'rings', label: 'Rings', hint: 'How many rings may be on the water at once', min: 3, max: 12, step: 1, default: 6, format: (v) => String(Math.round(v)) },
    { id: 'size', label: 'Ring size', hint: 'Fine, quick rings or broad, slow ones', min: 0.7, max: 1.8, step: 0.01, default: 1 },
    { id: 'swell', label: 'Breeze', hint: 'How much the water moves by itself, and with it the net of light', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'light', label: 'Sunlight', hint: 'How strongly the water gathers light on the floor', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'mirror', label: 'Sky', hint: 'How much sky the surface reflects', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'koi', label: 'Koi', hint: 'How many koi swim in the pond', min: 0, max: 9, step: 1, default: 6, format: (v) => String(Math.round(v)), when: (p) => scene(p) === 0 || scene(p) === 3 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer to the water or further above it', min: 0.8, max: 1.6, step: 0.01, default: 1, group: 'camera' },
  ],
  finish: { grain: 0.028, bloom: 0.06, vignette: 0.2, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Caustics(ctx),
  variants: [
    { name: 'Koi Pond', params: { scene: 0, place: 0 }, palette: 'jade' },
    { name: 'Shallows', params: { scene: 1, place: 0 }, palette: 'shallows' },
    { name: 'Mosaic Pool', params: { scene: 2, place: 1 }, palette: 'pool' },
    { name: 'Water Lilies', params: { scene: 3, place: 0 }, palette: 'jade' },
    { name: 'Stone Basin', params: { scene: 4, place: 1, size: 0.85, rings: 6 }, palette: 'granite' },
    { name: 'Moon Pool', params: { scene: 5, place: 1, size: 1.2, rings: 5 }, palette: 'moon' },
  ],
};
