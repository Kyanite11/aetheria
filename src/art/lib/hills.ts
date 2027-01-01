// Hills in mist, painted in layers from far to near, for Sumi and Watercolor.
// Each ridge line is kept as a row of heights, so trees can stand on it, and the
// spectrum slowly lifts it: the far ridges follow the bass, the near ones the melody.

import { PRELUDE, type GL, type Program } from '../../gl/core';
import type { ArtContext } from '../types';
import { noise1 } from '../../lib/rng';
import type { RGB } from './brushwork';
import type { Hear } from './hear';

const N = 256, MAX = 7;
export interface Ridge { y: number; amp: number; x: number; wide: number; seed: number; rough: number; dens: number; fall: number; pig: RGB; lift: number }

const FRAG = PRELUDE + `
uniform sampler2D uH;
uniform float uAspect, uPx, uWet, uTime;
uniform int uN;
uniform vec4 uR[${MAX}];       // strength, how far the color runs down, seed, how far it is painted
uniform vec3 uPig[${MAX}];
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec3 a = vec3(0.0);
  float grain = vnoise(p * 420.0) * 0.55 + vnoise(p * 150.0 + 3.0) * 0.45 - 0.5;
  for (int i = 0; i < uN + uZero_; i++) {
    vec4 R = uR[i];
    float row = (float(i) + 0.5) / ${MAX.toFixed(1)}, e = 1.5 / ${N.toFixed(1)};
    float on = smoothstep(0.0, 0.10, R.w * 1.16 - vUv.x - 0.05 * fbm(p * 6.0 + R.z, 2));
    if (on <= 0.0) continue;
    float h = texture(uH, vec2(vUv.x, row)).r, slope = (texture(uH, vec2(vUv.x + e, row)).r - texture(uH, vec2(vUv.x - e, row)).r) / (2.0 * e * uAspect);
    float d = (h - p.y) / sqrt(1.0 + slope * slope) + grain * mix(0.0028, 0.0016, uWet);
    float soft = uPx * 0.8 + mix(0.0012, 0.0020, uWet), cov = smoothstep(-soft, soft, d);
    if (cov <= 0.0) continue;
    float deep = max(h - p.y, 0.0), mist = exp(-deep / R.y) * (1.0 - 0.6 * smoothstep(R.y * 1.2, R.y * 3.5, deep));
    // mist lies in the valleys and moves through them slowly
    float drift = fbm(vec2(p.x * 2.1 - uTime * 0.012 + R.z, p.y * 5.5 + R.z), 4);
    mist *= 1.0 - 0.75 * smoothstep(0.42, 0.72, drift) * smoothstep(0.1, 1.1, deep / R.y);
    float pool = 0.62 + 0.76 * fbm(p * vec2(6.0, 9.0) + R.z, 4);
    // the side of the brush dragged down the slope
    vec2 q = vec2(p.x + slope * deep * 0.9 + 0.05 * vnoise(p * 9.0), deep);
    float drag = vnoise(vec2(q.x * 46.0 + R.z, q.y * 9.0)) * 0.6 + vnoise(vec2(q.x * 120.0 - R.z, q.y * 22.0)) * 0.4;
    float streak = smoothstep(0.52, 0.80, drag) * exp(-deep / (R.y * 0.75)) * (1.0 - uWet);
    float line = exp(-d / mix(0.0055, 0.0030, uWet)) * mix(0.25 + 0.75 * smoothstep(0.32, 0.62, vnoise(vec2(p.x * 17.0 + R.z, 4.0))), 0.45, uWet);
    a += uPig[i] * R.x * cov * on * (mist * pool + 0.20 * streak + 0.50 * line);
  }
  fragColor = vec4(a, 0.0);
}`;

const SKY = PRELUDE + `
uniform float uAspect;
uniform vec3 uSky, uGlow;
uniform vec4 uSkyR;            // strength, where it starts, seed, how far it is painted
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec3 a = vec3(0.0);
  // a wet sky: color let down from the top, with clouds left open, and warmth near the horizon
  float n = fbm(vec2(p.x * 1.5 + uSkyR.z, p.y * 3.4) + 0.5 * fbm(p * 2.2 + uSkyR.z, 2), 5), open = smoothstep(0.34, 0.62, n + 0.22 * (p.y - 0.6));
  float on = smoothstep(0.0, 0.25, uSkyR.w * 1.3 - (1.0 - p.y)), mottled = 0.72 + 0.56 * fbm(p * 7.0 + 2.0, 3);
  a += uSky * uSkyR.x * smoothstep(uSkyR.y, 1.05, p.y + 0.10 * (n - 0.5)) * mix(0.28, 1.0, open) * mottled * on;
  a += uGlow * uSkyR.x * exp(-pow((p.y - uSkyR.y - 0.06 + 0.10 * (n - 0.5)) / 0.13, 2.0)) * 0.55 * mottled * on;
  fragColor = vec4(a, 0.0);
}`;

export class Hills {
  ridges: Ridge[] = [];
  h = new Float32Array(N * MAX);
  private base = new Float32Array(N * MAX);
  private tex: WebGLTexture; private p: Program; private pSky: Program; private r = new Float32Array(MAX * 4); private pig = new Float32Array(MAX * 3);
  private sm = new Float32Array(32);
  constructor(private ctx: ArtContext) {
    const gl: GL = ctx.gl;
    this.p = ctx.program('brush.hills', FRAG); this.pSky = ctx.program('brush.sky', SKY);
    this.tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, MAX, 0, gl.RED, gl.FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  set(ridges: Ridge[], A: number) {
    this.ridges = [];
    ridges.slice(0, MAX).forEach((r, i) => this.put(i, r, A));
  }
  /** Put a new ridge in this place. */
  put(i: number, r: Ridge, A: number) {
    {
      this.ridges[i] = r;
      for (let j = 0; j < N; j++) {
        const x = (j / (N - 1)) * A, c = (x - r.x) / r.wide, hump = Math.exp(-c * c);
        // ridged noise: sharp at the tops, round in the saddles
        let n = 0, a = 0.55, f = 2.1;
        for (let o = 0; o < 6; o++) { const v = 1 - Math.abs(2 * noise1(x * f + r.seed * 13 + o * 7, r.seed + o) - 1); n += a * (o < 2 ? v * v : v - 0.5); a *= o < 2 ? 0.5 : 0.42 + 0.16 * r.rough; f *= 2.15; }
        this.base[i * N + j] = r.y - r.amp * 0.35 + r.amp * (0.30 + 0.95 * hump) * (0.25 + n) + r.amp * 0.55 * hump;
      }
    }
    this.h.set(this.base.subarray(i * N, i * N + N), i * N);
  }
  /** Height of ridge i at x (frame units), and its slope. */
  at(i: number, x: number, A: number) { const j = Math.max(1, Math.min(N - 2, Math.round((x / A) * (N - 1)))), o = i * N + j; return { y: this.base[o], slope: (this.base[o + 1] - this.base[o - 1]) * (N - 1) / (2 * A) }; }
  update(hear: Hear, dt: number, live: number) {
    for (let k = 0; k < 32; k++) { // what sounds, and more so what was just struck
      const v = 0.55 * Math.max(hear.spec[k * 2], hear.spec[k * 2 + 1]) + 0.95 * Math.max(hear.hit[k * 2], hear.hit[k * 2 + 1]); this.sm[k] += (v - this.sm[k]) * (1 - Math.exp(-dt / (v > this.sm[k] ? 0.14 : 0.75))); }
    const n = this.ridges.length;
    for (let i = 0; i < n; i++) {
      const r = this.ridges[i], lo = (i / n) * 16;
      for (let j = 0; j < N; j++) {
        // a stretch of the scale laid along the ridge, as one smooth swell
        const f = lo + (j / (N - 1)) * 15, k = Math.floor(f), t = f - k, s = t * t * (3 - 2 * t);
        this.h[i * N + j] = this.base[i * N + j] + r.lift * live * (this.sm[k] * (1 - s) + this.sm[Math.min(31, k + 1)] * s);
      }
    }
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, MAX, gl.RED, gl.FLOAT, this.h);
  }
  /** `done(i)` is how far ridge i is painted, 0..1; the sky is -1. */
  draw(o: { A: number; px: number; time: number; wet: boolean; ink: number; done: (i: number) => number; sky?: RGB; glow?: RGB; skyInk?: number; skyFrom?: number; skySeed?: number; left?: (i: number) => number }) {
    const gl = this.ctx.gl;
    this.ridges.forEach((r, i) => { this.r.set([r.dens * o.ink * (o.left?.(i) ?? 1), r.fall, r.seed * 9.7, o.done(i)], i * 4); this.pig.set(r.pig, i * 3); });
    if (o.sky && o.glow) { this.pSky.use().f('uAspect', o.A).v3('uSky', o.sky).v3('uGlow', o.glow).f('uSkyR', (o.skyInk ?? 1) * o.ink * (o.left?.(-1) ?? 1), o.skyFrom ?? 0.5, o.skySeed ?? 0, o.done(-1)); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    this.p.use().tex('uH', this.tex).f('uAspect', o.A).f('uPx', o.px).f('uWet', o.wet ? 1 : 0).f('uTime', o.time).i('uN', this.ridges.length).v4('uR', this.r).v3('uPig', this.pig);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  dispose() { this.ctx.gl.deleteTexture(this.tex); }
}
