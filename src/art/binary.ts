// Binary — two suns in a slow dance, drawn in 3D. One star carries the low
// pitches, the other the high ones: the streamers of each corona are its half of
// the spectrum around the rim. Fine threads of gas flow from one star to the
// other and wind into a disk, carrying the notes along. Below them lies the
// fabric of space: thousands of fine lines that carry the music away as spiral
// gravitational waves, bass from one star, treble from the other, and every beat
// a crest that travels outward.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { env, SPEC_N } from '../audio/features';

// ---------------------------------------------------------------- shared GLSL

const CAM = `
uniform vec3 uEye, uR, uU, uF;   // camera
uniform float uFoc, uAspect, uPx; // focal length, aspect, one pixel in units of the picture's height
uniform vec4 uStar[3];            // center, radius
uniform float uTime, uAng;
vec4 toScreen(vec3 p) {
  vec3 d = p - uEye;
  float z = dot(d, uF);
  return vec4(dot(d, uR) * uFoc / uAspect * 2.0, dot(d, uU) * uFoc * 2.0, 0.0, z);
}
`;

const NOISE3 = `
vec4 h4(vec4 p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float n3(vec3 p) {
  vec3 i = floor(p), f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  vec4 a = h4(vec4(n, n + 1.0, n + 57.0, n + 58.0)), b = h4(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0));
  vec4 m = mix(a, b, f.z);
  vec2 k = mix(m.xz, m.yw, f.x);
  return mix(k.x, k.y, f.y);
}
float fbm3(vec3 p, int oct) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < oct + uZero_; i++) { s += a * n3(p); p = p.yzx * 2.03 + 7.7; a *= 0.5; }
  return s;
}
`;

const VHEAD = `#version 300 es
precision highp float;
precision highp int;
uniform highp int uZero_;
` + CAM + TRAIL_GLSL;

/** How much of this point is hidden behind a star (1 = visible), with a soft edge. */
const HIDE = `
float seen(vec3 p) {
  vec3 rd = p - uEye; float len = length(rd); rd /= len;
  float v = 1.0;
  for (int i = 0; i < 3 + uZero_; i++) {
    vec3 c = uStar[i].xyz - uEye;
    float t = dot(c, rd), b = length(c - rd * t);
    float behind = smoothstep(-0.02, 0.06, len - t);
    v *= 1.0 - behind * smoothstep(1.5, -0.5, (b - uStar[i].w) * uFoc / max(t, 0.1) / uPx) * step(0.001, uStar[i].w);
  }
  return v;
}
`;

// ---------------------------------------------------------------- the fabric

const NR = 420, NA = 320, RMAX = 14;
const FABRIC_V = VHEAD + `
uniform float uTwist, uWaves, uReach, uDepth, uBase, uSince;
out vec3 vP; out vec3 vK; out vec3 vH;
float tri(float a) { return abs(fract(a / 6.2831853) * 2.0 - 1.0); }
// lines of force under a star's weight, plus the waves that carry the music outward
vec3 field(float r, float th) {
  vec2 p = vec2(cos(th), sin(th)) * r;
  float y = 0.0;
  for (int i = 0; i < 3 + uZero_; i++) {
    vec2 d = p - uStar[i].xz;
    float R = uStar[i].w;
    y -= 0.3 * (0.16 + 0.5 * R) * step(0.001, R) / sqrt(dot(d, d) * 1.5 + 0.12 + R * R * 0.6);
  }
  float ph = th - uAng + uTwist * r;
  float pitch = 1.0 - tri(ph);
  float ago = max(r - 0.8, 0.0) / 0.9;
  vec2 m = trail(pitch, ago) * 0.4 + (trail(abs(pitch - 0.07), ago) + trail(1.0 - abs(1.0 - pitch - 0.07), ago)) * 0.3;
  float beat = (trail(0.03, ago).g + trail(0.09, ago).g + trail(0.15, ago).g) / 3.0;
  // the first music flows in gradually: no hard ring where the old, calm waves end
  float known = max(smoothstep(0.0, 6.0, uSince - ago), smoothstep(0.0, 2.0, ago - uSince));
  m = vec2(0.32, 0.0) + (m - vec2(0.32, 0.0)) * known; beat *= known;
  float rise = smoothstep(0.3, 2.0, r) / (1.0 + 0.09 * r);
  float slow = 0.5 + 0.5 * cos(2.0 * ph);
  float w = m.r * 0.6 + m.g * 0.5 + beat * 0.5;
  return vec3(y + rise * uWaves * (0.42 * w + uBase * slow), w, slow);
}
void main() {
  int i = gl_InstanceID + (gl_VertexID & 1), j = gl_VertexID >> 1;
  float u = float(i) / ${NR}.0;
  float r = 0.02 + ${RMAX}.0 * (0.55 * u + 0.45 * u * u), th = float(j) / ${NA}.0 * 6.2831853;
  vec3 h = field(r, th);
  vP = vec3(cos(th) * r, -uDepth + h.x, sin(th) * r);
  vK = vec3((th - uAng + uTwist * r) / 6.2831853, r, h.z);
  // the slope toward the light, so crests have a lit side
  float e = 0.05;
  vH = vec3(h.y, (field(r + e, th).x - h.x) / e, h.x);
  gl_Position = toScreen(vP);
}`;
const FABRIC_F = PRELUDE.replace('in vec2 vUv;', 'in vec3 vP; in vec3 vK; in vec3 vH;') + CAM + HIDE + `
uniform vec3 uCol[3];
uniform vec3 uTint;
uniform vec2 uPlate;
uniform float uReach;
float lines(float x, float fw) {
  // an anti-aliased line in every cell; where lines get closer than the pixels can show, it becomes an even tone
  float d = abs(fract(x) - 0.5);
  float w = 0.95 * fw;
  float l = 1.0 - smoothstep(w * 0.25, w * 1.5, d);
  return mix(l, 0.17, smoothstep(0.10, 0.34, fw));
}
void main() {
  float r = vK.y;
  float fw = max(length(vec2(dFdx(vK.x), dFdy(vK.x))), 1e-6);
  vec3 nn = cross(dFdx(vP), dFdy(vP)); float nl = length(nn);
  float face = nl > 1e-12 ? abs(dot(nn / nl, normalize(vP - uEye))) : 0.0;
  // twice as many lines each time the circle doubles, the new ones fading in between the old
  float lv = log2(max(r, 0.5) * 1.35), n = exp2(floor(lv)) * 72.0, f = fract(lv);
  float a = lines(vK.x * n + 0.5, fw * n);
  float b = lines(vK.x * n + 1.0, fw * n) * smoothstep(0.25, 1.0, f);
  float line = max(a, b);
  vec3 light = vec3(0.0);
  for (int i = 0; i < 3 + uZero_; i++) {
    vec3 d = uStar[i].xyz - vP;
    float q = dot(d, d);
    light += uCol[i] * (0.4 + 0.6 * uCol[i]) * step(0.001, uStar[i].w) * (0.6 + 0.6 * uStar[i].w) / (0.7 + q * 0.42);
  }
  float crest = vH.x;
  float side = clamp(0.5 - vH.y * 1.1, 0.0, 1.0);
  float far = exp(-r * r / (uReach * uReach)) * smoothstep(${RMAX}.0, ${RMAX}.0 * 0.7, r);
  vec3 c = (uTint * 0.10 + light * 0.46) * (0.20 + 0.3 * vK.z * side + 2.4 * crest * (0.3 + 0.7 * side));
  // no grid: the waves are light in thin gas, soft and unbroken, with only a breath of its flow in it
  vec3 col = c * (0.24 + 0.05 * line * smoothstep(0.2, 0.7, crest));
  far *= smoothstep(0.05, 0.9, r) * smoothstep(0.05, 0.4, face);
  // the disk of gas hides some of what lies below it
  vec3 rd = vP - uEye; vec3 on = uEye + rd * (-uEye.y / min(rd.y, -0.01)) - uStar[1].xyz;
  col *= 1.0 - uPlate.y * smoothstep(uPlate.x * 1.12, uPlate.x * 0.85, length(on.xz));
  fragColor = vec4(col * far * seen(vP), 1.0);
}`;

// ---------------------------------------------------------------- the suns

const SUN_F = PRELUDE + CAM + NOISE3 + `
uniform vec3 uCol[3];
uniform vec4 uBand[3];   // lowest pitch, highest pitch, corona size, whiteness
uniform float uMerge;
uniform vec3 uBreath;
// how far the surface of each star is
vec3 away(vec3 p) {
  return vec3(length(p - uStar[0].xyz) - uStar[0].w, length(p - uStar[1].xyz) - uStar[1].w,
    length(p - uStar[2].xyz) - uStar[2].w + 1e4 * step(uStar[2].w, 0.001));
}
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 rd = normalize(uF * uFoc + uR * uv.x + uU * uv.y);
  // closest approach of the ray to each star: most of the sky stops here
  vec3 tc = vec3(dot(uStar[0].xyz - uEye, rd), dot(uStar[1].xyz - uEye, rd), dot(uStar[2].xyz - uEye, rd));
  vec3 miss = vec3(away(uEye + rd * tc.x).x, away(uEye + rd * tc.y).y, away(uEye + rd * tc.z).z);
  if (min(miss.x, min(miss.y, miss.z)) > 0.02 + uMerge * 0.6) { fragColor = vec4(0.0); return; }
  // walk to the surface: spheres that melt into each other when they come close
  float t = max(length(uEye) - 4.5, 0.5), best = 1e6, bt = t;
  for (int k = 0; k < 48 + uZero_; k++) {
    vec3 a = away(uEye + rd * t);
    float h = max(uMerge - abs(a.x - a.y), 0.0) / max(uMerge, 1e-4);
    float d = min(min(a.x, a.y) - h * h * uMerge * 0.25, a.z);
    float q = d / t;
    if (q < best) { best = q; bt = t; }
    if (d < 0.00015 || t > 24.0) break;
    t += d;
  }
  float cover = 1.0 - smoothstep(0.0, 1.3, best / (uPx / uFoc));
  if (cover <= 0.0) { fragColor = vec4(0.0); return; }
  vec3 p = uEye + rd * bt;
  vec3 a = away(p), w = exp(-max(a, 0.0) * (uMerge > 0.01 ? 5.0 / uMerge : 60.0) - a * 4.0);
  w /= w.x + w.y + w.z;
  vec3 n = normalize((p - uStar[0].xyz) / max(a.x + uStar[0].w, 1e-3) * w.x + (p - uStar[1].xyz) / max(a.y + uStar[1].w, 1e-3) * w.y + (p - uStar[2].xyz) / max(a.z + uStar[2].w, 1e-3) * w.z);
  vec3 base = uCol[0] * w.x + uCol[1] * w.y + uCol[2] * w.z;
  float white = dot(w, vec3(uBand[0].w, uBand[1].w, uBand[2].w)), R = dot(w, vec3(uStar[0].w, uStar[1].w, uStar[2].w)), br = dot(w, uBreath);
  // the skin turns with the orbit: both stars always show each other the same face
  float ca = cos(uAng), sa = sin(uAng);
  vec3 q = vec3(p.x * ca + p.z * sa, p.y, -p.x * sa + p.z * ca) / R;
  float t1 = uTime * 0.09;
  float big = fbm3(q * 2.2 + vec3(0.0, t1 * 0.5, 0.0), 3);
  vec3 wq = q * 4.5 + 2.2 * vec3(big, -big, big * 0.5);
  float mid = fbm3(wq + vec3(t1, 0.0, -t1), 4);
  // granules: small bright cells with darker lanes between them, stretched by the flow under them
  float g1 = n3(q * 21.0 + mid * 5.0 + vec3(0.0, uTime * 0.12, 0.0)), g2 = n3(q * 43.0 - mid * 6.0 + vec3(uTime * 0.17, 0.0, 0.0));
  float cell = 1.0 - abs(g1 * 2.0 - 1.0), fil = 1.0 - abs(mid * 4.0 - 2.0);
  float mu = clamp(-dot(n, rd), 0.0, 1.0);
  // too bright to look at: the skin only shimmers, and turns to pure light toward the middle
  float heat = 1.22 + 0.34 * (mid - 0.47) + 0.15 * (cell - 0.5) + 0.12 * (g2 - 0.5);
  heat += smoothstep(0.80, 1.0, fil) * 0.10 - 0.08 * smoothstep(0.52, 0.40, big) * smoothstep(0.75, 0.2, mid);
  heat += (0.05 + 0.16 * br) * (0.3 + mid + 0.3 * cell);
  heat *= 0.34 + 0.80 * pow(mu + 1e-4, 0.9);
  float rim = pow(1.0 - mu, 4.0);
  heat += rim * 0.7;
  heat = mix(heat, 1.75, white * 0.8);
  vec3 deep = base * (base * 0.5 + 0.12) * mix(vec3(1.0, 0.5, 0.42), vec3(0.6, 0.55, 1.0), smoothstep(-0.1, 0.2, base.b - base.r));
  vec3 hot = mix(base, vec3(1.0, 0.95, 0.86), 0.6);
  vec3 s = mix(deep * 0.55, base * 0.85, smoothstep(0.0, 1.05, heat));
  s = mix(s, hot * 1.25, smoothstep(0.85, 2.0, heat));
  fragColor = vec4(s * (0.55 + 0.5 * heat) * cover, cover);
}`;

// Around each rim: streamers as long as the pitches that live there are loud, and tongues of plasma. One draw per star.
const CORONA_F = PRELUDE + CAM + TRAIL_GLSL + NOISE3 + HIDE + `
uniform vec3 uOne;
uniform vec4 uOwn, uPitch;
uniform float uCorona, uSeed, uShared;
// distance to the skin two touching stars share
float skin(vec3 p) {
  float a = length(p - uStar[0].xyz) - uStar[0].w, b = length(p - uStar[1].xyz) - uStar[1].w;
  float h = max(uShared - abs(a - b), 0.0) / max(uShared, 1e-4);
  return min(a, b) - h * h * uShared * 0.25;
}
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 rd = normalize(uF * uFoc + uR * uv.x + uU * uv.y);
  float R = uOwn.w;
  vec3 c = uOwn.xyz - uEye;
  float t = dot(c, rd);
  vec3 v = rd * t - c;
  float b = length(v), off = b - R, mine = 1.0;
  if (uShared > 0.0) {
    // two stars in one atmosphere: the light stands on their common surface, each star lighting its own end
    float t0 = dot(uStar[0].xyz - uEye, rd), t1 = dot(uStar[1].xyz - uEye, rd);
    float m0 = length(uEye + rd * t0 - uStar[0].xyz) - uStar[0].w, m1 = length(uEye + rd * t1 - uStar[1].xyz) - uStar[1].w;
    off = min(skin(uEye + rd * t0), min(skin(uEye + rd * t1), skin(uEye + rd * mix(t0, t1, 0.5))));
    float w0 = exp(-m0 * 5.0), w1 = exp(-m1 * 5.0);
    mine = (uSeed < 0.5 ? w0 : w1) / (w0 + w1);
  }
  float x = off / uPitch.z;
  if (x > 6.0 || off < -R * 0.07) { fragColor = vec4(0.0); return; }
  vec2 dir = vec2(dot(v, uR), dot(v, uU)) / max(b, 1e-4);
  float a = atan(dir.x, -dir.y);                     // 0 at the foot, pi at the crown, the same on both sides
  float pitch = mix(uPitch.x, uPitch.y, abs(a) / 3.14159265);
  float xo = max(x, 0.0);
  vec2 m = trail(pitch, xo * 0.06);
  // one loop for all the noises, so the compiler builds the noise once: a slow bend, streamers, broad fans, tongues, licks
  float nv[5]; float bend = 0.0;
  for (int i = 0; i < 5 + uZero_; i++) {
    vec4 k = i == 0 ? vec4(3.0, 0.0, 0.07, 3.0) : i == 1 ? vec4(15.0, 0.35, 0.16, 9.0) : i == 2 ? vec4(5.0, 0.22, 0.08, 5.0) : i == 3 ? vec4(8.0, 3.0, 0.05, 7.0) : vec4(19.0, 7.0, 0.12, 2.0);
    vec2 dr = vec2(dir.x - dir.y * bend, dir.y + dir.x * bend);
    nv[i] = n3(vec3(dr / length(dr) * k.x, xo * k.y - uTime * k.z + uSeed * k.w));
    if (i == 0) bend = 0.2 * xo * (nv[0] - 0.5);
  }
  float loud = m.r + 0.4 * m.g, soft = nv[2];
  float L = uCorona * (0.16 + 1.05 * loud * (0.3 + 1.1 * soft)) + 0.02;
  // every streamer is a soft plume that narrows to a point where its light runs out
  float q1 = min(xo / (3.6 * L), 1.0), out1 = clamp(xo * 1.6, 0.0, 1.0);
  float part = mix(0.75, 1.3 * smoothstep(0.02 + 0.45 * q1, 1.0 + 0.35 * q1, nv[1] * 0.7 + soft * 0.4), out1) * (0.3 + 1.1 * soft);
  float ray = exp(-xo / L * 0.7) * (1.0 - q1) * (1.0 - q1) * (0.20 + 0.85 * loud) * part;
  // prominences: tongues of plasma that stand on the rim and lean with the field
  ray += smoothstep(0.50, 0.95, nv[3] * 0.72 + nv[4] * 0.36) * exp(-xo * xo * 26.0 / (0.12 + loud)) * (0.2 + 1.1 * loud);
  float halo = 0.42 * exp(-xo * 9.0) + 0.15 * exp(-xo * 1.7);
  vec3 cc = mix(uOne, vec3(1.0, 0.96, 0.9), 0.45 * exp(-xo * 6.0) + 0.2 * uPitch.w);
  float inside = mine * smoothstep(-1.0, 1.0, off * uFoc / t / uPx);
  fragColor = vec4(cc * (ray + halo) * smoothstep(6.0, 2.0, x) * inside * (uShared > 0.0 ? 1.0 : seen(uEye + rd * (t - R * 1.02 - 0.03))), 0.0);
}`;

// A pulsar's two soft beams, with the notes running out along them.
const BEAM_F = PRELUDE + CAM + TRAIL_GLSL + HIDE + `
uniform vec3 uCol[3];
uniform vec3 uBeamDir;
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 rd = normalize(uF * uFoc + uR * uv.x + uU * uv.y);
  vec3 o = uStar[1].xyz - uEye;
  float c1 = dot(uBeamDir, rd), den = max(1.0 - c1 * c1, 0.02);
  float od = dot(o, rd), oa = dot(o, uBeamDir);
  float s = (c1 * od - oa) / den, tt = od + s * c1;   // along the beam, along the ray
  float l = abs(s);
  vec3 g = o + uBeamDir * s - rd * tt;
  float wd = 0.03 + 0.085 * l, d = length(g) / wd;
  if (d > 2.6 || tt < 0.2) { fragColor = vec4(0.0); return; }
  float side = s > 0.0 ? 0.0 : 0.5;
  // across the beam lie the pitches of its half, along it their last seconds
  float across = smoothstep(-1.3, 1.3, dot(g, normalize(cross(uBeamDir, rd))) / wd);
  vec2 m = trail(0.04 + side + 0.42 * across, l * 0.3), k = trail(0.06 + side, l * 0.3);
  float I = exp(-d * d * 1.4) * smoothstep(2.6, 1.6, d) * exp(-l * 0.34) / (0.45 + l * 0.55) * smoothstep(0.0, 0.25, l);
  I *= 0.22 + 0.9 * m.r + 0.8 * m.g + 0.4 * k.g;
  fragColor = vec4(mix(uCol[1], vec3(1.0), 0.3) * I * seen(uEye + rd * tt), 0.0);
}`;

// ---------------------------------------------------------------- deep space behind it

const SKY_F = PRELUDE + CAM + NOISE3 + `
uniform vec3 uBg, uTint;
uniform vec3 uCol[3];
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 rd = normalize(uF * uFoc + uR * uv.x + uU * uv.y);
  float a = fbm3(rd * 2.2 + 3.0, 4), b = fbm3(rd * 5.0 + a * 2.0, 3);
  float band = exp(-pow(abs(rd.y * 1.5 + rd.x * 0.5 + 0.1), 2.0) * 3.0);
  vec3 c = uBg + mix(uTint, uCol[0], smoothstep(0.35, 0.65, b)) * 0.018 * band * smoothstep(0.36, 0.72, a) * (0.4 + b);
  fragColor = vec4(c, 1.0);
}`;
const DUST_V = VHEAD + `
out vec2 vL; out vec4 vC;
uniform vec3 uCol[3];
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float id = float(gl_InstanceID);
  int k = gl_VertexID;
  vec2 c = vec2((k & 1) == 1 ? 1.0 : -1.0, k > 1 ? 1.0 : -1.0);
  float z = h1(id + 0.5) * 2.0 - 1.0, a = h1(id + 77.3) * 6.2831853, m = h1(id + 31.7);
  vec3 d = vec3(sqrt(max(1.0 - z * z, 0.0)) * vec2(cos(a), sin(a)), z).xzy;
  vec4 p = toScreen(uEye + d * 30.0);
  float big = pow(m, 14.0);
  float s = uPx * (1.5 + 2.2 * big);
  vL = c;
  float tw = 0.8 + 0.2 * sin(uTime * (0.4 + h1(id + 3.0)) + id);
  vec3 tint = mix(vec3(0.95, 0.93, 0.9), h1(id + 9.0) > 0.5 ? uCol[0] : uCol[1], 0.45);
  vC = vec4(tint * (0.05 + 0.18 * m * m + 0.7 * big) * tw, 1.0);
  p.xy += c * s * 2.0 * vec2(1.0 / uAspect, 1.0) * p.w;
  gl_Position = p.w > 0.1 ? p : vec4(2.0, 2.0, 0.0, 1.0);
}`;
const DUST_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vL; in vec4 vC;') + `
void main() { float d = dot(vL, vL); fragColor = vec4(vC.rgb * exp(-d * 3.5) * smoothstep(1.0, 0.7, d), 1.0); }`;

// ---------------------------------------------------------------- threads of light: gas, loops, field lines

const threadV = (body: string, seg: number) => VHEAD + `
uniform float uCount, uWide;
uniform vec3 uCol[3];
out vec2 vA; out vec3 vP; out vec4 vC;
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
` + body + `
void main() {
  float id = float(gl_InstanceID);
  float s = float(gl_VertexID >> 1) / ${seg}.0, side = (gl_VertexID & 1) == 1 ? 1.0 : -1.0, e = 0.4 / ${seg}.0;
  vec3 p = path(s, id), q = path(s + e, id), o = path(s - e, id);
  vec4 a = toScreen(p), b = toScreen(q), c = toScreen(o);
  vec2 asp = vec2(uAspect, 1.0) * 0.5;
  vec2 dir = b.xy / b.w * asp - c.xy / c.w * asp;
  dir = dot(dir, dir) > 1e-14 ? normalize(dir) : vec2(1.0, 0.0);
  float w = uWide > 0.0 ? uWide * uFoc / a.w * wide(s, id) : 0.0;
  float hw = max(w, uPx * 0.7);
  vA = vec2(side * (hw + uPx * (uWide > 0.0 ? 0.0 : 1.2)), hw);
  a.xy += vec2(-dir.y, dir.x) * vA.x / asp * a.w;
  vP = p;
  vC = shade(s, id, p);
  gl_Position = a;
}`;
const THREAD_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vA; in vec3 vP; in vec4 vC;') + CAM + HIDE + `
uniform float uWide;
void main() {
  float d = abs(vA.x);
  float a;
  if (uWide > 0.0) { float x = d / vA.y; a = (1.0 - x * x); a = a * a; }
  else { float x = d / uPx; a = exp(-x * x * 1.3) * smoothstep(1.9, 1.2, x); }
  fragColor = vec4(vC.rgb * vC.a * a * seen(vP), 1.0);
}`;

const GSEG = 260;
/** The stream from star 0 to star 1: it leaves the near side, is carried forward by the orbit and winds into the disk. */
const GAS = threadV(`
uniform vec4 uGas;    // where it leaves (distance from the taker), disk outer radius, inner radius, amount
uniform float uTurns, uFlow, uSmear;
float wide(float s, float id) { return 0.35 + 1.0 * smoothstep(0.0, 0.25, s); }
vec3 path(float s, float id) {
  float j = (id + 0.5) / uCount, g = h1(id + 4.0) - 0.5, g2 = h1(id + 8.0) - 0.5;
  float end = mix(uGas.y, uGas.z, j);
  float x = max(s, 0.0);
  float fall = exp(-x * 9.5);
  float rho = end * (1.0 + 0.10 * (1.0 - x)) + (uGas.x - end) * fall * (1.0 + 0.9 * x * 4.0);
  float al = uTurns * 6.2831853 * (x * x * 1.9 / (x + 0.13)) * mix(0.75, 1.3, j) * 0.62;
  vec3 d = uStar[0].xyz - uStar[1].xyz; float base = atan(d.z, d.x);
  float spread = smoothstep(0.0, 0.22, x) * (1.0 - smoothstep(0.2, 0.5, x));
  rho += g * 0.012 + spread * (0.5 - j) * 0.30;
  float th = base + al + (j - 0.5) * 0.09 * fall * (1.0 - x);
  float y = g2 * (0.035 + 0.12 * spread) + (j - 0.5) * 0.16 * fall + 0.012 * sin(th + id) * smoothstep(0.2, 0.5, x);
  return uStar[1].xyz + vec3(cos(th) * rho, y, sin(th) * rho);
}
vec4 shade(float s, float id, vec3 p) {
  float j = (id + 0.5) / uCount;
  float ago = s * 2.6;
  vec2 m = trail(j, ago);
  float grain = 0.55 + 0.45 * sin(s * (26.0 + 14.0 * h1(id + 2.0)) - uFlow * 5.0 + id * 2.4) * sin(s * 11.0 - uFlow * 2.1 + id);
  float I = (0.10 + 0.95 * m.r * m.r + 1.25 * m.g) * (0.55 + 0.6 * grain);
  float into = smoothstep(0.04, 0.42, s);
  vec3 c = mix(uCol[0], uCol[1], into * (0.35 + 0.65 * j));
  c = mix(c, vec3(1.0, 0.97, 0.94), 0.22 * m.g + 0.3 * into * smoothstep(0.55, 1.0, j));
  float a = smoothstep(0.0, 0.03, s) * (1.0 - smoothstep(0.72, 1.0, s));
  a *= mix(0.45, 1.0, smoothstep(0.0, 0.12, s) * smoothstep(0.42, 0.22, s)) * mix(1.0, 0.62, smoothstep(0.3, 0.6, s));
  return vec4(c * I, a * uGas.w * uSmear * (0.45 + 0.9 * h1(id + 12.0)));
}`, GSEG);

const FSEG = 90;
/** A pulsar's magnetic field: nested dipole lines turning with it. The outer shells are low, the inner ones high. */
const DIPOLE = threadV(`
uniform vec3 uBeamDir;
float wide(float s, float id) { return 1.0; }
vec3 path(float s, float id) {
  float shell = floor(id / 12.0), k = id - shell * 12.0;
  float n = uCount / 12.0, L = 0.34 * pow(1.42, shell);
  float th = mix(0.10, 3.0416, clamp(s, 0.0, 1.0)), st = sin(th);
  vec3 up = uBeamDir, e1 = normalize(cross(up, vec3(0.0, 1.0, 0.0))), e2 = cross(up, e1);
  float ph = k / 12.0 * 6.2831853 + shell * 0.26;
  float r = max(L * st * st, 0.001);
  return uStar[1].xyz + (up * cos(th) + (e1 * cos(ph) + e2 * sin(ph)) * st) * r;
}
vec4 shade(float s, float id, vec3 p) {
  float shell = floor(id / 12.0), n = uCount / 12.0;
  float pitch = 1.0 - (shell + 0.5) / n;
  vec2 m = trail(pitch, abs(s - 0.5) * 0.9);
  float I = 0.055 + 0.8 * m.r * m.r + 0.9 * m.g;
  float a = smoothstep(0.0, 0.12, s) * smoothstep(1.0, 0.88, s) * (1.0 - 0.5 * shell / n);
  return vec4(mix(uCol[1], uCol[0], smoothstep(0.3, 1.0, shell / n)) * I, a * 0.6);
}`, FSEG);

// ---------------------------------------------------------------- scenes

const palettes: Palette[] = [
  // space, first star (low), second star (high), fabric
  { id: 'twin', name: 'Twin suns', colors: ['#05050c', '#ff9a45', '#7fb4ff', '#4a5a9c'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#09050c', '#ff5f7e', '#ffd49a', '#7a4a8c'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#030909', '#ffc27a', '#58e6bd', '#2c6f74'], dark: true },
  { id: 'violet', name: 'Ultraviolet', colors: ['#07050f', '#ff8a5a', '#b48cff', '#51499c'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0a0605', '#ff5a2c', '#ffc36a', '#8a4030'], dark: true },
  { id: 'silver', name: 'Silver', colors: ['#060709', '#ffd9a0', '#a9c6ff', '#4f74c4'], dark: true },
];

interface Scene { a: number; r: [number, number, number]; white: [number, number, number]; size: [number, number, number]; merge: number; twist: number; gas: number; disk: [number, number]; turns: number; beam: number; depth: number; tilt: number; dist: number; waves: number; reach: number; spin: number }
const SCENES: Scene[] = [
  // two suns with a thread of gas between them
  { a: 2.9, r: [0.68, 0.5, 0], white: [0, 0.06, 0], size: [0.62, 0.55, 1], merge: 0, twist: 0.72, gas: 0.75, disk: [0.98, 0.6], turns: 2.6, beam: 0, depth: 0.95, tilt: 0.36, dist: 9.2, waves: 1, reach: 7.5, spin: 1 },
  // a red giant feeding a white dwarf
  { a: 3.1, r: [1.12, 0.1, 0], white: [0, 0.95, 0], size: [0.6, 0.34, 1], merge: 0, twist: 0.72, gas: 1, disk: [1.3, 0.17], turns: 4.6, beam: 0, depth: 1.15, tilt: 0.42, dist: 9.4, waves: 0.8, reach: 7.5, spin: 0.8 },
  // a pulsar and its companion
  { a: 3.0, r: [0.62, 0.11, 0], white: [0, 1, 0], size: [0.6, 0.3, 1], merge: 0, twist: 0.75, gas: 0, disk: [1, 0.3], turns: 3, beam: 1, depth: 1.05, tilt: 0.34, dist: 9.0, waves: 0.9, reach: 7.5, spin: 0.8 },
  // so close that they share one atmosphere
  { a: 1.45, r: [0.84, 0.66, 0], white: [0, 0.04, 0], size: [0.85, 0.75, 1], merge: 0.75, twist: 0.95, gas: 0, disk: [1, 0.3], turns: 3, beam: 0, depth: 1.2, tilt: 0.36, dist: 8.4, waves: 1.05, reach: 7, spin: 1.35 },
  // a close pair and a third star further out
  { a: 1.75, r: [0.5, 0.4, 0.3], white: [0, 0.05, 0.2], size: [0.5, 0.45, 0.42], merge: 0, twist: 0.8, gas: 0, disk: [0.6, 0.3], turns: 2, beam: 0, depth: 0.95, tilt: 0.5, dist: 9.8, waves: 0.95, reach: 8, spin: 1.25 },
  // two small heavy stars falling toward each other, seen from higher up: the waves are the picture
  { a: 1.35, r: [0.2, 0.16, 0], white: [0.55, 0.75, 0], size: [0.42, 0.36, 1], merge: 0, twist: 1.5, gas: 0, disk: [1, 0.3], turns: 3, beam: 0, depth: 0.45, tilt: 0.72, dist: 10.5, waves: 1.15, reach: 7.6, spin: 1.9 },
];

type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

class Binary implements ArtworkInstance {
  private pSky: Program; private pDust: Program; private pFabric: Program; private pSun: Program; private pCorona: Program; private pBeam: Program;
  private pGas: Program; private pDipole: Program;
  private hear = new Hear(0.34, 0.6);
  private trail: Trail; private waveTrail: Trail;
  /** How far the music has come in the fabric since the start, in the waves' own seconds. */
  private since = 0;
  /** The same music with rounded edges, for shapes that must stay smooth: waves in space, streamers. */
  private soft = { spec: new Float32Array(SPEC_N), hit: new Float32Array(SPEC_N) };
  private s1 = new Float32Array(SPEC_N * 2); private s2 = new Float32Array(SPEC_N * 2);
  private pal = palettes[0];
  private ang = 0.6; private cam = 0; private flow = 0; private beam = 0; private lastTravel = 0; private outer = 0;
  private close = 0; private breath = new Float32Array(3);
  private star = new Float32Array(12); private cols = new Float32Array(9); private bands = new Float32Array(12);
  private vao: WebGLVertexArrayObject;
  private eye: V3 = [0, 0, 0]; private rt: V3 = [1, 0, 0]; private up: V3 = [0, 1, 0]; private fw: V3 = [0, 0, 1];
  private foc = 1.7; private beamDir: V3 = [0, 1, 0];
  constructor(private ctx: ArtContext) {
    this.pSky = ctx.program('binary.sky', SKY_F);
    this.pDust = ctx.program('binary.dust', DUST_F, DUST_V);
    this.pFabric = ctx.program('binary.fabric', FABRIC_F, FABRIC_V);
    this.pSun = ctx.program('binary.sun', SUN_F);
    this.pCorona = ctx.program('binary.corona', CORONA_F);
    this.pBeam = ctx.program('binary.beam', BEAM_F);
    this.pGas = ctx.program('binary.gas', THREAD_F, GAS);
    this.pDipole = ctx.program('binary.dipole', THREAD_F, DIPOLE);
    this.trail = new Trail(ctx.gl, 256);
    this.waveTrail = new Trail(ctx.gl, 1024);
    // space is never flat: old, gentle waves are already on their way out when the picture opens
    for (let i = 0; i < 1000; i++) {
      for (let k = 0; k < SPEC_N; k++) this.soft.spec[k] = 0.32 + 0.28 * Math.sin(i * 0.075 + 0.8 * Math.sin(k * 0.09)) * Math.sin(k * 0.11 + i * 0.012);
      this.waveTrail.push(this.soft as unknown as Hear, 1 / 60);
    }
    this.vao = ctx.gl.createVertexArray()!;
  }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  private bind(p: Program, f: Frame, h: number, tr = this.trail) {
    p.use().v3('uEye', this.eye).v3('uR', this.rt).v3('uU', this.up).v3('uF', this.fw)
      .f('uFoc', this.foc).f('uAspect', f.aspect).f('uPx', 1 / h).f('uTime', f.time).f('uAng', this.ang)
      .v4('uStar', this.star).v3('uCol', this.cols).v4('uBand', this.bands).tex('uTrail', tr.tex).f('uTrailHead', ...tr.head);
    return p;
  }
  private smooth(dt: number) {
    const h = this.hear, a = this.s1, b = this.s2, n = SPEC_N;
    for (let k = 0; k < n; k++) {
      let s = 0, t = 0, w = 0;
      for (let j = -4; j <= 4; j++) { const i = Math.max(0, Math.min(n - 1, k + j)), g = Math.exp(-j * j / 5); s += h.spec[i] * g; t += h.hit[i] * g; w += g; }
      // twice through a follower: it starts and ends without a corner
      a[k] = env(a[k], s / w, dt, 0.09, 0.2); b[k] = env(b[k], a[k], dt, 0.09, 0.2);
      a[k + n] = env(a[k + n], t / w, dt, 0.08, 0.2); b[k + n] = env(b[k + n], a[k + n], dt, 0.09, 0.2);
      this.soft.spec[k] = Math.min(1, b[k] * 1.5); this.soft.hit[k] = Math.min(1, b[k + n] * 1.7);
    }
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, h = this.hear, S = SCENES[Math.min(SCENES.length - 1, Math.max(0, Math.round(P.scene ?? 0)))];
    h.update(f);
    const step = Math.min(0.2, h.travel - this.lastTravel) * f.motion; this.lastTravel = h.travel;
    const dAng = step * (0.16 + 0.62 * (P.speed ?? 0.5)) * S.spin;
    this.ang += dAng;
    this.outer += dAng * 0.42;
    this.flow += step;
    this.beam += step * (0.55 + 0.5 * (P.speed ?? 0.5));
    this.cam += f.dt * 0.03 * f.motion;
    // the waves travel with the orbit, so a crest always rides on its spiral arm
    this.smooth(f.realDt);
    this.trail.push(h, f.dt);
    const wdt = dAng / (S.twist * 0.9);
    this.since += Math.min(wdt, 0.1);
    this.waveTrail.push(this.soft as unknown as Hear, wdt);

    const c = this.pal.colors.map(lin);
    this.close = env(this.close, h.energy, f.realDt, 1.2, 2.5);
    const inspiral = S.spin > 1.6 ? 1.15 - 0.4 * this.close : 1;
    const sep = Math.max(S.r[0] + S.r[1] - (S.merge ? 0.16 : -0.12), S.a * (0.72 + 0.56 * (P.orbit ?? 0.5)) * inspiral);
    const s = this.star;
    const mA = 0.42, ca = Math.cos(this.ang), sa = Math.sin(this.ang);
    s.fill(0);
    s[0] = ca * sep * mA; s[2] = sa * sep * mA; s[3] = S.r[0];
    s[4] = -ca * sep * (1 - mA); s[6] = -sa * sep * (1 - mA); s[7] = S.r[1];
    if (S.r[2]) {
      const t = this.outer + 2.2, R = 3.1;
      for (let i = 0; i < 2; i++) { s[i * 4] -= Math.cos(t) * 0.55; s[i * 4 + 2] -= Math.sin(t) * 0.55; }
      s[8] = Math.cos(t) * R; s[9] = 0.25 * Math.sin(t * 0.7); s[10] = Math.sin(t) * R; s[11] = S.r[2];
    }
    const mix3 = c[1].map((v, k) => (v + c[2][k]) * 0.5 + 0.1);
    this.cols.set(c[1], 0); this.cols.set(c[2], 3); this.cols.set(S.r[2] ? mix3 : c[2], 6);
    const split = S.r[2] ? [[0, 0.36], [0.36, 0.68], [0.68, 1]] : [[0, 0.5], [0.5, 1], [0, 1]];
    for (let i = 0; i < 3; i++) this.bands.set([split[i][0], split[i][1], S.size[i], S.white[i]], i * 4);
    this.breath[0] = h.low; this.breath[1] = S.r[2] ? h.mid : Math.max(h.mid * 0.6, h.high); this.breath[2] = h.high;

    // the camera circles slowly, above the plane
    const yaw = this.cam + f.orbit.yaw, pitch = Math.max(0.1, Math.min(1.35, S.tilt + ((P.tilt ?? 0.5) - 0.5) * 0.9 + 0.05 * Math.sin(this.cam * 2.3) + f.orbit.pitch));
    const dist = S.dist / (f.orbit.zoom ?? 1);
    const look: V3 = [0, -0.18 - 0.2 * pitch, 0];
    this.eye = [look[0] + Math.sin(yaw) * Math.cos(pitch) * dist, look[1] + Math.sin(pitch) * dist, look[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
    this.fw = norm([look[0] - this.eye[0], look[1] - this.eye[1], look[2] - this.eye[2]]);
    this.rt = norm(cross(this.fw, [0, 1, 0])); this.up = cross(this.rt, this.fw);
    this.foc = 1.75 * (0.74 + 0.52 * (P.zoom ?? 0.5)) * Math.min(1, 0.17 + 0.69 * f.aspect);
    // the pulsar's magnetic axis leans and turns
    const bl = 0.62; this.beamDir = norm([Math.sin(bl) * Math.cos(this.beam), Math.cos(bl), Math.sin(bl) * Math.sin(this.beam)]);

    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.bind(this.pSky, f, out.h).v3('uBg', c[0]).v3('uTint', c[3]);
    blit(gl, out);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this.bind(this.pDust, f, out.h);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 2600);
    const waves = P.waves ?? 0.5;
    this.bind(this.pFabric, f, out.h, this.waveTrail).f('uTwist', S.twist).f('uWaves', S.waves * (0.3 + 1.3 * waves)).f('uBase', 0.16).f('uReach', S.reach).f('uSince', this.since).f('uDepth', S.depth).v3('uTint', c[3]);
    this.pFabric.f('uPlate', S.disk[0], 0.8 * Math.min(1, S.gas * (P.gas ?? 0.6) * 2));
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (NA + 1) * 2, NR);
    gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE);

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.bind(this.pSun, f, out.h).f('uMerge', S.merge).v3('uBreath', this.breath);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.blendFunc(gl.ONE, gl.ONE);
    const co = this.bind(this.pCorona, f, out.h, this.waveTrail).f('uCorona', 0.25 + 1.5 * (P.corona ?? 0.5)).f('uShared', S.merge);
    for (let i = 0; i < 3; i++) {
      if (!S.r[i]) continue;
      const b = this.bands, k = this.cols;
      co.f('uOwn', s[i * 4], s[i * 4 + 1], s[i * 4 + 2], s[i * 4 + 3]).f('uOne', k[i * 3], k[i * 3 + 1], k[i * 3 + 2])
        .f('uPitch', b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3]).f('uSeed', i);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // seen from the edge the threads lie in front of each other: dim them, so the disk never burns out
    const gas = S.gas * (P.gas ?? 0.6) * (0.22 + 0.78 * Math.min(1, Math.max(0, this.eye[1]) / dist / 0.36));
    if (gas > 0.01) {
      const g = this.bind(this.pGas, f, out.h).f('uGas', sep - S.r[0] * 0.97, S.disk[0], S.disk[1], gas).f('uTurns', S.turns).f('uFlow', this.flow);
      const wideN = 30, fineN = this.ctx.preview ? 70 : 120;
      g.f('uWide', 0.085).f('uCount', wideN).f('uSmear', 0.10);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (GSEG + 1) * 2, wideN);
      g.f('uWide', 0).f('uCount', fineN).f('uSmear', 0.26);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (GSEG + 1) * 2, fineN);
    }
    if (S.beam) {
      this.bind(this.pBeam, f, out.h, this.waveTrail).v3('uBeamDir', this.beamDir);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.bind(this.pDipole, f, out.h).f('uWide', 0).f('uCount', 60).v3('uBeamDir', this.beamDir);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (FSEG + 1) * 2, 60);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
  dispose() {
    this.trail.dispose(); this.waveTrail.dispose();
    this.ctx.gl.deleteVertexArray(this.vao);
  }
}

export const binary: ArtworkDef = {
  id: 'binary',
  name: 'Binary',
  collection: 'Cosmos',
  blurb: 'Two suns circle each other, one for the low notes and one for the high. Their coronas are the spectrum, and every beat sends a wave out through the space around them.',
  palettes,
  roles: ['Space', 'Low star', 'High star', 'Fabric'],
  tint: 1,
  controls: [
    { id: 'scene', label: 'System', hint: 'Which kind of pair', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => ['Twin suns', 'White dwarf', 'Pulsar', 'Contact', 'Triple', 'Inspiral'][Math.round(v)] ?? '' },
    { id: 'corona', label: 'Corona', hint: 'How far the streamers reach out from the stars', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'waves', label: 'Waves', hint: 'How high the waves in space rise', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'gas', label: 'Gas', hint: 'How much gas flows from one star to the other', min: 0, max: 1, step: 0.01, default: 0.6, when: (p) => Math.round(p.scene ?? 0) < 2 },
    { id: 'speed', label: 'Orbit speed', hint: 'How fast the stars circle each other', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'orbit', label: 'Separation', hint: 'How far apart the stars are', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer to the stars, or back to see the waves', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'From the edge of the orbit, or from above', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.13, vignette: 0.2, lift: [0.002, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1.03 },
  ambientFps: 30,
  create: (ctx) => new Binary(ctx),
  draggable: true,
  drift: 0.4,
  variants: [
    { name: 'Twin Suns', params: { scene: 0 }, palette: 'twin' },
    { name: 'White Dwarf', params: { scene: 1 }, palette: 'ember' },
    { name: 'Pulsar', params: { scene: 2 }, palette: 'violet' },
    { name: 'Triple', params: { scene: 4 }, palette: 'silver' },
    { name: 'Inspiral', params: { scene: 5 }, palette: 'jade' },
  ],
};
