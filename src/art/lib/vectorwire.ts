// Surfaces drawn as light: a shape is one GLSL function of (u, v), evaluated in the
// vertex shader, and shown as smooth lines of a chosen pixel width over a skin that
// hides what is behind it. Nothing is stepped or rebuilt on the CPU, so a surface
// that reads the music's trail moves continuously.
//
// The artwork gives:
//   geometry   void wire(vec2 uv, out vec3 pos, out vec4 inf)
//   ink        vec4 ink(vec2 uv, vec3 pos, vec4 inf, vec3 nrm, float dist, out float width)   color (light) and coverage; width in px at 1000 px high
//   skin       vec4 skin(vec2 uv, vec3 pos, vec4 inf, vec3 nrm, vec3 view)            color and coverage, per pixel
//   sky        vec3 sky(vec3 dir, vec2 p)                                             per pixel, dir = the direction you look in

import { PRELUDE, blit, type GL, type Program, type Target } from '../../gl/core';
import type { ArtContext } from '../types';
import { SPEC_N, env } from '../../audio/features';
import { Hear, Trail } from './hear';
import { SmoothTarget, setM4, lookAt, perspective, mul, norm, sub, cross, type M4, type V3 } from './solid';

const BODY = PRELUDE.replace('in vec2 vUv;', '').replace('out vec4 fragColor;', '');
/** row(texture, head, pitch, ago): the music at a pitch, some way back, smooth across pitches (r = height, g = struck). */
export const ROW_GLSL = `
vec2 row(sampler2D t, vec2 head, float pitch, float ago) {
  float x = clamp(pitch, 0.0, 1.0) * 63.0, i = floor(x), f = x - i, f2 = f * f, f3 = f2 * f;
  vec4 w = vec4(1.0 - 3.0 * f + 3.0 * f2 - f3, 4.0 - 6.0 * f2 + 3.0 * f3, 1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3, f3) / 6.0;
  float a = w.x + w.y, b = w.z + w.w, r = (head.x - 1.0 - max(ago, 0.0) * 60.0) / head.y;
  vec2 v = a * textureLod(t, vec2((i - 0.5 + w.y / a) / 64.0, r), 0.0).rg + b * textureLod(t, vec2((i + 1.5 + w.w / b) / 64.0, r), 0.0).rg;
  return v * (1.0 - smoothstep(0.86, 0.97, ago * 60.0 / head.y));
}
`;
const CAM = `
uniform mat4 uVP;
uniform vec3 uEye, uRight, uUp, uFwd;
uniform vec2 uRes;
uniform float uFoc;
`;
const lineVert = (geo: string, ink: string, nrm: boolean) => `${BODY}${CAM}
uniform float uN, uSegs, uAxis, uClosed, uHalo, uBias;
uniform float uCross, uCrossAt;
out vec4 vCol;
out vec3 vEdge;
out vec2 vBead;
float bead = 0.0; // ink may set this: how much light gathers where the two families of lines cross
${geo}
${ink}
vec2 at(float k) { float l = (float(gl_InstanceID) + 0.5 * (1.0 - uClosed)) / uN; return uAxis < 0.5 ? vec2(l, k) : vec2(k, l); }
void main() {
  float seg = float(gl_VertexID >> 1) / uSegs, side = float(gl_VertexID & 1) * 2.0 - 1.0, h = 1.0 / uSegs;
  vec3 pp[4]; vec4 ii[4];
  for (int i = 0; i < ${nrm ? 4 : 3} + uZero_; i++) {
    float o = i == 1 ? -h : i == 2 ? h : 0.0;
    vec2 q = at(seg + o);
    if (i == 3) q += uAxis < 0.5 ? vec2(0.004, 0.0) : vec2(0.0, 0.004);
    wire(q, pp[i], ii[i]);
  }
  vec4 c = uVP * vec4(pp[0], 1.0), a = uVP * vec4(pp[1], 1.0), b = uVP * vec4(pp[2], 1.0);
  vec2 d = (b.xy * a.w - a.xy * b.w) * uRes * (a.w * b.w < 0.0 ? -1.0 : 1.0);
  d = dot(d, d) > 1e-16 ? normalize(d) : vec2(1.0, 0.0);
  vec3 nr = ${nrm ? 'cross(pp[2] - pp[1], pp[3] - pp[0])' : 'vec3(0.0)'};
  nr = dot(nr, nr) > 1e-14 ? normalize(nr) : vec3(0.0, 1.0, 0.0);
  float w = 1.0;
  vec4 col = ink(at(seg), pp[0], ii[0], nr, c.w, w);
  float px = uRes.y / 1000.0, hw = 0.5 * w * px, thin = min(1.0, hw / 0.5);
  hw = max(hw, 0.5);
  float pad = 1.0 + uHalo * (1.5 + 5.0 * hw);
  vCol = col * thin * step(0.02, c.w);
  vBead = vec2(seg * uCross - uCrossAt, bead);
  vEdge = vec3(side * (hw + pad), hw, pad);
  c.xy += vec2(-d.y, d.x) * side * (hw + pad) * 2.0 / uRes * c.w;
  c.z -= uBias * c.w;
  gl_Position = c;
}`;
const LINE_FRAG = `${BODY}
in vec4 vCol;
in vec3 vEdge;
in vec2 vBead;
out vec4 fragColor;
uniform float uHalo;
void main() {
  float e = abs(vEdge.x) - vEdge.y;
  float core = clamp(0.5 - e, 0.0, 1.0);
  float k = clamp(1.0 - max(e, 0.0) / vEdge.z, 0.0, 1.0);
  float glow = uHalo * 0.24 * k * k * k;
  float l = max(core, glow);
  // a round drop of light on each crossing, gone before the crossings crowd together
  float per = max(fwidth(vBead.x), 1e-5), d = (abs(fract(vBead.x - 0.5) - 0.5)) / per;
  float size = vEdge.y + 0.9;
  l += vBead.y * exp(-(d * d + vEdge.x * vEdge.x) / (2.0 * size * size)) * smoothstep(5.0, 16.0, 1.0 / per) * k;
  fragColor = vec4(vCol.rgb * l, vCol.a * core);
}`;
const skinVert = (geo: string) => `${BODY}${CAM}
uniform float uN, uSegs, uAxis;
out vec2 vQ;
out vec3 vPos, vNrm;
out vec4 vInf;
${geo}
void main() {
  // strips run across u (axis 0) or along v (axis 1), the last one first, so the far ones lie underneath
  float s = (uN - float(gl_InstanceID) - float(gl_VertexID & 1)) / uN, k = float(gl_VertexID >> 1) / uSegs;
  vec2 q = uAxis < 0.5 ? vec2(k, s) : vec2(s, k), h = uAxis < 0.5 ? vec2(1.0 / uSegs, 1.0 / uN) : vec2(1.0 / uN, 1.0 / uSegs);
  vec3 pp[3]; vec4 ii[3];
  for (int i = 0; i < 3 + uZero_; i++) {
    vec2 o = i == 1 ? vec2(h.x, 0.0) : i == 2 ? vec2(0.0, h.y) : vec2(0.0);
    wire(q + o, pp[i], ii[i]);
  }
  vec3 n = cross(pp[1] - pp[0], pp[2] - pp[0]);
  vNrm = dot(n, n) > 1e-14 ? normalize(n) : vec3(0.0, 1.0, 0.0);
  vQ = q; vPos = pp[0]; vInf = ii[0];
  gl_Position = uVP * vec4(pp[0], 1.0);
}`;
const skinFrag = (skin: string) => `${BODY}${CAM}
in vec2 vQ;
in vec3 vPos, vNrm;
in vec4 vInf;
out vec4 fragColor;
${skin}
void main() {
  vec3 v = normalize(uEye - vPos), n = normalize(vNrm);
  vec4 c = skin(vQ, vPos, vInf, n, v);
  if (c.a < 0.01) discard; // faded parts must not hide anything
  fragColor = vec4(c.rgb * c.a, c.a);
}`;
const skyFrag = (sky: string) => `${PRELUDE}${CAM}
${sky}
void main() {
  vec2 p = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  vec3 dir = normalize(uFwd * uFoc + uRight * p.x + uUp * p.y);
  fragColor = vec4(max(sky(dir, p), 0.0), 1.0);
}`;
const COPY = PRELUDE + `
uniform sampler2D uSrc;
void main() { fragColor = vec4(max(texture(uSrc, vUv).rgb, 0.0), 1.0); }`;

export interface Camera { eye: V3; at: V3; up?: V3; /** focal length: frame heights per unit of distance */ foc: number; near?: number; far?: number; /** moves the picture, in frame heights */ shift?: [number, number] }
export type Setter = (p: Program) => void;

export class Wires {
  private pLine: Program; private pSkin: Program; private pSky: Program; private pCopy: Program;
  private ms: SmoothTarget | null = null;
  private vao: WebGLVertexArrayObject;
  private w = 1; private h = 1;
  private vp: M4 = new Float32Array(16);
  private cam!: Camera; private basis: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, -1]];
  private gl: GL;
  constructor(private ctx: ArtContext, name: string, src: { geometry: string; ink: string; skin: string; sky: string; /** give ink the surface normal (costs a fourth look at the surface) */ normals?: boolean }) {
    this.gl = ctx.gl;
    this.pLine = ctx.program(name + '.line', LINE_FRAG, lineVert(src.geometry, src.ink, !!src.normals));
    this.pSkin = ctx.program(name + '.skin', skinFrag(src.skin), skinVert(src.geometry));
    this.pSky = ctx.program(name + '.sky', skyFrag(src.sky));
    this.pCopy = ctx.program(name + '.copy', COPY);
    this.vao = ctx.gl.createVertexArray()!;
  }
  resize(w: number, h: number) {
    if (this.ms && w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.ms?.dispose();
    this.ms = new SmoothTarget(this.gl, w, h, this.ctx.caps.floatRT, 4);
  }
  private common(p: Program) {
    const c = this.cam, b = this.basis;
    p.use();
    setM4(this.gl, p.loc('uVP'), this.vp);
    p.f('uEye', c.eye[0], c.eye[1], c.eye[2]).v3('uRight', b[0]).v3('uUp', b[1]).v3('uFwd', b[2]).f('uRes', this.w, this.h).f('uFoc', c.foc);
  }
  /** Starts the picture and paints the sky. */
  begin(cam: Camera, set: Setter) {
    const gl = this.gl;
    this.cam = cam;
    const fwd = norm(sub(cam.at, cam.eye)), right = norm(cross(fwd, cam.up ?? [0, 1, 0])), up = cross(right, fwd);
    const s = cam.shift ?? [0, 0], proj = perspective(2 * Math.atan(0.5 / cam.foc), this.w / this.h, cam.near ?? 0.1, cam.far ?? 200);
    proj[8] = -s[0] * 2 * this.h / this.w; proj[9] = -s[1] * 2;
    this.vp = mul(proj, lookAt(cam.eye, cam.at, cam.up));
    // the sky's rays leave from the moved center
    this.basis = [right, up, [fwd[0] - (right[0] * s[0] + up[0] * s[1]) / cam.foc, fwd[1] - (right[1] * s[0] + up[1] * s[1]) / cam.foc, fwd[2] - (right[2] * s[0] + up[2] * s[1]) / cam.foc]];
    this.ms!.begin();
    gl.bindVertexArray(this.vao);
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
    this.common(this.pSky); set(this.pSky);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  /** The surface itself: hides what is behind it. `axis` 0: strips stacked along v, far (v = 1) to near. */
  skin(set: Setter, strips: number, segs: number, axis = 0, depth = true, clear = false) {
    const gl = this.gl, p = this.pSkin;
    this.common(p); p.f('uN', strips).f('uSegs', segs).f('uAxis', axis); set(p);
    gl.depthMask(depth);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    if (clear) { // see-through folds: find the nearest one first, so only that one is tinted
      gl.colorMask(false, false, false, false);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segs + 1) * 2, strips);
      gl.colorMask(true, true, true, true);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segs + 1) * 2, strips);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  /** `n` lines at even steps of u running along v (axis 0), or of v running along u (axis 1). */
  lines(set: Setter, n: number, segs: number, axis = 0, o: { closed?: boolean; halo?: number; depth?: boolean; bias?: number; /** how many lines of the other family cross these, and whether that family is closed */ cross?: number; crossClosed?: boolean } = {}) {
    const gl = this.gl, p = this.pLine;
    this.common(p); p.f('uN', n).f('uSegs', segs).f('uAxis', axis).f('uClosed', o.closed ? 1 : 0).f('uHalo', o.halo ?? 1).f('uBias', o.bias ?? 0.0004).f('uCross', o.cross ?? 0).f('uCrossAt', o.crossClosed ? 0 : 0.5); set(p);
    gl.depthMask(false);
    if (o.depth === false) gl.disable(gl.DEPTH_TEST);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segs + 1) * 2, n);
    gl.enable(gl.DEPTH_TEST);
  }
  end(out: Target) {
    this.gl.bindVertexArray(null);
    this.ms!.end();
    this.pCopy.use().tex('uSrc', this.ms!.tex);
    blit(this.gl, out);
  }
  dispose() { this.ms?.dispose(); this.gl.deleteVertexArray(this.vao); }
}

/**
 * What Hear hears, shaped for terrain: neighbouring pitches melt into broad, smooth
 * peaks that rise in a few frames and sink slowly. Keeps the arrays a Trail wants.
 */
export class Relief extends Hear {
  spec2 = new Float32Array(SPEC_N);
  hit2 = new Float32Array(SPEC_N);
  private lead = new Float32Array(SPEC_N);
  constructor(public width = 2.2, public rise = 0.06, public fall = 0.5) { super(0.3, 0.4); }
  private life = 0;
  shape(dt: number) {
    // the first notes of a fresh picture rise gently instead of standing up as one wall
    this.life = Math.min(1, this.life + dt / 2.5);
    const open = this.life * this.life * (3 - 2 * this.life);
    const n = SPEC_N, s = this.spec, R = Math.ceil(this.width * 2.4);
    for (let k = 0; k < n; k++) {
      let sum = 0, w = 0, top = 0;
      for (let j = -R; j <= R; j++) {
        const i = Math.min(n - 1, Math.max(0, k + j)), g = Math.exp(-0.5 * (j / this.width) ** 2);
        sum += s[i] * g; w += g; top = Math.max(top, s[i] * g);
      }
      // two steps, so a peak starts and ends its rise softly
      this.lead[k] = env(this.lead[k], open * Math.min(1.1, 0.62 * top + 0.75 * sum / w), dt, this.rise, this.fall);
      this.spec2[k] = env(this.spec2[k], this.lead[k], dt, this.rise, this.rise * 2);
      this.hit2[k] = this.hit[k];
    }
  }
  get rows(): Hear { return { spec: this.spec2, hit: this.hit2 } as unknown as Hear; }
}
export { Trail };
