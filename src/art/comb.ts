// Comb Jelly — a ctenophore: a glass body with eight rows of beating combs.
// Each row is a range of pitch (low to high around the body) and carries the
// music as light: a note starts at the top of its row and runs down to the mouth.
// Everything is light added to dark water, so nothing needs sorting.

import { PRELUDE, blit, type GL, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { SmoothTarget, lookAt, mul, perspective, setM4, orbitEye, type M4, type V3 } from './lib/solid';
import { Ribbon, RIBBON_VERT, RIBBON_FRAG_HEAD, blendAdd, blendOff, blendPremul } from './lib/gfx';
import { env } from '../audio/features';

const FRAG_HEAD = PRELUDE.replace('in vec2 vUv;', '');
const VERT_HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform highp int uZero_;
#define PI 3.14159265
vec3 dirOf(vec3 v) { return v / max(length(v), 1e-6); }
`;

/** The water: light from above, soft shafts. Shared by the background and by what the body refracts. */
const WATER = `
uniform vec3 uDeep, uWater;
uniform float uTime, uAspect;
vec3 water(vec2 uv) {
  vec2 p = vec2((uv.x - 0.5) * uAspect, uv.y);
  vec2 src = vec2(-0.32, 1.35);
  vec2 d = p - src;
  float r = length(d);
  float a = atan(d.x, -d.y);
  float shaft = 0.5 + 0.22 * sin(a * 9.0 + uTime * 0.05) + 0.16 * sin(a * 17.0 - uTime * 0.07 + 1.3) + 0.12 * sin(a * 31.0 + uTime * 0.043);
  float g = exp(-r * r * 0.95);
  float beam = shaft * exp(-r * 1.55) * smoothstep(0.1, 0.7, r);
  vec3 c = mix(uDeep, uWater, clamp(g * 0.6 + beam * 0.95, 0.0, 1.0) * 0.85);
  // a pool of light behind the animal
  vec2 q = (p - vec2(0.12, 0.56)) * vec2(0.8, 1.0);
  return c * 0.8 + uWater * 0.36 * exp(-dot(q, q) * 9.0);
}
`;

/** The animal's surfaces. ph: angle around the axis, v: 0 at the top (aboral pole) .. 1 at the mouth. */
const SHAPE = `
uniform int uForm;   // 0 gooseberry, 1 beroe, 2 lobed, 3 venus girdle
uniform float uSway; // slow body time
uniform float uSpan; // how much music fits along a row
vec3 oval(float ph, float v) {
  float y, r;
  float sx = 1.0, sz = 1.0;
  if (uForm == 1) {
    float u = 1.0 - cos(v * PI * 0.5);
    y = 1.28 - 2.5 * u;
    r = 0.64 * sqrt(max(1.0 - pow(max(1.0 - u, 0.0), 2.5), 0.0)) * (1.0 - 0.2 * smoothstep(0.45, 0.97, u)) + 0.07 * smoothstep(0.86, 1.0, u);
    r *= 1.0 + 0.035 * sin(uSway * 0.8 - v * 5.0);
    sz = 0.76;
  } else if (uForm == 2) {
    float a = v * PI;
    y = 0.4 + 0.62 * cos(a);
    r = 0.46 * pow(max(sin(a), 0.0), 0.8) * (1.0 + 0.12 * v);
    sz = 0.74;
  } else {
    float a = v * PI;
    y = cos(a) - 0.05 * exp(-v * v * 160.0);
    r = 0.86 * pow(max(sin(a), 0.0), 0.88) * (1.0 + 0.06 * cos(a));
    r *= 1.0 + 0.032 * sin(uSway * 0.7 - v * 4.0);
    sz = 0.94;
  }
  r *= 1.0 - 0.022 * cos(8.0 * ph) * smoothstep(0.02, 0.2, v) * smoothstep(1.0, 0.8, v);
  return vec3(cos(ph) * r * sx, y, sin(ph) * r * sz);
}
// one of the two big lobes: a -1..1 around, b 0..1 downward, s which side
#define LOBE 1.5
vec3 lobe(float a, float b, float s) {
  float ang = a * LOBE;
  float open = 1.0 + 0.1 * sin(uSway * 0.45 + s * 0.35);
  float edge = 0.3 + 0.7 * sqrt(max(1.0 - pow(abs(a), 3.4), 0.0));
  float bb = b * edge;
  float rr = 0.46 + 0.4 * open * sin(min(bb * 2.7, 3.0));
  rr += 0.028 * sin(a * 9.0 + uSway * 0.9 + s) * bb * bb;
  vec3 p = vec3(s * (cos(ang) * rr + 0.05 * bb), 0.52 - 1.55 * bb, sin(ang) * rr * 0.84);
  float ph = s > 0.0 ? ang : PI - ang;
  return mix(oval(ph, 0.3), p, smoothstep(0.0, 0.34, b));
}
// the girdle's middle line, and the direction across it
void girdle(float s, out vec3 c, out vec3 w) {
  float t = uSway;
  float e = abs(s);
  c = vec3(2.7 * s - 0.42 * sin(s * 5.2 - t * 0.2) * e,
           0.85 * sin(s * 3.9 - t * 0.34) * (0.45 + 0.55 * e) + 0.22 * sin(s * 6.7 + t * 0.27) * e,
           0.8 * sin(s * 3.1 + 0.8 - t * 0.29) + 0.25 * sin(s * 5.6 + t * 0.23));
  float an = 0.95 * sin(s * 3.4 - t * 0.31 + 1.0) + 0.45 * sin(s * 1.3 + t * 0.17);
  w = vec3(0.34 * sin(s * 3.3 + t * 0.2) , cos(an), sin(an));
}
`;
const GIRDLE_AT = `
vec3 girdleAt(float s, float t) {
  vec3 c, w;
  girdle(s, c, w);
  float e = abs(s);
  float hw = 0.5 * pow(max(1.0 - pow(e, 2.6), 0.0), 0.7);
  float bump = trail(0.10, e * uSpan).x;
  c.y += 0.17 * bump * smoothstep(0.0, 0.2, e) * uSwell;
  return c + w * hw * t;
}
`;

const SKIN_VERT = VERT_HEAD + SHAPE + TRAIL_GLSL + `
uniform float uSwell;
` + GIRDLE_AT + `
uniform mat4 uVM, uP;
uniform int uPart; // 0 body, 1 lobe +, 2 lobe -, 3 pharynx, 4 girdle
uniform ivec2 uGrid;
centroid out vec3 vPos;
centroid out vec3 vNor;
centroid out vec2 vQ;
vec3 at(vec2 q) {
  if (uPart == 0) return oval(q.x * 2.0 * PI, q.y);
  if (uPart == 4) return girdleAt(q.x * 2.0 - 1.0, q.y * 2.0 - 1.0);
  if (uPart == 3) {
    float ph = q.x * 2.0 * PI, v = q.y;
    float top = uForm == 1 ? 0.62 : uForm == 2 ? 0.55 : 0.34, bot = uForm == 1 ? -1.2 : uForm == 2 ? -0.44 : -0.985;
    float r = uForm == 1 ? 0.42 : uForm == 2 ? 0.2 : 0.25;
    r *= pow(max(sin(PI * (0.06 + 0.8 * v)), 0.0), 0.8) * (1.0 + 0.1 * sin(v * 9.0 - uSway * 1.1));
    return vec3(cos(ph) * r * 0.42, mix(top, bot, v), sin(ph) * r);
  }
  return lobe(q.x * 2.0 - 1.0, q.y, uPart == 1 ? 1.0 : -1.0);
}
void main() {
  int cell = gl_VertexID / 6, k = gl_VertexID % 6;
  vec2 q = vec2(float(cell % uGrid.x), float(cell / uGrid.x)) + vec2(k == 1 || k == 2 || k == 4 ? 1.0 : 0.0, k == 2 || k == 4 || k == 5 ? 1.0 : 0.0);
  q /= vec2(uGrid);
  vec2 e = vec2(0.004, 0.0);
  vec2 qq = vec2(q.x, clamp(q.y, 0.006, 0.994));
  vec3 p = vec3(0.0), dx = vec3(0.0), dy = vec3(0.0);
  for (int i = 0; i < 5 + uZero_; i++) {
    vec3 a = at(i == 0 ? q : qq + (i < 3 ? e.xy : e.yx) * (i % 2 == 1 ? 1.0 : -1.0));
    float s = i % 2 == 1 ? 1.0 : -1.0;
    if (i == 0) p = a; else if (i < 3) dx += a * s; else dy += a * s;
  }
  vec3 n = cross(dy, dx);
  vNor = mat3(uVM) * (n / max(length(n), 1e-7));
  vec4 vp = uVM * vec4(p, 1.0);
  vPos = vp.xyz;
  vQ = q;
  gl_Position = uP * vp;
}`;

const COLOR = `
uniform vec3 uGlass, uA, uB;
uniform float uIris;
// thin-film colour: soft spectral tints laid over the palette, never the full rainbow
vec3 irid(float x) {
  vec3 base = mix(uA, uB, 0.5 - 0.5 * cos(6.28318 * x));
  vec3 tint = 0.5 + 0.5 * cos(6.28318 * (x * 1.5 + vec3(0.02, 0.36, 0.68)));
  float l = dot(base, vec3(0.25, 0.65, 0.1));
  return mix(base, mix(base * (0.45 + 1.05 * tint), vec3(l) * (0.2 + 1.35 * tint), 0.72), uIris);
}
`;

const SKIN_FRAG = FRAG_HEAD + WATER + COLOR + TRAIL_GLSL + `
uniform sampler2D uRow;
uniform int uPart, uForm, uRefract;
uniform float uSpan, uFade, uGlow;
uniform vec2 uRes;
centroid in vec3 vPos;
centroid in vec3 vNor;
centroid in vec2 vQ;
void main() {
  vec3 V = normalize(-vPos);
  vec3 N = vNor / max(length(vNor), 1e-5);
  float f = clamp(dot(N, V), -1.0, 1.0);
  if (f < 0.0) { N = -N; f = -f; }
  vec2 uv = gl_FragCoord.xy / uRes;
  if (uRefract == 1) {
    // the body bends the water behind it like a drop of glass
    float a = smoothstep(0.02, 0.3, f) * 0.9 * uFade;
    vec2 off = N.xy * (0.12 + 0.3 * (1.0 - f));
    fragColor = vec4(water(uv - off) * (0.66 + 0.3 * f) * a, a);
    return;
  }
  float edge = pow(1.0 - f, 4.0);
  float haze = pow(1.0 - f, 1.4);
  vec3 L = normalize(vec3(-0.35, 0.85, 0.4));
  float lit = 0.5 + 0.5 * dot(N, L);
  vec3 H = normalize(L + V);
  float gl1 = pow(max(dot(N, H), 0.0), 900.0) * 0.75;
  float gl2 = pow(max(dot(N, normalize(vec3(0.55, -0.25, 0.7) + V)), 0.0), 60.0);
  vec3 col = uGlass * (edge * (0.07 + 0.85 * lit * lit * lit) + haze * 0.02 * (0.2 + lit));
  if (uPart == 4) {
    // the girdle: silk with the whole spectrum running outward along it
    float s = abs(vQ.x * 2.0 - 1.0), t = vQ.y;
    vec2 m = trail(0.02 + 0.94 * t, s * uSpan);
    float fw = fwidth(t) * 44.0;
    float thread = 0.5 + 0.5 * cos(6.28318 * t * 44.0);
    thread = mix(thread * thread, 0.42, smoothstep(0.25, 0.6, fw));
    float ends = smoothstep(1.0, 0.86, s);
    float side = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.95, t);
    float p = m.x * m.x * 0.5 + m.y * m.y * 1.3;
    vec3 c = irid(0.1 + t * 0.62 + s * 0.25 + 0.2 * (1.0 - f));
    float rim = exp(-t * 34.0) + exp(-(1.0 - t) * 34.0);
    col *= 0.7;
    col += c * p * (0.12 + 0.95 * thread) * side * ends * uGlow * (2.3 + 1.0 * (1.0 - f));
    col += mix(uGlass, irid(0.3 + s * 0.8 + t * 0.4 + 0.5 * f), 0.6) * (0.06 + 0.13 * haze) * (0.35 + 0.65 * thread) * ends;
    col += uGlass * rim * 0.16 * ends;
    fragColor = vec4(col * uFade, 0.0);
    return;
  }
  col += uGlass * (gl1 * 0.8 + gl2 * 0.03);
  if (uPart == 0) {
    // light from the nearest row soaks into the jelly around it
    float x = vQ.x * 8.0;
    float row = floor(x);
    float d = (x - row - 0.5);
    float v = vQ.y;
    float s0 = 0.09, s1 = uForm == 1 ? 0.93 : 0.8;
    float along = clamp((v - s0) / (s1 - s0), 0.0, 1.0);
    // blurred along the row: jelly scatters
    float p = 0.0;
    for (int i = 0; i < 6 + uZero_; i++) {
      float o = (float(i) - 2.5) * 0.034 + along;
      vec2 m = textureLod(uRow, vec2((row + 0.5) / 8.0, (uTrailHead.x - 1.0 - max(o, 0.0) * uSpan * 60.0) / uTrailHead.y), 0.0).rg;
      p += (0.3 * m.x * m.x * m.x + m.y * m.y) * (1.0 - 0.13 * abs(float(i) - 2.5)) * 0.2;
    }
    float win = smoothstep(s0 - 0.06, s0 + 0.08, v) * smoothstep(s1 + 0.12, s1 - 0.08, v);
    float soak = (exp(-d * d * 90.0) + 0.35 * exp(-d * d * 22.0)) * win * (0.25 + 0.75 * f);
    col += irid(0.12 + row / 8.0 * 0.55 + v * 0.3) * p * soak * 0.34 * uGlow;
    // the canal under each row, and its fine side branches in the melon jelly
    float w = fwidth(x) + 0.03;
    col += uGlass * exp(-d * d / (w * w)) * win * 0.07;
    if (uForm == 1) {
      float n1 = vnoise(vec2(d * 7.0 + row * 7.0, v * 26.0 - abs(d) * 9.0));
      float ve = smoothstep(0.80, 0.98, 1.0 - abs(2.0 * n1 - 1.0));
      col += mix(uGlass, uA, 0.5) * ve * 0.06 * win * (0.3 + f) * smoothstep(0.5, 0.25, abs(d)) * (0.5 + 3.0 * p);
      col += uGlass * exp(-(1.0 - v) * 60.0) * 0.18;
    }
  } else if (uPart == 3) {
    float fold = 0.6 + 0.4 * sin(vQ.x * 6.28318 * 7.0 + vQ.y * 3.0);
    col = mix(uGlass, uB, 0.6) * 0.042 * f * f * smoothstep(0.0, 0.8, f) * (0.35 + 0.65 * fold) * smoothstep(0.0, 0.3, vQ.y) * smoothstep(1.0, 0.7, vQ.y);
  } else {
    // lobes: thin sheets, brightest along their free edge, with a muscle lattice
    float a = vQ.x * 2.0 - 1.0, b = vQ.y;
    float rim = exp(-(1.0 - b) * 26.0) + exp(-(1.0 - abs(a)) * 22.0) * smoothstep(0.1, 0.4, b);
    float lat = 0.5 + 0.25 * sin(a * 60.0 + b * 26.0) + 0.25 * sin(a * 60.0 - b * 26.0);
    lat = mix(lat, 0.5, smoothstep(0.6, 1.6, fwidth(a) * 60.0));
    col *= 0.8 * smoothstep(0.02, 0.3, b);
    col += uGlass * (rim * 0.3 + 0.022 * lat * smoothstep(0.1, 0.5, b));
  }
  fragColor = vec4(col * uFade, 0.0);
}`;

// the combs: small curved plates of cilia, beating in a wave that runs down the row
const PLATE_VERT = VERT_HEAD + SHAPE + TRAIL_GLSL + `
uniform float uSwell;
` + GIRDLE_AT + `
uniform sampler2D uRow;
uniform mat4 uVM, uP;
uniform int uPer;
uniform float uBeat, uWide;
centroid out vec3 vPos;
centroid out vec3 vDir;
centroid out vec2 vQ;
centroid out vec4 vL; // light, row, along, facing
const float PH = PI / 4.0;
vec3 rowAt(int row, float u, float side) {
  float r = float(row);
  if (uForm == 3) {
    float s = (row % 2 == 0 ? 1.0 : -1.0) * (0.02 + 0.95 * u);
    return girdleAt(s, row < 4 ? -1.0 : 1.0);
  }
  float ph = (r + 0.5) * PH + side;
  if (uForm == 2) {
    float cx = cos((r + 0.5) * PH);
    if (abs(cx) > 0.7) { // the four long rows run on over the lobes
      float s = cx > 0.0 ? 1.0 : -1.0;
      float ang = s > 0.0 ? (r < 4.0 ? ph : ph - 2.0 * PI) : PI - ph;
      float k = clamp((u - 0.2) / 0.8, 0.0, 1.0);
      if (u > 0.2) return lobe(ang / LOBE * (1.0 + 0.5 * k), k * 0.86, s);
      return oval(ph, mix(0.1, 0.3, u / 0.2));
    }
    return oval(ph, mix(0.1, 0.8, u));
  }
  return oval(ph, uForm == 1 ? mix(0.09, 0.93, u) : mix(0.09, 0.8, u));
}
void main() {
  int row = gl_InstanceID / uPer, j = gl_InstanceID % uPer;
  int cell = gl_VertexID / 6, k = gl_VertexID % 6;
  vec2 q = vec2(float(cell % 6), float(cell / 6)) + vec2(k == 1 || k == 2 || k == 4 ? 1.0 : 0.0, k == 2 || k == 4 || k == 5 ? 1.0 : 0.0);
  q /= vec2(6.0, 4.0);
  float x = q.x * 2.0 - 1.0, u = (float(j) + 0.5) / float(uPer);
  float e = 0.006;
  vec3 p = vec3(0.0), T = vec3(0.0), B = vec3(0.0), N;
  for (int i = 0; i < 5 + uZero_; i++) {
    float s = i % 2 == 1 ? 1.0 : -1.0;
    vec3 a = rowAt(row, i == 1 ? min(u + e, 1.0) : i == 2 ? max(u - e, 0.0) : u, i > 2 ? 0.02 * s : 0.0);
    if (i == 0) p = a; else if (i < 3) T += a * s; else B += a * s;
  }
  T = dirOf(T);
  if (uForm == 3) {
    float s = (row % 2 == 0 ? 1.0 : -1.0) * (0.02 + 0.95 * u);
    vec3 mid = girdleAt(s, 0.0);
    vec3 W = dirOf(p - mid);
    vec3 F = dirOf(cross(T, W));
    float lane = (row / 2) % 2 == 0 ? 1.0 : -1.0;
    N = dirOf(W * 0.75 + F * lane * 0.65);
    p += F * lane * 0.016;
    B = dirOf(cross(N, T));
  } else {
    B = dirOf(B - T * dot(B, T));
    N = dirOf(cross(B, T));
    if (dot(N, vec3(p.x, 0.0, p.z)) < 0.0) N = -N;
  }
  vec2 m = textureLod(uRow, vec2((float(row) + 0.5) / 8.0, fract((uTrailHead.x - 1.0 - u * uSpan * 60.0) / uTrailHead.y)), 0.0).rg;
  float light = 0.3 * m.x * m.x * m.x + m.y * m.y;
  float taper = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.8, u);
  float wave = sin(6.28318 * (u * (uForm == 3 ? 9.0 : 5.0)) - uBeat + float(row) * 0.7);
  float beat = 0.62 + 0.42 * wave + 0.25 * light;
  float len = (uForm == 3 ? 0.05 : 0.066) * (0.55 + 0.45 * taper) * (1.0 + 0.45 * min(light, 1.0));
  float wid = (uForm == 3 ? 0.032 : uForm == 2 ? 0.04 : 0.058) * (0.35 + 0.65 * taper) * (1.0 + 0.25 * min(light, 1.0)) * uWide;
  // the plate leans off the body and curls back at its tip
  float an = beat - q.y * 0.55;
  vec3 dir = T * cos(an) + N * sin(an);
  p += N * 0.004 + B * x * wid * (1.0 - 0.12 * q.y) + dir * q.y * len - T * len * 0.25 * x * x;
  vec4 vp = uVM * vec4(p, 1.0);
  vPos = vp.xyz;
  vDir = mat3(uVM) * dir;
  vec3 n = mat3(uVM) * N;
  vQ = vec2(x, q.y);
  vL = vec4(light, float(row), u, dot(n, normalize(-vp.xyz)));
  gl_Position = uP * vp;
}`;
const PLATE_FRAG = FRAG_HEAD + COLOR + `
uniform float uFade, uGlow, uBeat;
centroid in vec3 vPos;
centroid in vec3 vDir;
centroid in vec2 vQ;
centroid in vec4 vL;
void main() {
  vec3 V = normalize(-vPos), D = vDir / max(length(vDir), 1e-5);
  // a grating: colour follows the angle between the light, the plate and the eye
  float g = dot(D, V) * 0.55 + dot(D, normalize(vec3(-0.35, 0.85, 0.4))) * 0.4;
  vec3 c = irid(0.15 + g * 0.6 + vL.z * 0.45 + vL.y * 0.07);
  float x = vQ.x * 9.0;
  float fw = fwidth(x);
  float cil = 0.5 + 0.5 * cos(6.28318 * x);
  cil = mix(0.35 + 0.65 * cil, 0.67, smoothstep(0.3, 0.8, fw));
  float side = 1.0 - smoothstep(0.7, 1.0, abs(vQ.x));
  float body = side * smoothstep(0.0, 0.12, vQ.y) * (1.0 - smoothstep(0.35, 1.0, vQ.y) * 0.9);
  float front = mix(0.3, 1.0, smoothstep(-0.25, 0.25, vL.w));
  float hot = clamp(vL.x - 0.75, 0.0, 1.0);
  c = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))) + uGlass * 0.4, hot * 0.2);
  float glint = pow(max(1.0 - abs(dot(D, V)), 0.0), 3.0);
  vec3 lit = uGlass * (0.02 + 0.045 * glint) + c * (0.008 + max(vL.x, 0.0) * uGlow * 2.4);
  fragColor = vec4(lit * body * cil * front * uFade, 0.0);
}`;

const THREAD_FRAG = RIBBON_FRAG_HEAD + `
uniform float uPx;
uniform vec3 uCol, uCol2;
void main() {
  float x = clamp(abs(vData.x), 0.0, 1.6);
  float cov = ribbonCoverage(uPx);
  float core = 0.55 + 0.45 * sqrt(max(1.0 - min(x * x, 1.0), 0.0));
  fragColor = vec4(mix(uCol, uCol2, clamp(vData.z - 0.5, 0.0, 1.0)) * vData.z * cov * core, 0.0);
}`;

const SNOW_VERT = VERT_HEAD + `
uniform float uAspect, uTime, uYaw, uPx;
out vec3 vS;
float h(float n) { return fract(sin(n * 91.345) * 47453.5453); }
void main() {
  float id = float(gl_InstanceID);
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  float z = h(id + 0.3), z2 = z * z;
  vec2 p = vec2(h(id * 1.7 + 2.0) + uYaw * (0.03 + 0.09 * z2) + 0.02 * sin(uTime * 0.13 + id), h(id * 2.3 + 5.0) - uTime * (0.0022 + 0.006 * z2) + 0.012 * sin(uTime * 0.1 + id * 2.0));
  p = fract(p) * 1.2 - 0.1;
  float r = max(mix(0.0011, 0.0075, z2 * z2), uPx * 0.9);
  vS = vec3(c, (0.05 + 0.2 * h(id * 3.1)) * mix(1.0, 0.16, z2) * smoothstep(-0.1, 0.02, p.y) * smoothstep(1.1, 0.95, p.y));
  gl_Position = vec4((p.x + c.x * r / uAspect) * 2.0 - 1.0, (p.y + c.y * r) * 2.0 - 1.0, 0.0, 1.0);
}`;
const SNOW_FRAG = FRAG_HEAD + `
uniform vec3 uGlass, uWater;
in vec3 vS;
void main() {
  float r = length(vS.xy);
  fragColor = vec4(mix(uGlass, uWater, 0.4) * vS.z * smoothstep(1.0, 0.35, r), 0.0);
}`;
const BACK_FRAG = PRELUDE + WATER + `void main() { fragColor = vec4(water(vUv), 1.0); }`;
// bright light rolls off without losing its colour
const COPY = PRELUDE + `uniform sampler2D uSrc;
void main() {
  vec3 c = texture(uSrc, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  float t = m < 0.3 ? m : 0.3 + 0.62 * (1.0 - exp(-(m - 0.3) / 0.62));
  c *= t / max(m, 1e-4);
  fragColor = vec4(c, 1.0);
}`;

const palettes: Palette[] = [
  // deep water, lit water, glass, comb light 1, comb light 2
  { id: 'abyss', name: 'Abyss', colors: ['#010410', '#0a3d66', '#a8dcec', '#7ad6ff', '#ffb4d2'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#04040c', '#241d4a', '#cbbcf0', '#8f8cff', '#ffc4b4'], dark: true },
  { id: 'kelp', name: 'Kelp', colors: ['#010605', '#0b362f', '#bfeed8', '#5fe8b0', '#86c8ff'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#080408', '#3a182f', '#ffc6cf', '#ff8f86', '#c9a8ff'], dark: true },
  { id: 'amber', name: 'Amber', colors: ['#070403', '#3a1e0c', '#ffdcb0', '#ffa45c', '#ffd0dc'], dark: true },
  { id: 'moon', name: 'Moonlight', colors: ['#030507', '#1f2833', '#dfe6ec', '#a9c8ea', '#e6c4dc'], dark: true },
];

const FORMS = ['Gooseberry', 'Melon', 'Lobed', 'Girdle'];
type Body = { form: number; pos: V3; size: number; yaw: number; lean: number; fade: number; seed: number };

class CombJelly implements ArtworkInstance {
  private gl: GL;
  private back: Program; private skin: Program; private plate: Program; private thread: Program; private snow: Program; private copy: Program;
  private smooth: SmoothTarget | null = null;
  private hear = new Hear(0.2, 0.17); // short: the length of a flash is drawn in space, as a tail behind it
  private rows = new Hear(); // eight pitch ranges, each spread over eight columns so rows never blend
  private trail: Trail; private rowTrail: Trail;
  private rowPeak = new Float32Array(8).fill(0.4);
  private ribbon: Ribbon;
  private pal = palettes[0];
  private yaw = 0.35; private beat = 0; private sway = 0; private lastTravel = 0;
  private tines = new Float32Array(64);
  private low = new Float32Array(256); private lowAt = 0;
  private px = 1 / 1000;
  private pts: number[] = [];
  constructor(private ctx: ArtContext) {
    const gl = (this.gl = ctx.gl);
    this.back = ctx.program('comb.back', BACK_FRAG);
    this.skin = ctx.program('comb.skin', SKIN_FRAG, SKIN_VERT);
    this.plate = ctx.program('comb.plate', PLATE_FRAG, PLATE_VERT);
    this.thread = ctx.program('comb.thread', THREAD_FRAG, RIBBON_VERT);
    this.snow = ctx.program('comb.snow', SNOW_FRAG, SNOW_VERT);
    this.copy = ctx.program('comb.copy', COPY);
    this.trail = new Trail(gl, 512); this.rowTrail = new Trail(gl, 512);
    this.ribbon = new Ribbon(gl, 24000);
  }
  resize(w: number, h: number) {
    if (this.smooth && this.smooth.w === w && this.smooth.h === h) return;
    this.smooth?.dispose();
    this.smooth = new SmoothTarget(this.gl, w, h, this.ctx.caps.floatRT, this.ctx.tier >= 1 ? 4 : 2);
    this.px = 1 / h;
  }
  setPalette(p: Palette) { this.pal = p; }

  private listen(f: Frame) {
    const h = this.hear, R = this.rows, flow = 0.35 + 1.1 * (f.params.flow ?? 0.5);
    h.update(f);
    for (let r = 0; r < 8; r++) {
      let s = 0, hi = 0;
      for (let k = r * 8; k < r * 8 + 8; k++) { s = Math.max(s, h.spec[k]); hi = Math.max(hi, h.hit[k]); }
      this.rowPeak[r] = Math.max(0.32, env(this.rowPeak[r], s, f.realDt, 0.3, 6));
      const g = 0.45 + 0.55 / this.rowPeak[r];
      for (let k = r * 8; k < r * 8 + 8; k++) { R.spec[k] = Math.min(1, s * g); R.hit[k] = Math.min(1, hi * g); }
    }
    // the light's own distance: it runs faster when the music is lively, and never jumps
    const step = (h.travel - this.lastTravel) * flow; this.lastTravel = h.travel;
    this.trail.push(h, step); this.rowTrail.push(R, step);
    this.beat += step * 5.2; this.sway += f.dt * (0.75 + 0.5 * h.energy) * f.motion;
    this.yaw += f.dt * 0.13 * f.motion * (f.params.turn ?? 0.5) * 2;
    for (let k = 0; k < 64; k++) this.tines[k] = env(this.tines[k], h.spec[k], f.realDt, 0.07, 0.55);
    this.lowAt += Math.min(f.realDt, 0.1) * 40;
    this.low[Math.floor(this.lowAt) & 255] = h.low;
  }
  private lowAgo(s: number) {
    const p = this.lowAt - s * 40, i = Math.floor(p), t = p - i;
    return this.low[(i - 1) & 255] * (1 - t) + this.low[i & 255] * t;
  }

  render(f: Frame, out: Target) {
    const gl = this.gl, S = this.smooth!; if (!S) return;
    this.listen(f);
    const form = Math.round(f.params.form ?? 0), group = Math.round(f.params.group ?? 0);
    const c = this.pal.colors.map(lin), [deep, water, glass, ca, cb] = c;
    const close = Math.round(f.params.close ?? 0), zoom = (0.6 + 0.8 * (f.params.zoom ?? 0.5)) * (close ? 3.3 : 1), fov = 0.62;
    // room the animal needs (half height, half width)
    const tall = f.aspect < 0.85; // a phone held upright: the group stacks, the girdle hangs
    const need = group ? (tall ? [3.1, 1.3] : [2.05, 2.1]) : form === 3 && tall ? [3.3, 1.5] : form === 3 ? [1.75, 3.35] : form === 0 ? [1.84, 1.5] : [1.55, 1.2];
    const T = Math.tan(fov / 2), dist = Math.max(need[0] / T, need[1] / (T * f.aspect)) / zoom;
    const pitch = Math.max(-1.2, Math.min(1.2, 0.02 + 0.8 * ((f.params.tilt ?? 0.5) - 0.5) + f.orbit.pitch));
    const P = perspective(fov, f.aspect, 0.05, 60), look: V3 = close ? [0.12, 0.72, 0.6] : [0, 0, 0], view = lookAt(orbitEye(look, dist, 0, pitch), look);
    const yaw = this.yaw + f.orbit.yaw, bob = Math.sin(this.sway * 0.36) * 0.05;
    const bodies: Body[] = [];
    if (!group) bodies.push({ form, pos: [form === 0 ? 0 : 0, (form === 0 ? 0.66 : form === 2 ? 0.08 : 0) + bob, 0], size: 1, yaw: form === 3 ? 0.26 * Math.sin(yaw * 0.8) + f.orbit.yaw : yaw, lean: form === 3 ? (tall ? 1.15 : 0.12) : close ? 0.5 : 0.16 + 0.05 * Math.sin(this.sway * 0.23), fade: 1, seed: 0 });
    else {
      const spots: [number, number, number, number, number][] = [[-0.95, 0.75, 0.7, 0.74, 0], [1.35, 0.1, -1.4, 0.72, 1], [0.35, -0.95, -0.4, 0.5, 0], [-2.1, -0.75, -2.8, 0.7, 0], [2.6, 1.45, -4.2, 0.72, 0], [0.3, 1.9, -5.2, 0.7, 1]];
      const narrow = tall ? 0.52 : Math.min(1, f.aspect / 1.35), high = tall ? 1.55 : 1;
      spots.forEach(([x, y, z, s, fm], i) => bodies.push({ form: fm, pos: [x * narrow, y * high + 0.1 * Math.sin(this.sway * 0.3 + i * 2), z], size: s, yaw: yaw * (i % 2 ? -0.8 : 1) + i * 1.3, lean: 0.25 * Math.sin(i * 2.4 + 1), fade: 1 / (1 + Math.max(0, -z) * 0.32), seed: i }));
    }

    S.begin(...(deep as V3), 1);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    this.back.use().f('uAspect', f.aspect).f('uTime', f.time).v3('uDeep', deep).v3('uWater', water);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    blendAdd(gl);
    this.snow.use().f('uAspect', f.aspect).f('uTime', f.time).f('uYaw', yaw).f('uPx', this.px).v3('uGlass', glass).v3('uWater', water);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.ctx.preview ? 50 : 130);

    const span = 1.25, glow = 0.35 + 1.3 * (f.params.glow ?? 0.5), iris = f.params.iris ?? 0.5, detail = f.shared.detail;
    for (const b of bodies.sort((p, q) => p.pos[2] - q.pos[2])) {
      const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw), cl = Math.cos(b.lean), sl = Math.sin(b.lean), s = b.size;
      const M: M4 = new Float32Array([cy * cl * s, cy * sl * s, -sy * s, 0, -sl * s, cl * s, 0, 0, sy * cl * s, sy * sl * s, cy * s, 0, ...b.pos, 1]);
      const VM = mul(view, M), sw = this.sway + b.seed * 9;
      const base = (p: Program) => {
        p.use().f('uAspect', f.aspect).f('uTime', f.time).v3('uDeep', deep).v3('uWater', water).v3('uGlass', glass).v3('uA', ca).v3('uB', cb)
          .f('uIris', iris).f('uSway', sw).f('uSpan', span).f('uFade', b.fade).f('uGlow', glow).f('uRes', S.w, S.h).f('uSwell', f.params.swell ?? 1)
          .i('uForm', b.form).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).tex('uRow', this.rowTrail.tex);
        setM4(gl, p.loc('uVM'), VM); setM4(gl, p.loc('uP'), P);
        return p;
      };
      const sk = base(this.skin), fine = this.ctx.preview || group ? 0.6 : 1;
      const part = (n: number, gx: number, gy: number) => { sk.i('uPart', n); const l = sk.loc('uGrid'); if (l) gl.uniform2i(l, gx, gy); gl.drawArrays(gl.TRIANGLES, 0, gx * gy * 6); };
      const gx = Math.round(112 * fine), gy = Math.round(56 * fine);
      if (b.form === 3) { sk.i('uRefract', 0); part(4, Math.round(260 * fine), 14); }
      else {
        gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CW);
        blendPremul(gl); sk.i('uRefract', 1); part(0, gx, gy);
        gl.disable(gl.CULL_FACE); gl.frontFace(gl.CCW); blendAdd(gl); sk.i('uRefract', 0);
        part(0, gx, gy); if (b.form !== 1) part(3, 40, 30);
        if (b.form === 2) { part(1, 56, 36); part(2, 56, 36); }
      }
      const per = Math.round((b.form === 3 ? 120 : b.form === 0 ? 58 : 70) * (0.75 + 0.35 * detail));
      base(this.plate).i('uPer', per).f('uBeat', this.beat).f('uWide', 0.6 + 0.8 * (f.params.combs ?? 0.5));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 144, 8 * per);
      if (b.form === 0 && !close) this.tentacles(f, mul(P, VM), b, glass, ca, cb);
    }
    blendOff(gl);
    S.end();
    this.copy.use().tex('uSrc', S.tex); blit(gl, out);
  }

  /** Two long tentacles; each carries a comb of fine threads whose lengths are the spectrum (low near the body). */
  private tentacles(f: Frame, VP: M4, b: Body, glass: number[], ca: number[], cb: number[]) {
    const gl = this.gl, R = this.ribbon, len = 0.4 + 1.2 * (f.params.reach ?? 0.5), t = this.sway + b.seed * 7, A = f.aspect;
    const proj = (x: number, y: number, z: number): [number, number, number] => {
      const w = Math.max(0.05, VP[3] * x + VP[7] * y + VP[11] * z + VP[15]);
      return [((VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) / w * 0.5 + 0.5) * A, (VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) / w * 0.5 + 0.5, w];
    };
    const at = (side: number, s: number): V3 => {
      // out of the sheath, a small arch, then a long fall with slow swells passing down it
      const out = 1 - Math.exp(-s * 7), k = s * s;
      const low = this.lowAgo(s * 1.5) * 0.13 * Math.min(1, s * 4);
      const x = 0.5 + 0.46 * out + 0.3 * Math.sin(s * 5.6 - t * 0.55 + side) * s + 0.3 * k + low;
      const y = 0.42 + 0.17 * Math.sin(Math.min(s * 9, Math.PI)) - 2.8 * len * Math.pow(s, 1.25) * (1 - 0.1 * s);
      const z = 0.3 * Math.sin(s * 4.1 - t * 0.43 + side * 1.7) * s + 0.1 * Math.sin(s * 9 - t * 0.7) * s;
      return [side * x, y, z];
    };
    const N = 90, T = this.ctx.preview ? 46 : 92, J = 9;
    const px = this.px, pts = this.pts, foc = 1 / Math.tan(0.31) * 0.5 * b.size;
    this.thread.use().f('uAspect', A).f('uPx', px);
    blendAdd(gl);
    // main strands
    R.reset();
    for (const side of [-1, 1]) {
      pts.length = 0;
      for (let i = 0; i <= N; i++) {
        const s = i / N, [x, y, w] = proj(...at(side, s)), hw = 0.0105 * (1 - 0.72 * s) * foc / w;
        pts.push(x, y, Math.max(hw, px * 0.55), (0.34 + 0.3 * this.lowAgo(s * 1.5)) * Math.min(1, s * 12 + 0.1) * (1 - s * s * 0.95) * b.fade);
      }
      R.line(pts, px);
    }
    this.thread.v3('uCol', glass).v3('uCol2', ca); R.draw();
    // the fine threads
    R.reset();
    for (const side of [-1, 1]) for (let i = 0; i < T; i++) {
      const s = 0.09 + 0.89 * (i + 0.5) / T, p = at(side, s), e = 1 - s, k = Math.min(63, Math.floor((i / T) * 62));
      const v = this.tines[k], ring = this.hear.hit[k];
      const L = (0.1 + 0.62 * v) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.12 + s))) * (0.55 + 0.9 * (f.params.reach ?? 0.5));
      const lag = Math.sin(t * 0.8 - s * 9 + side), vary = 0.8 + 0.4 * Math.abs(Math.sin(i * 12.9898) * 43.7 % 1);
      pts.length = 0;
      for (let j = 0; j <= J; j++) {
        const q = j / J, d = L * vary * q;
        const [x, y, w] = proj(p[0] + side * d * (0.72 - 0.5 * q + 0.12 * lag * q), p[1] - d * (0.25 + 0.75 * q), p[2] + d * 0.35 * Math.sin(i * 2.4 + t * 0.3));
        const a = (0.09 + 0.26 * v + 0.75 * ring) * (1 - q * 0.85) * Math.min(1, e * 6 + 0.2) * b.fade;
        pts.push(x, y, Math.max(0.0036 * foc / w, px * 0.45), a);
      }
      R.line(pts, px);
    }
    this.thread.v3('uCol', ca.map((v, i) => v * 0.6 + glass[i] * 0.4)).v3('uCol2', cb); R.draw();
  }
  dispose() {
    this.smooth?.dispose(); this.trail.dispose(); this.rowTrail.dispose(); this.ribbon.dispose();
    for (const p of [this.back, this.skin, this.plate, this.thread, this.snow, this.copy]) p.dispose();
  }
}

export const comb: ArtworkDef = {
  id: 'comb',
  name: 'Comb Jelly',
  collection: 'Living Light',
  blurb: 'A glass-clear jelly with eight rows of beating combs. Each row is a range of pitch, and every note runs down it as light.',
  palettes,
  roles: ['Deep water', 'Lit water', 'Glass', 'Comb light', 'Second light'],
  tint: 3,
  controls: [
    { id: 'form', label: 'Form', hint: 'Which animal', min: 0, max: 3, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'close', label: 'Close', hint: 'Close enough to see every comb', min: 0, max: 1, step: 1, default: 0, hidden: true },
    { id: 'group', label: 'Group', hint: 'One animal or several', min: 0, max: 1, step: 1, default: 0, hidden: true },
    { id: 'flow', label: 'Flow', hint: 'How fast light runs along the rows', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'glow', label: 'Glow', hint: 'How brightly the notes light the combs', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'iris', label: 'Iridescence', hint: 'From one calm color to soft spectral tints', min: 0, max: 1, step: 0.01, default: 0.65 },
    { id: 'combs', label: 'Combs', hint: 'How wide the comb rows are', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'reach', label: 'Tentacles', hint: 'How far the tentacles reach', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => Math.round(p.form) === 0 || Math.round(p.group) === 1 },
    { id: 'zoom', label: 'Zoom', hint: 'How close you are', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look from below or from above', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'turn', label: 'Turn', hint: 'How fast it turns', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1.1 },
  ambientFps: 30,
  create: (ctx) => new CombJelly(ctx),
  draggable: true,
  drift: 0.35,
  variants: [
    { name: 'Sea Gooseberry', params: { form: 0 }, palette: 'abyss' },
    { name: 'Venus Girdle', params: { form: 3 }, palette: 'dusk' },
    { name: 'Close Up', params: { form: 0, close: 1 }, palette: 'moon' },
    { name: 'Drift', params: { form: 0, group: 1 }, palette: 'abyss' },
    { name: 'Melon Jelly', params: { form: 1 }, palette: 'rose' },
    { name: 'Sea Walnut', params: { form: 2 }, palette: 'kelp' },
  ],
};
