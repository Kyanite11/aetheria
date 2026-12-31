// Shaders for Night Drive. Everything stands in road coordinates (u = metres to the right of the
// centre line, h = metres above the road, s = metres ahead) and is bent along the road's path in the
// vertex shader, so buildings, lamps, cars and the asphalt always agree on the curve.

import { PRELUDE } from '../../gl/core';
import { TRAIL_GLSL } from './hear';

export const PN = 128, PBACK = 5;

const VHEAD = `#version 300 es
precision highp float;
precision highp int;
uniform mat4 uVP;
uniform vec4 uPath[${PN}];   // x, y, z, heading; every uStep m, starting ${PBACK} steps behind us
uniform float uStep;
uniform float uFlip;         // -1 draws the mirror world under the road
uniform float uWater;        // height of the water below the road
uniform vec2 uRot;           // cos, sin of our heading, for the far city that doesn't turn with us
uniform vec3 uEye;
uniform float uPx;           // size of one pixel at one metre
vec3 road(vec3 q) {
  float i = clamp(q.z / uStep + ${PBACK.toFixed(1)}, 0.0, ${(PN - 1.001).toFixed(3)});
  int k = int(i);
  vec4 p = mix(uPath[k], uPath[k + 1], i - float(k));
  float e = q.z - (i - ${PBACK.toFixed(1)}) * uStep, c = cos(p.w), n = sin(p.w);
  float h = uFlip < 0.0 ? -max(q.y, 0.0) : q.y;
  return p.xyz + vec3(c, 0.0, n) * q.x + vec3(0.0, h, 0.0) + vec3(n, 0.0, -c) * e;
}
vec3 worldAt(vec3 q) {       // q = metres right, up, ahead in the city's own frame
  float h = uFlip < 0.0 ? 2.0 * uWater - max(q.y, uWater) : q.y;
  return vec3(q.x * uRot.x - q.z * uRot.y, h, -(q.z * uRot.x + q.x * uRot.y));
}
vec3 place(vec3 q, float world) { return world > 0.5 ? worldAt(q) : road(q); }
`;

/** Colour of the air: the sky's gradient, and everything fading into it. */
const AIR = `
uniform vec3 uNight, uHaze, uWin, uNeon, uLamp, uTail;
uniform float uFog, uSeaFog;
uniform vec3 uGlow;     // direction of the city's glow
vec3 air(vec3 d) {
  float y = max(d.y, 0.0);
  float g = max(dot(normalize(vec3(d.x, 0.0001, d.z)), uGlow), 0.0);
  vec3 lo = uHaze * (0.40 + 0.75 * g * g * g);
  return mix(lo, uNight * 0.8, 1.0 - exp(-y * (7.5 - 2.5 * g)));
}
vec3 foggedBy(vec3 c, vec3 rel, float k) {
  float d = length(rel);
  float a = 1.0 - exp(-pow(d * uFog * k, 1.45));
  return mix(c, air(rel / max(d, 1e-3)), a);
}
vec3 fogged(vec3 c, vec3 rel) { return foggedBy(c, rel, 1.0); }
`;
const BEAT = `
uniform sampler2D uBeat;   // kick and snare over the last two seconds
vec2 beat(float ago) { return textureLod(uBeat, vec2((clamp(ago, 0.0, 2.05) * 60.0 + 0.5) / 128.0, 0.5), 0.0).rg; }
`;
const FHEAD = (ins: string) => PRELUDE.replace('in vec2 vUv;', ins);

// ------------------------------------------------------------------ sky
export const SKY_F = PRELUDE + AIR + `
uniform vec3 uRight, uUp, uFwd;
uniform vec2 uTan;
uniform float uTime, uStars, uClouds;
uniform vec4 uMoon;      // direction, size (0 = none)
uniform float uMoonGlow;
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * uTan;
  vec3 d = normalize(uFwd + uRight * q.x + uUp * q.y);
  vec3 col = air(d);
  float y = d.y;
  if (y > -0.02) {
    vec2 a = vec2(atan(d.x, -d.z), y);
    if (uClouds > 0.01) {
      // long low cloud banks, lit from below by the city
      vec2 c = d.xz / (0.16 + max(y, 0.0)) * 0.55;
      float n = fbm(c * vec2(0.9, 1.5) + vec2(uTime * 0.006, uTime * 0.01), 5);
      float m = smoothstep(0.42, 0.78, n) * smoothstep(0.03, 0.2, y) * uClouds;
      float g = max(dot(normalize(vec3(d.x, 0.0001, d.z)), uGlow), 0.0);
      vec3 lit = uHaze * (0.75 + 0.9 * g) * (0.55 + 0.75 * smoothstep(0.8, 0.45, n)) * exp(-max(y, 0.0) * 1.9);
      col = mix(col, lit + uNight * 0.6, m * 0.62);
    }
    vec2 g2 = a * 150.0; vec2 id = floor(g2);
    vec2 h = hash22(id);
    float st = step(0.985, hash12(id + 7.3)) * exp(-dot(fract(g2) - 0.25 - 0.5 * h, fract(g2) - 0.25 - 0.5 * h) * 70.0);
    col += mix(uWin, vec3(1.0), 0.6) * st * uStars * (0.2 + 0.6 * h.x * h.x) * smoothstep(0.06, 0.45, y) * (0.75 + 0.25 * sin(uTime * (0.7 + h.y) + h.x * 40.0));
  }
  if (uMoon.w > 0.0) {
    // measured on the picture plane, so the disc stays round even at the edge of a wide lens
    float mz = dot(uMoon.xyz, uFwd);
    vec2 mq = q - vec2(dot(uMoon.xyz, uRight), dot(uMoon.xyz, uUp)) / max(mz, 0.05);
    float r = mz > 0.05 ? length(mq) : 9.0;
    float px = fwidth(r) * 1.2;
    vec3 mc = mix(uWin, vec3(1.0, 0.98, 0.94), 0.45);
    // soft seas on the disc
    vec2 mp = mq / uMoon.w;
    float sea = smoothstep(0.35, 0.75, fbm(mp * 1.7 + 4.2, 3));
    float disc = smoothstep(uMoon.w + px, uMoon.w - px, r);
    col = mix(col, mc * (0.96 - 0.24 * sea) * (0.86 + 0.14 * smoothstep(1.0, 0.3, length(mp))), disc);
    float o = max(r - uMoon.w, 0.0);
    col += mc * (exp(-o * 16.0) * 0.16 + exp(-o * 4.2) * 0.085) * (1.0 - disc) * uMoonGlow;
  }
  fragColor = vec4(col, 1.0);
}`;

// ------------------------------------------------------------------ buildings (and other boxes)
export const BOX_V = VHEAD + `
layout(location=0) in vec3 aP;    // -1..1, 0..1, -1..1
layout(location=1) in vec3 aN;
layout(location=2) in vec4 iA;    // u, s, bottom, top
layout(location=3) in vec4 iB;    // half u, half s, seed, pitch
layout(location=4) in vec4 iC;    // style, whole height, world, lamp phase s
out vec2 vF; out vec3 vRel; out vec3 vN;
flat out vec4 vI; flat out vec4 vJ;
void main() {
  float h = mix(iA.z, iA.w, aP.y);
  vec3 q = vec3(iA.x + aP.x * iB.x, h, iA.y + aP.z * iB.y);
  vec3 p = place(q, iC.z);
  vRel = p - uEye;
  float w = abs(aN.x) > 0.5 ? iB.y : iB.x;
  vF = vec2((abs(aN.x) > 0.5 ? aP.z : aP.x) * w + w, h);
  if (abs(aN.y) > 0.5) vF = vec2(q.x, q.z);
  vN = aN;
  vI = vec4(iB.z, iB.w, iC.x, iC.y);
  vJ = vec4(w * 2.0, iA.z, iC.w, iC.z);
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const BOX_F = FHEAD('in vec2 vF; in vec3 vRel; in vec3 vN; flat in vec4 vI; flat in vec4 vJ;') + AIR + TRAIL_GLSL + BEAT + `
uniform float uReact, uDens, uTime, uFlipF;
vec3 cellCol(vec2 g, vec2 L, vec2 fw, vec2 ws, vec2 mus, float floors, float dens, float rows) {
  vec2 sc = exp2(L), q = g / sc, id = floor(q), f = fract(q) - 0.5;
  vec2 o = vec2(vI.x * 371.0, vI.x * 97.0) + L * 19.0;
  vec2 r = hash22(id + o), r2 = hash22(id.yx * 1.31 + o + 51.7);
  float y = (id.y + 0.5) * sc.y / floors;
  // whole floors are lit in some offices
  float row = step(1.0 - rows, hash12(vec2(id.y, o.x + 3.0)));
  float on = step(1.0 - dens - 0.55 * row * step(0.2, r2.y), r.x);
  float steady = on * (0.07 + 0.55 * r.y * r.y * r.y);
  // the music climbs: a pitch fills its building from the street up
  float top = mus.x * 1.06;
  float eq = smoothstep(top + 0.03, top - 0.16, y) * smoothstep(0.03, 0.2, mus.x);
  float cx = (y - top * 0.94) * 9.0, crest = exp(-cx * cx) * smoothstep(0.08, 0.3, mus.x);
  float m = eq * step(r2.x, 0.70) * (0.22 + 0.7 * mus.x + 0.4 * mus.y) * (0.45 + 0.75 * r2.y);
  vec2 s = mix(ws, vec2(0.5), step(0.5, L));
  vec2 a = clamp((s - abs(f)) / max(fw / sc, vec2(1e-4)) + 0.5, 0.0, 1.0);
  a = mix(a, vec2(1.0), step(0.5, L));
  float shape = a.x * a.y;
  // near panes: a mullion, and a blind drawn part of the way down
  float nearby = 1.0 - smoothstep(0.02, 0.09, max(fw.x, fw.y));
  shape *= 1.0 - nearby * 0.75 * clamp((0.012 - abs(abs(f.x) - (ws.x > 0.4 ? 0.16 : 0.0))) / max(fw.x, 1e-4) + 0.5, 0.0, 1.0);
  shape *= 1.0 - nearby * 0.5 * clamp((f.y - s.y + 0.55 * r2.x) / max(fw.y, 1e-4) + 0.5, 0.0, 1.0) * step(0.45, r2.x);
  float fill = mix(1.0, ws.x * 2.0, step(0.5, L.x)) * mix(1.0, ws.y * 2.0, step(0.5, L.y));
  vec3 warm = mix(uWin, uLamp, r2.x * 0.55), cool = mix(uWin, vec3(0.72, 0.86, 1.0), 0.45);
  vec3 tint = mix(warm, cool, step(0.8, r2.y) * 0.8);
  // a ceiling lamp and a sill: brighter toward the top of each pane
  float pane = mix(0.72 + 0.7 * smoothstep(-0.4, 0.4, f.y), 1.0, step(0.5, L.y));
  return (tint * steady + mix(uWin, uNeon, clamp(0.25 + 1.1 * crest, 0.0, 1.0)) * m * (1.0 + 1.3 * crest) * uReact) * shape * fill * pane;
}
vec3 concrete() {
  vec3 col = uNight * 0.5 + uHaze * 0.06 + uLamp * 0.03 * exp(-max(vF.y, 0.0) / 6.0);
  if (vN.y < -0.5) col = uNight * 0.3 + uLamp * 0.055 * (0.5 + 0.5 * sin(vF.x * 0.5));
  return col + uLamp * vI.w * 0.05;
}
/** A sign: a lit panel with a tube around its edge. */
vec3 signCol(vec2 fv, vec2 t) {
  vec2 e = vec2(vJ.x, vI.w), p = vec2(vF.x, vF.y - vJ.y), c = p - e * 0.5, q = abs(c) - e * 0.5 + 0.37;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.25, px = max(fv.x, fv.y);
  float lv = 0.28 + (0.6 * t.x + 1.3 * t.y) * uReact;
  vec3 tone = vI.z > 11.5 ? uTail : vI.z > 10.5 ? uWin : uNeon;
  float x = sd + 0.18, tube = exp(-x * x / max(0.0022, px * px)) + 0.15 * exp(-abs(x) * 6.0);
  float seg = p.y / 1.5, k = floor(seg), f = seg - k - 0.5;
  // letters of bent tube: two or three strokes across and one or two down, no real script
  vec2 r = hash22(vec2(k, vI.x * 91.0)), r2 = hash22(vec2(k + 31.0, vI.x * 57.0)), q2 = vec2(c.x / e.x, f);
  float w = 0.27, dl = 9.0;
  dl = min(dl, length(vec2(max(abs(q2.x) - w, 0.0) * e.x, (q2.y - 0.30 + 0.06 * r.x) * 1.5)));
  dl = min(dl, length(vec2(max(abs(q2.x - 0.05 + 0.1 * r.y) - w * (0.5 + 0.5 * r.x), 0.0) * e.x, (q2.y - 0.02) * 1.5)));
  dl = min(dl, length(vec2(max(abs(q2.x) - w * step(0.3, r2.x), 0.0) * e.x, (q2.y + 0.30 - 0.05 * r.y) * 1.5)));
  dl = min(dl, length(vec2((q2.x - (r2.y - 0.5) * 0.4) * e.x, max(abs(q2.y) - 0.30, 0.0) * 1.5)));
  float bar = (exp(-dl * dl / max(0.0028, px * px)) + 0.22 * exp(-dl * 7.0)) * step(abs(c.y), e.y * 0.5 - 0.45);
  return tone * lv * (abs(vN.z) < 0.5 ? 0.12 : 0.07 + 0.55 * tube + 1.7 * bar);
}
void main() {
  float style = vI.z, d = length(vRel);
  vec2 fv = max(vec2(length(vec2(dFdx(vF.x), dFdy(vF.x))), length(vec2(dFdx(vF.y), dFdy(vF.y)))), vec2(1e-4));
  float yb = clamp(vF.y / max(vI.w, 1.0), 0.0, 1.0);
  // the light climbs a building over a third of a second instead of jumping up
  vec2 now = (trail(vI.y, 0.0) + trail(vI.y, 0.08) + trail(vI.y, 0.16) + trail(vI.y, 0.25) + trail(vI.y, 0.35)) * 0.2;
  vec2 mus = vec2(now.x, trail(vI.y, yb * 0.55).y);
  vec3 V = vRel / max(d, 1e-3), col = uNight * 0.24 + uHaze * 0.02 * (1.0 - vJ.w);
  if (style > 19.5) col = concrete();
  else if (style > 9.5) col = signCol(fv, now);
  else if (abs(vN.y) < 0.5) {
    vec2 cell = style < 0.5 ? vec2(3.3, 3.7) : style < 1.5 ? vec2(4.4, 3.2) : style < 2.5 ? vec2(7.5, 3.9) : vec2(2.1, 3.9);
    vec2 ws = style < 0.5 ? vec2(0.33, 0.29) : style < 1.5 ? vec2(0.2, 0.27) : style < 2.5 ? vec2(0.47, 0.24) : vec2(0.27, 0.44);
    float dens = (style < 1.5 ? 0.2 : 0.15) * uDens, rows = style > 1.5 && style < 2.5 ? 0.3 : 0.05;
    vec2 n = max(vec2(1.0, 3.0), floor(vec2(vJ.x - 1.0, vI.w) / cell)), k = n / vec2(vJ.x - 1.0, vI.w);
    vec2 g = vec2(vF.x - 0.5, vF.y) * k, fw = fv * k;
    // panes merge into soft groups when they get smaller than a pixel or two, so the far city glitters without crawling
    vec2 L = max(log2(fw * 2.3), 0.0), l0 = floor(L), t = smoothstep(0.25, 1.0, L - l0);
    vec3 w = vec3(0.0);
    for (int i = 0; i < 4 + uZero_; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1)), m = mix(1.0 - t, t, o);
      if (m.x * m.y > 0.001) w += cellCol(g, l0 + o, fw, ws, mus, n.y, dens, rows) * m.x * m.y;
    }
    float street = step(vJ.w, 0.5) * step(0.0, vJ.z);
    float inside = step(0.0, g.x) * step(g.x, n.x) * step(vF.y, vI.w - 0.8) * step(mix(vJ.y + 1.0, 4.6, street), vF.y);
    // glass between the floors catches the sky at a glancing angle
    float gl = 1.0 - abs(abs(vN.x) > 0.5 ? V.x : V.z);
    col += uHaze * (0.03 + 0.14 * gl * gl * gl) * smoothstep(0.0, 60.0, vF.y) * (1.0 - vJ.w);
    col += w * inside * (1.5 + 1.7 * vJ.w);
    // the street's light on the lower floors, and the shop fronts
    float lp = mod(vF.x + vJ.z, 36.0) - 18.0, sn = beat(d / 230.0).y, y0 = max(vF.y, 0.0);
    col += street * uLamp * exp(-y0 / 6.5) * (0.018 + 0.07 * exp(-lp * lp / 40.0) * (0.55 + 1.2 * sn));
    float su = vF.x / 7.0, id = floor(su), f = su - id;
    vec2 r = hash22(vec2(id + vI.x * 53.0, vI.x * 17.0));
    float shop = street * step(vF.y, 4.3) * step(0.5, abs(vN.x)) * step(0.0, vF.y) * step(0.42, r.x);
    float glass = clamp((0.45 - abs(f - 0.5)) * 7.0 / fv.x + 0.5, 0.0, 1.0) * clamp((1.4 - abs(vF.y - 1.9)) / fv.y + 0.5, 0.0, 1.0);
    vec3 c = r.y < 0.6 ? uWin : r.y < 0.82 ? mix(uWin, uNeon, 0.75) : uLamp;
    // slim frames between the panes, a low display and a warm ceiling
    float fr = abs(fract(f * (r.y < 0.5 ? 3.0 : 4.0)) - 0.5);
    float inner = 1.0 - 0.65 * clamp((fr - 0.482) * 7.0 / (fv.x * 3.5) + 0.5, 0.0, 1.0);
    inner *= 1.0 - 0.45 * clamp((0.95 + 0.35 * step(0.5, fract(r.x * 7.0)) - vF.y) / fv.y + 0.5, 0.0, 1.0) * step(0.55, fract(r.x * 13.0));
    col += c * shop * (glass * inner * 0.6 * (0.65 + 0.5 * smoothstep(0.6, 3.2, vF.y)) + 0.035);
  } else if (vN.y < -0.5) col *= 0.5;
  // what rushes past right beside us is dimmer, so a row of bright fronts never blinks
  col *= mix(0.42, 1.0, smoothstep(6.0, 46.0, d));
  fragColor = vec4(foggedBy(col, vRel, 1.0 - 0.52 * vJ.w), 1.0);
}`;

// ------------------------------------------------------------------ the road and everything swept along it
export const SWEEP_V = VHEAD + `
layout(location=0) in vec4 aA;    // u, h, s, material
layout(location=1) in vec3 aB;    // normal u, h; distance around the profile
uniform float uS0, uCliff;
out vec4 vQ; out vec3 vRel; out vec3 vM;
float hash1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(hash1(i), hash1(i + vec2(1.0, 0.0)), u.x), mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), u.x), u.y); }
void main() {
  vec3 q = aA.xyz;
  if (aA.w > 4.5) {
    // the hillside: long folds, steeper where it stands back
    float s = q.z + uS0, a = smoothstep(5.0, 40.0, abs(q.x));
    float n = vn(vec2(s / 70.0, 1.7)) * 1.15 + 0.45 * vn(vec2(s / 26.0, q.x / 24.0)) + 0.2 * vn(vec2(s / 9.0, q.x / 9.0));
    q.y *= q.x < 0.0 ? 0.30 + n * uCliff : 0.8 + 0.3 * n;
  }
  vec3 p = road(q);
  vRel = p - uEye;
  vQ = vec4(q.x, q.y, q.z + uS0, aA.w);
  vM = aB;
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const SWEEP_F = FHEAD('in vec4 vQ; in vec3 vRel; in vec3 vM;') + AIR + TRAIL_GLSL + BEAT + `
uniform sampler2D uSmear, uSmear2, uMirror;
uniform vec2 uRes;
uniform float uWet, uHalf, uReact, uTime, uLampU, uLampOn, uLampGap, uTunnel, uSingle;
uniform vec4 uLead;       // u, s, brake light, on
uniform float uS0b;
float band(float x, float c, float w, float aa) { return clamp((w - abs(x - c)) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / aa); }
void main() {
  float u = vQ.x, h = vQ.y, s = vQ.z, mat = vQ.w, d = length(vRel), ahead = max(s - uS0b, 0.0);
  vec3 V = vRel / max(d, 1e-3), col;
  vec2 b = beat(ahead / 190.0);
  // pools of light under the lamps; the snare runs along them
  float lp = mod(s, uLampGap) - uLampGap * 0.5;
  float pool = uLampOn * (exp(-(lp * lp / 46.0 + (abs(u) - uLampU) * (abs(u) - uLampU) / 9.0))) * (0.6 + 1.5 * b.y * uReact);
  // our own headlights
  float hd = max(ahead, 0.5);
  float bx = (u - 1.8) / (1.3 + hd * 0.11), beam = exp(-bx * bx) * smoothstep(2.0, 9.0, hd) * exp(-hd / 24.0);
  vec2 sp = gl_FragCoord.xy / uRes;
  if (mat < 1.5) {
    float rough = vnoise(vec2(u * 0.55, s * 0.13)) * 0.65 + 0.35 * vnoise(vec2(u * 1.9, s * 0.5));
    float puddle = smoothstep(0.5, 0.74, rough) * smoothstep(0.0, 0.3, uWet);
    float grit = vnoise(vec2(u * 14.0, s * 7.0)) * exp(-d / 14.0);
    float cosT = clamp(-V.y, 0.0, 1.0), fr = 0.1 + 0.9 * pow(1.0 - cosT, 4.0);
    vec2 w = vec2(vnoise(vec2(u * 2.2, s * 0.9 + uTime * 0.25)) - 0.5, vnoise(vec2(u * 1.4 + 7.0, s * 0.6)) - 0.5) * vec2(0.0016, 0.028) / (0.4 + d * 0.05);
    w *= 1.0 - uTunnel; puddle *= 1.0 - uTunnel;
    vec4 r1 = texture(uSmear, sp + w), r2 = texture(uSmear2, sp + w * 0.6), r0 = texture(uMirror, sp + w * 1.6);
    vec4 r = mix(mix(r2, r1, 0.36 * (1.0 - uTunnel)), mix(r1, r0, 0.28), puddle);
    vec3 sky = air(vec3(V.x, -V.y, V.z)) * (1.0 - 0.8 * uTunnel);
    vec3 refl = r.rgb + sky * (1.0 - clamp(r.a, 0.0, 1.0));
    float gloss = uWet * fr * (0.62 + 0.55 * puddle + 0.25 * grit);
    float alb = 0.012 + 0.012 * rough + 0.012 * grit;
    col = uNight * 0.2 + (uLamp * pool * 2.1 + mix(uWin, vec3(1.0), 0.4) * beam * 1.3 + uHaze * 0.35) * alb;
    // the bass runs out along the reflections, away from us
    float kick = b.x * uReact;
    col += refl * gloss * (1.0 + 1.5 * kick * smoothstep(3.0, 14.0, ahead + 4.0));
    col += mix(uNeon, uLamp, 0.35) * kick * 0.05 * fr * (0.35 + 0.65 * puddle) * smoothstep(uHalf + 1.0, uHalf - 2.0, abs(u));
    if (mat < 0.5) {
      // paint: a double line in the middle, dashes between the lanes, lines at the edges
      float aa = max(fwidth(u), 1e-4), as = max(fwidth(s), 1e-4);
      float dash = clamp((2.2 - abs(mod(s, 12.0) - 6.0)) / as + 0.5, 0.0, 1.0);
      dash = mix(dash, 0.37, smoothstep(4.0, 10.0, as));
      float lines = max(band(abs(u), uHalf * 0.5, 0.07, aa) * dash * (1.0 - uSingle), band(abs(u), uHalf - 0.25, 0.07, aa));
      float mid = band(abs(u), 0.15, 0.048, aa);
      float wear = 0.7 + 0.3 * vnoise(vec2(u * 9.0, s * 2.0));
      vec3 light = uHaze * 0.16 + uLamp * (pool * 0.5 + 0.03) + mix(uWin, vec3(1.0), 0.4) * beam * 0.75;
      col += (lines * vec3(0.95, 0.93, 0.88) + mid * uLamp) * light * wear * (1.0 + 0.8 * kick);
      // shadow and brake light of the car ahead
      if (uLead.w > 0.0) {
        vec2 c = vec2(u - uLead.x, ahead - uLead.y);
        float sh = smoothstep(1.25, 0.6, length(vec2(c.x / 1.05, max(abs(c.y - 2.2) - 1.7, 0.0) / 0.8)));
        col *= 1.0 - 0.85 * sh * uLead.w;
        col += uTail * uLead.z * uLead.w * 0.1 * exp(-(c.x * c.x / 2.4 + min(c.y, 0.0) * min(c.y, 0.0) / 9.0)) * smoothstep(2.2, -0.6, c.y);
      }
    } else {
      col = mix(col, col * 0.75 + uNight * 0.12 + uLamp * pool * 0.03, 0.7);
      float kerb = smoothstep(0.5, 0.05, abs(abs(u) - uHalf - 0.1));
      col += uLamp * kerb * (0.012 + 0.05 * pool);
    }
  } else if (mat < 2.5) {
    // parapets: concrete with a thin line of light in the rail
    float face = abs(vM.x);
    col = uNight * 0.3 + uHaze * 0.05 + uLamp * pool * 0.1 + mix(uWin, vec3(1.0), 0.4) * beam * 0.1;
    float seam = 1.0 - 0.35 * band(mod(s, 6.0), 3.0, 0.05, max(fwidth(s), 1e-3));
    col *= mix(1.0, seam, face) * (0.75 + 0.35 * smoothstep(0.0, 0.9, h));
    // reflectors
    float ra = mod(s, 12.0) - 6.0;
    float rf = exp(-(ra * ra * 40.0 + (h - 0.62) * (h - 0.62) * 260.0)) * face;
    col += mix(uWin, uLamp, 0.6) * rf * (1.6 * exp(-ahead / 60.0) + 0.7 * b.y * uReact) * step(abs(u), uHalf + 1.6);
  } else if (mat < 4.5) {
    // the tunnel: tiled walls that carry the sound, low notes at the foot and high ones in the crown
    float a = vM.z;                                // 0 foot .. 1 crown
    vec2 t = trail(0.02 + 0.9 * a, ahead / 150.0);
    float as = max(fwidth(s), 1e-3), aa = max(fwidth(a), 1e-4);
    float joint = max(band(mod(s, 3.0), 1.5, 0.03, as), band(fract(a * 16.0), 0.5, 0.025, aa * 16.0));
    float ring = mod(s, 24.0) - 12.0;
    float ringL = exp(-ring * ring / 7.0) * (0.35 + 1.1 * b.y * uReact);
    vec3 tone = mix(uLamp, mix(uWin, uNeon, smoothstep(0.35, 1.0, a)), smoothstep(0.0, 0.5, a));
    col = uNight * 0.3 + uHaze * 0.03;
    col += tone * (0.008 + (0.20 * t.x * t.x + 0.34 * t.y) * uReact) * 0.55;
    col += uWin * ringL * 0.045;
    float sheen = pow(1.0 - abs(V.x * vM.x + V.y * vM.y), 4.0);
    col *= 1.0 + 0.7 * sheen;
    col += mix(uWin, vec3(1.0), 0.4) * beam * 0.08 * smoothstep(5.0, 0.0, h);
    col *= 1.0 - 0.3 * joint * exp(-ahead / 90.0);
    float dado = smoothstep(1.15, 1.05, h);
    col *= 1.0 - 0.45 * dado;
  } else {
    // the hillside, black against the sky, brushed by lamps
    float n = fbm(vec2(s * 0.09, u * 0.10 + h * 0.07), 3);
    col = uNight * (0.10 + 0.22 * n) + uHaze * 0.035 * n * smoothstep(0.0, 30.0, h);
    col += uLamp * exp(-max(h, 0.0) / 4.0) * uLampOn * step(u, 0.0) * (0.008 + 0.05 * exp(-lp * lp / 90.0) * (0.5 + 1.2 * b.y)) * (0.5 + n);
    col += mix(uWin, vec3(1.0), 0.4) * beam * 0.05 * n;
  }
  fragColor = vec4(uTunnel > 0.5 ? mix(col, uHaze * 0.4 + uLamp * 0.10, 1.0 - exp(-pow(d * 0.0032, 1.6))) : fogged(col, vRel), 1.0);
}`;

// ------------------------------------------------------------------ water
export const WATER_V = VHEAD + `
layout(location=0) in vec3 aP;
out vec3 vRel;
void main() { vec3 p = vec3(aP.x * 4200.0, uWater, -aP.y * 4200.0 + 60.0); vRel = p - uEye; gl_Position = uVP * vec4(p, 1.0); }`;
export const WATER_F = FHEAD('in vec3 vRel;') + AIR + TRAIL_GLSL + BEAT + `
uniform sampler2D uSmear, uSmear2;
uniform vec2 uRes, uOff, uRot2;
uniform float uTime, uReact, uAz;
uniform vec4 uMoon;
void main() {
  float d = length(vRel);
  vec3 V = vRel / d;
  // the water stands still in the world while we pass
  vec2 p = vec2(vRel.x * uRot2.x - vRel.z * uRot2.y, vRel.x * uRot2.y + vRel.z * uRot2.x) + uOff;
  float near = exp(-d / 260.0);
  vec2 q = p * vec2(0.035, 0.035);
  float n1 = fbm(q + uTime * vec2(0.05, 0.03), 3) - 0.5, n2 = vnoise(p * 0.21 + uTime * vec2(-0.3, 0.22)) - 0.5;
  // where this pixel looks along the horizon, low notes left and high ones right
  float x = clamp(0.5 + atan(V.x, -V.z) / uAz * 0.5, 0.0, 1.0);
  float depth = clamp(-V.y * 7.0, 0.0, 1.0);
  vec2 t = trail(x * 0.92, depth * 0.9);
  vec2 sp = gl_FragCoord.xy / uRes;
  float amp = 0.35 + 0.9 * t.x * uReact;
  vec2 w = vec2(n1 * 0.010 + n2 * 0.005 * near, (n1 * 0.10 + n2 * 0.06 * near) * (0.4 + depth)) * amp;
  vec4 r1 = texture(uSmear, sp + w), r2 = texture(uSmear2, sp + w);
  vec4 r = mix(r1, r2, 0.35 + 0.65 * depth);
  float fr = 0.12 + 0.88 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 5.0);
  vec3 sky = air(vec3(V.x, max(-V.y, 0.0) + 0.05 + 0.25 * abs(n1), V.z));
  vec3 col = uNight * 0.25 + (sky * 0.72 * (1.0 - clamp(r.a, 0.0, 1.0)) + r.rgb * (2.0 + 3.0 * t.x * uReact)) * fr;
  // slow swells catch a little light on their backs
  float g = smoothstep(0.12, 0.42, n1 + 0.5 * n2 * near) ;
  col += uHaze * 0.10 * g * fr;
  if (uMoon.w > 0.0) {
    // the moon's path: broken into glints that widen toward us and answer the notes
    vec3 R = vec3(V.x, -V.y, V.z);
    float az = atan(V.x, -V.z) - atan(uMoon.x, -uMoon.z);
    float width = 0.035 + 0.10 * depth;
    float path = exp(-az * az / (width * width));
    // wavelets keep about the same size on screen: octaves of the water's own surface, one dissolving into the next
    float oct = log2(max(d, 8.0) / 60.0), o0 = floor(oct), glint = 0.0, soft = 0.0;
    for (int i = 0; i < 2 + uZero_; i++) {
      float o = o0 + float(i), z = exp2(-o), k = i == 0 ? 1.0 - (oct - o0) : oct - o0;
      vec2 e = p * z * vec2(0.62, 0.9) + vec2(uTime * 0.25, uTime * 0.6) * sqrt(z) + o * 17.0;
      glint += k * (0.55 * vnoise(e) + 0.45 * vnoise(e * 2.1 + vec2(5.0, -uTime * 0.5)));
      soft += k * vnoise(e * 0.45 + 31.0);
    }
    vec2 tn = trail(clamp(0.5 + az / width * 0.22, 0.0, 1.0) * 0.8, depth * 0.8);
    float thr = 0.64 - 0.20 * tn.x * uReact - 0.1 * tn.y;
    col += mix(uWin, vec3(1.0, 0.98, 0.94), 0.5) * path * (0.10 + smoothstep(thr, thr + 0.22, glint) * (0.8 + 0.7 * tn.x * uReact));
    // and a wide sheen of rippling light around it
    float wide = exp(-az * az / 0.38);
    float sh = smoothstep(0.55 - 0.3 * t.x * uReact, 0.95, soft);
    col += mix(uHaze, uWin, 0.45) * wide * sh * (0.05 + 0.45 * t.x * uReact + 0.3 * t.y);
  }
  float a = 1.0 - exp(-pow(d * uSeaFog, 1.5));
  fragColor = vec4(mix(col, air(vec3(V.x, 0.0, V.z)), a), 1.0);
}`;

// ------------------------------------------------------------------ lamps and other thin steel
export const TUBE_V = VHEAD + `
layout(location=0) in vec3 aP;     // centre line (u, h, s), u toward the road
layout(location=1) in vec4 aN;     // normal, radius
layout(location=2) in vec4 iA;     // u, s, side, height scale
layout(location=3) in vec4 iB;     // lit, seed, lean, -
out vec3 vRel; out vec3 vN; out vec2 vL;
void main() {
  vec3 c = vec3(iA.x + aP.x * iA.z, aP.y * iA.w, iA.y + aP.z);
  vec3 p = road(c);
  float r = max(aN.w, uPx * length(p - uEye) * 0.55);
  p = road(c + vec3(aN.x * iA.z, aN.y, aN.z) * r);
  vRel = p - uEye; vN = vec3(aN.x * iA.z, aN.yz); vL = vec2(iB.x, aP.y);
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const TUBE_F = FHEAD('in vec3 vRel; in vec3 vN; in vec2 vL;') + AIR + `
void main() {
  vec3 n = normalize(vN);
  vec3 col = uNight * 0.4 + uHaze * 0.12 * max(-n.z, 0.0) + uLamp * (0.02 + 0.10 * vL.x * smoothstep(4.0, 9.0, vL.y) * max(0.3, -n.y));
  fragColor = vec4(fogged(col, vRel), 1.0);
}`;

// ------------------------------------------------------------------ cars
export const CAR_V = VHEAD + `
layout(location=0) in vec3 aP;     // x, y, z (0 = rear bumper, 1 unit = 1 m)
layout(location=1) in vec4 aN;     // normal, part (see carMesh)
layout(location=2) in vec4 iA;     // u, s, direction (1 = ours), light
layout(location=3) in vec4 iB;     // seed, roll, heading, how far the springs are in
out vec3 vP; out vec3 vN; out vec3 vRel; out vec4 vC; out float vPart;
void main() {
  vec3 q = aP;
  bool wheel = aN.w > 0.5 && aN.w < 2.5;
  if (!wheel) {
    // some are taller and squarer than others
    float tall = step(0.62, iB.x) * step(iB.x, 0.9);
    q.y += tall * (0.10 * smoothstep(0.35, 0.9, q.y) + 0.42 * max(q.y - 0.9, 0.0));
    if (aN.w > 3.5 && aN.w < 4.95) q.z -= tall * 0.42 * smoothstep(1.7, 0.7, q.z) * smoothstep(0.9, 1.2, q.y);
    q.y += iB.w + 0.012 * (q.z - 2.2) * iB.w * 40.0;
    q.x += iB.y * max(q.y - 0.4, 0.0);      // the body leans in the bends
  }
  vec2 r = vec2(q.x, q.z - 2.2);
  float c = cos(iB.z), n = sin(iB.z);
  r = vec2(r.x * c + r.y * n, r.y * c - r.x * n);
  vec3 p = road(vec3(iA.x + r.x * iA.z, q.y, iA.y + (r.y + 2.2) * iA.z));
  vP = aP; vN = aN.xyz * vec3(iA.z, 1.0, iA.z); vPart = aN.w; vRel = p - uEye; vC = vec4(iA.w, iB.x, iA.z, iA.y);
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const CAR_F = FHEAD('in vec3 vP; in vec3 vN; in vec3 vRel; in vec4 vC; in float vPart;') + AIR + `
uniform float uLampGap, uLampU, uLampOn, uS0b, uTunnel;
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec3 n = normalize(vN), V = normalize(vRel);
  // normals are in road space: z forward
  vec3 v = vec3(V.x, V.y, -V.z), R = reflect(v, n);
  float x = abs(vP.x), y = vP.y, z = vP.z, sAbs = uS0b + vC.w + vP.z * vC.z;
  vec3 fp = fwidth(vP);
  float pf = max(fp.x + fp.y, 1e-4), ps = max(fp.z + fp.y, 1e-4), pt = max(fwidth(vPart), 1e-4), wheelZ = z < 2.2 ? 0.88 : 3.44;
  int part = int(vPart + 0.01);
  float red = vC.z > 0.0 ? vC.x : 0.0, white = vC.z > 0.0 ? 0.0 : vC.x;
  vec2 hub = vec2(z - wheelZ, y - 0.335); float hr = length(hub);
  if (part == 0 && hr < 0.392) discard;          // the wheel arch is open

  // what the metal mirrors: sky above a crisp horizon, wet road below, and lit windows sliding along both sides
  float hor = smoothstep(-0.02, 0.05, R.y);
  vec3 env = mix(uNight * 0.12 + uHaze * 0.05, air(vec3(R.x, max(R.y, 0.0), -R.z)) * 1.1 + uHaze * 0.30 * exp(-max(R.y, 0.0) * 5.0), hor);
  float along = sAbs + 13.0 * R.z / (abs(R.x) + 0.15);
  float shop = smoothstep(0.50, 0.78, vnoise(vec2(along * 0.16, R.x > 0.0 ? 3.0 : 9.0))) * smoothstep(0.02, 0.10, R.y) * smoothstep(0.75, 0.2, R.y) * smoothstep(0.15, 0.6, abs(R.x));
  env += mix(uWin, uNeon, step(0.5, fract(floor(along * 0.08) * 0.37))) * shop * 0.55 * (1.0 - 0.7 * uTunnel);
  vec3 spot = vec3(0.0);
  float k = floor(sAbs / uLampGap);
  for (int i = 0; i < 2 + uZero_; i++) {
    float ls = (k + float(i)) * uLampGap + uLampGap * 0.5 - sAbs;
    for (int j = 0; j < 2 + uZero_; j++) {
      vec3 Ld = normalize(vec3((j == 0 ? -1.0 : 1.0) * uLampU - vP.x - 1.8, 8.0 - y, ls));
      float sp = max(dot(R, Ld), 0.001);
      spot += uLamp * uLampOn * (pow(sp, 420.0) * 1.6 + pow(sp, 60.0) * 0.12);
      spot += uLamp * uLampOn * 0.012 * max(dot(n, Ld), 0.0);
    }
  }
  float fres = 0.06 + 0.94 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 5.0);
  // colours of the paint, all of them dark enough for the night
  float id = vC.y;
  vec3 tint = id < 0.2 ? mix(uNeon, vec3(0.5), 0.35) * 0.30 : id < 0.42 ? vec3(0.20, 0.205, 0.22) : id < 0.62 ? vec3(0.018, 0.019, 0.024) : id < 0.8 ? mix(uTail, uNight, 0.35) * 0.22 : vec3(0.34, 0.33, 0.31);
  vec3 lit = uHaze * 0.55 + uLamp * uLampOn * 0.16 + uNight * 0.6;
  // our own headlights fall on whatever drives in front of us
  float us = max(-dot(v, n), 0.0) * (vC.z > 0.0 ? 1.0 : 0.45) * exp(-max(length(vRel) - 8.0, 0.0) / 16.0) * smoothstep(1.15, 0.45, y);
  lit += mix(uWin, vec3(1.0), 0.45) * 0.75 * us;
  vec3 paint = tint * lit * (0.35 + 0.65 * smoothstep(-0.3, 0.9, n.y)) + env * (0.10 + 0.9 * fres) * 0.62 + spot;
  vec3 dark = uNight * 0.05 + uHaze * 0.012 + vec3(0.012) * us, trim = dark + env * fres * 0.25;
  vec3 pane = dark + env * (0.13 + 0.87 * fres) * 0.75 + spot * 0.8;
  float gap = 0.0;                                // shut lines
  vec3 col = paint;

  if (part == 1) {
    // rubber: grooves across the tread run round with the wheel, a wet shine on the shoulder
    float turn = sAbs * 0.55 * vC.z, a = atan(hub.y, hub.x) + turn, tread = step(0.331, hr);
    float cut = smoothstep(0.30, 0.42, abs(fract(a * 12.0 / 6.2831853 + 0.6 * abs(x - 0.80)) - 0.5)) * smoothstep(0.03, 0.012, fp.y);
    float rib = smoothstep(0.004 + pf, 0.004, abs(abs(x - 0.80) - 0.035));
    col = dark * 0.8 + vec3(0.035, 0.034, 0.036) * us + uHaze * 0.045 * (0.4 + 0.6 * smoothstep(-0.6, 0.6, n.y)) + env * fres * 0.10;
    col *= mix(1.0, 1.0 - 0.75 * max(cut, rib), tread);
    col += uTail * red * 0.035 * tread * smoothstep(0.12, 0.30, y) * step(z, 1.0) * (1.0 - 0.5 * cut);
  } else if (part == 2) {
    // five split spokes over a dark barrel, a bright lip, a brake disc behind
    float a = atan(hub.y, hub.x) + sAbs * 0.55 * vC.z, sec = 6.2831853 / 5.0, m = abs(mod(a, sec) - sec * 0.5);
    float off = abs(m * hr - 0.020 - 0.045 * hr), w = 0.013 + 0.012 * smoothstep(0.20, 0.05, hr);
    float sp = max(smoothstep(ps, -ps, off - w), smoothstep(ps, -ps, hr - 0.052));
    float lip = smoothstep(ps, -ps, abs(hr - 0.222) - 0.012);
    vec3 metal = vec3(0.30, 0.30, 0.32) * lit * 1.6 + env * 0.6 + spot + uWin * 0.03;
    vec3 disc = dark + vec3(0.10) * lit * smoothstep(ps, -ps, abs(hr - 0.115) - 0.045);
    col = mix(disc, metal, clamp(max(sp, lip), 0.0, 1.0));
    col *= 1.0 - 0.8 * smoothstep(ps, -ps, hr - 0.012);
  } else if (part == 3) col = dark * 0.4;
  else if (part == 4) {
    float t = (vPart - 4.0) / 0.9;
    float sideW = smoothstep(-pt, pt, t - 0.05) * smoothstep(pt, -pt, t - 0.43) * smoothstep(-ps, ps, z - 0.98 - 0.9 * t) * smoothstep(ps, -ps, z - 3.30 + 1.1 * t);
    float post = smoothstep(ps, -ps, abs(z - 1.86) - 0.032);
    float backW = smoothstep(-pt, pt, t - 0.56) * smoothstep(-ps, ps, z - 0.56) * smoothstep(ps, -ps, z - 1.52 + 0.10 * (1.0 - t));
    float frontW = smoothstep(-pt, pt, t - 0.56) * smoothstep(-ps, ps, z - 2.60) * smoothstep(ps, -ps, z - 3.42);
    float seal = smoothstep(-pt, pt, t - 0.52) * (smoothstep(-ps, ps, z - 0.50) * smoothstep(ps, -ps, z - 1.58) + smoothstep(-ps, ps, z - 2.54));
    col = mix(col, trim, clamp(seal, 0.0, 1.0));
    vec3 through = pane;
    if (vC.z > 0.0) {
      // through the back window: the light of the road ahead, two headrests and a mirror in front of it
      float head = min(box(vec2(x - 0.34, y - 1.045), vec2(0.115, 0.075), 0.04), box(vec2(vP.x, y - 1.235), vec2(0.10, 0.016), 0.012));
      through += (uHaze * 0.30 + uWin * 0.05) * smoothstep(0.98, 1.16, y) * smoothstep(-pf, pf, head) * backW;
      through *= 1.0 - 0.10 * smoothstep(0.30, 0.40, abs(fract(y * 26.0) - 0.5)) * smoothstep(0.02, 0.008, pf);
    }
    float glass = clamp(max(sideW * (1.0 - post), max(backW, frontW)), 0.0, 1.0);
    col = mix(col, mix(trim, trim, post), sideW * post);
    col = mix(col, through, glass);
    // the third brake light, at the foot of the back window
    float hb = box(vec2(vP.x, z - 0.60), vec2(0.20, 0.014), 0.006);
    col += mix(uTail, vec3(1.0, 0.5, 0.4), 0.2) * smoothstep(pf + fp.z, -pf, hb) * red * 0.9;
  } else if (part == 0) {
    // the flank: arch lips, doors, a crease that catches light, a dark sill
    float lip = smoothstep(ps, -ps, abs(hr - 0.400) - 0.009);
    col *= 1.0 - 0.5 * exp(-max(hr - 0.40, 0.0) * 22.0);
    gap = max(gap, smoothstep(0.005 + ps, 0.005, abs(box(vec2(z - 2.22 - 0.12 * (y - 0.6), y - 0.60), vec2(0.62, 0.42), 0.10))) * step(y, 0.95));
    col += (env * 0.35 + spot) * smoothstep(0.02 + ps, 0.0, abs(y - 0.70 + 0.02 * z)) * 0.5;
    col = mix(col, trim, smoothstep(ps, -ps, y - 0.265));
    col = mix(col, trim + env * 0.08, lip);
    float hd = box(vec2(z - 1.78, y - 0.755), vec2(0.075, 0.011), 0.01);
    col = mix(col, trim * 0.5, smoothstep(ps, -ps, hd));
    // the lamps wrap round the corners
    float tl = box(vec2(z - 0.20, y - 0.745), vec2(0.17, 0.050), 0.03);
    if (vC.z > 0.0) { col = mix(col, uTail * (0.05 + 0.30 * red), smoothstep(ps, -ps, tl)); col += uTail * red * 0.9 * smoothstep(ps, -ps, abs(y - 0.775) - 0.007) * smoothstep(ps, -ps, tl); }
    else col = mix(col, vec3(1.0, 0.96, 0.88) * 0.5 * white, smoothstep(ps, -ps, box(vec2(z - 4.02, y - 0.60), vec2(0.13, 0.026), 0.02)));
  } else if (part == 5) col = mix(paint, pane, step(0.5, -n.z * vC.z) * step(vC.z, 2.0));
  else if (part == 6) {
    // the tail. A dark glass band from side to side, one fine line of light, a hooked lamp at each end
    float band = box(vec2(vP.x, y - 0.742), vec2(0.90, 0.062), 0.04);
    float inBand = smoothstep(pf, -pf, band);
    col = mix(col, trim + env * 0.10, inBand);
    float wire = max(abs(y - 0.776) - 0.0075, x - 0.86);
    float hook = abs(box(vec2(x - 0.725, y - 0.742), vec2(0.135, 0.036), 0.022)) - 0.0085;
    float fill = box(vec2(x - 0.725, y - 0.742), vec2(0.115, 0.018), 0.012);
    vec3 hot = mix(uTail, vec3(1.0, 0.52, 0.40), 0.22);
    float ribs = mix(1.0, 0.55 + 0.45 * smoothstep(0.10, 0.25, abs(fract(x * 42.0) - 0.5)), smoothstep(0.012, 0.005, pf));
    col += hot * red * inBand * (0.95 * smoothstep(pf, -pf, wire) + 1.35 * smoothstep(pf, -pf, hook) + 0.42 * ribs * smoothstep(pf, -pf, fill));
    col += uTail * red * 0.030 * exp(-max(band, 0.0) * 14.0);
    // boot lid, bumper line, plate in its recess, reflectors, diffuser with fins, two pipes
    gap = max(gap, smoothstep(0.0045 + pf, 0.0045, abs(box(vec2(vP.x, y - 0.80), vec2(0.60, 0.235), 0.05))) * (1.0 - inBand));
    gap = max(gap, 0.8 * smoothstep(0.004 + pf, 0.004, abs(y - 0.655)) * step(0.60, x));
    float nest = box(vec2(vP.x, y - 0.525), vec2(0.30, 0.075), 0.03), pl = box(vec2(vP.x, y - 0.525), vec2(0.245, 0.053), 0.012);
    col = mix(col, trim, smoothstep(pf, -pf, nest));
    float ch = fract((vP.x + 0.21) / 0.06), mark = step(abs(vP.x), 0.21) * smoothstep(0.5, 0.36, abs(ch - 0.5) + 0.12) * smoothstep(pf, -pf, abs(y - 0.52) - 0.024) * step(0.2, fract(floor((vP.x + 0.21) / 0.06) * 0.618 + 0.3));
    col = mix(col, uWin * (0.10 + 0.16 * smoothstep(0.46, 0.58, y)) * (1.0 - 0.6 * mark * smoothstep(0.02, 0.008, pf)), smoothstep(pf, -pf, pl));
    col += uTail * 0.22 * smoothstep(pf, -pf, box(vec2(x - 0.76, y - 0.470), vec2(0.075, 0.011), 0.008)) * step(0.0, vC.z);
    col += (uWin * 0.25 + env * 0.3) * us * smoothstep(0.012 + pf, 0.0, abs(y - 0.645)) * 0.35;   // the edge of the bumper catches light
    float dif = smoothstep(pf, -pf, box(vec2(vP.x, y - 0.28), vec2(0.66, 0.115), 0.04));
    col = mix(col, trim * 0.7, dif);
    col += (uHaze * 0.05 + uTail * red * 0.02) * dif * smoothstep(0.006 + pf, 0.006, abs(abs(x - 0.13) - 0.09)) * step(x, 0.3);
    float pr = length((vec2(x - 0.50, y - 0.365)) * vec2(0.8, 1.0));
    col = mix(col, dark * 0.2, smoothstep(pf, -pf, pr - 0.043));
    col += (vec3(0.28) * lit + env * 0.6 + uTail * red * 0.05) * smoothstep(pf, -pf, abs(pr - 0.043) - 0.007);
  } else if (part == 7) {
    // the nose: slim lamps, an open mouth, a plate
    float hl = box(vec2(x - 0.62, y - 0.505 - 0.10 * (x - 0.62)), vec2(0.17, 0.030), 0.02);
    float mouth = box(vec2(vP.x, y - 0.345), vec2(0.60 + 0.3 * (y - 0.34), 0.060), 0.03);
    col = mix(col, trim * 0.6, smoothstep(pf, -pf, mouth));
    col = mix(col, trim + vec3(1.0, 0.96, 0.88) * white * (0.7 + 1.6 * smoothstep(0.06, 0.03, length(vec2(x - 0.60, y - 0.503)))), smoothstep(pf, -pf, hl));
    col = mix(col, uWin * 0.08, smoothstep(pf, -pf, box(vec2(vP.x, y - 0.40), vec2(0.22, 0.045), 0.012)));
  } else {
    // boot lid and hood
    float lid = z < 2.2 ? box(vec2(vP.x, z - 0.05), vec2(0.60, 0.42), 0.06) : box(vec2(vP.x, z - 3.98), vec2(0.70 - 0.06 * (z - 3.4), 0.62), 0.12);
    gap = max(gap, smoothstep(0.005 + pf + fp.z, 0.005, abs(lid)));
  }
  col *= 1.0 - 0.75 * gap;
  // everything low on the body sits in its own shade
  if (part == 0 || part == 6 || part == 7) col *= mix(0.45, 1.0, smoothstep(0.20, 0.55, y)) ;
  fragColor = vec4(uTunnel > 0.5 ? col : fogged(col, vRel), 1.0);
}`;

// ------------------------------------------------------------------ points of light
export const GLOW_V = VHEAD + `
layout(location=0) in vec2 aP;
layout(location=1) in vec4 iA;     // position, size (m)
layout(location=2) in vec4 iB;     // colour, strength
layout(location=3) in vec4 iC;     // world, bias toward us, soft (bokeh), haze
uniform vec3 uRight, uUp;
uniform float uFogV, uBokeh;
out vec2 vP; out vec4 vCol; out vec2 vK;
void main() {
  vec3 p = place(iA.xyz, iC.x);
  vec3 rel = p - uEye; float d = max(length(rel), 0.5);
  float tr = exp(-pow(d * uFogV * iC.w, 1.45));
  float px = uPx * d;
  float size = max(iA.w, px * 1.1);
  float dim = min(1.0, pow(iA.w / size, 0.8));
  // near lights go out of focus and open into discs
  float blur = uBokeh * iC.z * max(1.0 / d - 1.0 / 34.0, 0.0) * d * 1.7;
  float bk = smoothstep(0.5, 2.0, blur / size);
  float R = mix(size * 7.0, max(size * 2.0, blur * 1.05), bk);
  p += normalize(-rel) * min(iC.y, d * 0.5);
  p += (uRight * aP.x + uUp * aP.y) * R;
  vP = aP; vK = vec2(R / size, bk);
  vCol = vec4(iB.rgb, iB.w * dim * tr * mix(1.0, min(1.0, 5.0 * size * size / max(blur * blur, 1e-4)) , bk));
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const GLOW_F = FHEAD('in vec2 vP; in vec4 vCol; in vec2 vK;') + `
void main() {
  float r = length(vP), px = fwidth(r) * 1.5; if (r > 1.0) discard;
  float q = r * vK.x;
  float fade = (1.0 - r) * (1.0 - r);
  float spot = exp(-q * q * 1.6) * 1.35 + 0.20 * fade / (1.0 + q * q * 0.5);
  float disc = smoothstep(1.0, 0.94 - px, r) * (0.55 + 0.45 * smoothstep(0.55, 0.95, r));
  vec3 c = mix(vCol.rgb * spot + vec3(0.7, 0.62, 0.5) * exp(-q * q * 3.0) * 0.8 * (1.0 - vK.y), vCol.rgb * disc * 0.8, vK.y);
  fragColor = vec4(c * vCol.a, 0.0);
}`;

// ------------------------------------------------------------------ lines of light
export const LINE_V = VHEAD + `
layout(location=0) in vec2 aP;     // along 0..1, across -1..1
layout(location=1) in vec4 iA;     // u, h, s0, s1
layout(location=2) in vec4 iB;     // colour, strength
layout(location=3) in vec4 iC;     // half width, pitch, mode, how much detail near us
layout(location=4) in vec4 iD;     // end u, end h, sag, -
uniform float uFogV;
out vec4 vD; out vec4 vCol; flat out vec3 vM;
void main() {
  float t = pow(aP.x, iC.w);
  float s = mix(iA.z, iA.w, t);
  vec3 q = vec3(mix(iA.x, iD.x, t), mix(iA.y, iD.y, t) - iD.z * 4.0 * t * (1.0 - t), s);
  float s2 = s + (iA.w > iA.z ? 1.0 : -1.0) * max(0.2, abs(iA.w - iA.z) * 0.004), t2 = abs(iA.w - iA.z) < 0.01 ? t + 0.01 : (s2 - iA.z) / (iA.w - iA.z);
  vec3 q2 = vec3(mix(iA.x, iD.x, t2), mix(iA.y, iD.y, t2) - iD.z * 4.0 * t2 * (1.0 - t2), abs(iA.w - iA.z) < 0.01 ? s : s2);
  vec3 p = road(q), p2 = road(q2), rel = p - uEye;
  float d = max(length(rel), 0.4);
  vec3 side = cross(normalize(p2 - p + vec3(1e-6)), rel / d);
  side /= max(length(side), 0.02);
  float w = max(iC.x, uPx * d * 0.9);
  p += side * aP.y * w * 3.0;
  vD = vec4(aP.x, aP.y * 3.0, s, w / iC.x);
  vCol = vec4(iB.rgb, iB.w * exp(-pow(d * uFogV, 1.45)) * min(1.0, pow(iC.x / w, 0.8)));
  vM = vec3(iC.y, iC.z, t);
  gl_Position = uVP * vec4(p, 1.0);
}`;
export const LINE_F = FHEAD('in vec4 vD; in vec4 vCol; flat in vec3 vM;') + TRAIL_GLSL + `
uniform float uReact;
void main() {
  float q = vD.y, core = exp(-q * q * 2.2) + 0.12 * (1.0 - smoothstep(0.0, 3.0, abs(q)));
  float k = 1.0;
  if (vM.y < 0.5) k = pow(clamp(1.0 - vD.x, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.02, vD.x);          // a streak behind a lamp
  else if (vM.y > 2.5) k = 0.75;                                                      // a steady cable
  else if (vM.y < 1.5) {                                                              // a ribbon the music runs along
    vec2 t = trail(vM.x, max(vD.z, 0.0) / 170.0);
    k = 0.10 + (0.85 * t.x + 0.8 * t.y) * uReact;
  } else {                                                                            // a string: lit whole when struck
    vec2 t = trail(vM.x, 0.03 + abs(vD.x) * 0.12);
    k = 0.10 + (0.35 * t.x + 1.5 * t.y) * uReact;
  }
  fragColor = vec4((vCol.rgb + vec3(0.25, 0.22, 0.18) * core * core * k * 0.6) * core * k * vCol.a, 0.0);
}`;

// ------------------------------------------------------------------ smearing the mirror world into wet streaks
export const SMEAR_F = PRELUDE + `
uniform sampler2D uSrc;
uniform vec2 uDir;
void main() {
  vec4 c = vec4(0.0); float w = 0.0;
  for (int i = -7; i <= 7 + uZero_; i++) {
    float x = float(i) / 7.0, k = exp(-x * x * 2.6);
    c += textureLod(uSrc, vUv + uDir * x, 0.0) * k; w += k;
  }
  fragColor = c / w;
}`;

/** A lens blur with round discs, for the city behind a wet windshield. */
export const LENS_F = PRELUDE + `
uniform sampler2D uSrc;
uniform float uAspect, uR;
void main() {
  vec3 c = vec3(0.0); float w = 0.0;
  for (int i = 0; i < 44 + uZero_; i++) {
    float r = sqrt((float(i) + 0.5) / 44.0), a = float(i) * 2.39996;
    vec3 s = clamp(textureLod(uSrc, vUv + vec2(cos(a) / uAspect, sin(a)) * r * uR, 0.0).rgb, 0.0, 6.0);
    float l = 0.12 + dot(s, vec3(0.4)) ;
    c += s * l; w += l;
  }
  fragColor = vec4(c / w, 1.0);
}`;

export const FINAL_F = PRELUDE + `
uniform sampler2D uScene, uLens;
uniform float uRain, uAspect, uTime;
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  if (uRain > 0.001) {
    vec3 b = texture(uLens, vUv).rgb;
    c = mix(c, b, smoothstep(0.0, 0.35, uRain));
    // a breath of mist on the glass and the finest droplets
    vec2 p = vec2(vUv.x * uAspect, vUv.y);
    for (int k = 0; k < 2 + uZero_; k++) {
      vec2 g = p * (k == 0 ? 62.0 : 34.0), id = floor(g), h = hash22(id + float(k) * 37.0), f = fract(g) - 0.5 - (h - 0.5) * 0.5;
      float r = (0.10 + 0.22 * hash12(id + 3.0)) * step(1.0 - 0.55 * uRain, hash12(id + 11.0));
      float l = length(f * vec2(1.0, 0.9));
      float in_ = smoothstep(r, r - 0.09, l) * step(0.02, r);
      vec2 n = f / max(r, 0.05);
      vec3 rf = textureLod(uLens, vUv - n * vec2(0.05 / uAspect, 0.09), 0.0).rgb;
      c = mix(c, rf * (0.82 + 0.5 * n.y * -1.0 * 0.4) + b * 0.12, in_ * 0.8);
    }
  }
  c = clamp(c, 0.0, 30.0);
  float l = max(c.r, max(c.g, c.b));
  // bright lamps burn toward white, then roll off
  c += vec3(l) * 0.10 * smoothstep(1.0, 4.0, l);
  c = 1.0 - exp(-c * 1.3);
  c *= c / (c + 0.006);
  fragColor = vec4(c, 1.0);
}`;

export const DROP_V = `#version 300 es
layout(location=0) in vec2 aP;
layout(location=1) in vec4 iA;     // x, y (0..1 of the height), radius, stretch
layout(location=2) in vec4 iB;     // fade, seed, light, -
uniform float uAspect;
out vec2 vP; out vec4 vA; out vec4 vB;
void main() {
  vec2 p = iA.xy + aP * iA.z * vec2(1.0, iA.w) * 1.15;
  vP = aP * 1.15; vA = iA; vB = iB;
  gl_Position = vec4(p.x / uAspect * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;
export const DROP_F = FHEAD('in vec2 vP; in vec4 vA; in vec4 vB;') + `
uniform sampler2D uLens;
uniform float uAspect;
uniform vec3 uNeon, uWin;
void main() {
  // a drop hangs: round below, drawn in toward the top, its rim a little uneven
  vec2 p = vP;
  float up = smoothstep(-0.2, 1.0, p.y);
  p.x /= 1.0 - 0.42 * up * smoothstep(1.0, 1.6, vA.w);
  float a = atan(p.y, p.x);
  float r = length(p) * (1.0 + 0.05 * sin(a * 2.0 + vB.y * 40.0) + 0.035 * sin(a * 3.0 + vB.y * 90.0));
  float px = fwidth(r);
  float m = smoothstep(1.0, 1.0 - max(px * 1.5, 0.06), r);
  if (m <= 0.0) discard;
  // the drop is a lens: it shows the street upside down
  vec2 c = vec2(vA.x / uAspect, vA.y);
  float bend = 0.35 + 0.65 * r * r;
  vec2 uv = c - p * bend * vec2(0.17 / uAspect, 0.27);
  uv.y = mix(uv.y, 0.46 - (vA.y - 0.46) * 0.25 - p.y * 0.2, 0.55);
  vec3 col = textureLod(uLens, clamp(uv, 0.01, 0.99), 0.0).rgb * 1.25;
  col *= 1.0 - 0.72 * smoothstep(0.55, 1.0, r) * (0.55 + 0.45 * smoothstep(-0.6, 0.7, p.y));
  float hi = smoothstep(0.30, 0.0, length(p - vec2(-0.32, 0.42)));
  col += uWin * (hi * 0.35 + 0.16 * smoothstep(0.65, 0.95, r) * smoothstep(0.2, -0.9, p.y));
  col += mix(uNeon, uWin, 0.35) * vB.z * (0.5 * (1.0 - r * r) + 0.5 * smoothstep(0.5, 0.95, r) * smoothstep(0.3, -0.8, p.y));
  col = 1.0 - exp(-col * 1.25);
  fragColor = vec4(col, m * vB.x);
}`;
