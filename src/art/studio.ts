// Studio: the instruments of a mixing room on one rack. An analyzer with its
// own history flowing down right under it on the same frequency axis, analog VU
// meters with real needle ballistics, a phosphor scope, and the plain wave.
//
// Every layout is cut from the same grid: one margin all around, one gap between
// plates, every plate the same material with its label in the same corner, and
// every edge on a whole pixel. Positions are never set by hand: a layout only
// says how rows and columns divide (see `plan`).

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env, SPEC_N, WAVE_N } from '../audio/features';
import { blendOff, blendPremul } from './lib/gfx';

const HIST = 512;   // spectrogram columns

// The instruments, one small program each (one program with all of them took over a second to compile on Windows).
// They draw over the backdrop, with premultiplied alpha, only inside their own rectangle.
const HEAD = PRELUDE + `
uniform sampler2D uHist, uWave, uLabels;
uniform float uAspect, uHead, uDark;
uniform float uSpec[${SPEC_N}];
uniform float uPeak[${SPEC_N}];
uniform vec3 uBg, uLine, uFill, uHot, uGrid;
const float PI = 3.14159265;
float specAt(float u, int which) {
  float fx = clamp(u, 0.0, 1.0) * ${(SPEC_N - 1).toFixed(1)} - 0.001;
  int i = int(fx);
  float t = fx - float(i);
  // a smooth curve through four neighbors, so there are no steps between the bands
  int a = max(i - 1, 0), c = min(i + 1, ${SPEC_N - 1}), d = min(i + 2, ${SPEC_N - 1});
  vec4 v = which == 0 ? vec4(uSpec[a], uSpec[i], uSpec[c], uSpec[d]) : vec4(uPeak[a], uPeak[i], uPeak[c], uPeak[d]);
  float t2 = t * t, t3 = t2 * t;
  return dot(v, vec4(1.0 - 3.0 * t + 3.0 * t2 - t3, 4.0 - 6.0 * t2 + 3.0 * t3, 1.0 + 3.0 * t + 3.0 * t2 - 3.0 * t3, t3)) / 6.0;
}
vec3 heat(float v) {
  v = clamp(v, 0.0, 1.0);
  vec3 c = mix(uBg, uFill, smoothstep(0.0, 0.4, v));
  c = mix(c, uLine, smoothstep(0.35, 0.75, v));
  return mix(c, uHot, smoothstep(0.75, 1.0, v));
}
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float cover(float d, float px) { return 1.0 - smoothstep(-px, px, d); }
vec4 over(vec4 c, vec3 v, float a) { a = clamp(a, 0.0, 1.0); return c * (1.0 - a) + vec4(v * a, a); }
`;
const QUAD = `#version 300 es
uniform vec4 uRect;
uniform float uAspect;
out vec2 vUv;
void main() {
  vec2 c = vec2(gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4 ? 1.0 : 0.0, gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5 ? 1.0 : 0.0);
  vUv = mix(uRect.xy, uRect.zw, c) / vec2(uAspect, 1.0);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;
const MAIN = (call: string) => `
uniform vec4 uBox;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  fragColor = ${call};
}`;
const PLATE = HEAD + `
// the plate every instrument sits in: a shade lighter than the room, lit a little from above, with a hairline edge
vec4 plate(vec2 p, vec4 B, float px) {
  vec2 q = (p - B.xy) / (B.zw - B.xy);
  vec3 v = uDark > 0.5 ? uBg * (1.25 + 0.35 * q.y) + uGrid * 0.006 : mix(uBg, vec3(1.0, 0.985, 0.95), 0.16 + 0.12 * q.y);
  float e = min(min(p.x - B.x, B.z - p.x), min(p.y - B.y, B.w - p.y));
  return vec4(mix(v, uGrid, (1.0 - step(px, e)) * (uDark > 0.5 ? 0.20 + 0.10 * q.y : 0.34)), 1.0);
}
` + MAIN('plate(p, uBox, fwidth(p.y))');
const VU = HEAD + `
uniform float uNeedle;
// an analog VU meter: the whole plate is its backlit face, with a scale, a red zone and a needle
vec4 vu(vec2 p, vec4 B, float px) {
  vec2 hb = (B.zw - B.xy) * 0.5, c = (B.xy + B.zw) * 0.5, l = p - c;
  float S = min(hb.x * 0.72, hb.y * 0.88);
  // a lamp at the foot of the face: bright in the middle, falling off into the corners
  float fall = length((l - vec2(0.0, -hb.y * 0.45)) / vec2(hb.x * 1.25, hb.y * 1.75));
  vec3 face = uDark > 0.5 ? mix(uHot, vec3(1.0, 0.90, 0.72), 0.62) * mix(0.82, 0.16, smoothstep(0.0, 1.0, fall)) : mix(uBg, vec3(1.0, 0.985, 0.95), 0.42) * mix(1.0, 0.90, smoothstep(0.2, 1.0, fall));
  vec4 col = vec4(face, 1.0);
  vec3 ink = vec3(0.030, 0.024, 0.020), red = vec3(0.56, 0.075, 0.035);
  vec2 piv = c + vec2(0.0, -hb.y * 0.5 - S * 0.72), q = p - piv;
  float r = length(q), ang = atan(q.x, q.y), Rs = S * 1.62 + hb.y * 0.10;
  float range = asin(min(0.9, S * 1.06 / Rs)), zero = range * 0.42, line = max(px * 0.65, S * 0.0045);
  float on = step(abs(ang), range);
  col = over(col, ink, cover(abs(r - Rs) - line, px) * on * step(ang, zero));
  col = over(col, red, cover(abs(r - Rs - S * 0.022) - S * 0.022, px) * on * step(zero, ang));
  for (int k = 0; k < 21 + uZero_; k++) {
    float a = range * (float(k) / 10.0 - 1.0), big = float(k % 4 == 0);
    vec2 dir = vec2(sin(a), cos(a));
    col = over(col, a > zero + 0.01 ? red : ink, cover(seg(q, dir * Rs, dir * (Rs + S * mix(0.06, 0.12, big))) - line * mix(0.8, 1.5, big), px));
  }
  float na = range * (2.0 * clamp(uNeedle, -0.03, 1.05) - 1.0);
  vec2 nd = vec2(sin(na), cos(na));
  vec2 n0 = nd * S * 0.4, n1 = nd * (Rs + S * 0.10);
  col = over(col, ink, (1.0 - smoothstep(0.0, S * 0.035, seg(q - vec2(S * 0.03, -S * 0.02), n0, n1))) * 0.16);
  float w = mix(S * 0.014, S * 0.006, clamp((r - S * 0.4) / (Rs - S * 0.4), 0.0, 1.0));
  col = over(col, ink, cover(seg(q, n0, n1) - max(w, px * 0.7), px));
  // the cover over its foot
  float pv = length(q) - S * 0.62;
  col = over(col, ink, (1.0 - smoothstep(0.0, S * 0.10, pv)) * 0.22);
  col = over(col, uDark > 0.5 ? uBg * 0.8 + 0.002 : vec3(0.045, 0.040, 0.036), cover(pv, px));
  col = over(col, mix(uHot, uGrid, 0.6), cover(abs(pv + px * 1.5) - px * 0.5, px) * 0.16);
  // the same hairline edge as every other plate
  float e = min(min(p.x - B.x, B.z - p.x), min(p.y - B.y, B.w - p.y));
  return over(col, uDark > 0.5 ? uBg : uGrid, (1.0 - step(px, e)) * (uDark > 0.5 ? 0.6 : 0.34));
}
` + MAIN('vu(p, uBox, fwidth(p.y))');
const SCOPE = HEAD + `
// a round scope: the wave runs around a ring, with the spectrum as fine ticks outside it
vec4 scope(vec2 p, vec4 B, float px) {
  vec4 col = vec4(0.0);
  vec2 d = p - (B.xy + B.zw) * 0.5;
  float R = min(B.z - B.x, B.w - B.y) * 0.5 / 1.46, r = length(d);
  if (r > R * 1.5) return col;
  float th = atan(d.y, d.x), s = th / (2.0 * PI) + 0.5;
  col = over(col, uGrid, cover(abs(r - R) - px * 0.5, px) * 0.22);
  col = over(col, uGrid, cover(abs(r - R * 0.62) - px * 0.5, px) * 0.13);
  col = over(col, uGrid, cover(min(abs(d.x), abs(d.y)) - px * 0.5, px) * step(r, R) * 0.10);
  // mirrored around the ring so the trace closes on itself
  float w = texture(uWave, vec2(1.0 - abs(2.0 * s - 1.0), 0.5)).r * 2.0 - 1.0;
  float tr = R * (0.62 + w * 0.28), dl = abs(r - tr), aa = px * 1.3 + 0.7 * (abs(dFdx(tr)) + abs(dFdy(tr)));
  float in1 = 1.0 - smoothstep(0.0, R * 0.62, abs(r - tr)) ;
  col = over(col, uFill, step(r, tr) * 0.22 * smoothstep(R * 0.15, R * 0.75, r));
  if (uDark > 0.5) col.rgb += uLine * (0.30 * exp(-dl / (R * 0.022)) + 0.07 * exp(-dl / (R * 0.10))) * in1;
  col = over(col, uDark > 0.5 ? mix(uLine, vec3(1.0), 0.3) : uLine, cover(dl - px * 0.8, aa));
  // the spectrum outside, mirrored, bass at the bottom
  float m = abs(fract(s + 0.25) - 0.5) * 2.0, k = (floor(m * 60.0) + 0.5) / 60.0;
  float v = specAt(k, 0), pk = specAt(k, 1), arc = PI / 60.0 * r, x = abs(fract(m * 60.0) - 0.5) * arc;
  float bar = cover(x - arc * 0.27, px * 0.8), r0 = R * 1.05;
  col = over(col, uGrid, bar * cover(abs(r - r0 - R * 0.008) - R * 0.008, px) * 0.35);
  col = over(col, mix(uFill, uLine, smoothstep(0.0, 0.7, (r - r0) / (R * 0.38))), bar * cover(r - r0 - R * 0.38 * v, px) * step(r0, r));
  col = over(col, uHot, bar * cover(abs(r - r0 - R * (0.38 * pk + 0.02)) - max(px * 0.8, R * 0.005), px) * step(0.03, pk) * 0.9);
  return col;
}
` + MAIN('scope(p, uBox, fwidth(p.y))');
const ANALYSER = HEAD + `
// the analyzer: a filled curve over a hairline log grid, with a fine line that holds the peaks
vec4 analyser(vec2 p, vec4 B, float px) {
  vec4 col = vec4(0.0);
  vec2 sz = B.zw - B.xy, q = (p - B.xy) / sz;
  for (int k = 0; k < 8 + uZero_; k++) {
    float hz = k == 0 ? 50.0 : k == 1 ? 100.0 : k == 2 ? 200.0 : k == 3 ? 500.0 : k == 4 ? 1000.0 : k == 5 ? 2000.0 : k == 6 ? 5000.0 : 10000.0;
    col = over(col, uGrid, cover(abs(q.x - log(hz / 40.0) / log(350.0)) * sz.x - px * 0.5, px * 0.8) * (k == 1 || k == 4 || k == 7 ? 0.20 : 0.07));
  }
  for (int k = 0; k < 5 + uZero_; k++) col = over(col, uGrid, cover(abs(q.y - float(k) * 0.25) * sz.y - px * 0.5, px * 0.8) * (k == 0 ? 0.28 : 0.07));
  float v = specAt(q.x, 0) * 0.94, pk = specAt(q.x, 1) * 0.94;
  float y = q.y * sz.y, vy = v * sz.y, py = pk * sz.y, ends = smoothstep(0.0, 0.012, q.x) * smoothstep(1.0, 0.988, q.x);
  vy *= ends; py *= ends;
  float sl = length(vec2(1.0, dFdx(vy) / px)), sp = length(vec2(1.0, dFdx(py) / px));
  col = over(col, mix(uFill, uLine, 0.35 * smoothstep(0.3, 1.0, q.y)), step(y, vy) * mix(0.10, 0.72, clamp(y / max(vy, 1e-4), 0.0, 1.0)));
  float dl = abs(y - vy) / sl, gl = abs(y - vy) / min(sl, 1.6);
  if (uDark > 0.5) col.rgb += uLine * (0.20 * exp(-gl / 0.006) + 0.05 * exp(-gl / 0.022));
  col = over(col, uDark > 0.5 ? mix(uLine, vec3(1.0), 0.15) : uLine, cover(dl - px * 0.8, px));
  col = over(col, uHot, cover(abs(y - py) / sp - px * 0.45, px) * 0.75);
  return col;
}
` + MAIN('analyser(p, uBox, fwidth(p.y))');
const SPECTROGRAM = HEAD + `
// the history: the same frequencies as the analyzer above it, flowing down as they get older
float cell(float x, float t) {
  float fx = clamp(x, 0.0, 1.0) * ${(SPEC_N - 1).toFixed(1)}, i = floor(fx), k = fx - i;
  k = k * k * (3.0 - 2.0 * k);
  return mix(texture(uHist, vec2((i + 0.5) / ${SPEC_N.toFixed(1)}, t)).r, texture(uHist, vec2((min(i + 1.0, ${(SPEC_N - 1).toFixed(1)}) + 0.5) / ${SPEC_N.toFixed(1)}, t)).r, k);
}
vec4 spectrogram(vec2 p, vec4 B, float px) {
  vec2 q = (p - B.xy) / (B.zw - B.xy);
  float ago = 1.0 - q.y, t = fract(uHead / ${HIST.toFixed(1)} - ago * 0.985 - 0.004);
  float e = 1.2 / ${HIST.toFixed(1)}, v = 0.5 * cell(q.x, t) + 0.25 * (cell(q.x, t - e) + cell(q.x, t + e));
  v *= smoothstep(1.0, 0.55, ago);
  vec3 h = uDark > 0.5 ? heat(v) : mix(mix(uBg, vec3(1.0), 0.26), mix(uFill, uLine, smoothstep(0.3, 0.9, v)), smoothstep(0.04, 0.55, v));
  vec4 col = vec4(h, 1.0) * smoothstep(0.02, 0.16, v);
  for (int k = 0; k < 3 + uZero_; k++) {
    float hz = k == 0 ? 100.0 : k == 1 ? 1000.0 : 10000.0;
    col = over(col, uGrid, cover(abs(q.x - log(hz / 40.0) / log(350.0)) * (B.z - B.x) - px * 0.5, px * 0.8) * 0.14);
  }
  return col;
}
` + MAIN('spectrogram(p, uBox, fwidth(p.y))');
const WAVE = HEAD + `
// the plain wave, left to right, on a graticule
vec4 wave(vec2 p, vec4 B, float px) {
  vec4 col = vec4(0.0);
  vec2 sz = B.zw - B.xy, q = (p - B.xy) / sz;
  for (int k = 0; k < 11 + uZero_; k++) col = over(col, uGrid, cover(abs(q.x - float(k) * 0.1) * sz.x - px * 0.5, px * 0.8) * 0.07);
  col = over(col, uGrid, cover(abs(q.y - 0.5) * sz.y - px * 0.5, px * 0.8) * 0.24);
  float ends = smoothstep(0.0, 0.06, q.x) * smoothstep(1.0, 0.94, q.x);
  float w = (texture(uWave, vec2(0.15 + 0.7 * q.x, 0.5)).r - 0.5) * ends, y = (q.y - 0.5) * sz.y, wy = w * sz.y * 0.92;
  float sl = length(vec2(1.0, dFdx(wy) / px)), dl = abs(y - wy) / sl, gl = abs(y - wy) / min(sl, 1.6);
  col = over(col, uFill, step(abs(y - wy * 0.5), abs(wy) * 0.5) * 0.30);
  if (uDark > 0.5) col.rgb += uLine * (0.28 * exp(-gl / 0.005) + 0.06 * exp(-gl / 0.02));
  return over(col, uDark > 0.5 ? mix(uLine, vec3(1.0), 0.3) : uLine, cover(dl - px * 0.8, px));
}
` + MAIN('wave(p, uBox, fwidth(p.y))');
const BACK = PRELUDE + `
uniform float uAspect;
uniform vec3 uBg;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  fragColor = vec4(uBg * (0.80 + 0.22 * smoothstep(1.1, 0.0, length((p - vec2(uAspect * 0.5, 0.55)) * vec2(0.6, 1.0)))), 1.0);
}`;
const LABELS = PRELUDE + `
uniform sampler2D uLabels;
void main() {
  vec4 t = texture(uLabels, vUv);
  vec3 c = t.a > 0.001 ? t.rgb / t.a : vec3(0.0);
  fragColor = vec4(c * c * (0.3 + 0.7 * c) * t.a, t.a);
}`;

const palettes: Palette[] = [
  // background, line, fill, hot (also the VU faces' backlight), grid
  { id: 'console', name: 'Console', colors: ['#0b0c0d', '#7fe0c8', '#22566e', '#ffc27a', '#8c938f'], dark: true },
  { id: 'walnut', name: 'Walnut', colors: ['#0e0a07', '#ffcf8a', '#6a3a18', '#ffd99a', '#a08a70'], dark: true },
  { id: 'magma', name: 'Magma', colors: ['#09060b', '#ff9a5a', '#5a2070', '#ffe2a0', '#9a8fa0'], dark: true },
  { id: 'ice', name: 'Ice', colors: ['#060a0e', '#9adcff', '#1f4f7a', '#e8f4ff', '#8aa0b0'], dark: true },
  { id: 'paper', name: 'Paper', colors: ['#efe8da', '#1d3557', '#9ab0c0', '#b5442b', '#6a6560'] },
]

function makeTex(gl: WebGL2RenderingContext, w: number, h: number) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  return t;
}

type Kind = 'vu' | 'scope' | 'spectrum' | 'history' | 'wave';
interface Plate { kind: Kind; box: [number, number, number, number]; i: number }
const VU_NAMES = ['LOW', 'LOW MID', 'HIGH MID', 'HIGH'];
const GAP = 0.02, MARGIN = 0.07;

/** Which plate goes where (frame units, y up). A layout only says how rows and columns divide the frame. */
function plan(layout: number, A: number): Plate[] {
  const out: Plate[] = [], up = A < 1, mx = up ? A * 0.07 : MARGIN, W = A - 2 * mx, top = 1 - MARGIN, H = 1 - 2 * MARGIN;
  type Cell = [Kind, number?];
  // one row of equal plates, its top at y
  const row = (x: number, y: number, w: number, h: number, cells: Cell[]) => { const cw = (w - GAP * (cells.length - 1)) / cells.length; cells.forEach(([kind, i = 0], k) => { const x0 = x + k * (cw + GAP); out.push({ kind, i, box: [x0, y - h, x0 + cw, y] }); }); };
  // rows under each other: shares of the height that is left after the gaps
  const stack = (x: number, w: number, y: number, h: number, rows: [number, Cell[]][]) => { const sum = rows.reduce((a, q) => a + q[0], 0), free = h - GAP * (rows.length - 1); for (const [share, cells] of rows) { const rh = free * share / sum; row(x, y, w, rh, cells); y -= rh + GAP; } };
  const four: Cell[] = [['vu', 0], ['vu', 1], ['vu', 2], ['vu', 3]], lo = four.slice(0, 2), hi = four.slice(2);
  if (layout === 1) stack(mx, W, top, H, up ? four.map((c) => [1, [c]] as [number, Cell[]]) : [[1, lo], [1, hi]]);
  else if (layout === 2 && !up && A > 1.35) {
    const side = (W - H - 2 * GAP) / 2, vh = Math.min(side * 0.68, H * 0.24), rest = H - 2 * vh - 2 * GAP;
    stack(mx, side, top, H, [[vh, [['vu', 0]]], [vh, [['vu', 1]]], [rest, [['history']]]]);
    row(mx + side + GAP, top, H, H, [['scope']]);
    stack(mx + side + H + 2 * GAP, side, top, H, [[vh, [['vu', 2]]], [vh, [['vu', 3]]], [rest, [['spectrum']]]]);
  } else if (layout === 2) { const sq = Math.min(W, H * 0.62), rest = H - sq - GAP; stack(mx, W, top, H, [[rest * 0.45, [['spectrum']]], [sq, [['scope']]], [rest * 0.55, up ? lo : four]]); }
  else if (layout === 3) stack(mx, W, top, H, [[0.3, [['spectrum']]], [0.7, [['history']]]]);
  else if (layout === 4) stack(mx, W, top, H, up ? [[0.15, lo], [0.15, hi], [0.17, [['wave']]], [0.23, [['spectrum']]], [0.3, [['history']]]] : [[0.29, four], [0.19, [['wave']]], [0.25, [['spectrum']]], [0.27, [['history']]]]);
  else if (up) stack(mx, W, top, H, [[0.19, [['spectrum']]], [0.19, [['history']]], [0.34, [['scope']]], [0.14, lo], [0.14, hi]]);
  else {
    const rw = Math.min(0.47, W * 0.34), lw = W - rw - GAP, vh = (H - rw - 2 * GAP) / 2;
    stack(mx, lw, top, H, [[rw, [['spectrum']]], [H - rw - GAP, [['history']]]]);
    stack(mx + lw + GAP, rw, top, H, [[rw, [['scope']]], [vh, lo], [vh, hi]]);
  }
  return out;
}

class Studio implements ArtworkInstance {
  private pPlate: Program; private pWave: Program; private plates: Plate[] = []; private pBack: Program; private pVu: Program; private pScope: Program; private pAn: Program; private pSp: Program; private pLab: Program;
  private norm = 0.6;
  private hist: WebGLTexture; private wave: WebGLTexture; private labels: WebGLTexture;
  private head = 0;
  private row = new Uint8Array(SPEC_N);
  private wrow = new Uint8Array(WAVE_N);
  private sm = new Float32Array(SPEC_N);
  private pk = new Float32Array(SPEC_N);
  private acc = 0;
  private pal = palettes[0];
  private labelsFor = '';
  private size = [1, 1];
  // VU needles: position and velocity, a damped spring like a real meter movement
  private nPos = new Float32Array(4); private nVel = new Float32Array(4);
  private needles = new Float32Array(4);
  private wGain = 1;
  constructor(private ctx: ArtContext) {
    this.pBack = ctx.program('studio.back', BACK);
    this.pPlate = ctx.program('studio.plate', PLATE, QUAD);
    this.pWave = ctx.program('studio.wave', WAVE, QUAD);
    this.pVu = ctx.program('studio.vu', VU, QUAD);
    this.pScope = ctx.program('studio.scope', SCOPE, QUAD);
    this.pAn = ctx.program('studio.analyzer', ANALYSER, QUAD);
    this.pSp = ctx.program('studio.spectrogram', SPECTROGRAM, QUAD);
    this.pLab = ctx.program('studio.labels', LABELS);
    const gl = ctx.gl;
    this.hist = makeTex(gl, SPEC_N, HIST);
    this.wave = makeTex(gl, WAVE_N, 1);
    this.labels = gl.createTexture()!;
  }
  private px = 1;
  resize(w: number, h: number, pxPerCss: number) { this.size = [w, h]; this.px = pxPerCss; }
  /** Where the picture inside a plate goes: under its label, above the numbers. */
  private inner(q: Plate): [number, number, number, number] {
    const [x0, y0, x1, y1] = q.box, p = 0.016;
    if (q.kind === 'spectrum') return [x0 + p, y0 + 0.034, x1 - p, y1 - 0.042];
    if (q.kind === 'history') return [x0 + p, y0 + p, x1 - p, y1 - 0.042];
    if (q.kind === 'wave') return [x0 + p, y0 + p, x1 - p, y1 - 0.036];
    return [x0, y0, x1, y1];
  }
  /** The plates of this layout on whole pixels, and their labels, drawn once per size, layout and palette. */
  private layOut(layout: number, px: number) {
    const [w, h] = this.size, key = `${w}x${h}:${layout}:${this.pal.colors.join()}:${document.fonts?.status}`;
    if (key === this.labelsFor) return;
    this.labelsFor = key;
    const A = w / h, snap = (v: number) => Math.round(v * h) / h;
    this.plates = plan(layout, A).map((q) => ({ ...q, box: q.box.map(snap) as Plate['box'] }));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!, X = (x: number) => x * h, Y = (y: number) => (1 - y) * h;
    const fs = Math.max(8 * px, h * 0.0135), pad = 0.016;
    const font = (k: number, sp: number) => { g.font = `500 ${fs * k}px "Hanken Grotesk", system-ui, sans-serif`; (g as unknown as { letterSpacing: string }).letterSpacing = `${fs * k * sp}px`; };
    const dim = this.pal.colors[4];
    for (const q of this.plates) {
      const [x0, y0, x1, y1] = q.box;
      font(1, 0.14); g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = dim; g.globalAlpha = 0.95;
      if (q.kind === 'vu') {
        // printed on the face, as on a real meter: its name, and the scale
        g.fillStyle = this.pal.dark ? '#171310' : '#2a2724'; g.globalAlpha = 0.9;
        g.fillText(VU_NAMES[q.i], X(x0 + pad), Y(y1 - pad));
        const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, S = Math.min(hx * 0.72, hy * 0.88), Rs = S * 1.62 + hy * 0.1, range = Math.asin(Math.min(0.9, S * 1.06 / Rs)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - hy * 0.5 - S * 0.72;
        const k = Math.min(1, S * h * 0.105 / fs);
        if (S * h * 0.105 > 6.5 * px) { font(k, 0); g.textAlign = 'center'; g.textBaseline = 'middle'; ['20', '10', '5', '0', '3'].forEach((t, j) => { const a = range * [-1, -0.6, -0.2, 0.42, 1][j]; g.fillStyle = j > 2 ? '#8f2a18' : this.pal.dark ? '#171310' : '#2a2724'; g.fillText(t, X(cx + Math.sin(a) * (Rs - S * 0.12)), Y(cy + Math.cos(a) * (Rs - S * 0.12))); }); }
        continue;
      }
      g.fillText({ scope: 'SCOPE', spectrum: 'SPECTRUM', history: 'HISTORY', wave: 'WAVE', vu: '' }[q.kind], X(x0 + pad), Y(y1 - pad));
      if (q.kind === 'spectrum') {
        const b = this.inner(q); font(0.9, 0.08); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.globalAlpha = 0.75;
        const wide = b[2] - b[0] > 0.6;
        for (const [hz, t] of (wide ? [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k']] : [[100, '100'], [1000, '1k'], [10000, '10k']]) as [number, string][]) g.fillText(t, X(b[0] + (b[2] - b[0]) * Math.log(hz / 40) / Math.log(350)), Y(y0 + 0.0125));
      }
    }
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.labels);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl;
    const a = f.audio;
    const lively = 0.5 + f.shared.lively;
    const layout = Math.round(f.params.layout ?? 0);
    this.layOut(layout, this.px);
    // the scale follows the loudest band of the last seconds, so the curves use their height
    let top = 0;
    for (let k = 0; k < SPEC_N; k++) top = Math.max(top, a.spectrum[k]);
    this.norm = Math.max(0.3, env(this.norm, top, f.realDt, 0.25, 6));
    const gain = lively * 0.85 * (0.45 + 0.8 * (f.params.level ?? 0.5)) / this.norm, drop = 0.03 + 0.36 * Math.pow(1 - (f.params.hold ?? 0.5), 2);
    for (let k = 0; k < SPEC_N; k++) {
      this.sm[k] = env(this.sm[k], Math.min(1, a.spectrum[k] * gain), f.realDt, 0.025, 0.16);
      this.pk[k] = Math.max(this.sm[k], this.pk[k] - f.realDt * drop);
    }
    // the needles: each register drives a meter; a spring with a little overshoot, like a VU movement
    const ranges = [[0, 8], [8, 24], [24, 42], [42, 64]];
    const dt = Math.min(f.realDt, 0.05), stiff = 220 * Math.pow(0.08, f.params.weight ?? 0.45), damp = 1.45 * Math.sqrt(stiff);
    for (let i = 0; i < 4; i++) {
      let v = 0;
      for (let k = ranges[i][0]; k < ranges[i][1]; k++) v += a.spectrum[k];
      v = Math.min(1.05, (v / (ranges[i][1] - ranges[i][0])) * lively * 0.92 / this.norm);
      for (let s = 0; s < 4; s++) { this.nVel[i] += ((v - this.nPos[i]) * stiff - this.nVel[i] * damp) * dt / 4; this.nPos[i] += this.nVel[i] * dt / 4; }
      this.needles[i] = this.nPos[i];
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // spectrogram: the last seconds, a column at a time
    this.acc += f.realDt;
    const step = (f.params.history ?? 8) / HIST;
    while (this.acc > step) {
      this.acc -= step;
      for (let k = 0; k < SPEC_N; k++) this.row[k] = Math.round(Math.min(1, a.spectrum[k] * gain * 0.92) * 255);
      gl.bindTexture(gl.TEXTURE_2D, this.hist);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.head % HIST, SPEC_N, 1, gl.RED, gl.UNSIGNED_BYTE, this.row);
      this.head++;
    }
    // the scope auto-gains (like a scope's trigger level), so quiet passages still draw a clear trace
    let rms = 0;
    for (let i = 0; i < WAVE_N; i++) rms += a.wave[i] * a.wave[i];
    rms = Math.sqrt(rms / WAVE_N);
    this.wGain = env(this.wGain, 0.45 / Math.max(rms * 1.6, 0.06), f.realDt, 0.3, 1.5);
    for (let i = 0; i < WAVE_N; i++) this.wrow[i] = Math.round((Math.tanh(a.wave[i] * this.wGain) * 0.5 + 0.5) * 255);
    gl.bindTexture(gl.TEXTURE_2D, this.wave);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WAVE_N, 1, gl.RED, gl.UNSIGNED_BYTE, this.wrow);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    const c = this.pal.colors.map(lin);
    const A = f.aspect;
    this.pBack.use().f('uAspect', A).v3('uBg', c[0]);
    blit(gl, out);
    blendPremul(gl);
    const draw = (p: Program, rect: number[], box: number[], needle = 0) => {
      p.use().f('uAspect', A).f('uDark', this.pal.dark ? 1 : 0).f('uRect', rect[0], rect[1], rect[2], rect[3]).f('uBox', box[0], box[1], box[2], box[3])
        .v3('uBg', c[0]).v3('uLine', c[1]).v3('uFill', c[2]).v3('uHot', c[3]).v3('uGrid', c[4]);
      if (p === this.pVu) p.f('uNeedle', needle);
      if (p === this.pSp) p.tex('uHist', this.hist).f('uHead', (this.head + Math.min(1, this.acc / step)) % HIST);
      if (p === this.pScope || p === this.pWave) p.tex('uWave', this.wave);
      if (p === this.pScope || p === this.pAn) p.fv('uSpec', this.sm).fv('uPeak', this.pk);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    for (const q of this.plates) {
      if (q.kind === 'vu') { draw(this.pVu, q.box, q.box, this.needles[q.i]); continue; }
      draw(this.pPlate, q.box, q.box);
      const b = this.inner(q);
      draw(q.kind === 'scope' ? this.pScope : q.kind === 'spectrum' ? this.pAn : q.kind === 'history' ? this.pSp : this.pWave, b, b);
    }
    this.pLab.use().tex('uLabels', this.labels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    blendOff(gl);
  }
  dispose() {
    const gl = this.ctx.gl;
    for (const t of [this.hist, this.wave, this.labels]) gl.deleteTexture(t);
  }
}

export const studio: ArtworkDef = {
  id: 'studio',
  name: 'Studio',
  collection: 'Meters',
  blurb: 'The instruments you\'d find in a mixing room, all showing the same song: VU meters with swinging needles, a scope, an analyzer and a history of the last few seconds.',
  palettes,
  roles: ['Background', 'Line', 'Fill', 'Hot', 'Grid'],
  tint: 1,
  controls: [
    { id: 'layout', label: 'Layout', hint: 'Which instruments fill the screen', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => ['Console', 'Meter bridge', 'Scope', 'Waterfall', 'Rack'][Math.round(v)] ?? '' },
    { id: 'level', label: 'Level', hint: 'How high the curves reach', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'hold', label: 'Peak hold', hint: 'How long the fine peak line stays up', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Needle weight', hint: 'Light needles jump, heavy ones swing slowly', min: 0, max: 1, step: 0.01, default: 0.45, when: (p) => Math.round(p.layout ?? 0) !== 3 },
    { id: 'history', label: 'History', hint: 'How many seconds the spectrogram shows', min: 4, max: 30, step: 1, default: 8, format: (v) => Math.round(v) + ' s', when: (p) => Math.round(p.layout ?? 0) !== 1 },
  ],
  finish: { grain: 0.03, bloom: 0.05, vignette: 0.1, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Studio(ctx),
  variants: [
    { name: 'Console', params: { layout: 0 }, palette: 'console' },
    { name: 'Meter bridge', params: { layout: 1 }, palette: 'walnut' },
    { name: 'Scope', params: { layout: 2 }, palette: 'console' },
    { name: 'Waterfall', params: { layout: 3 }, palette: 'magma' },
    { name: 'Rack', params: { layout: 4 }, palette: 'walnut' },
    { name: 'Ice console', params: { layout: 0 }, palette: 'ice' },
    { name: 'Paper meters', params: { layout: 1 }, palette: 'paper' },
  ],
};
