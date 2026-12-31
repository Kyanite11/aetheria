// Ferrofluid: black liquid metal held in the air by a magnet, in a dark studio.
// The music is the magnet. Every spike belongs to one pitch, low notes are few
// and big, high notes many and small. A note pulls its spikes up out of the
// calm surface; they overshoot, settle and sink back like thick liquid.
//
// How it is drawn: the body is a curve turned around an axis (a drop, a ring, a
// tower, an hourglass between two magnets, a pool). Each frame all spikes are splatted into one
// small map over that surface (height and exact slope), so neighbours melt into
// each other with round valleys. A dense mesh is lifted by the map, and every
// pixel reads the exact slope back to reflect the lamps of the studio. Edges
// come from multisampling. No raymarching, so it compiles at once.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env } from '../audio/features';
import { Hear } from './lib/hear';
import { Mesh, SmoothTarget, lookAt, mul, perspective, setM4, type V3 } from './lib/solid';

const PN = 257;            // points on the profile curve
const MAX_SPIKES = 520;
const MAX_SPLATS = MAX_SPIKES * 2;
const FORMS = ['Drop', 'Ring', 'Tower', 'Hourglass', 'Pool'];

/** The body: a profile curve (radius, height, normal) turned around the axis. v runs along it, u around it. */
const SURF = `
uniform highp sampler2D uProf;
vec4 prof(float v) {
  float x = clamp(v, 0.0, 1.0) * ${(PN - 1).toFixed(1)};
  int i = int(min(floor(x), ${(PN - 2).toFixed(1)}));
  return mix(texelFetch(uProf, ivec2(i, 0), 0), texelFetch(uProf, ivec2(i + 1, 0), 0), x - float(i));
}
void surf(vec2 uv, out vec3 P, out vec3 N, out vec4 q) {
  q = prof(uv.y);
  float a = uv.x * 6.2831853, c = cos(a), s = sin(a);
  P = vec3(q.x * c, q.y, q.x * s);
  N = normalize(vec3(q.z * c, q.w, q.z * s) + vec3(0.0, 1e-5, 0.0));
}
`;

const SPLAT_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 aBox;
layout(location=2) in vec4 aC;
layout(location=3) in vec4 aK;
out vec2 vP; flat out vec4 vC; flat out vec4 vK;
void main() {
  vP = aBox.xy + aQ * aBox.zw; vC = aC; vK = aK;
  gl_Position = vec4(vP * 2.0 - 1.0, 0.0, 1.0);
}`;
// one spike: a cone with a round tip and a skirt that flares into its surroundings
const SPLAT = PRELUDE.replace('in vec2 vUv;', 'in vec2 vP; flat in vec4 vC; flat in vec4 vK;') + SURF + `
void main() {
  vec3 P, N; vec4 q;
  surf(vP, P, N, q);
  vec3 d = P - vC.xyz;
  float rho = vK.x, lam = vK.y;
  float q2 = dot(d, d) / (rho * rho);
  if (q2 >= 1.0) { fragColor = vec4(0.0); return; }
  float e = lam * vK.z, s = sqrt(dot(d, d) + e * e);
  float E = exp(-(s - e) / lam), w = 1.0 - q2, W = w * w;
  vec3 g = d * (-E * W / (lam * s) - 4.0 * w * E / (rho * rho)) * vC.w;
  // slope along u and along v, height, and the light of a note just struck
  float a = vP.x * 6.2831853; vec3 Tu = vec3(-sin(a), 0.0, cos(a));
  fragColor = vec4(dot(g, Tu), dot(g, cross(Tu, N)), E * W * vC.w, vK.w * W * w);
}`;

const VERT = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 aUv;
uniform sampler2D uMap;
uniform mat4 uModel, uVP;
uniform float uLen, uPull;
out vec2 vSt; out vec3 vPos; out float vH;
` + SURF + `
void main() {
  vec3 P, N; vec4 q;
  surf(aUv, P, N, q);
  // draw the mesh toward the spikes, so their tips get more triangles
  vec4 m = textureLod(uMap, aUv, 0.0);
  vec2 g = m.xy * uPull / (1.0 + length(m.xy));
  float edge = smoothstep(0.0, 0.04, aUv.y) * smoothstep(0.0, 0.04, 1.0 - aUv.y);
  vec2 st = aUv + edge * vec2(g.x / (6.2831853 * max(q.x, 0.15)), g.y / uLen);
  st.y = clamp(st.y, 0.0, 1.0);
  surf(st, P, N, q);
  float h = textureLod(uMap, st, 0.0).z;
  vec4 w = uModel * vec4(P + N * h, 1.0);
  vSt = st; vPos = w.xyz; vH = h;
  gl_Position = uVP * w;
}`;

const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec2 vSt; in vec3 vPos; in float vH;') + SURF + `
uniform sampler2D uMap;
uniform mat4 uModel;
uniform vec3 uEye, uLiquid, uKey, uRim, uGlow, uBg;
uniform float uLen, uCurv, uTall;
float box(vec2 p, vec2 b, float s) {
  vec2 d = abs(p) - b;
  float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return 1.0 - smoothstep(-s, s, sd);
}
// the studio: a large soft lamp above, a tall one on the left, a coloured one behind to the right, and the lit backdrop
vec3 studio(vec3 r, float blur) {
  // the lit wall behind, seen in the edges
  vec3 c = uBg * 0.12 + uGlow * 0.16 * exp(-9.0 * r.y * r.y) * smoothstep(0.5, -0.9, r.z);
  float up = max(r.y, 0.02);
  vec2 a = r.xz / up - vec2(-0.30, 0.62);
  float g = clamp(0.5 + 0.55 * a.x + 0.75 * a.y, 0.0, 1.0);
  c += uKey * box(a, vec2(0.80, 0.50), 0.07 + blur * 1.6 / up) * smoothstep(0.0, 0.22, r.y) * (0.05 + 3.4 * g * g * g);
  float lf = max(-r.x, 0.02);
  vec2 b = r.zy / lf - vec2(0.30, 0.12);
  c += mix(uKey, uGlow, 0.25) * box(b, vec2(0.10, 1.25), 0.05 + blur * 1.6 / lf) * smoothstep(0.0, 0.25, -r.x) * (0.35 + 1.5 * smoothstep(-1.2, 1.2, b.y));
  float rt = max(r.x, 0.02);
  vec2 d = r.zy / rt - vec2(-0.62, -0.05);
  float e = clamp(0.5 - d.x / 0.68, 0.0, 1.0);
  c += uRim * box(d, vec2(0.34, 1.5), 0.10 + blur * 1.6 / rt) * smoothstep(0.0, 0.3, r.x) * (0.08 + 2.6 * e * e);
  return c;
}
void main() {
  vec3 P, N; vec4 q;
  surf(vSt, P, N, q);
  vec4 m = textureLod(uMap, vSt, 0.0);
  float a = vSt.x * 6.2831853;
  vec3 Tu = vec3(-sin(a), 0.0, cos(a)), Tv = cross(Tu, N);
  vec3 n = normalize(N - (Tu * m.x + Tv * m.y) / (1.0 + uCurv * max(m.z, 0.0)));
  mat3 M = mat3(uModel);
  vec3 wn = M * n, wN = M * N;
  vec3 V = normalize(uEye - vPos);
  float nv = dot(wn, V);
  wn = normalize(wn + V * max(0.0, 0.02 - nv)); nv = max(dot(wn, V), 0.0);
  vec3 R = reflect(-V, wn);
  float blur = clamp(length(fwidth(R)) * 0.55, 0.0, 0.7);
  // follow the reflection over the surface: where it meets the next spike, the lamps are hidden
  vec3 r = transpose(M) * R;
  float rn = dot(r, N);
  vec2 dst = vec2(dot(r, Tu) / (6.2831853 * max(q.x, 0.08)), dot(r, Tv) / uLen);
  float open = 1.0, tan2 = max(0.0, 1.0 - rn * rn), t = 0.05 * uTall;
  vec2 g2 = vec2(0.0);
  for (int i = 0; i < 7 + uZero_; i++) {
    vec2 st = vSt + dst * t;
    vec4 k = textureLod(uMap, st, 0.0);
    float c = (m.z + rn * t + 0.5 * uCurv * tan2 * t * t - k.z) / (0.10 * t + 0.012);
    if (c < open) { open = c; g2 = k.xy; }
    t *= 1.5;
  }
  open = smoothstep(-0.7, 0.8, open);
  float fr = pow(1.0 - nv, 5.0);
  float F = mix(0.42, 1.0, fr);
  vec3 col = studio(R, blur) * F * open;
  // the neighbour seen in the reflection is a mirror too
  vec3 n2 = normalize(M * (N - Tu * g2.x - Tv * g2.y));
  col += studio(reflect(R, n2), 0.35) * F * 0.28 * (1.0 - open);
  // a breath of colour inside the liquid, more where it stands tall
  float tip = smoothstep(0.1, 1.0, m.z / uTall);
  col += uRim * m.w * (0.015 + 0.55 * (1.0 - open) + 0.3 * fr);
  col += uLiquid * (0.35 + 0.65 * max(wn.y, 0.0)) * (0.4 + 0.6 * open) + uRim * 0.05 * tip * (1.0 - nv);
  col = col / (1.0 + max(col - 0.9, 0.0) * 0.6);
  fragColor = vec4(min(col, vec3(2.2)), 1.0);
}`;

const BACK = PRELUDE + `
uniform sampler2D uTex;
uniform vec3 uBg, uGlow;
uniform float uAspect;
uniform vec2 uC;
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) / min(1.0, 0.35 + 0.65 * uAspect);
  // the backdrop: a wide pool of light on the wall, lower than the middle, falling off into the dark
  vec2 q = (p - vec2(0.06, -0.06)) * vec2(0.82, 1.0);
  float d2 = dot(q, q), l = 0.7 * exp(-d2 * 8.0) + 0.3 * exp(-d2 * 3.2), f = exp(-d2 * 0.9);
  vec3 c = mix(uBg * (0.35 + 0.65 * f), uGlow, l * 0.72);
  vec4 s = texture(uTex, vUv);
  fragColor = vec4(c * (1.0 - s.a) + s.rgb, 1.0);
}`;

const palettes: Palette[] = [
  // backdrop, liquid, key light, rim light, backdrop glow
  { id: 'studio', name: 'Studio', colors: ['#120c0b', '#0a0807', '#fff0dc', '#ff7440', '#a8583c'], dark: true },
  { id: 'gold', name: 'Gilded', colors: ['#140d06', '#1c1004', '#ffd490', '#ff8c50', '#8a5a22'], dark: true },
  { id: 'mercury', name: 'Mercury', colors: ['#0c1014', '#16191d', '#f2f6ff', '#7fc4ff', '#54697c'], dark: true },
  { id: 'paper', name: 'Ink on paper', colors: ['#d5cbba', '#060505', '#fffaf0', '#c8643c', '#efe6d6'] },
  { id: 'oil', name: 'Oil', colors: ['#100b16', '#0b0710', '#ffd0e0', '#5fe0cc', '#6a3f6e'], dark: true },
  { id: 'tide', name: 'Tide', colors: ['#06100f', '#04100f', '#e6fff4', '#ffb070', '#2c6a64'], dark: true },
];

interface Layout { u: number; v: number; pitch: number; size: number; gate: number }

class Ferrofluid implements ArtworkInstance {
  private splat: Program; private body: Program; private back: Program;
  private map: Target; private profTex: WebGLTexture; private quad: Mesh; private grid: Mesh;
  private ms: SmoothTarget | null = null;
  private pal = palettes[0];
  private hear = new Hear(0.32, 0.5);
  private prof = new Float32Array(PN * 4);
  private len = 1;
  private raw = new Float32Array(1024 * 2); private cum = new Float32Array(1024);
  private x = new Float32Array(MAX_SPIKES); private vel = new Float32Array(MAX_SPIKES);
  private spikes: Layout[] = Array.from({ length: MAX_SPIKES }, () => ({ u: 0, v: 0, pitch: 0, size: 0, gate: 0 }));
  private inst = new Float32Array(MAX_SPLATS * 12);
  private yaw = 0.4; private wave = 0; private neck = 0.3; private bass = 0; private form = -1;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl, small = ctx.preview, hi = !small && ctx.tier >= 2;
    this.splat = ctx.program('ferrofluid.spikes', SPLAT, SPLAT_VERT);
    this.body = ctx.program('ferrofluid.body', FRAG, VERT);
    this.back = ctx.program('ferrofluid.back', BACK);
    this.map = new Target(gl, small ? 768 : hi ? 1536 : 1024, small ? 384 : hi ? 768 : 512, ctx.caps.floatRT, true, gl.REPEAT);
    this.profTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.profTex);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, PN, 1, 0, gl.RGBA, gl.FLOAT, this.prof);
    this.quad = new Mesh(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), [2], new Uint16Array([0, 1, 2, 2, 1, 3]), [4, 4, 4], MAX_SPLATS);
    const nu = small ? 256 : hi ? 640 : 448, nv = nu >> 1, vs = new Float32Array((nu + 1) * (nv + 1) * 2), ix = new Uint32Array(nu * nv * 6);
    let o = 0, k = 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { vs[o++] = i / nu; vs[o++] = j / nv; }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      ix[k++] = a; ix[k++] = b; ix[k++] = c; ix[k++] = c; ix[k++] = b; ix[k++] = d;
    }
    this.grid = new Mesh(gl, vs, [2], ix);
  }
  resize(w: number, h: number) { this.ms?.dispose(); this.ms = new SmoothTarget(this.ctx.gl, w, h, this.ctx.caps.floatRT, 4); }
  setPalette(p: Palette) { this.pal = p; }

  /** The curve of the body, bottom to top, resampled to even steps. */
  private shape(form: number) {
    const M = 1024, raw = this.raw, cum = this.cum;
    for (let i = 0; i < M; i++) {
      const t = i / (M - 1);
      let r = 0, y = 0;
      if (form === 1) { const a = t * Math.PI * 2 - Math.PI / 2; r = 1.0 + 0.27 * Math.cos(a); y = 0.27 * Math.sin(a); }
      else if (form === 2) {
        // a slim cone rising from a round puddle
        if (t < 0.25) { const b = t * 2 * Math.PI; r = 1.02 * Math.sin(b); y = -1.27 - 0.08 * Math.cos(b); }
        else {
          const s = (t - 0.25) / 0.75;
          y = -1.27 + 2.5 * s + 0.05 * (1 - Math.exp(-s * 90));
          r = (0.1 + 0.44 * Math.pow(1 - s, 1.15) + 0.48 * Math.exp(-s * 17)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (s - 0.92) / 0.08), 2)));
        }
      } else if (form === 3) {
        // liquid between two magnets: a neck that thins, breaks into two points and joins again
        y = -Math.cos(t * Math.PI);
        r = Math.max(0, this.neck + (1.22 - 0.5 * this.neck) * Math.pow(Math.abs(y), 1.65)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(y), 7)));
        y *= 1.18;
      } else if (form === 4) {
        // a flat round pool that floats: domed above, shallow below
        const a = t * Math.PI, s = Math.sin(a), k = -Math.cos(a);
        r = 1.3 * Math.pow(Math.max(0, s), 0.85); y = k * (k < 0 ? 0.4 : 0.17);
      } else { const a = t * Math.PI, k = 0.03 * this.bass; r = Math.sin(a) * (1 - k); y = -Math.cos(a) * (1 + 1.6 * k); }
      raw[i * 2] = r; raw[i * 2 + 1] = y;
      cum[i] = i ? cum[i - 1] + Math.hypot(r - raw[i * 2 - 2], y - raw[i * 2 - 1]) : 0;
    }
    const L = cum[M - 1], P = this.prof;
    this.len = L;
    let j = 0;
    for (let i = 0; i < PN; i++) {
      const s = (i / (PN - 1)) * L;
      while (j < M - 2 && cum[j + 1] < s) j++;
      const f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      P[i * 4] = raw[j * 2] + (raw[j * 2 + 2] - raw[j * 2]) * f;
      P[i * 4 + 1] = raw[j * 2 + 1] + (raw[j * 2 + 3] - raw[j * 2 + 1]) * f;
    }
    const loop = form === 1;
    for (let i = 0; i < PN; i++) {
      const a = i ? i - 1 : loop ? PN - 2 : 0, b = i < PN - 1 ? i + 1 : loop ? 1 : PN - 1;
      let nr = P[b * 4 + 1] - P[a * 4 + 1], ny = -(P[b * 4] - P[a * 4]);
      if (!loop && i === 0) { nr = 0; ny = -1; } else if (!loop && i === PN - 1) { nr = 0; ny = 1; }
      const l = Math.hypot(nr, ny) || 1;
      P[i * 4 + 2] = nr / l; P[i * 4 + 3] = ny / l;
    }
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.profTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PN, 1, gl.RGBA, gl.FLOAT, P);
  }
  private radiusAt(v: number) { return this.prof[Math.round(Math.min(1, Math.max(0, v)) * (PN - 1)) * 4]; }

  /** Where the spikes stand: a hexagon-like order that grows finer toward the high notes. Returns how many. */
  private lay(form: number, size: number): number {
    const S = this.spikes; let n = 0;
    if (form === 1) {
      // the ring carries the spectrum twice, mirrored: low at the front, high at the back
      const rows = Math.max(6, Math.round(1.7 / size)), per = Math.round(6.283 / (size * 1.0) / 2) * 2;
      for (let i = 0; i < per; i++) for (let j = 0; j < rows; j++) {
        const u = (i + (j & 1) * 0.5) / per, v = (j + 0.5) / rows;
        if (n >= MAX_SPIKES) break;
        const s = S[n++]; s.u = u; s.v = v; s.size = 6.283 / per * (0.72 + 0.28 * this.radiusAt(v)); s.gate = 1;
        s.pitch = 1 - Math.abs(((u + 0.25) % 1) * 2 - 1);
      }
      return n;
    }
    if (form === 2) {
      // a thread of spikes winding up the cone
      let v = 0.5, u = 0;
      while (v > 0.2 && this.prof[Math.round(v * (PN - 1)) * 4 + 1] > -1.02) v -= 0.004;
      const v0 = v;
      const pitchV = 0.105;     // rise of one turn along the curve
      while (v < 0.985 && n < MAX_SPIKES) {
        const r = Math.max(0.05, this.radiusAt(v)), s = S[n++], sz = Math.min((0.13 + 0.35 * size) * (1.2 - 0.75 * (v - v0) / (0.985 - v0)), 0.3);
        s.u = u % 1; s.v = v; s.size = sz; s.pitch = Math.min(1, (v - v0) / (0.975 - v0)); s.gate = Math.min(1, (0.985 - v) * 30);
        const du = Math.min(0.3, (sz * 0.72) / (6.283 * r)); u += du; v += du * pitchV * (1.2 - 0.6 * (v - v0) / (0.985 - v0));
      }
      return n;
    }
    const steps = 2000; let acc = 0, total = 0;
    for (let k = 0; k < steps; k++) {
      const v = (k + 0.5) / steps, sz = this.sizeAt(form, v, size);
      const dn = (6.2831853 * this.radiusAt(v) * this.len / steps) / (0.866 * sz * sz);
      acc += dn; total += dn;
      if (acc >= 1 && n < MAX_SPIKES) { acc -= 1; const s = S[n]; s.u = (n * 0.38196601) % 1; s.v = v; s.size = sz; s.pitch = form === 4 ? Math.max(0, 1 - (v - 0.5) * 2) : v; n++; }
    }
    for (let i = 0; i < n; i++) S[i].gate = Math.min(1, (total - i - 1) * 0.6 + 0.1) * (form === 4 ? Math.min(1, Math.max(0, (S[i].v - 0.52) * 12)) : 1);
    return n;
  }
  private sizeAt(form: number, v: number, size: number) {
    if (form === 4) return size * (v < 0.42 ? 1.1 : 0.75 + 0.85 * (v - 0.42));
    return size * (1.3 - 0.75 * v);
  }

  render(f: Frame, out: Target) {
    const { gl } = this.ctx, P = f.params, H = this.hear;
    if (!this.ms) this.resize(out.w, out.h);
    H.update(f);
    const form = Math.max(0, Math.min(FORMS.length - 1, Math.round(P.form ?? 0)));
    if (form !== this.form) { this.form = form; this.x.fill(0); this.vel.fill(0); }
    this.bass = env(this.bass, H.low, f.realDt, 0.12, 0.7);
    this.wave += f.dt * (0.35 + 0.5 * H.energy) * f.motion;
    this.yaw += f.dt * (0.05 + 0.08 * H.energy) * f.motion;
    // the neck between the two magnets breathes, and thins on every low note
    this.neck = env(this.neck, 0.13 + 0.17 * Math.cos(this.wave * 0.6) - 0.1 * this.bass, f.realDt, 0.9, 0.5);
    this.shape(form);
    const size = 0.15 + 0.2 * (P.size ?? 0.5), n = this.lay(form, size);
    const tall = 0.35 + 1.5 * (P.spikes ?? 0.5), water = P.flow ?? 0.5;
    const up = 13 + 13 * water, down = 3.5 + 7 * water, zeta = 0.75 - 0.4 * water;
    const sub = Math.max(1, Math.ceil(f.realDt * 120)), dt = Math.min(0.1, f.realDt) / sub;
    let ni = 0; const I = this.inst;
    for (let i = 0; i < n; i++) {
      const s = this.spikes[i];
      const w0 = 0.035, v = Math.max(H.at(s.pitch), 0.42 * (H.at(s.pitch - w0) + H.at(s.pitch + w0))), hit = H.hitAt(s.pitch);
      // like the real thing: nothing much below a threshold, then it jumps
      const pull = Math.min(1, Math.max(0, v - 0.08) / 0.7), idle = form === 2 ? 0.34 + 0.05 * Math.sin(this.wave * 2.2 - i * 0.25) : 0.02 + 0.13 * H.energy + 0.025 * Math.sin(this.wave * 1.7 + s.u * 12.566 + s.v * 7);
      const target = (idle + 0.95 * pull * pull * (3 - 2 * pull) + 0.45 * hit) * s.gate;
      for (let k = 0; k < sub; k++) {
        const rise = target > this.x[i], w = rise ? up : down;
        this.vel[i] += ((target - this.x[i]) * w * w - 2 * (rise ? zeta : 1) * w * this.vel[i]) * dt;
        this.x[i] += this.vel[i] * dt;
      }
      const cap = [0.62, 0.40, 0.36, 0.50, 0.60][form], h = cap * (1 - Math.exp(-Math.max(0, this.x[i]) * tall * s.size * 1.1 / cap)), rho = s.size * 1.8, lam = s.size * 0.36, round = 0.26 + 0.9 * Math.exp(-5 * Math.max(0, this.x[i])), glow = 0.5 * hit * s.gate;
      const q = s.v * (PN - 1), i0 = Math.min(PN - 2, Math.floor(q)), t = q - i0, r = this.prof[i0 * 4] * (1 - t) + this.prof[i0 * 4 + 4] * t, y = this.prof[i0 * 4 + 1] * (1 - t) + this.prof[i0 * 4 + 5] * t;
      const thin = form === 3 ? Math.min(1, Math.max(0, r - 0.12) / 0.3) : 1;
      const dv = rho / this.len * 1.02, rm = Math.min(r, this.radiusAt(s.v - dv), this.radiusAt(s.v + dv));
      const near = form === 1 ? false : s.v - dv < 0.01 || s.v + dv > 0.99;
      const du = near || rm < rho * 0.55 ? 0.5 : Math.min(0.5, Math.asin(Math.min(1, rho / (2 * rm))) / Math.PI * 1.03);
      const cx = r * Math.cos(s.u * 6.2831853), cz = r * Math.sin(s.u * 6.2831853);
      for (let wu = -1; wu <= 1; wu++) {
        if (s.u + wu + du < 0 || s.u + wu - du > 1) continue;
        for (let wv = form === 1 ? -1 : 0; wv <= (form === 1 ? 1 : 0); wv++) {
          if (s.v + wv + dv < 0 || s.v + wv - dv > 1 || ni >= MAX_SPLATS) continue;
          const o = ni++ * 12;
          I[o] = s.u + wu; I[o + 1] = s.v + wv; I[o + 2] = du; I[o + 3] = dv; I[o + 4] = cx; I[o + 5] = y; I[o + 6] = cz; I[o + 7] = h * thin; I[o + 8] = rho; I[o + 9] = lam; I[o + 10] = round; I[o + 11] = glow;
        }
      }
    }
    // 1. the map of heights and slopes
    gl.bindTexture(gl.TEXTURE_2D, this.map.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, form === 1 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    this.map.clear(0, 0, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this.quad.setInstances(I, ni);
    this.splat.use().tex('uProf', this.profTex);
    this.quad.draw(ni);
    gl.disable(gl.BLEND);
    // 2. the liquid
    const c = this.pal.colors.map(lin), asp = f.aspect;
    const zoom = (0.72 + 0.56 * (P.zoom ?? 0.5)) * (f.orbit.zoom ?? 1);
    const pitch = Math.max(-1.3, Math.min(1.35, Math.max(form === 1 || form === 4 ? 0.24 : -1, [0.12, 0.42, 0.18, 0.2, 0.62][form] + 1.1 * ((P.tilt ?? 0.5) - 0.5)) + f.orbit.pitch));
    const dist = [6.0, 6.2, 6.3, 6.2, 5.8][form] / zoom / Math.min(1, 0.17 + 0.7 * asp);
    const eye: V3 = [0, dist * Math.sin(pitch), dist * Math.cos(pitch)];
    const vp = mul(perspective(0.56, asp, 0.5, 60), lookAt(eye, [0, 0, 0]));
    // the body leans a little and turns; the lamps stay where they are
    const lean = [0.32, 0.12, 0.02, 0.08, 0.05][form] + (form === 2 ? 0.015 : 0.05) * Math.sin(this.wave * 0.41), ca = Math.cos(this.yaw + f.orbit.yaw), sa = Math.sin(this.yaw + f.orbit.yaw), cl = Math.cos(lean), sl = Math.sin(lean);
    const bob = 0.03 * Math.sin(this.wave * 0.8) * f.motion;
    const ry = new Float32Array([ca, 0, -sa, 0, 0, 1, 0, 0, sa, 0, ca, 0, 0, 0, 0, 1]), rz = new Float32Array([cl, sl, 0, 0, -sl, cl, 0, 0, 0, 0, 1, 0, 0, bob, 0, 1]);
    const model = mul(rz, ry), ms = this.ms!;
    ms.begin();
    const b = this.body.use().tex('uMap', this.map.tex).tex('uProf', this.profTex);
    setM4(gl, b.loc('uModel'), model); setM4(gl, b.loc('uVP'), vp);
    b.f('uLen', this.len).f('uPull', 0.018).f('uCurv', [1, 1.6, 1.5, 1.3, 0.5][form]).f('uTall', 0.25)
      .v3('uEye', eye).v3('uBg', c[0]).v3('uLiquid', c[1]).v3('uKey', c[2]).v3('uRim', c[3]).v3('uGlow', c[4]);
    this.grid.draw();
    ms.end();
    // 3. the studio wall behind it
    this.back.use().tex('uTex', ms.tex).f('uAspect', asp).v3('uBg', c[0]).v3('uGlow', c[4]);
    blit(gl, out);
  }
  dispose() { this.map.dispose(); this.ms?.dispose(); this.quad.dispose(); this.grid.dispose(); this.ctx.gl.deleteTexture(this.profTex); }
}

export const ferrofluid: ArtworkDef = {
  id: 'ferrofluid',
  name: 'Ferrofluid',
  collection: 'Form',
  blurb: 'Black liquid metal floating in a studio, with the music as its magnet. Low notes pull up big spikes, high notes small ones, and they sink back into a smooth mirror.',
  palettes,
  roles: ['Backdrop', 'Liquid', 'Key light', 'Rim light', 'Backdrop glow'],
  tint: 3,
  controls: [
    { id: 'form', label: 'Form', hint: 'The shape the liquid is held in', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'spikes', label: 'Spike height', hint: 'How far a note pulls the liquid up', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Spike size', hint: 'Many fine spikes or a few big ones', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'flow', label: 'Fluidity', hint: 'Thick like syrup or quick like water', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'How close the camera is', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look from below or from above', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.05, vignette: 0.18, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Ferrofluid(ctx),
  drift: 0.4,
  draggable: true,
  variants: [
    { name: 'Drop', params: { form: 0, spikes: 0.5, size: 0.5 }, palette: 'studio' },
    { name: 'Ring', params: { form: 1, spikes: 0.5, size: 0.35 }, palette: 'mercury' },
    { name: 'Tower', params: { form: 2, spikes: 0.6, size: 0.3 }, palette: 'gold' },
    { name: 'Hourglass', params: { form: 3, spikes: 0.5, size: 0.35 }, palette: 'oil' },
    { name: 'Pool', params: { form: 4, spikes: 0.6, size: 0.5 }, palette: 'tide' },
    { name: 'Ink', params: { form: 0, spikes: 0.45, size: 0.1 }, palette: 'paper' },
  ],
};
