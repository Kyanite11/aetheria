// PRELUDE with its noise read from two small textures instead of computed in place:
// random numbers for vnoise, and ready made layers of it for fbm. The same look, and
// Windows compiles such shaders several times faster.
//   const n = new NoiseKit(ctx)   in the constructor
//   n.bind(program)               after program.use(), for shaders built on NPRELUDE

import { PRELUDE, Target, blit, type Program } from '../../gl/core';
import type { ArtContext } from '../types';
import { Rng } from '../../lib/rng';

/** vnoise from the random texture. */
export const NOISE_FN = `
uniform sampler2D uNoise;
float vnoise(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
  ivec2 a = ivec2(i) & 255, b = (a + 1) & 255;
  return mix(mix(texelFetch(uNoise, a, 0).r, texelFetch(uNoise, ivec2(b.x, a.y), 0).r, u.x),
             mix(texelFetch(uNoise, ivec2(a.x, b.y), 0).r, texelFetch(uNoise, b, 0).r, u.x), u.y);
}
`;
/** fbm with 2, 3, 4 or 5 octaves (pass a constant); it repeats every 32 units. */
export const FBM_FN = `
uniform sampler2D uFbm;
float fbm(vec2 p, int oct) {
  vec4 v = textureLod(uFbm, p / 32.0, 0.0);
  return oct <= 2 ? v.x : oct == 3 ? v.y : oct == 4 ? v.z : v.w;
}
`;
export const NPRELUDE = PRELUDE.replace(/float vnoise\(vec2 p\) \{[\s\S]*?\n\}\n/, NOISE_FN).replace(/float fbm\(vec2 p, int oct\) \{[\s\S]*?\n\}\n/, FBM_FN);

const LAYERS = PRELUDE.replace(/float vnoise\(vec2 p\) \{[\s\S]*?\n\}\n/, '').replace(/float fbm\(vec2 p, int oct\) \{[\s\S]*?\n\}\n/, '') + `
uniform sampler2D uNoise;
void main() {
  vec4 o = vec4(0.0); float a = 0.5; int per = 32; vec2 p = vUv * 32.0;
  for (int k = 0; k < 5 + uZero_; k++) {
    ivec2 i = ivec2(floor(p)); vec2 f = fract(p), u = f * f * (3.0 - 2.0 * f);
    ivec2 A = i % per, B = (i + 1) % per, s = ivec2(k * 47, k * 91);
    float n00 = texelFetch(uNoise, (A + s) & 255, 0).r, n10 = texelFetch(uNoise, (ivec2(B.x, A.y) + s) & 255, 0).r;
    float n01 = texelFetch(uNoise, (ivec2(A.x, B.y) + s) & 255, 0).r, n11 = texelFetch(uNoise, (B + s) & 255, 0).r;
    float n = a * mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y);
    o += n * vec4(k < 2 ? 1.0 : 0.0, k < 3 ? 1.0 : 0.0, k < 4 ? 1.0 : 0.0, 1.0);
    a *= 0.5; p *= 2.0; per *= 2;
  }
  fragColor = o;
}`;

export class NoiseKit {
  tex: WebGLTexture;
  private layers: Target | null = null;
  private p: Program;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl, t = gl.createTexture()!, d = new Uint8Array(65536), r = new Rng(4711);
    this.p = ctx.program('noise.layers', LAYERS);
    for (let i = 0; i < d.length; i++) d[i] = Math.floor(r.next() * 256);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, d);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT);
    this.tex = t;
  }
  /** Call once at the start of a frame (it draws the first time, so before binding a target). */
  ready() {
    if (this.layers) return;
    const gl = this.ctx.gl;
    this.layers = new Target(gl, 1024, 1024, this.ctx.caps.floatRT, true, gl.REPEAT);
    gl.disable(gl.BLEND);
    this.p.use().tex('uNoise', this.tex); blit(gl, this.layers);
  }
  bind(p: Program) { return p.tex('uNoise', this.tex).tex('uFbm', this.layers!.tex); }
  dispose() { this.ctx.gl.deleteTexture(this.tex); this.layers?.dispose(); }
}
