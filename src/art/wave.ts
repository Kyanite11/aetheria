// Wave — the music as one line, and every past moment drifting away from it
// like ripples leaving a string. Bass is in the middle of each line, treble
// out toward the ends. A line hides what lies behind it, so the stack reads as
// a land of sound; in the lake layout it stands mirrored in still water.
//
// All lines go to the GPU in one call, back to front: each is a strip that is
// opaque below its curve and carries the line itself, drawn at the exact
// distance from the curve so it has the same width on the steepest slope.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, TRAIL_GLSL } from './lib/hear';
import { Echo } from './lib/echo';

const VERT = `#version 300 es
precision highp float;
uniform highp int uZero_;
uniform float uAspect, uPx, uSeg, uCount, uFrac, uSpan, uAmp, uWidth, uHalo, uFrameW, uPersp, uHorizon;
uniform int uLayout;
uniform vec3 uNear, uFar;
out vec3 vLine;
out vec4 vD;      // distance to the curve in px, half width in px, light of the line, how solid the body is
out float vLean;  // how much a step along the swing brings you away from the line
out float vDown;  // how far below the curve, in frame heights
${TRAIL_GLSL}
float loud(float m, float ago) {
  float p = 0.015 + 0.93 * pow(m, 1.15);
  float v = 0.25 * trailRound(p - 0.014, ago).x + 0.5 * trailRound(p, ago).x + 0.25 * trailRound(p + 0.014, ago).x;
  return pow(max(v, 0.0), 1.25);
}
// d = 0 now .. 1 oldest; gives where the curve runs, n = the way it swings
vec2 place(float u, float d, out vec2 n, out float size) {
  // (rounded where the two halves meet, so there is no corner in the middle)
  float x = u * 2.0 - 1.0, m = sqrt(x * x + 0.0025) - 0.05 * (1.0 - x * x), ago = d * uSpan;
  if (uLayout == 2) m = 1.0 - (sqrt((1.0 - m) * (1.0 - m) + 0.0025) - 0.05 * m);
  size = 1.0;
  if (uLayout == 2) {
    // rings: the scale runs once down each side, bass at the top
    float a = 3.14159265 * x, r = 0.105 + 0.3 * d;
    n = vec2(sin(a), cos(a));
    float v = loud(m, ago) * (0.35 + 0.65 * smoothstep(0.0, 0.25, d + 0.12));
    return vec2(uAspect * 0.5, 0.5) + n * (r + v * uAmp * 0.42) * min(1.0, uAspect * 1.05);
  }
  float taper = pow(max(cos(x * 1.5707963), 0.0), 0.8);
  float v = loud(m, ago) * taper;
  n = vec2(0.0, 1.0);
  float z = 1.0 + uPersp * 3.2 * d;                     // farther lines are smaller and closer together
  size = 1.0 / z;
  float rise = uPersp > 0.01 ? (1.0 - 1.0 / z) / (1.0 - 1.0 / (1.0 + uPersp * 3.2)) : d;
  float y0, top;
  if (uLayout == 1) { y0 = 0.14; top = 0.62 - 0.1 * uPersp; } else { y0 = uHorizon; top = 0.32 - 0.1 * uPersp; }
  return vec2(uAspect * 0.5 + x * uFrameW * 0.5 * mix(1.0, size * 1.25, min(1.0, uPersp * 1.5)), y0 + top * rise + v * uAmp * size * (uLayout == 1 ? 1.0 : 1.0 - 0.4 * d));
}
void main() {
  float j = uCount - 1.0 - float(gl_InstanceID), u = float(gl_VertexID / 2) / uSeg;
  bool up = gl_VertexID % 2 == 0;
  float d = j < 0.5 ? 0.0 : (j - 1.0 + uFrac) / (uCount - 1.0);
  vec2 n, n2; float s, s2;
  vec2 c = place(u, d, n, s);
  float e = 0.75 / uSeg;
  vec2 t = place(u + e, d, n2, s2) - place(u - e, d, n2, s2);
  t = length(t) > 1e-7 ? normalize(t) : vec2(1.0, 0.0);
  float lean = max(abs(dot(vec2(-t.y, t.x), n)), 0.12);
  float w = max(uWidth * (j < 0.5 ? 1.35 : 1.0) * mix(1.0, s, 0.6), 0.55), reach = w * uHalo + 1.5;
  float body = uLayout == 2 ? 0.09 : 0.3 * s + 0.02;
  float off = up ? reach * uPx / lean : -body;
  vec2 p = c + n * off;
  if (uLayout == 0) p.y = max(p.y, uHorizon - 0.004);
  off = dot(p - c, n);
  // height above the line and its slope are passed on their own: both run straight across a segment, so its two
  // triangles agree on where the line is. (Passing the finished distance gave steep lines saw teeth.)
  vD = vec4(off / uPx, w, 0.0, 0.0);
  vLean = lean;
  vDown = -off;
  float ends = uLayout == 2 ? 1.0 : smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u);
  float born = j < 0.5 ? 1.0 : smoothstep(0.0, 1.6, j - 1.0 + uFrac), old = smoothstep(1.0, 0.72, d);
  float v = loud(abs(u * 2.0 - 1.0), d * uSpan);
  // the line glows where its note was, and is only a fine thread where it was quiet
  vD.z = ends * born * old * (0.3 + 1.1 * smoothstep(0.02, 0.5, v)) * (j < 0.5 ? 1.15 : 1.0 - 0.35 * d);
  vD.w = ends * (uLayout == 2 ? born * old : born);
  vLine = mix(uNear, uFar, clamp(d * 1.35 - 0.25 * v, 0.0, 1.0));
  gl_Position = vec4(p.x / uAspect * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec3 vLine;\nin vec4 vD;\nin float vDown;\nin float vLean;') + `
uniform float uHalo, uGlow, uFill;
uniform vec3 uBg;
void main() {
  float side = vD.x * vLean, d = abs(side), w = vD.y;
  float core = smoothstep(w + 0.75, w - 0.75, d) * min(1.0, w / 0.8);
  float x = min(d / (w * uHalo + 1.5), 1.0), halo = exp(-x * x * 5.0) * (1.0 - x * x);
  float body = smoothstep(0.75, -0.75, side) * vD.w;
  // silk: light hangs down from the line and fades
  vec3 cloth = vLine * uFill * exp(-max(vDown, 0.0) * 26.0) * vD.z;
  vec3 col = (uBg + cloth) * body + vLine * vD.z * (core + halo * uGlow);
  fragColor = vec4(col, max(body, core * vD.z * 0.8));
}`;

const SHOW = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg, uNear, uFar;
uniform float uAspect, uT, uHorizon, uLake, uHaze, uEnergy;
void main() {
  vec2 uv = vUv;
  float under = uLake * step(uv.y, uHorizon), depth = uHorizon - uv.y;
  if (under > 0.5) {
    // still water: the farther from the shore, the longer the ripples
    float k = 60.0 / (0.15 + depth * 3.0);
    float r = sin(depth * k * 2.6 + uT * 0.8 + 2.0 * vnoise(vec2(uv.x * uAspect * 1.7, uT * 0.2))) * 0.6 + (vnoise(vec2(uv.x * uAspect * 3.0, depth * 26.0 - uT * 0.4)) - 0.5) * 1.4;
    uv = vec2(uv.x + r * 0.0035 * (0.2 + depth * 5.0), uHorizon + depth * 1.12 + r * 0.004 * smoothstep(0.0, 0.1, depth));
  }
  float lod = under * (0.4 + 5.0 * depth);
  vec4 s = textureLod(uSrc, uv, lod);
  vec3 haze = textureLod(uSrc, uv, 5.0).rgb * 0.6 + textureLod(uSrc, uv, 6.5).rgb * 0.7;
  vec3 col = s.rgb + haze * uHaze;
  if (under > 0.5) col = mix(uBg, col, 0.5 * exp(-depth * 1.6)) ;
  float line = uLake * exp(-pow((vUv.y - uHorizon) * 700.0, 2.0)) * smoothstep(0.5, 0.2, abs(vUv.x - 0.5));
  col += mix(uNear, uFar, 0.3) * line * 0.18;
  fragColor = vec4(col, 1.0);
}`;

const palettes: Palette[] = [
  // background, line of now, oldest lines
  { id: 'dawn', name: 'Dawn', colors: ['#0d0f1e', '#ffd2b0', '#8a7fd6'], dark: true },
  { id: 'outer', name: 'Outer', colors: ['#0e0b0a', '#ff7a50', '#b8361f'], dark: true },
  { id: 'cream', name: 'Cream', colors: ['#14120f', '#f3e6c8', '#9c8a66'], dark: true },
  { id: 'cyan', name: 'Signal', colors: ['#07090b', '#b4f1ff', '#2f7fa0'], dark: true },
  { id: 'gold', name: 'Gold', colors: ['#0c0906', '#ffcf6a', '#a3642a'], dark: true },
  { id: 'fern', name: 'Fern', colors: ['#080d0b', '#e8f2b8', '#3f8f78'], dark: true },
];

class Wave implements ArtworkInstance {
  private pLines: Program; private pShow: Program;
  private hear = new Hear(0.3, 0.4);
  private echo: Echo;
  private vao: WebGLVertexArrayObject;
  private sheet: Target | null = null;
  private pal = palettes[0];
  private phase = 0; private t = 0;
  constructor(private ctx: ArtContext) {
    this.pLines = ctx.program('wave.lines', FRAG, VERT); this.pShow = ctx.program('wave.show', SHOW);
    this.echo = new Echo(ctx.gl, 600, 2, 0.04);
    this.vao = ctx.gl.createVertexArray()!;
  }
  resize(w: number, h: number) {
    if (this.sheet && this.sheet.w === w && this.sheet.h === h) return;
    const gl = this.ctx.gl;
    this.sheet?.dispose(); this.sheet = new Target(gl, w, h, this.ctx.caps.floatRT);
    gl.bindTexture(gl.TEXTURE_2D, this.sheet.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, A = f.aspect;
    this.hear.update(f); this.echo.push(this.hear, f);
    const layout = Math.round(P.layout ?? 0), lines = Math.round(P.lines ?? 36) + 1;
    // each line keeps its own moment while it drifts, so the step between lines is a stretch of time
    const span = 7 - 4.6 * (P.speed ?? 0.5), step = span / (lines - 1);
    this.phase = (this.phase + Math.min(f.dt, 0.1) / step) % 1; this.t += f.dt * f.motion;
    const c = this.pal.colors.map(lin), px = out.h / 1000, horizon = 0.44, persp = layout === 2 ? 0 : P.persp ?? 0;
    this.sheet!.clear(c[0][0], c[0][1], c[0][2], 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const seg = this.ctx.preview ? 200 : 760;
    this.echo.bind(this.pLines.use()).f('uAspect', A).f('uPx', 1 / out.h).f('uSeg', seg).f('uCount', lines).f('uFrac', this.phase).f('uSpan', span)
      .f('uAmp', (0.1 + 0.34 * (P.height ?? 0.5)) * (0.45 + 1.1 * f.shared.lively) * Math.min(1, 0.5 + 0.5 * A) * (persp > 0.3 ? 1.25 : 1)).f('uWidth', (0.55 + 0.9 * (P.weight ?? 0.4)) * Math.max(px, 0.6)).f('uHalo', 7)
      .f('uFrameW', A * (A < 1 ? 0.96 : 0.86)).f('uPersp', persp).f('uHorizon', horizon).i('uLayout', layout)
      .v3('uNear', c[1]).v3('uFar', c[2]).v3('uBg', c[0]).f('uGlow', 0.3 * (P.glow ?? 0.3)).f('uFill', 0.5 * (P.silk ?? 0));
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (seg + 1) * 2, lines);
    gl.bindVertexArray(null); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sheet!.tex); gl.generateMipmap(gl.TEXTURE_2D);
    this.pShow.use().tex('uSrc', this.sheet!.tex).v3('uBg', c[0]).v3('uNear', c[1]).v3('uFar', c[2]).f('uAspect', A).f('uT', this.t).f('uHorizon', horizon).f('uLake', layout === 0 ? 1 : 0).f('uHaze', 0.6 * (P.glow ?? 0.3));
    blit(gl, out);
  }
  dispose() { this.sheet?.dispose(); this.echo.dispose(); this.ctx.gl.deleteVertexArray(this.vao); }
}

export const wave: ArtworkDef = {
  id: 'wave',
  name: 'Wave',
  collection: 'Line',
  blurb: 'The music as one line, bass in the middle and treble toward the ends. Every past moment drifts away behind it, and the whole stack stands mirrored in still water.',
  palettes,
  roles: ['Background', 'Newest line', 'Oldest lines'],
  tint: 1,
  controls: [
    { id: 'layout', label: 'Layout', hint: 'How the lines are stacked', min: 0, max: 2, step: 1, default: 0, hidden: true, format: (v) => ['Lake', 'Poster', 'Rings'][Math.round(v)] ?? '' },
    { id: 'lines', label: 'Lines', hint: 'How many past moments stay in the picture', min: 14, max: 64, step: 1, default: 36, format: (v) => String(Math.round(v)) },
    { id: 'height', label: 'Height', hint: 'How far the lines swing', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'speed', label: 'Speed', hint: 'How fast the moments drift away', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'silk', label: 'Silk', hint: 'Light hanging down from every line like cloth', min: 0, max: 1, step: 0.01, default: 0 },
    { id: 'glow', label: 'Glow', hint: 'A soft halo around the lines', min: 0, max: 1, step: 0.01, default: 0.3 },
    { id: 'persp', label: 'Perspective', hint: 'Lets the old lines recede toward the horizon', min: 0, max: 1, step: 0.01, default: 0, group: 'camera', when: (p) => Math.round(p.layout ?? 0) !== 2 },
  ],
  finish: { grain: 0.05, bloom: 0.05, vignette: 0.2, lift: [0.004, 0.003, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Wave(ctx),
  variants: [
    { name: 'Dawn', params: { layout: 0, glow: 0.3 }, palette: 'dawn' },
    { name: 'Print', params: { layout: 1, glow: 0.1, lines: 52, height: 0.5 }, palette: 'cream' },
    { name: 'Silk', params: { layout: 0, silk: 0.8, lines: 22, glow: 0.4, height: 0.65 }, palette: 'cyan' },
    { name: 'Landscape', params: { layout: 1, persp: 0.8, lines: 46, height: 0.7, silk: 0.25, glow: 0.35 }, palette: 'gold' },
    { name: 'Ripples', params: { layout: 2, lines: 30, glow: 0.3, height: 0.5 }, palette: 'fern' },
    { name: 'Dunes', params: { layout: 1, persp: 0.45, lines: 14, silk: 1, height: 0.8, speed: 0.25, glow: 0.3 }, palette: 'outer' },
  ],
};
