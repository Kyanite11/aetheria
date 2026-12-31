// Silk: sheets of sheer, luminous cloth moving slowly in the dark. The cloth is
// a grid of points worked out on the GPU once a frame (position, then a mesh
// that reads it), drawn as light: where it turns edge-on or folds over itself
// more thread lies behind each pixel, so folds glow by themselves.
//
// The music is in the cloth. Every pitch has a place along the sheet; a note
// lifts a fold there, and the fold travels through the cloth and settles.

import { PRELUDE, Target, blit, type GL, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { SmoothTarget, lookAt, mul, orbitEye, perspective, type V3 } from './lib/solid';
import { SPEC_N } from '../audio/features';

const COLS = 128, ROWS = 512, RATE = 60;

/** The last eight seconds of the music, drawn smooth enough to be cloth: r = fold height, g = struck, b = the same fold spread wide, a = bass swell. */
class Weave {
  tex: WebGLTexture;
  private t = 0; private wrote = -1;
  private row = new Float32Array(COLS * 4);
  private pos = new Float32Array(COLS); private vel = new Float32Array(COLS);
  private glow = new Float32Array(COLS);
  private wide = new Float32Array(COLS); private tmp = new Float32Array(COLS);
  private kernel: Float32Array;
  low = 0; private lowV = 0; high = 0;
  constructor(private gl: GL, width = 1.25) {
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, COLS, ROWS, 0, gl.RGBA, gl.FLOAT, new Float32Array(COLS * ROWS * 4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    // each column hears a soft window of pitches, so a note is a fold and not a spike
    this.kernel = new Float32Array(COLS * SPEC_N);
    for (let c = 0; c < COLS; c++) for (let k = 0; k < SPEC_N; k++) { const d = (c / (COLS - 1) * (SPEC_N - 1) - k) / width; this.kernel[c * SPEC_N + k] = Math.exp(-d * d / 2); }
  }
  push(h: Hear, dt: number) {
    const gl = this.gl, d = Math.min(dt, 0.05), W = 17, Z = 0.8;
    for (let c = 0; c < COLS; c++) {
      let a = 0, g = 0;
      for (let k = Math.max(0, (c >> 1) - 5), e = Math.min(SPEC_N, (c >> 1) + 6); k < e; k++) {
        const w = this.kernel[c * SPEC_N + k];
        const x = h.spec[k] * w, y = h.hit[k] * w;
        if (x > a) a = x; if (y > g) g = y;
      }
      this.row[c * 4] = a; this.row[c * 4 + 1] = g;
    }
    // the maximum of soft windows has creases; one blur across pitch takes them out. Then a spring gives the cloth weight.
    let pa = this.row[0], pg = this.row[1], ppa = pa, ppg = pg;
    for (let c = 0; c < COLS; c++) {
      const n = Math.min(COLS - 1, c + 1) * 4, n2 = Math.min(COLS - 1, c + 2) * 4, a = this.row[c * 4], g = this.row[c * 4 + 1];
      const ta = (ppa + 4 * pa + 6 * a + 4 * this.row[n] + this.row[n2]) / 16, tg = (ppg + 4 * pg + 6 * g + 4 * this.row[n + 1] + this.row[n2 + 1]) / 16;
      ppa = pa; ppg = pg; pa = a; pg = g;
      for (let s = 0; s < 2; s++) { const q = d / 2; this.vel[c] += (W * W * (ta - this.pos[c]) - 2 * Z * W * this.vel[c]) * q; this.pos[c] += this.vel[c] * q; }
      this.glow[c] += (tg - this.glow[c]) * (1 - Math.exp(-d / (tg > this.glow[c] ? 0.09 : 0.3)));
    }
    this.lowV += (36 * (h.low - this.low) - 2 * 0.55 * 6 * this.lowV) * d; this.low += this.lowV * d;
    this.high += (h.high - this.high) * (1 - Math.exp(-d / 0.09));
    this.t += Math.min(dt, 0.1);
    const to = Math.floor(this.t * RATE);
    if (to === this.wrote) return;
    // three box blurs make the wide fold
    const A = this.wide, B = this.tmp;
    A.set(this.pos);
    for (let r = 0; r < 3; r++) {
      let sum = 0; for (let j = -5; j <= 5; j++) sum += A[Math.max(0, j)];
      for (let c = 0; c < COLS; c++) { B[c] = sum / 11; sum += A[Math.min(COLS - 1, c + 6)] - A[Math.max(0, c - 5)]; }
      A.set(B);
    }
    for (let c = 0; c < COLS; c++) { this.row[c * 4] = this.pos[c]; this.row[c * 4 + 1] = this.glow[c]; this.row[c * 4 + 2] = A[c]; this.row[c * 4 + 3] = this.low; }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (let r = Math.max(this.wrote + 1, to - ROWS + 1); r <= to; r++) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r % ROWS, COLS, 1, gl.RGBA, gl.FLOAT, this.row);
    this.wrote = to;
  }
  get head() { return (this.t * RATE) % ROWS; }
  dispose() { this.gl.deleteTexture(this.tex); }
}

// ---------------------------------------------------------------- the cloth
const POS = PRELUDE + `
uniform sampler2D uMus;
uniform float uHead, uT, uAmp, uBillow, uSpan, uLag, uHalf;
uniform int uForm;
uniform vec3 uGrid;   // points along, points across, sheets
const float TAU = 6.2831853;
// what the music was at a pitch some seconds ago (smooth in both directions)
vec4 mus(float pitch, float ago) {
  vec2 p = vec2(clamp(pitch, 0.0, 1.0) * ${COLS - 1}.0, uHead - 2.5 - max(ago, 0.0) * ${RATE}.0);
  vec2 i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = i - 0.5 + w1 / g0, b = i + 1.5 + w3 / g1;
  vec2 s = 1.0 / vec2(${COLS}.0, ${ROWS}.0);
  vec4 r = (textureLod(uMus, a * s, 0.0) * g0.x + textureLod(uMus, vec2(b.x, a.y) * s, 0.0) * g1.x) * g0.y
         + (textureLod(uMus, vec2(a.x, b.y) * s, 0.0) * g0.x + textureLod(uMus, b * s, 0.0) * g1.x) * g1.y;
  return r * (1.0 - smoothstep(6.5, 7.8, ago));
}
float played(vec4 m) { return clamp(m.r * m.r * 0.85 + m.g * 0.45, 0.0, 1.0); }
void main() {
  vec2 ip = floor(gl_FragCoord.xy);
  float sheet = floor(ip.y / uGrid.y), n = sheet / max(uGrid.z - 1.0, 1.0);
  float u = ip.x / (uGrid.x - 1.0), v = (ip.y - sheet * uGrid.y) / (uGrid.y - 1.0);
  float T = uT;
  // hung cloth runs on far past the picture, with most of its points where we look
  float e = 2.0 * u - 1.0, L = uHalf * e * (0.45 + 0.55 * e * e);
  vec3 p = vec3(0.0); float glow = 0.0, pitch = u;
  if (uForm == 0) {
    // one wide veil: threads run left to right, pitch along them, folds roll through from the near hem to the far one.
    // A second, thinner layer hangs behind it and only follows the bass.
    float X = L, w = (v - 0.5) * mix(2.1, 2.5, sheet);
    pitch = 0.5 + 0.5 * X / (uSpan * 0.95);
    float ago = v * uLag + sheet * 0.5, S = sheet * 2.3;
    vec4 m = mus(pitch, ago);
    float a = mix(0.32, 0.6, sheet) + mix(0.40, 0.62, sheet) * sin(0.75 * X + 0.23 * T + S) + 0.22 * sin(1.7 * X - 0.31 * T + 1.0 + S);
    vec2 d = vec2(cos(a), sin(a)), q = vec2(-d.y, d.x);
    vec2 c = vec2(-0.5 * sheet, 0.17 * sin(0.8 * X - 0.33 * T - S) + 0.09 * sin(1.9 * X + 0.27 * T + 2.0) + 0.12 * sheet) * uBillow;
    float off = (0.20 * sin(w * 2.5 + X * 0.8 + 0.5 * T + S) + 0.08 * sin(w * 5.3 - X * 1.3 + 0.41 * T)) * uBillow;
    float swell = m.a * 0.34 * sin(X * 0.9 - w * 1.2 + 0.6 * T + S);
    // a fold spreads, leans over and settles as it travels
    float lift = mix(m.r, m.b, smoothstep(0.1, 0.8, v)) * uAmp * 0.85 * (1.0 - 0.4 * v) * smoothstep(-0.02, 0.09, v) * (1.0 - 0.75 * sheet);
    float lean = 0.5 + 1.9 * v;
    vec2 zy = c + d * w + q * (off + swell) + (q * cos(lean) + d * sin(lean)) * lift * 0.7 + vec2(0.0, 0.45) * lift;
    p = vec3(X, zy.y - 0.12, zy.x);
    glow = played(m) * mix(1.0, 0.3, v) * (1.0 - 0.7 * sheet);
  } else if (uForm == 1) {
    // five ribbons, one per register, crossing in depth; notes run along each like a wave along a rope
    float X = L, on = clamp(0.5 + X / (2.6 * uSpan), 0.0, 1.6), k = sheet, w = (v - 0.5) * mix(1.0, 0.42, n);
    pitch = (k + v) / uGrid.z;
    vec4 m = mus(pitch, on * uLag);
    float ph = k * 1.7;
    float a = 0.3 + 0.95 * sin(0.7 * X + ph + 0.21 * T) + 0.5 * sin(1.3 * X - ph * 1.3 - 0.26 * T);
    float y = (n - 0.5) * 1.0 - 0.12 + 0.40 * sin(0.62 * X + ph * 1.9 + 0.13 * T) * (0.6 + 0.6 * uBillow) + 0.13 * sin(1.5 * X - 0.3 * T + ph) * uBillow;
    float z = 0.8 * sin(ph * 1.3 + 0.55 * X + 0.17 * T) - 0.2;
    vec2 d = vec2(cos(a), sin(a)), q = vec2(-d.y, d.x);
    float off = 0.07 * uBillow * sin(v * 5.0 + X * 1.6 - 0.6 * T + ph);
    float lift = mix(m.r, m.b, 0.5) * uAmp * mix(1.25, 1.0, n);
    vec2 zy = vec2(z, y) + d * w + q * off + vec2(0.25, 0.85) * lift;
    p = vec3(X, zy.y - 0.1, zy.x);
    glow = played(m) * (1.0 - 0.45 * min(on, 1.0));
  } else if (uForm == 2) {
    // a curtain: threads hang down, pitch from left to right; a note gathers the cloth at the rail and the fold falls to the hem
    float X = L;
    pitch = 0.5 + 0.5 * X / (uSpan * 0.95);
    vec4 m = mus(pitch, v * uLag * 0.62);
    float hang = 0.25 + 0.75 * v, sway = 0.10 * sin(0.9 * X + 0.4 * T - v * 2.0) + 0.05 * sin(2.1 * X - 0.5 * T - v * 3.0);
    float g = 8.2 * X + 1.4 * sin(0.9 * X + 0.13 * T) + 0.5 * sin(v * 2.0 - 0.4 * T + X);
    float g2 = 17.0 * X + 1.4 * sin(1.3 * X - 0.11 * T) + 0.7 * sin(v * 3.0 + 0.3 * T);
    float fold = mix(m.r, m.b, v * 0.8) * uAmp;
    p = vec3(X + (0.21 * cos(g) + 0.05 * cos(g2)) * uBillow * hang + sway * v * uBillow, 1.55 - 2.55 * v, (0.34 * sin(g) + 0.08 * sin(g2)) * uBillow * hang);
    p.z += fold * 1.3 * hang; p.x += sin(g * 0.5 + v * 2.0) * fold * 0.30; p.y += fold * 0.8 * v * v + 0.10 * sin(X * 1.1 + 0.2 * T) * v;
    p.x += m.a * 0.10 * sin(1.2 * X - v * 2.5 + 0.7 * T) * v; p.z += m.a * 0.3 * sin(0.8 * X - v * 2.0 + 0.5 * T) * v;
    glow = min(played(m) * 1.5, 1.0);
  } else if (uForm == 3) {
    // one closed ribbon tied into a trefoil; low notes on one side of the loop, high ones on the other
    float s = u * TAU, tube = 3.0 * s, c2 = cos(2.0 * s), s2 = sin(2.0 * s);
    pitch = 0.5 - 0.5 * cos(s);
    vec4 m = mus(pitch, v * uLag * 0.35);
    vec3 e = vec3(cos(tube) * c2, cos(tube) * s2, sin(tube));
    vec3 c = vec3((2.0 + cos(tube)) * c2, (2.0 + cos(tube)) * s2, 1.15 * sin(tube)) * 0.47;
    vec3 t = normalize(vec3(-2.0 * (2.0 + cos(tube)) * s2 - 3.0 * sin(tube) * c2, 2.0 * (2.0 + cos(tube)) * c2 - 3.0 * sin(tube) * s2, 3.45 * cos(tube)));
    vec3 b = normalize(cross(t, e)); e = cross(b, t);
    float w = (v - 0.5) * (0.62 + 0.12 * sin(s * 2.0 + 0.3 * T)) * (0.76 + 0.24 * cos(tube)), a = s + 0.35 * T + 0.5 * sin(s * 2.0 - 0.2 * T) + w * 1.4 * uBillow;
    vec3 d = b * cos(a) + e * sin(a), q = e * cos(a) - b * sin(a);
    float lift = mix(m.r, m.b, 0.4) * uAmp;
    p = c + d * w + q * (0.05 * uBillow * sin(v * 6.0 + s * 4.0 - 0.6 * T) + m.a * 0.10 * sin(s * 2.0 + 0.7 * T)) + (q * 0.60 * (0.3 + v) + d * 0.50 * (v - 0.2)) * lift;
    glow = played(m) * mix(1.0, 0.5, v);
  } else if (uForm == 4) {
    // a rose from above: every petal is a pitch, big low ones outside, small high ones in the heart. A note opens its petal.
    float r = 1.0 - n, x = u * 2.0 - 1.0, ax = abs(x), k = uGrid.z - 1.0 - sheet;
    pitch = 1.0 - r;
    vec4 m = mus(pitch, v * 0.5);
    float open = mix(0.10, 1.22, pow(r, 0.75)) + 0.05 * sin(0.4 * T + k * 1.3) + (mix(m.r, m.b, 0.3) * 0.85 + m.g * 0.2) * uAmp * (0.4 + 0.6 * r) + m.a * 0.10 * r;
    float len = mix(0.50, 1.12, r) * (0.75 + 0.25 * uBillow), half_ = mix(1.55, 0.60, pow(r, 0.7));
    float vv = v * (1.0 - 0.30 * ax * ax * ax + 0.05 * exp(-x * x * 14.0) * v);
    float ang = open * (0.45 + 0.62 * vv) + (0.75 + 0.35 * sin(k * 2.1)) * pow(vv, 5.0) * mix(0.45, 1.0, r);
    float am = open * (0.45 + 0.31 * vv) + 0.10 * pow(vv, 5.0);
    float rad = 0.05 + 0.20 * r + len * vv * sin(am) + 0.03 * (ang - am), hgt = len * vv * cos(am) - (ang - am) * 0.09 * vv;
    float cup = (1.0 - 0.10 * x * x * (1.0 - vv));
    float az = k * 2.399963 + 0.06 * T + half_ * x * mix(0.55, 1.0, smoothstep(0.0, 0.7, v));
    float ruff = vv * vv * (0.035 * sin(x * 5.0 + k * 2.7 + 0.5 * T) + 0.02 * sin(x * 11.0 - k * 1.1 - 0.4 * T)) * uBillow * (0.4 + r);
    rad = rad * cup + ruff * 0.6; hgt += ruff + x * x * 0.10 * r * vv - 0.30 * r;
    p = vec3(rad * cos(az), hgt - 0.12, rad * sin(az)) * 1.05;
    glow = played(m) * (0.35 + 0.65 * v);
  } else {
    // a twisted cord that comes apart into single strands, one pitch each: low at the bottom, high at the top
    float X = L, on = clamp(0.5 + X / (2.6 * uSpan), 0.0, 1.6), g = smoothstep(0.10, 0.95, on + 0.05 * sin(0.2 * T)), q = v - 0.5;
    pitch = v;
    vec4 m = mus(v, on * uLag * 0.8);
    float a = v * TAU * 5.0 + X * 2.4 - 0.35 * T, R = 0.10 * (0.55 + 0.45 * sin(v * 40.0));
    vec3 cord = vec3(X, 0.12 * sin(0.9 * X + 0.3 * T) - 0.1 + R * cos(a), R * sin(a));
    float b = q * 3.0 + 0.9 * X + 0.25 * T;
    vec3 fan = vec3(X, q * 2.3 + 0.16 * uBillow * sin(b) + 0.07 * uBillow * sin(2.3 * b - 0.5 * T), 0.75 * uBillow * sin(q * 4.0 + 0.8 * X - 0.3 * T));
    p = mix(cord, fan, g);
    float lift = m.r * uAmp;
    p.y += lift * 0.52 * mix(0.35, 1.0, g) + m.a * 0.12 * g * sin(X * 1.2 - 0.8 * T); p.z += lift * 0.4 * g;
    glow = played(m);
  }
  fragColor = vec4(p, floor(clamp(pitch, 0.0, 1.0) * 255.0) + clamp(glow, 0.0, 1.0) * 0.98);
}`;

const CLOTH_VERT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPos;
uniform mat4 uVP;
uniform ivec3 uSize;   // points along, across, sheets
uniform int uWrap;
out vec3 vP; out vec3 vN; out vec3 vT; out vec2 vC; out vec3 vInfo;
vec3 at(int x, int y) {
  if (uWrap == 1) x = x < 0 ? uSize.x - 2 : x >= uSize.x ? 1 : x;
  return texelFetch(uPos, ivec2(clamp(x, 0, uSize.x - 1), clamp(y, 0, uSize.y - 1) + gl_InstanceID * uSize.y), 0).xyz;
}
void main() {
  int x = gl_VertexID % uSize.x, y = gl_VertexID / uSize.x;
  vec4 c = texelFetch(uPos, ivec2(x, y + gl_InstanceID * uSize.y), 0);
  vec3 du = at(x + 1, y) - at(x - 1, y), dv = at(x, y + 1) - at(x, y - 1);
  vP = c.xyz; vN = cross(du, dv); vT = du;
  vC = vec2(float(x) / float(uSize.x - 1), float(y) / float(uSize.y - 1));
  vInfo = vec3(floor(c.w) / 255.0, fract(c.w) / 0.98, float(gl_InstanceID) / float(max(uSize.z - 1, 1)));
  gl_Position = uVP * vec4(c.xyz, 1.0);
}`;
const CLOTH_FRAG = `#version 300 es
precision highp float;
in vec3 vP; in vec3 vN; in vec3 vT; in vec2 vC; in vec3 vInfo;
out vec4 fragColor;
uniform vec3 uEye, uLow, uMid, uHigh, uLit;
uniform float uRim, uCover, uBody, uSheer, uThreads, uSheen, uCount, uGain, uAlong, uEndFade, uShimmer, uT, uHaze;
void main() {
  vec3 V = uEye - vP; float dist = length(V); V /= max(dist, 1e-4);
  vec3 N = vN / max(length(vN), 1e-6), T = vT / max(length(vT), 1e-6);
  if (dot(N, V) < 0.0) N = -N;
  float f = max(dot(N, V), 0.0);
  // more cloth lies behind a pixel the more it turns away
  float dens = 1.0 / (f + 0.075);
  // satin: a tight highlight across the threads, broad along the fold
  vec3 B = cross(N, T);
  vec3 L1 = normalize(vec3(-0.55, 0.9, 0.35)), L2 = normalize(vec3(0.8, 0.25, -0.5));
  vec3 H1 = normalize(L1 + V), H2 = normalize(L2 + V);
  float d1 = abs(dot(N, L1)), d2 = abs(dot(N, L2));
  vec2 e1 = vec2(dot(H1, T) / 0.42, dot(H1, B) / 0.20), e2 = vec2(dot(H2, T) / 0.5, dot(H2, B) / 0.26);
  float s1 = exp(-dot(e1, e1)), s2 = exp(-dot(e2, e2));
  float pitch = vInfo.x, glow = vInfo.y;
  vec3 c = pitch < 0.5 ? mix(uLow, uMid, smoothstep(0.0, 1.0, pitch * 2.0)) : mix(uMid, uHigh, smoothstep(0.0, 1.0, pitch * 2.0 - 1.0));
  // threads, fading to their average before they get finer than the pixels
  float e0 = 2.0 * vC.x - 1.0, along = uEndFade > 0.5 ? 0.5 + 0.5 * e0 * (0.45 + 0.55 * e0 * e0) : vC.x;
  float s = (uAlong > 0.5 ? along : vC.y) * uCount, w = fwidth(s), id = floor(s + 0.5);
  float rnd = fract(sin(id * 12.9898 + vInfo.z * 7.1) * 43758.5453), fine = 1.0 - smoothstep(0.2, 0.48, w);
  float line = 0.5 + 0.5 * cos(s * 6.2831853);
  line = mix(1.0, line * line * 2.667 * (0.55 + 0.9 * rnd), fine);
  float weave = mix(1.0, line, uThreads);
  // glints that run along single threads with the high notes
  float run = uAlong > 0.5 ? vC.y * 1.3 : along * (uEndFade > 0.5 ? 7.0 : 2.6);
  float sh = uShimmer * smoothstep(0.3, 0.9, pitch) * pow(0.5 + 0.5 * sin(run * 6.2831853 + rnd * 40.0 - uT * (1.6 + rnd)), 14.0) * mix(0.12, line, fine);
  // colour stays in the shadows and the light only touches the folds
  vec3 lit = c * 1.25 + uLit * 0.10, hot = mix(c * 1.6, uLit, 0.35);
  vec3 col = c * (0.050 * dens + uBody * (0.22 * d1 * d1 + 0.05 * d2)) * (0.75 + 0.25 * pitch)
           + lit * uSheen * uBody * (1.0 * s1 + 0.55 * s2) * (0.55 + 0.9 * glow)
           + hot * sh * 0.22 * min(dens, 4.0)
           + hot * glow * (0.12 * dens + uBody * (0.16 + 0.75 * d1 * d1));
  // a soft hem, with a finer brighter line where the cloth is stitched
  float edge = uRim > 0.5 ? min((1.0 - vC.y) * 0.8, min(vC.x, 1.0 - vC.x)) : min(vC.y, 1.0 - vC.y);
  float hem = smoothstep(0.0, uRim > 0.5 ? 0.035 : 0.05, edge);
  float e3 = (edge - 0.045) / 0.022; col += lit * exp(-e3 * e3) * (0.10 + 0.25 * uRim + 0.5 * glow);
  if (uAlong > 0.5 && uRim < 0.5) hem *= mix(0.16, 1.0, smoothstep(0.0, 0.85, vC.y)); // light gathers toward the floor
  if (uRim > 0.5) hem *= mix(0.25, 1.0, smoothstep(0.05, 0.6, vC.y));
  // the ends thin out into the dark, and so does cloth that passes close by the eye
  float ends = mix(1.0, smoothstep(0.02, 0.34, 1.0 - abs(e0)) * smoothstep(0.35, 1.5, dist), uEndFade);
  float far = exp(-max(dist - uHaze, 0.0) * 0.35);
  float a = hem * ends * far;
  float cover = mix(0.55, 0.07, uSheer) * uCover * min(dens * 0.45, 1.6);
  fragColor = vec4(col * weave * a * uGain, clamp(cover * weave * a, 0.0, 0.92));
}`;

// single strands: one glowing line per row of the grid, never thinner than a pixel
const STRAND_VERT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPos;
uniform mat4 uVP;
uniform ivec3 uSize;
uniform vec2 uRes;
uniform vec3 uEye;
uniform float uThick;
uniform float uReach;
out vec3 vInfo; out float vSide; out float vAlong; out float vPxHalf; out float vEnd;
void main() {
  int x = gl_VertexID >> 1; float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  vec4 c = texelFetch(uPos, ivec2(x, gl_InstanceID), 0);
  vec3 a = texelFetch(uPos, ivec2(max(x - 1, 0), gl_InstanceID), 0).xyz, b = texelFetch(uPos, ivec2(min(x + 1, uSize.x - 1), gl_InstanceID), 0).xyz;
  vec4 p = uVP * vec4(c.xyz, 1.0), pa = uVP * vec4(a, 1.0), pb = uVP * vec4(b, 1.0);
  vec2 d = (pb.xy / pb.w - pa.xy / pa.w) * uRes; d /= max(length(d), 1e-5);
  float glow = fract(c.w) / 0.98, px = uThick * uRes.y * 0.0011 * (0.7 + 0.9 * glow) * 4.0 / p.w, hw = max(px, 1.0) + 1.0;
  p.xy += vec2(-d.y, d.x) * side * hw * 2.0 / uRes * p.w;
  vInfo = vec3(floor(c.w) / 255.0, glow, min(px, 1.0) * clamp(1.6 - 0.22 * (p.w - 2.0), 0.25, 1.4));
  vSide = side * hw; vPxHalf = max(px, 1.0); float e = 2.0 * float(x) / float(uSize.x - 1) - 1.0; vAlong = clamp(0.5 + uReach * e * (0.45 + 0.55 * e * e), 0.0, 1.0);
  vEnd = smoothstep(0.02, 0.34, 1.0 - abs(e)) * smoothstep(0.35, 1.5, p.w);
  gl_Position = p;
}`;
const STRAND_FRAG = `#version 300 es
precision highp float;
in vec3 vInfo; in float vSide; in float vAlong; in float vPxHalf; in float vEnd;
out vec4 fragColor;
uniform vec3 uLow, uMid, uHigh, uLit;
uniform float uGain, uSheen;
void main() {
  float pitch = vInfo.x, glow = vInfo.y;
  vec3 c = pitch < 0.5 ? mix(uLow, uMid, smoothstep(0.0, 1.0, pitch * 2.0)) : mix(uMid, uHigh, smoothstep(0.0, 1.0, pitch * 2.0 - 1.0));
  float a = clamp(vPxHalf + 0.5 - abs(vSide), 0.0, 1.0) * vInfo.z;
  float round_ = 0.55 + 0.45 * (1.0 - vSide * vSide / (vPxHalf * vPxHalf + 1.0));
  vec3 col = c * (0.18 + 0.2 * uSheen) * round_ + mix(c * 1.6, uLit, 0.3) * glow * (0.9 + 1.2 * uSheen);
  a *= mix(0.45, 1.0, smoothstep(0.05, 0.5, vAlong)); // the cord is many strands deep
  a *= vEnd;
  fragColor = vec4(col * a * uGain, a * 0.55);
}`;

const BACK = PRELUDE + `
uniform sampler2D uCloth;
uniform vec3 uBg, uLow, uHigh;
uniform float uAspect, uT;
void main() {
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  // a dark room with a little light in the air
  float a = exp(-dot(q - vec2(-0.30 * uAspect, 0.12), q - vec2(-0.30 * uAspect, 0.12)) * 3.0);
  float b = exp(-dot(q - vec2(0.32 * uAspect, -0.10), q - vec2(0.32 * uAspect, -0.10)) * 2.6);
  vec3 c = uBg * (0.75 + 0.5 * vUv.y) + uLow * 0.018 * a + uHigh * 0.014 * b;
  vec4 k = texture(uCloth, vUv);
  fragColor = vec4(c * (1.0 - k.a) + k.rgb, 1.0);
}`;

interface FormSpec { nu: number; nv: number; sheets: number; wrap?: boolean; along?: boolean; endFade?: boolean; dist: number; fov: number; pitch: number; yaw?: number; at?: V3; gain: number; body: number; threads: number; fit?: number; strands?: boolean; rim?: boolean; cover?: number }
const FORMS: FormSpec[] = [
  { nu: 640, nv: 220, sheets: 2, endFade: true, dist: 4.2, fov: 0.62, pitch: 0.42, gain: 1.05, body: 1, threads: 130 },
  { nu: 760, nv: 64, sheets: 5, endFade: true, dist: 4.4, fov: 0.62, pitch: 0.22, gain: 1, body: 0.75, threads: 34 },
  { nu: 960, nv: 150, sheets: 1, endFade: true, dist: 4.4, fov: 0.62, pitch: 0.0, gain: 1.25, body: 0.6, threads: 300, along: true },
  { nu: 640, nv: 64, sheets: 1, wrap: true, dist: 5.4, fov: 0.62, pitch: 0.15, gain: 1.05, body: 0.9, threads: 38, fit: 1.15 },
  { nu: 56, nv: 44, sheets: 34, dist: 4.6, fov: 0.62, pitch: 1.0, gain: 0.8, body: 0.75, threads: 70, along: true, fit: 1.1, rim: true, cover: 2 },
  { nu: 680, nv: 110, sheets: 1, endFade: true, dist: 4.2, fov: 0.62, pitch: 0.12, gain: 0.75, body: 1, threads: 0, strands: true },
];

const palettes: Palette[] = [
  // background, low, middle, high, lit folds
  { id: 'dusk', name: 'Dusk', colors: ['#0c0912', '#5230b0', '#d2486f', '#f5a04e', '#ffe9cf'], dark: true },
  { id: 'pearl', name: 'Pearl', colors: ['#0b0b0e', '#5f789e', '#b9a3a8', '#f0d2a4', '#fff6e6'], dark: true },
  { id: 'lagoon', name: 'Lagoon', colors: ['#050b10', '#1c5c94', '#23a394', '#cfe08a', '#f4ffe4'], dark: true },
  { id: 'crimson', name: 'Crimson', colors: ['#0e0607', '#7a1430', '#d63a2c', '#f5a65a', '#ffe6c4'], dark: true },
  { id: 'orchid', name: 'Orchid', colors: ['#0a0713', '#3446c0', '#9a4fdc', '#f290c8', '#ffeaf6'], dark: true },
  { id: 'gold', name: 'Gold thread', colors: ['#0a0806', '#8a4c1c', '#cf9030', '#f4db94', '#fff7dc'], dark: true },
];

class Silk implements ArtworkInstance {
  private gl: GL;
  private pPos: Program; private pCloth: Program; private pStrand: Program; private pBack: Program;
  private hear = new Hear(0.42, 0.6);
  private weave: Weave;
  private pos: Target | null = null; private smooth: SmoothTarget | null = null;
  private vao: WebGLVertexArrayObject; private ibo: WebGLBuffer; private count = 0;
  private form = -1; private grid: [number, number, number] = [0, 0, 0];
  private col: [number, number, number][] = [];
  private w = 1; private h = 1;
  private t: number;
  constructor(private ctx: ArtContext) {
    const gl = this.gl = ctx.gl;
    this.pPos = ctx.program('silk.pos', POS);
    this.pCloth = ctx.program('silk.cloth', CLOTH_FRAG, CLOTH_VERT);
    this.pStrand = ctx.program('silk.strand', STRAND_FRAG, STRAND_VERT);
    this.pBack = ctx.program('silk.back', BACK);
    this.weave = new Weave(gl);
    this.vao = gl.createVertexArray()!; this.ibo = gl.createBuffer()!;
    this.t = 20 + (ctx.seed % 1000) * 0.13;
    this.setPalette(palettes[0]);
  }
  setPalette(p: Palette) { this.col = p.colors.map(lin); }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h && this.smooth) return;
    this.w = w; this.h = h; this.smooth?.dispose();
    this.smooth = new SmoothTarget(this.gl, w, h, this.ctx.caps.floatRT, this.ctx.preview || this.ctx.tier < 1 ? 2 : 4);
  }
  private setForm(i: number) {
    if (i === this.form) return;
    this.form = i;
    const gl = this.gl, F = FORMS[i], q = this.ctx.preview ? 0.6 : 1;
    const nu = Math.round(F.nu * q), nv = Math.round(F.nv * q);
    this.grid = [nu, nv, F.sheets];
    this.pos?.dispose();
    this.pos = new Target(gl, nu, nv * F.sheets, true, false, gl.CLAMP_TO_EDGE, true);
    const idx = new Uint32Array((nu - 1) * (nv - 1) * 6);
    let o = 0;
    for (let y = nv - 2; y >= 0; y--) for (let x = 0; x < nu - 1; x++) { const a = y * nu + x; idx[o++] = a; idx[o++] = a + 1; idx[o++] = a + nu; idx[o++] = a + 1; idx[o++] = a + nu + 1; idx[o++] = a + nu; }
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null);
    this.count = o;
  }
  render(f: Frame, out: Target) {
    const gl = this.gl, P = f.params, h = this.hear;
    h.update(f); this.weave.push(h, f.realDt);
    this.setForm(Math.min(FORMS.length - 1, Math.round(P.form ?? 0)));
    const F = FORMS[this.form], [nu, nv, sheets] = this.grid;
    this.t += f.dt * (0.55 + 0.9 * h.energy) * f.motion;
    const zoom = (P.zoom ?? 1) * (f.orbit.zoom ?? 1);
    const narrow = Math.max(1, (F.fit ?? 0) / f.aspect);
    const dist = F.dist * narrow * (f.aspect < 1 ? 1.12 : 1) / zoom;
    const span = Math.tan(F.fov / 2) * F.dist * f.aspect, half = Math.max(span, 1.7) * 3;
    this.pPos.use().tex('uMus', this.weave.tex).f('uHead', this.weave.head).f('uT', this.t)
      .f('uAmp', (P.lift ?? 0.6) * 1.6 * (0.6 + 0.6 * f.shared.lively)).f('uBillow', 0.4 + 1.2 * (P.billow ?? 0.5)).f('uSpan', span)
      .f('uLag', 3.4 - 2.8 * (P.travel ?? 0.5)).f('uHalf', half).i('uForm', this.form).f('uGrid', nu, nv, sheets);
    blit(gl, this.pos);

    const yaw = (F.yaw ?? 0) + 0.7 * Math.sin(f.orbit.yaw), pitch = Math.max(-1.3, Math.min(1.45, F.pitch + ((P.tilt ?? 0.5) - 0.5) * 1.1 + f.orbit.pitch));
    const at: V3 = F.at ?? [0, 0, 0], eye = orbitEye(at, dist, yaw, pitch);
    const vp = mul(perspective(F.fov, f.aspect, 0.1, 40), lookAt(eye, at));
    const c = this.col, S = this.smooth!;
    S.begin(); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (F.strands) {
      const p = this.pStrand.use().tex('uPos', this.pos!.tex).v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uLit', c[4])
        .f('uRes', this.w, this.h).f('uThick', 0.6 + 1.2 * (P.threads ?? 0.4)).f('uGain', F.gain).f('uSheen', P.sheen ?? 0.5).f('uReach', half / (2.6 * span));
      gl.uniformMatrix4fv(p.loc('uVP'), false, vp); gl.uniform3i(p.loc('uSize'), nu, nv, sheets);
      gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, nu * 2, nv); gl.bindVertexArray(null);
    } else {
      const p = this.pCloth.use().tex('uPos', this.pos!.tex).i('uWrap', F.wrap ? 1 : 0)
        .f('uEye', eye[0], eye[1], eye[2]).v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uLit', c[4])
        .f('uSheer', P.sheer ?? 0.6).f('uThreads', P.threads ?? 0.4).f('uSheen', P.sheen ?? 0.5).f('uCount', F.along && F.endFade ? F.threads * half / (1.25 * span) : F.threads).f('uGain', F.gain)
        .f('uAlong', F.along ? 1 : 0).f('uEndFade', F.endFade ? 1 : 0).f('uShimmer', this.weave.high).f('uT', this.t).f('uHaze', dist + 0.6).f('uBody', F.body).f('uRim', F.rim ? 1 : 0).f('uCover', F.cover ?? 1);
      gl.uniformMatrix4fv(p.loc('uVP'), false, vp); gl.uniform3i(p.loc('uSize'), nu, nv, sheets);
      gl.bindVertexArray(this.vao); gl.drawElementsInstanced(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0, sheets); gl.bindVertexArray(null);
    }
    S.end();
    this.pBack.use().tex('uCloth', S.tex).v3('uBg', c[0]).v3('uLow', c[1]).v3('uHigh', c[3]).f('uAspect', f.aspect).f('uT', this.t);
    blit(gl, out);
  }
  dispose() { this.weave.dispose(); this.pos?.dispose(); this.smooth?.dispose(); this.gl.deleteVertexArray(this.vao); this.gl.deleteBuffer(this.ibo); }
}

export const silk: ArtworkDef = {
  id: 'silk',
  name: 'Silk',
  collection: 'Flow',
  blurb: 'Sheets of sheer, glowing silk moving slowly in the dark. Every pitch has its place along the cloth, and each note lifts a fold there that travels through it and settles.',
  palettes,
  roles: ['Background', 'Low notes', 'Middle', 'High notes', 'Lit folds'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'How the silk is hung', min: 0, max: 5, step: 1, default: 0, hidden: true },
    { id: 'lift', label: 'Lift', hint: 'How high a note lifts the cloth', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'billow', label: 'Billow', hint: 'How deeply the cloth folds and rolls by itself', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'travel', label: 'Travel', hint: 'How fast folds run through the cloth', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'sheer', label: 'Sheer', hint: 'From dense satin to a veil you see through', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'threads', label: 'Threads', hint: 'From smooth cloth to single threads', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'sheen', label: 'Sheen', hint: 'How much light the satin catches', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or farther', min: 0.7, max: 1.6, step: 0.01, default: 1, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look along the cloth or down onto it', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.09, vignette: 0.2, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Silk(ctx),
  draggable: true,
  drift: 0.3,
  variants: [
    { name: 'Veil', params: { form: 0 }, palette: 'dusk' },
    { name: 'Ribbons', params: { form: 1 }, palette: 'dusk' },
    { name: 'Curtain', params: { form: 2 }, palette: 'dusk' },
    { name: 'Knot', params: { form: 3 }, palette: 'dusk' },
    { name: 'Rose', params: { form: 4 }, palette: 'dusk' },
    { name: 'Strands', params: { form: 5 }, palette: 'dusk' },
  ],
};
