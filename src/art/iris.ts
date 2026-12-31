// Soap Film: the colours of a soap bubble, worked out the way light does it.
//
// The film is a small simulation: thickness that is carried by moving water,
// drains downward, and thins at the top until it turns silver and then black.
// Thickness becomes colour through the real interference spectrum (a table made
// once per palette). The music stirs it: every pitch has a place on the film
// where a struck note drops fresh colour and sends a ripple over the surface,
// and the bass sets the whole bubble wobbling the way real ones do.

import { PRELUDE, PingPong, Target, blit, type GL, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { SPEC_N, env } from '../audio/features';

const LUT_N = 1024, PATH_MAX = 1.6; // thickness in micrometers covered by the table
const NOTES = 8, RIPPLES = 14, MODES = 12, MAXB = 12;

// ---------------------------------------------------------------- the film (simulation)
const TILE = `
uniform vec2 uTiles, uHalf;
/** which bubble's film this pixel belongs to, and where on it (-1..1 inside the rim) */
vec3 local(vec2 uv) { vec2 c = uv * uTiles, i = floor(c); return vec3((fract(c) - 0.5) * 2.0 * uHalf, i.x + i.y * uTiles.x); }
vec2 tileUv(vec2 p, float id) {
  vec2 c = vec2(mod(id, uTiles.x), floor(id / uTiles.x));
  return (c + clamp(p / (2.0 * uHalf) + 0.5, 0.012, 0.988)) / uTiles;
}
`;
const NOTE_GLSL = `
uniform vec4 uNote[${NOTES}];   // x, y, radius, strength
uniform vec2 uNoteT[${NOTES}];  // tile, turning direction
uniform int uNotes;
`;
const TARGET_GLSL = `
uniform float uThick, uT;
// where the film would come to rest: thin at the top, thick at the bottom
float restAt(vec2 p, float id) {
  float y = clamp(0.5 - 0.5 * p.y, 0.0, 1.0);
  return uThick * (0.05 + 0.95 * pow(y, 1.05)) * (1.0 + 0.10 * sin(p.x * 2.1 + id * 2.0 + 0.11 * uT) * y);
}
`;
const FLOW = PRELUDE + TILE + NOTE_GLSL + TARGET_GLSL + `
uniform sampler2D uVel, uFilm;
uniform float uDt, uStir, uWall;
float pot(vec2 p) { return vnoise(p * 1.7 + vec2(0.13 * uT, -0.09 * uT)) + 0.45 * vnoise(p * 3.9 - vec2(0.11 * uT, 0.17 * uT)); }
void main() {
  vec3 L = local(vUv); vec2 p = L.xy;
  vec2 v = textureLod(uVel, vUv, 0.0).xy;
  v = textureLod(uVel, tileUv(p - v * uDt, L.z), 0.0).xy;
  v *= exp(-uDt * 0.55);
  float h = textureLod(uFilm, vUv, 0.0).r;
  // thick patches sink, thin ones rise to their own level
  v.y -= clamp(h - restAt(p, L.z), -0.5, 0.5) * 1.5 * uDt;
  // slow air currents
  float e = 0.04; vec2 q = p + L.z * 7.3; float n0 = pot(q);
  vec2 air = vec2(pot(q + vec2(0.0, e)) - n0, n0 - pot(q + vec2(e, 0.0))) / e;
  v += (air * 0.16 * uStir - v) * (1.0 - exp(-uDt * 0.8));
  for (int i = 0; i < uNotes + uZero_; i++) {
    if (abs(uNoteT[i].x - L.z) > 0.5) continue;
    vec2 d = (p - uNote[i].xy) / uNote[i].z;
    float g = exp(-dot(d, d) * 0.7) * uNote[i].w;
    v += (vec2(-d.y, d.x) * uNoteT[i].y * 0.34 + d * 0.22 + vec2(0.0, -0.10)) * g * mix(1.0, uStir, 0.6);
  }
  float wall = uWall > 0.5 ? 1.0 - smoothstep(0.98, 1.08, length(p)) : 1.0;
  vec2 b = smoothstep(vec2(0.0), vec2(0.06), uHalf - abs(p));
  fragColor = vec4(clamp(v, -1.5, 1.5) * wall * b.x * b.y, 0.0, 1.0);
}`;
const PRESSURE = PRELUDE + `
uniform sampler2D uVel, uP;
uniform vec2 uTexel, uCell;   // uv per texel, film units per texel
void main() {
  vec2 x = vec2(uTexel.x, 0.0), y = vec2(0.0, uTexel.y);
  float div = 0.5 * ((textureLod(uVel, vUv + x, 0.0).x - textureLod(uVel, vUv - x, 0.0).x) + (textureLod(uVel, vUv + y, 0.0).y - textureLod(uVel, vUv - y, 0.0).y)) * uCell.x;
  float s = textureLod(uP, vUv + x, 0.0).x + textureLod(uP, vUv - x, 0.0).x + textureLod(uP, vUv + y, 0.0).x + textureLod(uP, vUv - y, 0.0).x;
  fragColor = vec4((s - div) * 0.25, 0.0, 0.0, 1.0);
}`;
const PROJECT = PRELUDE + `
uniform sampler2D uVel, uP;
uniform vec2 uTexel, uCell;
void main() {
  vec2 x = vec2(uTexel.x, 0.0), y = vec2(0.0, uTexel.y);
  vec2 g = 0.5 * vec2(textureLod(uP, vUv + x, 0.0).x - textureLod(uP, vUv - x, 0.0).x, textureLod(uP, vUv + y, 0.0).x - textureLod(uP, vUv - y, 0.0).x) / uCell.x;
  fragColor = vec4(textureLod(uVel, vUv, 0.0).xy - g, 0.0, 1.0);
}`;
const DRAIN = PRELUDE + TILE + NOTE_GLSL + TARGET_GLSL + `
uniform sampler2D uVel, uFilm;
uniform float uDt, uDrain, uReset;
uniform vec2 uFilmPx;
// sharper than plain filtering, so thin swirls survive being carried
vec2 carried(vec2 uv) {
  vec2 p = uv * uFilmPx - 0.5, i = floor(p), f = p - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (i - 0.5) / uFilmPx, t3 = (i + 2.5) / uFilmPx, t12 = (i + 0.5 + w2 / w12) / uFilmPx;
  vec3 r = vec3(textureLod(uFilm, vec2(t12.x, t0.y), 0.0).rg, 1.0) * (w12.x * w0.y)
         + vec3(textureLod(uFilm, vec2(t0.x, t12.y), 0.0).rg, 1.0) * (w0.x * w12.y)
         + vec3(textureLod(uFilm, t12, 0.0).rg, 1.0) * (w12.x * w12.y)
         + vec3(textureLod(uFilm, vec2(t3.x, t12.y), 0.0).rg, 1.0) * (w3.x * w12.y)
         + vec3(textureLod(uFilm, vec2(t12.x, t3.y), 0.0).rg, 1.0) * (w12.x * w3.y);
  return r.rg / r.z;
}
void main() {
  vec3 L = local(vUv); vec2 p = L.xy;
  float rest = restAt(p, L.z);
  vec2 v = textureLod(uVel, vUv, 0.0).xy;
  vec2 c = carried(tileUv(p - v * uDt, L.z));
  float h = c.x, fresh = max(c.y, 0.0) * exp(-uDt / 0.85);
  h += (rest - h) * (1.0 - exp(-uDt * uDrain));
  for (int i = 0; i < uNotes + uZero_; i++) {
    if (abs(uNoteT[i].x - L.z) > 0.5) continue;
    vec2 d = (p - uNote[i].xy) / uNote[i].z;
    float g = exp(-dot(d, d)) * uNote[i].w;
    h += g * 0.10; fresh += g * 0.45;
  }
  if (uReset > 0.5) { h = rest + 0.10 * (fbm(p * 2.0 + L.z * 3.7, 3) - 0.45); fresh = 0.0; }
  fragColor = vec4(clamp(h, 0.004, 1.5), min(fresh, 1.2), 0.0, 1.0);
}`;
// the shape of the surface: ripples that run out from struck notes, and the modes of a drumhead. (lift, slope x, slope y, crest of a running ring)
const WAVE = PRELUDE + TILE + TRAIL_GLSL + `
uniform sampler2D uBes;
uniform vec4 uRip[${RIPPLES}];   // x, y, age, strength
uniform vec2 uRipT[${RIPPLES}];  // tile, width
uniform vec4 uMode[${MODES}];    // spokes, row in the table, amount, turn
uniform int uRips, uModes;
uniform float uRound, uLift;
// how loud a stretch of pitches was, as one soft hill
float hill(float x, float ago) {
  float s = 0.0, w = 0.0;
  for (int i = -4; i < 5 + uZero_; i++) { float k = float(i) * 0.5, g = exp(-k * k * 0.7); s += g * trail(x + k * 0.036, ago).x; w += g; }
  return s / w;
}
void main() {
  vec3 L = local(vUv); vec2 p = L.xy; float r = length(p);
  // on a ball, distances run along the surface
  vec2 s = uRound > 0.5 ? p * (asin(min(r, 0.999)) / max(r, 1e-3)) : p;
  vec4 o = vec4(0.0);
  for (int i = 0; i < uRips + uZero_; i++) {
    if (abs(uRipT[i].x - L.z) > 0.5) continue;
    vec2 d = s - uRip[i].xy; float l = length(d), age = uRip[i].z, w = uRipT[i].y * (1.0 + 0.5 * age);
    float x = (l - 0.62 * age) / w, a = uRip[i].w * exp(-age * 1.15) / (1.0 + 0.8 * l) * smoothstep(0.0, 0.10, age);
    float g = exp(-x * x * 0.5);
    o.w += a * g;
    o.yz += a * g * -x * d / max(l, 0.02) * smoothstep(0.0, 0.5 * w, l);
  }
  if (uModes == 0) {
    // pitch runs from left to right: where the music sounds the film thickens, so every band of colour rises there.
    // The lift starts below and climbs, a little later the higher it gets
    float n = uTiles.x * uTiles.y, e = 0.02, pitch = (L.z + clamp(0.5 + 0.5 * p.x / (uHalf.x * 0.80), 0.0, 1.0)) / n;
    float up = p.y / uHalf.y * 0.5 + 0.5, ago = up * 0.55, tall = uLift * smoothstep(1.02, 0.45, up) * smoothstep(-0.05, 0.2, up);
    float a = hill(pitch, ago), b = hill(pitch + e / n, ago), c = hill(pitch, ago + e);
    o.x = a * tall; o.yz += vec2((b - a) / (e * uHalf.x * 1.6), (c - a) / (e * 1.1)) * tall * 0.10;
  }
  if (uModes > 0) {
    float th = atan(p.y, p.x), rr = min(r, 0.995);
    vec2 er = p / max(r, 1e-3), et = vec2(-er.y, er.x);
    for (int i = 0; i < uModes + uZero_; i++) {
      vec2 j = textureLod(uBes, vec2((rr * 255.0 + 0.5) / 256.0, (uMode[i].y + 0.5) / ${MODES}.0), 0.0).rg;
      float a = uMode[i].x * th + uMode[i].w;
      o.x += uMode[i].z * j.x * cos(a);
      o.yz += uMode[i].z * (er * j.y * cos(a) - et * j.x * uMode[i].x / max(rr, 0.04) * sin(a));
    }
  }
  fragColor = o;
}`;

// ---------------------------------------------------------------- light on the film
const LIGHT = `
uniform sampler2D uLut, uFilm, uWave;
uniform vec2 uFilmPx, uWavePx;
uniform vec3 uKey, uFill, uBg;
uniform float uGloss, uTurn, uBase;
float gGloss = 1.0;
vec4 smoothTex(sampler2D t, vec2 uv, vec2 px) {
  vec2 p = uv * px - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = (i - 0.5 + w1 / g0) / px, b = (i + 1.5 + w3 / g1) / px;
  return (textureLod(t, a, 0.0) * g0.x + textureLod(t, vec2(b.x, a.y), 0.0) * g1.x) * g0.y + (textureLod(t, vec2(a.x, b.y), 0.0) * g0.x + textureLod(t, b, 0.0) * g1.x) * g1.y;
}
/** Reflected colour for a film this thick (micrometers), seen at this angle. */
vec3 interference(float h, float c) {
  float ct = sqrt(1.0 - (1.0 - c * c) / 1.77);
  return textureLod(uLut, vec2(clamp(h * ct / ${PATH_MAX.toFixed(2)}, 0.0, 1.0) * ${(LUT_N - 1) / LUT_N} + ${0.5 / LUT_N}, 0.5), 0.0).rgb;
}
float pane(vec2 q, vec2 h, float s) { vec2 d = smoothstep(h + s, h - s, abs(q)); return d.x * d.y; }
/** The room the film mirrors: a tall window, a broad soft light, and a dim dome. */
vec3 room(vec3 r) {
  float ct = cos(uTurn), st = sin(uTurn); r = vec3(r.x * ct + r.z * st, r.y, r.z * ct - r.x * st);
  const vec3 L = vec3(-0.560, 0.545, 0.624);
  const vec3 U = vec3(0.744, 0.0, 0.668), V = vec3(-0.364, -0.838, 0.406);
  float f = dot(r, L); vec2 q = vec2(dot(r, U), dot(r, V)) / max(f, 0.05);
  float w = pane(q, vec2(0.27, 0.36), 0.05) * (1.0 - 0.75 * smoothstep(0.045, 0.012, abs(q.x))) * (1.0 - 0.75 * smoothstep(0.045, 0.012, abs(q.y + 0.08))) * step(0.05, f);
  float soft = pow(max(f * 0.5 + 0.5, 0.0), 3.0);
  float side = pow(max(dot(r, vec3(0.80, -0.25, 0.545)) * 0.5 + 0.5, 0.0), 4.0);
  return uKey * (w * 0.85 * uGloss * gGloss + 0.66 * soft) + uFill * 0.55 * side + (uKey + uFill) * (0.05 + 0.05 * r.y);
}
/** One wall of film. n points at the viewer; h thickness; fresh = colour that was just dropped. */
vec3 wall(vec3 n, float h, float fresh) {
  float c = clamp(n.z, 0.02, 1.0);
  vec3 r = vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0);
  float fr = uBase + (1.0 - uBase) * pow(1.0 - c, 1.7);
  return interference(h, c) * room(r) * fr * (1.0 + 1.9 * fresh);
}
`;

const BUBBLE_VERT = `#version 300 es
precision highp float;
precision highp int;
uniform vec4 uB[${MAXB}];     // x, y (screen heights, centre 0), radius, blur
uniform vec4 uBx[${MAXB}];    // opacity, played, 0, 0
uniform vec2 uView;
flat out int vId; flat out vec4 vB; flat out vec4 vX; out vec2 vP;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vId = gl_InstanceID; vB = uB[gl_InstanceID]; vX = uBx[gl_InstanceID];
  float k = 1.32 + vB.w;
  vP = q * k;
  gl_Position = vec4((vB.xy + q * k * vB.z) * 2.0 / uView, 0.0, 1.0);
}`;
const BUBBLE = PRELUDE.replace('in vec2 vUv;', 'flat in int vId; flat in vec4 vB; flat in vec4 vX; in vec2 vP;') + TILE + LIGHT + `
uniform vec4 uMa[${MAXB}], uMb[${MAXB}]; // how far each bubble is bent, by mode
uniform float uPx;
// the ways a drop or a bubble swings: stretched, squeezed, three-sided, four-sided
float bent(vec3 n, vec4 a, vec4 b) {
  float x2 = n.x * n.x, y2 = n.y * n.y;
  return a.x * (1.5 * y2 - 0.5) + a.y * 1.6 * n.x * n.y + a.z * 0.9 * (x2 - y2) + a.w * 1.4 * n.y * n.z
       + b.x * (2.5 * y2 - 1.5) * n.y + b.y * 1.5 * n.x * (x2 - 3.0 * y2) + b.z * (8.0 * x2 * y2 - 0.6) + b.w * 2.2 * n.x * n.z * (3.0 * y2 - 1.0);
}
void main() {
  vec4 a = uMa[vId], b = uMb[vId]; float id = float(vId);
  float r0 = length(vP); vec2 dir = vP / max(r0, 1e-4);
  float R = 1.0 + bent(vec3(dir, 0.0), a, b);
  vec2 p = vP / R; float r = length(p);
  float px = uPx / vB.z, soft = px + vB.w;
  float cover = vB.w > 0.02 ? smoothstep(1.0 + soft, 1.0 - soft, r) : clamp((1.0 - r) / px + 0.5, 0.0, 1.0);
  if (cover <= 0.0) { fragColor = vec4(0.0); return; }
  float rr = min(r, 0.9995), z = sqrt(1.0 - rr * rr); vec2 q = p * (rr / max(r, 1e-4));
  vec3 n = vec3(q, z), nb = vec3(q, -z);
  vec4 fm = smoothTex(uFilm, tileUv(q, id), uFilmPx), wv = smoothTex(uWave, tileUv(q, id), uWavePx);
  // slope of the bent ball, along the surface
  const float e = 0.03;
  float d0 = bent(n, a, b), k0 = bent(nb, a, b);
  vec3 g = vec3(bent(n + vec3(e, 0.0, 0.0), a, b), bent(n + vec3(0.0, e, 0.0), a, b), bent(n + vec3(0.0, 0.0, e), a, b)) - d0;
  vec3 gb = vec3(bent(nb + vec3(e, 0.0, 0.0), a, b), bent(nb + vec3(0.0, e, 0.0), a, b), bent(nb + vec3(0.0, 0.0, e), a, b)) - k0;
  g /= e; gb /= e; g -= n * dot(g, n); gb -= nb * dot(gb, nb);
  vec3 N = normalize(n - g - vec3(wv.yz, 0.0) * 0.38 * z), Nb = -normalize(nb - gb);
  N.z = max(N.z, 0.02); Nb.z = max(Nb.z, 0.02);
  float h = fm.r + wv.x + 0.15 * wv.w, fresh = fm.g * vX.w + 0.9 * wv.w + 0.9 * wv.x;
  vec3 col = wall(N, h, fresh);
  // the far wall, seen through the near one: its reflections are upside down
  vec4 fb = smoothTex(uFilm, tileUv(vec2(-q.x, q.y) * 0.96, id), uFilmPx);
  col += wall(Nb, fb.r, 0.0) * 0.17 * (1.0 - 0.35 * (1.0 - z));
  float edge = exp(-(1.0 - rr) / 0.018) * 0.5;
  col += interference(h * 0.9 + 0.1, 0.3) * (uKey + uFill) * 0.16 * edge;
  float body = 0.10 + 0.55 * pow(1.0 - z, 3.0);
  col *= 1.85 * (1.0 + vX.y);
  fragColor = vec4(col * cover * vX.x, cover * body * vX.x);
}`;

const FLAT = PRELUDE + TILE + LIGHT + `
uniform float uAspect, uPx, uTilt, uScale, uRing, uRoll;
void main() {
  vec2 s = (vUv - 0.5) * vec2(uAspect, 1.0);
  if (uRing > 0.5) {
    // a flat film held in a thin wire ring, seen at an angle
    vec2 q = s / uScale; float cr = cos(uRoll), sr = sin(uRoll); q = vec2(q.x * cr + q.y * sr, q.y * cr - q.x * sr);
    float ct = cos(uTilt), st = sin(uTilt);
    vec2 p = vec2(q.x, q.y / ct);
    float r1 = length(p);
    // where the line of sight meets the moving surface
    if (r1 < 1.1) for (int i = 0; i < 2 + uZero_; i++) p.y = (q.y - textureLod(uWave, tileUv(p, 0.0), 0.0).x * st * 0.6) / ct;
    float r = length(p), px = uPx / uScale;
    vec4 fm = smoothTex(uFilm, tileUv(p, 0.0), uFilmPx), wv = smoothTex(uWave, tileUv(p, 0.0), uWavePx);
    vec3 n = normalize(vec3(-wv.yz * 0.22, 1.0)); n = vec3(n.x, n.y * ct + n.z * st, n.z * ct - n.y * st);
    n.z = max(n.z, 0.05);
    float h = max(fm.r + 0.52 * wv.x, 0.0) + 0.02 + 0.08 * wv.w;
    float cover = clamp((1.0 - r1) / px * ct + 0.5, 0.0, 1.0);
    vec3 col = wall(n, max(h, 0.0), 0.6 * fm.g + 0.3 * wv.w) * 1.8;
    // liquid gathers where the film meets the wire
    float men = exp(-(1.0 - min(r1, 1.0)) / 0.02); col = mix(col, (uKey + uFill) * 0.16 * (0.6 + 0.5 * p.y), men * 0.7);
    float d = (length(vec2(q.x, q.y / ct)) - 1.012), g = ct / length(vec2(ct * p.x, p.y) / max(r1, 1e-3));
    float w = 0.013, x = d / w * mix(ct, 1.0, abs(p.x) / max(r1, 1e-3));
    float wire = clamp((w - abs(d)) / px * 0.7 + 0.5, 0.0, 1.0);
    vec3 wn = normalize(vec3(p / max(r1, 1e-3) * clamp(x, -1.0, 1.0), sqrt(max(1.0 - x * x, 0.02))));
    vec3 metal = room(vec3(2.0 * wn.z * wn.xy, 2.0 * wn.z * wn.z - 1.0)) * 0.55 + uBg * 1.5;
    vec4 o = vec4(col * cover, cover * 0.6);
    o = vec4(mix(o.rgb, metal, wire), max(o.a, wire));
    fragColor = o; return;
  }
  // close up: nothing but film, lit by a broad soft light
  vec2 p = s * 2.0 * uScale;
  vec4 fm = smoothTex(uFilm, tileUv(p, 0.0), uFilmPx), wv = smoothTex(uWave, tileUv(p, 0.0), uWavePx);
  vec3 n = normalize(vec3(-wv.yz * 0.30 + s * vec2(0.30, 0.42), 1.0));
  vec3 col = wall(n, fm.r + wv.x + 0.15 * wv.w, 0.5 * fm.g + 0.5 * wv.w) * 1.55;
  fragColor = vec4(col, 1.0);
}`;

const CLUSTER = PRELUDE + TILE + LIGHT + `
const int NB = ${MAXB};
uniform vec4 uS[NB];     // centre and radius of each bubble, in screen heights
uniform vec4 uBx[NB];
uniform int uN;
uniform float uAspect, uPx;
float power(vec3 p, int j) { vec3 d = p - uS[j].xyz; return dot(d, d) - uS[j].w * uS[j].w; }
void main() {
  vec2 s = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec3 col = vec3(0.0); float al = 0.0;
  for (int i = 0; i < uN + uZero_; i++) {
    vec4 S = uS[i]; vec2 d = s - S.xy; float r = length(d) / S.w;
    float cover = clamp((1.0 - r) * S.w / uPx + 0.5, 0.0, 1.0);
    if (cover <= 0.0) continue;
    float rr = min(r, 0.9995), z = sqrt(1.0 - rr * rr); vec2 q = d / S.w * (rr / max(r, 1e-4));
    float id = float(i);
    vec4 fm = smoothTex(uFilm, tileUv(q, id), uFilmPx), wv = smoothTex(uWave, tileUv(q, id), uWavePx);
    for (int k = 0; k < 2 + uZero_; k++) {
      float sg = k == 0 ? 1.0 : -1.0; vec3 n = vec3(q, z * sg), P = S.xyz + n * S.w;
      // only the outside of the foam is round; inside, flat walls take over
      float m = 1e3; for (int j = 0; j < uN + uZero_; j++) if (j != i) m = min(m, power(P, j) / (2.0 * uS[j].w));
      float v = clamp(m / uPx * 0.8 + 0.5, 0.0, 1.0);
      if (v <= 0.0) continue;
      vec3 N = k == 0 ? normalize(n - vec3(wv.yz, 0.0) * 0.5 * z) : -n; N.z = max(N.z, 0.02);
      gGloss = k == 0 ? 0.55 : 0.0;
      vec3 c = wall(N, fm.r + wv.x + 0.13 * wv.w, (fm.g + 0.7 * wv.w + 0.8 * wv.x) * (k == 0 ? 1.0 : 0.3)) * (k == 0 ? 1.0 : 0.42);
      // liquid collects along the seams
      c += (uKey + uFill) * 0.055 * exp(-m * m / (0.0018 * 0.0018)) * (k == 0 ? 1.0 : 0.5);
      col += c * v * cover; al = max(al, cover * v * (0.08 + 0.5 * pow(1.0 - z, 3.0)));
    }
  }
  // the flat walls two bubbles share
  for (int i = 0; i < uN + uZero_; i++) for (int j = i + 1; j < uN + uZero_; j++) {
    vec3 a = uS[i].xyz, b = uS[j].xyz, n = b - a; float l = length(n);
    if (l >= uS[i].w + uS[j].w || l < 1e-4) continue;
    n /= l; float t = 0.5 * (l + (uS[i].w * uS[i].w - uS[j].w * uS[j].w) / l);
    vec3 c = a + n * t;
    if (abs(n.z) < 0.03) continue;
    vec3 P = vec3(s, c.z - dot(s - c.xy, n.xy) / n.z);
    float m = -power(P, i) / (2.0 * uS[i].w), o = 1e3;
    for (int k = 0; k < uN + uZero_; k++) if (k != i && k != j) o = min(o, (power(P, k) - power(P, i)) / (2.0 * uS[k].w));
    m = min(m, o) * max(abs(n.z), 0.2);
    float v = clamp(m / uPx * 0.8 + 0.5, 0.0, 1.0);
    if (v <= 0.0) continue;
    vec3 N = n.z < 0.0 ? -n : n; vec2 q = (P.xy - uS[i].xy) / uS[i].w; float id = float(i);
    float h = smoothTex(uFilm, tileUv(q * 0.9, id), uFilmPx).r;
    gGloss = 0.0;
    vec3 cc = wall(N, h * 0.8 + 0.03, 0.0) * 0.85 * smoothstep(0.03, 0.15, abs(n.z));
    cc += (uKey + uFill) * 0.045 * exp(-m * m / (0.0018 * 0.0018));
    col += cc * v; al = max(al, 0.10 * v);
  }
  fragColor = vec4(col * 1.75, al);
}`;

const BACK = PRELUDE + `
uniform vec3 uBg, uKey, uFill;
uniform float uAspect;
void main() {
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec2 a = q - vec2(-0.32 * uAspect, 0.30), b = q - vec2(0.34 * uAspect, -0.28);
  fragColor = vec4(uBg * (0.8 + 0.4 * vUv.y) + uFill * 0.007 * exp(-dot(a, a) * 2.4) + uFill * 0.010 * exp(-dot(b, b) * 2.4), 1.0);
}`;

// ---------------------------------------------------------------- colour of a thin film
/** Reflected light of a soap film (n = 1.33) for every thickness, integrated over the visible spectrum, in linear sRGB. */
let bare: Float32Array | null = null;
function spectrumTable() {
  if (bare) return bare;
  const out = new Float32Array(LUT_N * 3), W = [0, 0, 0], g = (x: number, m: number, a: number, b: number) => { const t = (x - m) * (x < m ? a : b); return Math.exp(-0.5 * t * t); };
  const wl: [number, number, number, number][] = [];
  for (let l = 385; l <= 715; l += 10) {
    // the eye's response (CIE 1931, Wyman's fit)
    const x = 0.362 * g(l, 442, 0.0624, 0.0374) + 1.056 * g(l, 599.8, 0.0264, 0.0323) - 0.065 * g(l, 501.1, 0.0490, 0.0382);
    const y = 0.821 * g(l, 568.8, 0.0213, 0.0247) + 0.286 * g(l, 530.9, 0.0613, 0.0322);
    const z = 1.217 * g(l, 437, 0.0845, 0.0278) + 0.681 * g(l, 459, 0.0385, 0.0725);
    wl.push([l / 1000, x, y, z]); W[0] += x; W[1] += y; W[2] += z;
  }
  const white = [0.95047, 1, 1.08883];
  for (let i = 0; i < LUT_N; i++) {
    const d = i / (LUT_N - 1) * PATH_MAX; let X = 0, Y = 0, Z = 0;
    for (const [l, x, y, z] of wl) { const s = Math.sin(2 * Math.PI * 1.33 * d / l), r = s * s; X += r * x; Y += r * y; Z += r * z; }
    X *= white[0] / W[0]; Y *= white[1] / W[1]; Z *= white[2] / W[2];
    const c = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z];
    // colours outside the screen's range are eased toward grey instead of being cut
    const lo = Math.min(c[0], c[1], c[2]), k = lo < 0 ? 0.5 + 0.5 * Math.min(1, Y / Math.max(1e-6, Y - lo)) : 1;
    for (let j = 0; j < 3; j++) out[i * 3 + j] = Math.max(0, Y + (c[j] - Y) * k);
  }
  return (bare = out);
}

function toLab(c: ArrayLike<number>) {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]), m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]), s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab(q: number[]) {
  const l = (q[0] + 0.3963377774 * q[1] + 0.2158037573 * q[2]) ** 3, m = (q[0] - 0.1055613458 * q[1] - 0.0638541728 * q[2]) ** 3, s = (q[0] - 0.0894841775 * q[1] - 1.291485548 * q[2]) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

interface Look { kind: 'bubble' | 'ring' | 'macro' | 'cluster' | 'drift'; tiles: [number, number]; film: number }
const LOOKS: Look[] = [
  { kind: 'bubble', tiles: [1, 1], film: 640 },
  { kind: 'ring', tiles: [1, 1], film: 640 },
  { kind: 'cluster', tiles: [2, 2], film: 400 },
  { kind: 'drift', tiles: [4, 3], film: 220 },
  { kind: 'macro', tiles: [1, 1], film: 640 },
  { kind: 'cluster', tiles: [2, 1], film: 480 },
];
// the first tones of a drumhead: spokes, and where the Bessel function crosses zero
const DRUM: [number, number][] = [[0, 2.405], [1, 3.832], [2, 5.136], [0, 5.52], [3, 6.38], [1, 7.016], [4, 7.588], [2, 8.417], [5, 8.771], [3, 9.761], [6, 9.936], [4, 11.065]];

const palettes: Palette[] = [
  // background, three bands, window light, side light
  { id: 'soap', name: 'Soap', colors: ['#070914', '#ffb648', '#e03c98', '#2a78e0', '#fff0dc', '#94b8ff'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#110914', '#ffb060', '#e8446c', '#6a4ce8', '#ffe2c8', '#c090ff'], dark: true },
  { id: 'peacock', name: 'Peacock', colors: ['#03100f', '#e8c850', '#1c58d0', '#2aa692', '#eafff4', '#70c8ff'], dark: true },
  { id: 'goldleaf', name: 'Gold leaf', colors: ['#0f0a08', '#ffcc60', '#d8583a', '#8c6a4a', '#fff0d0', '#ffb488'], dark: true },
  { id: 'opal', name: 'Opal', colors: ['#12131b', '#ffc49a', '#c890e8', '#7cd4d4', '#ffffff', '#d8dcff'], dark: true },
  { id: 'petrol', name: 'Petrol', colors: ['#050508', '#e09a28', '#9a28b0', '#0a8aa0', '#ffe8f0', '#7098f8'], dark: true },
];

interface Ripple { x: number; y: number; age: number; a: number; tile: number; w: number }
class SoapFilm implements ArtworkInstance {
  private gl: GL;
  private pFlow: Program; private pPress: Program; private pProj: Program; private pDrain: Program; private pWave: Program;
  private pBubble: Program; private pFlat: Program; private pCluster: Program; private pBack: Program;
  private hear = new Hear(0.3, 0.45);
  private vel: PingPong | null = null; private prs: PingPong | null = null; private film: PingPong | null = null; private wave: Target | null = null;
  private lut: WebGLTexture; private bes: WebGLTexture; private vao: WebGLVertexArrayObject;
  private look = -1; private fresh = true; private macroW = 0;
  private col: [number, number, number][] = [];
  private t: number;
  private cool = new Float32Array(SPEC_N); private was = new Float32Array(SPEC_N); private side = 1; private gap = 0;
  private rip: Ripple[] = [];
  private trail: Trail;
  private note = new Float32Array(NOTES * 4); private noteT = new Float32Array(NOTES * 2); private notes = 0;
  private ripA = new Float32Array(RIPPLES * 4); private ripT = new Float32Array(RIPPLES * 2);
  private modeA = new Float32Array(MODES * 4); private modeAmp = new Float32Array(MODES); private modePh = new Float32Array(MODES);
  private bend = new Float32Array(MAXB * 8); private bendV = new Float32Array(MAXB * 8);
  private bub = new Float32Array(MAXB * 4); private bubX = new Float32Array(MAXB * 4); private size = new Float32Array(MAXB); private sizeV = new Float32Array(MAXB);
  private yaw = 0; private lit = new Float32Array(MAXB);
  constructor(private ctx: ArtContext) {
    const gl = this.gl = ctx.gl;
    this.pFlow = ctx.program('iris.flow', FLOW); this.pPress = ctx.program('iris.pressure', PRESSURE); this.pProj = ctx.program('iris.project', PROJECT);
    this.pDrain = ctx.program('iris.drain', DRAIN); this.pWave = ctx.program('iris.wave', WAVE);
    this.pBubble = ctx.program('iris.bubble', BUBBLE, BUBBLE_VERT); this.pFlat = ctx.program('iris.flat', FLAT); this.pCluster = ctx.program('iris.cluster', CLUSTER);
    this.pBack = ctx.program('iris.back', BACK);
    this.lut = this.table(); this.bes = this.table(); this.vao = gl.createVertexArray()!; this.trail = new Trail(gl, 128);
    this.t = (ctx.seed % 1000) * 0.17;
    // drumhead shapes: value and slope along the radius
    const b = new Float32Array(256 * MODES * 2);
    const J = (m: number, x: number) => { let s = 0; for (let i = 0; i < 48; i++) { const a = (i + 0.5) / 48 * Math.PI; s += Math.cos(m * a - x * Math.sin(a)); } return s / 48; };
    DRUM.forEach(([m, z], r) => {
      let top = 0; const v = new Float32Array(257); for (let i = 0; i <= 256; i++) { v[i] = J(m, z * i / 255); top = Math.max(top, Math.abs(v[i])); }
      for (let i = 0; i < 256; i++) { b[(r * 256 + i) * 2] = v[i] / top; b[(r * 256 + i) * 2 + 1] = (v[i + 1] - v[Math.max(0, i - 1)]) / top * 255 / (i ? 2 : 1); }
    });
    gl.bindTexture(gl.TEXTURE_2D, this.bes); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, 256, MODES, 0, gl.RG, gl.FLOAT, b);
    this.setPalette(palettes[0]);
  }
  private table() {
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  setPalette(p: Palette) {
    this.col = p.colors.map(lin);
    // The real colours, with their hue drawn toward the palette's three bands. Worked out in a perceptual space (OKLab),
    // so a band of yellow stays gold instead of going olive, and later bands keep their depth.
    const src = spectrumTable(), o = new Float32Array(LUT_N * 4), band = [this.col[1], this.col[2], this.col[3]].map(toLab);
    for (let i = 0; i < LUT_N; i++) {
      const c = toLab([src[i * 3], src[i * 3 + 1], src[i * 3 + 2]]), d = i / (LUT_N - 1) * PATH_MAX, order = 2 * 1.33 * d / 0.55;
      const ph = (order % 1) * 3, k = Math.floor(ph), f = ph - k, s = f * f * (3 - 2 * f), A = band[k % 3], B = band[(k + 1) % 3];
      // the thinnest film stays silver, and black where it is about to burst
      const on = Math.min(1, Math.max(0, (order - 0.55) / 0.5)), amt = 0.7 * on;
      const light = c[0] + (A[0] + (B[0] - A[0]) * s + 0.13 * Math.cos((order - 0.10) * Math.PI * 2) - 0.05 - c[0]) * 0.62 * on - 0.13 * (1 - on);
      const q = [light, 0, 0]; for (let j = 1; j < 3; j++) q[j] = c[j] * 1.3 * (0.4 + 0.6 * on) * (1 - amt) + (A[j] + (B[j] - A[j]) * s) * 1.4 * amt;
      if (k === 2 && order > 1) q[1] -= 0.11 * Math.sin(Math.PI * f); // blue turns to gold through green, not grey
      if (order < 1.25) { const g = Math.min(1, Math.max(0, (order - 0.62) / 0.36)) * Math.min(1, (1.25 - order) / 0.3), w = g * g * (3 - 2 * g); q[0] += (0.80 - q[0]) * w; for (let j = 1; j < 3; j++) q[j] += (band[0][j] * 0.92 - q[j]) * w; } // the first colour out of silver is a clear gold
      const r = fromLab(q); for (let j = 0; j < 3; j++) o[i * 4 + j] = Math.max(0, Math.min(1.5, r[j] * 1.25));
      o[i * 4 + 3] = 1;
    }
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, LUT_N, 1, 0, gl.RGBA, gl.FLOAT, o);
  }
  resize() { /* the film has its own size */ }
  private half(aspect: number): [number, number] { return LOOKS[this.look].kind === 'macro' ? [1.12 * aspect, 1.12] : [1.14, 1.14]; }
  private setLook(i: number, aspect: number) {
    const mw = LOOKS[i].kind === 'macro' ? Math.round(aspect * 10) : 0;
    if (i === this.look && mw === this.macroW) return;
    this.look = i; this.macroW = mw; this.fresh = true; this.rip.length = 0;
    const gl = this.gl, L = LOOKS[i], q = this.ctx.preview ? 0.5 : this.ctx.tier < 1 ? 0.7 : 1, h = Math.round(L.film * q), w = mw ? Math.round(h * Math.max(0.5, aspect)) : h;
    const W = w * L.tiles[0], H = h * L.tiles[1], fl = this.ctx.caps.floatRT;
    this.drop();
    this.film = new PingPong(gl, W, H, fl, true, true);
    this.vel = new PingPong(gl, Math.round(W / 3.4), Math.round(H / 3.4), fl); this.prs = new PingPong(gl, this.vel.w, this.vel.h, fl);
    this.wave = new Target(gl, Math.round(W / 2), Math.round(H / 2), fl);
    this.vel.clear(); this.prs.clear();
  }
  private drop() { this.vel?.dispose(); this.prs?.dispose(); this.film?.dispose(); this.wave?.dispose(); }

  /** A struck pitch: where it lands on the film. */
  private strike(k: number, s: number, L: Look, half: [number, number]) {
    const p = k / (SPEC_N - 1), n = L.tiles[0] * L.tiles[1];
    let tile = 0, x: number, y: number, r = 0.22 - 0.12 * p;
    const j = Math.sin(k * 7.13 + Math.floor(this.t * 0.7) * 2.3);
    if (n > 1) { tile = Math.min(n - 1, Math.floor(p * n)); x = 0.45 * j; y = 0.15 + 0.35 * Math.sin(k * 3.7 + this.t); r = 0.30; }
    else if (L.kind === 'macro') { x = (p * 2 - 1) * (half[0] - 0.2); y = 0.30 + 0.45 * j; r *= 1.15; }
    else { x = (p * 2 - 1) * 0.74; y = (0.18 + 0.38 * j) * Math.sqrt(1 - x * x); }
    this.side = -this.side;
    if (this.notes < NOTES) { this.note.set([x, y, r, s], this.notes * 4); this.noteT.set([tile, this.side], this.notes * 2); this.notes++; }
    if (this.rip.length >= RIPPLES) this.rip.shift();
    this.rip.push({ x, y, age: 0, a: Math.min(1, s * (1.05 - 0.3 * p)), tile, w: 0.10 - 0.05 * p });
    if (L.kind === 'drift') this.kickBend(tile, s * 1.6); else if (L.kind === 'cluster') { this.kickBend(tile, s * 0.6); this.sizeV[tile] += s * 0.5; }
  }
  private kickBend(b: number, s: number) { const a = this.t * 1.7 + b; this.bendV[b * 8] -= s * 0.55; this.bendV[b * 8 + 1] += s * 0.5 * Math.sin(a); this.bendV[b * 8 + 2] += s * 0.4 * Math.cos(a); this.bendV[b * 8 + 4] += s * 0.35 * Math.sin(a * 1.3); this.bendV[b * 8 + 6] += s * 0.3 * Math.cos(a * 0.7); }

  render(f: Frame, out: Target) {
    const gl = this.gl, P = f.params, h = this.hear, rest = f.rest ?? 0;
    h.update(f); this.trail.push(h, f.realDt);
    const half0 = Math.min(LOOKS.length - 1, Math.round(P.form ?? 0));
    this.setLook(half0, f.aspect);
    const L = LOOKS[this.look], half = this.half(f.aspect), dt = Math.min(0.04, f.dt), rdt = Math.min(0.04, f.realDt);
    this.t += dt;
    const react = (P.react ?? 0.6) * 1.6;
    // ------------------------------------------------ the music
    this.notes = 0; this.gap -= rdt;
    for (let k = 0; k < SPEC_N; k++) {
      this.cool[k] -= rdt;
      const v = h.hit[k], top = v >= (h.hit[k - 1] ?? 0) && v >= (h.hit[k + 1] ?? 0);
      if (top && v > 0.45 && v > this.was[k] + 0.03 && this.cool[k] <= 0 && this.gap <= 0) {
        this.gap = 0.07;
        this.strike(k, Math.min(1, v) * react * (0.55 + 0.45 * h.spec[k]), L, half);
        for (let j = Math.max(0, k - 5); j <= Math.min(SPEC_N - 1, k + 5); j++) this.cool[j] = 0.32;
      }
      this.was[k] = v;
    }
    for (const r of this.rip) r.age += dt;
    this.rip = this.rip.filter((r) => r.age < 2.6);
    this.rip.forEach((r, i) => { this.ripA.set([r.x, r.y, r.age, r.a], i * 4); this.ripT.set([r.tile, r.w], i * 2); });
    this.wobble(f, L, react, dt);
    // ------------------------------------------------ the film
    const film = this.film!, vel = this.vel!, prs = this.prs!, thick = 0.35 + 0.85 * (P.film ?? 0.5), stir = 0.08 + 1.0 * (P.swirl ?? 0.4) * (1 - 0.5 * rest) * (L.kind === 'ring' ? 0.35 : 1);
    const tile = (p: Program) => p.f('uTiles', L.tiles[0], L.tiles[1]).f('uHalf', half[0], half[1]);
    const notes = (p: Program) => { p.i('uNotes', this.notes); gl.uniform4fv(p.loc('uNote[0]'), this.note); gl.uniform2fv(p.loc('uNoteT[0]'), this.noteT); };
    let p = tile(this.pFlow.use().tex('uVel', vel.read.tex).tex('uFilm', film.read.tex)).f('uDt', dt).f('uStir', stir).f('uThick', thick).f('uT', this.t).f('uWall', L.kind === 'macro' ? 0 : 1);
    notes(p); blit(gl, vel.write); vel.swap();
    const tx = 1 / vel.w, ty = 1 / vel.h, cell = 2 * half[1] * L.tiles[1] / vel.h;
    for (let i = 0; i < 14; i++) { this.pPress.use().tex('uVel', vel.read.tex).tex('uP', prs.read.tex).f('uTexel', tx, ty).f('uCell', cell, cell); blit(gl, prs.write); prs.swap(); }
    this.pProj.use().tex('uVel', vel.read.tex).tex('uP', prs.read.tex).f('uTexel', tx, ty).f('uCell', cell, cell); blit(gl, vel.write); vel.swap();
    p = tile(this.pDrain.use().tex('uVel', vel.read.tex).tex('uFilm', film.read.tex)).f('uDt', dt).f('uDrain', 0.06 + 0.7 * Math.pow(P.drain ?? 0.5, 2)).f('uThick', thick).f('uT', this.t).f('uFilmPx', film.w, film.h).f('uReset', this.fresh ? 1 : 0);
    notes(p); blit(gl, film.write); film.swap(); this.fresh = false;
    p = tile(this.pWave.use().tex('uBes', this.bes)).i('uRips', this.rip.length).i('uModes', L.kind === 'ring' ? MODES : 0).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).f('uLift', 0.46 * react * (0.6 + 0.5 * f.shared.lively)).f('uRound', L.kind === 'ring' || L.kind === 'macro' ? 0 : 1);
    gl.uniform4fv(p.loc('uRip[0]'), this.ripA); gl.uniform2fv(p.loc('uRipT[0]'), this.ripT); gl.uniform4fv(p.loc('uMode[0]'), this.modeA);
    blit(gl, this.wave);
    // ------------------------------------------------ the picture
    const c = this.col, px = 1 / f.height, zoom = (P.zoom ?? 1) * (f.orbit.zoom ?? 1), fit = Math.min(1, f.aspect / 1.05);
    this.pBack.use().v3('uBg', c[0]).v3('uKey', c[4]).v3('uFill', c[5]).f('uAspect', f.aspect); blit(gl, out);
    const light = (p: Program) => tile(p.tex('uLut', this.lut).tex('uFilm', film.read.tex).tex('uWave', this.wave!.tex)).f('uFilmPx', film.w, film.h).f('uWavePx', this.wave!.w, this.wave!.h)
      .v3('uKey', c[4]).v3('uFill', c[5]).v3('uBg', c[0]).f('uGloss', (0.15 + 1.7 * (P.gloss ?? 0.5)) * (L.kind === 'ring' ? 0.3 : L.kind === 'macro' ? 0 : 1)).f('uBase', L.kind === 'ring' ? 0.42 : L.kind === 'macro' ? 0.55 : 0.28).f('uTurn', 0.8 * Math.sin(f.orbit.yaw)).f('uPx', px).f('uAspect', f.aspect);
    out.bind(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (L.kind === 'bubble' || L.kind === 'drift') {
      const n = this.place(f, L, zoom, fit);
      const p = light(this.pBubble.use()).f('uView', f.aspect, 1);
      const a = new Float32Array(MAXB * 4), b = new Float32Array(MAXB * 4); for (let i = 0; i < MAXB; i++) { for (let j = 0; j < 4; j++) { a[i * 4 + j] = 0.105 * Math.tanh(this.bend[i * 8 + j] / 0.13); b[i * 4 + j] = 0.036 * Math.tanh(this.bend[i * 8 + 4 + j] / 0.08); } }
      gl.uniform4fv(p.loc('uB[0]'), this.bub); gl.uniform4fv(p.loc('uBx[0]'), this.bubX); gl.uniform4fv(p.loc('uMa[0]'), a); gl.uniform4fv(p.loc('uMb[0]'), b);
      gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.bindVertexArray(null);
    } else if (L.kind === 'cluster') {
      this.foam(f, zoom, fit, L.tiles[0] * L.tiles[1]);
      const p = light(this.pCluster.use()).i('uN', L.tiles[0] * L.tiles[1]); gl.uniform4fv(p.loc('uS[0]'), this.bub);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      light(this.pFlat.use()).f('uRing', L.kind === 'ring' ? 1 : 0).f('uTilt', Math.max(0.05, Math.min(1.2, 0.52 + ((P.tilt ?? 0.5) - 0.5) + f.orbit.pitch + 0.05 * Math.sin(this.t * 0.21))))
        .f('uScale', L.kind === 'ring' ? 0.43 * zoom * Math.min(1, f.aspect / 0.98) : 1 / Math.max(1, zoom)).f('uRoll', 0.14 * Math.sin(this.t * 0.13) + 0.3 * Math.sin(f.orbit.yaw));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** Springs: bass bends the bubble slowly, the middle makes it three and four sided; drumhead tones for the ring. */
  private wobble(f: Frame, L: Look, react: number, dt: number) {
    const h = this.hear, quiet = 1 - (f.rest ?? 0);
    if (L.kind === 'bubble') {
      const b = this.bendV, lo = h.low * react, t = this.t;
      const push = (h.hitAt(0.06) + h.hitAt(0.16)) * react * dt * quiet;
      b[0] -= push * 2.6; b[1] += push * 2.0 * Math.sin(t * 0.9); b[2] += push * 1.6 * Math.cos(t * 0.7); b[3] += push * 1.2 * Math.sin(t * 0.5);
      const m = (h.hitAt(0.32) + h.hitAt(0.45)) * react * dt * quiet;
      b[4] += m * 2.0 * Math.sin(t * 1.3); b[5] += m * 2.0 * Math.cos(t * 1.1); b[6] += m * 1.8 * Math.sin(t * 0.8 + 1); b[7] += m * 1.5 * Math.cos(t * 0.6);
      void lo;
    }
    const n = L.kind === 'drift' ? 12 : L.kind === 'cluster' ? 4 : 1, W = [4.6, 4.1, 4.9, 3.8, 7.6, 8.3, 11, 10];
    for (let i = 0; i < n; i++) for (let j = 0; j < 8; j++) {
      const o = i * 8 + j, w = W[j] * (1 + 0.06 * i), idle = 0.012 * Math.sin(this.t * (0.5 + 0.13 * j) + i * 1.7 + j * 2.1) * (j < 4 ? 1 : 0.4);
      for (let s = 0; s < 2; s++) { const q = dt / 2; this.bendV[o] += (w * w * (idle - this.bend[o]) - 2 * 0.16 * w * this.bendV[o]) * q; this.bend[o] += this.bendV[o] * q; }
    }
    if (L.kind === 'ring') for (let i = 0; i < MODES; i++) {
      const x = (i + 0.5) / MODES, a = Math.max(h.at(x), h.at(x - 0.03), h.at(x + 0.03));
      this.modeAmp[i] = env(this.modeAmp[i], a * a * react * quiet, f.realDt, 0.09, 0.7); this.modePh[i] += dt * (1.6 + 0.42 * i);
      this.modeA.set([DRUM[i][0], i, (0.03 * (i < 3 ? 1 : 0) + 0.30 * this.modeAmp[i] * (1 - 0.03 * i)) * Math.cos(this.modePh[i]), this.t * 0.05 * (i % 2 ? 1 : -1) + i], i * 4);
    }
  }
  private place(f: Frame, L: Look, zoom: number, fit: number) {
    const t = this.t, B = this.bub, X = this.bubX;
    if (L.kind === 'bubble') {
      B.set([0.02 * Math.sin(t * 0.23), 0.015 * Math.sin(t * 0.31), 0.375 * zoom * fit, 0]); X.set([1, 0, 0, 1]); return 1;
    }
    // far ones first; low pitches are the large bubbles
    for (let i = 0; i < 12; i++) {
      const p = i / 11, s = Math.sin(i * 12.99) * 43758.5, r1 = s - Math.floor(s), s2 = Math.sin(i * 78.2) * 24634.6, r2 = s2 - Math.floor(s2);
      const depth = 0.6 + 0.7 * r2, rad = (0.175 - 0.105 * p) * depth * zoom * Math.min(1, 0.45 + 0.35 * f.aspect), span = 1.0 + 4 * rad;
      const y = ((i * 0.618 + 0.06 * r1 + t * 0.016) % 1) * span - span / 2;
      B.set([(p - 0.5) * (f.aspect - 0.12) * 0.94 + 0.05 * Math.sin(t * 0.17 * depth + i * 2) , y, rad, Math.max(0, Math.abs(depth - 0.95) - 0.16) * 0.5], i * 4);
      let v = 0; for (let k = 0; k < 5; k++) v = Math.max(v, this.hear.at((i + k / 5) / 12), this.hear.hitAt((i + k / 5) / 12));
      this.lit[i] = env(this.lit[i], v * v, f.realDt, 0.07, 0.6);
      X.set([Math.min(1, 0.45 + 0.6 * depth), 1.5 * this.lit[i] * (f.params.react ?? 0.6) - 0.28, 0, 1], i * 4);
    }
    return 12;
  }
  /** A few bubbles sharing walls. Soap films always meet at 120 degrees, which fixes how far apart the centres are. */
  private foam(f: Frame, zoom: number, fit: number, n: number) {
    const R = n === 2 ? [1.0, 0.76] : [1.0, 0.84, 0.72, 0.56], C: [number, number, number][] = [], dt = Math.min(0.04, f.dt);
    const r = R.map((x, i) => { this.sizeV[i] += (-49 * this.size[i] - 2.4 * this.sizeV[i]) * dt; this.size[i] += this.sizeV[i] * dt; return x * (1 + Math.max(-0.12, Math.min(0.16, this.size[i])) + 0.012 * Math.sin(this.t * 0.6 + i * 2)); });
    const D = (i: number, j: number) => Math.sqrt(r[i] * r[i] + r[j] * r[j] - r[i] * r[j]);
    C[0] = [0, 0, 0]; C[1] = [D(0, 1), 0, 0];
    if (n > 2) { const a = D(0, 2), b = D(1, 2), d = C[1][0], x = (a * a - b * b + d * d) / (2 * d); C[2] = [x, Math.sqrt(Math.max(0, a * a - x * x)), 0]; }
    const sit = (i: number, j: number, k: number, n: number, up: number): [number, number, number] => {
      const a = C[i], ex = nrm(sb(C[j], a)), d = len(sb(C[j], a)), ik = sb(C[k], a), ii = dt3(ex, ik), ey = nrm(sb(ik, ex.map((v) => v * ii) as V)), ez = cr(ex, ey), jj = dt3(ey, ik), ra = D(i, n), rb = D(j, n), rc = D(k, n);
      const x = (ra * ra - rb * rb + d * d) / (2 * d), y = (ra * ra - rc * rc + ii * ii + jj * jj) / (2 * jj) - ii / jj * x, z = Math.sqrt(Math.max(0, ra * ra - x * x - y * y)) * up;
      return [0, 1, 2].map((q) => a[q] + ex[q] * x + ey[q] * y + ez[q] * z) as V;
    };
    if (n > 3) C[3] = sit(0, 1, 2, 3, 1);
    this.yaw += dt * 0.07;
    const ya = (n === 2 ? 0.35 + 0.55 * Math.sin(this.yaw * 1.6) : this.yaw) + f.orbit.yaw, pi = 0.35 + 0.12 * Math.sin(this.t * 0.11) + f.orbit.pitch, cy = Math.cos(ya), sy = Math.sin(ya), cp = Math.cos(pi), sp = Math.sin(pi), k = (n === 2 ? 0.285 : 0.30) * zoom * fit;
    let m: V = [0, 0, 0], w = 0; C.forEach((c, i) => { const q = R[i] ** 3; w += q; m = [m[0] + c[0] * q, m[1] + c[1] * q, m[2] + c[2] * q]; });
    C.forEach((c, i) => { const x = c[0] - m[0] / w, y = c[1] - m[1] / w, z = c[2] - m[2] / w, x1 = x * cy + z * sy, z1 = z * cy - x * sy; this.bub.set([x1 * k, (y * cp - z1 * sp) * k, (y * sp + z1 * cp) * k, r[i] * k], i * 4); });
  }
  dispose() { const gl = this.gl; this.drop(); this.trail.dispose(); gl.deleteTexture(this.lut); gl.deleteTexture(this.bes); gl.deleteVertexArray(this.vao); }
}
type V = [number, number, number];
const sb = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dt3 = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a: V) => Math.sqrt(dt3(a, a)), nrm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cr = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export const iris: ArtworkDef = {
  id: 'iris',
  name: 'Soap Film',
  collection: 'Form',
  blurb: 'A soap bubble floating in the dark. Its colors come from how thick the film is. Low notes sit on the left and high ones on the right, and the bands rise where the music sounds. The bass makes the bubble wobble.',
  palettes,
  roles: ['Background', 'First band', 'Second band', 'Third band', 'Window light', 'Side light'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'What the film is stretched over', min: 0, max: 5, step: 1, default: 0, hidden: true },
    { id: 'react', label: 'Touch', hint: 'How strongly notes strike the film', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'film', label: 'Thickness', hint: 'Thin film is silver and gold, thick film has many bands of color', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'swirl', label: 'Swirl', hint: 'How much the film is stirred', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'drain', label: 'Drain', hint: 'How quickly color sinks back into level bands', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'gloss', label: 'Window', hint: 'How bright the window is that the film mirrors', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or farther', min: 0.7, max: 1.6, step: 0.01, default: 1, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look at the ring from the front or along the film', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera', when: (p) => Math.round(p.form ?? 0) === 1 },
  ],
  finish: { grain: 0.04, bloom: 0.09, vignette: 0.2, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new SoapFilm(ctx),
  draggable: true,
  variants: [
    { name: 'Bubble', params: { form: 0 }, palette: 'soap' },
    { name: 'Close up', params: { form: 4, swirl: 0.55 }, palette: 'soap' },
    { name: 'Pair', params: { form: 5 }, palette: 'dusk' },
    { name: 'Foam', params: { form: 2 }, palette: 'soap' },
    { name: 'Ring', params: { form: 1 }, palette: 'peacock' },
    { name: 'Drifting', params: { form: 3 }, palette: 'petrol' },
  ],
};
