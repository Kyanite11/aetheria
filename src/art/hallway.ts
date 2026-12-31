// Hallway: a slow walk through architecture that is lit by the music. Every arch
// has lamps hidden in its reveal, one for each pitch: low notes at the foot, high
// ones at the crown, the same left and right. What the music plays now lights the
// arch in front of you, and that light then travels down the hall, arch by arch,
// into the haze. A polished floor or still water doubles it.
//
// How it is drawn: the hall is a row of walls with openings, so a ray is followed
// from wall to wall with exact distances to the outline of each opening. Edges are
// blended by the size of a pixel, which makes them perfectly smooth, and the same
// width blurs the reflections with distance. The floor is a mirror: below it the
// hall is simply looked up upside down.

import { PRELUDE, blit, type GL, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env } from '../audio/features';
import { Hear } from './lib/hear';

const ROWS = 512, RATE = 60, NP = 64;
const FORMS = ['Nave', 'Light frames', 'Moon gates', 'Colonnade', 'Doors', 'Windows'];

const FRAG = PRELUDE + `
uniform sampler2D uMusic;      // pitch across, time down: soft level, struck, very soft level
uniform vec2 uHead;
uniform int uForm, uN;
uniform float uAspect, uFov, uPx, uFirst, uIdx, uBay, uThick, uWave, uHaze, uGloss, uTime, uIdle, uNarrow;
uniform vec3 uRo, uTurn;
uniform vec3 uBg, uLow, uHigh, uStone, uSky;

vec3 music(float pitch, float ago) {
  float r = uHead.x - 1.0 - max(ago, 0.0) * ${RATE.toFixed(1)};
  return textureLod(uMusic, vec2((clamp(pitch, 0.0, 1.0) * ${(NP - 1).toFixed(1)} + 0.5) / ${NP.toFixed(1)}, (r + 0.5) / uHead.y), 0.0).rgb;
}
vec3 tone(float s) { return mix(uLow, uHigh, smoothstep(0.02, 0.92, s)); }

// the outline of an opening: x = distance (positive inside the wall), y = pitch along it, 0 at the foot .. 1 at the crown
vec2 outline(vec2 p, float grow) {
  float a = uNarrow + grow, ax = abs(p.x);
  if (uForm == 0) {
    float c = 0.62 * uNarrow, h = 1.55;
    float d = p.y > h ? length(vec2(ax + c, p.y - h)) - (a + c) : ax - a;
    return vec2(d, p.y / (h + 1.5 * uNarrow));
  }
  if (uForm == 1) {
    float H = 2.05 + grow, r = 0.05;
    vec2 q = vec2(ax - a + r, p.y - H + r);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    return vec2(d, (min(p.y, H) + (p.y > H - 0.3 || q.y > q.x ? max(0.0, a - ax) * 0.7 : 0.0)) / (H + 0.7 * a));
  }
  // a full circle that just clears the water
  float R = 1.12 * uNarrow;
  vec2 q = p - vec2(0.0, R + 0.07);
  return vec2(length(q) - (R + grow), 0.5 + atan(q.y, abs(q.x) + 1e-3) / 3.14159);
}

void main() {
  vec2 sp = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0) * uFov;
  float cr = cos(uTurn.z), sr = sin(uTurn.z);
  sp = vec2(sp.x * cr - sp.y * sr, sp.x * sr + sp.y * cr);
  vec3 rd = vec3(sp.x + uTurn.x, sp.y + uTurn.y, 1.0);    // z = 1, so distances are measured along the hall
  float tf = rd.y < -1e-4 ? -uRo.y / rd.y : 1e6;
  vec3 col = vec3(0.0), T = vec3(1.0);
  bool under = false;
  float rl = length(rd);

  // the floor itself: light that spills out of the nearest arches, and how much it mirrors
  vec3 floorCol = vec3(0.0); float mirror = 0.0;
  vec2 wob = vec2(0.0);
  if (tf < 200.0) {
    vec3 F = uRo + rd * tf;
    float fz = (tf - uFirst) / uBay;
    vec3 E = vec3(0.0);
    for (int j = 0; j < 4 + uZero_; j++) {
      float b = floor(fz) - 1.0 + float(j), dz = (fz - b) * uBay - uThick * 0.5;
      float ago = max(0.0, uFirst + b * uBay - uBay) / uWave, near = 1.0 / (1.0 + 3.2 * dz * dz);
      float edge = abs(F.x) - uNarrow;
      vec3 lo = music(0.06, ago), mi = music(0.45, ago), hi = music(0.85, ago);
      E += near * (tone(0.05) * (lo.r + 0.8 * lo.g) * exp(-abs(edge) * 1.6) + tone(0.45) * (mi.b + 0.4 * mi.g) * 0.35 + tone(0.85) * hi.b * 0.22);
    }
    float fr = pow(1.0 - clamp(-rd.y / rl, 0.0, 1.0), 5.0);
    if (uForm == 0 || uForm == 1) {
      // large stone slabs with hair-thin joints
      vec2 g = vec2(F.x / 0.8 + 0.5, (tf + uIdx * uBay - uFirst) / (uBay * 0.5));
      vec2 jw = vec2(uPx * tf / 0.8, uPx * tf * tf / max(uRo.y, 0.1) / (uBay * 0.5));
      vec2 e = abs(fract(g) - 0.5);
      vec2 jn = smoothstep(vec2(0.5) - vec2(0.006) - jw * 1.5, vec2(0.5) - vec2(0.004), e) * clamp(vec2(0.012) / (jw + 0.012), 0.0, 1.0);
      floorCol = uStone * E * 0.42 * (1.0 - 0.55 * max(jn.x, jn.y));
      mirror = mix(0.10, 0.95, fr) + 0.30 * uGloss;
      mirror *= 1.0 - 0.4 * max(jn.x, jn.y);
    } else {
      // still water: long, slow ripples that calm down with distance
      vec2 q = F.xz + vec2(0.0, uIdx * uBay - uFirst);
      q.y = F.x * 0.0 + tf + uIdx * uBay - uFirst;
      float amp = 0.005 * (1.0 - 0.6 * uGloss) / (1.0 + 0.10 * tf * tf);
      wob = amp * vec2(sin(q.x * 7.0 + q.y * 3.1 + uTime * 1.1) + sin(q.x * 3.1 - q.y * 6.7 - uTime * 0.8), sin(q.y * 9.0 + q.x * 2.0 - uTime * 1.3) + sin(q.y * 5.3 - q.x * 4.1 + uTime * 0.9));
      floorCol = uBg * 0.10 + E * uStone * 0.05;
      mirror = mix(0.30, 0.98, fr) + 0.25 * uGloss;
    }
    mirror = min(mirror, 0.96);
  }

  // the end of the hall: a glow in the haze
  vec2 v = rd.xy / max(uFov, 0.2);
  vec3 air = uBg * 0.9 + uSky * (0.015 + 0.36 * exp(-dot(v, v) * 18.0));
  if (uForm == 3) { float y = abs(rd.y); air = uBg * 0.8 + uSky * (0.50 * exp(-y * 5.5) + 0.10 * exp(-y * 1.6) + 0.25 * exp(-dot(v, v) * 3.0)); }
  for (int k = 0; k < uN + uZero_; k++) {
    float t = uFirst + float(k) * uBay;
    if (!under && t > tf) { float ff = exp(-tf * uHaze); col += T * mix(air, floorCol, ff); T *= mirror * ff; under = true; rd.xy += wob; }
    if (T.g + T.r + T.b < 0.012) break;
    vec2 p = uRo.xy + rd.xy * t, p2 = uRo.xy + rd.xy * (t + uThick);
    // (a ray that meets the floor inside the wall has met its sill first, so p2 stays below)
    p.y = abs(p.y); if (under) p2.y = abs(p2.y);
    float w = uPx * t * 0.75 + (under ? (0.030 - 0.022 * uGloss) * (t - tf) * 0.35 : 0.0);
    float fog = exp(-t * uHaze), ago = max(0.0, t - uBay) / uWave;
    vec2 A, B; float cov, cov2, f;
    vec3 surf, inner, glow;
    if (uForm == 3) {
      // two rows of columns; each pair is one pitch, low in front, high far away, and the light climbs as high as it plays
      float r = 0.17, x0 = uNarrow * 1.25, u = (abs(p.x) - x0) / r, H = 2.6;
      float pitch = clamp((t - uBay * 0.6) / (uBay * 11.0), 0.0, 1.0);
      vec3 m = (music(pitch, 0.0) + music(pitch, 0.04) + music(pitch, 0.08) + music(pitch, 0.12)) * 0.25;
      float base = smoothstep(0.16, 0.06, p.y) * 0.25 + smoothstep(H - 0.22, H - 0.05, p.y) * 0.22;
      float d = max(r * (abs(u) - 1.0 - base), p.y - H);
      cov = 1.0 - smoothstep(-w, w, d); cov2 = 0.0; f = 0.0;
      float n = clamp(u / (1.0 + base), -1.0, 1.0), lim = sqrt(max(0.0, 1.0 - n * n));
      float hgt = 0.10 + 2.1 * clamp(m.r * 1.1 + 0.25 * m.g, 0.0, 1.0);
      float lit = 1.0 - smoothstep(-0.30, 0.05 + w, p.y - hgt);
      float crest = exp(-abs(p.y - hgt) * 14.0);
      vec3 c = tone(pitch);
      surf = uStone * (0.04 + 0.10 * n * n) * (uSky * 0.6 + uBg) + c * lit * (0.22 + 0.78 * lim) * (0.45 + 0.75 * p.y / max(hgt, 0.2)) * 1.1 + mix(c, vec3(1.0, 0.95, 0.88), 0.4) * crest * lim * (0.35 + 0.9 * m.g);
      inner = vec3(0.0);
      glow = c * exp(-max(d, 0.0) * 5.0) * (1.0 - smoothstep(-0.2, 0.5, p.y - hgt)) * (0.10 + 0.30 * m.g) * smoothstep(-0.02, 0.5, p.y);
    } else {
      float splay = uForm == 0 ? 0.20 : 0.0;
      A = outline(p, splay); B = outline(p2, 0.0);
      cov = smoothstep(-w, w, A.x);
      cov2 = smoothstep(-w, w, B.x) * (1.0 - cov);
      f = clamp(-A.x / max(B.x - A.x, 1e-4), 0.0, 1.0);
      vec3 m = music(B.y, ago), mp = music(A.y, max(0.0, t - 2.0 * uBay) / uWave);
      vec3 c = tone(B.y), cp = tone(A.y);
      float on = 1.5 * m.r * sqrt(m.r) + 0.5 * m.g + uIdle, onp = 1.5 * mp.r * sqrt(mp.r) + 0.5 * mp.g + 0.08 * mp.b + uIdle;
      // the front of this wall is lit by the lamps behind the arch before it
      float e = max(A.x, 0.0);
      surf = uStone * cp * onp * (0.10 + 0.95 * exp(-e * 1.7)) * 0.62;
      // the reveal: a soft wash from the hidden lamp, and the lamp's own line, bright while a note is struck
      float line = exp(-abs(f - 0.55) * 7.0), hair = smoothstep(0.075, 0.03, abs(f - 0.55));
      float steps = uForm == 0 ? 0.72 + 0.28 * smoothstep(0.1, 0.35, abs(fract(f * 3.0) - 0.5) * 2.0) : 1.0;
      inner = uStone * c * on * (0.10 + 0.65 * line) * steps + c * hair * (0.07 + 1.1 * m.r * m.r + 1.8 * m.g);
      glow = c * (0.09 * m.r + 0.20 * m.g + 0.05 * uIdle) * exp(-abs(B.x) * 4.5);
    }
    col += T * cov * mix(air, surf, fog);
    T *= 1.0 - cov;
    col += T * cov2 * mix(air, inner, fog);
    T *= 1.0 - cov2;
    col += T * glow * fog;
  }
    col += T * air;
  col = col / (1.0 + max(col - 0.85, 0.0) * 0.6);
  fragColor = vec4(col, 1.0);
}`;

// The default hall: a vaulted corridor seen dead straight, with a door on both sides of every bay.
// Each door is one pitch. It is worked out on the processor (how far it is open, how bright the room behind it is).
const DOORS = PRELUDE + `
uniform vec4 uDoor[24];      // left and right door of each bay from the viewer on: opening 0..1, light, struck, pitch
uniform int uWin;            // 1: tall windows that fill with light instead of doors
uniform float uAspect, uFov, uPx, uCam, uBay, uHaze, uGloss, uHalf;
uniform vec3 uRo, uTurn, uBg, uLow, uHigh, uStone, uSky;
const float HW = 1.42;       // where the wall ends and the vault begins
vec3 tone(float s) { return mix(uLow, uHigh, smoothstep(0.02, 0.92, s)); }
vec4 door(float bay, float side) {
  int i = int(bay) * 2 + (side > 0.0 ? 1 : 0);
  return bay < 0.0 || bay > 11.0 ? vec4(0.0) : uDoor[clamp(i, 0, 23)];
}
float box1(float x, float h, float s) { return smoothstep(h + s, h - s, abs(x)); }
// light that falls from the doors around on a point of the hall (kind: 0 floor, 1 wall, 2 vault)
vec3 spill(vec3 P, int kind, float side) {
  vec3 E = vec3(0.0);
  float b0 = floor(P.z / uBay);
  for (int i = 0; i < 6 + uZero_; i++) {
    float s = (i & 1) == 0 ? -1.0 : 1.0, b = b0 + float(i / 2) - 1.0;
    vec4 d = door(b, s);
    float dz = P.z - (b + 0.5) * uBay, dx = uHalf - s * P.x, ow = 0.33 * d.x, e;
    if (kind == 0) {
      // the fan of light on the floor, sharp at the sill and soft further out
      float W = ow + dx * 0.34, soft = 0.012 + 0.30 * dx * (0.4 + d.x);
      e = box1(dz, W, soft) * ow / (ow + 0.30 * dx) * 1.5 / (1.0 + 0.5 * dx * dx) * smoothstep(-0.02, 0.03, dx);
      e += 0.10 * d.x * exp(-dz * dz * 1.2);
    } else if (kind == 1) {
      e = s == side ? 0.05 * exp(-abs(dz) * 2.2) : 0.26 * d.x * exp(-dz * dz * 1.3 - (P.y - 0.55) * (P.y - 0.55) * 0.7);
    } else e = 0.13 * d.x * exp(-dz * dz * 0.8) * (1.0 + 0.5 * s * -P.x);
    E += mix(tone(d.w), vec3(1.0, 0.92, 0.82), 0.22) * d.y * e;
  }
  return E;
}
void main() {
  vec2 sp = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0) * uFov;
  vec3 rd = vec3(sp + uTurn.xy, 1.0), ro = uRo;
  vec2 v = rd.xy / uFov;
  vec3 air = uBg * 0.9 + uSky * (0.015 + 0.36 * exp(-dot(v, v) * 18.0));
  vec3 col = vec3(0.0); float T = 1.0, w = uPx, tf = 0.0;
  // the floor, once: its own light, then the hall mirrored in it
  float tw = (uHalf - sign(rd.x) * ro.x) / max(abs(rd.x), 1e-4);
  if (rd.y < 0.0 && -ro.y / rd.y < tw) {
    tf = -ro.y / rd.y;
    vec3 P = ro + rd * tf; P.z += uCam;
    // large tiles in two tones, filtered by the size of a pixel
    vec2 g = vec2(P.x, P.z) / 0.5, fw = uPx * vec2(tf, tf * tf / ro.y) / 0.5 + 0.004;
    vec2 tri = abs(fract(g * 0.5) - 0.5) * 2.0 - 0.5, q = clamp(tri / fw, -0.5, 0.5) * 2.0 * (1.0 - smoothstep(0.25, 1.1, fw));
    float tile = 0.5 + 0.5 * q.x * q.y;
    float fr = pow(1.0 - clamp(-rd.y / length(rd), 0.0, 1.0), 5.0), fog = exp(-tf * uHaze);
    col = mix(air, uStone * mix(0.42, 1.0, tile) * (spill(P, 0, 0.0) + 0.006), fog);
    T = fog * min(0.92, mix(0.08, 0.80, fr) + 0.30 * uGloss) * mix(1.0, 0.86, tile);
    rd.y = -rd.y; ro.y = -ro.y;
  }
  float yw = ro.y + rd.y * tw, t = tw; bool vault = yw > HW;
  if (vault) {
    vec2 o = vec2(ro.x, ro.y - HW); float a = dot(rd.xy, rd.xy), b = dot(o, rd.xy), c = dot(o, o) - uHalf * uHalf;
    t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  }
  t = min(t, 400.0);
  vec3 P = ro + rd * t; P.z += uCam;
  float side = P.x < 0.0 ? -1.0 : 1.0, fog = exp(-t * uHaze);
  // the footprint of a pixel along the hall and up the wall; reflections get softer with distance
  float rough = tf > 0.0 ? (0.045 - 0.036 * uGloss) * (t - tf) : 0.0;
  float wz = uPx * t * t / uHalf + rough * 2.0, wy = uPx * t + rough;
  float bay = floor(P.z / uBay), dz = P.z - (bay + 0.5) * uBay;
  vec3 stone = uStone, surf;
  // a flat rib between the bays runs up the wall and over the vault
  float rb = uBay * 0.5 - abs(dz), rib = smoothstep(0.085 + wz, 0.085 - wz, rb), ribEdge = exp(-abs(rb - 0.085) / (0.012 + wz)) * 0.012 / (0.012 + wz);
  vec3 E = spill(P, vault ? 2 : 1, side) + 0.005 + uSky * 0.010;
  if (uWin == 1) E *= 0.55;
  if (vault) {
    surf = stone * E * (1.0 + 0.35 * rib) + stone * E * ribEdge * 0.8;
    float cor = exp(-(P.y - HW) / (0.03 + wy)); surf *= 1.0 - 0.5 * cor;
  } else {
    float y = P.y;
    surf = stone * E * (1.0 + 0.35 * rib + 0.8 * ribEdge);
    // skirting and cornice
    float sk = smoothstep(0.13 + wy, 0.13 - wy, y), cn = smoothstep(HW - 0.10 - wy, HW - 0.10 + wy, y);
    surf *= 1.0 - 0.25 * sk + 0.5 * cn; surf += stone * E * exp(-abs(y - 0.13) / (0.008 + wy)) * 0.008 / (0.008 + wy);
    // the doorway: round at the top, set back in the wall
    vec4 d = door(bay, side); vec3 c = tone(d.w);
    float r = 0.33, h = uWin == 1 ? 1.02 : 0.92, base = uWin == 1 ? 0.22 : 0.0;
    float wn = max(wz, wy), sd = y > h ? length(vec2(dz, y - h)) - r : max(abs(dz) - r, base - y);
    float casing = smoothstep(wn, -wn, abs(sd - 0.035) - 0.035);
    surf = mix(surf, surf * 1.5 + stone * c * d.y * 0.10, casing);
    // light that leaks onto the wall around it
    surf += stone * c * d.y * (0.05 + 0.25 * d.x) * exp(-max(sd, 0.0) * 5.0) * 0.5;
    float in1 = smoothstep(wn, -wn, sd);
    // look on into the depth of the wall
    float deep = 0.055 * t / uHalf, dz2 = dz + deep, y2 = P.y + rd.y * 0.055 / max(abs(rd.x), 1e-3);
    float sd2 = y2 > h ? length(vec2(dz2, y2 - h)) - r : max(abs(dz2) - r, base - y2);
    float in2 = smoothstep(wn, -wn, sd2);
    vec3 room, jamb;
    if (uWin == 1) {
      // glass that fills with light from the sill up, as high as its pitch plays
      float top = base + 0.03 + (h + r - base) * d.x, lit = 1.0 - smoothstep(-0.22, 0.04 + wy, y2 - top), crest = exp(-abs(y2 - top) * 16.0);
      room = c * (0.035 + 1.05 * lit * (0.45 + 0.55 * smoothstep(base, top, y2)) + crest * (0.15 + 0.8 * d.z));
      jamb = stone * c * (0.02 + 0.55 * d.y * (1.0 - smoothstep(-0.2, 0.3, y - top)));
    } else {
      // two leaves slide apart: the gap is the light of the room behind
      float gap = 0.012 + r * d.x, open = smoothstep(wz, -wz, abs(dz2) - gap) * min(1.0, gap / (0.5 * wz) );
      float panel = exp(-abs(abs(abs(dz2) - 0.175) - 0.105) / (0.008 + wz)) * 0.008 / (0.008 + wz) * step(0.1, y2);
      vec3 leaf = stone * (0.022 + E * 0.30) * (1.0 - 0.45 * panel) + stone * c * d.y * 0.22 * exp(-(abs(dz2) - gap) * 9.0);
      float core = exp(-(y2 - 0.42) * (y2 - 0.42) * 3.2 - dz2 * dz2 * 7.0);
      vec3 lamp = mix(c, vec3(1.0, 0.86, 0.68), 0.06 + (0.45 + 0.2 * d.z) * core) * d.y * (0.30 + 0.75 * core);
      room = mix(leaf, lamp, open);
      jamb = stone * c * d.y * (0.03 + 0.50 * d.x) * (0.45 + 0.55 * exp(-(y - 0.5) * (y - 0.5) * 2.0));
    }
    surf = mix(surf, mix(jamb, room, in2), in1);
  }
  surf = surf / (1.0 + max(surf - 0.85, 0.0) * 0.6);
  col += T * mix(air, surf, fog);
  fragColor = vec4(col, 1.0);
}`;

const palettes: Palette[] = [
  // background, low notes, high notes, stone, the glow at the end
  { id: 'amber', name: 'Candlelight', colors: ['#0d0806', '#e2622c', '#ffd9a0', '#d8c2a6', '#c9783c'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#0b0914', '#e0567c', '#8fc4f2', '#cfc4d8', '#d9807a'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#050e0c', '#1f9c7c', '#e4f2c8', '#c2d4c8', '#7fb79a'], dark: true },
  { id: 'gallery', name: 'Alabaster', colors: ['#0c0b0a', '#c79a6c', '#fff3e0', '#e0d8cc', '#cdb594'], dark: true },
  { id: 'cobalt', name: 'Cobalt', colors: ['#060913', '#3458d8', '#ffb48a', '#c0c8dc', '#8c7cc0'], dark: true },
  { id: 'blue', name: 'Blue hour', colors: ['#080b18', '#ff7a34', '#ffe0a8', '#b4bcd4', '#4a68b0'], dark: true },
  { id: 'rose', name: 'Rose window', colors: ['#0e070c', '#8a3fd0', '#ff9f8a', '#dcc6d0', '#d0607e'], dark: true },
];

/** The last seconds of the music, blurred over the pitches so it reads as light and not as bars. */
class Light {
  tex: WebGLTexture; private t = 0; private wrote = -1; private row = new Float32Array(NP * 4);
  constructor(private gl: GL) {
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, NP, ROWS, 0, gl.RGBA, gl.FLOAT, new Float32Array(NP * ROWS * 4));
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  }
  push(h: Hear, dt: number) {
    this.t += Math.min(dt, 0.1);
    const to = Math.floor(this.t * RATE), gl = this.gl, r = this.row;
    if (to === this.wrote) return;
    const blur = (a: Float32Array, k: number, s: number) => { let m = 0, w = 0; const n = Math.ceil(s * 2.5); for (let j = -n; j <= n; j++) { const g = Math.exp(-0.5 * (j / s) * (j / s)); m += g * a[Math.min(NP - 1, Math.max(0, k + j))]; w += g; } return m / w; };
    for (let k = 0; k < NP; k++) {
      // lamps take a moment to warm up, so nothing ever snaps on
      const o = k * 4;
      r[o] = env(r[o], Math.min(1.2, blur(h.spec, k, 1.6) * 1.25), dt, 0.08, 0.06); r[o + 1] = env(r[o + 1], Math.min(1.2, blur(h.hit, k, 1.3) * 1.1), dt, 0.08, 0.06); r[o + 2] = env(r[o + 2], blur(h.spec, k, 6) * 1.3, dt, 0.08, 0.06);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (let i = Math.max(this.wrote + 1, to - ROWS + 1); i <= to; i++) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i % ROWS, NP, 1, gl.RGBA, gl.FLOAT, r);
    this.wrote = to;
  }
  get head(): [number, number] { return [(this.t * RATE) % ROWS, ROWS]; }
  dispose() { this.gl.deleteTexture(this.tex); }
}

class Hallway implements ArtworkInstance {
  private p: Program; private d: Program; private light: Light; private doors = new Float32Array(96); private at = -1; private hear = new Hear(0.42, 0.5);
  private pal = palettes[0]; private z = 0.4; private sway = 0; private pace = 0;
  constructor(private ctx: ArtContext) { this.p = ctx.program('hallway.arches', FRAG); this.d = ctx.program('hallway.doors', DOORS); this.light = new Light(ctx.gl); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const P = f.params, H = this.hear;
    H.update(f); this.light.push(H, f.realDt);
    const form = Math.max(0, Math.min(FORMS.length - 1, Math.round(P.style ?? 4)));
    const bay = [1.75, 1.35, 1.7, 1.5, 1.55, 1.15][form] * (0.7 + 0.6 * (P.bays ?? 0.5)), thick = [0.42, 0.34, 0.38, 0.2][form] ?? 0;
    this.pace = env(this.pace, (0.12 + 0.85 * (P.speed ?? 0.4)) * (0.55 + 0.75 * H.energy), f.realDt, 1.2, 1.8);
    this.z += f.dt * this.pace * f.motion;
    this.sway += f.dt * 0.22 * f.motion;
    const idx = Math.floor(this.z / bay), first = bay - (this.z - idx * bay) + 0.02;
    const sw = (P.sway ?? 0.4), fov = (0.92 - 0.5 * (P.zoom ?? 0.45)) * (f.aspect < 1 ? 1.12 : 1);
    const eye = form === 2 ? 0.85 + 0.6 * (P.height ?? 0.4) : 0.42 + 0.95 * (P.height ?? 0.4);
    const c = this.pal.colors.map(lin);
    if (form >= 4) { this.walkDoors(f, form, bay, idx, fov, eye, c, out); return; }
    this.p.use().tex('uMusic', this.light.tex).f('uHead', ...this.light.head)
      .i('uForm', form).i('uN', this.ctx.preview ? 14 : 22).f('uAspect', f.aspect).f('uFov', fov).f('uPx', (2 * fov) / f.height)
      .f('uFirst', first).f('uIdx', idx % 1000).f('uBay', bay).f('uThick', thick).f('uWave', 2.5 + 11 * (P.wave ?? 0.4))
      .f('uHaze', (0.03 + 0.16 * (P.haze ?? 0.4)) * (form === 3 ? 1.7 : 1)).f('uGloss', P.reflect ?? 0.6).f('uTime', f.time).f('uIdle', 0.03 + 0.02 * H.energy + 0.08 * (f.rest ?? 0))
      .f('uNarrow', 0.78 + 0.5 * (P.width ?? 0.45))
      .f('uRo', sw * 0.22 * Math.sin(this.sway), eye + sw * 0.03 * Math.sin(this.sway * 1.7), 0)
      .f('uTurn', -sw * 0.07 * Math.sin(this.sway + 0.5), (1.02 - eye) * 0.12 + 0.05, sw * 0.02 * Math.sin(this.sway * 0.8))
      .v3('uBg', c[0]).v3('uLow', c[1]).v3('uHigh', c[2]).v3('uStone', c[3]).v3('uSky', c[4] ?? c[1]);
    blit(this.ctx.gl, out);
  }
  /** Doors and windows: each one listens to its own few pitches, low ones close by and high ones further down the hall. */
  private walkDoors(f: Frame, form: number, bay: number, idx: number, fov: number, eye: number, c: number[][], out: Target) {
    const P = f.params, H = this.hear, D = this.doors, sw = P.sway ?? 0.4, cam = this.z - idx * bay;
    // a bay was passed: every door moves one place closer
    if (this.at >= 0 && idx > this.at) { const k = Math.min(12, idx - this.at) * 8; D.copyWithin(0, k); D.fill(0, 96 - k); }
    this.at = idx;
    for (let i = 0; i < 12; i++) for (let s = 0; s < 2; s++) {
      const o = (i * 2 + s) * 4, far = ((i + 0.5) * bay - cam - 1.0) / bay, pitch = 1 - Math.pow(1 - Math.min(1, Math.max(0, (far * 2 + s) / 13)), 1.6);
      const k0 = Math.max(0, Math.floor(pitch * 63 - 2.6)), k1 = Math.min(63, k0 + 5);
      let v = 0, h = 0;
      for (let k = k0; k <= k1; k++) { v = Math.max(v, H.spec[k]); h = Math.max(h, H.hit[k]); }
      const x = Math.min(1, Math.max(0, v - 0.16) / 0.72);
      // without music a slow wave of light still wanders down the hall
      const calm = 0.42 * (f.rest ?? 0) * Math.pow(0.5 + 0.5 * Math.sin(this.sway * 2.4 - (i + idx) * 0.8 - s * 0.5), 2);
      const t = Math.max(calm, Math.min(1, x * x * (3 - 2 * x) * 0.85 + 0.35 * h));
      D[o] = env(D[o], t, f.realDt, 0.10, 0.8);
      D[o + 1] = env(D[o + 1], 0.10 + 0.95 * t + 0.2 * h, f.realDt, 0.09, 0.9);
      D[o + 2] = env(D[o + 2], h, f.realDt, 0.03, 0.6);
      D[o + 3] = pitch;
    }
    this.d.use().f('uAspect', f.aspect).f('uFov', fov).f('uPx', (2 * fov) / f.height).f('uCam', cam).f('uBay', bay).i('uWin', form === 5 ? 1 : 0)
      .f('uHaze', 0.03 + 0.16 * (P.haze ?? 0.4)).f('uGloss', P.reflect ?? 0.6).f('uHalf', 0.72 + 0.6 * (P.width ?? 0.45))
      .f('uRo', sw * 0.12 * Math.sin(this.sway), eye + sw * 0.03 * Math.sin(this.sway * 1.7), 0).f('uTurn', -sw * 0.04 * Math.sin(this.sway + 0.5), (1.02 - eye) * 0.12 + 0.02, 0)
      .v3('uBg', c[0]).v3('uLow', c[1]).v3('uHigh', c[2]).v3('uStone', c[3]).v3('uSky', c[4] ?? c[1]).v4('uDoor', D);
    blit(this.ctx.gl, out);
  }
  dispose() { this.light.dispose(); }
}

export const hallway: ArtworkDef = {
  id: 'hallway',
  name: 'Hallway',
  collection: 'Form',
  blurb: 'A slow walk through halls lit by the music. Low notes light the feet of the arches, high notes the tops, and the light runs away down the hall.',
  palettes,
  roles: ['Background', 'Low notes', 'High notes', 'Stone', 'Far glow'],
  tint: 2,
  controls: [
    { id: 'style', label: 'Architecture', hint: 'What the hall is built of', min: 0, max: 5, step: 1, default: 4, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'speed', label: 'Walking pace', hint: 'How fast you move through the hall', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'wave', label: 'Light speed', hint: 'How fast the music runs away down the hall', min: 0, max: 1, step: 0.01, default: 0.4, when: (p) => Math.round(p.style ?? 4) < 3 },
    { id: 'haze', label: 'Haze', hint: 'Clear air or thick mist at the far end', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'reflect', label: 'Polish', hint: 'A worn floor or a perfect mirror', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'bays', label: 'Spacing', hint: 'Arches close together or far apart', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'width', label: 'Width', hint: 'A narrow passage or a wide hall', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'zoom', label: 'Zoom', hint: 'Wide view or a long lens', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
    { id: 'height', label: 'Eye height', hint: 'Close to the floor or high up', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
    { id: 'sway', label: 'Sway', hint: 'How much the view drifts from side to side', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Hallway(ctx),
  variants: [
    { name: 'Doors', params: { style: 4 }, palette: 'blue' },
    { name: 'Nave', params: { style: 0 }, palette: 'amber' },
    { name: 'Light frames', params: { style: 1 }, palette: 'dusk' },
    { name: 'Moon gates', params: { style: 2 }, palette: 'rose' },
    { name: 'Colonnade', params: { style: 3 }, palette: 'blue' },
    { name: 'Windows', params: { style: 5 }, palette: 'jade' },
  ],
};
