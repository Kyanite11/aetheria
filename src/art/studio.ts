// Studio — the instruments of a mixing room, made beautiful: an analyser with
// peak hold over a hairline log grid, a rounded spectrogram window, analog VU
// meters with backlit faces and real needle ballistics, and a circular
// phosphor oscilloscope ringed by the spectrum. Everything you see is
// literally the sound.
//
// Layouts (structure, not colour):
//   Console      — analyser, spectrogram, two VU meters and the scope
//   Meter bridge — four large VU meters, one per register, over the analyser
//   Scope        — one large phosphor ring
//   Waterfall    — the spectrogram fills the frame under the analyser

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
  float a = which == 0 ? uSpec[i] : uPeak[i];
  float b = which == 0 ? uSpec[min(i + 1, ${SPEC_N - 1})] : uPeak[min(i + 1, ${SPEC_N - 1})];
  return mix(a, b, t * t * (3.0 - 2.0 * t));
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
const VU = HEAD + `
// an analog VU meter: a backlit face, a scale with a red zone, a needle with its shadow
vec4 vu(vec4 col, vec2 p, vec2 c, float size, float needle, float px) {
  vec2 hb = vec2(size * 0.5, size * 0.34);
  float d = sdBox(p - c, hb, size * 0.03);
  if (d > size * 0.06) return col;
  // a dark bezel with a soft shadow, a fine bright edge on its upper side, then the face
  col = over(col, uBg * 0.5, cover(d - size * 0.03, size * 0.03) * 0.7);
  col = over(col, uDark > 0.5 ? uBg * 0.7 + 0.004 : uGrid * 0.35, cover(d - size * 0.016, px));
  col = over(col, uGrid * 0.6, cover(abs(d - size * 0.016) - px * 0.4, px) * (0.12 + 0.5 * smoothstep(-0.2, 1.0, (p.y - c.y) / hb.y)));
  vec3 face = uDark > 0.5 ? mix(uHot, vec3(1.0, 0.97, 0.9), 0.45) : mix(uBg, vec3(1.0), 0.55);
  float glow = 1.0 - 0.35 * length((p - c - vec2(0.0, -hb.y * 0.3)) / hb);
  face *= 0.72 + 0.3 * glow;
  float inFace = cover(d, px);
  col = over(col, face, inFace);
  col = over(col, uBg * 0.5, cover(abs(d) - px * 0.8, px) * 0.9);
  if (inFace < 0.01) return col;
  vec3 ink = vec3(0.09, 0.08, 0.07);
  vec3 red = vec3(0.72, 0.16, 0.1);
  vec2 piv = c + vec2(0.0, -hb.y * 1.05);
  vec2 q = p - piv;
  float r = length(q);
  float ang = atan(q.x, q.y);            // 0 straight up
  float Rs = hb.y * 1.62;
  float range = 0.82;
  // the scale arc, red past the zero mark
  float arc = abs(r - Rs) - px * 0.7;
  float onArc = step(abs(ang), range);
  col = over(col, ink, cover(arc, px) * onArc * step(ang, range * 0.42) * inFace);
  col = over(col, red, cover(abs(r - Rs - size * 0.012) - size * 0.009, px) * onArc * step(range * 0.42, ang) * inFace);
  // ticks
  for (int k = 0; k < 13 + uZero_; k++) {
    float a = -range + 2.0 * range * float(k) / 12.0;
    vec2 dir = vec2(sin(a), cos(a));
    float len = (k % 2 == 0) ? size * 0.05 : size * 0.028;
    float t = seg(q, dir * Rs, dir * (Rs + len)) - px * (k % 2 == 0 ? 1.0 : 0.7);
    col = over(col, a > range * 0.42 ? red : ink, cover(t, px) * inFace);
  }
  // the needle (and its faint shadow on the face)
  float na = -range + 2.0 * range * clamp(needle, -0.02, 1.04);
  vec2 nd = vec2(sin(na), cos(na));
  float nl = seg(q, nd * hb.y * 0.35, nd * (Rs + size * 0.07));
  col = over(col, ink * 0.5 + face * 0.5, cover(seg(q - vec2(size * 0.012, -size * 0.01), nd * hb.y * 0.35, nd * (Rs + size * 0.07)) - px * 1.5, px * 3.0) * 0.25 * inFace);
  col = over(col, ink, cover(nl - px * 1.1, px) * inFace);
  // the cover over the needle's pivot
  float pv = length((p - c - vec2(0.0, -hb.y * 1.28)) * vec2(0.62, 1.0)) - hb.y * 0.56;
  col = over(col, face * 0.62, cover(pv - size * 0.008, size * 0.02) * 0.5 * inFace);
  col = over(col, vec3(0.022, 0.020, 0.018), cover(pv, px) * inFace);
  // the glass: a soft diagonal sheen
  col.rgb += vec3(0.05) * smoothstep(0.2, 0.0, abs(dot(p - c, normalize(vec2(1.0, 1.6))) / size - 0.12)) * inFace;
  return col;
}
` + MAIN('vu(vec4(0.0), p, uBox.xy, uBox.z, uBox.w, fwidth(p.y))');
const SCOPE = HEAD + `
// a circular oscilloscope: the waveform runs round a ring, with the spectrum as ticks outside
vec4 scope(vec4 col, vec2 p, vec2 c, float R, float px) {
  vec2 d = p - c;
  float r = length(d);
  if (r > R * 1.5) return col;
  float th = atan(d.y, d.x);
  float s = th / (2.0 * PI) + 0.5;
  // graticule
  col = over(col, uGrid, cover(abs(r - R * 0.62) - px * 0.6, px) * 0.18);
  col = over(col, uGrid, cover(abs(r - R) - px * 0.6, px) * 0.12);
  // mirrored round the ring so the trace closes on itself
  float w = texture(uWave, vec2(1.0 - abs(2.0 * s - 1.0), 0.5)).r * 2.0 - 1.0;
  float tr = R * 0.62 + w * R * 0.3;
  float dl = abs(r - tr);
  float aa = px * 1.5 + abs(dFdx(tr)) + abs(dFdy(tr));
  col.rgb += uLine * 0.25 * exp(-dl / (R * 0.03));
  col = over(col, mix(uLine, vec3(1.0), 0.25), cover(dl - px * 0.9, aa));
  // the spectrum round the outside, mirrored, bass at the bottom
  float m = abs(fract(s + 0.25) - 0.5) * 2.0;
  float v = specAt(m, 0), pk = specAt(m, 1);
  float tick = abs(fract(s * 96.0) - 0.5);
  float inT = step(R * 1.04, r) * step(r, R * (1.06 + 0.4 * v));
  col = over(col, mix(uFill, uLine, v), inT * cover(tick - 0.28, 0.06) * 0.9);
  col = over(col, uHot, step(abs(r - R * (1.08 + 0.4 * pk)), px * 1.4) * cover(tick - 0.3, 0.06) * step(0.03, pk));
  return col;
}
` + MAIN('scope(vec4(0.0), p, uBox.xy, uBox.z, fwidth(p.y))');
const ANALYSER = HEAD + `
// the analyser: a filled curve over a hairline log grid, with a fine peak-hold line
vec4 analyser(vec4 col, vec2 p, vec4 B, float px) {
  if (p.x < B.x || p.x > B.z || p.y < B.y || p.y > B.w) return col;
  vec2 q = vec2((p.x - B.x) / (B.z - B.x), (p.y - B.y) / (B.w - B.y));
  for (int k = 0; k < 3; k++) {
    float hz = k == 0 ? 100.0 : k == 1 ? 1000.0 : 10000.0;
    float x = log(hz / 40.0) / log(350.0);
    col = over(col, uGrid, cover(abs(q.x - x) * (B.z - B.x) - px * 0.5, px) * 0.16);
  }
  for (int k = 1; k < 4; k++) col = over(col, uGrid, cover(abs(q.y - float(k) * 0.25) * (B.w - B.y) - px * 0.5, px) * 0.08);
  float v = specAt(q.x, 0) * 0.92, pk = specAt(q.x, 1) * 0.92;
  float yv = q.y * (B.w - B.y), vy = v * (B.w - B.y), py = pk * (B.w - B.y);
  float aa = px * 1.2 + abs(dFdx(vy));
  col = over(col, uFill, step(yv, vy) * (0.12 + 0.5 * q.y / max(v, 0.05)) * 0.8);
  col.rgb += uLine * 0.12 * exp(-abs(yv - vy) / 0.01);
  col = over(col, uLine, cover(abs(yv - vy) - px * 0.9, aa));
  col = over(col, uHot, cover(abs(yv - py) - px * 0.5, px * 1.2 + abs(dFdx(py))) * 0.7);
  return col;
}
` + MAIN('analyser(vec4(0.0), p, uBox, fwidth(p.y))');
const SPECTROGRAM = HEAD + `
// the spectrogram: time runs right to left, low frequencies at the bottom, in a rounded window
vec4 spectrogram(vec4 col, vec2 p, vec4 B, float px) {
  vec2 c = (B.xy + B.zw) * 0.5, hb = (B.zw - B.xy) * 0.5;
  float d = sdBox(p - c, hb, 0.012);
  if (d > px * 2.0) return col;
  vec2 q = (p - B.xy) / (B.zw - B.xy);
  float col01 = fract(uHead / ${HIST.toFixed(1)} - (1.0 - clamp(q.x, 0.0, 1.0)));
  float v = texture(uHist, vec2(clamp(q.y, 0.0, 1.0), col01)).r;
  // newest at the right edge fades in, oldest at the left fades out
  vec3 h = heat(v * smoothstep(0.0, 0.30, q.x)) + uFill * 0.045;
  return over(col, h, cover(d, px));
}
` + MAIN('spectrogram(vec4(0.0), p, uBox, fwidth(p.y))');
const BACK = PRELUDE + `
uniform float uAspect;
uniform vec3 uBg;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  fragColor = vec4(uBg * (0.92 + 0.14 * smoothstep(1.1, 0.0, length((p - vec2(uAspect * 0.5, 0.55)) * vec2(0.6, 1.0)))), 1.0);
}`;
const LABELS = PRELUDE + `
uniform sampler2D uLabels;
uniform vec3 uGrid, uLine;
void main() {
  float a = texture(uLabels, vUv).a * 0.8;
  fragColor = vec4(mix(uGrid, uLine, 0.2) * 1.3 * a, a);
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

class Studio implements ArtworkInstance {
  private pBack: Program; private pVu: Program; private pScope: Program; private pAn: Program; private pSp: Program; private pLab: Program;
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
  resize(w: number, h: number) { this.size = [w, h]; }
  /** Small labels, drawn once per size and layout. */
  private makeLabels(layout: number) {
    const [w, h] = this.size;
    const key = `${w}x${h}:${layout}`;
    if (key === this.labelsFor) return;
    this.labelsFor = key;
    const cw = Math.min(2048, w), ch = Math.round(cw * h / w);
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    const fs = Math.max(9, Math.round(ch * 0.015));
    g.font = `500 ${fs}px "Hanken Grotesk", system-ui, sans-serif`;
    (g as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(fs * 0.18)}px`;
    const A = w / h, m = 0.07;
    const X = (x: number) => (x / A) * cw, Y = (y: number) => (1 - y) * ch;
    const freq = (x0: number, x1: number, y: number) => {
      for (const [hz, t] of [[100, '100'], [1000, '1K'], [10000, '10K']] as [number, string][]) {
        const u = Math.log(hz / 40) / Math.log(350);
        g.fillText(t, X(x0 + (x1 - x0) * u) + 5, Y(y) - 6);
      }
    };
    if (layout === 0 && A < 1) {
      const sz = (A - 0.1) / 2.1;
      g.fillText('SPECTRUM', X(0.05), Y(0.92) - 10);
      freq(0.05, A - 0.05, 0.76);
      g.fillText('LAST SECONDS', X(0.05), Y(0.7) - 10);
      g.textAlign = 'center';
      g.fillText('LOW', X(A * 0.5 - sz * 0.54), Y(0.42 - sz * 0.34) + fs + 10);
      g.fillText('HIGH', X(A * 0.5 + sz * 0.54), Y(0.42 - sz * 0.34) + fs + 10);
    } else if (layout === 1 && A < 1) {
      const sz = (A - 0.1) / 2.1;
      g.textAlign = 'center';
      ['LOW', 'LOW MID', 'HIGH MID', 'HIGH'].forEach((t, i) => g.fillText(t, X(A * 0.5 + (i % 2 ? 0.54 : -0.54) * sz), Y((i < 2 ? 0.7 : 0.5) - sz * 0.34) + fs + 12));
    } else if (layout === 0) {
      const split = A * 0.62;
      g.fillText('SPECTRUM', X(m), Y(0.9) - 10);
      freq(m, split, 0.5);
      g.fillText('LAST SECONDS', X(m), Y(0.4) - 10);
      const rx = (split + A - m) * 0.5 + 0.02, rw = A - m - split - 0.06, sz = Math.min(rw * 0.48, 0.24);
      g.textAlign = 'center';
      g.fillText('LOW', X(rx - sz * 0.55), Y(0.73 - sz * 0.34) + fs + 10);
      g.fillText('HIGH', X(rx + sz * 0.55), Y(0.73 - sz * 0.34) + fs + 10);
      g.fillText('WAVE', X(rx), Y(0.29 - 0.14 * 1.5) + fs + 6);
    } else if (layout === 1) {
      const sz = Math.min(A * 0.21, 0.42);
      g.textAlign = 'center';
      ['LOW', 'LOW MID', 'HIGH MID', 'HIGH'].forEach((t, i) => g.fillText(t, X(A * 0.5 + (i - 1.5) * sz * 1.08), Y(0.56 - sz * 0.34) + fs + 12));
    } else if (layout === 3) {
      g.fillText('SPECTRUM', X(m), Y(0.94) - 8);
      freq(m, A - m, 0.73);
    }
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.labels);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl;
    const a = f.audio;
    const lively = 0.5 + f.shared.lively;
    const layout = Math.round(f.params.layout ?? 0);
    this.makeLabels(layout);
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
      v = Math.min(1.05, (v / (ranges[i][1] - ranges[i][0])) * lively * 1.15);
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
    const A = f.aspect, m = 0.07;
    this.pBack.use().f('uAspect', A).v3('uBg', c[0]);
    blit(gl, out);
    blendPremul(gl);
    const quad = (p: Program, x0: number, y0: number, x1: number, y1: number, box: [number, number, number, number]) => {
      p.use().f('uAspect', A).f('uDark', this.pal.dark ? 1 : 0).f('uRect', x0, y0, x1, y1).f('uBox', ...box)
        .v3('uBg', c[0]).v3('uLine', c[1]).v3('uFill', c[2]).v3('uHot', c[3]).v3('uGrid', c[4]);
      if (p === this.pSp) p.tex('uHist', this.hist).f('uHead', (this.head + Math.min(1, this.acc / step)) % HIST);
      if (p === this.pScope) p.tex('uWave', this.wave);
      if (p !== this.pVu) p.fv('uSpec', this.sm).fv('uPeak', this.pk);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    const vu = (x: number, y: number, s: number, i: number) => quad(this.pVu, x - s * 0.62, y - s * 0.46, x + s * 0.62, y + s * 0.46, [x, y, s, this.needles[i]]);
    const scope = (x: number, y: number, r: number) => quad(this.pScope, x - r * 1.55, y - r * 1.55, x + r * 1.55, y + r * 1.55, [x, y, r, 0]);
    const an = (x0: number, y0: number, x1: number, y1: number) => quad(this.pAn, x0, y0, x1, y1, [x0, y0, x1, y1]);
    const sp = (x0: number, y0: number, x1: number, y1: number) => quad(this.pSp, x0 - 0.01, y0 - 0.01, x1 + 0.01, y1 + 0.01, [x0, y0, x1, y1]);
    if (layout === 0 && A < 1) {   // upright: the instruments stand on top of each other
      const sz = (A - 0.1) / 2.1;
      an(0.05, 0.76, A - 0.05, 0.92); sp(0.05, 0.53, A - 0.05, 0.7);
      vu(A * 0.5 - sz * 0.54, 0.42, sz, 0); vu(A * 0.5 + sz * 0.54, 0.42, sz, 3); scope(A * 0.5, 0.18, Math.min(0.1, A * 0.24));
    } else if (layout === 1 && A < 1) {
      const sz = (A - 0.1) / 2.1;
      for (let i = 0; i < 4; i++) vu(A * 0.5 + (i % 2 ? 0.54 : -0.54) * sz, i < 2 ? 0.7 : 0.5, sz, i);
      an(0.05, 0.2, A - 0.05, 0.34);
    } else if (layout === 0) {
      const split = A * 0.62, rx = (split + A - m) * 0.5 + 0.02, sz = Math.min((A - m - split - 0.06) * 0.48, 0.24);
      an(m, 0.5, split, 0.9); sp(m, 0.1, split, 0.4);
      vu(rx - sz * 0.55, 0.73, sz, 0); vu(rx + sz * 0.55, 0.73, sz, 3); scope(rx, 0.29, 0.14);
    } else if (layout === 1) {
      const sz = Math.min(A * 0.21, 0.42);
      for (let i = 0; i < 4; i++) vu(A * 0.5 + (i - 1.5) * sz * 1.08, 0.56, sz, i);
      an(A * 0.5 - sz * 2.1, 0.12, A * 0.5 + sz * 2.1, 0.28);
    } else if (layout === 2) scope(A * 0.5, 0.5, Math.min(0.3, A * 0.37));
    else { sp(m, 0.08, A - m, 0.7); an(m, 0.73, A - m, 0.94); }
    this.pLab.use().tex('uLabels', this.labels).v3('uLine', c[1]).v3('uGrid', c[4]);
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
  blurb: 'The instruments of a mixing room, made beautiful: an analyzer, a spectrogram, analog VU meters with real needles, and a phosphor scope.',
  palettes,
  roles: ['Background', 'Line', 'Fill', 'Hot', 'Grid'],
  tint: 1,
  controls: [
    { id: 'layout', label: 'Layout', hint: 'Which instruments fill the screen', min: 0, max: 3, step: 1, default: 0, hidden: true, format: (v) => ['Console', 'Meter bridge', 'Scope', 'Waterfall'][Math.round(v)] ?? '' },
    { id: 'level', label: 'Level', hint: 'How high the curves reach', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'hold', label: 'Peak hold', hint: 'How long the fine peak line stays up', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Needle weight', hint: 'Light needles jump, heavy ones swing slowly', min: 0, max: 1, step: 0.01, default: 0.45, when: (p) => (p.layout ?? 0) < 1.5 },
    { id: 'history', label: 'History', hint: 'How many seconds the spectrogram shows', min: 4, max: 30, step: 1, default: 8, format: (v) => Math.round(v) + ' s', when: (p) => p.layout !== 1 && p.layout !== 2 },
  ],
  finish: { grain: 0.03, bloom: 0.05, vignette: 0.1, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Studio(ctx),
  variants: [
    { name: 'Console', params: { layout: 0 }, palette: 'console' },
    { name: 'Meter bridge', params: { layout: 1 }, palette: 'walnut' },
    { name: 'Scope', params: { layout: 2 }, palette: 'console' },
    { name: 'Waterfall', params: { layout: 3 }, palette: 'magma' },
    { name: 'Ice console', params: { layout: 0 }, palette: 'ice' },
    { name: 'Paper meters', params: { layout: 1 }, palette: 'paper' },
  ],
};
