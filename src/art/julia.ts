import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { Hear } from './lib/hear';

const palettes: Palette[] = [
  // background, outer (bass), middle (melody), inner (highs), struck
  { id: 'lacquer', name: 'Lacquer', colors: ['#0d0608', '#a01c2c', '#f07a34', '#ffd9a0', '#ffe9c8'], dark: true },
  { id: 'peacock', name: 'Peacock', colors: ['#04090e', '#0d5c8c', '#17b8a0', '#d9f0b0', '#ffc46a'], dark: true },
];

const LEVELS = 64;
const HEAD = PRELUDE + `
uniform vec2 uRes;
uniform vec4 uView;       // rotation*scale (cos, sin), -, plane units per pixel
uniform vec2 uL[${LEVELS}];   // per level: how loud its pitch is, and the wave of struck notes passing through
uniform float uLevel0, uLevels;
uniform vec3 uBg, uA, uB, uD, uE;
const float TAU = 6.2831853;
vec2 cm(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 light(float n) { float x = clamp(n - uLevel0, 0.0, ${LEVELS - 1}.0); int i = int(x); return mix(uL[i], uL[min(i + 1, ${LEVELS - 1})], fract(x)); }
float pitch(float n) { return 1.0 - exp(-max(n - uLevel0, 0.0) / uLevels); }
vec3 ramp(float x) { return x < 0.5 ? mix(uA, uB, smoothstep(0.0, 0.5, x)) : mix(uB, uD, smoothstep(0.5, 1.0, x)); }
// coverage of a line: distance and half width in pixels; thin lines get fainter instead of breaking up
float cov(float d, float w) { float k = min(1.0, w / 0.6); w = max(w, 0.6); return k * (1.0 - smoothstep(w - 0.6, w + 0.6, abs(d))); }
const vec3 SUN = vec3(-0.48, 0.62, 0.62);
// a pearl seen from the front: q = place on its disc (length 1 at the edge)
vec3 pearl(vec2 q, vec3 c, vec2 l) {
  float h = sqrt(max(0.0, 1.0 - dot(q, q)));
  vec3 N = vec3(q, h);
  float dif = max(0.0, 0.35 + 0.65 * dot(N, SUN));
  float spec = pow(max(0.0, dot(N, normalize(SUN + vec3(0.0, 0.0, 1.0)))), 60.0);
  float rim = pow(1.0 - h, 2.5);
  vec3 body = c * (0.015 + 0.10 * dif * dif + 0.08 * rim);
  // lit from inside: the glow pools opposite the lamp, as in amber
  float inner = 0.30 + 0.45 * h + 0.45 * max(0.0, dot(q, vec2(0.61, -0.79)));
  vec3 glow = c * inner * l.x * 0.9 + mix(c, uE, 0.45) * (0.25 + 0.75 * h * h) * l.y * 1.5;
  return body + glow + mix(uD, vec3(1.0), 0.4) * spec * 0.55;
}
`;
const LOOK = HEAD + `
uniform vec2 uFix, uLam, uOff;
uniform int uIter;
uniform float uFill, uLace, uPearl;
const float LR = 3.0;     // log of the escape radius
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) * uView.w;
  vec2 w = cm(p, uView.xy) - uOff;      // measured from a fixed point, so a deep zoom keeps its precision
  float sc = length(uView.xy), px = uView.w * sc;
  vec2 back = vec2(uView.x, -uView.y) / sc;
  vec2 z = uFix + w, dz = vec2(1.0, 0.0);
  float n = 0.0, r2 = dot(z, z), T = 1.0;
  vec3 pearls = vec3(0.0);
  for (int i = 0; i < uIter + uZero_; i++) {
    if (r2 > 400.0 || T < 0.01) break;
    // pearls: every point that will land on the centre; the deeper it lies the smaller it is
    float ld = length(dz), s = ld * px, R = uPearl;
    if (r2 < R * R * 1.3) {
      float d = sqrt(r2);
      float cv = (1.0 - smoothstep(R / s - 0.7, R / s + 0.7, d / s)) * smoothstep(0.5, 1.8, R / s);
      vec2 q = cm(cm(z, vec2(dz.x, -dz.y)) / (ld * R), back);
      pearls += T * cv * pearl(q, ramp(pitch(n)), light(n));
      T *= 1.0 - cv;
    }
    dz = 2.0 * cm(z, dz);
    w = cm(w, w + uLam);
    z = uFix + w; r2 = dot(z, z);
    n += 1.0;
  }
  vec3 col = uBg;
  if (r2 > 400.0) {
    float lr = 0.5 * log(r2);
    float g = length(dz) / sqrt(r2) * px; // log units per pixel
    float th = atan(z.y, z.x);
    float u = fract(th / TAU * 2.0 + 0.5);  // two scales around
    float cx = (u - 0.5) * TAU * 0.5;       // log units from the middle of the scale
    float y = lr - LR;                    // 0 at the scale's root .. 3
    float fine = 1.0 - smoothstep(0.3, 1.0, g);
    // direction of growing log|z| and angle on screen, for the light
    vec2 er = cm(cm(z, vec2(dz.x, -dz.y)), back); er /= max(length(er), 1e-20);
    vec2 et = vec2(-er.y, er.x);
    // rim of the scale: an arch from root to root
    float hw = 1.5708, H = 2.35;
    float e = 1.0 - (cx * cx) / (hw * hw);
    float yy = H * sqrt(max(e, 1e-4));
    float sl = -H * cx / (hw * hw) / sqrt(max(e, 1e-3));
    float il = 1.0 / sqrt(1.0 + sl * sl);
    float rimD = (y - yy) * il;           // < 0 inside
    vec2 nr = er * il - et * sl * il;     // outward normal of the rim, on screen
    float inside = 1.0 - smoothstep(-0.7, 0.7, rimD / g);
    float edge = 1.0 - smoothstep(1.8, 3.0, y);
    float lamp = 0.5 + 0.5 * dot(nr, SUN.xy) / 0.784;
    vec2 l0 = light(n), l1 = light(n - 1.0);
    vec3 c0 = ramp(pitch(n)), c1 = ramp(pitch(n - 1.0));
    float f0 = smoothstep(0.0, 2.0, n - uLevel0), f1 = smoothstep(0.0, 2.0, n - 1.0 - uLevel0);
    // the scale itself: enamel, deep at the root, catching light toward the rim
    float bev = exp(rimD * 2.2);
    vec3 in0 = c0 * f0 * uFill * (0.035 + 0.05 * bev * (0.3 + lamp) + 0.10 * l0.x * smoothstep(2.6, 0.2, y));
    // under it, the root of the scale one level out, in its shadow
    float sh = 1.0 - 0.8 * exp(-max(rimD, 0.0) * 2.0) * edge;
    vec3 out0 = c1 * f1 * uFill * (0.035 + 0.10 * l1.x) * sh;
    vec3 scale = mix(out0, in0, inside);
    // threads
    vec3 th0 = mix(c0, uD, 0.25);
    scale += th0 * f0 * uLace * cov(rimD / g, 0.75 + 0.6 * l0.x) * (0.10 + 0.25 * lamp + 1.1 * l0.x);
    scale += th0 * f0 * uLace * cov((rimD + 0.34) / g, 0.7) * (0.04 + 0.35 * l0.x) * smoothstep(0.1, 0.8, y);
    // the eye of the feather: a drop that lights when its note is struck
    vec2 q = vec2(cx, y - 1.15) / vec2(0.5, 0.72);
    float qr = length(q), qd = (qr - 1.0) * 0.55;
    float drop = 1.0 - smoothstep(-0.7, 0.7, qd / g);
    scale += f0 * mix(c0, uE, 0.3) * l0.y * 0.22 * exp(-max(qd, 0.0) * 2.5) * smoothstep(0.0, 0.7, y) * inside;
    scale = mix(scale, pearl(er * q.y + et * q.x, c0, l0) * f0, drop);
    // too fine to draw: the same light, averaged
    vec3 avg = mix(c0, uD, 0.1) * (0.05 + 0.32 * l0.x) + mix(c0, uE, 0.5) * 0.3 * l0.y;
    col += mix(avg, scale, fine);
  }
  fragColor = vec4(col * T + pearls, 1.0);
}`;

class Julia implements ArtworkInstance {
  private p: Program; private hear = new Hear(0.35, 0.6);
  private L = new Float32Array(LEVELS * 2); private W = new Float32Array(LEVELS); private W2 = new Float32Array(LEVELS);
  private w = 1; private h = 1;
  constructor(private ctx: ArtContext, private pal: Palette) { this.p = ctx.program('julia.look', LOOK); }
  resize(w: number, h: number) { this.w = w; this.h = h; }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const H = this.hear, P = f.params, gl = this.ctx.gl; H.update(f);
    const cx = P.cx, cy = P.cy;
    // the fixed point z = z² + c
    const a = 1 - 4 * cx, b = -4 * cy, m = Math.hypot(a, b), sr = Math.sqrt((m + a) / 2), si = (b < 0 ? -1 : 1) * Math.sqrt((m - a) / 2);
    const fx = (1 - sr) / 2, fy = -si / 2;
    // struck notes light their level, and the light runs on inward
    const go = 9 * f.dt, die = Math.exp(-f.dt / 0.7), W = this.W, N = this.W2;
    for (let i = 0; i < LEVELS; i++) {
      const x = Math.max(0, i - go), j = Math.floor(x), t = x - j, pi = 1 - Math.exp(-i / P.levels), h = H.hitAt(pi);
      const v = (W[j] * (1 - t) + W[Math.min(LEVELS - 1, j + 1)] * t) * die;
      N[i] = Math.max(v, Math.max(0, h - 0.35) * 1.4);
      this.L[i * 2] = Math.pow(H.at(pi), 1.8); this.L[i * 2 + 1] = N[i];
    }
    this.W = N; this.W2 = W;
    const sc = 1.35 / P.zoom, port = this.w < this.h, rot = P.rot + (port ? Math.PI / 2 : 0);
    const c = this.pal.colors.map(lin);
    this.p.use().f('uRes', this.w, this.h).f('uFix', fx, fy).f('uLam', 2 * fx, 2 * fy).f('uOff', fx, fy)
      .f('uView', Math.cos(rot), Math.sin(rot), 0, 2 * sc / Math.min(this.h, this.w)).i('uIter', 96)
      .f('uLevel0', P.l0).f('uLevels', P.levels).f('uFill', P.fill).f('uLace', P.lace).f('uPearl', P.pearl)
      .v3('uBg', c[0]).v3('uA', c[1]).v3('uB', c[2]).v3('uD', c[3]).v3('uE', c[4]);
    gl.uniform2fv(this.p.loc('uL[0]'), this.L);
    blit(gl, out);
  }
  dispose() {}
}
const s = (id: string, d: number, min = -5, max = 100) => ({ id, label: id, hint: '', min, max, default: d });
export const julia: ArtworkDef = {
  id: 'julia', name: 'Fractal', collection: 'Flow', blurb: '', palettes, roles: ['Background', 'Outer (bass)', 'Middle', 'Inner (highs)', 'Struck'], tint: 2,
  controls: [s('cx', -0.8), s('cy', 0.17), s('zoom', 1.12), s('rot', 0), s('l0', 1), s('levels', 8), s('fill', 1), s('lace', 1), s('pearl', 0.17)],
  finish: { grain: 0.04, bloom: 0.1, vignette: 0.2, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  create: (ctx) => new Julia(ctx, palettes[0]),
  variants: [[-0.8, 0.17], [-0.42, 0.632], [-0.4026, 0.6161], [-0.4006, 0.6068], [-0.1, 0.92], [0.37, 0.15], [-0.55, 0.56], [0.3, 0.5]].map(([cx, cy]) => ({ name: `${cx} ${cy}`, params: { cx, cy } })),
};
