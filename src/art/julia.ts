// Fractal: Julia sets as jewelry. Every ornament is drawn once in the plane and
// carried back through z² + c, so it returns smaller and smaller, forever.
// The number of steps is the depth, and depth is pitch: the big outer pieces
// are the bass, the arms the melody, the finest lace the highs. A struck note
// lights its depth, and the light runs on inward along the arms.

import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';

const palettes: Palette[] = [
  // background, outer (bass), middle (melody), inner (highs), struck
  { id: 'lacquer', name: 'Lacquer', colors: ['#0d0608', '#a01c2c', '#f07a34', '#ffd08a', '#ffe9c8'], dark: true },
  { id: 'peacock', name: 'Peacock', colors: ['#04090e', '#0d5c8c', '#17b8a0', '#d9f0b0', '#ffc46a'], dark: true },
  { id: 'amethyst', name: 'Amethyst', colors: ['#08060f', '#4a2f9e', '#b45fd0', '#ffc2d6', '#ffe3c4'], dark: true },
  { id: 'ivory', name: 'Ivory', colors: ['#0b0a09', '#7d5a3a', '#cfa36c', '#f7e8cf', '#fff6e4'], dark: true },
  { id: 'moonstone', name: 'Moonstone', colors: ['#05080d', '#2b4c80', '#7fb0dc', '#e6f1f7', '#ffd9b0'], dark: true },
  { id: 'garnet', name: 'Garnet and jade', colors: ['#080a08', '#8f2036', '#2f9c74', '#e8dca0', '#ffd6a8'], dark: true },
];

const LEVELS = 64;
const HEAD = PRELUDE + `
uniform vec2 uRes;
uniform vec4 uView;       // rotation*scale (cos, sin), -, plane units per pixel
uniform vec2 uL[${LEVELS}];   // per level: how loud its pitch is, and the wave of struck notes passing through
uniform float uLevel0, uLevels;
uniform vec3 uBg, uA, uB, uD, uE;
const float TAU = 6.2831853;
vec2 cm(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 light(float n) { float x = clamp(n - uLevel0, 0.0, ${LEVELS - 1}.0); int i = int(x); return mix(uL[i], uL[min(i + 1, ${LEVELS - 1})], fract(x)); }
float pitch(float n) { return 1.0 - exp(-max(n - uLevel0, 0.0) / uLevels); }
// deep color for what is unlit, so nothing turns gray
vec3 deep(vec3 c) { return c * c / max(max(c.r, max(c.g, c.b)), 0.05); }
vec3 ramp(float x) { return x < 0.5 ? mix(uA, uB, smoothstep(0.0, 0.5, x)) : mix(uB, uD, smoothstep(0.5, 1.0, x)); }
// coverage of a line: distance and half width in pixels; thin lines get fainter instead of breaking up
float cov(float d, float w) { float k = min(1.0, w / 0.6); w = max(w, 0.6); return k * (1.0 - smoothstep(w - 0.6, w + 0.6, abs(d))); }
const vec3 SUN = vec3(-0.48, 0.62, 0.62);
// a pearl seen from the front: q = place on its disc (length 1 at the edge)
vec3 pearl(vec2 q, vec3 c, vec2 l) {
  float h = sqrt(max(0.0, 1.0 - dot(q, q)));
  vec3 N = vec3(q, h);
  float dif = max(0.0, 0.35 + 0.65 * dot(N, SUN));
  float spec = pow(max(0.0, dot(N, normalize(SUN + vec3(0.0, 0.0, 1.0)))), 60.0);
  float rim = pow(1.0 - h, 2.5);
  vec3 dc = deep(c);
  c = mix(dc, c, clamp(0.25 + l.x + l.y, 0.0, 1.0));
  vec3 body = dc * (0.018 + 0.12 * dif * dif + 0.09 * rim);
  // lit from inside: the glow pools opposite the lamp, as in amber
  float inner = 0.30 + 0.45 * h + 0.45 * max(0.0, dot(q, vec2(0.61, -0.79)));
  vec3 glow = c * inner * l.x * 0.9 + mix(c, uE, 0.45) * (0.25 + 0.75 * h * h) * l.y * 1.5;
  return body + glow + mix(uD, vec3(1.0), 0.4) * spec * 0.45;
}
`;
const LOOK = HEAD + TRAIL_GLSL + `
uniform vec2 uFix, uLam, uOff;
uniform int uIter;
uniform float uFill, uLace, uPearl, uForm, uStep;
const float LR = 3.0;     // log of the escape radius
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) * uView.w;
  vec2 w = cm(p, uView.xy) - uOff;      // measured from a fixed point, so a deep zoom keeps its precision
  float sc = length(uView.xy), px = uView.w * sc;
  vec2 back = vec2(uView.x, -uView.y) / sc;
  vec2 z = uFix + w, dz = vec2(1.0, 0.0);
  float n = 0.0, r2 = dot(z, z), T = 1.0;
  vec3 pearls = vec3(0.0);
  for (int i = 0; i < uIter + uZero_; i++) {
    if (r2 > 400.0 || T < 0.01) break;
    // pearls: every point that will land on the centre; the deeper it lies the smaller it is
    float ld = length(dz), s = ld * px, R = uPearl;
    if (r2 < R * R * 1.3 && R > 0.0) {
      float d = sqrt(r2);
      float cv = (1.0 - smoothstep(R / s - 0.7, R / s + 0.7, d / s)) * smoothstep(0.5, 1.8, R / s);
      vec2 q = cm(cm(z, vec2(dz.x, -dz.y)) / (ld * R), back);
      pearls += T * cv * pearl(q, ramp(pitch(n)), light(n));
      T *= 1.0 - cv;
    }
    dz = 2.0 * cm(z, dz);
    w = cm(w, w + uLam);
    z = uFix + w; r2 = dot(z, z);
    n += 1.0;
  }
  vec3 col = uBg;
  if (r2 > 400.0 && uForm > 1.5) {
    // Echo: the spectrum as a ring around each level, one level deeper every moment
    float lr = 0.5 * log(r2), g = length(dz) / sqrt(r2) * px, y = lr - LR, a = abs(atan(z.y, z.x)) / 3.14159265;
    float f0 = smoothstep(0.0, 2.5, n - uLevel0), sum = 0.0, lit = 0.0, fine = 1.0 - smoothstep(0.35, 1.0, g);
    for (int k = 0; k < 3 + uZero_; k++) {
      float yk = float(k) * 1.0 + 0.12, ago = max(0.0, (n - uLevel0 - 1.0) + (LR - yk) / LR) * uStep;
      float e = 0.012, v = trail(a, ago).r, v1 = trail(a + e, ago).r, v0 = trail(a - e, ago).r;
      v = (v + v1 + v0) / 3.0;
      float sl = 0.82 * (v1 - v0) / (2.0 * e * 3.14159265);
      float d = (y - yk - 0.82 * v) / sqrt(1.0 + sl * sl);
      float near = exp(-max(-d, 0.0) * 3.5) * step(d, 0.0);
      sum += cov(d / g, 0.8 + 0.8 * v) * (0.10 + 1.3 * v);
      lit += near * (0.02 + 0.30 * v) * smoothstep(0.0, 0.06, y - yk + 0.06);
    }
    vec3 c = ramp(a), dc = deep(c);
    float age = exp(-max(n - uLevel0 - 2.0, 0.0) * 0.05);
    col += f0 * age * (mix(deep(c) * 0.16 + c * 0.10, c * uLace * sum + dc * uFill * lit, fine));
  } else if (r2 > 400.0) {
    float lr = 0.5 * log(r2);
    float g = length(dz) / sqrt(r2) * px; // log units per pixel
    float th = atan(z.y, z.x);
    float u = fract(th / TAU * 2.0 + 0.5);  // two scales around
    float cx = (u - 0.5) * TAU * 0.5;       // log units from the middle of the scale
    float y = lr - LR;                    // 0 at the scale's root .. 3
    float fine = 1.0 - smoothstep(0.3, 1.0, g);
    // direction of growing log|z| and angle on screen, for the light
    vec2 er = cm(cm(z, vec2(dz.x, -dz.y)), back); er /= max(length(er), 1e-20);
    vec2 et = vec2(-er.y, er.x);
    // rim of the scale: an arch from root to root
    float hw = 1.5708, H = 2.35;
    float e = 1.0 - (cx * cx) / (hw * hw);
    float yy = H * sqrt(max(e, 1e-4));
    float sl = -H * cx / (hw * hw) / sqrt(max(e, 1e-3));
    float il = 1.0 / sqrt(1.0 + sl * sl);
    float rimD = (y - yy) * il;           // < 0 inside
    vec2 nr = er * il - et * sl * il;     // outward normal of the rim, on screen
    float inside = 1.0 - smoothstep(-0.7, 0.7, rimD / g);
    float edge = 1.0 - smoothstep(1.8, 3.0, y);
    float lamp = 0.5 + 0.5 * dot(nr, SUN.xy) / 0.784;
    vec2 l0 = light(n), l1 = light(n - 1.0);
    vec3 c0 = ramp(pitch(n)), c1 = deep(ramp(pitch(n - 1.0))), d0 = deep(c0);
    float f0 = smoothstep(0.0, 2.0, n - uLevel0), f1 = smoothstep(0.0, 2.0, n - 1.0 - uLevel0);
    // the scale itself: enamel, deep at the root, catching light toward the rim
    float bev = exp(rimD * 2.2);
    vec3 in0 = d0 * f0 * uFill * (0.035 + 0.05 * bev * (0.3 + lamp) + 0.10 * l0.x * smoothstep(2.6, 0.2, y));
    // under it, the root of the scale one level out, in its shadow
    float sh = 1.0 - 0.8 * exp(-max(rimD, 0.0) * 2.0) * edge;
    vec3 out0 = c1 * f1 * uFill * (0.035 + 0.10 * l1.x) * sh;
    vec3 scale = mix(out0, in0, inside);
    // threads
    vec3 th0 = mix(d0, mix(c0, uD, 0.25), clamp(0.2 + l0.x + l0.y, 0.0, 1.0));
    scale += th0 * f0 * uLace * smoothstep(0.0, 0.3, y) * cov(rimD / g, 0.75 + 0.6 * l0.x) * (0.10 + 0.25 * lamp + 1.1 * l0.x + 0.7 * l0.y);
    scale += th0 * f0 * uLace * cov((rimD + 0.34) / g, 0.7) * (0.04 + 0.35 * l0.x) * smoothstep(0.1, 0.8, y);
    if (uForm > 0.5) {
      // Lace: only thread. More arches inside the first, and a fan of ribs from the root
      for (int k = 0; k < 4 + uZero_; k++) {
        float dk = rimD + 0.62 + float(k) * 0.28;
        scale += th0 * f0 * uLace * inside * cov(dk / g, 0.65) * (0.03 + 0.4 * l0.x + 0.35 * l0.y) * smoothstep(0.1, 0.9, y);
      }
      float fa = atan(cx, y + 0.55), rib = (abs(fract(fa * 6.0 + 0.5) - 0.5) / 6.0) * length(vec2(cx, y + 0.55));
      scale += th0 * f0 * uLace * inside * cov(rib / g, 0.6) * (0.03 + 0.25 * l0.x) * smoothstep(-0.05, -0.4, rimD) * smoothstep(0.2, 1.0, y);
    }
    // the eye of the feather: a drop that lights when its note is struck
    vec2 q = vec2(cx, y - 1.15) / vec2(0.5, 0.72);
    float qr = length(q), qd = (qr - 1.0) * 0.55;
    float drop = 1.0 - smoothstep(-0.7, 0.7, qd / g);
    scale += f0 * mix(c0, uE, 0.3) * l0.y * 0.22 * exp(-max(qd, 0.0) * 2.5) * smoothstep(0.0, 0.7, y) * inside;
    scale = mix(scale, pearl(er * q.y + et * q.x, c0, l0) * f0, drop * (uForm > 0.5 ? 0.0 : 1.0));
    if (uForm > 0.5) scale += f0 * drop * (1.0 - qr * qr) * mix(c0, uE, 0.4) * (0.25 * l0.x + 1.1 * l0.y);
    // too fine to draw: the same light, averaged
    vec3 avg = d0 * 0.05 + mix(d0, c0, clamp(l0.x + l0.y, 0.0, 1.0)) * (0.26 * l0.x + 0.26 * l0.y);
    col += mix(avg, scale, fine);
  }
  fragColor = vec4(col * T + pearls, 1.0);
}`;

// A rose window of circles that all touch (an Apollonian gasket). Each point is folded by mirror
// circles into the middle; undoing the folds gives the exact circle it belongs to. Size is pitch.
const CIRCLES = HEAD + `
uniform vec4 uM0, uM1;    // the slow flow through the window: (a, b), (c, d) of a Moebius map
uniform float uFill, uLace;
vec2 cj(vec2 a) { return vec2(a.x, -a.y); }
vec2 cdiv(vec2 a, vec2 b) { return cm(a, cj(b)) / max(dot(b, b), 1e-12); }
void main() {
  vec2 p0 = (gl_FragCoord.xy - 0.5 * uRes) * uView.w;
  float sc = length(uView.xy), px = uView.w * sc;
  vec2 back = vec2(uView.x, -uView.y) / sc, p = cm(p0, uView.xy);
  float rr = length(p);
  vec2 A = uM0.xy, B = uM0.zw, C = uM1.xy, D = uM1.zw;
  vec2 z = cdiv(cm(A, p) + B, cm(C, p) + D);
  float fl = 0.0;
  for (int i = 0; i < 26 + uZero_; i++) {
    vec3 m = vec3(0.0, 0.0, 0.2679492);
    vec2 d = z - m.xy;
    if (dot(d, d) > m.z * m.z) {
      // the three outer mirrors, by the side the point is on
      float a = floor((atan(z.y, z.x) + 0.5235988) / 2.0943951) * 2.0943951 + 0.5235988;
      m = vec3(2.0 * cos(a), 2.0 * sin(a), 1.7320508);
      d = z - m.xy;
      if (dot(d, d) > m.z * m.z) break;
    }
    z = m.xy + d * m.z * m.z / max(dot(d, d), 1e-12);
    float k = 1.0 / m.z, w = m.z * m.z - dot(m.xy, m.xy);
    vec2 a1 = cj(A), b1 = cj(B), c1 = cj(C), d1 = cj(D);
    A = (cm(m.xy, a1) + w * c1) * k; B = (cm(m.xy, b1) + w * d1) * k;
    C = (a1 - cm(cj(m.xy), c1)) * k; D = (b1 - cm(cj(m.xy), d1)) * k;
    fl = 1.0 - fl;
  }
  // which of the four circles did it land in?
  vec3 q = vec3(0.0, 0.0, 1.0);
  if (dot(z, z) < 1.0) { float a = floor((atan(z.y, z.x) - 1.5707963) / 2.0943951 + 0.5) * 2.0943951 + 1.5707963; q = vec3(0.5358984 * cos(a), 0.5358984 * sin(a), 0.4641016); }
  // back to the picture: the circle under the inverse map (d, -b; -c, a)
  vec2 u = cm(D, q.xy) - B, v = A - cm(C, q.xy);
  float den = dot(v, v) - q.z * q.z * dot(C, C);
  vec2 cen = (cm(u, cj(v)) + q.z * q.z * cm(D, cj(C))) / (abs(den) < 1e-9 ? 1e-9 : den);
  float rad = q.z / max(abs(den), 1e-9);
  if (fl > 0.5) cen = cj(cen);
  vec3 col = uBg;
  if (rr < 1.0 + 2.0 * px) {
    vec2 e = (p - cen) / rad;
    float el = length(e), n = clamp(-log2(rad) * 1.55, 0.0, 60.0), rp = rad / px;
    vec2 l = light(n + uLevel0);
    vec3 c = ramp(pitch(n + uLevel0)), dc = deep(c), lc = mix(dc, c, clamp(0.25 + l.x + l.y, 0.0, 1.0));
    float in0 = 1.0 - smoothstep(-0.7, 0.7, (el - 1.0) * rp);
    vec2 es = cm(e, back);
    // each circle is a small glass bowl: a gold rim, rings inside it, light at the bottom
    float h = sqrt(max(0.0, 1.0 - min(el * el, 1.0)));
    float lamp = 0.5 + 0.5 * dot(es, SUN.xy) / max(el, 1e-3) / 0.784;
    vec3 k = dc * uFill * (0.03 + 0.07 * el * el * (1.0 - lamp) + 0.02 * h);
    k += lc * (l.x * (0.10 + 0.55 * exp(-el * el * 2.6)) + mix(vec3(1.0), uE / max(lc, vec3(0.15)), 0.35) * l.y * (0.12 + 1.1 * exp(-el * el * 3.5)));
    float rings = 0.0;
    for (int i = 0; i < 4 + uZero_; i++) { float R = 0.86 - 0.17 * float(i); rings += cov((el - R) * rp, 0.55 + 0.25 * l.x) * (0.5 - 0.1 * float(i)); }
    k += lc * uLace * rings * (0.10 + 0.8 * l.x + 0.5 * l.y);
    k += mix(dc, lc, 0.5) * uLace * cov((el - 1.0) * rp + 1.0, 1.0 + min(1.6, rp * 0.006)) * (0.16 + 0.45 * lamp + 1.0 * l.x + 0.6 * l.y);
    float spec = exp(-dot(es - vec2(-0.40, 0.52), es - vec2(-0.40, 0.52)) * 90.0);
    k += mix(uD, vec3(1.0), 0.3) * spec * 0.16;
    float seen = smoothstep(0.8, 3.0, rp);
    vec3 far = dc * 0.10 + lc * (0.22 * l.x + 0.2 * l.y);
    col = mix(uBg, mix(far, mix(uBg, k, in0), seen), 1.0 - smoothstep(1.0 - 0.7 * px, 1.0 + 0.7 * px, rr));
  }
  // the frame of the window
  col += deep(uB) * (cov((rr - 1.006) / px, 1.6) * 0.5 + 0.05 * exp(-abs(rr - 1.0) * 14.0) * step(1.0, rr));
  fragColor = vec4(col, 1.0);
}`;

// Where c walks: just outside the coast of the Mandelbrot set, from the sea horses' elephants round the crown and back.
const COAST = [0.3715,0.5248,0.393,0.5598,0.405,0.5904,0.4031,0.6146,0.3827,0.6394,0.3742,0.6735,0.3591,0.6892,0.3455,0.6659,0.3185,0.6309,0.2733,0.6213,0.2298,0.6127,0.187,0.6286,0.156,0.6654,0.1218,0.6787,0.0755,0.6776,0.0333,0.7017,0.0213,0.7478,0.0275,0.7959,0.0294,0.8354,0.0135,0.8593,-0.0245,0.8705,-0.0526,0.907,-0.0529,0.9505,-0.0247,0.985,-0.0115,1.0111,-0.0238,1.0163,-0.0568,0.9997,-0.0986,0.9987,-0.1304,1.0269,-0.153,1.0605,-0.1635,1.0921,-0.1833,1.1041,-0.2074,1.1101,-0.1989,1.092,-0.1837,1.0525,-0.1707,1.0154,-0.1498,0.9738,-0.157,0.9282,-0.1909,0.8932,-0.232,0.8792,-0.2683,0.8643,-0.2877,0.8408,-0.2772,0.8025,-0.276,0.7536,-0.2913,0.7065,-0.332,0.6842,-0.3798,0.6786,-0.4199,0.657,-0.4661,0.651,-0.5045,0.678,-0.5351,0.6902,-0.5749,0.6833,-0.6113,0.6826,-0.6197,0.6616,-0.6144,0.6218,-0.6028,0.5773,-0.6061,0.5303,-0.6435,0.5024,-0.6849,0.4816,-0.7022,0.4482,-0.7085,0.3998,-0.7303,0.354,-0.749,0.3099,-0.7815,0.2745,-0.8151,0.2625];
function coast(t: number): [number, number] {
  const n = COAST.length / 2, x = Math.min(0.9999, Math.max(0, t)) * (n - 1), i = Math.floor(x), f = x - i;
  const at = (k: number, o: number) => COAST[Math.min(n - 1, Math.max(0, k)) * 2 + o];
  const cr = (o: number) => { const a = at(i - 1, o), b = at(i, o), c = at(i + 1, o), d = at(i + 2, o); return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); };
  return [cr(0), cr(1)];
}

// 2x2 complex matrices as 8 numbers, for the flow of the rose window
type M = number[];
const mulM = (x: M, y: M): M => {
  const c = (i: number, j: number): [number, number] => {
    let r = 0, m = 0;
    for (let k = 0; k < 2; k++) { const a = (i * 2 + k) * 2, b = (k * 2 + j) * 2; r += x[a] * y[b] - x[a + 1] * y[b + 1]; m += x[a] * y[b + 1] + x[a + 1] * y[b]; }
    return [r, m];
  };
  return [...c(0, 0), ...c(0, 1), ...c(1, 0), ...c(1, 1)];
};
const conjM = (x: M): M => x.map((v, i) => (i % 2 ? -v : v));
const mirror = (a: number): M => { const x = 2 * Math.cos(a), y = 2 * Math.sin(a), k = 1 / Math.sqrt(3); return [x * k, y * k, -k, 0, k, 0, -x * k, y * k]; };
/** Walking along this one line through the window brings back the same picture after every step of 1. */
const WALK = (() => {
  const a = [0, 1, 2].map((k) => mirror(Math.PI / 6 + (k * 2 * Math.PI) / 3));
  const odd = mulM(mulM(a[0], conjM(a[1])), a[2]), g = mulM(odd, conjM(odd));
  // normalize: determinant 1, positive trace
  const dr = g[0] * g[6] - g[1] * g[7] - (g[2] * g[4] - g[3] * g[5]), di = g[0] * g[7] + g[1] * g[6] - (g[2] * g[5] + g[3] * g[4]);
  const m = Math.hypot(dr, di), an = Math.atan2(di, dr) / 2, c = Math.cos(an) / Math.sqrt(m), s = -Math.sin(an) / Math.sqrt(m);
  let n = g.map((_, i) => { const r = g[i - (i % 2)], q = g[i - (i % 2) + 1]; return i % 2 ? r * s + q * c : r * c - q * s; });
  if (n[0] + n[6] < 0) n = n.map((v) => -v);
  const ch = Math.max(1.0001, (n[0] + n[6]) / 2), d = Math.acosh(ch), sh = Math.sinh(d);
  return { d, N: n.map((v, i) => (v - (i === 0 || i === 6 ? ch : 0)) / sh) };
})();

const FORMS = ['Jewel', 'Lace', 'Echo', 'Spiral', 'Rose window'];

class Julia implements ArtworkInstance {
  private p: Program; private pc: Program;
  private hear = new Hear(0.35, 0.6); private trail: Trail;
  private L = new Float32Array(LEVELS * 2); private W = new Float32Array(LEVELS); private W2 = new Float32Array(LEVELS);
  private w = 1; private h = 1;
  private pos = 0;             // how far c has walked
  private turn = 0; private zoomS = 1e-3; private zoomR = 0; private flow = 0; private breath = 0;
  constructor(private ctx: ArtContext, private pal: Palette) {
    this.p = ctx.program('julia.look', LOOK); this.pc = ctx.program('julia.circles', CIRCLES); this.trail = new Trail(ctx.gl);
  }
  resize(w: number, h: number) { this.w = w; this.h = h; }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const H = this.hear, P = f.params, gl = this.ctx.gl, rest = f.rest ?? 0; H.update(f); this.trail.push(H, f.dt);
    const form = Math.round(P.form), pace = (0.35 + 1.1 * H.energy) * (1 - 0.5 * rest) * f.dt, speed = 0.15 + 1.7 * P.change;
    this.pos += pace * speed * 0.0011; this.turn += pace * 0.012; this.breath += f.dt;
    const spread = 4.5 + 8 * P.depth;
    // struck notes light their level, and the light runs on inward
    const go = 8 * f.dt, die = Math.exp(-f.dt / 0.75), W = this.W, N = this.W2;
    for (let i = 0; i < LEVELS; i++) {
      const x = Math.max(0, i - go), j = Math.floor(x), t = x - j, pi = 1 - Math.exp(-i / spread), h = H.hitAt(pi);
      const v = (W[j] * (1 - t) + W[Math.min(LEVELS - 1, j + 1)] * t) * die;
      N[i] = Math.max(v, Math.max(0, h - 0.35) * 1.4);
      // at rest a slow light keeps wandering inward
      const calm = rest * 0.26 * Math.pow(0.5 + 0.5 * Math.sin(i * 0.55 - this.breath * 0.5), 3);
      this.L[i * 2] = Math.pow(H.at(pi), 1.8) + calm; this.L[i * 2 + 1] = N[i];
    }
    this.W = N; this.W2 = W;
    const port = this.w < this.h, small = Math.min(this.w, this.h), c = this.pal.colors.map(lin);
    const common = (p: Program, rot: number, s: number, level0: number) => {
      p.use().f('uRes', this.w, this.h).f('uView', Math.cos(rot) * s, Math.sin(rot) * s, 0, 2 / small).f('uLevel0', level0).f('uLevels', spread)
        .f('uFill', 0.4 + 1.6 * P.fill).f('uLace', 0.35 + 1.3 * P.thread)
        .v3('uBg', c[0]).v3('uA', c[1]).v3('uB', c[2]).v3('uD', c[3]).v3('uE', c[4]);
      gl.uniform2fv(p.loc('uL[0]'), this.L);
      return p;
    };
    const turn = (P.turn * Math.PI) / 180, zoom = P.zoom * (f.orbit.zoom ?? 1);
    if (form === 4) {
      this.flow = (this.flow + pace * speed * 0.022) % 1;
      const d = (this.flow - 0.5) * WALK.d, ch = Math.cosh(d), sh = Math.sinh(d), m = WALK.N.map((v, i) => v * sh + (i === 0 || i === 6 ? ch : 0));
      common(this.pc, turn + this.turn * 0.6, 1.06 / zoom, 0).f('uM0', m[0], m[1], m[2], m[3]).f('uM1', m[4], m[5], m[6], m[7]);
      blit(gl, out);
      return;
    }
    let cx: number, cy: number, fx: number, fy: number, s: number, rot: number, level0 = 1, off = 1;
    // back and forth along the coast, easing at the ends
    const place = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);
    const start = Math.acos(1 - 2 * Math.min(1, Math.max(0, P.shape))) / Math.PI;
    if (form === 3) {
      // the spiral's own turn per level, chosen directly: from six slow arms to two
      const ang = Math.PI * (0.36 + 0.5 * place(start + this.pos * 2.5)), mag = 1.17, lx = mag * Math.cos(ang), ly = mag * Math.sin(ang);
      cx = lx / 2 - (lx * lx - ly * ly) / 4; cy = ly / 2 - (lx * ly) / 2; fx = lx / 2; fy = ly / 2; off = 0;
      this.zoomS *= Math.exp(-pace * speed * 0.16);
      // one level deeper looks the same, so the dive never ends
      while (this.zoomS < 1e-3) { this.zoomS *= mag; this.zoomR += ang; }
      s = this.zoomS * 14; rot = this.zoomR + this.turn; level0 = Math.log(0.55 / s) / Math.log(mag) + 1;
      s /= zoom;
    } else {
      [cx, cy] = coast(place(start + this.pos));
      const a = 1 - 4 * cx, b = -4 * cy, m = Math.hypot(a, b), sr = Math.sqrt((m + a) / 2), si = (b < 0 ? -1 : 1) * Math.sqrt((m - a) / 2);
      fx = (1 - sr) / 2; fy = -si / 2; s = 1.18 / zoom;
      // lie along the long side: the two spirals sit at the fixed point and its mirror
      rot = Math.atan2(fy, fx) + Math.PI + 0.32 * Math.sin(this.turn * 2.1);
    }
    rot += turn + (port ? Math.PI / 2 : 0);
    const pearl = form === 1 || form === 2 ? 0 : 0.05 + 0.24 * P.pearls;
    common(this.p, rot, s, level0).f('uFix', fx, fy).f('uLam', 2 * fx, 2 * fy).f('uOff', fx * off, fy * off).i('uIter', form === 3 ? 110 : 80)
      .f('uPearl', pearl).f('uForm', form === 1 ? 1 : form === 2 ? 2 : 0).f('uStep', 0.26)
      .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
    blit(gl, out);
  }
  dispose() { this.trail.dispose(); }
}

const is = (...k: number[]) => (p: Record<string, number>) => k.includes(Math.round(p.form));
export const julia: ArtworkDef = {
  id: 'julia', name: 'Fractal', collection: 'Flow',
  blurb: 'A Julia set drawn in pearls and fine thread, slowly unfolding. Bass lights the big outer pieces and highs the finest lace; a struck note sends light inward along the arms.',
  palettes, roles: ['Background', 'Outer (bass)', 'Middle', 'Inner (highs)', 'Struck'], tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'What is drawn', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'shape', label: 'Shape', hint: 'Which of the endless shapes you see. It keeps changing slowly from there', min: 0, max: 1, step: 0.001, default: 0.68, when: is(0, 1, 2, 3) },
    { id: 'change', label: 'Change', hint: 'How fast the shape unfolds', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'pearls', label: 'Pearls', hint: 'Size of the pearls', min: 0, max: 1, step: 0.01, default: 0.5, when: is(0, 3) },
    { id: 'thread', label: 'Thread', hint: 'How bright the fine lines are drawn', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'fill', label: 'Enamel', hint: 'How much color lies between the lines', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'depth', label: 'Depth', hint: 'How deep into the lace the high notes reach', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or farther away', min: 0.75, max: 2.2, step: 0.01, default: 1, group: 'camera' },
    { id: 'turn', label: 'Turn', hint: 'Turns the picture', min: -180, max: 180, step: 1, default: 0, group: 'camera', format: (v) => Math.round(v) + '°' },
  ],
  finish: { grain: 0.035, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1.05 },
  create: (ctx) => new Julia(ctx, palettes[0]),
  variants: [
    { name: 'Jewel', params: { form: 0, shape: 0.68 }, palette: 'lacquer' },
    { name: 'Spiral', params: { form: 3, shape: 0.4, pearls: 0.5 }, palette: 'peacock' },
    { name: 'Lace', params: { form: 1, shape: 0.5, fill: 0.15, thread: 0.7 }, palette: 'ivory' },
    { name: 'Rose window', params: { form: 4 }, palette: 'garnet' },
    { name: 'Echo', params: { form: 2, shape: 0.9 }, palette: 'amethyst' },
    { name: 'Coral', params: { form: 0, shape: 0.35, pearls: 0.16, zoom: 1.15 }, palette: 'moonstone' },
  ],
};
