// Embers — a fire on a summer night, and the music is the fuel. Low notes burn
// on the left, high notes on the right. A held note feeds a tongue of flame and
// heats the coals under it; a struck note throws a fountain of sparks from its
// own place. Flames, smoke and sparks all move in the same simulated hot air
// (lib/fire.ts). Eight settings: a bed of coals, a campfire, a fire whirl, a
// ring of fire from above, a fire organ (a pipe with a row of flames), a willow firework and a golden fall over a lake,
// and paper lanterns.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Air, Sparks, HEAT_GLSL, PITCH_GLSL, type AirLook, type SparkLook, type SparkMove } from './lib/fire';
import { Instances, QUAD_VERT_HEAD, blendOff, blendPremul } from './lib/gfx';
import { Rng, noise1 } from '../lib/rng';
import { SPEC_N, env } from '../audio/features';

const COALS = 0, CAMP = 1, WHIRL = 2, RING = 3, WILLOW = 4, FALL = 5, LANTERNS = 6, ORGAN = 7;
const LAKE = [WILLOW, FALL, LANTERNS, ORGAN], NOZZLES = 32;

// ---------------------------------------------------------------- the coals, baked once into a tile
// r: height of the lump, g: how deep in the gap, b: one random value per coal, a: fine crust
const LUMPS = PRELUDE + `
const float N = 9.0;
float tileNoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(mod(i, per)), hash12(mod(i + vec2(1.0, 0.0), per)), u.x), mix(hash12(mod(i + vec2(0.0, 1.0), per)), hash12(mod(i + vec2(1.0, 1.0), per)), u.x), u.y);
}
void main() {
  float crust = 0.0, a = 0.5, per = 36.0;
  for (int o = 0; o < 5 + uZero_; o++) { crust += a * tileNoise(vUv * per + float(o) * 3.7 * 0.0, per); per *= 2.0; a *= 0.55; }
  vec2 p = vUv * N + (vec2(tileNoise(vUv * 27.0, 27.0), tileNoise(vUv * 27.0 + 0.5, 27.0)) - 0.5) * 0.16, i = floor(p);
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  vec2 c1 = vec2(0.0);
  for (int k = 0; k < 25 + uZero_; k++) {
    vec2 g = i + vec2(float(k % 5) - 2.0, float(k / 5) - 2.0), h = hash22(mod(g, N) + 3.1);
    vec2 r = g + 0.5 + (h - 0.5) * 0.75 - p;
    // coals are oblong and lie every which way
    float an = h.x * 6.28, st = 0.75 + 0.5 * h.y;
    vec2 q = mat2(cos(an), -sin(an), sin(an), cos(an)) * r * vec2(st, 1.0 / st);
    float d = length(q);
    if (d < d1) { d2 = d1; d1 = d; id = hash12(mod(g, N) + 9.7); c1 = q; } else if (d < d2) d2 = d;
  }
  float gap = d2 - d1;
  // flat facets on top, steep sides
  float side = 1.0 - clamp(gap / 0.55, 0.0, 1.0), dome = sqrt(max(1.0 - side * side, 0.0)) * (0.74 + 0.26 * (1.0 - smoothstep(0.0, 0.75, d1)));
  // broken charcoal: each piece is a block with a slanted top
  dome *= clamp(0.86 + 0.75 * dot(c1, vec2(cos(id * 40.0), sin(id * 40.0))), 0.45, 1.1);
  fragColor = vec4(clamp(dome * (0.86 + 0.28 * crust) * (0.72 + 0.28 * id), 0.0, 1.0), 1.0 - smoothstep(0.0, 0.3, gap), id, crust);
}`;

const HEAD = PRELUDE + TRAIL_GLSL + PITCH_GLSL + HEAT_GLSL + `
uniform float uAspect, uTime, uAirW, uPx, uLively, uSmokeAmt;
uniform vec3 uNight, uSmoke;
uniform sampler2D uAir, uLump;
// flames are the hot air you can see: a thin red skin around a gold body
vec3 flameLight(float t) {
  float skin = smoothstep(0.03, 0.34, t);
  return heatColor(0.16 + 0.76 * t) * skin * (0.08 + 0.95 * t * t);
}
// a fire has depth: the same tongues again a little behind and in front, each on its own way up
vec3 flames(vec2 q, float root, float cx, float turn) {
  float a = textureLod(uAir, vec2(q.x / uAirW, q.y), 0.0).x;
  vec2 b = vec2(cx + (q.x - cx) * 1.1 * turn + 0.012, root + (q.y - root) * 1.22), c = vec2(cx + (q.x - cx) * 0.93 - 0.014, root + (q.y - root) * 0.88);
  float tb = textureLod(uAir, vec2(b.x / uAirW, b.y), 0.0).x, tc = textureLod(uAir, vec2(c.x / uAirW, c.y), 0.0).x;
  return flameLight(min(1.15, a * 0.62 + tb * 0.36 + tc * 0.4)) * 1.2;
}
`;

// ---------------------------------------------------------------- a bed of coals, seen from close by
// the bed itself, at a lower resolution: soft, like something close to the lens (a: how much of the picture it covers)
const BED_F = HEAD + `
uniform vec4 uBed;   // center x, horizon y, ground y at depth 1, height of the coals
uniform float uTop;
uniform int uSteps;
const float TILE = 0.78;
vec4 lump(vec2 g, float lod) { return textureLod(uLump, g / TILE, lod); }
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y * uTop);
  float drop = uBed.y - uBed.z, d = uBed.y - p.y;
  fragColor = vec4(0.0);
  if (d > 0.004) {
    float s = d / drop, H = 0.0, hs = 0.0;
    vec2 g = vec2(0.0);
    float lod = clamp(log2(uPx * 1024.0 / TILE / max(s * s * drop, 1e-4) * 0.35), 0.0, 7.0) + 1.0 * smoothstep(1.3, 2.4, s);
    // down along the line of sight, in small steps wherever it passes close over a coal
    float dh = 0.0;
    H = 1.0;
    for (int i = 0; i < uSteps + uZero_; i++) {
      s = d / max(drop - H * uBed.w, 0.01);
      g = vec2((p.x - uBed.x) / s, 1.0 / s);
      hs = lump(g, lod).x;
      if (hs >= H || H <= 0.0) break;
      dh = max((H - hs) * 0.24, 0.5 / float(uSteps));
      H -= dh;
    }
    // land exactly on the coal: halve the last step a few times
    float lo = H, hi = min(H + dh, 1.0);
    for (int i = 0; i < 4 + uZero_; i++) {
      float mid = 0.5 * (lo + hi);
      s = d / max(drop - mid * uBed.w, 0.01); g = vec2((p.x - uBed.x) / s, 1.0 / s);
      if (lump(g, lod).x >= mid) lo = mid; else hi = mid;
    }
    H = lo; s = d / max(drop - H * uBed.w, 0.01); g = vec2((p.x - uBed.x) / s, 1.0 / s);
    // the crust runs on down the sides instead of smearing
    vec4 L = lump(g, lod);
    L.w = lump(g + vec2(H * 0.11, H * 0.07), lod).w;
    float e = 0.006;
    vec2 gr = vec2(lump(g + vec2(e, 0.0), lod).x - lump(g - vec2(e, 0.0), lod).x, lump(g + vec2(0.0, e), lod).x - lump(g - vec2(0.0, e), lod).x) / (2.0 * e) * uBed.w;
    vec3 n = normalize(vec3(-gr.x, 1.0, -gr.y));
    float x = uBed.x + g.x, pt = pitchAt(x), z = g.y - 1.0;
    // each note heats the coals at its place, and the heat creeps away through the bed
    vec2 m = trail(pt, abs(z) * 0.55 + 0.02);
    float ends = smoothstep(-0.12, 0.05, pt) * smoothstep(1.12, 0.95, pt);
    float breath = vnoise(g * vec2(3.0, 3.0) + vec2(uTime * 0.12, -uTime * 0.09)) * 0.6 + vnoise(g * 8.0 - uTime * 0.16) * 0.4;
    float heat = (0.16 + 0.36 * breath + (0.32 * m.x + 0.45 * m.y) * uLively) * mix(0.55, 1.0, ends) * smoothstep(2.6, 0.2, z) * (0.7 + 0.5 * L.z);
    // the glow lives in the gaps and eats into the crust of the hottest coals
    float open = 1.0 - L.x;
    float glow = heat * (0.06 + 1.3 * smoothstep(0.15, 0.95, open)) + heat * heat * smoothstep(0.46, 0.66, L.w + 0.14 * L.z) * 0.6 - 0.05 * L.z;
    glow = clamp(glow, 0.0, 0.86);
    vec3 crust = mix(vec3(0.02, 0.017, 0.018), vec3(0.3, 0.28, 0.27), smoothstep(0.48, 0.78, L.w) * smoothstep(0.45, 0.85, L.x) * n.y);
    vec3 light = uFlame * (0.2 + 0.9 * m.x + 1.2 * m.y) * max(0.0, 0.2 + 0.8 * dot(n, vec3(0.0, 0.8, 0.6))) + uNight * 6.0 * max(n.y, 0.0);
    vec3 bed = crust * light + heatColor(glow) * glow * glow * 1.5 * smoothstep(0.05, 0.4, glow);
    // the nearest coals are dark against the fire behind them
    bed *= mix(0.4, 1.0, smoothstep(2.3, 1.15, s));
    fragColor = vec4(max(bed, 0.0), smoothstep(0.04, 0.4, s));
  }
}`;
const COALS_F = HEAD + `
uniform vec4 uBed;
uniform sampler2D uBedTex;
uniform float uTop;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 air = textureLod(uAir, vec2(p.x / uAirW, p.y), 0.0).xy;
  float up = clamp((p.y - uBed.z) / (1.0 - uBed.z), 0.0, 1.0);
  // the night, warmed from below
  vec3 col = uNight * (0.55 + 0.75 * up);
  vec2 near_ = trail(pitchAt(p.x), 0.05);
  col += uDeep * 0.05 * exp(-up * 3.2) + uFlame * 0.012 * exp(-up * 5.0);
  // haze over the far end of the bed
  col += uDeep * (0.035 + 0.07 * near_.x) * exp(-abs(uBed.y - p.y) * 18.0);
  if (p.y < uTop) {
    // the front of the bed is out of focus
    vec2 q = vec2(vUv.x, vUv.y / uTop);
    float r = 0.001 + 0.0038 * smoothstep(0.14, 0.0, p.y);
    vec4 b = vec4(0.0);
    for (int i = 0; i < 8 + uZero_; i++) {
      float a = float(i) * 2.4 + 0.5, k = sqrt((float(i) + 0.5) / 8.0);
      b += textureLod(uBedTex, q + vec2(cos(a) / uAspect, sin(a) / uTop) * k * r, 0.0);
    }
    b *= 0.125;
    col = mix(col, b.rgb, b.a);
  }
  // smoke, lit by the coals under it
  float lit = exp(-up * 2.6);
  col += uSmokeAmt * air.y * (uSmoke * (0.06 + 0.1 * lit) + (uDeep * 0.6 + uFlame * 0.4) * lit * (0.3 + 0.5 * near_.x + 0.4 * near_.y));
  col += flames(p, uBed.z, uBed.x, 1.0) * smoothstep(uBed.z - 0.07, uBed.z + 0.06, p.y);
  fragColor = vec4(max(col, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- a campfire: crossed logs under tall flames
const CAMP_F = HEAD + `
uniform vec4 uBed;    // center x, size, ground y, half-width of the fire
uniform vec3 uLogA[7], uLogB[7];
uniform float uLogR[7];
float map(vec3 p, out float id, out vec2 uv) {
  float d = 1e3; id = 0.0; uv = vec2(0.0);
  for (int i = 0; i < 7 + uZero_; i++) {
    vec3 a = uLogA[i], ab = uLogB[i] - a, ap = p - a;
    float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0), L = length(ab);
    vec3 q = ap - ab * t;
    float e = length(q) - uLogR[i] * (1.0 - 0.18 * t);
    // sawn ends rather than round ones
    float along = dot(ap, ab) / L;
    e = max(e, max(-along, along - L) );
    if (e < d) { d = e; id = float(i) + 1.0; uv = vec2(along, atan(q.y, dot(q, normalize(cross(ab, vec3(0.0, 1.0, 0.0)) + 1e-4)))); }
  }
  // field stones around it
  float a = atan(p.z, p.x) / 6.2831853 * 15.0, n = floor(a + 0.5), h = hash12(vec2(mod(n, 15.0), 3.0)), h2 = hash12(vec2(mod(n, 15.0), 8.0));
  float th = (n + (h - 0.5) * 0.25) / 15.0 * 6.2831853;
  vec3 c = p - vec3(cos(th) * (0.5 + 0.03 * h), 0.022, sin(th) * (0.5 + 0.03 * h));
  c.xz = mat2(cos(th), -sin(th), sin(th), cos(th)) * c.xz;
  vec3 r = vec3(0.036 + 0.03 * h2, 0.026 + 0.03 * h, 0.045 + 0.045 * fract(h2 * 7.3));
  c += 0.006 * sin(c.yzx * 60.0 + h * 40.0);
  float k0 = length(c / r), k1 = length(c / (r * r)), e = k0 * (k0 - 1.0) / max(k1, 1e-3) * 0.7;
  if (e < d) { d = e; id = 20.0 + h; uv = c.xy + h * 3.0; }
  return d;
}
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 air = textureLod(uAir, vec2(p.x / uAirW, p.y), 0.0).xy;
  float up = clamp((p.y - uBed.z) / (1.0 - uBed.z), 0.0, 1.0), off = (p.x - uBed.x);
  float hot = 0.5 + 0.3 * trail(0.12, 0.1).x + 0.25 * trail(0.35, 0.1).x + 0.2 * trail(0.6, 0.1).x;
  vec3 col = uNight * (0.6 + 0.7 * up);
  float glow = exp(-(off * off * 1.6 + pow(p.y - uBed.z - 0.2, 2.0) * 3.0));
  col += (uDeep * 0.05 + uFlame * 0.014) * glow;
  vec3 smoke = uSmokeAmt * air.y * (uSmoke * 0.05 + (uDeep * 0.6 + uFlame * 0.35) * exp(-up * 2.4) * 0.4);
  // the ground, a pool of firelight on trodden earth
  // seen from standing height, a few steps away: the view leans down a little
  vec3 rd = normalize(vec3(0.0, -0.3, 1.0)), upv = normalize(vec3(0.0, 1.0, 0.3));
  vec3 ro = (vec3(off, 0.0, 0.0) + upv * (p.y - uBed.z)) / uBed.y - rd * 1.2;
  float tg = -ro.y / rd.y;
  vec3 gp = ro + rd * tg;
  float back = exp(-max(gp.z, 0.0) * 1.1);
  {
    float grit = vnoise(gp.xz * 30.0) * 0.45 + vnoise(gp.xz * 85.0) * 0.55, R = length(gp.xz);
    // flat light from the fire: strong close by, the stones throw long shadows outward
    float pool = 1.0 / (1.0 + R * R * 7.0), ang = atan(gp.z, gp.x) / 6.2831853 * 15.0;
    float shade = mix(1.0, 0.35 + 0.65 * smoothstep(0.28, 0.5, abs(fract(ang + 0.5) - 0.5)), smoothstep(0.5, 0.58, R) * smoothstep(1.7, 0.8, R));
    vec3 earth = vec3(0.12, 0.085, 0.07) * (0.35 + 1.0 * grit);
    vec3 gnd = uNight * 0.4 + earth * (uFlame * 1.2 + uDeep * 0.7) * pool * hot * 1.7 * shade;
    float ash = smoothstep(0.42, 0.2, R);
    gnd = mix(gnd, vec3(0.16, 0.13, 0.12) * uFlame * hot * (0.4 + 0.6 * grit) + heatColor(0.55) * 0.35 * smoothstep(0.55, 0.9, grit) , ash);
    col = mix(col, gnd, smoothstep(2.6, 0.6, gp.z));
  }
  vec3 flame = flames(p, uBed.z, uBed.x, -1.0);
  if (abs(off) < uBed.y * 0.68 && abs(p.y - uBed.z) < uBed.y * 0.34) {
    float t = 0.4, id = 0.0, d = 1.0, closest = 1.0, tc = 0.0; vec2 uv;
    for (int i = 0; i < 44 + uZero_; i++) { d = map(ro + rd * t, id, uv); if (d < closest) { closest = d; tc = t; } if (d < 0.0007 || t > 2.2) break; t += d * 0.85; }
    float cover = 1.0 - smoothstep(0.0009, 0.0009 + uPx * 1.5 / uBed.y, closest);
    if (cover > 0.0) {
      vec3 q = ro + rd * tc; float i2; vec2 u2;
      vec3 n = vec3(0.0);
      for (int k = 0; k < 4 + uZero_; k++) {
        vec3 e = k == 0 ? vec3(1.0) : k == 1 ? vec3(-1.0, -1.0, 1.0) : k == 2 ? vec3(-1.0, 1.0, -1.0) : vec3(1.0, -1.0, -1.0);
        n += e * map(q + e * 0.0012, i2, u2);
      }
      n = normalize(n + 1e-6);
      map(q, id, uv);
      // bark split into charred blocks along the grain
      vec3 toFire = vec3(-q.x, 0.2 - q.y, -q.z);
      float fd = length(toFire), lit = max(0.0, dot(n, toFire / fd)) / (0.25 + fd * fd * 5.0);
      vec3 what;
      if (id > 10.0) {
        float grain = vnoise(n.xy * 9.0 + id * 90.0) * 0.6 + vnoise(n.zy * 24.0 + id * 50.0) * 0.4;
        what = vec3(0.2, 0.17, 0.16) * (0.6 + 0.6 * grain) * (uFlame * 1.5 + uHot * 0.2) * lit * hot * 2.0 + uNight * 0.5 * max(n.y, 0.0);
      } else {
        vec4 B = textureLod(uLump, vec2(uv.x * 0.8 + id * 0.37, uv.y * 0.159 + id * 0.21), 0.5);
        float inside = exp(-dot(q.xz, q.xz) * 9.0 - max(q.y - 0.12, 0.0) * 6.0);
        vec3 bark = mix(vec3(0.05, 0.034, 0.028), vec3(0.26, 0.16, 0.1), B.x * (0.6 + 0.6 * B.w)) * (1.0 - 0.82 * inside);
        vec2 m = trail(pitchAt(uBed.x + q.x * uBed.y), 0.03);
        float ember = inside * (0.3 + 0.4 * vnoise(vec2(uv.x * 14.0 + id * 7.0, uTime * 0.25)) + (0.35 * m.x + 0.4 * m.y) * uLively) * (0.1 + 1.0 * smoothstep(0.2, 0.9, B.y));
        ember = min(ember, 0.86);
        what = bark * (uFlame * 1.5 + uHot * 0.3) * lit * hot * 1.6 + heatColor(ember) * ember * ember * 1.5 + uNight * 0.3 * max(n.y, 0.0);
      }
      col = mix(col, what, cover);
      // the logs in front stand dark against the fire
      flame *= mix(1.0, 0.06, cover * smoothstep(0.08, -0.12, q.z));
    }
  }
  col += smoke + flame;
  fragColor = vec4(max(col, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- a ring of fire, seen from straight above
const RING_F = HEAD + `
uniform vec4 uRingAt;    // center, radius of the coals, radius per height of flame
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y) - uRingAt.xy;
  float r = length(p), a = atan(p.x, -p.y);           // from the bottom, around
  float x = fract(a / 6.2831853 + 1.0) * uRing, hgt = (r - uRingAt.z) / uRingAt.w + 0.07;
  vec2 air = textureLod(uAir, vec2(x / uRing, clamp(hgt, 0.0, 1.0)), 0.0).xy * step(0.0, hgt);
  float pt = pitchAt(x);
  vec2 m = trail(pt, abs(hgt - 0.05) * 1.2 + 0.02);
  vec3 col = uNight * (0.7 + 0.5 * r);
  // light on the ground inside and out
  float near_ = exp(-abs(r - uRingAt.z) * 7.0), out_ = smoothstep(0.35, 0.9, r / uRingAt.z);
  m = mix(trail(0.2, 0.1), m, out_);
  float grit = vnoise(p * 60.0) * 0.5 + vnoise(p * 140.0) * 0.5;
  col += (uDeep * 0.12 + uFlame * 0.05) * near_ * (0.5 + 0.8 * grit) * (0.6 + 0.9 * m.x);
  float band = smoothstep(0.062, 0.03, abs(r - uRingAt.z + 0.01) + 0.03 * (vnoise(p * 30.0) - 0.5));
  if (band > 0.0) {
    vec2 g = p / 0.3;
    vec4 L = textureLod(uLump, g, 0.7);
    vec2 e = vec2(0.006, 0.0);
    vec2 gr = vec2(textureLod(uLump, g + e.xy, 0.7).x - textureLod(uLump, g - e.xy, 0.7).x, textureLod(uLump, g + e.yx, 0.7).x - textureLod(uLump, g - e.yx, 0.7).x);
    vec3 n = normalize(vec3(-gr * 3.0, 1.0));
    float breath = vnoise(p * 9.0 + uTime * 0.12);
    float heat = 0.2 + 0.3 * breath + (0.45 * m.x + 0.5 * m.y) * uLively, open = 1.0 - L.x;
    heat *= 0.45 + 0.85 * L.z;
    float glow = clamp(heat * (0.1 + 1.25 * smoothstep(0.15, 0.95, open)) + heat * heat * smoothstep(0.44, 0.64, L.w + 0.15 * L.z) * 0.5, 0.0, 0.92) * band;
    vec3 crust = mix(vec3(0.02), vec3(0.15, 0.14, 0.135), smoothstep(0.5, 0.74, L.w) * smoothstep(0.55, 0.9, L.x));
    vec3 bed = crust * (uFlame * (0.4 + 1.4 * m.x) * (0.5 + 0.5 * dot(n, normalize(vec3(p / max(r, 1e-3), 1.0)))) + uNight) + heatColor(glow) * glow * glow * 1.5 * smoothstep(0.08, 0.5, glow);
    col = mix(col, bed, band * smoothstep(0.1, 0.35, L.x + glow));
  }
  col += uSmokeAmt * air.y * (uSmoke * 0.05 + (uDeep * 0.6 + uFlame * 0.35) * exp(-hgt * 2.2) * 0.4);
  if (hgt > 0.0) col += flameLight(air.x) * 0.75 + flameLight(textureLod(uAir, vec2(x / uRing + 0.008, clamp(hgt * 1.25 - 0.018, 0.0, 1.0)), 0.0).x) * 0.45;
  fragColor = vec4(max(col, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- a fire whirl: height is pitch
const WHIRL_F = HEAD + `
uniform vec4 uAxisAt;  // x of the axis, y of the foot, turn so far, height
uniform vec3 uShape;   // radius at the foot, how much it opens, power
float axisX(float h) { return uAxisAt.x + (0.05 * sin(h * 3.1 + uTime * 0.5) + 0.02 * sin(h * 7.0 - uTime * 0.9)) * smoothstep(0.0, 0.5, h); }
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float h = (p.y - uAxisAt.y), hh = max(h, 0.0), pt = hh / uAxisAt.w;
  vec3 col = uNight * (0.6 + 0.6 * p.y);
  float R = uShape.x + uShape.y * pow(hh + 1e-4, uShape.z);
  float off = p.x - axisX(hh);
  col += (uDeep * 0.055 + uFlame * 0.012) * exp(-off * off * 5.0) * smoothstep(-0.2, 0.3, h) * exp(-hh * 0.8);
  // the light runs together along the height, so it swells and thins rather than showing as bars
  vec2 m = (trail(pt, 0.02) * 2.0 + trail(pt - 0.05, 0.04) + trail(pt + 0.05, 0.04) + trail(pt - 0.1, 0.07) * 0.7 + trail(pt + 0.1, 0.07) * 0.7) / 4.4;
  // sheets of flame wound around the funnel: the near wall and the far wall
  float inFoot = smoothstep(-0.02, 0.03, h), top = smoothstep(1.02, 0.62, pt);
  for (int layer = 0; layer < 3 + uZero_; layer++) {
    float k = 1.0 - float(layer) * 0.3, rr = R * k, c = off / max(rr, 1e-3);
    if (abs(c) > 1.25) continue;
    float cc = clamp(c, -1.0, 1.0), th = asin(cc), edge = smoothstep(1.2, 0.86, abs(c));
    for (int wall = 0; wall < 2 + uZero_; wall++) {
      float a = wall == 0 ? th : 3.14159 - th;
      float turn = a - uAxisAt.z * (1.0 + 0.25 * float(layer)) / (0.55 + 0.75 * hh);
      // the sheets climb as they turn: noise on the unrolled cylinder, stretched along the spiral
      float climb = hh * 5.2 - uTime * 0.7;
      vec2 q = vec2(cos(turn + climb), sin(turn + climb));
      float n = vnoise(q * 1.7 + vec2(hh * 2.1 - uTime * 0.5, float(layer) * 9.0)) * 0.55 + vnoise(q * 4.3 + vec2(hh * 5.0 - uTime * 0.9, float(layer) * 5.0 + 3.0)) * 0.3 + vnoise(q * 10.0 + vec2(hh * 8.0 - uTime * 1.4, float(layer))) * 0.15;
      float sheet = smoothstep(0.42 - 0.12 * m.x, 0.8, n);
      float t = sheet * (0.52 + 0.55 * m.x * uLively + 0.5 * m.y * uLively) * (1.15 - 0.5 * pt) * (wall == 0 ? 1.0 : 0.6);
      col += flameLight(clamp(t, 0.0, 0.95)) * edge * inFoot * top * (0.62 - 0.1 * float(layer));
    }
  }
  // the root of the fire
  float root = exp(-(off * off / 0.004 + h * h / 0.0009));
  col += heatColor(0.7) * root * (0.4 + 0.4 * trail(0.05, 0.02).x);
  // its light on the ground
  float gd = max(0.012 - h, 0.0), pool = exp(-(off * off / (0.05 + gd * 0.9))) * exp(-gd * 14.0) * smoothstep(0.0, 0.03, gd);
  col += (uFlame * 0.09 + uDeep * 0.12) * pool * (0.4 + 0.8 * vnoise(vec2(off * 30.0 / (0.3 + gd * 6.0), 9.0 / (gd + 0.05)))) * (0.7 + 0.6 * trail(0.1, 0.02).x);
  fragColor = vec4(max(col, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- the night over the lake
const SKY_F = HEAD + `
uniform float uShore, uGlowAll;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float up = clamp((p.y - uShore) / (1.0 - uShore), 0.0, 1.0);
  vec3 col = uNight * mix(1.55, 0.62, pow(up, 0.7)) + (uSmoke * 0.045 + uDeep * 0.02) * exp(-up * 5.0);
  // stars, thinning toward the horizon
  vec2 g = p * 46.0, i = floor(g), h = hash22(i + 4.0), f = fract(g) - 0.5 - (h - 0.5) * 0.7;
  float st = step(0.8, hash12(i * 1.7 + 2.0)) * smoothstep(0.15, 0.7, up);
  float r = (0.35 + 0.9 * h.x * h.x) * max(uPx * 46.0, 0.03);
  col += (uSmoke * 0.5 + 0.35) * exp(-dot(f, f) / (r * r)) * st * (0.12 + 0.5 * h.y * h.y) * (0.8 + 0.2 * sin(uTime * (0.6 + h.x) + h.y * 40.0));
  // hills in the mist, the farthest palest
  for (int k = 0; k < 3 + uZero_; k++) {
    float fk = float(k), x = p.x * (1.1 + 0.7 * fk) + 17.0 * fk;
    float ridge = uShore + (0.105 - 0.03 * fk) * (0.35 + 0.9 * (vnoise(vec2(x * 1.6, fk)) * 0.65 + vnoise(vec2(x * 4.1, fk + 5.0)) * 0.25 + vnoise(vec2(x * 19.0, fk + 9.0)) * 0.05 * fk));
    float in_ = smoothstep(uPx, -uPx, p.y - ridge);
    vec3 hill = uNight * (1.15 - 0.42 * fk) + uSmoke * 0.02 * (2.0 - fk) * 0.5 + (uDeep * 0.03 + uFlame * 0.008) * uGlowAll * exp(-max(p.y - uShore, 0.0) * 18.0);
    col = mix(col, hill, in_);
  }
  // smoke that the light hangs in
  col += uSmokeAmt * (uDeep * 0.5 + uFlame * 0.25) * uGlowAll * 0.05 * fbm(p * 2.2 + vec2(uTime * 0.03, 0.0), 3) * smoothstep(0.0, 0.3, up);
  fragColor = vec4(col, 1.0);
}`;
// a fire organ: a long brass pipe with a row of flames, each as tall as its note is loud
const ORGAN_F = HEAD + `
uniform float uShore, uRoot;
uniform float uCount, uTall, uSway;
// how hot it is at p in the flame of nozzle k: a slim teardrop. Its height is read from the music a moment ago, later
// further up, so every note climbs through its flame as a swelling.
float flameAt(float k, vec2 p) {
  float pt = (k + 0.5) / uCount, y = p.y - uRoot;
  if (k < 0.0 || k > uCount - 0.5 || y < -0.004) return 0.0;
  float ago = 0.02 + y * 0.5;
  vec2 m = max(trail(pt, ago), max(trail(pt - 0.35 / uCount, ago), trail(pt + 0.35 / uCount, ago)) * 0.9);
  float H = uTall * (0.06 + (0.52 * pow(m.x + 1e-4, 1.35) + 0.36 * m.y) * uLively) * (0.94 + 0.12 * vnoise(vec2(uTime * 2.3, k * 7.1)));
  H = 0.6 * (1.0 - exp(-H / 0.6));   // never past the top of the picture
  float v = y / H, cell = (uPitch.y - uPitch.x) / uCount;
  if (v > 1.0) return 0.0;
  // they lean together in the draft, and each tip flickers a little on its own
  float bend = (vnoise(vec2(y * 2.2 - uTime * 0.8, k * 0.11 + 3.0)) - 0.5) * 1.5 * min(y * 4.0, 1.4) + (vnoise(vec2(y * 7.0 - uTime * 1.9, k * 1.7)) - 0.5) * 0.9 * v * v;
  bend *= uSway * cell;
  float x = p.x - uPitch.x - (k + 0.5) * cell - bend;
  float w = cell * (0.5 + 0.9 * H) * pow(max(v, 0.0) + 0.03, 0.4) * pow(max(1.0 - v, 0.0), 0.8) * 1.5;
  float q = x / max(w, 1e-4), body = max(1.0 - q * q, 0.0);
  return body * (0.5 + 0.55 * smoothstep(0.0, 0.35, v) * (1.0 - 0.75 * v * v)) * smoothstep(-0.004, 0.012, y);
}
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float up = clamp((p.y - uRoot) / (1.0 - uRoot), 0.0, 1.0), pt = pitchAt(p.x);
  vec2 m = (trail(pt, 0.03) + trail(pt - 0.03, 0.05) + trail(pt + 0.03, 0.05)) / 3.0;
  float ends = smoothstep(-0.12, 0.06, pt) * smoothstep(1.12, 0.94, pt);
  vec3 col = uNight * (0.75 - 0.25 * up) + (uDeep * 0.07 + uFlame * 0.018) * exp(-up * 3.4) * ends * (0.5 + m.x) * mix(0.35, 1.0, smoothstep(uShore, uRoot + 0.05, p.y));
  // smoke drifting up behind the flames
  float sm = fbm(vec2(p.x * 2.6 + 0.5 * vnoise(p * 3.0 - uTime * 0.1), p.y * 1.6 - uTime * 0.12), 4);
  col += uSmokeAmt * smoothstep(0.4, 0.8, sm) * ends * (uSmoke * 0.02 + (uDeep * 0.5 + uFlame * 0.3) * exp(-up * 3.0) * 0.16 * (0.4 + m.x)) * smoothstep(0.0, 0.2, up);
  // the pipe, lit from above
  float r = 0.0115, cy = uRoot - r - 0.004, d = max(abs(p.y - cy) - r, max(uPitch.x - 0.03 - p.x, p.x - uPitch.y - 0.03));
  float y = clamp((p.y - cy) / r, -1.0, 1.0), on = smoothstep(uPx, -uPx, d);
  float cell = pt * uCount, near_ = exp(-pow((fract(cell) - 0.5) * 3.2, 2.0));
  vec3 brass = (uFlame * 0.5 + uHot * 0.12) * (0.05 + 0.85 * pow(max(y * 0.8 + 0.25, 0.0), 2.0) * (0.35 + 0.65 * near_) * (0.3 + 1.1 * m.x + 0.5 * m.y)) + uDeep * 0.05;
  col = mix(col, brass, on);
  // two slim legs
  float legs = min(abs(p.x - mix(uPitch.x, uPitch.y, 0.12)), abs(p.x - mix(uPitch.x, uPitch.y, 0.88))) - 0.003;
  col = mix(col, uDeep * 0.05 + uFlame * 0.03 * smoothstep(uShore, cy, p.y), smoothstep(uPx, -uPx, legs) * step(p.y, cy - r));
  float k0 = floor(pt * uCount);
  for (int i = -1; i <= 1 + uZero_; i++) col += flameLight(flameAt(k0 + float(i), p)) * 1.1;
  fragColor = vec4(max(col, 0.0), 1.0);
}`;
const LAKE_F = HEAD + `
uniform sampler2D uSky;
uniform float uShore, uMist;
void main() {
  if (vUv.y >= uShore) {
    vec3 c = textureLod(uSky, vUv, 0.0).rgb;
    fragColor = vec4(c, 1.0); return;
  }
  // still water: the picture above upside down, stretched and broken by slow ripples that are finer toward the far shore
  float d = uShore - vUv.y, z = 0.05 / max(d, 0.0016);
  vec2 g = vec2((vUv.x - 0.5) * uAspect * (0.6 + z * 1.4), z * 3.0);
  float far = smoothstep(0.0, 0.05, d);
  float w1 = vnoise(vec2(g.x * 2.2, z * 9.0 - uTime * 0.35)) - 0.5, w2 = vnoise(vec2(g.x * 5.0 + 9.0, z * 26.0 + uTime * 0.55)) - 0.5;
  float slope = (w1 * 0.7 + w2 * 0.45 * smoothstep(0.0, 0.12, d)) * far;
  vec2 q = vec2(vUv.x + slope * 0.016 * (0.4 + d * 5.0) / uAspect, uShore + d * 1.12 + slope * 0.1 * (0.15 + d * 2.4));
  vec3 c = vec3(0.0); float sum = 0.0;
  float jit = ign(gl_FragCoord.xy + floor(uTime * 24.0) * 3.7) - 0.5;
  for (int i = 0; i < 9 + uZero_; i++) {
    float k = (float(i) - 4.0 + jit) / 4.0, w = 1.0 - 0.75 * k * k;
    c += textureLod(uSky, vec2(q.x, clamp(q.y + k * (0.006 + 0.09 * d), uShore, 1.0)), 0.0).rgb * w; sum += w;
  }
  c = c / sum * mix(0.8, 0.5, smoothstep(0.0, 0.3, d)) + uNight * 0.12;
  // a line of mist where the water meets the hills
  c += (uSmoke * 0.05 + uDeep * 0.015) * exp(-d * 60.0) * uMist;
  fragColor = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- paper lanterns
const LANT_V = QUAD_VERT_HEAD + `
out vec2 vL; out vec3 vG;
void main() {
  // aA: x, y, size, glow ; aB: flame flicker, dimming by distance, lean, blur
  vec2 c = cornerOf(gl_VertexID) * 3.4;
  float a = aB.z;
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * c;
  vL = c; vG = vec3(aA.w, aB.y, aB.w);
  gl_Position = toClip(aA.xy + q * aA.z);
}`;
const LANT_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vL;\nin vec3 vG;') + HEAT_GLSL + `
void main() {
  vec2 p = vL;
  float soft = vG.z;
  // a tall paper balloon: narrow mouth, widest above the middle, a round crown
  float v = clamp((p.y + 1.0) * 0.5, 0.0, 1.0);
  float w = mix(0.52, 0.74, smoothstep(0.0, 0.62, v)) * sqrt(max(1.0 - pow(max((v - 0.6) / 0.4, 0.0), 2.6), 0.0));
  float d = max((abs(p.x) - w) * 0.93, max(-1.0 - p.y - 0.0, p.y - 1.0));
  // its open mouth, seen from below
  float mouth = length(vec2(p.x / 0.52, (p.y + 1.0) / 0.13)) - 1.0;
  d = min(d, mouth * 0.13);
  float body = smoothstep(soft, -soft, d);
  float x = clamp(p.x / max(w, 0.05), -1.0, 1.0);
  // light falls off up the paper from the flame, and the paper is folded into panels
  float up = exp(-v * 1.35), panel = abs(fract(asin(x) / 3.14159 * 5.0) - 0.5) * 2.0;
  float paper = (0.32 + 0.78 * up) * (1.0 - 0.34 * x * x) * (0.88 + 0.12 * smoothstep(0.0, 0.25 + soft, panel));
  float glow = vG.x;
  vec3 col = heatColor(clamp(0.28 + 0.55 * paper * (0.7 + 0.5 * glow), 0.0, 1.0)) * paper * (0.3 + 1.15 * glow);
  float in_ = smoothstep(soft + 0.02, -soft, mouth * 0.13);
  col = mix(col, uDeep * 0.35 * (0.4 + glow), in_ * 0.75);
  col += heatColor(1.0) * exp(-dot((p - vec2(0.0, -0.93)) / vec2(0.2, 0.15), (p - vec2(0.0, -0.93)) / vec2(0.2, 0.15))) * (0.5 + 1.3 * glow);
  // light around it in the damp air
  float r = length(p * vec2(1.0, 0.86) + vec2(0.0, 0.12));
  vec3 halo = (uFlame * 0.6 + uDeep * 0.4) * (exp(-r * r * 0.55) * 0.16 + 0.05 * exp(-r * 0.9)) * smoothstep(3.3, 1.6, length(p)) * (0.18 + glow);
  fragColor = vec4((col * body + halo * (1.0 - body)) * vG.y, body * vG.y);
}`;

const palettes: Palette[] = [
  // night, white heat, flame, ember, smoke
  { id: 'fire', name: 'Summer night', colors: ['#0b0c17', '#ffe9b8', '#ff8a2b', '#c0240c', '#6d6078'], dark: true },
  { id: 'blue', name: 'Driftwood', colors: ['#080a14', '#e6f6ff', '#4aa4ff', '#4a2fd0', '#5c6480'], dark: true },
  { id: 'gold', name: 'Gold leaf', colors: ['#080c1a', '#fff3cf', '#f0ac48', '#9a4a12', '#6a7088'], dark: true },
  { id: 'sakura', name: 'Sakura', colors: ['#0f0a14', '#ffeef0', '#ff86a0', '#a82560', '#75607a'], dark: true },
  { id: 'copper', name: 'Copper green', colors: ['#060d0e', '#f2ffdc', '#4fd39a', '#0d6a66', '#5b726f'], dark: true },
  { id: 'dusk', name: 'Violet dusk', colors: ['#120c1e', '#ffe6c4', '#ff7d52', '#9a2a6c', '#7a6690'], dark: true },
];

interface Jet { x: number; z: number; s: number; t: number; left: number; k: number }
interface Lantern { x: number; y: number; z: number; k: number; ph: number; g: number; age: number; v: number; sz: number }

class Embers implements ArtworkInstance {
  private hear = new Hear(0.3, 0.5);
  private trail: Trail;
  private air: Air; private sparks: Sparks;
  private pLump: Program; private pBed: Program; private pCoals: Program; private pCamp: Program; private pRing: Program; private pWhirl: Program;
  private pOrgan: Program; private pSky: Program; private pLake: Program; private pLant: Program;
  private lump: Target | null = null; private sky: Target | null = null; private bed: Target | null = null;
  private inst: Instances;
  private rng = new Rng();
  private pal = palettes[0];
  private jets: Jet[] = [];
  private lanterns: Lantern[] = [];
  private wait = new Float32Array(SPEC_N);
  private was = new Float32Array(SPEC_N);
  private carry = new Float32Array(8);
  private scene = -1;
  private turn = 0; private glowAll = 0; private burstWait = 0; private lastBurst = 30; private idle = 0; private warm = 0;
  private w = 1600; private h = 1000; private A = 1.6;
  private logA = new Float32Array(21); private logB = new Float32Array(21); private logR = new Float32Array(7);
  constructor(private ctx: ArtContext) {
    const n = ctx.preview ? 1024 : [2048, 4096, 6144, 8192][ctx.tier] ?? 6144;
    this.trail = new Trail(ctx.gl, 256);
    this.air = new Air(ctx);
    this.sparks = new Sparks(ctx, n);
    this.pLump = ctx.program('embers.lump', LUMPS);
    this.pBed = ctx.program('embers.bed', BED_F);
    this.pCoals = ctx.program('embers.coals', COALS_F);
    this.pCamp = ctx.program('embers.camp', CAMP_F);
    this.pRing = ctx.program('embers.ring', RING_F);
    this.pWhirl = ctx.program('embers.whirl', WHIRL_F);
    this.pSky = ctx.program('embers.sky', SKY_F);
    this.pOrgan = ctx.program('embers.organ', ORGAN_F);
    this.pLake = ctx.program('embers.lake', LAKE_F);
    this.pLant = ctx.program('embers.lantern', LANT_F, LANT_V);
    this.inst = new Instances(ctx.gl, 160, 2);
  }
  resize(w: number, h: number) { this.w = w; this.h = h; this.A = w / h; if (this.sky && (this.sky.w !== w || this.sky.h !== h)) { this.sky.dispose(); this.sky = null; } }
  setPalette(p: Palette) { this.pal = p; }

  private bake() {
    const gl = this.ctx.gl, n = this.ctx.preview ? 512 : 1024;
    this.lump = new Target(gl, n, n, this.ctx.caps.floatRT, true, gl.REPEAT);
    this.pLump.use(); blit(gl, this.lump);
    gl.bindTexture(gl.TEXTURE_2D, this.lump.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  /** Notes struck since the last frame: each at most every 0.14 s, and only the peak of a cluster of neighbors. */
  private struck(dt: number, f: (k: number, s: number) => void) {
    const h = this.hear.hit, n = SPEC_N;
    for (let k = 0; k < n; k++) {
      this.wait[k] -= dt;
      const up = h[k] - this.was[k];
      if (up > 0.1 && h[k] > 0.3 && this.wait[k] <= 0 && h[k] >= h[Math.max(0, k - 1)] && h[k] >= h[Math.min(n - 1, k + 1)] && h[k] >= h[Math.max(0, k - 2)] && h[k] >= h[Math.min(n - 1, k + 2)]) {
        for (let j = Math.max(0, k - 2); j <= Math.min(n - 1, k + 2); j++) this.wait[j] = 0.16;
        f(k, h[k]);
      }
      this.was[k] = h[k] > this.was[k] ? this.was[k] + (h[k] - this.was[k]) * 0.5 : h[k];
    }
  }
  /** How many to throw this frame at `rate` a second. */
  private due(i: number, rate: number, dt: number) {
    this.carry[i] += rate * dt;
    const n = Math.floor(this.carry[i]);
    this.carry[i] -= n;
    return Math.min(n, 400);
  }
  /** A pitch 0..1 picked in proportion to what is sounding. */
  private pick() {
    const r = this.rng;
    for (let i = 0; i < 6; i++) { const u = r.next(); if (r.next() < 0.06 + this.hear.at(u)) return u; }
    return r.next();
  }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, A = this.A, r = this.rng, P = f.params, hear = this.hear;
    const dt = Math.min(f.dt, 0.05), rest = f.rest ?? 0, lively = 0.55 + 0.9 * f.shared.lively;
    hear.update(f); this.trail.push(hear, f.realDt);
    if (!this.lump) this.bake();
    const scene = Math.round(P.scene ?? 0);
    const ring = scene === RING, lake = LAKE.includes(scene), tall = A < 1;
    if (scene !== this.scene) {
      if (this.scene >= 0) { this.sparks.clear(); this.air.vel && this.air.clear(); }
      this.scene = scene; this.jets.length = 0; this.lanterns.length = 0; this.warm = 1.6; this.carry.fill(0);
    }
    const amount = P.sparks ?? 0.5, many = this.sparks.n / 6144 * (0.25 + 1.5 * amount);
    const flames = P.flames ?? 0.5, wind = P.wind ?? 0.5, trailLen = P.trail ?? 0.5, smoke = P.smoke ?? 0.5;
    // where low and high notes live
    const inset = tall ? 0.06 : 0.07;
    let x0 = A * inset, x1 = A * (1 - inset);
    if (scene === CAMP) { const hw = Math.min(0.46, A * 0.4); x0 = A / 2 - hw; x1 = A / 2 + hw; }
    const L = ring ? 2.6 : A;
    const at = (u: number) => ring ? (r.next() < 0.5 ? u * 0.5 : 1 - u * 0.5) * L : x0 + (x1 - x0) * u;
    const cx = A / 2, horizon = scene === COALS ? 0.4 : 0.42, ground = scene === COALS ? 0.17 : scene === CAMP ? 0.2 : ring ? 0.07 : scene === ORGAN ? 0.29 : 0.1;
    const shore = scene === ORGAN ? 0.2 : tall ? 0.24 : 0.25;
    const ringR = tall ? A * 0.23 : 0.17, ringPer = tall ? A * 0.62 : 0.5;
    this.turn += dt * (1.6 + 1.1 * hear.energy) * (0.5 + wind);
    this.glowAll = env(this.glowAll, Math.min(1.5, hear.energy + 0.6 * hear.low + 0.4 * hear.mid), f.realDt, 0.15, 0.8);

    // ------------------------------------------------ the air
    const usesAir = !lake && scene !== WHIRL;
    const small = scene === CAMP ? Math.sqrt((x1 - x0) / 0.92) : 1;   // a smaller campfire has smaller flames
    const look: AirLook = {
      w: L, pitch: [x0, x1], ring, base: ground, depth: scene === CAMP ? 0.045 : 0.03, lively,
      fuel: scene === COALS ? 0.4 + 0.45 * flames : 0.5 + 0.8 * flames, heart: scene === CAMP ? 1 : 0, ragged: scene === COALS ? 0.07 : 0, idle: (scene === CAMP ? 0.8 : ring ? 0.7 : 0.42) * (1 - 0.45 * rest), smoke: 0.4 + 1.2 * smoke,
      rise: scene === CAMP ? 2.7 * small : scene === COALS ? 3.6 : 2.6, cool: (scene === CAMP ? 0.82 / (small * small) : scene === COALS ? 1.7 : 0.95) / (0.6 + 0.8 * flames), stir: (scene === CAMP ? 0.8 : 0.45) + 1.1 * wind, swirl: ring ? 0.9 : 0,
    };
    if (usesAir) {
      const fresh = this.air.fit(L, ring);
      if (fresh || this.warm > 0) { this.warm = 0; for (let i = 0; i < 40; i++) this.air.step(0.03, f.time - (40 - i) * 0.03, this.trail, look); }
      this.air.step(dt, f.time, this.trail, look);
    }

    // ------------------------------------------------ sparks
    const S = this.sparks;
    const fine = () => 0.0004 + 0.0011 * r.next() ** 3;
    const mv: SparkMove = { dt, time: f.time, air: usesAir ? this.air : null, airW: L, turb: 0.35 + 1.1 * wind, float: 0.34, fall: 0, wind: 0 };
    const [night, hot, flame, deep, smokeC] = this.pal.colors.map(lin);
    const sl: SparkLook = {
      cam: [cx, scene === COALS ? horizon : 0.45, A, 1], px: 1 / this.h, bokeh: 0.35 + 1.3 * (P.bokeh ?? 0.5), size: tall ? 0.8 : 1, time: f.time, flick: 0.3, cooling: 0.8,
      long: 0.06 + 0.45 * trailLen * trailLen + 0.16 * trailLen, tail: 1.3, halo: 1, segs: this.ctx.tier >= 2 ? 14 : 9, hot, flame, deep,
    };
    if (scene === ORGAN) {
      // a struck note lets a pinch of sparks go from the tip of its flame
      mv.floor = [shore + 0.004, 0.2, 1]; sl.cam = [cx, 0.45, A, 1];
      this.struck(f.realDt, (k, s) => {
        const u = (Math.floor(k / (SPEC_N - 1) * (NOZZLES - 0.01)) + 0.5) / NOZZLES;
        for (let i = (6 + 26 * s * s) * many; i > 0; i--) S.add(x0 + (x1 - x0) * u + r.gauss() * 0.004, ground + 0.02 + r.next() * 0.1 * s, 0, r.gauss() * 0.05, (0.3 + 0.9 * s) * (0.3 + 0.7 * r.next()), 0, 0.9 + 2 * r.next(), fine(), 0.6 + 0.6 * r.next(), 0.2);
      });
      for (let i = this.due(1, 10 * many, dt); i > 0; i--) S.add(at(this.pick()), ground + 0.05, r.range(0, 0.8), r.gauss() * 0.03, 0.2, 0, 3 + 3 * r.next(), 0.0006, 0.4, 0);
    } else if (scene === COALS || scene === CAMP || ring) {
      const depth = () => (ring ? 0 : scene === CAMP ? r.range(-0.12, 0.25) : r.range(-0.25, 0.7));
      this.struck(f.realDt, (k, s) => { if (this.jets.length < 24) this.jets.push({ x: at(k / (SPEC_N - 1)), z: depth() * 0.5, s: s * Math.min(1.2, lively), t: 0, left: 0, k }); });
      for (const j of this.jets) {
        j.t += dt; j.left += dt / 0.13 * (18 + 90 * j.s * j.s) * many * (scene === CAMP ? 0.8 : 1);
        while (j.left >= 1) {
          j.left--;
          const v = (0.4 + 1.7 * j.s) * (0.2 + 0.8 * r.next()) * (scene === CAMP ? 0.9 : 1), sp = 0.12 + 0.08 * j.s;
          S.add(j.x + r.gauss() * 0.01, ground + r.next() * 0.02, j.z + r.gauss() * 0.04, r.gauss() * sp * (0.6 + v), v, r.gauss() * 0.12, 0.9 + 1.7 * r.next() * (0.5 + j.s), fine() * (1 + 0.5 * j.s), 0.75 + 0.6 * r.next(), 0.3 + 0.3 * r.next());
        }
      }
      this.jets = this.jets.filter((j) => j.t < 0.13);
      // the fire always spits a few, most where it is loudest
      for (let i = this.due(0, (70 + 380 * hear.energy) * many * (1 - 0.6 * rest), dt); i > 0; i--) {
        S.add(at(this.pick()), ground + r.next() * 0.03, depth(), r.gauss() * 0.06, 0.15 + 0.5 * r.next(), r.gauss() * 0.05, 2 + 3.5 * r.next(), fine() * 0.85, 0.4 + 0.5 * r.next(), 0.05);
      }
      // dust far away, and a few big soft ones close to the eye
      for (let i = this.due(1, 26 * many, dt); i > 0; i--) S.add(r.next() * L, ground + r.next() * 0.5, ring ? 0 : 0.8 + r.next(), r.gauss() * 0.03, 0.1, 0, 4 + 4 * r.next(), 0.0007, 0.3, 0);
      if (!ring) for (let i = this.due(2, 2.6 * (0.4 + 1.2 * hear.energy) * Math.min(1.4, many), dt); i > 0; i--) S.add(cx + (r.next() - 0.5) * A * 0.62, ground + 0.05 + r.next() * 0.1, r.range(-0.62, -0.42), r.gauss() * 0.02, 0.16 + 0.1 * r.next(), 0, 4 + 2.5 * r.next(), 0.0022 + 0.002 * r.next(), 0.9, 0);
      if (ring) { sl.ring = [L, ringR, ringPer]; sl.cam = [cx, 0.5, A, 1]; mv.wind = 0.14; }
    } else if (scene === WHIRL) {
      const foot = 0.1, tallness = 0.95;
      mv.axis = [cx, 2.4 * (0.5 + wind) * (0.8 + 0.5 * hear.energy), 1, foot]; mv.funnel = [0.035, tall ? A * 0.3 : 0.3, 1.25]; mv.float = 0.95; mv.turb *= 0.8;
      sl.cam = [cx, 0.42, A, 1]; sl.behind = 1;
      // a struck note lets go of a hoop of sparks at its own height
      this.struck(f.realDt, (k, s) => {
        const u = k / (SPEC_N - 1), y = foot + u * tallness * 0.86, R = mv.funnel![0] + mv.funnel![1] * Math.pow(y - foot + 1e-4, mv.funnel![2]);
        for (let i = (20 + 90 * s * s) * many; i > 0; i--) {
          const a = r.next() * 6.2832, q = R * (0.85 + 0.3 * r.next()), v = 0.5 + 0.9 * s;
          S.add(cx + Math.cos(a) * q, y + r.gauss() * 0.01, Math.sin(a) * q, (-Math.sin(a) * 1.1 + Math.cos(a) * 0.45) * v, 0.15 + 0.2 * r.next(), (Math.cos(a) * 1.1 + Math.sin(a) * 0.45) * v, 1 + 1.6 * r.next(), fine() * (1.1 + 0.5 * s), 0.8 + 0.6 * r.next(), 0.1);
        }
      });
      for (let i = this.due(0, (260 + 700 * hear.energy) * many * (1 - 0.55 * rest), dt); i > 0; i--) {
        const a = r.next() * 6.2832, y = r.next() < 0.6 ? foot : foot + this.pick() * 0.7, R = mv.funnel[0] + mv.funnel[1] * Math.pow(y - foot + 1e-4, mv.funnel[2]);
        S.add(cx + Math.cos(a) * R, y + r.next() * 0.03, Math.sin(a) * R, -Math.sin(a) * 0.4, 0.3 + 0.3 * r.next(), Math.cos(a) * 0.4, 1.4 + 2.2 * r.next(), fine(), 0.45 + 0.6 * r.next(), 0.05);
      }
    } else if (scene === WILLOW) {
      mv.fall = 0.2; mv.turb *= 0.35;
      sl.long = 0.5 + 1.3 * trailLen; sl.tail = 1.1; sl.flick = 0.55; sl.cooling = 0.62; sl.cam = [cx, 0.5, A, 1]; sl.segs = this.ctx.tier >= 2 ? 22 : 13;
      this.burstWait -= f.realDt;
      // of the notes struck together, the one that has waited longest for the sky opens
      let best = -1, bs = 0, bw = 0;
      this.struck(f.realDt, (k, s) => { const w = s * (0.25 + Math.min(1, Math.abs(k - this.lastBurst) / 18)); if (w > bw) { bw = w; best = k; bs = s; } });
      // in the quiet, a slow soft one now and then
      this.idle = rest > 0.5 ? this.idle + dt : 1.5;
      if (this.idle > 3.2) { this.idle = r.next(); best = r.int(4, SPEC_N - 5); bs = 0.35; }
      if (best >= 0 && this.burstWait <= 0) {
        const k = best, s = bs;
        this.burstWait = 0.34; this.lastBurst = k;
        const u = k / (SPEC_N - 1), x = x0 + (x1 - x0) * (0.06 + 0.88 * u), y = 0.62 + 0.2 * r.next() + 0.06 * s, z = r.range(0.15, 0.7);
        const v0 = (0.24 + 0.3 * s) * (tall ? 0.7 : 1), rise = 0.12;
        for (let i = (50 + 120 * s) * many; i > 0; i--) {
          const c = r.next() * 2 - 1, a = r.next() * 6.2832, q = Math.sqrt(1 - c * c), v = v0 * (0.75 + 0.3 * r.next());
          S.add(x, y, z, Math.cos(a) * q * v, c * v + rise, Math.sin(a) * q * v, 2.0 + 1.9 * r.next(), 0.0008 + 0.0008 * r.next(), 0.7 + 0.5 * r.next(), 1);
        }
      }
    } else if (scene === FALL) {
      mv.fall = 0.5; mv.turb *= 0.3; mv.floor = [shore + 0.004, 0.25, 1];
      sl.long = 0.14 + 0.75 * trailLen; sl.flick = 0.5; sl.cooling = 0.6; sl.cam = [cx, 0.5, A, 1];
      for (let i = this.due(0, 4600 * many * (0.35 + 0.65 * hear.energy), dt); i > 0; i--) {
        const u = this.pick(), v = hear.at(u), h2 = hear.hitAt(u), lifeT = 0.75 + 1.6 * v + 0.6 * h2;
        S.add(x0 + (x1 - x0) * u + r.gauss() * 0.004, 0.93 + r.gauss() * 0.004, r.range(0, 0.25), r.gauss() * (0.03 + 0.1 * h2), 0.03 - 0.12 * r.next(), r.gauss() * 0.04, lifeT * (0.45 + 0.7 * r.next()), 0.0004 + 0.0007 * r.next(), 0.35 + 0.4 * v + 0.5 * h2, 1);
      }
    } else {
      this.float(f, dt, many, x0, x1, shore, lively);
      for (let i = this.due(1, 14 * many, dt); i > 0; i--) S.add(r.next() * A, shore + r.next() * 0.4, r.range(-0.2, 1), r.gauss() * 0.02, 0.05, 0, 4 + 4 * r.next(), 0.0007, 0.35, 0);
      mv.float = 0.1; mv.turb *= 0.4;
    }
    S.move(mv);

    // ------------------------------------------------ picture
    const common = (p: Program) => p.use().f('uAspect', A).f('uTime', f.time).f('uAirW', L).f('uPx', 1 / this.h).f('uLively', lively).f('uSmokeAmt', smoke * 2)
      .f('uPitch', x0, x1).f('uRing', ring ? L : 0).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head)
      .v3('uNight', night).v3('uHot', hot).v3('uFlame', flame).v3('uDeep', deep).v3('uSmoke', smokeC);
    if (lake) {
      if (!this.sky) this.sky = new Target(gl, this.w, this.h, this.ctx.caps.floatRT);
      if (scene === ORGAN) common(this.pOrgan).f('uTall', 0.45 + 1.0 * flames).f('uSway', 0.15 + 0.9 * wind).f('uShore', shore).f('uRoot', ground).f('uCount', NOZZLES);
      else common(this.pSky).f('uShore', shore).f('uGlowAll', this.glowAll);
      blit(gl, this.sky);
      this.sky.bind();
      S.draw(sl);
      if (scene === LANTERNS) {
        blendPremul(gl);
        this.pLant.use().f('uAspect', A).v3('uHot', hot).v3('uFlame', flame).v3('uDeep', deep);
        this.inst.draw();
        blendOff(gl);
      }
      common(this.pLake).tex('uSky', this.sky.tex).f('uShore', shore).f('uMist', scene === ORGAN ? 0 : 1);
      blit(gl, out);
    } else {
      if (scene === COALS) {
        const tier = this.ctx.preview ? 0 : this.ctx.tier, k = [0.4, 0.5, 0.6, 0.7][tier] ?? 0.5, top = horizon + 0.005, bw = Math.round(this.w * k), bh = Math.round(this.h * k * top);
        if (!this.bed || this.bed.w !== bw || this.bed.h !== bh) { this.bed?.dispose(); this.bed = new Target(gl, bw, bh, this.ctx.caps.floatRT); }
        common(this.pBed).tex('uLump', this.lump!.tex).f('uBed', cx, horizon, ground, 0.08).f('uTop', top).i('uSteps', [28, 40, 56, 72][tier] ?? 48);
        blit(gl, this.bed);
        common(this.pCoals).tex('uAir', this.air.heat.read.tex).tex('uBedTex', this.bed.tex).f('uTop', top).f('uBed', cx, horizon, ground, 0.08);
      }
      else if (scene === CAMP) { this.stack(); common(this.pCamp).tex('uAir', this.air.heat.read.tex).tex('uLump', this.lump!.tex).f('uBed', cx, (x1 - x0) / 0.92, ground, (x1 - x0) / 2).v3('uLogA[0]', this.logA).v3('uLogB[0]', this.logB).fv('uLogR', this.logR); }
      else if (ring) common(this.pRing).tex('uAir', this.air.heat.read.tex).tex('uLump', this.lump!.tex).f('uRingAt', cx, 0.5, ringR, ringPer);
      else common(this.pWhirl).f('uAxisAt', cx, 0.1, this.turn, 0.95).f('uShape', ...mv.funnel!);
      blit(gl, out);
      out.bind();
      S.draw(sl);
    }
  }

  /** Seven logs leaning on each other: from, to, thickness. */
  private stack() {
    const logs = [
      [-0.4, 0.04, -0.08, 0.13, 0.1, 0.04, 0.045], [0.41, 0.045, -0.04, -0.1, 0.12, 0.06, 0.048], [-0.24, 0.036, -0.32, 0.05, 0.14, 0.02, 0.04],
      [0.27, 0.036, -0.3, -0.06, 0.15, 0.03, 0.038], [-0.28, 0.035, 0.28, 0.08, 0.16, -0.02, 0.04], [-0.17, 0.03, 0.08, 0.05, 0.3, 0.0, 0.028], [0.19, 0.03, 0.12, -0.04, 0.27, 0.01, 0.03],
    ];
    logs.forEach((l, i) => { this.logA.set(l.slice(0, 3), i * 3); this.logB.set(l.slice(3, 6), i * 3); this.logR[i] = l[6]; });
  }

  /** The lanterns: a struck note lets one go from the far shore and makes every lantern of its pitch flare. */
  private float(f: Frame, dt: number, many: number, x0: number, x1: number, shore: number, lively: number) {
    const r = this.rng, A = this.A, max = Math.round(Math.min(150, 26 + 60 * many)), all = this.lanterns;
    const make = (k: number, y: number): Lantern => {
      const z = r.next() < 0.22 ? r.range(-0.45, 0.1) : r.range(0.3, 3.2);
      return { x: x0 + (x1 - x0) * (k / (SPEC_N - 1)) + r.gauss() * 0.02, y, z, k, ph: r.next() * 40, g: 0.3, age: 0, v: 0.75 + 0.5 * r.next(), sz: 0.85 + 0.3 * r.next() };
    };
    if (!all.length) for (let i = 0; i < max * 0.75; i++) { const l = make(r.int(0, SPEC_N - 1), shore + (1.05 - shore) * r.next()); l.age = 5; all.push(l); }
    this.struck(f.realDt, (k) => { if (all.length < max) all.push(make(k, shore + 0.012)); });
    if (this.due(3, 1.5, dt) && all.length < max * 0.8) all.push(make(r.int(0, SPEC_N - 1), shore + 0.012));
    for (const l of all) {
      const s = 1 / (1 + l.z);
      l.age += dt; l.y += dt * 0.055 * l.v * (0.35 + 0.65 * s);
      l.x += dt * 0.02 * (noise1(f.time * 0.1 + l.ph, 3) - 0.5);
      l.g = env(l.g, 0.22 + (0.5 * this.hear.spec[l.k] + 0.75 * this.hear.hit[l.k]) * lively, f.realDt, 0.04, 0.4);
    }
    this.lanterns = all.filter((l) => l.y < 1.16);
    this.lanterns.sort((a, b) => b.z - a.z);
    const d = this.inst.data;
    this.inst.count = Math.min(this.lanterns.length, this.inst.max);
    for (let i = 0; i < this.inst.count; i++) {
      const l = this.lanterns[i], s = 1 / (1 + l.z), o = i * 8, born = Math.min(1, l.age / 3), size = 0.034 * s * l.sz * (A < 1 ? 0.8 : 1) * (0.25 + 0.75 * born * (2 - born));
      d[o] = l.x + 0.006 * Math.sin(f.time * 0.6 + l.ph); d[o + 1] = l.y; d[o + 2] = size; d[o + 3] = l.g;
      d[o + 4] = 0; d[o + 5] = Math.min(1, l.age / 0.35) * (0.55 + 0.45 * Math.min(1, s * 1.6)); d[o + 6] = 0.07 * Math.sin(f.time * 0.5 + l.ph * 1.7); d[o + 7] = Math.max(1.1 / this.h / size, s > 1.25 ? (s - 1.25) * 0.12 : 0);
    }
  }
  dispose() { this.air.dispose(); this.sparks.dispose(); this.trail.dispose(); this.inst.dispose(); this.lump?.dispose(); this.sky?.dispose(); this.bed?.dispose(); }
}

const SCENES = ['Coals', 'Campfire', 'Whirl', 'Ring', 'Willow', 'Golden fall', 'Lanterns', 'Fire organ'];
const fireplace = (p: Record<string, number>) => [COALS, CAMP, RING, ORGAN].includes(Math.round(p.scene ?? 0));

export const embers: ArtworkDef = {
  id: 'embers',
  name: 'Embers',
  collection: 'Flow',
  blurb: 'A fire on a summer night, low notes on the left and high notes on the right. Held notes feed the flames and heat the coals, struck notes throw fountains of sparks.',
  palettes,
  roles: ['Night', 'White heat', 'Flame', 'Ember', 'Smoke'],
  tint: 2,
  controls: [
    { id: 'scene', label: 'Fire', hint: 'What is burning', min: 0, max: 7, step: 1, default: 0, hidden: true, format: (v) => SCENES[Math.round(v)] ?? '' },
    { id: 'sparks', label: 'Sparks', hint: 'How many sparks the music throws', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'flames', label: 'Flames', hint: 'How high the flames reach', min: 0, max: 1, step: 0.01, default: 0.45, when: fireplace },
    { id: 'wind', label: 'Air', hint: 'Still air, or wild eddies that carry the sparks around', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'trail', label: 'Trails', hint: 'Points of light, or long glowing streaks', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'smoke', label: 'Smoke', hint: 'How much smoke hangs in the light', min: 0, max: 1, step: 0.01, default: 0.45, when: (p) => Math.round(p.scene ?? 0) !== WHIRL },
    { id: 'bokeh', label: 'Lens blur', hint: 'How soft the sparks close to you are', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera', when: (p) => [COALS, CAMP, WHIRL].includes(Math.round(p.scene ?? 0)) },
  ],
  finish: { grain: 0.045, bloom: 0.13, vignette: 0.2, lift: [0.003, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Embers(ctx),
  variants: [
    { name: 'Coals', palette: 'fire', params: { scene: COALS } },
    { name: 'Campfire', palette: 'fire', params: { scene: CAMP, flames: 0.55, sparks: 0.5 } },
    { name: 'Whirl', palette: 'dusk', params: { scene: WHIRL, trail: 0.6 } },
    { name: 'Ring', palette: 'fire', params: { scene: RING, flames: 0.5 } },
    { name: 'Fire organ', palette: 'fire', params: { scene: ORGAN, flames: 0.55 } },
    { name: 'Willow', palette: 'gold', params: { scene: WILLOW, trail: 0.5 } },
    { name: 'Golden fall', palette: 'gold', params: { scene: FALL } },
    { name: 'Lanterns', palette: 'dusk', params: { scene: LANTERNS } },
  ],
};
