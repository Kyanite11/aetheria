// What an artwork hears, made easier to see.
//
// The raw spectrum is mostly a gentle slope with a few peaks on it, so shapes
// driven by it barely move. `Hear` turns it into three things that read well:
//   spec[64]  the peaks, standing out from their neighbours, filling 0..1
//   hit[64]   "this pitch was just struck": jumps on a new note, rings out
//   low/mid/high, and `travel`, a distance that grows with the music (never jumps)
// `Trail` keeps the last seconds of both in a texture, so a shader can ask what
// the music was at a pitch some seconds ago (ripples, tunnels, terrain, rings).

import type { GL } from '../../gl/core';
import type { Frame } from '../types';
import { SPEC_N, env } from '../../audio/features';

export class Hear {
  /** Peaks of the spectrum, 0..1, smooth across neighbours. */
  spec = new Float32Array(SPEC_N);
  /** Struck just now, 0..1, one value per pitch. */
  hit = new Float32Array(SPEC_N);
  low = 0; mid = 0; high = 0;
  /** Phrase loudness 0..1, calm. */
  energy = 0;
  /** Grows by about 1 per second with music, about 0.25 without. Use it as a phase or a distance. */
  travel = 0;
  private slow = new Float32Array(SPEC_N);
  private prev = new Float32Array(SPEC_N);
  private tmp = new Float32Array(SPEC_N);
  private peak = 0.3;
  private hitPeak = 0.12;
  private speed = 0.25;
  private begun = false;
  /** `rel` is how long peaks take to fall, `ring` how long a struck pitch rings (seconds). */
  constructor(public rel = 0.28, public ring = 0.45) {}
  update(f: Frame) {
    const s = f.audio.spectrum, n = SPEC_N, dt = Math.max(1e-4, f.realDt), lively = f.shared.lively;
    // the Reactivity slider: 1 at 50, and past 50 the strongest peaks may stand out of the frame they fill at 50
    const react = lively <= 0.5 ? 0.3 + 1.4 * lively : 1 + 1.3 * (lively - 0.5), most = lively <= 0.5 ? 1 : 1 + 0.6 * (lively - 0.5);
    let top = 0, hTop = 0;
    if (!this.begun) { this.begun = true; this.slow.set(s); } // nothing counts as struck in the first frame
    for (let k = 0; k < n; k++) {
      // the floor: what the neighbourhood is doing, so a peak is measured against it
      let sum = 0, w = 0;
      for (let j = -7; j <= 7; j++) { const i = k + j; if (i < 0 || i >= n) continue; sum += s[i]; w++; }
      const x = Math.max(0, s[k] - 0.62 * (sum / w));
      this.tmp[k] = x;
      if (x > top) top = x;
      const d = Math.max(0, s[k] - this.slow[k]);
      this.prev[k] = d;
      if (d > hTop) hTop = d;
      this.slow[k] = env(this.slow[k], s[k], dt, 0.16, 0.3);
    }
    this.peak = Math.max(0.13, env(this.peak, top, dt, 0.12, 5));
    this.hitPeak = Math.max(0.09, env(this.hitPeak, hTop, dt, 0.08, 5));
    for (let k = 0; k < n; k++) {
      const a = this.tmp[Math.max(0, k - 1)], b = this.tmp[k], c = this.tmp[Math.min(n - 1, k + 1)];
      const v = Math.min(most, Math.pow(Math.max(b, (a + 2 * b + c) / 4) / this.peak, 1.25) * react);
      this.spec[k] = env(this.spec[k], v, dt, 0.028, this.rel);
      const h = Math.min(most, Math.max(0, (this.prev[k] / this.hitPeak - 0.3) / 0.7) * react);
      this.hit[k] = h > this.hit[k] ? env(this.hit[k], h, dt, 0.012, 1) : this.hit[k] * Math.exp(-dt / this.ring);
    }
    const mean = (a: number, b: number) => { let m = 0; for (let k = a; k < b; k++) m = Math.max(m, this.spec[k]); return m; };
    this.low = env(this.low, mean(0, 16), dt, 0.03, 0.3);
    this.mid = env(this.mid, mean(16, 42), dt, 0.03, 0.3);
    this.high = env(this.high, mean(42, 64), dt, 0.02, 0.2);
    this.energy = env(this.energy, f.audio.energySlow * (1 - 0.7 * (f.rest ?? 0)), dt, 0.8, 1.6);
    // speed eases, so the distance never jerks on a beat
    this.speed = env(this.speed, 0.25 + 0.55 * this.energy + 0.55 * f.audio.energyFast * react * (1 - (f.rest ?? 0)), dt, 0.35, 0.9);
    this.travel += this.speed * f.dt;
  }
  /** Peak strength at a position 0 (lowest) .. 1 (highest), interpolated. */
  at(x: number) { return lerpAt(this.spec, x); }
  hitAt(x: number) { return lerpAt(this.hit, x); }
}

function lerpAt(a: Float32Array, x: number) {
  const p = Math.min(1, Math.max(0, x)) * (a.length - 1), i = Math.floor(p), t = p - i;
  return a[i] + ((a[Math.min(a.length - 1, i + 1)]) - a[i]) * t;
}

const RATE = 60;
/** The last `rows / 60` seconds of a Hear, as a texture (r = spec, g = hit). */
export class Trail {
  tex: WebGLTexture;
  private t = 0;
  private wrote = -1;
  private row = new Float32Array(SPEC_N * 2);
  constructor(private gl: GL, public rows = 512) {
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, SPEC_N, rows, 0, gl.RG, gl.FLOAT, new Float32Array(SPEC_N * rows * 2));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  }
  /** Call once a frame, after Hear.update. */
  push(h: Pick<Hear, 'spec' | 'hit'>, dt: number) {
    const gl = this.gl;
    this.t += Math.min(dt, 0.1);
    const to = Math.floor(this.t * RATE);
    if (to === this.wrote) return;
    for (let k = 0; k < SPEC_N; k++) { this.row[k * 2] = h.spec[k]; this.row[k * 2 + 1] = h.hit[k]; }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (let r = Math.max(this.wrote + 1, to - this.rows + 1); r <= to; r++) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r % this.rows, SPEC_N, 1, gl.RG, gl.FLOAT, this.row);
    this.wrote = to;
  }
  /** Pass as uniform uTrailHead (vec2). */
  get head(): [number, number] { return [(this.t * RATE) % this.rows, this.rows]; }
  dispose() { this.gl.deleteTexture(this.tex); }
}
/** GLSL: trail(pitch 0..1, seconds ago) → vec2(peak, struck). Fades out at the end of its memory. */
export const TRAIL_GLSL = `
uniform sampler2D uTrail;
uniform vec2 uTrailHead;
vec2 trail(float pitch, float ago) {
  float r = uTrailHead.x - 1.5 - max(ago, 0.0) * 60.0;
  vec2 v = textureLod(uTrail, vec2((clamp(pitch, 0.0, 1.0) * 63.0 + 0.5) / 64.0, (r + 0.5) / uTrailHead.y), 0.0).rg;
  return v * (1.0 - smoothstep(0.86, 0.97, ago * 60.0 / uTrailHead.y));
}
// the same as a round curve through the pitches (cubic B-spline): for anything whose shape is bent by the music,
// because straight lines between 64 pitches show as corners
vec2 trailRound(float pitch, float ago) {
  float x = clamp(pitch, 0.0, 1.0) * 63.0, i = floor(x), f = x - i, g = 1.0 - f;
  float w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w2 = (4.0 - 6.0 * g * g + 3.0 * g * g * g) / 6.0, w3 = f * f * f / 6.0;
  return trail((i - 1.0) / 63.0, ago) * w0 + trail(i / 63.0, ago) * w1 + trail((i + 1.0) / 63.0, ago) * w2 + trail((i + 2.0) / 63.0, ago) * w3;
}
`;
