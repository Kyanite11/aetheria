// What the music was, smooth enough to bend a line with.
//
// `Trail` (hear.ts) writes the newest values into every row it skipped, which
// shows up as little stairs when its history becomes a shape and the frame rate
// drops. `Echo` keeps the same history for the same GLSL (TRAIL_GLSL), but eases every
// attack and glides between frames, so waves made from it are always round.
// Neighbouring pitches share a peak: no note falls between two lines.

import type { GL, Program } from '../../gl/core';
import type { Frame } from '../types';
import { SPEC_N, env } from '../../audio/features';
import { Hear } from './hear';

const RATE = 60;

export class Echo {
  tex: WebGLTexture;
  /** Eased peaks and strikes as they are now. */
  spec = new Float32Array(SPEC_N);
  hit = new Float32Array(SPEC_N);
  private last = new Float32Array(SPEC_N * 2);
  private now = new Float32Array(SPEC_N * 2);
  private rowsBuf: Float32Array;
  private t = 0;
  private tPrev = 0;
  private wrote = -1;
  constructor(private gl: GL, public rows = 512, private spread = 2, private attack = 0.045) {
    this.rowsBuf = new Float32Array(SPEC_N * 2);
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, SPEC_N, rows, 0, gl.RG, gl.FLOAT, new Float32Array(SPEC_N * rows * 2));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /** Once a frame, after Hear.update. */
  push(h: Hear, f: Frame) {
    const gl = this.gl, n = SPEC_N, r = this.spread, dt = Math.min(Math.max(f.dt, 0), 0.1), quiet = 1 - (f.rest ?? 0);
    for (let k = 0; k < n; k++) {
      let s = 0, t = 0;
      for (let j = -r; j <= r; j++) {
        const i = Math.min(n - 1, Math.max(0, k + j)), g = 1 - Math.abs(j) / (r * 2.2 + 1);
        s = Math.max(s, h.spec[i] * g); t = Math.max(t, h.hit[i] * g);
      }
      this.spec[k] = env(this.spec[k], s * quiet, f.realDt, this.attack, 0.12);
      this.hit[k] = env(this.hit[k], t * quiet, f.realDt, this.attack, 0.12);
    }
    this.last.set(this.now);
    for (let k = 0; k < n; k++) { this.now[k * 2] = this.spec[k]; this.now[k * 2 + 1] = this.hit[k]; }
    this.tPrev = this.t; this.t += dt;
    const to = Math.floor(this.t * RATE), from = Math.max(this.wrote + 1, to - this.rows + 1);
    if (to < from) return;
    const a = this.tPrev * RATE, span = Math.max(1e-6, (this.t - this.tPrev) * RATE), b = this.rowsBuf;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (let y = from; y <= to; y++) {
      const m = Math.min(1, Math.max(0, (y - a) / span));
      for (let i = 0; i < n * 2; i++) b[i] = this.last[i] + (this.now[i] - this.last[i]) * m;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y % this.rows, n, 1, gl.RG, gl.FLOAT, b);
    }
    this.wrote = to;
  }
  /** Sets uTrail and uTrailHead. */
  bind(p: Program) { return p.tex('uTrail', this.tex).f('uTrailHead', (this.t * RATE) % this.rows, this.rows); }
  dispose() { this.gl.deleteTexture(this.tex); }
}
