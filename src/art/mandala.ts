// Mandala — rings of drawn ornament around one heart, bass in the middle and
// treble at the edge. Each ring listens to its own stretch of pitches: it opens
// while they sound, and a struck note lights the few petals that belong to it,
// from the root to the tip. Every kick sends a slow ripple outward through all
// rings. The rings turn against each other. Six constructions: a painted lotus,
// a dahlia that keeps unfolding, thread lace, a stained glass rose window, an
// Islamic rosette, and a mandala of colored sand.
//
// Everything is one draw call: one small quad per ornament, back to front, its
// curves computed per pixel, so every line stays smooth at any size.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Instances, blendOff, blendPremul } from './lib/gfx';
import { SPEC_N, env } from '../audio/features';

// what an ornament is
const LOTUS = 0, ROUND = 1, LANCE = 2, ARCH = 3, BEAD = 4, KITE = 5, HEX = 6, STAR = 7, BAND = 8, ROUNDEL = 9, DISC = 10, PALACE = 11;
// how it is made
const LACQUER = 0, THREAD = 1, GLASS = 2, STRAP = 3, SAND = 4;

const VERT = `#version 300 es
precision highp float;
layout(location=1) in vec4 aA;   // start radius, angle, length, half width
layout(location=2) in vec4 aB;   // motif, light at the root, light at the tip, how open
layout(location=3) in vec4 aC;   // tone, pattern or count, opacity, half angle of its cell
uniform vec4 uView;              // center, aspect, zoom
uniform float uPx;
out vec2 vP;
flat out vec4 vA, vB, vC;
void main() {
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : 0.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  float pad = 0.012 + 2.0 * uPx, m = aB.x;
  vec2 p = vec2(mix(-pad, aA.z + pad, c.x), c.y * (aA.w + pad));
  if (m > ${BAND - 0.5} && m < ${BAND + 0.5}) p = vec2(mix(aA.x * cos(aC.w) - aA.x - 2.0 * uPx, aA.z + 2.0 * uPx, c.x), c.y * ((aA.x + aA.z) * sin(aC.w) + uPx * 2.0));
  if (m > ${DISC - 0.5}) p = vec2(c.x * 2.0 - 1.0, c.y) * (aA.z + pad);
  float a = aA.y;
  vec2 dir = vec2(cos(a), sin(a)), w = dir * (aA.x + p.x) + vec2(-dir.y, dir.x) * p.y;
  if (m > ${DISC - 0.5}) w = dir * p.x + vec2(-dir.y, dir.x) * p.y;
  vP = p; vA = aA; vB = aB; vC = aC;
  vec2 q = uView.xy + w * uView.w;
  gl_Position = vec4(q.x / uView.z * 2.0 - 1.0, q.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec2 vP;\nflat in vec4 vA, vB, vC;') + `
uniform float uPx, uFine, uTime, uLine;
uniform int uStyle;
uniform vec3 uGround, uDeep, uPetal, uGold, uAccent;
const float PI = 3.14159265;
float fill(float d) { return clamp(0.5 + d / uPx, 0.0, 1.0); }
// a line of half width w along d = 0; thinner than a pixel it gets fainter instead of breaking up
float line(float d, float w) { float h = max(w, 0.55 * uPx); return clamp(0.5 + (h - abs(d)) / uPx, 0.0, 1.0) * min(1.0, w / (0.55 * uPx)); }
float outline(float u, float m) {
  u = clamp(u, 0.0, 1.0);
  if (m < 0.5) return pow(max(sin(PI * pow(u, 0.8)), 0.0), mix(0.6, 1.3, smoothstep(0.4, 1.0, u)));                     // lotus: full, drawn out to a point
  if (m < 1.5) return pow(max(sin(PI * pow(u, 1.25)), 0.0), mix(0.75, 0.6, u)) * (0.86 + 0.14 * u);                      // dahlia: rounded
  if (m < 2.5) return pow(max(sin(PI * pow(u, 0.62)), 0.0), 1.15);                                                       // a slim leaf
  float t = max((u - 0.48) / 0.52, 0.0);
  return (1.0 - t * t) * smoothstep(0.0, 0.03, u);                                                                       // a pointed window
}
vec3 stone(vec2 p) { return uDeep * 0.3 + uGround; }
void main() {
  float m = vB.x, L = vA.z, W = vA.w, open = vB.w, tone = vC.x, th = uLine;
  vec2 p = vP;
  float u = p.x / L, d = 0.0, v = 0.0, w = W, lit = mix(vB.y, vB.z, smoothstep(0.05, 1.0, u));
  vec3 col = vec3(0.0), ink = mix(uGold, uAccent, tone * 0.35);
  float a = 0.0, inner = 0.0;
  // light from the upper left, turned into the ornament's own frame
  float an = vA.y; vec2 sun = vec2(cos(an) * -0.5 + sin(an) * 0.8, sin(an) * 0.5 + cos(an) * 0.8);

  if (m > ${BAND - 0.5} && m < ${BAND + 0.5}) {
    // ---- a woven border: one repeat of it, running around the ring
    vec2 c = vec2(vA.x + p.x, p.y);
    float r = length(c), g = atan(c.y, c.x) / vC.w, q = (r - vA.x) / L, half_ = r * vC.w;
    if (abs(g) > 1.0) discard;
    float in_ = fill((0.5 - abs(q - 0.5)) * L), edge = line(q * L - th, th) + line((1.0 - q) * L - th, th);
    lit = vB.y;
    float x = g * half_, y = (q - 0.5) * L, h = L * 0.5 - th * 3.0;
    vec3 floor_ = uStyle == ${GLASS} ? uGround * 0.7 : mix(uGround, uDeep, 0.35);
    float mark = 0.0, body = 0.0;
    if (vC.y < 0.5) { float R = min(h * 0.74, half_ * 0.8), e = R - length(vec2(x, y)); body = fill(e); mark = line(e - th, th); inner = smoothstep(0.0, R, e); }                    // pearls
    else if (vC.y < 1.5) { float e = (sqrt(max(1.0 - g * g, 0.0)) * 1.7 - 0.85) * h - y, e2 = e - h * 0.45; body = fill(e * 0.8); mark = line(e * 0.8, th * 1.2) + 0.7 * line(e2 * 0.8, th * 0.8) + fill(h * 0.16 - length(vec2(x, y + h * 0.35))); inner = 0.5 + 0.5 * q; }  // scallops
    else if (vC.y < 2.5) { float s = g + sin(q * PI - PI * 0.5) * 0.9, k = (abs(fract(s * 0.5) - 0.5) * 2.0) * half_; body = 1.0; mark = line(k, th * 1.3); inner = 0.35 + 0.65 * smoothstep(0.0, 1.0, k / half_); }   // rope
    else { float e = (1.0 - abs(g) - abs(y) / h) * half_ * h / length(vec2(half_, h)); body = fill(e); mark = line(e - th * 1.2, th) + fill(min(h, half_) * 0.2 - length(vec2(x, y))); inner = smoothstep(0.0, 0.6, 1.0 - abs(g) - abs(y) / h); }          // diamonds
    vec3 fillC = mix(uDeep, tone > 0.5 ? uAccent : uPetal, 0.35 + 0.4 * inner) * (0.35 + 0.5 * inner);
    if (uStyle == ${THREAD}) { floor_ = uGround; fillC = uDeep * 0.5; }
    if (uStyle == ${SAND}) fillC = mix(uPetal, uAccent, tone) * 0.8;
    col = mix(floor_, fillC + (ink * 0.75 + uPetal * 0.2) * lit * (0.4 + inner), body);
    col = mix(col, ink * (0.5 + 0.35 * open + 0.7 * lit), min(1.0, mark * (0.55 + 0.45 * uFine)));
    col = mix(col, uStyle == ${GLASS} ? stone(p) * 1.8 : ink * (0.55 + 0.25 * open), min(1.0, edge));
    a = in_ * (uStyle == ${THREAD} ? max(max(mark, edge), body * 0.35) : 1.0);
  } else if (m > ${PALACE - 0.5}) {
    // ---- the palace: nested square walls with a gate on each side
    vec2 q = abs(p); if (q.y > q.x) q = q.yx;           // q.x toward the nearest side
    float gate = q.x - L * 0.86, S = L * 0.78;
    float sq = S - q.x, porch = min(L * 0.92 - q.x, L * 0.2 - q.y), lintel = min(min(L * 1.0 - q.x, q.x - L * 0.89), L * 0.3 - q.y);
    d = max(max(sq, porch), lintel);
    float k = clamp(d / (L * 0.05), 0.0, 5.99), band_ = floor(k), f = fract(k);
    col = band_ < 1.0 ? uGold : band_ < 2.0 ? uPetal : band_ < 3.0 ? uAccent * 0.8 : band_ < 4.0 ? uGold * 0.9 : mix(uDeep, uPetal, 0.25);
    col *= 0.62 + 0.25 * open + 0.3 * lit;
    col = mix(col, ink, line((min(f, 1.0 - f)) * L * 0.05, th) * step(band_, 4.5) * 0.8);
    a = fill(d);
  } else if (m > ${DISC - 0.5}) {
    // ---- a round ground
    float r = length(p); d = L - r;
    col = uStyle == ${GLASS} ? stone(p) : mix(uGround, uDeep, 0.28 + 0.3 * tone);
    col = mix(col, uStyle == ${GLASS} ? stone(p) * 2.6 : ink * 0.6, line(d - th * 2.0, th * 1.4));
    a = fill(d);
  } else {
    float cover = 0.0;
    if (m > ${ROUNDEL - 0.5} && m < ${ROUNDEL + 0.5}) {
      // ---- a round light with cusps: trefoil, quatrefoil and up
      vec2 c = vec2(p.x - W, p.y); float n = vC.y, g = atan(c.y, c.x), s = PI / n, k = abs(mod(g + s, 2.0 * s) - s), r = length(c);
      vec2 lobe = r * vec2(cos(k), sin(k)) - vec2(W * 0.5, 0.0);
      d = max(W * 0.46 - length(lobe), W * 0.42 - r); v = r / W; u = 0.35 + 0.65 * v; lit = vB.y; w = W;
    } else if (m > ${BEAD - 0.5} && m < ${BEAD + 0.5}) {
      vec2 c = vec2(p.x - W, p.y); d = W - length(c); v = length(c) / W; u = 0.7; lit = vB.y; w = W;
    } else if (m > ${KITE - 0.5} && m < ${STAR + 0.5}) {
      // ---- straight sided tiles
      if (m < ${KITE + 0.5}) { float s = L * vC.y; vec2 q = vec2(p.x, abs(p.y)); vec2 n1 = normalize(vec2(-W, s)), n2 = normalize(vec2(W, L - s)); d = min(-dot(q, n1), dot(vec2(L, 0.0) - q, n2)); }
      else if (m < ${HEX + 0.5}) { vec2 q = vec2(abs(p.x - L * 0.5), abs(p.y)); float t = L * 0.5 - W * vC.y; vec2 n1 = normalize(vec2(W, L * 0.5 - t)); d = min(W - q.y, dot(vec2(L * 0.5, 0.0) - q, n1)); }
      else { vec2 c = vec2(p.x - W, p.y); float n = vC.y, s = PI / n, g = atan(c.y, c.x), k = abs(mod(g + s, 2.0 * s) - s), r = length(c), ri = W * (n > 9.0 ? 0.68 : 0.5); vec2 q = r * vec2(cos(k), sin(k)), A = vec2(W, 0.0), B = ri * vec2(cos(s), sin(s)); vec2 e = normalize(vec2(B.y - A.y, A.x - B.x)); d = dot(A - q, e); u = r / W; lit = vB.y; }
      w = W; v = abs(p.y) / W;
    } else {
      // ---- petals
      float w0 = outline(u, m) * W, slope = (outline(u + 0.012, m) - outline(u - 0.012, m)) * W / (0.024 * L);
      w = max(w0, 1e-5); d = (w0 - abs(p.y)) / sqrt(1.0 + slope * slope); v = clamp(abs(p.y) / w, 0.0, 1.0);
      d = min(d, min(p.x, L - p.x));
    }
    cover = fill(d);
    bool petal = m < ${ARCH + 0.5};
    // relief: petals are cupped, so one flank catches the light
    float side = petal ? p.y / w : p.y / W, relief = 0.8 + 0.3 * side * sun.y * (petal ? 1.0 : 0.6) + 0.16 * (u - 0.5) * sun.x;
    float root = petal ? smoothstep(0.0, 0.5, u) : 1.0;
    vec3 hue = mix(uPetal, uAccent, tone);
    float rim = line(d - th, th), c1 = line(d - W * 0.17 - th, th * 0.6), c2 = line(d - W * 0.34 - th, th * 0.5);
    if (uStyle == ${LACQUER} || uStyle == ${STRAP}) {
      col = mix(uDeep * 0.55, hue, (0.12 + 0.5 * u * u + 0.2 * open) * root) * relief * mix(0.3, 1.0, root);
      // the light climbs from root to tip
      col += (hue * 0.7 + uGold * 0.45) * lit * (0.25 + 0.75 * (1.0 - v * v)) * (petal ? smoothstep(0.0, 0.25, u) : 1.0);
      float fine = c1 * 0.55 + c2 * 0.3;
      if (petal) {
        // veins fan out from the root and stop short of the edge
        float room = smoothstep(3.0, 9.0, w / 3.0 / uPx), vv = v * 3.0;
        float veins = line((fract(vv + 0.5) - 0.5) * w / 3.0, th * 0.42) * room * smoothstep(0.08, 0.3, u) * smoothstep(0.86, 0.5, u) * step(v, 0.86);
        fine += veins * 0.42;
        // an eye near the tip
        float er = W * 0.11, eye = length(p - vec2(L * (m < 0.5 ? 0.74 : 0.8), 0.0));
        fine += fill(er * 0.55 - eye) + 0.8 * line(eye - er, th * 0.6);
      } else if (m < ${BEAD + 0.5}) { col += (uGold * 0.35 + hue * 0.2) * exp(-dot(vec2(p.x - W, p.y) / W + sun * 0.35 * vec2(-1.0, -1.0), vec2(p.x - W, p.y) / W + sun * 0.35 * vec2(-1.0, -1.0)) * 5.0); fine = 0.0; }
      else if (uStyle == ${STRAP}) {
        // straps: a pale band between two thin lines, woven around each tile
        float band_ = fill(d - th * 0.5) * fill(W * 0.13 + th * 3.0 - d);
        col = mix(col, mix(uGold, uGround, 0.25) * (0.42 + 0.3 * relief) , band_ * 0.85);
        fine = line(d - W * 0.13 - th * 3.0, th * 0.8) + 0.5 * line(d - W * 0.42, th * 0.6);
      }
      float bright = 0.42 + 0.34 * open + 0.9 * lit;
      col = mix(col, ink * bright, min(1.0, fine * uFine * (0.75 + 0.5 * lit)));
      col = mix(col, ink * (bright + 0.12), rim);
      a = cover;
    } else if (uStyle == ${THREAD}) {
      // thread: outline, nested loops and a few spokes, the cloth shows through
      float room = smoothstep(3.0, 8.0, W / 4.0 / uPx), nest = line(d - W * 0.2, th * 0.8) + (line(d - W * 0.4, th * 0.7) + line(d - W * 0.6, th * 0.7)) * room;
      float spokes = petal ? line((fract(v * 2.0 + 0.5) - 0.5) * w * 0.5, th * 0.55) * room * smoothstep(0.1, 0.3, u) * smoothstep(1.0, 0.7, u) : 0.0;
      // picots: tiny knots along the rim
      float t = min(1.0, rim * 1.25 + nest * 0.75 * uFine + spokes * 0.5 * uFine);
      if (m > ${BEAD - 0.5} && m < ${BEAD + 0.5}) t = cover;
      vec3 thread = mix(uGold, uPetal, 0.35 * tone);
      col = thread * (0.36 + 0.4 * open + 1.0 * lit) * (0.86 + 0.14 * relief);
      float haze = cover * (0.1 + 0.16 * open + 0.55 * lit);       // light caught in the weave
      vec3 under = mix(uDeep * 0.7, hue, 0.2 + 0.6 * lit);
      a = max(t, cover * 0.62);
      col = mix(under * (0.3 + haze * 2.2), col, t);
    } else if (uStyle == ${GLASS}) {
      // glass between dark bars, lit from behind; each light has a border of another color
      float lead = th * 2.2, g = vnoise(p * 38.0 + vA.y * 20.0) * 0.6 + vnoise(p * 95.0 + vA.y * 7.0) * 0.4;
      float pane = fill(d - lead), field = fill(d - W * 0.24), bar = line(d - W * 0.24, th * 0.9);
      if (petal) { float s = p.x / max(W * 1.15, 1e-4); float dia = abs(fract(s * 0.5 + p.y / W * 0.5) - 0.5), dib = abs(fract(s * 0.5 - p.y / W * 0.5) - 0.5); bar = max(bar, field * max(line((0.5 - dia) * W * 1.3, th * 0.6), line((0.5 - dib) * W * 1.3, th * 0.6)) * uFine * smoothstep(5.0, 12.0, W / uPx)); }
      vec3 glass = mix(mix(uAccent, uGold, 0.25 + 0.5 * g), hue, field);
      float back = 0.2 + 0.42 * open + 1.05 * lit;
      col = glass * back * (0.66 + 0.5 * g) * (0.75 + 0.35 * (1.0 - v * v));
      col = mix(uGround * 0.45, col, pane * (1.0 - 0.9 * bar));
      // the carved edge of the stone catches a little light
      col += uGold * 0.07 * line(d, th * 1.2) * (0.6 + sun.y * sign(p.y) * 0.4);
      a = cover;
    } else {
      // sand: flat fields in graded bands, white lines, and grains
      float k = clamp(d / (W * 0.24), 0.0, 3.0), step_ = floor(k), f = fract(k);
      vec3 pale = mix(hue, uGold, 0.62), mid_ = hue, dark = mix(uDeep, hue, 0.42);
      vec3 c0 = step_ < 1.0 ? pale : step_ < 2.0 ? mid_ : dark;
      if (m > ${BEAD - 0.5}) c0 = v < 0.45 ? pale : mid_;
      col = c0 * (0.52 + 0.24 * open);
      col = mix(col, mix(uGold, hue, 0.3), min(1.0, lit * (0.35 + 0.65 * u)) * 0.85);
      col = mix(col, uGold * 0.95, max(rim, 0.55 * line(min(f, 1.0 - f) * W * 0.24, th * 0.5) * step(step_, 1.5) * uFine));
      a = cover;
    }
    // what lies on top casts a soft shadow on what is below
    float sh = exp(min(d, 0.0) / 0.0042) * 0.5 * (1.0 - cover) * (uStyle == ${THREAD} || uStyle == ${SAND} ? 0.45 : 1.0);
    if (d > -0.03) { col *= a; a = a + sh * (1.0 - a); } else discard;
    if (uStyle == ${SAND}) { float grain_ = hash12(floor(gl_FragCoord.xy / max(1.0, 0.0011 / uPx)) + 7.0); col *= 0.8 + 0.4 * grain_; }
    fragColor = vec4(col, a) * vC.z;
    return;
  }
  if (uStyle == ${SAND}) { float grain_ = hash12(floor(gl_FragCoord.xy / max(1.0, 0.0011 / uPx)) + 7.0); col *= 0.8 + 0.4 * grain_; }
  fragColor = vec4(col * a, a) * vC.z;
}`;

const GROUND = PRELUDE + `
uniform vec3 uGround, uDeep;
uniform vec4 uView;
void main() {
  vec2 p = vec2(vUv.x * uView.z, vUv.y) - uView.xy;
  float r = length(p);
  fragColor = vec4(uGround * (0.75 + 0.45 * exp(-r * r * 3.0)) + uDeep * 0.12 * exp(-r * r * 4.5), 1.0);
}`;

/** One ring of ornament. Counts are written for eight folds. */
interface Ring {
  m: number; n: number;
  /** Start radius, length, half width as a share of the space each one has. */
  r: number; l: number; w: number;
  /** Turned by half a step. */
  o?: number;
  /** Where in the pitch range it listens (0 low .. 1 high). */
  p: number;
  /** Turning, relative to the rest. */
  s?: number;
  /** 0 = petal color, 1 = accent. */
  c?: number;
  /** Border pattern, number of points or lobes, or where a kite is widest. */
  k?: number;
  /** Opacity (far layers are fainter). */
  a?: number;
}

const LAYOUTS: { style: number; rings: Ring[] }[] = [
  { style: LACQUER, rings: [   // lotus
    { m: LOTUS, n: 16, r: 0.5, l: 0.5, w: 1.15, p: 0.98, s: -0.35, a: 0.2 },
    { m: LOTUS, n: 16, r: 0.44, l: 0.4, w: 1.1, o: 1, p: 0.95, s: -0.35, c: 1, a: 0.3 },
    { m: LANCE, n: 64, r: 0.44, l: 0.05, w: 0.95, p: 0.96, s: 0.5, c: 1 },
    { m: ROUND, n: 32, r: 0.405, l: 0.06, w: 1.02, o: 1, p: 0.88, s: 0.5 },
    { m: BAND, n: 96, r: 0.396, l: 0.018, w: 1, p: 0.82, s: 0.5, k: 0 },
    { m: LOTUS, n: 24, r: 0.26, l: 0.155, w: 1.12, o: 1, p: 0.72, s: -0.6, c: 1 },
    { m: LOTUS, n: 24, r: 0.24, l: 0.15, w: 1.02, p: 0.6, s: -0.6 },
    { m: BAND, n: 48, r: 0.243, l: 0.026, w: 1, p: 0.5, s: 0.4, k: 1 },
    { m: LOTUS, n: 16, r: 0.135, l: 0.125, w: 1.12, o: 1, p: 0.4, s: 0.8, c: 1 },
    { m: LOTUS, n: 16, r: 0.12, l: 0.115, w: 1.05, p: 0.3, s: 0.8 },
    { m: BAND, n: 40, r: 0.118, l: 0.016, w: 1, p: 0.24, s: -0.5, k: 0 },
    { m: LOTUS, n: 8, r: 0.042, l: 0.088, w: 1.08, o: 1, p: 0.17, s: -1, c: 1 },
    { m: LOTUS, n: 8, r: 0.03, l: 0.08, w: 0.95, p: 0.1, s: -1 },
    { m: DISC, n: 1, r: 0, l: 0.041, w: 1, p: 0.05, c: 1 },
    { m: BEAD, n: 8, r: 0.022, l: 0.014, w: 0, p: 0.06, s: 1.2 },
    { m: BEAD, n: 1, r: -0.013, l: 0.026, w: 0, p: 0.02, c: 1 },
  ] },
  { style: LACQUER, rings: [] },   // dahlia: made as it unfolds
  { style: THREAD, rings: [   // lace
    { m: ARCH, n: 32, r: 0.52, l: 0.32, w: 1.0, p: 0.99, s: -0.2, a: 0.22 },
    { m: BEAD, n: 128, r: 0.474, l: 0.008, w: 0, p: 0.99, s: 0.3 },
    { m: ROUND, n: 64, r: 0.425, l: 0.05, w: 1.0, p: 0.94, s: 0.3 },
    { m: BAND, n: 96, r: 0.405, l: 0.022, w: 1, p: 0.86, s: 0.3, k: 3 },
    { m: ARCH, n: 32, r: 0.325, l: 0.085, w: 0.98, p: 0.77, s: -0.35, c: 1 },
    { m: BAND, n: 64, r: 0.305, l: 0.024, w: 1, p: 0.68, s: -0.35, k: 1 },
    { m: LOTUS, n: 16, r: 0.2, l: 0.125, w: 1.0, o: 1, p: 0.6, s: 0.5, c: 1 },
    { m: LOTUS, n: 16, r: 0.17, l: 0.14, w: 0.92, p: 0.5, s: 0.5 },
    { m: BAND, n: 48, r: 0.16, l: 0.02, w: 1, p: 0.4, s: -0.5, k: 0 },
    { m: ROUND, n: 24, r: 0.108, l: 0.056, w: 1.0, p: 0.32, s: -0.5 },
    { m: BAND, n: 32, r: 0.096, l: 0.015, w: 1, p: 0.24, s: 0.6, k: 3 },
    { m: LOTUS, n: 8, r: 0.02, l: 0.082, w: 0.95, o: 1, p: 0.16, s: 0.9, c: 1 },
    { m: LOTUS, n: 8, r: 0.014, l: 0.074, w: 0.75, p: 0.08, s: 0.9 },
    { m: BEAD, n: 1, r: -0.014, l: 0.028, w: 0, p: 0.02 },
  ] },
  { style: GLASS, rings: [   // rose window
    { m: DISC, n: 1, r: 0, l: 0.485, w: 1, p: 0.5 },
    { m: ROUNDEL, n: 32, r: 0.428, l: 0.04, w: 0, p: 0.95, k: 4, c: 1 },
    { m: ROUNDEL, n: 32, r: 0.394, l: 0.021, w: 0, o: 1, p: 0.9, k: 3 },
    { m: ARCH, n: 32, r: 0.288, l: 0.118, w: 0.84, p: 0.74, o: 0 },
    { m: ROUNDEL, n: 16, r: 0.216, l: 0.066, w: 0, o: 1, p: 0.56, k: 4, c: 1 },
    { m: ARCH, n: 16, r: 0.11, l: 0.142, w: 0.8, p: 0.38 },
    { m: ROUNDEL, n: 16, r: 0.196, l: 0.026, w: 0, o: 1, p: 0.45, k: 3 },
    { m: BAND, n: 48, r: 0.092, l: 0.014, w: 1, p: 0.25, k: 0, c: 1 },
    { m: LOTUS, n: 8, r: 0.036, l: 0.054, w: 0.92, p: 0.14, c: 1 },
    { m: ROUNDEL, n: 1, r: -0.032, l: 0.064, w: 0, p: 0.04, k: 8 },
  ] },
  { style: STRAP, rings: [   // rosette
    { m: STAR, n: 16, r: 0.6, l: 0.2, w: 0, p: 0.98, k: 8, s: -0.25, a: 0.22 },
    { m: HEX, n: 16, r: 0.47, l: 0.3, w: 0.62, o: 1, p: 0.95, k: 1.1, s: -0.25, c: 1, a: 0.3 },
    { m: KITE, n: 64, r: 0.436, l: 0.042, w: 0.95, p: 0.96, k: 0.42, s: 0.3, c: 1 },
    { m: BAND, n: 96, r: 0.418, l: 0.024, w: 1, p: 0.88, k: 3, s: 0.3 },
    { m: KITE, n: 32, r: 0.32, l: 0.1, w: 0.98, o: 1, p: 0.82, k: 0.55, s: -0.45, c: 1 },
    { m: STAR, n: 16, r: 0.322, l: 0.088, w: 0, p: 0.7, k: 8, s: -0.45 },
    { m: KITE, n: 16, r: 0.21, l: 0.15, w: 0.9, o: 1, p: 0.6, k: 0.62, s: -0.45, c: 1 },
    { m: HEX, n: 16, r: 0.17, l: 0.155, w: 0.7, p: 0.5, k: 1.15, s: -0.45 },
    { m: BAND, n: 48, r: 0.156, l: 0.018, w: 1, p: 0.38, k: 2, s: 0.5, c: 1 },
    { m: KITE, n: 16, r: 0.085, l: 0.078, w: 0.98, o: 1, p: 0.3, k: 0.55, s: 0.7, c: 1 },
    { m: STAR, n: 1, r: -0.112, l: 0.224, w: 0, p: 0.2, k: 16, s: 0.7 },
    { m: STAR, n: 8, r: 0.05, l: 0.036, w: 0, p: 0.14, k: 8, s: -0.8, c: 1 },
    { m: STAR, n: 1, r: -0.045, l: 0.09, w: 0, p: 0.05, k: 8, s: -0.8 },
  ] },
  { style: SAND, rings: [   // sand
    { m: DISC, n: 1, r: 0, l: 0.482, w: 1, p: 0.9, c: 0.4 },
    { m: ROUND, n: 64, r: 0.436, l: 0.042, w: 1.0, p: 0.96, c: 1 },
    { m: BAND, n: 72, r: 0.418, l: 0.02, w: 1, p: 0.88, k: 0, c: 1 },
    { m: LOTUS, n: 32, r: 0.355, l: 0.064, w: 1.08, o: 1, p: 0.8, c: 0 },
    { m: LOTUS, n: 32, r: 0.348, l: 0.062, w: 0.98, p: 0.72, c: 1 },
    { m: BAND, n: 64, r: 0.338, l: 0.016, w: 1, p: 0.66, k: 3 },
    { m: PALACE, n: 1, r: 0, l: 0.322, w: 1, p: 0.55 },
    { m: DISC, n: 1, r: 0, l: 0.212, w: 1, p: 0.4, c: 0.9 },
    { m: LOTUS, n: 16, r: 0.135, l: 0.076, w: 1.08, o: 1, p: 0.42, s: 0.4, c: 1 },
    { m: LOTUS, n: 16, r: 0.128, l: 0.074, w: 0.98, p: 0.34, s: 0.4 },
    { m: BAND, n: 40, r: 0.118, l: 0.015, w: 1, p: 0.27, k: 0, s: -0.4, c: 1 },
    { m: ROUND, n: 8, r: 0.036, l: 0.08, w: 1.04, o: 1, p: 0.2, s: -0.6, c: 1 },
    { m: ROUND, n: 8, r: 0.03, l: 0.074, w: 0.9, p: 0.12, s: -0.6 },
    { m: BEAD, n: 1, r: -0.03, l: 0.06, w: 0, p: 0.03, c: 1 },
  ] },
];
const DAHLIA = 1;

const palettes: Palette[] = [
  // ground, shade, petal, line, accent
  { id: 'lotus', name: 'Lotus', colors: ['#0f0712', '#4a1038', '#e0567e', '#ffe0ab', '#e88a4a'], dark: true },
  { id: 'indigo', name: 'Indigo', colors: ['#070a18', '#1c2466', '#5f7be8', '#e9e2ff', '#a868d8'], dark: true },
  { id: 'saffron', name: 'Saffron', colors: ['#120805', '#5c1a10', '#e8742c', '#ffe6b0', '#c22f3a'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#04100e', '#0d4a44', '#36b490', '#f6ecc6', '#d9a548'], dark: true },
  { id: 'chartres', name: 'Chartres', colors: ['#08080f', '#1a2358', '#2f5fd0', '#ffd98c', '#c8324a'], dark: true },
  { id: 'ivory', name: 'Ivory', colors: ['#100d12', '#3b2a3c', '#b89aa8', '#fff4e2', '#d8a878'], dark: true },
];

const PAST = 128;   // frames of struck notes remembered, 60 a second

class Mandala implements ArtworkInstance {
  private hear = new Hear(0.4, 0.75);
  private p: Program; private pGround: Program;
  private inst: Instances;
  private pal = palettes[0];
  private past = new Float32Array(SPEC_N * PAST);
  private kicks = new Float32Array(PAST);
  private head = 0; private clock = 0; private kick = 0;
  private turn = 0; private flow = 0;
  private open = new Float32Array(40);
  constructor(private ctx: ArtContext) {
    this.p = ctx.program('mandala', FRAG, VERT);
    this.pGround = ctx.program('mandala.ground', GROUND);
    this.inst = new Instances(ctx.gl, 1400, 3);
  }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }

  /** How strongly the pitch u was struck `ago` seconds ago (with its neighbors). */
  private struck(u: number, ago: number) {
    const k = Math.max(1, Math.min(SPEC_N - 2, Math.round(u * (SPEC_N - 1)))), f = Math.min(PAST - 2, ago * 60), i = Math.floor(f), t = f - i;
    const at = (b: number) => { const o = ((this.head - b + PAST * 2) % PAST) * SPEC_N; return Math.max(this.past[o + k], 0.8 * this.past[o + k - 1], 0.8 * this.past[o + k + 1]); };
    return at(i) * (1 - t) + at(i + 1) * t;
  }
  private ripple(ago: number) {
    const f = Math.min(PAST - 2, Math.max(0, ago * 60)), i = Math.floor(f), t = f - i;
    return this.kicks[(this.head - i + PAST * 2) % PAST] * (1 - t) + this.kicks[(this.head - i - 1 + PAST * 2) % PAST] * t;
  }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, h = this.hear, dt = Math.min(f.dt, 0.05), rest = f.rest ?? 0, lively = 0.55 + 0.9 * f.shared.lively;
    h.update(f);
    this.kick = env(this.kick, Math.min(1, f.audio.kick) * (1 - rest), f.realDt, 0.03, 0.22);
    this.clock += Math.min(f.realDt, 0.1) * 60;
    while (this.clock >= 1) { this.clock--; this.head = (this.head + 1) % PAST; this.past.set(h.hit, this.head * SPEC_N); this.kicks[this.head] = this.kick; }
    const form = Math.round(P.form ?? 0), lay = LAYOUTS[form] ?? LAYOUTS[0], folds = Math.round(P.folds ?? 8), bloom = P.bloom ?? 0.5, wave = P.ripple ?? 0.5;
    this.turn += dt * f.motion * (0.35 + 0.9 * h.energy) * 0.16 * (P.turn ?? 0.5) * 2;
    this.flow += dt * f.motion * (0.05 + 0.12 * h.energy) * (0.2 + 1.6 * (P.unfold ?? 0.5));
    const A = f.aspect, zoom = (0.72 + 0.6 * (P.zoom ?? 0.45)) * (A < 1 ? A * 1.06 : 1) * (f.orbit.zoom ?? 1), px = 1 / f.height / zoom;

    const d = this.inst.data;
    let c = 0;
    const sym = folds % 2 ? folds : folds / 2;   // a note lights this many petals, evenly around the ring
    const put = (g: Ring, i: number, alpha: number) => {
      const n = g.n === 1 || form === DAHLIA ? g.n : Math.round(g.n / 8 * folds), cell = Math.PI / n;
      // the ring opens while its pitches sound, and as the ripple of a kick passes through it
      let sp = 0;
      for (let j = -2; j <= 2; j++) sp = Math.max(sp, h.at(g.p + j * 0.022));
      const rr = Math.max(0, g.r), rip = this.ripple(0.02 + rr * 1.9) * wave * Math.exp(-rr * 1.2), idle = 0.22 * (0.4 + 0.6 * rest) * (0.5 + 0.5 * Math.sin(f.time * 0.55 - rr * 9));
      this.open[i] = env(this.open[i], Math.min(1, sp * lively * 0.8), f.realDt, 0.07, 0.5);
      const op = Math.min(1.15, this.open[i] + rip * 0.8 + idle);
      const grow = (op - 0.35) * bloom, petal = g.m <= ARCH || g.m === KITE || g.m === HEX;
      const len = petal ? g.l * (1 + 0.2 * grow) : g.l, rot = Math.PI / 2 + this.turn * (g.s ?? 0) + (g.o ? cell : 0);
      const per = Math.max(1, Math.round(n / sym)), span = Math.min(0.3, 0.05 * per);
      const roundish = g.m === BEAD || g.m === ROUNDEL || g.m === STAR;
      const w = g.m === BAND || g.m >= DISC ? 0 : roundish ? g.l / 2 : (g.r + g.l * 0.55) * Math.tan(Math.min(cell, 1.2)) * g.w * (1 + 0.16 * grow);
      for (let k = 0; k < n && c < this.inst.max; k++) {
        const j = k % per, u = Math.min(1, Math.max(0, g.p + (per > 1 ? j / (per - 1) - 0.5 : 0) * span));
        const now = this.struck(u, 0) * lively + rip * 0.3, then = this.struck(u, 0.16) * lively + rip * 0.3, o = c * 12;
        d[o] = g.r; d[o + 1] = rot + k * cell * 2; d[o + 2] = len; d[o + 3] = w;
        d[o + 4] = g.m; d[o + 5] = Math.min(1.1, now); d[o + 6] = Math.min(1.1, then); d[o + 7] = op;
        d[o + 8] = g.c ?? 0; d[o + 9] = g.k ?? 0; d[o + 10] = alpha; d[o + 11] = cell;
        c++;
      }
    };
    if (form === DAHLIA) {
      // each ring of petals is born in the heart, opens, travels outward, and fades at the rim
      const N = 15, G = 1.235, whole = Math.floor(this.flow), part = this.flow - whole;
      for (let i = N - 1; i >= 0; i--) {
        const age = i + part, id = i - whole, r = 0.022 * Math.pow(G, age), odd = ((id % 2) + 2) % 2;
        const fade = Math.min(1, age / 1.2) * Math.min(1, (N - age) / 2.5);
        put({ m: ROUND, n: folds * 3, r: r * 0.78, l: r * 0.72, w: 1.3, o: odd, p: Math.min(1, Math.max(0, (age - 1) / 10.5)), s: 0.35, c: (((id % 3) + 3) % 3) === 0 ? 0.85 : 0.0 }, 20 + ((id % 20) + 20) % 20, fade * fade * (3 - 2 * fade));
      }
      put({ m: BEAD, n: 1, r: -0.02, l: 0.04, w: 0, p: 0.03, c: 1 }, 19, 1);
    } else lay.rings.forEach((g, i) => put(g, i, g.a ?? 1));

    const col = this.pal.colors.map(lin), fine = P.fine ?? 0.6;
    this.pGround.use().f('uView', A / 2, 0.5, A, zoom).v3('uGround', col[0]).v3('uDeep', col[1]);
    blit(gl, out);
    out.bind();
    blendPremul(gl);
    this.p.use().f('uView', A / 2, 0.5, A, zoom).f('uPx', px).f('uFine', 0.25 + 1.05 * fine).f('uTime', f.time).f('uLine', 0.00075 + 0.0002 * fine)
      .i('uStyle', lay.style).v3('uGround', col[0]).v3('uDeep', col[1]).v3('uPetal', col[2]).v3('uGold', col[3]).v3('uAccent', col[4]);
    this.inst.draw(c);
    blendOff(gl);
  }
  dispose() { this.inst.dispose(); }
}

export const mandala: ArtworkDef = {
  id: 'mandala',
  name: 'Mandala',
  collection: 'Flow',
  blurb: 'Rings of drawn petals and lace, bass at the heart and treble at the edge. Each ring opens to its own pitches, struck notes light single petals, and kicks ripple outward.',
  palettes,
  roles: ['Ground', 'Shade', 'Petals', 'Lines', 'Accent'],
  tint: 3,
  controls: [
    { id: 'form', label: 'Construction', hint: 'How the mandala is made', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => ['Lotus', 'Dahlia', 'Lace', 'Rose window', 'Rosette', 'Sand'][Math.round(v)] ?? '' },
    { id: 'folds', label: 'Symmetry', hint: 'How many times the pattern repeats around the center', min: 5, max: 12, step: 1, default: 8, format: (v) => String(Math.round(v)) },
    { id: 'bloom', label: 'Bloom', hint: 'How far the petals open to the music', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'ripple', label: 'Ripple', hint: 'How strongly a kick travels outward through the rings', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'turn', label: 'Turning', hint: 'How fast the rings turn against each other', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'fine', label: 'Filigree', hint: 'Plain shapes, or fine lines inside every one', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'unfold', label: 'Unfolding', hint: 'How fast new petals grow out of the heart', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => Math.round(p.form ?? 0) === DAHLIA },
    { id: 'zoom', label: 'Zoom', hint: 'Closer to the heart, or the whole mandala', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.11, vignette: 0.2, lift: [0.003, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Mandala(ctx),
  variants: [
    { name: 'Lotus', palette: 'lotus', params: { form: 0 } },
    { name: 'Dahlia', palette: 'saffron', params: { form: 1 } },
    { name: 'Lace', palette: 'ivory', params: { form: 2 } },
    { name: 'Rose window', palette: 'chartres', params: { form: 3, folds: 8 } },
    { name: 'Rosette', palette: 'jade', params: { form: 4 } },
    { name: 'Sand', palette: 'indigo', params: { form: 5 } },
  ],
};
