// Fine lines of light in space, drawn on the GPU in one call: an artwork gives
// a GLSL function that says where a curve runs and how bright it is, and every
// curve becomes a smooth ribbon with a crisp core and a soft halo.
//
//   vec3 curve(float c, float u)                       position (camera space before turning), c = curve number, u = 0..1 along it
//   vec4 ink(float c, float u, vec3 p, float z)        rgb light, a = width factor; z = -1 far .. 1 near
//
// Curves have no buffers: the vertex shader works out its point from
// gl_VertexID and gl_InstanceID.

import { PRELUDE, Target, type GL, type Program } from '../../gl/core';
import type { ArtContext } from '../types';
import { TRAIL_GLSL } from './hear';

/** `extra` holds uniforms and helpers; it must define curve() and ink(). `flat`: curve() already gives frame coordinates. */
export function wireVert(extra: string, flat = false) {
  return `#version 300 es
precision highp float;
uniform highp int uZero_;
uniform float uAspect, uPx, uSeg, uCount, uSize, uWidth, uHalo, uTime, uFirst, uAdd;
uniform vec2 uCentre;
uniform mat3 uTurn;
out vec3 vInk;
out vec3 vEdge; // across in pixels, half width in pixels, coverage of very thin lines
${TRAIL_GLSL}
${extra}
vec3 look(vec3 p) {
${flat ? '  return p;' : ''}
  vec3 q = uTurn * p;
  float s = 3.2 / max(3.2 - q.z, 0.6);
  return vec3(uCentre + q.xy * uSize * s, q.z);
}
void main() {
  float c = float(gl_InstanceID) + uFirst, u = float(gl_VertexID / 2) / uSeg, side = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  float du = (u < 0.5 ? 0.3 : -0.3) / uSeg;
  vec3 p = curve(c, u);
  vec3 b = look(p);
  vec2 t = (look(curve(c, u + du)).xy - b.xy) * sign(du);
  float l = length(t);
  t = l > 1e-7 ? t / l : vec2(1.0, 0.0);
  vec4 k = ink(c, u, p, clamp(b.z, -1.3, 1.3));
  float hw = max(uWidth * k.a, 0.02);
  float thin = min(hw / 0.55, 1.0);
  hw = max(hw, 0.55);
  float reach = hw * uHalo + 1.5;
  vInk = max(k.rgb, vec3(0.0)) * uAdd;
  vEdge = vec3(side * reach, hw, thin);
  vec2 q = b.xy + vec2(-t.y, t.x) * side * reach * uPx;
  gl_Position = vec4(q.x / uAspect * 2.0 - 1.0, q.y * 2.0 - 1.0, 0.0, 1.0);
}`;
}

export const WIRE_FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec3 vInk;\nin vec3 vEdge;') + `
uniform float uHalo, uGlow;
void main() {
  float d = abs(vEdge.x), w = vEdge.y;
  float core = smoothstep(w + 0.75, w - 0.75, d);
  float x = d / (w * uHalo + 1.5);
  float halo = exp(-x * x * 5.0) * (1.0 - x * x);
  fragColor = vec4(vInk * vEdge.z * (core + max(halo, 0.0) * uGlow), 1.0);
}`;

/** Draws `count` curves of `seg` steps with the bound program. Needs blending set up by the caller. */
export class Wires {
  private vao: WebGLVertexArrayObject;
  constructor(private gl: GL) { this.vao = gl.createVertexArray()!; }
  draw(p: Program, seg: number, count: number, first = 0) {
    p.f('uSeg', seg).f('uCount', count).f('uFirst', first);
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (seg + 1) * 2, count);
    gl.bindVertexArray(null);
  }
  dispose() { this.gl.deleteVertexArray(this.vao); }
}

/**
 * A sheet to draw the lines on, then laid over their echo with the brightest winning:
 * the light is the same at every frame rate and a slow frame never flickers.
 */
export class Sheet {
  private t: Target | null = null;
  private p: Program;
  constructor(private ctx: ArtContext, name: string) {
    this.p = ctx.program(name + '.lay', PRELUDE + `uniform sampler2D uSrc; void main() { fragColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`);
  }
  resize(w: number, h: number) {
    if (this.t && this.t.w === w && this.t.h === h) return;
    this.t?.dispose(); this.t = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT);
  }
  begin() { this.t!.clear(); }
  lay(onto: Target) {
    const gl = this.ctx.gl;
    onto.bind(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(gl.MAX);
    this.p.use().tex('uSrc', this.t!.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendEquation(gl.FUNC_ADD);
  }
  dispose() { this.t?.dispose(); }
}

/** Yaw about the vertical, then pitch toward the viewer, as a column-major mat3. */
export function turn(yaw: number, tilt: number, out = new Float32Array(9)) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
  // x' = x cy + z sy; z1 = -x sy + z cy; y' = y ct - z1 st; z' = y st + z1 ct
  out[0] = cy; out[1] = sy * st; out[2] = -sy * ct;
  out[3] = 0; out[4] = ct; out[5] = st;
  out[6] = sy; out[7] = -cy * st; out[8] = cy * ct;
  return out;
}
