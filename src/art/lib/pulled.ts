// A brush that is really pulled over the canvas. Each stroke starts at one end and is drawn to the other, and when it
// is done it becomes part of the painting (the caller's canvas), where later strokes cover it like any other paint.
//
//   listen()   struck notes and held ones → the caller adds strokes with add()
//   settle()   call while the canvas is bound: finished strokes are painted into it for good
//   drawWet()  call on top of the shown canvas: the strokes that are still being pulled

import type { Program } from '../../gl/core';
import type { ArtContext } from '../types';
import type { Hear } from './hear';

export interface Stroke {
  x: number; y: number; ang: number; len: number; w: number; color: number[];
  /** Seconds until it begins, and how long the pull takes. */
  at: number; take: number;
  /** Bristle family of the painting's own brush, 0..3 (3 is the driest). */
  rough: number;
  /** Passed to the scene's place(): what kind of spot, and an offset to the side. */
  kind?: number; side?: number; curl?: number;
  /** How much of the painting's own color it picks up, 0..1, and whether it follows the painting's currents. */
  blend?: number; flow?: boolean;
}

const MAX = 700, N = 16, ZONES = 16;

/** `place` is GLSL: bool place(inout vec2 p, inout vec2 dir, float kind, float side): may move a stroke, or refuse it. */
export const brushVert = (scene: string, place: string) => `#version 300 es
precision highp float;
uniform highp int uZero_;
layout(location = 0) in vec4 aAt;      // x, y, angle, length
layout(location = 1) in vec4 aPaint;   // color, how far it is pulled 0..1
layout(location = 2) in vec4 aHow;     // width, seed, bristles, bend
layout(location = 3) in vec4 aWhere;   // kind, side, blend, follow the currents
${scene}
${place}
out vec2 vLocal;
out vec3 vCol;
out float vSeed;
out float vPull;
flat out float vFam;
void main() {
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  vec2 p = aAt.xy, dir = vec2(cos(aAt.z), sin(aAt.z));
  if (aWhere.w > 0.5) { float a = flowAngle(p); vec2 to = vec2(cos(a), sin(a)); dir = to * (dot(to, dir) < 0.0 ? -1.0 : 1.0); }
  vLocal = c; vSeed = aHow.y; vFam = aHow.z; vPull = aPaint.w;
  vCol = mix(aPaint.rgb * mix(vec3(0.93, 0.98, 1.07), vec3(1.07, 1.0, 0.88), uWarm), scene(p), aWhere.z);
  if (!place(p, dir, aWhere.x, aWhere.y)) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 pos = p + dir * c.x * aAt.w * 0.5 + nrm * (c.y * aHow.x * 0.5 + (c.x * c.x - 0.4) * aHow.w * aHow.x * 0.5);
  gl_Position = vec4(pos.x / uAspect * 2.0 - 1.0, pos.y * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The painting's own brush, drawn only as far as it has been pulled. The front edge is a row of bristles. */
export const brushFrag = (frag: string) => frag
  .replace('in vec2 vLocal;', 'in vec2 vLocal;\nin float vPull;')
  .replace('a * uAlpha)', 'a * uAlpha * smoothstep(0.0, 0.22, vPull * 2.5 - 1.2 - l.x + 0.25 * (br - 0.5)))');

export class Brush {
  private p: Program;
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private data = new Float32Array(MAX * N);
  private wet: (Stroke & { t: number; seed: number })[] = [];
  private was = new Float32Array(64);
  private rest = new Float32Array(ZONES);
  private due = new Float32Array(ZONES);
  constructor(private ctx: ArtContext, name: string, frag: string, vert: string) {
    const gl = ctx.gl;
    this.p = ctx.program(name, frag, vert);
    this.vao = gl.createVertexArray()!; this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    [4, 4, 4, 4].forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, N * 4, i * 16); gl.vertexAttribDivisor(i, 1); });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  add(s: Stroke) { if (this.wet.length < MAX) this.wet.push({ ...s, t: -s.at, seed: Math.random() * 50 }); }
  /** struck(pitch 0..1, strength) once per note, held(pitch, strength) again and again while a pitch keeps sounding. */
  listen(h: Hear, dt: number, much: number, struck: (x: number, v: number) => void, held: (x: number, v: number) => void) {
    for (let z = 0; z < ZONES; z++) {
      let rise = 0, at = 0, loud = 0;
      for (let k = z * 4; k < z * 4 + 4; k++) {
        const d = h.hit[k] - this.was[k];
        if (d > rise) { rise = d; at = k; }
        loud = Math.max(loud, h.spec[k]);
      }
      this.rest[z] -= dt;
      if (this.rest[z] <= 0 && rise > 0.1 && h.hit[at] > 0.3) {
        this.rest[z] = 0.24 / Math.max(0.4, much);
        struck(Math.min(1, at / 58), Math.min(1, h.hit[at]));
      }
      this.due[z] += dt * loud * loud * 1.6 * much;
      if (this.due[z] > 1) { this.due[z] = Math.random() * 0.4; held(Math.min(1, (z * 4 + 2) / 58), loud); }
    }
    for (let k = 0; k < 64; k++) this.was[k] = h.hit[k];
  }
  private draw(list: (Stroke & { t: number; seed: number })[], ready: (p: Program) => void) {
    if (!list.length) return;
    const gl = this.ctx.gl, d = this.data;
    list.forEach((s, i) => {
      const k = Math.min(1, s.t / s.take);
      d.set([s.x, s.y, s.ang, s.len, s.color[0], s.color[1], s.color[2], k * (2 - k), s.w, s.seed, s.rough, s.curl ?? (s.seed % 1 - 0.5) * 0.8, s.kind ?? 0, s.side ?? 0, s.blend ?? 0.12, s.flow ? 1 : 0], i * N);
    });
    ready(this.p.use());
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, list.length * N);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, list.length);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  settle(dt: number, ready: (p: Program) => void) {
    for (const s of this.wet) s.t += dt;
    const done = this.wet.filter((s) => s.t >= s.take);
    if (!done.length) return;
    this.wet = this.wet.filter((s) => s.t < s.take);
    this.draw(done, ready);
  }
  drawWet(ready: (p: Program) => void) { this.draw(this.wet.filter((s) => s.t > 0), ready); }
  clear() { this.wet = []; }
  dispose() { this.ctx.gl.deleteBuffer(this.buf); this.ctx.gl.deleteVertexArray(this.vao); }
}
