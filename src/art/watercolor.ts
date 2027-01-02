// Watercolor: real wet paint on paper, moved by the music.
//
// A sheet of water carries pigment (see Curtis et al., "Computer-Generated Watercolor", 1997).
// Water flows from where there is more to where there is less, and it can't easily leave the
// part of the paper that is wet already, so a stroke keeps its edge. Inside the wet part
// it creeps outward and takes pigment along, which leaves the dark rim of a dried wash. Two wet
// colors run into each other, clean water pushes paint away and makes blooms, and the grains
// settle in the hollows of the paper. What is dry stays, and the next wash is a glaze over it.
//
// The brush never stops. What was painted a while ago and is dry fades away, and the next stroke
// goes where the sheet has been empty the longest, so old paint leaves while new paint arrives.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Rng, clamp } from '../lib/rng';
import { SPEC_N } from '../audio/features';
import { reactPush } from '../audio/react';
import { Hear } from './lib/hear';
import { Instances, QUAD_VERT_HEAD, blendAdd, blendOff } from './lib/gfx';

const FORMS = ['Wet in wet', 'Glazes', 'Strata', 'Runs', 'One line', 'Brushstrokes'];
const BLOOM = 0, GLAZES = 1, STRATA = 2, RUNS = 3, LINE = 4, BRUSH = 5;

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
uniform float uDt, uPress, uRim, uMix, uStir, uEvap, uGrain, uFade, uHold;
vec4 W, M; float H, Dm; vec3 Dc, feather = vec3(0.0); vec4 N;
vec4 side(vec2 o, vec2 dir) {
  vec2 p = vUv + o;
  vec4 n = texture(uWet, p), m = texture(uSoft, p); N = n;
  float hn = texture(uPaper, p).r; vec4 dd = texture(uDry, p); float dn = dd.a, calm = smoothstep(0.03, 0.4, min(n.a, W.a)), deep = smoothstep(0.55, 0.95, min(m.r, M.r));
  // v: how much of the fuller side moves over. Water levels out and follows the currents, paint is also drawn to the rim
  float v = uPress * (n.a - W.a + 0.02 * (hn - H)) / (0.6 + max(n.a, W.a)) - dot(uTilt + uStir * calm * deep * 0.5 * (m.gb + M.gb), dir);
  float vp = v + uRim * (m.r - M.r);
  float damp = v > 0.0 ? Dm : dn, to = v > 0.0 ? W.a : n.a, from = v > 0.0 ? n.a : W.a;
  // dry paper holds the water back until there is enough of it, damp paper lets it creep along its grain
  float soft = 0.5 * (m.a + M.a), need = mix(0.40 + 0.45 * soft, 0.05 + 0.20 * soft, damp * damp);
  need += uHold;   // a brush that isn't dripping wet leaves the edge where it was
  // and the water holds together: it won't send thin fingers out on its own
  need += 2.2 * max(0.48 - 0.5 * (M.r + m.r), 0.0);
  float open = max(smoothstep(0.0, 0.16, to) * (uHold > 0.0 ? smoothstep(0.40, 0.75, 0.5 * (M.r + m.r)) : 1.0), smoothstep(need * 0.8, need * 1.9, from)) * step(0.0005, from);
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
  vec4 w = W + side(uA, normalize(uA)), a = N - W; w += side(-uA, -normalize(uA)); vec4 a2 = N - W;
  w += side(uB, normalize(uB)); vec4 b = N - W; w += side(-uB, -normalize(uB)); vec4 b2 = N - W;
  // a cell that stands out from both its neighbors gives way a little, or paint piles up in saw teeth along the grid
  w += 0.11 * ((a + a2) * step(0.0, a * a2) + (b + b2) * step(0.0, b * b2));
  w = max(w, 0.0); D.rgb = max(D.rgb + feather, 0.0);
  // drying, a little faster at the rim
  w.a = max(w.a - uEvap * uDt * (0.7 + 0.6 * (1.0 - M.r)) * (0.5 + w.a), 0.0);
  float damp = max(D.a * exp(-uDt * 0.35), smoothstep(0.0, 0.05, w.a));
  // pigment settles: first in the hollows, and all of it when the water is gone
  float settle = 1.0 - exp(-uDt * (0.03 + uGrain * 0.07 * (1.0 - H) + 9.0 * (1.0 - smoothstep(0.0, 0.05, w.a))));
  vec3 down = w.rgb * settle, up = D.rgb * (1.0 - exp(-uDt * 0.05 * smoothstep(0.15, 0.7, w.a)));
  w.rgb += up - down; D.rgb += down - up;
  // what has been dry for a while fades, the peaks of the paper first
  float old = uFade * uDt * (1.0 - smoothstep(0.06, 0.5, damp)) * (0.8 + 0.4 * H);
  D.rgb = max(D.rgb * exp(-0.24 * old) - 0.018 * old, 0.0);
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
  vec3 n = normalize(vec3(-g * 2.2 - rel * 0.06, 1.0));
  float shine = pow(max(dot(n, normalize(vec3(-0.42, 0.55, 1.0))), 0.0), 42.0);
  c += vec3(1.0, 0.985, 0.95) * shine * film * 0.22;
  fragColor = vec4(c, 1.0);
}`;

type Pig = [number, number, number];
/** A stroke of the brush. `at(u)` is where it is, `r(u)` how wide, `mix(u)` which pigment (0..3, in between is a mixture). */
interface Stroke { at: (u: number) => [number, number]; len: number; r: (u: number) => number; mix: (u: number) => number; water: number; load: number; speed: number; dry?: number; wait?: number; joined?: boolean }
interface Run { x: number; y: number; vx: number; left: number; r: number; mix: number; gone: number }
/** The sheet in squares, GRID from top to bottom: when was each one painted last? */
const GRID = 20;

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
  private form = -1; private clock = 0; private count = 0; private drift = 0; private pitch = 0.4;
  private strokes: Stroke[] = []; private u = 0; private rest = 0;
  private trail: { x: number; y: number; r: number; t: number; m: number }[] = [];
  private runs: Run[] = [];
  private was = new Float32Array(SPEC_N); private since = 9; private time = 0; private debt = 0;
  private kicked = 0; private starts: { x: number; t: number }[] = [];
  private seen = new Float32Array(0); private gw = 1;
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
  private mark(x: number, y: number, r: number, m: number) { this.trail.push({ x, y, r, t: this.time, m }); if (this.trail.length > 400) this.trail.splice(0, 100); }
  /** Remember that the sheet was painted here. */
  private cover(x: number, y: number, r: number) {
    const a = Math.max(0, Math.floor((x - r) * GRID)), b = Math.min(this.gw - 1, Math.floor((x + r) * GRID)), c = Math.max(0, Math.floor((y - r) * GRID)), d = Math.min(GRID - 1, Math.floor((y + r) * GRID));
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) this.seen[j * this.gw + i] = this.time;
  }
  /** How long ago was it painted here? 1 is long enough to be empty again. */
  private free(x: number, y: number) {
    if (x < 0 || x >= this.A || y < 0 || y >= 1) return 0;
    return clamp((this.time - this.seen[Math.floor(y * GRID) * this.gw + Math.min(this.gw - 1, Math.floor(x * GRID))]) / 24);
  }
  /** Move along the current stroke by `d` (frame heights). */
  private sweep(d: number, loud: number) {
    const s = this.strokes[0];
    if (!s) return;
    if (this.rest < (s.wait ?? 0)) return;
    const from = this.u, to = Math.min(1, from + d * s.speed / s.len);
    let u = from;
    while (u < to) {
      const r = s.r(u) * (0.82 + 0.36 * loud), step = Math.max(r * 0.16, 0.0012) / s.len;
      const [x, y] = s.at(u), [x1, y1] = s.at(Math.min(1, u + 0.004)), ends = s.joined ? 1 : Math.min(1, 0.5 + 6 * Math.min(u, 1 - u));
      this.touch(x, y, r * (0.55 + 0.45 * ends), s.mix(u), s.load * 0.115, s.water * 0.115, 0.92, { dry: s.dry ? s.dry * u : 0, a: Math.atan2(y1 - y, x1 - x) });
      this.cover(x, y, r * 0.7);
      if (this.rng.chance(0.3)) this.mark(x, y, r, s.mix(u));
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
  /** The next stroke. There is always one. */
  private next() {
    const r = this.rng, A = this.A, k = Math.min(1, 0.55 + 0.3 * A), n = this.count++, drift = this.drift;   // narrow sheets get a smaller brush
    if (this.form === BRUSH) {
      // one pull of the brush: low notes are broad and low on the sheet, high notes narrow and high up
      const hi = clamp(this.pitch + r.gauss() * 0.16), wide = (0.084 - 0.048 * hi) * r.range(0.8, 1.2) * k, lean = 0.45 * Math.sin(this.time * 0.045 + drift);
      let best: [number, number][] = [], top = -9;
      for (let i = 0; i < 40; i++) {
        const L = r.range(0.5, 1.15) * Math.min(1, 0.45 + 0.4 * A) * (1 - 0.25 * hi), a = lean + r.gauss() * 0.22 + (r.chance(0.5) ? Math.PI : 0), bend = r.gauss() * 0.20 * L, x = r.range(0.08, 0.92) * A, y = clamp(0.16 + 0.68 * hi + r.gauss() * 0.16), pts: [number, number][] = [];
        let score = 0;
        for (let j = 0; j <= 6; j++) {
          const q = j / 6 - 0.5, b = bend * (1 - 4 * q * q), px = x + Math.cos(a) * q * L - Math.sin(a) * b, py = y + Math.sin(a) * q * L + Math.cos(a) * b;
          pts.push([px, py]); score += this.free(px, py) / 3.5;
          if (px < 0.05 + wide || px > A - 0.05 - wide || py < 0.05 + wide || py > 0.95 - wide) score -= 0.9;
        }
        if (score > top) { top = score; best = pts; }
      }
      const c = clamp(hi * 3.4 - 0.2 + r.gauss() * 0.55, 0, 3), to = clamp(c + r.range(0.3, 0.9) * r.sign(), 0, 3), full = r.range(0.45, 0.8);
      this.strokes.push({ ...this.path(best), r: (u) => wide * (0.30 + 0.70 * Math.pow(Math.sin(Math.PI * Math.pow(u, full)), 0.7)), mix: (u) => c + (to - c) * u * u, water: 0.40, load: r.range(0.36, 0.78), speed: 1.8, wait: 0.1, dry: r.chance(0.45) ? r.range(0.35, 0.65) : 0 });
    } else if (this.form === BLOOM) {
      // wet a loose patch first, with hardly any color in it. The notes do the rest
      const [x, y] = this.spot(0.2 * k, 0.17 * k), a = r.range(-0.5, 0.5), L = r.range(0.34, 0.6) * Math.min(1, A * 0.7), pts: [number, number][] = [], c = r.range(0, 2.6);
      for (let j = 0; j <= 9; j++) { const q = j / 9 - 0.5, z = (j % 2 ? 1 : -1) * 0.055 * k; pts.push([clamp(x + Math.cos(a) * q * L - Math.sin(a) * z, 0.12 * k, A - 0.12 * k), clamp(y + Math.sin(a) * q * L + Math.cos(a) * z, 0.14 * k, 1 - 0.14 * k)]); }
      this.strokes.push({ ...this.path(pts), r: (u) => 0.10 * k * (0.9 + 0.2 * Math.sin(u * 5 + n)), mix: () => c, water: 0.7, load: 0.16, speed: 1.3 });
    } else if (this.form === STRATA) {
      // bands from the top to the bottom, and then from the top again
      const i = n % 6, y = 0.87 - 0.128 * i, flip = n % 2, x0 = A * r.range(0.06, 0.10), x1 = A * r.range(0.90, 0.94), pts: [number, number][] = [];
      for (let j = 0; j <= 7; j++) pts.push([x0 + (x1 - x0) * (flip ? 1 - j / 7 : j / 7), y + r.gauss() * 0.010]);
      const wide = 0.062 * r.range(0.86, 1.1), end = clamp(3 - i / 5 * 3 + 0.4 * Math.sin(n * 0.31 + drift), 0, 3);
      this.strokes.push({ ...this.path(pts), r: () => wide, mix: (u) => clamp(end + 0.55 * Math.sin(u * 3.3 + i * 1.9 + drift), 0, 3), water: 0.75, load: r.range(0.5, 0.95), speed: 1.05, wait: 0.15, dry: i === 2 || i === 4 ? 0.5 : 0 });
    } else if (this.form === RUNS) {
      // a wash goes across, and the notes make it run
      const pts: [number, number][] = [], y = [0.86, 0.66, 0.78][n % 3], flip = n % 2;
      for (let j = 0; j <= 7; j++) pts.push([A * (0.07 + 0.86 * (flip ? 1 - j / 7 : j / 7)), y + 0.035 * Math.sin(j * 1.3 + drift + n) + r.gauss() * 0.010]);
      this.strokes.push({ ...this.path(pts), r: (u) => 0.046 * k * (1 + 0.3 * Math.sin(u * 9 + drift + n)), mix: (u) => clamp((flip ? 1 - u : u) * 3 + 0.3 * Math.sin(u * 14 + n), 0, 3), water: 0.72, load: 0.48, speed: 0.62 });
    } else if (this.form === LINE) {
      // one long line that never lifts: it wanders across the sheet and back in loops
      const at = (q: number): [number, number] => { const a = q * 6.283 + drift, R = 0.17 + 0.085 * Math.sin(q * 1.37 + drift * 2); return [A * (0.5 + 0.33 * Math.sin(q * 0.43 + drift)) + Math.cos(a) * R * Math.min(1, A * 0.8), 0.5 + 0.12 * Math.sin(q * 0.97 + drift) + Math.sin(a) * R * 1.1]; };
      const pts: [number, number][] = [];
      for (let j = 0; j <= 16; j++) pts.push(at(n + j / 16));
      this.strokes.push({ ...this.path(pts), r: (u) => 0.020 * k * (1 + 0.45 * Math.sin((n + u) * 6.283 * 0.7 + drift)), mix: (u) => clamp(1.5 + 1.7 * Math.sin((n + u) * 1.5 + drift), 0, 3), water: 0.46, load: 0.85, speed: 1.3, joined: true });
    }
  }
  /** A place that has been empty for long, this far from the edges. */
  private spot(mx: number, my: number): [number, number] {
    const r = this.rng, A = this.A; let best: [number, number] = [A / 2, 0.5], top = -9;
    for (let i = 0; i < 40; i++) {
      const x = r.range(mx, A - mx), y = r.range(my, 1 - my);
      const score = this.free(x, y) + 0.5 * (this.free(x - mx * 0.7, y) + this.free(x + mx * 0.7, y) + this.free(x, y - my * 0.7) + this.free(x, y + my * 0.7)) - 0.5 * Math.abs(x / A - 0.5) - 0.4 * Math.abs(y - 0.5) + 0.3 * r.next();
      if (score > top) { top = score; best = [x, y]; }
    }
    return best;
  }
  /** A note was struck. */
  private note(x: number, s: number) {
    const r = this.rng, A = this.A, k = Math.min(1, 0.55 + 0.3 * A), m = clamp(x * 3.2 - 0.1 + r.gauss() * 0.25, 0, 3);
    this.pitch += (x - this.pitch) * 0.6;
    if (this.form === GLAZES) {
      // round washes that overlap: each waits for a note, and lies over the ones that are dry
      if (this.strokes.length > 1) return;
      const big = r.next(), R = (big < 0.2 ? r.range(0.17, 0.23) : big < 0.65 ? r.range(0.09, 0.15) : r.range(0.032, 0.065)) * k, [cx, cy] = this.spot(R + 0.05, R + 0.06);
      const a0 = r.range(0, 6.28), w = R * 0.36, pts: [number, number][] = [], c = clamp((1 - R / 0.25) * 2.2 + r.gauss() * 0.6, 0, 3), to = clamp(c + r.range(0.5, 1.1) * r.sign(), 0, 3);
      for (let j = 0; j <= 22; j++) { const q = j / 22, a = a0 + q * 2.6 * 6.283, e = (R - w) * q * (1 + 0.10 * Math.sin(a * 2 + a0 * 3) + 0.06 * Math.sin(a * 3 - a0)); pts.push([cx + Math.cos(a) * e, cy + Math.sin(a) * e]); }
      this.strokes.push({ ...this.path(pts), r: () => w, mix: (u) => c + (to - c) * Math.pow(u, 2.5), water: 0.42, load: r.range(0.22, 0.42), speed: 2.2 + 3.5 * R });
      return;
    }
    // everywhere else it lands in the paint that is still wet, as near to the note's own place as the brush has been
    const near = this.trail.filter((t) => this.time - t.t < (this.form === BLOOM ? 5 : 3.2));
    if (!near.length) return;
    const spot = this.form === LINE || this.form === BRUSH || this.form === BLOOM ? near[Math.floor(r.next() * near.length)] : near.reduce((a, b) => (Math.abs(b.x / A - x) < Math.abs(a.x / A - x) ? b : a));
    if (this.form === BLOOM) {
      const px = spot.x + r.gauss() * spot.r * 0.4, py = spot.y + r.gauss() * spot.r * 0.4, R = (0.022 + 0.034 * s) * k * (1.25 - 0.55 * x);
      // now and then the brush holds only clean water, and pushes the paint aside
      if (r.chance(0.16)) this.touch(px, py, R * 1.2, m, 0, 1.2, 0.3);
      else this.touch(px, py, R, m, 0.75 + 0.55 * s, 0.7, 0.2);
      return;
    }
    if (this.form === RUNS && this.runs.length < 6) {
      // leave room between the runs, so each one can be seen
      this.starts = this.starts.filter((q) => this.time - q.t < 14);
      const from = near.filter((t) => !this.starts.some((q) => Math.abs(q.x - t.x) < 0.052));
      if (from.length) {
        const t = from[Math.floor(r.next() * from.length)], c = clamp(t.x / A * 3 + r.gauss() * 0.3, 0, 3);
        this.starts.push({ x: t.x, t: this.time });
        this.runs.push({ x: t.x, y: t.y - 0.01, vx: 0, left: 0.22 + 0.62 * s * r.range(0.7, 1.1), r: (0.0062 + 0.0075 * s) * k, mix: c, gone: 0 });
        this.touch(t.x, t.y, 0.032 * k, clamp(c + 0.6 * r.sign(), 0, 3), 0.8, 0.8, 0.5);
        return;
      }
    }
    // a narrow line only takes a little: pigment dropped right into it
    if (this.form === LINE) { this.touch(spot.x, spot.y, spot.r * (0.45 + 0.3 * s), m, 1.5 + s, 0.22, 0.4); return; }
    if (this.form === BRUSH) { this.touch(spot.x + r.gauss() * spot.r * 0.3, spot.y + r.gauss() * spot.r * 0.3, spot.r * (0.45 + 0.35 * s), clamp(spot.m + r.range(0.4, 1.1) * r.sign(), 0, 3), r.chance(0.15) ? 0 : 0.35 + 0.45 * s, 0.35, 0.15); return; }
    if (Math.abs(spot.x / A - x) > 0.25) return;
    this.touch(spot.x + r.gauss() * spot.r * 0.3, spot.y + r.gauss() * spot.r * 0.4, spot.r * (0.35 + 0.5 * s), m, r.chance(0.2) ? 0 : 0.8 + 0.5 * s, 0.7, 0.3);
  }
  /** A hard hit flicks the brush: small drops fly off it. */
  private spatter(s: number) {
    const r = this.rng, t = this.trail[this.trail.length - 1];
    if (!t) return;
    const a = r.range(0, 6.28), m = r.range(0, 3);
    for (let i = 0; i < 3 + 7 * s; i++) { const d = r.range(0.04, 0.20) * (0.6 + 0.6 * s), b = a + r.gauss() * 0.5; this.touch(t.x + Math.cos(b) * d, t.y + Math.sin(b) * d, 0.0022 + 0.0065 * Math.pow(r.next(), 3), m, 0.9, 0.7, 0.85); }
  }

  // ---------------------------------------------------------------- time
  private paint(f: Frame, dt: number, lively: number) {
    const h = this.hear, a = f.audio, push = reactPush(f.shared.lively, 0.55, 1.5), awake = 1 - (f.rest ?? 0), r = this.rng, pv = this.ctx.preview;
    this.clock += dt * awake; this.time += dt; this.since += dt; this.rest += dt * awake;
    const loud = clamp(0.35 * h.energy + 0.75 * a.energyFast * lively, 0, 1.2);
    if (!this.strokes.length) this.next();
    // a narrow sheet has less room, so the brush takes its time there
    const pace = Math.min(1, 0.28 + 0.45 * this.A);
    this.sweep(dt * awake * 0.30 * (0.35 + 1.5 * loud * push) * pace, loud);
    // the strongest new note of this moment
    let best = -1, top = 0;
    for (let k = 0; k < SPEC_N; k++) { const j = h.hit[k] - this.was[k]; if (j > top) { top = j; best = k; } this.was[k] += (h.hit[k] - this.was[k]) * (h.hit[k] > this.was[k] ? 1 : 0.2); }
    const gap = this.form === GLAZES ? 0.5 / pace : (this.form === RUNS ? 0.28 : 0.13) / push;
    if (best >= 0 && top * (0.6 + 0.4 * lively) > 0.10 && this.since > gap && awake > 0.5) { this.since = 0; this.note(best / (SPEC_N - 1), clamp(h.hit[best] * (0.5 + 0.5 * lively) * push)); }
    // the softest passages still get a mark now and then
    else if (this.since > (this.form === GLAZES ? 0.9 : pv ? 0.6 : 2.2) && awake > 0.5) { this.since = 0; this.note(r.next(), 0.35); }
    if (a.kick > 0.6 && this.kicked < 0.3 && awake > 0.5 && this.form !== GLAZES && r.chance(0.35 * lively)) this.spatter(a.kick);
    this.kicked = a.kick;
    this.drip(dt * awake, loud);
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
  private empty() {
    this.clock = 0; this.strokes = []; this.u = 0; this.rest = 0; this.runs = []; this.trail = []; this.starts = []; this.count = 0; this.drift = this.rng.range(0, 6.28);
    this.gw = Math.ceil(this.A * GRID); this.seen = new Float32Array(this.gw * GRID).fill(-99);
    for (const t of [...this.wet, ...this.dry]) t.clear();
  }

  private flow(f: Frame, dt: number, steps: number, water: number) {
    const gl = this.ctx.gl, w = this.wet[0].w, h = this.wet[0].h;
    blendOff(gl);
    const mask = () => {
      this.pSoft.use().tex('uSrc', this.wet[this.now].tex).f('uFirst', 1).f('uStep', 1.6 / w, 0); blit(gl, this.soft[0]);
      this.pSoft.use().tex('uSrc', this.soft[0].tex).f('uFirst', 0).f('uStep', 0, 1.6 / h).f('uGrid', this.A, 1).f('uTime', this.time); blit(gl, this.soft[1]);
    };
    mask();
    const fade = 1 - (f.rest ?? 0), tilt = this.form === RUNS ? 0.024 : this.form === LINE ? 0 : 0.004;
    for (let i = 0; i < steps; i++) {
      const to = 1 - this.now, x = 1 / w, y = 1 / h, d = this.turn++ % 2;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.both[to]); gl.viewport(0, 0, w, h);
      // straight neighbors, then the diagonal ones, so nothing grows along the grid
      this.pStep.use().tex('uWet', this.wet[this.now].tex).tex('uDry', this.dry[this.now].tex).tex('uSoft', this.soft[1].tex).tex('uPaper', this.paper!.tex)
        .f('uA', x, d ? y : 0).f('uB', d ? -x : 0, y).f('uTilt', 0, -tilt).f('uDt', dt / steps)
        .f('uPress', 0.10).f('uRim', 0.2).f('uMix', 0.15 * water).f('uStir', (this.form === GLAZES ? 0.003 : this.form === LINE ? 0.0015 : 0.0080) * water * (0.6 + 0.8 * this.hear.energy)).f('uEvap', (this.form === BLOOM ? 0.085 : 0.14) / (0.45 + 0.75 * water))
        .f('uGrain', f.params.granulation ?? 0.5).f('uFade', fade).f('uHold', this.form === BRUSH ? 0.35 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.now = to;
    }
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, lively = 0.3 + 1.4 * f.shared.lively, form = Math.round(P.form ?? BRUSH), water = P.water ?? 1, size = P.size ?? 1, pv = this.ctx.preview;
    this.hear.update(f);
    blendOff(gl);
    if (!this.fresh) { this.pPaper.use().f('uCss', this.css).f('uSeed', this.ctx.seed); blit(gl, this.paper!); this.fresh = true; }
    if (form !== this.form) { this.form = form; this.empty(); }
    // a small picture in the gallery starts with a few strokes on it
    const rounds = pv && this.clock < 14 ? 4 : 1;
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
  blurb: 'Wet paint on rough paper. The music moves the brush, and every note drops color into the wet paint, where it spreads and mixes. The brush keeps going, and older strokes fade while it paints the next ones.',
  palettes,
  roles: ['Paper', 'Low notes', 'Low middle', 'High middle', 'High notes'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Painting', hint: 'What the brush does', min: 0, max: FORMS.length - 1, step: 1, default: BRUSH, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'water', label: 'Water', hint: 'How wet the paint is, how far it runs and how long it takes to dry', min: 0.4, max: 1.8, step: 0.01, default: 1 },
    { id: 'size', label: 'Brush', hint: 'How large the brush is', min: 0.6, max: 1.6, step: 0.01, default: 1 },
    { id: 'granulation', label: 'Granulation', hint: 'How much pigment settles in the hollows of the paper', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.02, bloom: 0, vignette: 0.05, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Watercolor(ctx),
  variants: [
    { name: 'Brushstrokes', params: { form: 5, water: 1, size: 1, granulation: 0.6 }, palette: 'tide' },
    { name: 'Glazes', params: { form: 1, water: 0.9, size: 1, granulation: 0.55 }, palette: 'dusk' },
    { name: 'Strata', params: { form: 2, water: 1, size: 1, granulation: 0.6 }, palette: 'ember' },
    { name: 'Runs', params: { form: 3, water: 1.1, size: 1, granulation: 0.45 }, palette: 'plum' },
    { name: 'One line', params: { form: 4, water: 1, size: 1, granulation: 0.5 }, palette: 'indigo' },
    { name: 'Dry brush', params: { form: 2, water: 0.5, size: 0.9, granulation: 1 }, palette: 'moss' },
    { name: 'Wet in wet', params: { form: 0, water: 1, size: 1, granulation: 0.5 }, palette: 'tide' },
  ],
};
