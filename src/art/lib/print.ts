// A printing press for the Poster pieces: flat shapes and fine lines built on
// the CPU as triangles, all of them in one or a few draws, with exact coverage
// at every edge (a line thinner than a pixel gets lighter instead of breaking up).
//   to(x, y, halfWidth, alpha, mix) … stroke()   a line of changing width
//   a(x, y) / b(x, y) … fill()                    the area between two edges
//   v(x, y) … poly()                              a convex shape
//   disc, ring, arc, rect, wedge                  the usual ones
// Coordinates are frame units: x in 0..aspect, y in 0..1, up is up. Clips and
// tints apply to everything drawn since the last flush.
// `Past` remembers the last seconds of a Hear, for things that travel.

import { PRELUDE, blit, type Program, type Target } from '../../gl/core';
import type { ArtContext, Frame } from '../types';
import { SPEC_N } from '../../audio/features';
import type { Hear } from './hear';

const VERT = `#version 300 es
layout(location=0) in vec4 aP; // position, distance across and half-width (pixels)
layout(location=1) in vec4 aC;
uniform float uAspect;
out vec4 vP;
out vec4 vC;
void main() { vP = aP; vC = aC; gl_Position = vec4(aP.x / uAspect * 2.0 - 1.0, aP.y * 2.0 - 1.0, 0.0, 1.0); }`;

const INK = `#version 300 es
precision highp float;
in vec4 vP;
in vec4 vC;
out vec4 fragColor;
uniform float uPx;
uniform vec4 uDisc;       // clip to a disc: center, radius, 1 = inside, -1 = outside, 0 = off
uniform vec4 uCutA, uCutB; // clip to half planes: normal, offset, on
uniform vec4 uTintA, uTintB; // recolor: both ends of the mix, w = on
uniform float uMul;
void main() {
  float c = max(0.0, min(vP.z + 0.5, vP.w) - max(vP.z - 0.5, -vP.w)) * vC.a;
  if (uDisc.w != 0.0) c *= clamp((uDisc.z - length(vP.xy - uDisc.xy)) * uDisc.w / uPx + 0.5, 0.0, 1.0);
  if (uCutA.w > 0.0) c *= clamp((dot(vP.xy, uCutA.xy) - uCutA.z) / uPx + 0.5, 0.0, 1.0);
  if (uCutB.w > 0.0) c *= clamp((dot(vP.xy, uCutB.xy) - uCutB.z) / uPx + 0.5, 0.0, 1.0);
  vec3 col = uTintA.w > 0.0 ? mix(uTintA.rgb, uTintB.rgb, vC.r) : vC.rgb;
  fragColor = uMul > 0.5 ? vec4(mix(vec3(1.0), col, c), 1.0) : vec4(col, c);
}`;

// the sheet: soft mottling where the ink took unevenly, and the tooth of the paper
const PAPER = PRELUDE + `
uniform float uAspect, uAmt;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float cloud = fbm(p * 5.0, 3), tooth = vnoise(p * vec2(310.0, 330.0)) * 0.6 + vnoise(p * 610.0) * 0.4;
  float k = 1.0 + uAmt * ((cloud - 0.44) * 0.10 + (tooth - 0.5) * 0.055);
  fragColor = vec4(vec3(k), 1.0);
}`;

export type RGB = readonly number[];
export const mixc = (a: RGB, b: RGB, t: number): number[] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const ease = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Perceived lightness 0..1 of a linear color. */
export const lum = (c: RGB) => Math.sqrt(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
/** The first ink that stands out from the ground it is printed on. */
export const legible = (ground: RGB, ...inks: RGB[]) => inks.find((c) => Math.abs(lum(c) - lum(ground)) > 0.24) ?? inks.reduce((a, b) => (Math.abs(lum(a) - lum(ground)) > Math.abs(lum(b) - lum(ground)) ? a : b));
export const TAU = Math.PI * 2;

const F = 8;
export class Print {
  /** Frame units per pixel. */
  px = 0.001;
  A = 1.6;
  private pInk: Program; private pPaper: Program;
  private vao: WebGLVertexArrayObject; private buf: WebGLBuffer;
  private d: Float32Array; private n = 0; private pend = false;
  private c1: RGB = [0, 0, 0]; private c2: RGB = [0, 0, 0]; private al = 1;
  private s = new Float32Array(5 * 4096); private sn = 0;
  private l = new Float32Array(2 * 4096); private r = new Float32Array(2 * 4096); private ln = 0; private rn = 0;
  private discClip = [0, 0, 0, 0]; private cutA = [0, 0, 0, 0]; private cutB = [0, 0, 0, 0];
  private out!: Target;
  constructor(private ctx: ArtContext, name: string, private cap = 60000) {
    const gl = ctx.gl;
    this.pInk = ctx.program(name + '.ink', INK, VERT);
    this.pPaper = ctx.program(name + '.paper', PAPER);
    this.d = new Float32Array(cap * F);
    this.vao = gl.createVertexArray()!; this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.d.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, F * 4, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, F * 4, 16);
    gl.bindVertexArray(null);
  }
  begin(f: Frame, out: Target, sheet: RGB) {
    this.out = out; this.A = f.aspect; this.px = 1 / Math.max(1, out.h); this.n = 0; this.noClip();
    out.clear(sheet[0], sheet[1], sheet[2], 1);
  }
  /** Current ink. With `to`, strokes can run from one color to the other (the `mix` of each point). */
  ink(c: RGB, alpha = 1, to: RGB = c) { this.c1 = c; this.c2 = to; this.al = alpha; return this; }

  // ------------------------------------------------------------ vertices
  private e(x: number, y: number, d: number, hw: number, a: number, m: number) {
    if (this.n + 3 >= this.cap) return;
    const D = this.d;
    if (this.pend) {
      this.pend = false;
      if (this.n > 0) {
        const o = this.n * F; D.copyWithin(o, o - F, o); this.n++;
        this.w(x, y, d, hw, a, m);
      }
    }
    this.w(x, y, d, hw, a, m);
  }
  private w(x: number, y: number, d: number, hw: number, a: number, m: number) {
    const D = this.d, o = this.n * F, A = this.c1, B = this.c2;
    D[o] = x; D[o + 1] = y; D[o + 2] = d; D[o + 3] = hw;
    D[o + 4] = A[0] + (B[0] - A[0]) * m; D[o + 5] = A[1] + (B[1] - A[1]) * m; D[o + 6] = A[2] + (B[2] - A[2]) * m; D[o + 7] = a * this.al;
    this.n++;
  }

  // ------------------------------------------------------------ strokes
  to(x: number, y: number, hw: number, alpha = 1, mix = 0) {
    if (this.sn >= 4095) return this;
    const o = this.sn * 5, s = this.s; s[o] = x; s[o + 1] = y; s[o + 2] = hw; s[o + 3] = alpha; s[o + 4] = mix; this.sn++;
    return this;
  }
  /** Draw the points given with `to` as one line. Open ends are cut square and softened by a pixel. */
  stroke(closed = false) {
    const s = this.s, n = this.sn, px = this.px; this.sn = 0;
    if (n < 2) return;
    this.pend = true;
    const last = closed ? n : n - 1;
    for (let i = 0; i <= last; i++) {
      const k = i % n, a = closed ? (k + n - 1) % n : Math.max(0, i - 1), b = closed ? (k + 1) % n : Math.min(n - 1, i + 1), o = k * 5;
      const x = s[o], y = s[o + 1], hw = s[o + 2];
      let ux = x - s[a * 5], uy = y - s[a * 5 + 1], vx = s[b * 5] - x, vy = s[b * 5 + 1] - y;
      const ul = Math.hypot(ux, uy), vl = Math.hypot(vx, vy);
      if (ul > 1e-9) { ux /= ul; uy /= ul; } else { ux = vl > 1e-9 ? vx / vl : 1; uy = vl > 1e-9 ? vy / vl : 0; }
      if (vl > 1e-9) { vx /= vl; vy /= vl; } else { vx = ux; vy = uy; }
      let tx = ux + vx, ty = uy + vy; const tl = Math.hypot(tx, ty);
      if (tl > 1e-6) { tx /= tl; ty /= tl; } else { tx = ux; ty = uy; }
      const miter = Math.min(2, 1 / Math.max(0.3, tx * vx + ty * vy));
      const W = hw + px, nx = -ty * W * miter, ny = tx * W * miter, d = W / px, h = hw / px, al = s[o + 3], m = s[o + 4];
      const put = (off: number, alpha: number) => { const qx = x + tx * off, qy = y + ty * off; this.e(qx + nx, qy + ny, d, h, alpha, m); this.e(qx - nx, qy - ny, -d, h, alpha, m); };
      if (!closed && i === 0) { put(-0.5 * px, 0); put(0.5 * px, al); }
      else if (!closed && i === last) { put(-0.5 * px, al); put(0.5 * px, 0); }
      else put(0, al);
    }
  }

  // ------------------------------------------------------------ areas
  a(x: number, y: number) { this.l[this.ln * 2] = x; this.l[this.ln * 2 + 1] = y; this.ln++; return this; }
  b(x: number, y: number) { this.r[this.rn * 2] = x; this.r[this.rn * 2 + 1] = y; this.rn++; return this; }
  v(x: number, y: number) { return this.a(x, y); }
  /** The convex outline given with `v`. */
  poly() {
    const n = this.ln, h = Math.ceil(n / 2), l = this.l, r = this.r;
    // split the outline into two runs that meet at the far end (an odd one shares its last point)
    for (let i = 0; i < h; i++) { const q = n - 1 - i; r[i * 2] = l[q * 2]; r[i * 2 + 1] = l[q * 2 + 1]; }
    this.ln = h; this.rn = h; this.fill();
  }
  /** Fill between the edge given with `a` and the edge given with `b` (as many points each). */
  fill() {
    const n = Math.min(this.ln, this.rn), l = this.l, r = this.r; this.ln = this.rn = 0;
    if (n < 2) return;
    const N = 2 * n, P = this.s, px = this.px; // outline: down the left edge, back up the right
    for (let i = 0; i < n; i++) { P[i * 2] = l[i * 2]; P[i * 2 + 1] = l[i * 2 + 1]; P[(N - 1 - i) * 2] = r[i * 2]; P[(N - 1 - i) * 2 + 1] = r[i * 2 + 1]; }
    let area = 0;
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; area += P[i * 2] * P[j * 2 + 1] - P[j * 2] * P[i * 2 + 1]; }
    const sg = area > 0 ? 1 : -1, O = N * 2; // offsets go behind the outline in the same scratch
    for (let i = 0; i < N; i++) {
      let a = i, b = i, ux = 0, uy = 0, vx = 0, vy = 0, ul = 0, vl = 0;
      for (let t = 0; t < 4 && ul < 1e-7; t++) { a = (a + N - 1) % N; ux = P[i * 2] - P[a * 2]; uy = P[i * 2 + 1] - P[a * 2 + 1]; ul = Math.hypot(ux, uy); }
      for (let t = 0; t < 4 && vl < 1e-7; t++) { b = (b + 1) % N; vx = P[b * 2] - P[i * 2]; vy = P[b * 2 + 1] - P[i * 2 + 1]; vl = Math.hypot(vx, vy); }
      if (ul < 1e-7 || vl < 1e-7) { P[O + i * 2] = P[O + i * 2 + 1] = 0; continue; }
      ux /= ul; uy /= ul; vx /= vl; vy /= vl;
      let tx = ux + vx, ty = uy + vy; const tl = Math.hypot(tx, ty);
      if (tl > 1e-5) { tx /= tl; ty /= tl; } else { tx = ux; ty = uy; }
      const mt = Math.min(1.8, 1 / Math.max(0.3, tx * vx + ty * vy)) * 0.5 * px * sg;
      P[O + i * 2] = ty * mt; P[O + i * 2 + 1] = -tx * mt;
    }
    this.pend = true;
    for (let i = 0; i < n; i++) { const j = N - 1 - i; this.e(P[i * 2] - P[O + i * 2], P[i * 2 + 1] - P[O + i * 2 + 1], 0.5, 1, 1, 0); this.e(P[j * 2] - P[O + j * 2], P[j * 2 + 1] - P[O + j * 2 + 1], 0.5, 1, 1, 0); }
    this.pend = true;
    for (let i = 0; i <= N; i++) { const j = i % N; this.e(P[j * 2] - P[O + j * 2], P[j * 2 + 1] - P[O + j * 2 + 1], 0.5, 1, 1, 0); this.e(P[j * 2] + P[O + j * 2], P[j * 2 + 1] + P[O + j * 2 + 1], 1.5, 1, 1, 0); }
  }

  // ------------------------------------------------------------ shapes
  /** Enough corners that a circle this big never shows them. */
  segs(r: number, sweep = TAU) { const rp = Math.max(1, r / this.px); return Math.max(6, Math.min(720, Math.ceil(Math.abs(sweep) / (2 * Math.acos(1 - Math.min(0.5, 0.06 / rp)))))); }
  disc(x: number, y: number, r: number) {
    if (r <= 0) return;
    const n = this.segs(r) & ~1; for (let i = 0; i < n; i++) { const t = (i / n) * TAU; this.v(x + Math.cos(t) * r, y + Math.sin(t) * r); } this.poly();
  }
  ellipse(x: number, y: number, rx: number, ry: number, rot = 0) {
    const n = this.segs(Math.max(rx, ry)) & ~1, c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i < n; i++) { const t = (i / n) * TAU, u = Math.cos(t) * rx, v = Math.sin(t) * ry; this.v(x + u * c - v * s, y + u * s + v * c); } this.poly();
  }
  ring(x: number, y: number, r: number, hw: number, alpha = 1) {
    if (r <= 0) return;
    const n = this.segs(r + hw); for (let i = 0; i < n; i++) { const t = (i / n) * TAU; this.to(x + Math.cos(t) * r, y + Math.sin(t) * r, hw, alpha); } this.stroke(true);
  }
  arc(x: number, y: number, r: number, hw: number, a0: number, a1: number, alpha = 1) {
    if (Math.abs(a1 - a0) * r < this.px * 0.5) return;
    const n = this.segs(r + hw, a1 - a0); for (let i = 0; i <= n; i++) { const t = a0 + ((a1 - a0) * i) / n; this.to(x + Math.cos(t) * r, y + Math.sin(t) * r, hw, alpha); } this.stroke();
  }
  rect(x0: number, y0: number, x1: number, y1: number) { this.v(x0, y0).v(x1, y0).v(x1, y1).v(x0, y1).poly(); }
  seg(x0: number, y0: number, x1: number, y1: number, hw: number, alpha = 1, hw1 = hw) { this.to(x0, y0, hw, alpha).to(x1, y1, hw1, alpha).stroke(); }

  // ------------------------------------------------------------ clips and batches
  clipDisc(x: number, y: number, r: number, inside = true) { this.discClip = [x, y, r, inside ? 1 : -1]; }
  /** Keep the side the normal points to: n·p > offset. */
  cut(nx: number, ny: number, off: number) { if (!this.cutA[3]) this.cutA = [nx, ny, off, 1]; else this.cutB = [nx, ny, off, 1]; }
  noClip() { this.discClip = [0, 0, 0, 0]; this.cutA = [0, 0, 0, 0]; this.cutB = [0, 0, 0, 0]; }
  /** Send everything drawn so far to the sheet. `keep` holds on to the shapes, to print them again in another ink or clip. */
  flush(o: { keep?: boolean; multiply?: boolean; tint?: [RGB, RGB]; sent?: boolean } = {}) {
    const gl = this.ctx.gl;
    if (this.n > 2) {
      this.out.bind();
      gl.enable(gl.BLEND);
      if (o.multiply) gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE); else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      const p = this.pInk.use().f('uAspect', this.A).f('uPx', this.px).f('uMul', o.multiply ? 1 : 0), q = (k: string, v: number[]) => p.f(k, v[0], v[1], v[2], v[3]);
      q('uDisc', this.discClip); q('uCutA', this.cutA); q('uCutB', this.cutB);
      const t = o.tint; if (t) { p.f('uTintA', t[0][0], t[0][1], t[0][2], 1).f('uTintB', t[1][0], t[1][1], t[1][2], 1); } else p.f('uTintA', 0, 0, 0, 0);
      gl.bindVertexArray(this.vao);
      if (!o.sent) { gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.d, 0, this.n * F); }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.n);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }
    if (!o.keep) this.n = 0;
  }
  /** Flush, lay the paper border over the edges (0..1) and give the sheet its texture. */
  finish(border = 0, paper: RGB = [1, 1, 1], line: RGB = [0, 0, 0], texture = 1) {
    if (border > 0.005) {
      const A = this.A, m = border * 0.075 * Math.min(1, 0.55 + 0.45 * A);
      this.ink(paper); this.rect(-1, -1, A + 1, m); this.rect(-1, 1 - m, A + 1, 2); this.rect(-1, -1, m, 2); this.rect(A - m, -1, A + 1, 2);
      const h = 0.0011 * ease(0.1, 0.5, border); this.ink(line);
      this.to(m, m, h).to(A - m, m, h).to(A - m, 1 - m, h).to(m, 1 - m, h).stroke(true);
    }
    this.flush(); this.noClip();
    const gl = this.ctx.gl;
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);
    this.pPaper.use().f('uAspect', this.A).f('uAmt', texture);
    blit(gl, this.out);
    gl.disable(gl.BLEND);
  }
  dispose() { this.ctx.gl.deleteBuffer(this.buf); this.ctx.gl.deleteVertexArray(this.vao); }
}

/** The last seconds of a Hear on the CPU: at(pitch 0..1, seconds ago) → how loud, hit(...) → how freshly struck. */
export class Past {
  private a: Float32Array; private t = 0; private wrote = -1;
  constructor(private rows = 420) { this.a = new Float32Array(rows * SPEC_N * 2); }
  push(h: Hear, dt: number) {
    this.t += Math.min(dt, 0.2);
    const to = Math.floor(this.t * 60);
    for (let r = Math.max(this.wrote + 1, to - this.rows + 1); r <= to; r++) { const o = (r % this.rows) * SPEC_N * 2; for (let k = 0; k < SPEC_N; k++) { this.a[o + k * 2] = h.spec[k]; this.a[o + k * 2 + 1] = h.hit[k]; } }
    this.wrote = to;
  }
  private get(p: number, ago: number, c: number) {
    const r = this.t * 60 - 1 - Math.max(0, ago) * 60, r0 = Math.floor(r); if (r0 < 0 || this.t * 60 - r0 > this.rows - 3) return 0;
    const u = r - r0, x = clamp01(p) * (SPEC_N - 1), k = Math.min(SPEC_N - 2, Math.floor(x)); let v = x - k; v = v * v * (3 - 2 * v);
    const o = (r0 % this.rows) * SPEC_N * 2 + k * 2 + c, q = (Math.min(this.wrote, r0 + 1) % this.rows) * SPEC_N * 2 + k * 2 + c, a = this.a;
    const A = a[o] + (a[o + 2] - a[o]) * v, B = a[q] + (a[q + 2] - a[q]) * v;
    return (A + (B - A) * u) * clamp01((this.t - Math.max(0, ago)) / 0.7); // the first notes swell in
  }
  at(pitch: number, ago: number) { return this.get(pitch, ago, 0); }
  hit(pitch: number, ago: number) { return this.get(pitch, ago, 1); }
  /** Rounded over about `w` seconds either way, so a sudden note becomes a swell and not a corner. */
  soft(pitch: number, ago: number, w: number) { let v = 0; for (let k = -4; k <= 4; k++) v += this.get(pitch, ago + (w * k) / 4.5, 0) * (1 + Math.cos((Math.PI * k) / 5)); return v / 10; }
}

/** The loudest peak in slot i of n (low to high): a few shapes that together hold the whole spectrum. */
export function slot(a: Float32Array, i: number, n: number) {
  const x0 = (i / n) * SPEC_N, x1 = ((i + 1) / n) * SPEC_N;
  if (x1 - x0 < 1.6) { const x = Math.min(SPEC_N - 1, Math.max(0, (x0 + x1) / 2 - 0.5)), k = Math.min(SPEC_N - 2, Math.floor(x)); return a[k] + (a[k + 1] - a[k]) * (x - k); }
  let m = 0; for (let k = Math.max(0, Math.floor(x0)); k < Math.min(SPEC_N, x1); k++) m = Math.max(m, a[k]); return m;
}
