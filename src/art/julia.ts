// Fractal: Julia sets inlaid with marble. Inside the set every point falls toward an eye. How it falls
// (which way around, and how far along) is smooth everywhere, so it can carry a pattern of winding arms
// that repeats in every chamber, smaller and smaller, without a seam. Pitch runs once around each eye;
// a struck note lights its arm and sinks into all eyes at once. Outside, bass travels away in dark rings.

import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';

const palettes: Palette[] = [
  // background, outer (bass), middle (melody), inner (highs), struck
  { id: 'lacquer', name: 'Lacquer', colors: ['#0d0608', '#a01c2c', '#f07a34', '#ffc07a', '#ffe9c8'], dark: true },
  { id: 'peacock', name: 'Peacock', colors: ['#04090e', '#0d5c8c', '#17b8a0', '#bff5cf', '#e6fff2'], dark: true },
  { id: 'amethyst', name: 'Amethyst', colors: ['#08060f', '#4a2f9e', '#b45fd0', '#ffc2d6', '#ffe3c4'], dark: true },
  { id: 'ivory', name: 'Ivory', colors: ['#0b0a09', '#7d5a3a', '#cfa36c', '#f7e8cf', '#fff6e4'], dark: true },
  { id: 'moonstone', name: 'Moonstone', colors: ['#04070e', '#1c469c', '#4fa2e2', '#d3e9ff', '#ffffff'], dark: true },
  { id: 'garnet', name: 'Garnet and jade', colors: ['#080a08', '#8f2036', '#2f9c74', '#f4c088', '#ffd6a8'], dark: true },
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
vec3 deep(vec3 c) { float m = max(max(c.r, max(c.g, c.b)), 0.05); vec3 k = c / m; return c * k * sqrt(k); }
vec3 ramp(float x) { return x < 0.5 ? mix(uA, uB, smoothstep(0.0, 0.5, x)) : mix(uB, uD, 0.6 * smoothstep(0.5, 1.0, x)); }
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
  vec3 glow = c * inner * l.x * 0.9 + mix(c, uE, 0.12 + 0.55 * h * h * h) * (0.25 + 0.75 * h * h) * l.y * 1.5;
  return body + glow + mix(uD, vec3(1.0), 0.4) * spec * 0.45;
}
`;
// The set itself: winding arms inside, velvet outside.
const LOOK = HEAD + TRAIL_GLSL + `
uniform vec2 uFix, uLam, uOff;   // where the view hangs, twice that, start offset
uniform vec2 uW0, uBend;             // the point everything inside falls toward, and how its neighborhood bends
uniform vec4 uK;                     // log|lambda| (negative), its angle, trap radius, |K| at the crossing 0
uniform int uIter;
uniform float uPer, uFill, uLace, uRelief, uArms, uTwist, uSpin, uOut;
uniform vec2 uCalm;                  // rest, and a slow clock for the light that keeps wandering then
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) * uView.w;
  vec2 w = cm(p, uView.xy) - uOff;      // measured from a fixed point, so a deep zoom keeps its precision
  float sc = length(uView.xy), px = uView.w * sc;
  vec2 back = vec2(uView.x, -uView.y) / sc;
  vec2 z = uFix + w, dz = vec2(1.0, 0.0), u = z - uW0;
  float n = 0.0, r2 = dot(z, z), t2 = uK.z * uK.z;
  for (int i = 0; i < uIter + uZero_; i++) {
    float u2 = dot(u, u);
    if (r2 > 1e5 || u2 < t2) break;
    dz = 2.0 * cm(z, dz);
    w = cm(w, w + uLam);
    z = uFix + w; r2 = dot(z, z); u = z - uW0;
    n += 1.0;
  }
  vec3 thread = mix(uD, uE, 0.3), col;
  if (r2 > 1e5) {
    float lr = 0.5 * log(r2), nu = n - log2(lr), sl = length(dz) / (sqrt(r2) * lr * 0.6931);  // level, and levels per unit
    vec2 e = cm(cm(z, vec2(dz.x, -dz.y)), back); e /= max(length(e), 1e-20);    // away from the set, on screen
    float d = 1.0 / (sl * px);                  // pixels to the set
    float G = exp2(-(nu - uOut)), ago = 2.4 * pow(G, 0.6), lb = 0.0;
    for (int i = 0; i < 5 + uZero_; i++) lb += trail(0.02 + 0.05 * float(i), max(0.0, ago + 0.04 * (float(i) - 2.0))).y * 0.2;
    vec3 lit = mix(uB, uA, smoothstep(0.0, 0.9, G)) * lb * lb * lb * 0.42 * exp(-G * 1.4);
    vec3 N = normalize(vec3(e * min(sl * 0.012 * uRelief * sc, 3.0), 1.0));
    float dif = max(0.0, dot(N, SUN));
    col = uBg + deep(uA) * uFill * (0.03 * exp(-G * 2.0) + 0.07 * exp(-G * 8.0)) * (0.5 + 0.9 * dif) + lit * (0.55 + 0.7 * dif);
    // the outline: a thin thread, and a breath of light around it
    float line = 1.0 - smoothstep(0.4, 1.7, d);
    col = mix(col, deep(uB) * 0.16 + thread * 0.02 + thread * 0.4 * min(lb, 1.0), line * uLace);
  } else {
    vec2 bu = cm(uBend, u), K = u + cm(bu, u), dK = cm(dz, vec2(1.0, 0.0) + 2.0 * bu);
    float lk = max(length(K), 1e-12), la = -uK.x, turns = n / uPer, gk = length(dK) / lk;
    float lr = log(lk / uK.w) + turns * la, s = min(1.0, exp(lr) * 1.6);   // how far from the eye: 0 at the crossing, falling inward
    vec2 e = cm(cm(K, vec2(dK.x, -dK.y)), back); e /= max(length(e), 1e-20);   // away from the eye, on screen
    float d = 1.4 * la / max(s * s * gk * px, 1e-6);                          // about how many pixels to the outline
    float a = atan(K.y, K.x) - turns * uK.y + uTwist * lr;
    float q = 0.5 - 0.5 * cos(a + uSpin), far = abs(lr), ago = far * 0.8;
    vec2 l = vec2(0.0);
    for (int i = 0; i < 5 + uZero_; i++) { float o = (float(i) - 2.0) / 4.0; l += trail(q + o * 0.06, max(0.0, ago + 0.26 * o)); }
    l = vec2(l.x * 0.2, l.y * l.y * 0.06) * exp(-far * 0.3);
    float cw0 = 0.5 + 0.5 * cos(a + far * 1.3 - uCalm.y * 0.5); l.x += uCalm.x * 0.20 * cw0 * cw0 * cw0 * exp(-far * 0.25);
    vec3 c = ramp(q), dc = deep(c);
    // the arms, cut round; they melt into one tone where they get too fine to draw
    float vis = 1.0 - smoothstep(0.35, 1.4, uArms * length(vec2(1.0, uTwist)) * gk * px), sw = sin(uArms * a), cw = cos(uArms * a);
    vec2 et = vec2(-e.y, e.x) + uTwist * e; et /= length(et);
    vec3 N = normalize(vec3(et * sw * 1.5 * uRelief * vis, 1.0));
    dc *= 1.0 + 0.7 * cw * vis; c *= 1.0 + 0.45 * cw * vis;
    float dif = max(0.0, dot(N, SUN)), spec = pow(max(0.0, dot(N, normalize(SUN + vec3(0.0, 0.0, 1.0)))), 24.0);
    float under = max(0.0, dot(N.xy, vec2(0.61, -0.79)));      // light gathers on the side away from the lamp, as in amber
    // deep in the eyes, and toward the outline, the stone gets darker
    float shade = (0.35 + 0.65 * smoothstep(-3.0, -0.3, lr)) * mix(0.2, 1.0, smoothstep(1.5, 30.0, d));
    col = uBg * 0.6 + (dc * uFill * (0.015 + 0.10 * dif * dif + 0.16 * under * under) + mix(uD, vec3(1.0), 0.3) * spec * 0.09 * vis) * shade
      + c * l.x * (0.35 + 0.35 * under) + mix(c, uE, 0.4) * l.y * (0.7 + 0.5 * dif);
    float line = 1.0 - smoothstep(0.4, 1.7, d);
    if (n >= float(uIter) - 0.5) line = 1.0;
    col = mix(col, deep(uB) * 0.16 + thread * 0.02 + mix(c, thread, 0.5) * 0.4 * min(l.x * 0.4 + l.y, 1.0), line * uLace);
  }
  fragColor = vec4(col, 1.0);
}`;

// A rose window of circles that all touch (an Apollonian gasket). Each point is folded by mirror
// circles into the middle; undoing the folds gives the exact circle it belongs to. Size is pitch.
const CIRCLES = HEAD + `
uniform vec4 uM0, uM1;    // the slow flow through the window: (a, b), (c, d) of a Moebius map
uniform float uFill, uLace, uArms, uTwist, uSpin;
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
    // size is pitch, and where it hangs in the window shifts it a little, so equal circles sing apart
    n = max(0.0, n * 1.25 + 1.6 * (0.5 + 0.5 * sin(atan(cen.y, cen.x))) * smoothstep(0.1, 0.5, length(cen)) - 0.8);
    vec2 l = light(n) * (1.0 - 0.45 * smoothstep(0.35, 0.9, rad));   // the largest circles shine more softly
    vec3 c = ramp(pitch(n)), dc = deep(c), lc = mix(dc, c, clamp(0.25 + l.x + l.y, 0.0, 1.0));
    float in0 = 1.0 - smoothstep(-0.7, 0.7, (el - 1.0) * rp);
    vec2 es = cm(e, back);
    // each circle is a small glass bowl: a gold rim, rings inside it, light at the bottom
    float h = sqrt(max(0.0, 1.0 - min(el * el, 1.0)));
    float lamp = 0.5 + 0.5 * dot(es, SUN.xy) / max(el, 1e-3) / 0.784;
    // a rosette wound into every circle
    float le = log(max(el, 1e-3)), ar = uArms * (atan(es.y, es.x) + uTwist * le + uSpin * 6.0 / (0.4 + rad));
    float vis = (1.0 - smoothstep(0.35, 1.4, uArms * (1.0 + uTwist) / max(rp * el, 1e-3))) * smoothstep(0.0, 0.25, el) * smoothstep(1.0, 0.85, el), cw = cos(ar) * vis;
    vec2 et = cm(vec2(uTwist, 1.0), es) / max(el * length(vec2(1.0, uTwist)), 1e-3);
    vec3 N = normalize(vec3(es * 0.9 + et * sin(ar) * vis * 0.9, 0.25 + h));
    float dif = max(0.0, dot(N, SUN)), under = max(0.0, dot(N.xy, vec2(0.61, -0.79)));
    dc *= 1.0 + 0.5 * cw; lc *= 1.0 + 0.35 * cw;
    vec3 k = dc * uFill * (0.02 + 0.10 * dif * dif + 0.20 * under * under) + mix(uD, vec3(1.0), 0.3) * pow(max(0.0, dot(N, normalize(SUN + vec3(0.0, 0.0, 1.0)))), 40.0) * 0.07;
    k += lc * l.x * 0.75 * (0.05 + 0.45 * h * h * h + 0.3 * under) + mix(lc, uE, 0.35) * l.y * (0.05 + 0.7 * h * h * h + 0.4 * dif * h);
    k += lc * uLace * cov((el - 0.90) * rp, 0.55) * (0.06 + 0.5 * l.x + 0.4 * l.y);
    k += mix(dc, lc, 0.5) * uLace * cov((el - 1.0) * rp + 1.0, 1.0 + min(1.6, rp * 0.006)) * (0.16 + 0.45 * lamp + 1.0 * l.x + 0.6 * l.y);
    float seen = smoothstep(0.8, 3.0, rp);
    vec3 far = dc * 0.10 + lc * (0.22 * l.x + 0.2 * l.y);
    col = mix(uBg, mix(far, mix(uBg, k, in0), seen), 1.0 - smoothstep(1.0 - 0.7 * px, 1.0 + 0.7 * px, rr));
  }
  // the frame of the window
  col += deep(uB) * (cov((rr - 1.006) / px, 1.6) * 0.5 + 0.02 * exp(-abs(rr - 1.0) * 14.0) * step(1.0, rr));
  fragColor = vec4(col, 1.0);
}`;

// Where c lives: inside one bud of the Mandelbrot set, circling its heart. `per` is how many chambers meet
// at each joint, (x, y) the heart, `r` how far from it c circles (1 = the edge, where everything unravels).
interface Bud { per: number; x: number; y: number; r: number; size: number }
const BUDS: Bud[] = [
  { per: 3, x: -0.1226, y: 0.7449, r: 0.6, size: 1 },
  { per: 1, x: 0, y: 0, r: 0.9, size: 1.2 },
];
/** Finds the c whose cycle has the given pull (lambda), starting from the last answer. */
class Heart {
  zx = 0; zy = 0; cx: number; cy: number; bx = 0; by = 0; lx = 0; ly = 0;
  constructor(public bud: Bud, arg: number) {
    this.cx = bud.x; this.cy = bud.y;
    for (let i = 1; i <= 40; i++) this.go((bud.r * i) / 40, arg);
  }
  go(mag: number, arg: number) {
    const lx = mag * Math.cos(arg), ly = mag * Math.sin(arg);
    for (let it = 0; it < 4; it++) {
      let zx = this.zx, zy = this.zy, ax = 1, ay = 0, ux = 0, uy = 0, azx = 0, azy = 0, acx = 0, acy = 0; // z, dz/dz, dz/dc, and the slopes of dz/dz
      for (let k = 0; k < this.bud.per; k++) {
        const nzx = 2 * (ax * ax - ay * ay + zx * azx - zy * azy), nzy = 2 * (2 * ax * ay + zx * azy + zy * azx);
        const ncx = 2 * (ux * ax - uy * ay + zx * acx - zy * acy), ncy = 2 * (ux * ay + uy * ax + zx * acy + zy * acx);
        const nax = 2 * (zx * ax - zy * ay), nay = 2 * (zx * ay + zy * ax), nux = 2 * (zx * ux - zy * uy) + 1, nuy = 2 * (zx * uy + zy * ux);
        const x = zx * zx - zy * zy + this.cx, y = 2 * zx * zy + this.cy;
        zx = x; zy = y; ax = nax; ay = nay; ux = nux; uy = nuy; azx = nzx; azy = nzy; acx = ncx; acy = ncy;
      }
      this.bx = azx / 2; this.by = azy / 2; this.lx = ax; this.ly = ay;
      // solve [a-1, u; az, ac] (dz, dc) = -(z' - z, a - lambda)
      const ex = zx - this.zx, ey = zy - this.zy, fx = ax - lx, fy = ay - ly, px = ax - 1;
      const dx = px * acx - ay * acy - (ux * azx - uy * azy), dy = px * acy + ay * acx - (ux * azy + uy * azx), dd = dx * dx + dy * dy;
      if (dd < 1e-18) return;
      const zxn = -(ex * acx - ey * acy) + (ux * fx - uy * fy), zyn = -(ex * acy + ey * acx) + (ux * fy + uy * fx);
      const cxn = -(px * fx - ay * fy) + (azx * ex - azy * ey), cyn = -(px * fy + ay * fx) + (azx * ey + azy * ex);
      this.zx += (zxn * dx + zyn * dy) / dd; this.zy += (zyn * dx - zxn * dy) / dd;
      this.cx += (cxn * dx + cyn * dy) / dd; this.cy += (cyn * dx - cxn * dy) / dd;
    }
  }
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

const FORMS = ['Spiral', 'Whirlpools', 'Rose window'];

class Julia implements ArtworkInstance {
  private p: Program; private pc: Program;
  private hear = new Hear(0.35, 0.6); private trail: Trail;
  private L = new Float32Array(LEVELS * 2); private W = new Float32Array(LEVELS); private W2 = new Float32Array(LEVELS);
  private w = 1; private h = 1;
  private heart: Heart | null = null; private which = -1; private arg = 0;
  private turn = 0; private zoomS = 1e-3; private zoomR = 0; private flow = 0; private breath = 0;
  constructor(private ctx: ArtContext, private pal: Palette) {
    this.p = ctx.program('julia.look', LOOK); this.pc = ctx.program('julia.circles', CIRCLES);
    this.trail = new Trail(ctx.gl);
  }
  resize(w: number, h: number) { this.w = w; this.h = h; }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const H = this.hear, P = f.params, gl = this.ctx.gl, rest = f.rest ?? 0; H.update(f); this.trail.push(H, f.realDt);
    const form = Math.round(P.form), pace = (0.45 + 0.9 * H.energy) * (1 - 0.4 * rest) * f.dt, speed = 0.15 + 1.7 * P.change;
    this.arg += pace * speed * 0.018; this.turn += pace * 0.012; this.breath += f.dt;
    const spread = 3 + 7 * P.depth;
    // struck notes light their level, and the light runs on inward
    const go = 6 * f.dt, die = Math.exp(-f.dt / 0.8), W = this.W, N = this.W2;
    // measured against everything else that is sounding, so a full band lights its peaks and not the whole picture
    let mh = 0, ms = 0;
    for (let k = 0; k < 64; k++) { mh += H.hit[k] / 64; ms += H.spec[k] / 64; }
    const up = 1 - Math.exp(-f.realDt / 0.055), gs = 1 / (1 + 2.2 * Math.max(0, ms - 0.18));
    for (let i = 0; i < LEVELS; i++) {
      const x = Math.max(0, i - go), j = Math.floor(x), t = x - j, pi = 1 - Math.exp(-i / spread), h = H.hitAt(pi);
      const v = (W[j] * (1 - t) + W[Math.min(LEVELS - 1, j + 1)] * t) * die;
      const hit = Math.min(1, Math.max(0, h - 0.24 - 0.75 * mh) * 2.1);
      N[i] = hit > v ? v + (hit - v) * up : v;
      // at rest a slow light keeps wandering inward
      const calm = rest * 0.3 * Math.pow(0.5 + 0.5 * Math.sin(i * 0.55 - this.breath * 0.5), 3);
      this.L[i * 2] = Math.pow(Math.max(0, H.at(pi) - 0.35 * ms), 1.7) * 1.35 * gs + calm; this.L[i * 2 + 1] = N[i];
    }
    this.W = N; this.W2 = W;
    const port = this.w < this.h, small = Math.min(this.w, this.h), c = this.pal.colors.map(lin);
    const common = (p: Program, rot: number, s: number, level0: number) => {
      p.use().f('uRes', this.w, this.h).f('uView', Math.cos(rot) * s, Math.sin(rot) * s, 0, 2 / small).f('uLevel0', level0).f('uLevels', spread)
        .f('uFill', 0.4 + 1.6 * P.fill).f('uLace', form === 2 ? 0.35 + 1.3 * P.thread : 0.25 + 0.75 * P.thread)
        .v3('uBg', c[0]).v3('uA', c[1]).v3('uB', c[2]).v3('uD', c[3]).v3('uE', c[4]);
      gl.uniform2fv(p.loc('uL[0]'), this.L);
      return p;
    };
    const turn = (P.turn * Math.PI) / 180, zoom = P.zoom * (f.orbit.zoom ?? 1);
    if (form === 2) {
      this.flow = (this.flow + pace * speed * 0.022) % 1;
      const d = (this.flow - 0.5) * WALK.d, ch = Math.cosh(d), sh = Math.sinh(d), m = WALK.N.map((v, i) => v * sh + (i === 0 || i === 6 ? ch : 0));
      common(this.pc, turn + this.turn * 0.6, 1.06 / Math.sqrt(zoom), 0).f('uM0', m[0], m[1], m[2], m[3]).f('uM1', m[4], m[5], m[6], m[7])
        .f('uArms', Math.round(P.arms)).f('uTwist', P.twist).f('uSpin', this.breath * 0.02);
      blit(gl, out);
      return;
    }
    const bud = BUDS[form], dive = form === 0, arg = Math.PI - 2.15 * Math.cos(this.arg + P.shape * Math.PI); // there and back, easing at both ends, never near the plain round shapes
    if (this.which !== form) { this.which = form; this.heart = new Heart(bud, arg); }
    const Q = this.heart!; Q.go(bud.r, arg);
    const la = Math.log(bud.r), lx = Q.lx, ly = Q.ly;
    // second order of the fall: b / (lambda - lambda²)
    const qx = lx - (lx * lx - ly * ly), qy = ly - 2 * lx * ly, qq = qx * qx + qy * qy, bx = (Q.bx * qx + Q.by * qy) / qq, by = (Q.by * qx - Q.bx * qy) / qq;
    // the two fixed points; the outer one is where the ends of the figure lie, the inner one where the chambers meet
    const a = 1 - 4 * Q.cx, b = -4 * Q.cy, m = Math.hypot(a, b), sr = Math.sqrt((m + a) / 2), si = (b < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (m - a) / 2));
    const inner: [number, number] = [(1 - sr) / 2, -si / 2], outer: [number, number] = [(1 + sr) / 2, si / 2];
    let s = bud.size / zoom, rot: number, level0 = 0, off = 1;
    if (dive) {
      const mag = 2 * Math.hypot(...inner), ang = Math.atan2(inner[1], inner[0]);
      off = 0; this.zoomS *= Math.exp(-pace * speed * 0.10);
      // one level deeper looks the same, so the dive never ends
      while (this.zoomS < 1e-3) { this.zoomS *= mag; this.zoomR += ang; }
      s = this.zoomS * 14; rot = this.zoomR + this.turn; level0 = Math.log(0.55 / s) / Math.log(mag); s /= zoom;
    } else rot = Math.atan2(outer[1], outer[0]) + 0.12 * Math.sin(this.turn * 2.1);
    rot += turn + (port && !dive ? Math.PI / 2 : 0);
    // K at the crossing 0, where two eyes share their pull
    const w0 = Math.hypot(Q.zx, Q.zy), eps = 0.07 * w0;
    let zx = 0, zy = 0, n = 0; while (n < 400 && Math.hypot(zx - Q.zx, zy - Q.zy) > eps) { const t = zx * zx - zy * zy + Q.cx; zy = 2 * zx * zy + Q.cy; zx = t; n++; }
    const ux = zx - Q.zx, uy = zy - Q.zy, kx = 1 + bx * ux - by * uy, ky = bx * uy + by * ux, cross = Math.hypot(ux, uy) * Math.hypot(kx, ky) * Math.exp(-la * n / bud.per);
    const o = dive ? inner : outer;
    common(this.p, rot, s, level0).f('uFix', o[0], o[1]).f('uLam', 2 * o[0], 2 * o[1]).f('uOff', o[0] * off, o[1] * off)
      .f('uW0', Q.zx, Q.zy).f('uBend', bx, by).f('uK', la, Math.atan2(ly, lx), eps, cross).f('uPer', bud.per).i('uIter', dive ? 170 : 180)
      .f('uRelief', 0.2 + 1.6 * P.relief).f('uArms', Math.round(P.arms)).f('uTwist', P.twist).f('uSpin', this.breath * 0.03).f('uOut', dive ? level0 + 3 : 0)
      .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).f('uCalm', rest, this.breath);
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
    { id: 'form', label: 'Form', hint: 'What is drawn', min: 0, max: 2, step: 1, default: 1, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'shape', label: 'Shape', hint: 'Which of the endless shapes you see. It keeps changing slowly from there', min: 0, max: 1, step: 0.001, default: 0.38, when: is(0, 1) },
    { id: 'change', label: 'Change', hint: 'How fast the shape unfolds', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'relief', label: 'Relief', hint: 'How deep the arms are cut', min: 0, max: 1, step: 0.01, default: 0.5, when: is(0, 1) },
    { id: 'arms', label: 'Arms', hint: 'How many arms wind into each eye', min: 2, max: 14, step: 1, default: 8 },
    { id: 'twist', label: 'Twist', hint: 'How tightly the arms wind: straight petals at one end, long spirals at the other', min: 0, max: 4, step: 0.01, default: 2.2 },
    { id: 'thread', label: 'Thread', hint: 'How bright the fine outlines are', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'fill', label: 'Color', hint: 'How much color the stones keep while they are silent', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'depth', label: 'Depth', hint: 'How deep into the small stones the high notes reach', min: 0, max: 1, step: 0.01, default: 0.45, when: is(2) },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or farther away', min: 0.75, max: 3, step: 0.01, default: 1, group: 'camera' },
    { id: 'turn', label: 'Turn', hint: 'Turns the picture', min: -180, max: 180, step: 1, default: 0, group: 'camera', format: (v) => Math.round(v) + '°' },
  ],
  finish: { grain: 0.035, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1.05 },
  create: (ctx) => new Julia(ctx, palettes[0]),
  variants: [
    { name: 'Whirlpools', params: { form: 1, shape: 0.39 }, palette: 'amethyst' },
    { name: 'Spiral', params: { form: 0, shape: 0.4, arms: 5, twist: 1.2 }, palette: 'peacock' },
    { name: 'Rose window', params: { form: 2, arms: 6, twist: 1 }, palette: 'lacquer' },
    { name: 'Marble', params: { form: 1, shape: 0.64, arms: 5, twist: 3.4, zoom: 2.5, relief: 0.7 }, palette: 'moonstone' },
  ],
};
