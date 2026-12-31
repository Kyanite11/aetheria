// Many smooth lines in one draw: each instance is a triangle strip whose points
// the vertex shader places itself (from gl_VertexID), so a whole curtain of
// threads costs one draw call and never shows a corner.

import type { GL } from '../../gl/core';

export class Strands {
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  /** `vec4s` × 4 floats per strand, exposed as attributes 1.. (vec4 each). */
  data: Float32Array;
  constructor(private gl: GL, public max: number, public segments: number, public vec4s = 2) {
    this.data = new Float32Array(max * vec4s * 4);
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < vec4s; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, vec4s * 16, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
  }
  draw(count: number) {
    const gl = this.gl;
    count = Math.min(count, this.max);
    if (count < 1) return;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, count * this.vec4s * 4);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (this.segments + 1) * 2, count);
    gl.bindVertexArray(null);
  }
  dispose() {
    this.gl.deleteBuffer(this.buf);
    this.gl.deleteVertexArray(this.vao);
  }
}

/** In the vertex shader: t = strandT(segments) runs 0..1 along the strand, strandSide() is -1 or 1. */
export const STRAND_VERT_HEAD = `#version 300 es
precision highp float;
precision highp int;
layout(location=1) in vec4 aA;
layout(location=2) in vec4 aB;
float strandT(float segments) { return float(gl_VertexID / 2) / segments; }
float strandSide() { return (gl_VertexID % 2) == 0 ? -1.0 : 1.0; }
`;
