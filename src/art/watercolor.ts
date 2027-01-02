// Watercolor: real wet paint on paper, moved by the music.
//
// A sheet of water carries pigment (see Curtis et al., "Computer-Generated Watercolor", 1997).
// Water flows from where there is more to where there is less, and it can't easily leave the
// part of the paper that is wet already, so a stroke keeps its edge. Inside the wet part
// it creeps outward and takes pigment along, which leaves the dark rim of a dried wash. Two wet
// colors run into each other, clean water pushes paint away and makes blooms, and the grains
// settle in the hollows of the paper. What is dry stays, and the next wash is a glaze over it.
//
// One sheet at a time: it is painted, it dries, water rinses it clean, and only then does
// the next one begin.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Rng, clamp } from '../lib/rng';
import { SPEC_N } from '../audio/features';
import { Hear } from './lib/hear';
import { Instances, QUAD_VERT_HEAD, blendAdd, blendOff } from './lib/gfx';

const FORMS = ['Wet in wet', 'Glazes', 'Strata', 'Runs', 'One line'];
const BLOOM = 0, GLAZES = 1, STRATA = 2, RUNS = 3, LINE = 4;

const palettes: Palette[] = [
  // paper, then four pigments from the lowest notes to the highest. Neighbors mix well.
  { id: 'tide', name: 'Tide', colors: ['#f5f1e7', '#1d4a7a', '#1f9499', '#74b79a', '#eda93c'] },
  { id: 'plum', name: 'Plum', colors: ['#f6f0e6', '#34397c', '#8a4697', '#dc5580', '#f4a25a'] },
  { id: 'ember', name: 'Ember', colors: ['#f6efe2', '#5b2747', '#c63f3c', '#ec8138', '#f3c052'] },
  { id: 'dusk', name: 'Dusk', colors: ['#f5efe6', '#2a3f70', '#6c6ab4', '#e28795', '#f1b47f'] },
  { id: 'moss', name: 'Moss', colors: ['#f4f0e3', '#1f4d4b', '#5a8c50', '#b8b045', '#d9824a'] },
  { id: 'indigo', name: 'Indigo', colors: ['#f4f0e6', '#1c2c54', '#31548f', '#6b92c4', '#c0643c'] },
];

/** The sheet: height of the tooth, cloudiness, fine grain. Made once per size. */
const PAPER = PRELUDE + `
uniform float uCss, uSeed;
float tooth(vec2 q) {
  vec2 w = q + 3.0 * vec2(vnoise(q * 0.07), vnoise(q * 0.07 + 31.0));
  float a = vnoise(w * 0.24), b = vnoise(w * 0.55 + 7.0), c = vnoise(w * 1.1 + 19.0);
  return a * 0.42 + b * 0.35 + c * 0.23;
}
void main() {
  vec2 q = gl_FragCoord.xy / uCss + uSeed * 53.0;
  float h = smoothstep(0.22, 0.78, tooth(q)), hx = smoothstep(0.22, 0.78, tooth(q + vec2(1.0, 0.0))), hy = smoothstep(0.22, 0.78, tooth(q + vec2(0.0, 1.0)));
  fragColor = vec4(h, fbm(q * 0.006, 4), 0.5 + 0.5 * (hx - h), 0.5 + 0.5 * (hy - h));
}`;

/** A touch of the brush: water and pigment laid on the paper. */
const TOUCH_V = QUAD_VERT_HEAD + `
out vec2 vQ; out vec2 vUv2;
flat out vec4 vB, vC;
void main() {
  vec2 k = cornerOf(gl_VertexID) * 1.15;
  float c = cos(aA.w), s = sin(aA.w);
  vec2 o = mat2(c, s, -s, c) * (k * vec2(1.0, aC.w)) * aA.z, p = aA.xy + o;
  vQ = k; vB = aB; vC = aC; vUv2 = vec2(p.x / uAspect, p.y);
  gl_Position = toClip(p);
}`;
const TOUCH_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vQ; in vec2 vUv2;\nflat in vec4 vB, vC;') + `
uniform sampler2D uPaper;
void main() {
  // vC: edge (0 a soft drop, 1 the firm edge of a brush), dryness, seed
  float a = atan(vQ.y, vQ.x), d = length(vQ) + (vnoise(vec2(a * 1.6 + vC.z * 40.0, vC.z * 9.0)) - 0.5) * 0.16;
  float body = 1.0 - smoothstep(vC.x * 0.8, 1.0, d);
  float h = texture(uPaper, vUv2).r;
  // a dry brush only touches the peaks, in streaks
  float hair = vnoise(vec2(vQ.y * 9.0 + vC.z * 30.0, vC.z * 5.0));
  body *= mix(1.0, smoothstep(0.0, 0.25, h * 0.75 + hair * 0.5 - 0.9 * vC.y), step(0.01, vC.y));
  fragColor = vB * body;
}`;

/** Where the sheet is wet, softly: one pass sideways, one up and down. */
const SOFT = PRELUDE + `
uniform sampler2D uSrc;
uniform vec2 uStep, uGrid;
uniform float uFirst, uTime;
float swirl(vec2 p) { return vnoise(p * 3.4 + vec2(uTime * 0.05, 3.0)) + 0.5 * vnoise(p * 8.5 - vec2(9.0, uTime * 0.09)) + 0.22 * vnoise(p * 21.0 + uTime * 0.07); }
float at(vec2 p) { vec4 t = texture(uSrc, p); return uFirst > 0.5 ? smoothstep(0.004, 0.06, t.a) : t.r; }
void main() {
  float s = at(vUv) * 0.2;
  s += (at(vUv + uStep) + at(vUv - uStep)) * 0.17 + (at(vUv + uStep * 2.0) + at(vUv - uStep * 2.0)) * 0.12;
  s += (at(vUv + uStep * 3.0) + at(vUv - uStep * 3.0)) * 0.07 + (at(vUv + uStep * 4.0) + at(vUv - uStep * 4.0)) * 0.04;
  if (uFirst > 0.5) { fragColor = vec4(s, 0.0, 0.0, 1.0); return; }
  // slow currents that stir the water, and how willingly the paper lets color creep: in fingers, not in circles
  vec2 p = vUv * uGrid; float e = 0.004, c = swirl(p);
  float creep = fbm(p * 26.0, 4) * 0.7 + 0.5 * vnoise(p * 9.0 + 5.0);
  fragColor = vec4(s, (swirl(p + vec2(0.0, e)) - c) / e, -(swirl(p + vec2(e, 0.0)) - c) / e, smoothstep(0.28, 0.80, creep));
}`;

/** One step of the water. uWet: pigment in the water (rgb, as absorbance) and water (a). uDry: pigment in the paper (rgb), dampness (a). */
const STEP = PRELUDE.replace('out vec4 fragColor;', 'layout(location=0) out vec4 oWet;\nlayout(location=1) out vec4 oDry;') + `
uniform sampler2D uWet, uDry, uSoft, uPaper;
uniform vec2 uA, uB, uTilt;     // the two directions of this step (texture units), and how the board leans
uniform float uDt, uPress, uRim, uMix, uStir, uEvap, uGrain, uRinse, uAspect;
vec4 W, M; float H, Dm; vec3 Dc, feather = vec3(0.0);
vec4 side(vec2 o, vec2 dir) {
  vec2 p = vUv + o;
  vec4 n = texture(uWet, p), m = texture(uSoft, p);
  float hn = texture(uPaper, p).r; vec4 dd = texture(uDry, p); float dn = dd.a, calm = smoothstep(0.03, 0.4, min(n.a, W.a)), deep = smoothstep(0.55, 0.95, min(m.r, M.r));
  // v: how much of the fuller side moves over. Water levels out and follows the currents, paint is also drawn to the rim
  float v = uPress * (n.a - W.a + 0.02 * (hn - H)) / (0.6 + max(n.a, W.a)) - dot(uTilt + uStir * calm * deep * 0.5 * (m.gb + M.gb), dir);
  float vp = v + uRim * (m.r - M.r);
  float damp = v > 0.0 ? Dm : dn, to = v > 0.0 ? W.a : n.a, from = v > 0.0 ? n.a : W.a;
  // dry paper holds the water back until there is enough of it, damp paper lets it creep along its grain
  float soft = 0.5 * (m.a + M.a), need = mix(0.40 + 0.45 * soft, 0.05 + 0.20 * soft, damp * damp);
  // and the water holds together: it won't send thin fingers out on its own
  need += 2.2 * max(0.48 - 0.5 * (M.r + m.r), 0.0);
  float open = max(smoothstep(0.0, 0.16, to), smoothstep(need * 0.8, need * 1.9, from)) * step(0.0005, from);
  float creep = 0.5 * (m.a + M.a);
  // paint in damp paper goes on feathering, and so does the edge of the water
  feather += (dd.rgb - Dc) * 0.0075 * min(dn, Dm);
  vec4 flow;
  flow.a = clamp(v, -0.13, 0.13) * from * open + (n.a - W.a) * 0.035 * smoothstep(0.30, 0.55, 0.5 * (M.r + m.r));
  flow.rgb = clamp(vp, -0.13, 0.13) * (vp > 0.0 ? n.rgb : W.rgb) * open;
  return flow + vec4(n.rgb - W.rgb, 0.0) * max(min(uMix * (0.30 + 1.1 * creep * creep), 0.10) * calm, 0.022 * smoothstep(0.25, 0.5, 0.5 * (M.r + m.r)));
}
void main() {
  W = texture(uWet, vUv); vec4 D = texture(uDry, vUv);
  H = texture(uPaper, vUv).r; M = texture(uSoft, vUv); Dm = D.a; Dc = D.rgb;
  vec4 w = W + side(uA, normalize(uA)) + side(-uA, -normalize(uA)) + side(uB, normalize(uB)) + side(-uB, -normalize(uB));
  w = max(w, 0.0); D.rgb = max(D.rgb + feather, 0.0);
  // drying, a little faster at the rim
  w.a = max(w.a - uEvap * uDt * (0.7 + 0.6 * (1.0 - M.r)) * (0.5 + w.a), 0.0);
  float damp = max(D.a * exp(-uDt * 0.35), smoothstep(0.0, 0.05, w.a));
  // pigment settles: first in the hollows, and all of it when the water is gone
  float settle = 1.0 - exp(-uDt * (0.03 + uGrain * 0.07 * (1.0 - H) + 9.0 * (1.0 - smoothstep(0.0, 0.05, w.a))));
  vec3 down = w.rgb * settle, up = D.rgb * (1.0 - exp(-uDt * 0.05 * smoothstep(0.15, 0.7, w.a)));
  w.rgb += up - down; D.rgb += down - up;
  // rinsing: clean water runs down the sheet and takes the paint along
  if (uRinse > 0.0) {
    float front = 1.25 - uRinse * 1.9 + 0.16 * (fbm(vec2(vUv.x * uAspect * 3.0, 2.0), 3) - 0.45) + 0.05 * vUv.y;
    float away = exp(-uDt * 2.6 * smoothstep(front, front + 0.30, vUv.y));
    w.rgb *= away; D.rgb *= away;
  }
  oWet = w; oDry = vec4(D.rgb, damp);
}`;

const SHOW = PRELUDE + `
uniform sampler2D uWet, uDry, uPaper;
uniform vec3 uPaperCol;
uniform vec2 uCell;
uniform float uGrain;
// a smooth curve through the grid of the water, so no edge shows its steps (cubic B-spline, four reads)
vec4 smoothAt(sampler2D t, vec2 uv) {
  vec2 x = uv / uCell - 0.5, f = fract(x); x -= f;
  vec2 f2 = f * f, f3 = f2 * f, w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = (x - 0.5 + w1 / g0) * uCell, b = (x + 1.5 + w3 / g1) * uCell;
  return (texture(t, a) * g0.x + texture(t, vec2(b.x, a.y)) * g1.x) * g0.y + (texture(t, vec2(a.x, b.y)) * g0.x + texture(t, b) * g1.x) * g1.y;
}
void main() {
  vec4 P = texture(uPaper, vUv);
  vec2 rel = P.ba - 0.5;
  // the edge of a wash follows the tooth of the paper
  vec2 uv = vUv + rel * uCell * 0.6;
  vec4 W = smoothAt(uWet, uv), D = smoothAt(uDry, uv);
  float film = smoothstep(0.02, 0.5, W.a);
  vec3 a = D.rgb + W.rgb;
  float deep = dot(a, vec3(0.3333));
  // grains sit in the hollows: strongest in thin, dry paint
  a *= 1.0 + uGrain * (0.5 - P.r) * 0.42 * (1.0 - 0.7 * film) * (1.0 - 0.5 * smoothstep(0.6, 2.4, deep)) + 0.22 * (P.g - 0.45);
  a *= 1.0 + 0.10 * film;
  vec3 paper = uPaperCol * (0.905 + 0.05 * (P.g - 0.45));
  // light from the upper left: on the tooth of the dry paper, and on the water while it stands
  float light = dot(rel, normalize(vec2(1.0, -1.0)));
  vec3 c = paper * exp(-max(a, 0.0)) * (1.0 + light * 0.30 * (1.0 - 0.75 * film));
  vec2 e = uCell * 1.5;
  vec2 g = vec2(texture(uWet, vUv + vec2(e.x, 0.0)).a - texture(uWet, vUv - vec2(e.x, 0.0)).a, texture(uWet, vUv + vec2(0.0, e.y)).a - texture(uWet, vUv - vec2(0.0, e.y)).a);
  vec3 n = normalize(vec3(-g * 2.2 - rel * 0.5, 1.0));
  float shine = pow(max(dot(n, normalize(vec3(-0.42, 0.55, 1.0))), 0.0), 42.0);
  c += vec3(1.0, 0.985, 0.95) * shine * film * 0.22;
  fragColor = vec4(c, 1.0);
}`;

type Pig = [number, number, number];
/** A stroke of the brush. `at(u)` is where it is, `r(u)` how wide, `mix(u)` which pigment (0..3, in between is a mixture). */
interface Stroke { at: (u: number) => [number, number]; len: number; r: (u: number) => number; mix: (u: number) => number; water: number; load: number; speed: number; dry?: number; wait?: number; flat?: boolean }
interface Run { x: number; y: number; vx: number; left: number; r: number; mix: number; gone: number }
type Phase = 'paint' | 'dry' | 'rinse' | 'bare';

class Watercolor implements ArtworkInstance {
  private pPaper: Program; private pTouch: Program; private pSoft: Program; private pStep: Program; private pShow: Program;
  private paper: Target | null = null; private fresh = false;
  private wet: Target[] = []; private dry: Target[] = []; private soft: Target[] = [];
  private both: WebGLFramebuffer[] = [];
  private now = 0; private turn = 0;
  private touches: Instances;
  private hear = new Hear(0.25, 0.4);
  private rng: Rng;
  private A = 1.6; private css = 1; private rows = 560;
  private pal = palettes[0]; private pigs: Pig[] = [];
  private form = -1; private phase: Phase = 'bare'; private clock = 0; private budget = 0; private paid = 0;
  private strokes: Stroke[] = []; private u = 0; private rest = 0;
  private trail: { x: number; y: number; r: number; t: number }[] = [];
  private runs: Run[] = [];
  private was = new Float32Array(SPEC_N); private since = 9; private time = 0; private debt = 0;
  private discs: { x: number; y: number; r: number; mix: number }[] = [];
  private curve: (x: number) => number = () => 0.5;
  private kicked = 0; private starts: number[] = [];
  constructor(private ctx: ArtContext) {
    this.rng = new Rng(Math.floor(ctx.seed * 1e9));
    this.pPaper = ctx.program('watercolor.paper', PAPER);
    this.pTouch = ctx.program('watercolor.touch', TOUCH_F, TOUCH_V);
    this.pSoft = ctx.program('watercolor.soft', SOFT);
    this.pStep = ctx.program('watercolor.step', STEP);
    this.pShow = ctx.program('watercolor.show', SHOW);
    this.touches = new Instances(ctx.gl, 900, 3);
  }
  resize(w: number, h: number, css: number) {
    const gl = this.ctx.gl;
    if (this.paper?.w === w && this.paper.h === h) return;
    this.paper?.dispose();
    this.paper = new Target(gl, w, h, false); this.fresh = false; this.css = css;
    const A = w / h, rows = this.ctx.preview ? 150 : Math.min(h, this.ctx.tier > 1 ? 680 : 600), cols = Math.round(rows * A);
    if (this.wet[0]?.w === cols && this.wet[0].h === rows) return;
    const old = [this.wet, this.dry, this.soft].flat(), before = this.both, keep = this.wet.length && Math.abs(A - this.A) < 0.02 ? [this.wet[this.now], this.dry[this.now]] : null;
    this.wet = [0, 1].map(() => new Target(gl, cols, rows, true));
    this.dry = [0, 1].map(() => new Target(gl, cols, rows, true, true, gl.CLAMP_TO_EDGE, true));
    this.soft = [0, 1].map(() => new Target(gl, Math.ceil(cols / 2), Math.ceil(rows / 2), true));
    for (const t of [...this.wet, ...this.dry, ...this.soft]) t.clear();
    this.both = [0, 1].map((i) => {
      const f = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.wet[i].tex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.dry[i].tex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return f;
    });
    // only the resolution changed: the sheet stays
    if (keep) [this.wet[0], this.dry[0]].forEach((to, i) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, keep[i].fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
      gl.blitFramebuffer(0, 0, keep[i].w, keep[i].h, 0, 0, cols, rows, gl.COLOR_BUFFER_BIT, i ? gl.NEAREST : gl.LINEAR);
    });
    else this.form = -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const t of old) t.dispose();
    for (const f of before) gl.deleteFramebuffer(f);
    this.now = 0; this.rows = rows; this.A = A;
  }
  setPalette(p: Palette) {
    this.pal = p;
    this.pigs = p.colors.slice(1, 5).map((c) => lin(c).map((v) => -Math.log(clamp(v, 0.012, 0.97))) as Pig);
  }
  private pig(mix: number): Pig {
    const m = clamp(mix, 0, 3), i = Math.min(2, Math.floor(m)), t = m - i, a = this.pigs[i], b = this.pigs[i + 1];
    return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Pig;
  }

  // ---------------------------------------------------------------- the brush
  /** Lay down water and pigment. `edge` 0 is a drop that falls into the wet, 1 the firm edge of a brush. */
  private touch(x: number, y: number, r: number, mix: number, load: number, water: number, edge = 0.9, o: { dry?: number; a?: number; flat?: number } = {}) {
    const t = this.touches;
    if (t.count >= t.max) return;
    const c = this.pig(mix);
    t.data.set([x, y, r, o.a ?? this.rng.range(0, 6.28), c[0] * load, c[1] * load, c[2] * load, water, edge, o.dry ?? 0, this.rng.next(), o.flat ?? 1], t.count++ * 12);
  }
  private mark(x: number, y: number, r: number) { this.trail.push({ x, y, r, t: this.time }); if (this.trail.length > 400) this.trail.splice(0, 100); }
  /** Move along the current stroke by `d` (frame heights). */
  private sweep(d: number, loud: number) {
    const s = this.strokes[0];
    if (!s) return;
    if (this.rest < (s.wait ?? 0)) return;
    const from = this.u, to = Math.min(1, from + d * s.speed / s.len);
    let u = from;
    while (u < to) {
      const r = s.r(u) * (0.82 + 0.36 * loud), step = Math.max(r * 0.16, 0.0012) / s.len;
      const [x, y] = s.at(u), [x1, y1] = s.at(Math.min(1, u + 0.004)), ends = Math.min(1, 0.5 + 6 * Math.min(u, 1 - u));
      this.touch(x, y, r * (0.55 + 0.45 * ends), s.mix(u), s.load * 0.115, s.water * 0.115, 0.92, { dry: s.dry ? s.dry * u : 0, a: Math.atan2(y1 - y, x1 - x) + (s.flat ? 0 : 0), flat: 1 });
      if (this.rng.chance(0.3)) this.mark(x, y, r);
      u += step;
    }
    this.u = u;
    if (u >= 1) { this.strokes.shift(); this.u = 0; this.rest = 0; }
  }
  private path(points: [number, number][]) {
    // a round line through the points (Catmull-Rom), walked at an even pace
    const P = points, n = P.length - 1, at = (u: number): [number, number] => {
      const q = clamp(u, 0, 0.99999) * n, i = Math.floor(q), t = q - i, g = (k: number) => P[clamp(k, 0, n)], a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
      return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)) as [number, number];
    };
    const N = 240, L = [0]; let p = at(0);
    for (let i = 1; i <= N; i++) { const q = at(i / N); L.push(L[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1])); p = q; }
    const len = L[N];
    return { len, at: (u: number) => { const w = u * len; let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] > w) hi = m; else lo = m; } return at((lo + (w - L[lo]) / Math.max(L[hi] - L[lo], 1e-6)) / N); } };
  }

  // ---------------------------------------------------------------- what to paint
  private compose() {
    const r = this.rng, A = this.A, k = Math.min(1, 0.55 + 0.3 * A);   // narrow sheets get a smaller brush
    this.strokes = []; this.u = 0; this.rest = 0; this.trail = []; this.runs = []; this.discs = []; this.starts = []; this.paid = 0;
    const drift = r.range(0, 6.28), hue = r.range(-0.4, 0.4);
    if (this.form === BLOOM) {
      // wet a large, loose shape first, with hardly any color in it
      const mid = r.range(0.46, 0.54), lean = r.range(-0.12, 0.12);
      this.curve = (x) => mid + lean * (x / A - 0.5) * 2 + 0.07 * Math.sin(x * 2.6 + drift);
      for (let i = 0; i < 3; i++) {
        const o = (i - 1) * 0.19 * k, flip = i % 2, pts: [number, number][] = [];
        for (let j = 0; j <= 6; j++) { const q = flip ? 1 - j / 6 : j / 6, x = A * (0.13 + 0.06 * Math.abs(i - 1) + (0.74 - 0.12 * Math.abs(i - 1)) * q); pts.push([x, this.curve(x) + o + r.gauss() * 0.018]); }
        const p = this.path(pts), c = r.range(0, 2.4);
        this.strokes.push({ ...p, r: (u) => 0.135 * k * (0.85 + 0.25 * Math.sin(u * 5 + i * 2)), mix: () => c, water: 0.85, load: 0.10, speed: 5 });
      }
      this.budget = 95;
    } else if (this.form === GLAZES) {
      // round washes that overlap: each waits for a note, and lies over the ones that are dry
      const n = Math.round(9 + 6.5 * A);
      for (let i = 0, tries = 0; i < n && tries < 900; tries++) {
        const big = i < 3 ? r.range(0.19, 0.25) : i < n * 0.55 ? r.range(0.09, 0.15) : r.range(0.030, 0.065), R = big * k;
        const x = A / 2 + r.gauss() * A * 0.23, y = 0.5 + r.gauss() * 0.19;
        if (x < R + 0.05 || x > A - R - 0.05 || y < R + 0.06 || y > 1 - R - 0.06) continue;
        // overlap a little or not at all, never sit right on top
        if (this.discs.some((d) => { const q = Math.hypot(d.x - x, d.y - y); return q < Math.max(d.r, R) * 0.95 || (Math.abs(q - d.r - R) < 0.012); })) continue;
        this.discs.push({ x, y, r: R, mix: clamp((1 - R / 0.25) * 2.2 + r.gauss() * 0.6 + hue, 0, 3) }); i++;
      }
      this.budget = this.discs.length;
    } else if (this.form === STRATA) {
      const n = 6, top = 0.87, gap = 0.128;
      for (let i = 0; i < n; i++) {
        const y = top - gap * i, flip = i % 2, c = i / (n - 1) * 3, x0 = A * r.range(0.06, 0.10), x1 = A * r.range(0.90, 0.94), pts: [number, number][] = [];
        for (let j = 0; j <= 7; j++) pts.push([x0 + (x1 - x0) * (flip ? 1 - j / 7 : j / 7), y + r.gauss() * 0.010]);
        const wide = 0.062 * r.range(0.86, 1.1), end = clamp(3 - c + hue, 0, 3), p = this.path(pts);
        this.strokes.push({ ...p, r: () => wide, mix: (u) => clamp(end + 0.55 * Math.sin(u * 3.3 + i * 1.9 + drift), 0, 3), water: 0.75, load: r.range(0.5, 0.95), speed: 0.95, wait: i ? 0.3 : 0, dry: i === 2 || i === 4 ? 0.5 : 0, flat: true });
      }
      this.budget = 30;
    } else if (this.form === RUNS) {
      const pts: [number, number][] = [];
      for (let j = 0; j <= 7; j++) pts.push([A * (0.07 + 0.86 * j / 7), 0.84 + 0.035 * Math.sin(j * 1.3 + drift) + r.gauss() * 0.010]);
      const p = this.path(pts);
      this.strokes.push({ ...p, r: (u) => 0.046 * k * (1 + 0.3 * Math.sin(u * 9 + drift)), mix: (u) => clamp(u * 3 + 0.3 * Math.sin(u * 14), 0, 3), water: 0.72, load: 0.8, speed: 2.1 });
      this.budget = Math.round(7 + 5 * A);
    } else {
      // one long line that never lifts
      const turns = Math.round(3 + 1.6 * A), pts: [number, number][] = [], side = r.sign();
      for (let j = 0; j <= turns * 8; j++) {
        const q = j / (turns * 8), a = q * turns * 6.283 * side + drift, R = 0.17 + 0.09 * Math.sin(q * 7 + drift * 2);
        pts.push([A * (0.16 + 0.68 * q) + Math.cos(a) * R * Math.min(1, A * 0.8), 0.5 + 0.10 * Math.sin(q * 6.28 + drift) + Math.sin(a) * R * 1.15]);
      }
      const p = this.path(pts);
      this.strokes.push({ ...p, r: (u) => 0.020 * k * (1 + 0.45 * Math.sin(u * 23 + drift)), mix: (u) => clamp(1.5 + 1.7 * Math.sin(u * 8.5 + drift), 0, 3), water: 0.46, load: 0.85, speed: 1.3 });
      this.budget = 40;
    }
  }
  /** A note was struck. */
  private note(x: number, s: number) {
    const r = this.rng, A = this.A, k = Math.min(1, 0.55 + 0.3 * A), m = clamp(x * 3.2 - 0.1 + r.gauss() * 0.25, 0, 3);
    if (this.form === BLOOM) {
      if (this.strokes.length > 1 || this.paid >= this.budget) return;
      this.paid++;
      const px = A * (0.16 + 0.68 * clamp(x + r.gauss() * 0.05)), py = this.curve(px) + r.gauss() * 0.10, R = (0.020 + 0.042 * s) * k * (1.25 - 0.55 * x);
      // now and then the brush holds only clean water, and pushes the paint aside
      if (r.chance(0.16)) this.touch(px, py, R * 1.2, m, 0, 1.5, 0.4);
      else { this.touch(px, py, R, m, 1.5 + 0.9 * s, 0.95, 0.5); this.touch(px + r.gauss() * R, py + r.gauss() * R, R * 0.55, clamp(m + r.range(0.5, 1), 0, 3), 1.2, 0.5, 0.4); }
      this.mark(px, py, R);
    } else if (this.form === GLAZES) {
      const d = this.discs[0];
      if (!d || this.strokes.length > 1) return;
      this.discs.shift(); this.paid++;
      const turns = Math.max(1.6, 2.6), a0 = r.range(0, 6.28), R = d.r, w = R * 0.36, pts: [number, number][] = [];
      for (let j = 0; j <= 22; j++) { const q = j / 22, a = a0 + q * turns * 6.283, e = (R - w) * q * (1 + 0.10 * Math.sin(a * 2 + a0 * 3) + 0.06 * Math.sin(a * 3 - a0)); pts.push([d.x + Math.cos(a) * e, d.y + Math.sin(a) * e]); }
      const to = clamp(d.mix + r.range(0.5, 1.1) * r.sign(), 0, 3);
      this.strokes.push({ ...this.path(pts), r: () => w, mix: (u) => d.mix + (to - d.mix) * Math.pow(u, 2.5), water: 0.42, load: r.range(0.22, 0.42), speed: 3.2 + 5 * R });
    } else {
      // charge the paint that is still wet, as near to the note's own place as the brush has been
      if (this.form === RUNS && this.strokes.length < 1 && this.runs.length < 6 && this.paid < this.budget) {
        this.paid++;
        let px = A * (0.09 + 0.82 * clamp(x + r.gauss() * 0.03));
        // leave room between the runs, so each one can be seen
        for (let i = 0; i < 24 && this.starts.some((q) => Math.abs(q - px) < 0.052); i++) px = A * (0.09 + 0.82 * clamp(x + r.gauss() * (0.05 + i * 0.02)));
        this.starts.push(px);
        this.runs.push({ x: px, y: 0.82 + r.gauss() * 0.015, vx: 0, left: 0.26 + 0.70 * s * r.range(0.7, 1.1), r: (0.0062 + 0.0075 * s) * k, mix: clamp(px / A * 3 + r.gauss() * 0.3, 0, 3), gone: 0 });
        this.touch(px, 0.83, 0.032 * k, clamp(px / A * 3 + 0.6 * r.sign(), 0, 3), 0.8, 0.8, 0.5);
        return;
      }
      const near = this.trail.filter((t) => this.time - t.t < 3.2);
      if (!near.length) return;
      const spot = this.form === LINE ? near[Math.floor(r.next() * near.length)] : near.reduce((a, b) => (Math.abs(b.x / A - x) < Math.abs(a.x / A - x) ? b : a));
      if (this.form !== LINE && Math.abs(spot.x / A - x) > 0.25) return;
      // a narrow line only takes a little: pigment dropped right into it
      if (this.form === LINE) { this.touch(spot.x, spot.y, spot.r * (0.45 + 0.3 * s), m, 1.5 + s, 0.22, 0.4); return; }
      this.touch(spot.x + r.gauss() * spot.r * 0.3, spot.y + r.gauss() * spot.r * 0.4, spot.r * (0.35 + 0.5 * s), m, r.chance(0.2) ? 0 : 1.3 + 0.8 * s, 0.8, 0.45);
    }
  }
  /** A hard hit flicks the brush: small drops fly off it. */
  private spatter(s: number) {
    const r = this.rng, t = this.trail[this.trail.length - 1];
    if (!t || this.phase !== 'paint') return;
    const a = r.range(0, 6.28), m = r.range(0, 3);
    for (let i = 0; i < 3 + 7 * s; i++) { const d = r.range(0.04, 0.20) * (0.6 + 0.6 * s), b = a + r.gauss() * 0.5; this.touch(t.x + Math.cos(b) * d, t.y + Math.sin(b) * d, 0.0022 + 0.0065 * Math.pow(r.next(), 3), m, 0.9, 0.7, 0.85); }
  }

  // ---------------------------------------------------------------- time
  private paint(f: Frame, dt: number, lively: number) {
    const h = this.hear, a = f.audio, awake = 1 - (f.rest ?? 0), r = this.rng, pv = this.ctx.preview;
    this.clock += dt * awake; this.time += dt; this.since += dt; this.rest += dt * awake;
    if (this.phase === 'paint') {
      const loud = clamp(0.35 * h.energy + 0.75 * a.energyFast * lively, 0, 1.2);
      this.sweep(dt * awake * 0.30 * (0.35 + 1.5 * loud) * (pv ? 3 : 1), loud);
      // the strongest new note of this moment
      let best = -1, top = 0;
      for (let k = 0; k < SPEC_N; k++) { const j = h.hit[k] - this.was[k]; if (j > top) { top = j; best = k; } this.was[k] += (h.hit[k] - this.was[k]) * (h.hit[k] > this.was[k] ? 1 : 0.2); }
      const gap = this.form === GLAZES ? 0.5 : this.form === RUNS ? 0.28 : 0.13;
      if (best >= 0 && top * (0.6 + 0.4 * lively) > 0.10 && this.since > gap && awake > 0.5) { this.since = 0; this.note(best / (SPEC_N - 1), clamp(h.hit[best] * (0.5 + 0.5 * lively))); }
      // the softest passages still get a mark now and then
      else if (this.since > (pv ? 0.3 : 2.2) && awake > 0.5) { this.since = 0; this.note(r.next(), 0.35); }
      if (a.kick > 0.6 && this.kicked < 0.3 && awake > 0.5 && this.form !== GLAZES && r.chance(0.35 * lively)) this.spatter(a.kick);
      this.kicked = a.kick;
      this.drip(dt * awake, loud);
      const done = this.form === GLAZES ? !this.discs.length && !this.strokes.length : this.form === STRATA || this.form === LINE ? !this.strokes.length : !this.strokes.length && this.paid >= this.budget && !this.runs.length;
      if (done || this.clock > 60) { this.phase = 'dry'; this.clock = 0; }
    } else if (this.phase === 'dry') {
      if (this.clock > 9 && !pv) { this.phase = 'rinse'; this.clock = 0; }
    } else if (this.phase === 'rinse') {
      if (this.clock > 5.5) { this.phase = 'bare'; this.clock = 0; }
    } else if (this.clock > 0.5) { this.phase = 'paint'; this.clock = 0; this.compose(); }
  }
  /** Drops that run down the sheet. */
  private drip(dt: number, loud: number) {
    const r = this.rng;
    for (const d of this.runs) {
      const v = (0.05 + 0.16 * Math.min(1, d.left * 1.6)) * (0.5 + 1.1 * loud), n = Math.max(1, Math.ceil(v * dt / (d.r * 0.25)));
      for (let i = 0; i < n; i++) {
        d.vx += r.gauss() * 0.05 - d.vx * 0.10; d.y -= v * dt / n; d.x += d.vx * v * dt / n * 1.6; d.left -= v * dt / n;
        this.touch(d.x, d.y, d.r * (0.75 + 0.35 * Math.min(1, d.left * 5)), d.mix, 0.20, 0.17, 0.85);
      }
      // it comes to rest as a bead
      if (d.left <= 0 || d.y < 0.05) { this.touch(d.x, d.y, d.r * 1.25, d.mix, 0.8, 0.7, 0.8); d.gone = 1; }
    }
    this.runs = this.runs.filter((d) => !d.gone);
  }
  private empty() { this.phase = 'bare'; this.clock = 0.5; this.strokes = []; this.runs = []; for (const t of [...this.wet, ...this.dry]) t.clear(); }

  private flow(f: Frame, dt: number, steps: number, water: number) {
    const gl = this.ctx.gl, w = this.wet[0].w, h = this.wet[0].h;
    blendOff(gl);
    const mask = () => {
      this.pSoft.use().tex('uSrc', this.wet[this.now].tex).f('uFirst', 1).f('uStep', 1.6 / w, 0); blit(gl, this.soft[0]);
      this.pSoft.use().tex('uSrc', this.soft[0].tex).f('uFirst', 0).f('uStep', 0, 1.6 / h).f('uGrid', this.A, 1).f('uTime', this.time); blit(gl, this.soft[1]);
    };
    mask();
    const rinse = this.phase === 'rinse' ? clamp(this.clock / 5) : this.phase === 'bare' ? 1 : 0, tilt = this.form === RUNS ? 0.024 : this.form === LINE ? 0 : 0.004;
    for (let i = 0; i < steps; i++) {
      const to = 1 - this.now, x = 1 / w, y = 1 / h, d = this.turn++ % 2;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.both[to]); gl.viewport(0, 0, w, h);
      // straight neighbors, then the diagonal ones, so nothing grows along the grid
      this.pStep.use().tex('uWet', this.wet[this.now].tex).tex('uDry', this.dry[this.now].tex).tex('uSoft', this.soft[1].tex).tex('uPaper', this.paper!.tex)
        .f('uA', x, d ? y : 0).f('uB', d ? -x : 0, y).f('uTilt', 0, -(tilt + 0.05 * rinse)).f('uDt', dt / steps)
        .f('uPress', 0.10).f('uRim', this.phase === 'paint' ? 0.23 : 0.07).f('uMix', 0.15 * water).f('uStir', (this.form === GLAZES ? 0.003 : this.form === LINE ? 0.0015 : 0.0080) * (this.phase === 'dry' ? Math.exp(-this.clock * 0.5) : 1) * water * (0.6 + 0.8 * this.hear.energy)).f('uEvap', (this.phase === 'paint' ? (this.form === BLOOM ? 0.030 : 0.085) : 0.20) / (0.45 + 0.75 * water))
        .f('uGrain', f.params.granulation ?? 0.5).f('uRinse', rinse).f('uAspect', this.A);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.now = to;
    }
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, lively = 0.3 + 1.4 * f.shared.lively, form = Math.round(P.form ?? 0), water = P.water ?? 1, size = P.size ?? 1, pv = this.ctx.preview;
    this.hear.update(f);
    blendOff(gl);
    if (!this.fresh) { this.pPaper.use().f('uCss', this.css).f('uSeed', this.ctx.seed); blit(gl, this.paper!); this.fresh = true; }
    if (form !== this.form) { this.form = form; this.empty(); }
    // a small picture in the gallery paints fast and then stays
    const rounds = pv && this.phase !== 'dry' ? 4 : 1;
    for (let q = 0; q < rounds; q++) {
      const dt = Math.min(f.dt, 0.05) * (pv ? 1.6 : 1);
      this.touches.count = 0;
      this.paint(f, dt, lively);
      if (this.touches.count) {
        const d = this.touches.data;
        for (let i = 0; i < this.touches.count; i++) { d[i * 12 + 2] *= size; d[i * 12 + 7] *= 0.6 + 0.4 * water; }
        const t = this.wet[this.now];
        t.bind(); blendAdd(gl);
        this.pTouch.use().f('uAspect', this.A).tex('uPaper', this.paper!.tex);
        this.touches.draw(); blendOff(gl);
      }
      // the same amount of spreading whatever the frame rate and however fine the grid is
      this.debt = Math.min(this.debt + dt * 200 * this.rows / 600, 7);
      const steps = Math.floor(this.debt); this.debt -= steps;
      if (steps) this.flow(f, dt, steps, water);
    }
    this.pShow.use().tex('uWet', this.wet[this.now].tex).tex('uDry', this.dry[this.now].tex).tex('uPaper', this.paper!.tex)
      .v3('uPaperCol', lin(this.pal.colors[0])).f('uCell', 1 / this.wet[0].w, 1 / this.wet[0].h).f('uGrain', P.granulation ?? 0.5);
    blit(gl, out);
  }
  dispose() {
    for (const t of [this.paper, ...this.wet, ...this.dry, ...this.soft]) t?.dispose();
    for (const f of this.both) this.ctx.gl.deleteFramebuffer(f);
    this.touches.dispose();
  }
}

export const watercolor: ArtworkDef = {
  id: 'watercolor',
  name: 'Watercolor',
  collection: 'Painterly',
  blurb: 'Wet paint on rough paper. The music moves the brush, and every note drops color into the wet paint, where it spreads and mixes. When the painting is dry, water rinses it off and a new one begins.',
  palettes,
  roles: ['Paper', 'Low notes', 'Low middle', 'High middle', 'High notes'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Painting', hint: 'What the brush does', min: 0, max: FORMS.length - 1, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'water', label: 'Water', hint: 'How wet the paint is, how far it runs and how long it takes to dry', min: 0.4, max: 1.8, step: 0.01, default: 1 },
    { id: 'size', label: 'Brush', hint: 'How large the brush is', min: 0.6, max: 1.6, step: 0.01, default: 1 },
    { id: 'granulation', label: 'Granulation', hint: 'How much pigment settles in the hollows of the paper', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.02, bloom: 0, vignette: 0.05, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Watercolor(ctx),
  variants: [
    { name: 'Wet in wet', params: { form: 0, water: 1, size: 1, granulation: 0.5 }, palette: 'tide' },
    { name: 'Glazes', params: { form: 1, water: 0.9, size: 1, granulation: 0.55 }, palette: 'dusk' },
    { name: 'Strata', params: { form: 2, water: 1, size: 1, granulation: 0.6 }, palette: 'ember' },
    { name: 'Runs', params: { form: 3, water: 1.1, size: 1, granulation: 0.45 }, palette: 'plum' },
    { name: 'One line', params: { form: 4, water: 1, size: 1, granulation: 0.5 }, palette: 'indigo' },
    { name: 'Dry brush', params: { form: 2, water: 0.5, size: 0.9, granulation: 1 }, palette: 'moss' },
  ],
};
