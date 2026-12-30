// Real 3D geometry with smooth edges: matrices, a mesh, and a multisampled
// target with depth that resolves into an ordinary one.

import { Target, type GL } from '../../gl/core';

export type M4 = Float32Array;
export type V3 = [number, number, number];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

/** Column-major, like GL. fovy in radians. */
export function perspective(fovy: number, aspect: number, near: number, far: number): M4 {
  const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = 2 * far * near / (near - far);
  return m;
}
export function lookAt(eye: V3, at: V3, up: V3 = [0, 1, 0]): M4 {
  const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
export function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
/** A camera circling `at`: yaw around the vertical, pitch above the horizon. */
export function orbitEye(at: V3, dist: number, yaw: number, pitch: number): V3 {
  return [at[0] + dist * Math.cos(pitch) * Math.sin(yaw), at[1] + dist * Math.sin(pitch), at[2] + dist * Math.cos(pitch) * Math.cos(yaw)];
}
export function setM4(gl: GL, loc: WebGLUniformLocation | null, m: M4) { if (loc) gl.uniformMatrix4fv(loc, false, m); }

/** Triangles with any per-vertex layout, optionally instanced. `layout` lists the float count of each attribute, from location 0. */
export class Mesh {
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private ibo: WebGLBuffer | null = null;
  private inst: WebGLBuffer | null = null;
  readonly count: number;
  constructor(private gl: GL, verts: Float32Array, layout: number[], index?: Uint16Array | Uint32Array, private instLayout: number[] = [], maxInst = 0) {
    const stride = layout.reduce((a, b) => a + b, 0);
    this.vao = gl.createVertexArray()!; this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    let o = 0, loc = 0;
    for (const n of layout) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc++, n, gl.FLOAT, false, stride * 4, o * 4); o += n; }
    if (instLayout.length) {
      const is = instLayout.reduce((a, b) => a + b, 0);
      this.inst = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, is * maxInst * 4, gl.DYNAMIC_DRAW);
      o = 0;
      for (const n of instLayout) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, is * 4, o * 4); gl.vertexAttribDivisor(loc++, 1); o += n; }
    }
    if (index) {
      this.ibo = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      this.count = index.length; this.type = index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    } else this.count = verts.length / stride;
    gl.bindVertexArray(null);
  }
  private type = 0;
  setInstances(d: Float32Array, n: number) {
    if (!this.inst) return;
    const is = this.instLayout.reduce((a, b) => a + b, 0);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.inst); this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, d, 0, n * is);
  }
  draw(instances = 0, mode: number = this.gl.TRIANGLES) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    if (this.ibo) { if (instances) gl.drawElementsInstanced(mode, this.count, this.type, 0, instances); else gl.drawElements(mode, this.count, this.type, 0); }
    else if (instances) gl.drawArraysInstanced(mode, 0, this.count, instances); else gl.drawArrays(mode, 0, this.count);
    gl.bindVertexArray(null);
  }
  dispose() { const gl = this.gl; gl.deleteBuffer(this.vbo); if (this.ibo) gl.deleteBuffer(this.ibo); if (this.inst) gl.deleteBuffer(this.inst); gl.deleteVertexArray(this.vao); }
}

/**
 * Colour (16-bit float where possible) and depth with multisampling. begin() binds and clears it,
 * end() resolves into `tex` (premultiplied alpha is kept, so it can be laid over a background).
 */
export class SmoothTarget {
  out: Target;
  readonly samples: number;
  private fbo: WebGLFramebuffer;
  private color: WebGLRenderbuffer;
  private depth: WebGLRenderbuffer;
  constructor(private gl: GL, public w: number, public h: number, float: boolean, samples = 4) {
    this.out = new Target(gl, w, h, float);
    const fmt = float ? gl.RGBA16F : gl.RGBA8;
    const can = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES) as Int32Array | null;
    this.samples = Math.min(samples, can && can.length ? can[0] : 0);
    this.fbo = gl.createFramebuffer()!; this.color = gl.createRenderbuffer()!; this.depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, fmt, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }
  get tex() { return this.out.tex; }
  begin(r = 0, g = 0, b = 0, a = 0) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.w, this.h);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(r, g, b, a); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  /** Leaves depth, culling and blending off, as the other passes expect. */
  end() {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.out.fbo);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  dispose() { const gl = this.gl; this.out.dispose(); gl.deleteFramebuffer(this.fbo); gl.deleteRenderbuffer(this.color); gl.deleteRenderbuffer(this.depth); }
}
