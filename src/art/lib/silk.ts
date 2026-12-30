// Fine lines of light. Lines are drawn as thin instanced strips whose points a
// vertex shader works out, added up as light in a float buffer, and laid over
// a soft ground by one pass that keeps their color however many cross.
//   - Every line carries a fixed amount of light: thinner than a pixel means
//     fainter, out of focus means wider and fainter. So nothing breaks up,
//     and sheets of hundreds of lines stay smooth.
//   - The curve that turns light into color rolls off by hue, so crossings
//     glow in their own color and never burn out to white.

import { PRELUDE, Target, blit, type GL, type Program } from '../../gl/core';
import type { ArtContext } from '../types';

/** Start of a line's vertex shader. gl_InstanceID is the line, `lineU()` the place along it (0..1), `lineSide()` the edge. */
export const SILK_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform highp int uZero_;
uniform float uAspect, uPx, uSegs;
out vec4 vLine;   // across (px), radius of the profile (px), light at its middle, how hollow
out vec3 vCol;
const float PI = 3.14159265;
float lineU() { return float(gl_VertexID >> 1) / uSegs; }
float lineSide() { return (gl_VertexID & 1) == 0 ? -1.0 : 1.0; }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
// three-stop color ramp
vec3 ramp(vec3 a, vec3 b, vec3 c, float x) { return x < 0.5 ? mix(a, b, smoothstep(0.0, 1.0, x * 2.0)) : mix(b, c, smoothstep(0.0, 1.0, x * 2.0 - 1.0)); }
// p: place in the frame (height 1, middle 0,0). tan: its direction on screen. hw: half width in px. blur: px out of focus.
void silk(vec2 p, vec2 tang, float hw, float blur, float light, vec3 col) {
  float R = max(hw * 1.6, 1.35) + blur;
  float l = length(tang);
  vec2 t = l > 1e-7 ? tang / l : vec2(1.0, 0.0);
  float w = R + 0.5;
  vec2 q = p + vec2(-t.y, t.x) * lineSide() * w * uPx;
  vLine = vec4(lineSide() * w, R, light * 1.875 * hw / R, 0.0);
  vCol = col;
  gl_Position = vec4(q.x * 2.0 / uAspect, q.y * 2.0, 0.0, 1.0);
}
`;

export const SILK_FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec4 vLine;\nin vec3 vCol;') + `
void main() {
  float x = vLine.x / vLine.y;
  float k = max(1.0 - x * x, 0.0);
  fragColor = vec4(vCol * (vLine.z * k * k), 1.0);
}`;

const COMPOSE = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg, uGlow, uLight;
uniform vec4 uGlowAt;   // x, y (frame units, middle 0), size, strength
uniform float uAspect, uGain;
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec3 d = max(texture(uSrc, vUv).rgb, 0.0) * uGain;
  vec2 g = (p - uGlowAt.xy) / uGlowAt.z;
  vec3 col = uBg * (0.82 + 0.5 * (1.0 - smoothstep(0.0, 1.0, length(p) * 0.9))) + uGlow * uGlowAt.w * exp(-dot(g, g) * 2.0);
  // light rolls off by its strongest channel, so its hue survives; only the very brightest warms toward the light color
  float m = max(d.r, max(d.g, d.b)) + 1e-5;
  float lit = m / (m + 0.85);
  vec3 c = d / m * lit;
  c = mix(c, uLight * lit, 0.5 * smoothstep(2.0, 9.0, m));
  fragColor = vec4(col * (1.0 - lit * 0.8) + c * 0.94, 1.0);
}`;

/** One kind of line: `verts` is the body of the vertex shader after SILK_VERT (its own uniforms and a main that calls silk()). */
export class Silk {
  private p: Program;
  private compose: Program;
  private vao: WebGLVertexArrayObject;
  private t: Target | null = null;
  private gl: GL;
  private aspect = 1;
  private w = 1; private h = 1; private px = 1 / 1000;
  /** Extra line programs (frames, pins) that share the buffer. */
  private more: Program[] = [];
  constructor(private ctx: ArtContext, name: string, verts: string, more: string[] = []) {
    this.gl = ctx.gl;
    this.p = ctx.program(name + '.line', SILK_FRAG, SILK_VERT + verts);
    this.more = more.map((v, i) => ctx.program(`${name}.line${i + 1}`, SILK_FRAG, SILK_VERT + v));
    this.compose = ctx.program(name + '.compose', COMPOSE);
    this.vao = this.gl.createVertexArray()!;
  }
  resize(w: number, h: number) {
    if (this.t && this.w === w && this.h === h) return;
    this.t?.dispose();
    this.w = w; this.h = h; this.aspect = w / h; this.px = 1 / h;
    this.t = new Target(this.gl, w, h, this.ctx.caps.floatRT);
  }
  /** Line weights are given for a 1000 px high picture; this keeps them in proportion, but never hairline thin on small ones. */
  get weight() { return Math.max(0.55, Math.min(2.4, this.h / 1000)); }
  begin() { this.t!.clear(0, 0, 0, 1); const gl = this.gl; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
  /** Pick a line program and set the uniforms every one of them has. */
  use(i = 0, segs = 64) {
    return (i ? this.more[i - 1] : this.p).use().f('uAspect', this.aspect).f('uPx', this.px).f('uSegs', segs);
  }
  draw(lines: number, segs: number) {
    const gl = this.gl;
    if (lines < 1) return;
    this.t!.bind();
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segs + 1) * 2, lines);
    gl.bindVertexArray(null);
  }
  /** Lay the light over the ground, into `out`. */
  end(out: Target, bg: ArrayLike<number>, glow: ArrayLike<number>, light: ArrayLike<number>, glowAt: [number, number, number, number], gain = 1) {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    this.compose.use().tex('uSrc', this.t!.tex).v3('uBg', bg).v3('uGlow', glow).v3('uLight', light)
      .f('uGlowAt', ...glowAt).f('uAspect', this.aspect).f('uGain', gain);
    blit(gl, out);
  }
  dispose() { this.t?.dispose(); this.gl.deleteVertexArray(this.vao); }
}

/** Rotation for a camera circling the piece: yaw, then pitch, then roll (column-major mat3, for uniformMatrix3fv). */
export function turn(yaw: number, pitch: number, roll = 0): Float32Array {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // rows of R = Rz(roll) * Rx(pitch) * Ry(yaw)
  const a = [cy, 0, sy], b = [sp * sy, cp, -sp * cy], c = [-cp * sy, sp, cp * cy];
  const x = [cr * a[0] - sr * b[0], cr * a[1] - sr * b[1], cr * a[2] - sr * b[2]];
  const y = [sr * a[0] + cr * b[0], sr * a[1] + cr * b[1], sr * a[2] + cr * b[2]];
  return new Float32Array([x[0], y[0], c[0], x[1], y[1], c[1], x[2], y[2], c[2]]);
}
export function setM3(gl: GL, loc: WebGLUniformLocation | null, m: Float32Array) { if (loc) gl.uniformMatrix3fv(loc, false, m); }
export const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
