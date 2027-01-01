// Spectrum: the classic analyzer, made with care, in a dozen forms. The scale
// follows the music's own running peak, so quiet and loud tracks both fill it,
// and every bar has a peak that floats and falls slowly after a loud moment.
//
// Flat styles are one small program each (HEAD + a body). The 3D ones (Skyline,
// Columns, Ring) are instanced solids with rounded edges, lit, on a glossy floor,
// drawn into a multisampled target.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env, SPEC_N, WAVE_N } from '../audio/features';
import { Mesh, SmoothTarget, lookAt, mul, orbitEye, perspective, setM4, type V3 } from './lib/solid';

const STYLES = ['Glass', 'Dots', 'Mirror', 'Radial', 'Skyline', 'Columns', 'Ring', 'Arcs', 'Silk', 'Spiral', 'Halftone'];
const HIST = 64, HIST_STEP = 0.05;   // rows of history, and the seconds between them

const BACK_GLSL = `
uniform vec3 uBg, uLo, uMid, uHi, uCap;
uniform float uAspect, uDark;
// the room: a soft light behind the middle
vec3 room(vec2 uv) {
  float d = length((vec2(uv.x * uAspect, uv.y) - vec2(uAspect * 0.5, 0.47)) * vec2(0.7, 1.0));
  return uBg * (uDark > 0.5 ? 0.85 + 0.35 * smoothstep(0.95, 0.0, d) : 1.0 - 0.07 * smoothstep(0.25, 1.1, d));
}
vec3 ramp(float h) { h = clamp(h, 0.0, 1.0); return h < 0.5 ? mix(uLo, uMid, h * 2.0) : mix(uMid, uHi, h * 2.0 - 1.0); }
`;
const HEAD = PRELUDE + BACK_GLSL + `
uniform float uBars, uTurn;
uniform vec4 uField;              // left, right, floor and height of the field
uniform float uV[64], uPk[64];    // one level and one peak per bar
#define PI 3.14159265
float val(float i) { return uV[int(clamp(i, 0.0, uBars - 1.0))]; }
float top(float i) { return uPk[int(clamp(i, 0.0, uBars - 1.0))]; }
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float cover(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }
// light around a shape: added in the dark, a faint stain on paper
vec3 halo(vec3 col, vec3 c, float k) { return uDark > 0.5 ? col + c * k : mix(col, c, min(k * 0.5, 1.0)); }
`;

// Rounded tubes of glass, lit from inside, over a glossy floor
const GLASS = HEAD + `
// the row of tubes at a point above the floor: color and cover, with the glow kept apart
vec4 tubes(vec2 p, float aa, out vec3 glow) {
  float cw = (uField.y - uField.x) / uBars, hw = cw * 0.33, slot = floor((p.x - uField.x) / cw);
  vec4 o = vec4(0.0); glow = vec3(0.0);
  for (int j = -2; j <= 2 + uZero_; j++) {
    float i = slot + float(j);
    if (i < 0.0 || i >= uBars) continue;
    float v = val(i), h = max(v * uField.w, hw * 2.0), x = p.x - (uField.x + (i + 0.5) * cw);
    float d = sdBox(vec2(x, p.y - h * 0.5), vec2(hw, h * 0.5), hw);
    vec3 c = ramp((i + 0.5) / uBars);
    glow += c * exp(-max(d, 0.0) / 0.016) * (0.03 + 0.13 * v);
    if (j != 0) continue;
    float t = clamp(p.y / h, 0.0, 1.0), q = x / hw;
    // the empty tube above, just visible
    float shell = sdBox(vec2(x, p.y - uField.w * 0.5), vec2(hw, uField.w * 0.5), hw);
    o = vec4(c, 1.0) * cover(shell, aa) * (0.022 + 0.05 * q * q);
    // the light in it: brighter toward its head, darker at the rim like a cylinder, with one long reflection
    vec3 body = c * mix(0.22, 1.05, t * t) * (1.0 - 0.45 * q * q * q * q);
    body += (uDark > 0.5 ? mix(c, vec3(1.0), 0.5) : vec3(1.0)) * 0.16 * smoothstep(0.30, 0.0, abs(q + 0.38)) * smoothstep(0.0, 0.2, p.y / hw * 0.2) * smoothstep(0.0, hw * 1.5, h - p.y);
    o = mix(o, vec4(body, 1.0), cover(d, aa));
    float pd = sdBox(vec2(x, p.y - max(top(i) * uField.w, h) - hw * 0.55), vec2(hw, max(0.0016, hw * 0.13)), max(0.0016, hw * 0.13));
    o = mix(o, vec4(uCap, 1.0), cover(pd, aa) * smoothstep(0.02, 0.06, top(i)) * 0.9);
  }
  return o;
}
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y - uField.z);
  float aa = 0.7 * fwidth(vUv.y);
  vec3 col = room(vUv), glow;
  float y = p.y > 0.0 ? p.y : -p.y * 1.12;
  vec4 b = tubes(vec2(p.x, y), p.y > 0.0 ? aa : aa * (1.0 + y * 90.0), glow);
  float k = p.y > 0.0 ? 1.0 : 0.34 * exp(-y * 13.0);
  col = mix(halo(col, glow, k), b.rgb / max(b.a, 1e-4), b.a * k);
  fragColor = vec4(col, 1.0);
}`;

// A fine matrix of round lamps; each column's top lamp swells on before the next one starts
const DOTS = HEAD + `
void main() {
  vec2 p = vec2(vUv.x * uAspect - uField.x, vUv.y - uField.z);
  float cw = (uField.y - uField.x) / uBars, rows = floor(uField.w / cw), px = fwidth(vUv.y);
  vec3 col = room(vUv);
  vec2 id = floor(p / cw);
  vec3 glow = vec3(0.0);
  for (int a = -1; a <= 1 + uZero_; a++) for (int b = -1; b <= 1 + uZero_; b++) {
    vec2 i = id + vec2(a, b);
    if (i.x < 0.0 || i.x >= uBars || i.y < 0.0 || i.y >= rows) continue;
    float r = length(p - (i + 0.5) * cw), on = smoothstep(0.0, 1.0, val(i.x) * rows - i.y);
    vec3 c = ramp(i.y / rows);
    glow += c * on * exp(-r / cw * 3.2) * 0.22;
    if (a != 0 || b != 0) continue;
    float pk = top(i.x) * rows, cap = step(abs(i.y - floor(pk)), 0.5) * step(0.6, pk);
    col = mix(col, uDark > 0.5 ? c * 0.10 + uBg : mix(uBg, c, 0.16), cover(r - cw * 0.15, px * 0.7));
    float R = cw * mix(0.15, 0.37, on);
    col = mix(col, c * (1.1 - 0.35 * r / R), cover(r - R, px * 0.7) * on);
    col = mix(col, uCap, cover(r - cw * 0.30, px * 0.7) * cap * (1.0 - on));
  }
  fragColor = vec4(halo(col, glow, 1.0), 1.0);
}`;

// Bass in the middle, treble to both sides, each bar reaching up and down from a horizon
const MIRROR = HEAD + `
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y - 0.5);
  float n = uBars * 2.0, cw = (uField.y - uField.x) / n, slot = floor((p.x - uField.x) / cw), hw = cw * 0.33, aa = 0.7 * fwidth(vUv.y);
  vec3 col = room(vUv), glow = vec3(0.0);
  float y = abs(p.y), H = uField.w * 0.62;
  for (int j = -3; j <= 3 + uZero_; j++) {
    float s = slot + float(j);
    if (s < 0.0 || s >= n) continue;
    float i = abs(s + 0.5 - uBars) - 0.5, v = val(i), h = max(v * H, hw), x = p.x - (uField.x + (s + 0.5) * cw);
    float d = sdBox(vec2(x, p.y), vec2(hw, h), hw);
    vec3 c = ramp((i + 0.5) / uBars);
    glow += c * exp(-max(d, 0.0) / 0.018) * (0.02 + 0.12 * v);
    if (j != 0) continue;
    float t = clamp(y / h, 0.0, 1.0);
    // dark at the horizon and bright at both tips
    col = mix(col, c * mix(0.16, 1.1, t * t) * (p.y < 0.0 ? 0.72 : 1.0), cover(d, aa));
    float pd = length(vec2(x, y - max(top(i) * H, h) - hw * 1.9)) - hw * 0.55;
    col = mix(col, uCap, cover(pd, aa) * smoothstep(0.03, 0.08, top(i)) * (p.y < 0.0 ? 0.45 : 0.9));
  }
  fragColor = vec4(halo(col, glow, 1.0), 1.0);
}`;

// Petals around a ring, bass at the bottom; the ring turns slowly, with the waveform inside it
const RADIAL = HEAD + `
uniform float uW[64];
void main() {
  float S = min(1.0, uAspect * 1.02), px = fwidth(vUv.y) / S;
  vec2 d = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5) / S;
  float r = length(d), a = atan(d.x, -d.y) + uTurn, R0 = 0.175, L = 0.29, st = PI / uBars, slot = floor(a / st), aa = px * 0.7;
  vec3 col = room(vUv), glow = vec3(0.0);
  for (int j = -5; j <= 5 + uZero_; j++) {
    float k = mod(slot + float(j), uBars * 2.0), i = k < uBars ? k : 2.0 * uBars - 1.0 - k;
    float v = val(i), ac = (slot + float(j) + 0.5) * st - uTurn, len = L * v;
    vec2 dir = vec2(sin(ac), -cos(ac));
    float al = dot(d, dir), ax = abs(dot(d, vec2(-dir.y, dir.x))), hw = st * 0.36;
    if (al < 0.0) continue;
    // a petal: as wide as its slot allows all the way out, with a round head
    float t = clamp((al - R0) / max(len, 1e-4), 0.0, 1.0), w = hw * (R0 + len * t);
    float pd = length(vec2(ax, al - clamp(al, R0, R0 + len))) - w;
    vec3 c = ramp((i + 0.5) / uBars);
    glow += c * exp(-max(pd, 0.0) / 0.014) * (0.01 + 0.10 * v);
    col = mix(col, c * mix(0.28, 1.08, t * t), cover(pd, aa));
    float cd = length(d - dir * (R0 + L * max(top(i), v) + hw * (R0 + L * v) * 1.9)) - hw * R0 * 0.62;
    col = mix(col, uCap, cover(cd, aa) * smoothstep(0.03, 0.08, top(i)) * 0.9);
  }
  col = halo(col, glow, smoothstep(R0 - 0.06, R0 + 0.01, r));
  // the wave is mirrored around the ring, so it meets itself without a seam
  float wa = (1.0 - abs(2.0 * (atan(d.x, -d.y) + PI) / (2.0 * PI) - 1.0)) * 62.0, f = fract(wa); int wi = int(wa);
  float w = mix(uW[wi], uW[wi + 1], f * f * (3.0 - 2.0 * f)), ring = abs(r - (0.118 + w * 0.032));
  col = halo(col, uMid, 0.10 * exp(-ring / 0.012));
  col = mix(col, mix(uMid, uCap, 0.25), cover(ring - px * 0.6, px) * 0.9);
  fragColor = vec4(col, 1.0);
}`;

// Concentric tracks, bass outside: every band is an arc that runs further around as it gets louder
const ARCS = HEAD + `
void main() {
  float S = min(1.0, uAspect * 1.02), px = fwidth(vUv.y) / S, aa = px * 0.7;
  vec2 d = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5) / S;
  float r = length(d), a = mod(atan(d.x, d.y) + uTurn, 2.0 * PI), R0 = 0.085, R1 = 0.435, w = (R1 - R0) / uBars, hw = w * 0.33, slot = floor((r - R0) / w);
  vec3 col = room(vUv), glow = vec3(0.0);
  for (int j = -2; j <= 2 + uZero_; j++) {
    float k = slot + float(j), i = uBars - 1.0 - k;
    if (k < 0.0 || k >= uBars) continue;
    float rc = R0 + (k + 0.5) * w, full = 1.5 * PI, v = val(i), len = full * v;
    // distance to the arc: across it, or to the nearer of its round ends
    vec2 e0 = rc * vec2(sin(-uTurn), cos(-uTurn)), e1 = rc * vec2(sin(len - uTurn), cos(len - uTurn));
    float ds = a <= len ? abs(r - rc) : min(length(d - e0), length(d - e1));
    vec3 c = ramp((i + 0.5) / uBars);
    float t = a <= len ? a / max(len, 1e-3) : (length(d - e1) < length(d - e0) ? 1.0 : 0.0);
    glow += c * exp(-max(ds - hw, 0.0) / 0.012) * 0.12 * t * smoothstep(0.0, 0.15, v);
    if (j != 0) continue;
    col = mix(col, c, cover(abs(r - rc) - max(px * 0.5, w * 0.03), aa) * step(a, full) * (uDark > 0.5 ? 0.16 : 0.30));
    col = mix(col, c * mix(0.24, 1.08, t * t), cover(ds - hw, aa) * smoothstep(0.0, 0.03, v));
    float pa = full * max(top(i), v) + hw * 2.4 / rc;
    col = mix(col, uCap, cover(length(d - rc * vec2(sin(pa - uTurn), cos(pa - uTurn))) - hw * 0.62, aa) * smoothstep(0.03, 0.08, top(i)) * 0.9);
  }
  fragColor = vec4(halo(col, glow, 1.0), 1.0);
}`;

const HISTORY = `
uniform sampler2D uHist;
uniform float uHead;
// the spectrum at a frequency, some rows ago: a smooth curve through the bands
float past(float x, float ago) {
  float f = clamp(x, 0.0, 1.0) * ${(SPEC_N - 1).toFixed(1)}, i = floor(f), t = f - i, t2 = t * t, t3 = t2 * t, y = (uHead - ago + 0.5) / ${HIST.toFixed(1)};
  float w0 = (1.0 - 3.0 * t + 3.0 * t2 - t3) / 6.0, w1 = (4.0 - 6.0 * t2 + 3.0 * t3) / 6.0, w3 = t3 / 6.0, w2 = 1.0 - w0 - w1 - w3, a = w0 + w1, b = w2 + w3;
  return a * textureLod(uHist, vec2((i - 0.5 + w1 / a) / ${SPEC_N.toFixed(1)}, y), 0.0).r + b * textureLod(uHist, vec2((i + 1.5 + w3 / b) / ${SPEC_N.toFixed(1)}, y), 0.0).r;
}
`;

// One soft curve, with the last moments of it hanging behind like folds of cloth
const SILK = HEAD + HISTORY + `
void main() {
  float y = vUv.y - uField.z, x = (vUv.x * uAspect - uField.x) / (uField.y - uField.x), px = fwidth(vUv.y), dx = 1.0 / (uField.y - uField.x);
  vec3 col = room(vUv);
  float down = y < 0.0 ? 0.22 * exp(y * 9.0) : 1.0; y = y < 0.0 ? -y * 1.1 : y;
  float ends = smoothstep(0.0, 0.10, x) * smoothstep(1.0, 0.90, x);
  const int N = 15;
  for (int k = N - 1; k >= 0 + uZero_; k--) {
    float u = float(k) / float(N - 1), ago = 1.0 + float(k) * 1.7;
    float X = x + u * 0.05 * sin(u * 2.0 + uTurn * 4.0), h0 = past(X, ago), h1 = past(X + 2.0 * px * dx, ago);
    float yk = (h0 * ends * (1.0 - 0.15 * u) + u * 0.17 * ends) * uField.w;
    float sl = (h1 - h0) * ends * uField.w / (2.0 * px), d = (y - yk) / sqrt(1.0 + sl * sl);
    vec3 c = mix(ramp(x * 0.85 + 0.1), uLo, u * 0.55);
    float fade = (1.0 - u) * (1.0 - u) * 0.9 + 0.10;
    // the cloth under its edge: each fold covers a little of the one behind it
    float sheet = smoothstep(px, -px, d) * ends * exp((y - yk) * mix(4.0, 11.0, u));
    col = mix(col, c * (uDark > 0.5 ? 0.62 : 1.0), sheet * (k == 0 ? 0.50 : 0.16) * down);
    if (uDark > 0.5) col += c * (0.05 * exp(-abs(d) / 0.010)) * fade * ends * down;
    col = mix(col, k == 0 ? mix(c, uCap, 0.55) : c, cover(abs(d) - px * (k == 0 ? 0.9 : 0.45), px * 0.8) * fade * ends * down);
  }
  fragColor = vec4(col, 1.0);
}`;

// The scale wound into a spiral, one octave per turn, so the same note always points the same way
const SPIRAL = HEAD + `
uniform float uS[${SPEC_N}];
const float OCT = 8.45;
float lvl(float o) {
  float f = clamp(o / OCT, 0.0, 1.0) * ${(SPEC_N - 1).toFixed(1)}; int i = min(int(f), ${SPEC_N - 2}); float t = f - float(i), t2 = t * t, t3 = t2 * t;
  return dot(vec4(uS[max(i - 1, 0)], uS[i], uS[i + 1], uS[min(i + 2, ${SPEC_N - 1})]), vec4(1.0 - 3.0 * t + 3.0 * t2 - t3, 4.0 - 6.0 * t2 + 3.0 * t3, 1.0 + 3.0 * t + 3.0 * t2 - 3.0 * t3, t3)) / 6.0;
}
void main() {
  float S = min(1.0, uAspect * 1.02), px = fwidth(vUv.y) / S, aa = px * 0.8;
  vec2 d = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5) / S;
  float r = length(d), th = fract((atan(d.x, d.y) + uTurn) / (2.0 * PI)), R0 = 0.062, dr = 0.0435, n0 = floor((r - R0) / dr - th);
  vec3 col = room(vUv), glow = vec3(0.0);
  // twelve faint rays, one per note
  float ray = abs(fract(th * 12.0 + 0.5) - 0.5) / 12.0 * 2.0 * PI * r;
  col = mix(col, uMid, cover(ray - px * 0.4, px) * 0.10 * smoothstep(R0, R0 + 0.06, r) * step(r, R0 + dr * OCT));
  for (int j = -1; j <= 2 + uZero_; j++) {
    float o = n0 + float(j) + th;
    if (o < 0.0 || o > OCT) continue;
    float ends = smoothstep(0.0, 0.25, o) * smoothstep(OCT, OCT - 0.25, o), rc = R0 + dr * (o + 0.0), v = lvl(o) * ends;
    vec3 c = ramp(o / OCT);
    float hw = dr * 0.95 * pow(v, 2.3), ds = abs(r - rc) - hw;
    glow += c * exp(-max(ds, 0.0) / 0.010) * 0.24 * v;
    col = mix(col, c, cover(abs(r - rc) - px * 0.45, aa) * 0.45 * ends);
    // louder is wider and brighter, and a loud note spills over the turns beside it
    col = mix(col, c * (0.45 + 0.75 * v) + uCap * 0.22 * smoothstep(0.5, 0.0, abs(r - rc) / max(hw, 1e-4)) * v, cover(ds, aa) * smoothstep(0.0, px * 1.5, hw) * 0.92);
  }
  fragColor = vec4(halo(col, glow, 1.0), 1.0);
}`;

// A printed screen: the music leaves the middle line and travels outward as dots that swell and shrink
const HALFTONE = HEAD + HISTORY + `
void main() {
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  float s = (uField.y - uField.x) / uBars * 0.9, px = fwidth(vUv.y);
  mat2 R = mat2(0.70710678, 0.70710678, -0.70710678, 0.70710678);
  vec2 q = R * p / s, id = floor(q);
  vec3 col = room(vUv);
  for (int a = -1; a <= 1 + uZero_; a++) for (int b = -1; b <= 1 + uZero_; b++) {
    vec2 i = id + vec2(a, b) + 0.5, c0 = (i * s) * R;
    float u = c0.x / uAspect + 0.5, away = abs(c0.y) * 2.0;
    float v = past(u, 1.0 + away * 30.0) * mix(1.0, 0.45, away) * smoothstep(-0.02, 0.06, u) * smoothstep(1.02, 0.94, u);
    float rad = s * (0.07 + 0.66 * sqrt(clamp(v, 0.0, 1.0)) * smoothstep(0.02, 0.25, v));
    vec3 c = mix(ramp(u), uCap, 0.25 * smoothstep(0.75, 1.0, v));
    col = mix(col, c, cover(length(p - c0) - rad, px * 0.7) * mix(uDark > 0.5 ? 0.16 : 0.25, 1.0, smoothstep(0.03, 0.3, v)));
  }
  fragColor = vec4(col, 1.0);
}`;

// --- the solids -------------------------------------------------------------
const ROOM_F = PRELUDE + BACK_GLSL + `void main() { fragColor = vec4(room(vUv), 1.0); }`;
const COPY_F = PRELUDE + `uniform sampler2D uSrc; void main() { fragColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;
const SOLID_V = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPos;   // outline x, z (-1..1), 1 at the head and 0 at the foot, how far below the head
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec4 aA;     // x, z, turn, height
layout(location = 3) in vec4 aB;     // half width, half depth, color 0..1, fog
uniform mat4 uVP;
uniform float uFlip;
out vec3 vN, vP;
out vec4 vI;                         // level along the solid, color, fog, height
void main() {
  float bev = min(min(aB.x, aB.y) * 0.45, aA.w * 0.5), y = aPos.z * (aA.w - aPos.w * bev), c = cos(aA.z), s = sin(aA.z);
  vec2 o = aPos.xy * vec2(aB.x, aB.y) - aNor.xz * aPos.w * 0.0;
  vec3 w = vec3(aA.x + c * o.x + s * o.y, y, aA.y - s * o.x + c * o.y);
  vec2 nn = aNor.xz / vec2(aB.x, aB.y) * min(aB.x, aB.y);
  vN = vec3(c * nn.x + s * nn.y, aNor.y, -s * nn.x + c * nn.y);
  vI = vec4(y / max(aA.w, 1e-3), aB.z, aB.w, aA.w);
  w.y *= uFlip; vN.y *= uFlip; vP = w;
  gl_Position = uVP * vec4(w, 1.0);
}`;
const SOLID_F = PRELUDE.replace('in vec2 vUv;', 'in vec3 vN, vP;\nin vec4 vI;') + BACK_GLSL + `
uniform vec3 uEye;
uniform vec2 uRes;
uniform float uFlip, uGloss, uTall;
void main() {
  vec3 N = normalize(vN), V = normalize(uEye - vP), L = normalize(vec3(-0.45, 0.85, 0.55)), bg = room(gl_FragCoord.xy / uRes);
  if (uFlip < 0.0) { N.y = -N.y; V.y = -V.y; }
  vec3 c = ramp(vI.y), R = reflect(-V, N);
  float t = clamp(vI.x, 0.0, 1.0), lit = 0.5 + 0.5 * dot(N, L), y = abs(vP.y), nv = max(dot(N, V), 0.0);
  vec3 col;
  if (uDark > 0.5) {
    // light inside that gathers at the head, a soft key light, and one wide studio lamp in the gloss
    float loud = smoothstep(0.05, uTall, vI.w);
    col = c * (mix(0.03, 0.66, t * t) * (0.35 + 0.85 * lit) + 0.50 * smoothstep(0.35, 1.0, N.y)) * mix(0.16, 1.15, loud);
    float lamp = smoothstep(0.55, 0.95, dot(R, normalize(vec3(-0.75, 0.5, 0.45))));
    col += mix(c, uCap, 0.4) * uGloss * (0.22 * lamp + 0.30 * pow(1.0 - nv, 4.0)) * (0.25 + 0.75 * t) * mix(0.35, 1.0, loud);
  } else {
    col = c * (0.42 + 0.62 * lit) * mix(0.86, 1.06, t);
    col = mix(col, vec3(1.0), uGloss * 0.22 * smoothstep(0.6, 0.95, dot(R, normalize(vec3(-0.75, 0.5, 0.45)))));
  }
  col *= mix(0.55, 1.0, smoothstep(0.0, 0.14, y));            // the corner where it meets the floor
  float keep = vI.z * (uFlip < 0.0 ? 0.40 * exp(-y * 1.9) : 1.0);
  fragColor = vec4(mix(bg, col, keep), 1.0);
}`;

/** A solid standing on its foot with a rounded head: `round` 1 is a cylinder, smaller is a box with soft corners. */
function solid(round: number, perCorner: number, bevel: number) {
  const out: [number, number, number, number][] = []; // outline x, z and its normal
  for (let q = 0; q < 4; q++) for (let k = 0; k <= (round === 1 ? perCorner - 1 : perCorner); k++) {
    const a = (q + k / perCorner) * Math.PI / 2, cx = Math.cos(a), cz = Math.sin(a), ox = [1, -1, -1, 1][q] * (1 - round), oz = [1, 1, -1, -1][q] * (1 - round);
    out.push([ox + cx * round, oz + cz * round, cx, cz]);
  }
  const n = out.length, v: number[] = [], ix: number[] = [], edge = 0.3;
  // rings from the foot up: the wall, then the rounded edge, then the lid
  const ring = (head: number, drop: number, inset: number, ny: number) => { for (const [x, z, nx, nz] of out) { const h = Math.sqrt(1 - ny * ny); v.push(x - nx * inset, z - nz * inset, head, drop, nx * h, ny, nz * h); } };
  ring(0, 0, 0, 0);
  for (let b = 0; b <= bevel; b++) { const a = (b / bevel) * Math.PI / 2; ring(1, 1 - Math.sin(a), edge * (1 - Math.cos(a)), Math.sin(a)); }
  const rings = bevel + 2;
  for (let k = 0; k < rings - 1; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n; ix.push(a, a + n, b, b, a + n, b + n); }
  const c = v.length / 7; v.push(0, 0, 1, 0, 0, 1, 0);
  for (let i = 0; i < n; i++) ix.push((rings - 1) * n + i, c, (rings - 1) * n + (i + 1) % n);
  return { verts: new Float32Array(v), index: new Uint16Array(ix) };
}

const palettes: Palette[] = [
  // background, low, mid, high, peak
  { id: 'dusk', name: 'Dusk', colors: ['#0b0910', '#5a4fd6', '#d46ad8', '#ffb38a', '#f4ecff'], dark: true },
  { id: 'amber', name: 'Amber', colors: ['#0d0906', '#9a4a18', '#e89a3e', '#ffe0a8', '#fff4dc'], dark: true },
  { id: 'ice', name: 'Ice', colors: ['#05080c', '#2a6fd6', '#6fd3ff', '#eaffff', '#ffffff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#04090a', '#1f8f7a', '#5fe0b8', '#f2e6b8', '#f6fff8'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0c0708', '#7a1f3a', '#e0523a', '#ffc27a', '#ffeedd'], dark: true },
  { id: 'paper', name: 'Paper', colors: ['#f1ebde', '#2b4c8c', '#7a5fa8', '#d9614a', '#1c1b1a'] },
];

const ROWS = 26, ROW_TIME = 0.15, RINGS = 6, MAX = 2000;

class Spectrum implements ArtworkInstance {
  private flat: (Program | null)[];
  private pRoom: Program; private pCopy: Program; private pSolid: Program;
  private box: Mesh; private post: Mesh; private inst = new Float32Array(MAX * 8);
  private smooth: SmoothTarget | null = null;
  private size: [number, number] = [1, 1];
  private hist: WebGLTexture;
  private past: Float32Array[] = []; private head = 0; private histAcc = 0;
  private rows: Float32Array[] = []; private rowAcc = 0;
  private yaw = 0; private turn = 0;
  private calm = new Float32Array(SPEC_N); private calmPast = Array.from({ length: HIST }, () => new Float32Array(SPEC_N));   // for Ring
  private w64 = new Float32Array(64);
  private v = new Float32Array(SPEC_N); private pk = new Float32Array(SPEC_N); private hold = new Float32Array(SPEC_N);
  private vs = new Float32Array(SPEC_N); private bars = new Float32Array(64); private caps = new Float32Array(64);
  private norm = 0.5;
  private pal = palettes[0];
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl, src: (string | null)[] = [GLASS, DOTS, MIRROR, RADIAL, null, null, null, ARCS, SILK, SPIRAL, HALFTONE];
    this.flat = src.map((q, i) => q === null ? null : ctx.program('spectrum.' + STYLES[i].toLowerCase(), q));
    this.pRoom = ctx.program('spectrum.room', ROOM_F); this.pCopy = ctx.program('spectrum.copy', COPY_F);
    this.pSolid = ctx.program('spectrum.solid', SOLID_F, SOLID_V);
    const b = solid(0.3, 3, 3), c = solid(1, 8, 5);
    this.box = new Mesh(gl, b.verts, [4, 3], b.index, [4, 4], MAX);
    this.post = new Mesh(gl, c.verts, [4, 3], c.index, [4, 4], 80);
    this.hist = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.hist);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, SPEC_N, HIST, 0, gl.RED, gl.FLOAT, new Float32Array(SPEC_N * HIST));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    for (let i = 0; i < HIST; i++) this.past.push(new Float32Array(SPEC_N));
  }
  resize(w: number, h: number) { this.size = [w, h]; }
  setPalette(p: Palette) { this.pal = p; }

  render(f: Frame, out: Target) {
    const a = f.audio, gl = this.ctx.gl, A = f.aspect, mode = Math.min(STYLES.length - 1, Math.max(0, Math.round(f.params.mode ?? 0)));
    const lively = 0.5 + f.shared.lively, fall = 0.25 + 0.6 * (f.params.fall ?? 0.5);
    for (let k = 0; k < SPEC_N; k++) {
      const t = Math.min(1, a.spectrum[k] * lively * 0.9);
      this.v[k] = env(this.v[k], t, f.realDt, 0.02, 0.08 + 0.2 * (f.params.smooth ?? 0.4));
      // peak caps: hold for a moment, then fall
      if (this.v[k] >= this.pk[k]) { this.pk[k] = this.v[k]; this.hold[k] = 0.35; }
      else if ((this.hold[k] -= f.realDt) <= 0) this.pk[k] = Math.max(this.v[k], this.pk[k] - f.realDt * fall);
    }
    // the scale follows the music's running peak (slow to fall), so the bars always use the height
    let mx = 0;
    for (let k = 0; k < SPEC_N; k++) mx = Math.max(mx, this.v[k]);
    this.norm = Math.max(mx, this.norm * Math.exp(-f.realDt / 6), 0.25);
    const g = 0.94 / this.norm;
    for (let k = 0; k < SPEC_N; k++) this.vs[k] = Math.min(1, this.v[k] * g);
    // rising softly and taking its time to fall, each band leaning on its neighbors
    for (let k = 0; k < SPEC_N; k++) this.calm[k] = env(this.calm[k], (this.vs[Math.max(0, k - 1)] + 2 * this.vs[k] + this.vs[Math.min(SPEC_N - 1, k + 1)]) / 4, f.realDt, 0.07, 0.34);
    for (this.histAcc += f.dt; this.histAcc > HIST_STEP; this.histAcc -= HIST_STEP) {
      this.head = (this.head + 1) % HIST; this.past[this.head].set(this.vs); this.calmPast[this.head].set(this.calm);
      gl.bindTexture(gl.TEXTURE_2D, this.hist);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.head, SPEC_N, 1, gl.RED, gl.FLOAT, this.past[this.head]);
    }
    this.turn += f.dt * 0.04 * f.motion;
    if (mode >= 4 && mode <= 6) { this.solids(f, out, mode); return; }
    if (this.smooth) { this.smooth.dispose(); this.smooth = null; }

    // the field, and as many bars as fit in it without getting thinner than a few pixels
    const up = A < 1, x0 = A * (up ? 0.07 : 0.1), field = [x0, A - x0, up ? 0.34 : 0.25, up ? 0.36 : 0.58];
    let n = Math.round(f.params.bars ?? 40);
    if (mode === 2) n = Math.round(n / 2);
    if (mode === 7) n = Math.round(n * 0.55);
    if (mode === 0 || mode === 2) n = Math.min(n, Math.floor((field[1] - field[0]) / (mode === 2 ? 0.026 : 0.0145)));
    if (mode === 1) n = Math.min(n, Math.floor((field[1] - field[0]) / 0.017));
    if (mode === 10) n = Math.min(n, Math.floor((field[1] - field[0]) / 0.017));
    n = Math.max(6, Math.min(64, n));
    this.share(this.vs, this.bars, n, 1); this.share(this.pk, this.caps, n, g);
    const p = this.flat[mode]!;
    this.colors(p.use(), A).f('uBars', n).f('uField', field[0], field[1], field[2], field[3]).f('uTurn', this.turn).fv('uV', this.bars).fv('uPk', this.caps);
    if (mode === 3) { for (let i = 0; i < 64; i++) { let m = 0; for (let j = 0; j < 20; j++) m += a.wave[Math.min(WAVE_N - 1, i * 8 + j)]; this.w64[i] = Math.max(-1, Math.min(1, m / 14)); } p.fv('uW', this.w64); }
    if (mode === 9) p.fv('uS', this.vs);
    if (mode === 8 || mode === 10) p.tex('uHist', this.hist).f('uHead', this.head + this.histAcc / HIST_STEP);
    blit(gl, out);
  }

  private colors(p: Program, A: number) {
    const c = this.pal.colors.map(lin);
    return p.f('uAspect', A).f('uDark', this.pal.dark ? 1 : 0).v3('uBg', c[0]).v3('uLo', c[1]).v3('uMid', c[2]).v3('uHi', c[3]).v3('uCap', c[4]);
  }
  /** One level per bar: the loudest of the bands it covers (the top few are nearly always silent, so they are left out). */
  private share(from: Float32Array, to: Float32Array, n: number, g: number) {
    const top = SPEC_N - 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * top, b = ((i + 1) / n) * top;
      let v = 0;
      if (b - a <= 1) { const m = (a + b) / 2 - 0.5, k = Math.max(0, Math.floor(m)), t = Math.max(0, m - k); v = from[k] * (1 - t) + from[k + 1] * t; }
      else for (let k = Math.floor(a); k < b; k++) v = Math.max(v, from[k]);
      to[i] = Math.min(1, v * g);
    }
  }
  /** A level from the last seconds, smooth in time. The newest sample is already `histAcc` old, so that comes off. */
  private ago(u: number, sec: number) {
    const k = Math.min(SPEC_N - 2, u * (SPEC_N - 4)), i = Math.floor(k), t = k - i, r = Math.min(HIST - 2, sec / HIST_STEP + 1 - this.histAcc / HIST_STEP), j = Math.floor(r), q = r - j;
    const a = this.calmPast[(this.head - j + HIST) % HIST], b = this.calmPast[(this.head - j - 1 + HIST) % HIST];
    return (a[i] * (1 - t) + a[i + 1] * t) * (1 - q) + (b[i] * (1 - t) + b[i + 1] * t) * q;
  }

  /** The 3D styles: fill the instances, then draw them twice, upside down in the floor and standing on it. */
  private solids(f: Frame, out: Target, mode: number) {
    const gl = this.ctx.gl, [w, h] = this.size, A = f.aspect, D = this.inst;
    if (!this.smooth || this.smooth.w !== w || this.smooth.h !== h) { this.smooth?.dispose(); this.smooth = new SmoothTarget(gl, w, h, this.ctx.caps.floatRT); }
    this.yaw += f.dt * 0.05 * f.motion;
    const far = Math.max(1, 1.32 / A), bars = Math.round(f.params.bars ?? 40);
    let n = 0, mesh = this.box, at: V3 = [0, 0.4, 0], dist = 8, yaw = 0, pitch = 0.4;
    const put = (x: number, z: number, turn: number, hgt: number, hw: number, hd: number, color: number, fog: number) => { if (n < MAX) D.set([x, z, turn, hgt, hw, hd, color, fog], n++ * 8); };
    if (mode === 4) {
      // Skyline: every row is a moment. The front row stands still and is now; the others slide out from behind it, into the haze
      const cols = Math.max(10, Math.min(36, Math.round(bars * 0.75))), W = 6.4, bw = W / cols, bd = 0.36;
      if (this.rows[0]?.length !== cols) this.rows = Array.from({ length: ROWS }, () => new Float32Array(cols));
      for (this.rowAcc += f.dt; this.rowAcc > ROW_TIME; this.rowAcc -= ROW_TIME) this.rows.unshift(this.rows.pop()!);
      const q = this.rowAcc / ROW_TIME;
      this.share(this.vs, this.bars, cols, 1); this.rows[0].set(this.bars.subarray(0, cols));
      for (let i = 0; i < ROWS; i++) {
        const back = i === 0 ? 0 : i - 1 + q, z = 2.5 - back * bd, u = back / ROWS, fog = Math.pow(1 - u, 1.35);
        for (let j = 0; j < cols; j++) { const v = this.rows[i][j]; put((j + 0.5) * bw - W / 2, z, 0, 0.05 + 2.2 * Math.pow(v, 1.7), bw * (i ? 0.39 : 0.391), bd * (i ? 0.36 : 0.361), 0.08 + 0.92 * Math.pow(v, 1.3), fog); }
      }
      at = [0, 0.15, -1.1]; dist = 12.8; yaw = 0.42 + 0.22 * Math.sin(this.yaw); pitch = 0.40;
    } else if (mode === 5) {
      // Columns: one row of tall round posts, seen from a low angle
      const m = Math.max(8, Math.min(32, Math.round(bars * 0.6))), W = 8.2, bw = W / m;
      this.share(this.vs, this.bars, m, 1);
      for (let j = 0; j < m; j++) { const x = (j + 0.5) * bw - W / 2; put(x, -0.055 * x * x, 0, 0.12 + 2.5 * Math.pow(this.bars[j], 1.15), bw * 0.36, bw * 0.36, (j + 0.5) / m, 1); }
      mesh = this.post; at = [0, 0.72, -0.9]; dist = 11.4; yaw = -0.34 + 0.24 * Math.sin(this.yaw); pitch = 0.15;
    } else {
      // Ring: bass in front and treble behind, mirrored; the inner ring is now and the sound runs outward
      const m = Math.max(16, Math.min(72, Math.round(bars * 1.5))) & ~1;
      for (let i = 0; i < RINGS; i++) {
        const R = 1.15 + i * 0.40, per = Math.round(m * (0.62 + 0.38 * i / (RINGS - 1))) & ~1, hw = Math.PI * R / per * 0.74;
        for (let j = 0; j < per; j++) {
          const a = ((j + 0.5) / per) * Math.PI * 2, u = 1 - Math.abs(2 * ((j + 0.5) / per) - 1), v = this.ago(u, i * 0.17), t = a + this.turn * 1.5;
          put(Math.sin(t) * R, Math.cos(t) * R, t, 0.05 + (1.35 - 0.08 * i) * Math.pow(v, 1.6), hw, 0.145, u, 1 - 0.07 * i);
        }
      }
      at = [0, 0, 0]; dist = 10.6; yaw = 0.2 * Math.sin(this.yaw); pitch = 0.60;
    }
    yaw += f.orbit.yaw; pitch = Math.max(0.05, Math.min(1.5, pitch + 0.8 * Math.tanh(f.orbit.pitch * 1.2)));
    const eye = orbitEye(at, dist * far / (f.orbit.zoom ?? 1), yaw, pitch), vp = mul(perspective(0.62, A, 0.3, 60), lookAt(eye, at));
    mesh.setInstances(D, n);
    this.smooth.begin();
    gl.disable(gl.DEPTH_TEST);
    this.colors(this.pRoom.use(), A);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    const p = this.pSolid.use();
    this.colors(p, A).v3('uEye', eye).f('uRes', w, h).f('uGloss', mode === 5 ? 1 : 0.5).f('uTall', mode === 4 ? 1.5 : mode === 5 ? 1.3 : 1.0);
    setM4(gl, p.loc('uVP'), vp);
    for (const flip of [-1, 1]) { p.f('uFlip', flip); mesh.draw(n); }
    this.smooth.end();
    this.pCopy.use().tex('uSrc', this.smooth.tex);
    blit(gl, out);
  }
  dispose() { this.box.dispose(); this.post.dispose(); this.smooth?.dispose(); this.ctx.gl.deleteTexture(this.hist); }
}

export const spectrum: ArtworkDef = {
  id: 'spectrum',
  name: 'Spectrum',
  collection: 'Meters',
  blurb: 'The classic analyzer in eleven forms, from glass bars and a dot matrix to a 3D skyline of the last few seconds and a spiral where every turn is one octave.',
  palettes,
  roles: ['Background', 'Low', 'Mid', 'High', 'Peak cap'],
  tint: 2,
  controls: [
    { id: 'mode', label: 'Style', hint: 'How the bars are drawn', min: 0, max: STYLES.length - 1, step: 1, default: 0, hidden: true, format: (v) => STYLES[Math.round(v)] ?? '' },
    { id: 'bars', label: 'Bars', hint: 'How many bars', min: 12, max: 64, step: 1, default: 40, format: (v) => String(Math.round(v)), when: (p) => ![8, 9].includes(Math.round(p.mode ?? 0)) },
    { id: 'smooth', label: 'Smoothing', hint: 'How smoothly the bars fall back', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'fall', label: 'Peak fall', hint: 'How quickly the peak caps drop', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => [0, 1, 2, 3, 7].includes(Math.round(p.mode ?? 0)) },
  ],
  finish: { grain: 0.045, bloom: 0.08, vignette: 0.2, lift: [0.003, 0.003, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Spectrum(ctx),
  drift: 0.5,
  draggable: true,
  variants: [
    { name: 'Glass', params: { mode: 0, bars: 40 }, palette: 'dusk' },
    { name: 'Skyline', params: { mode: 4, bars: 40, smooth: 0.5 }, palette: 'dusk' },
    { name: 'Arcs', params: { mode: 7, bars: 40, smooth: 0.6 }, palette: 'ember' },
    { name: 'Columns', params: { mode: 5, bars: 36, smooth: 0.5 }, palette: 'amber' },
    { name: 'Dot matrix', params: { mode: 1, bars: 48 }, palette: 'amber' },
    { name: 'Silk', params: { mode: 8, smooth: 0.7 }, palette: 'dusk' },
    { name: 'Mirror', params: { mode: 2, bars: 60, smooth: 0.5 }, palette: 'ice' },
    { name: 'Ring', params: { mode: 6, bars: 40, smooth: 0.5 }, palette: 'jade' },
    { name: 'Radial', params: { mode: 3, bars: 40 }, palette: 'jade' },
    { name: 'Spiral', params: { mode: 9, smooth: 0.5 }, palette: 'ember' },
    { name: 'Halftone', params: { mode: 10, bars: 52, smooth: 0.6 }, palette: 'paper' },
    { name: 'Ice skyline', params: { mode: 4, bars: 24, smooth: 0.6 }, palette: 'ice' },
  ],
};
