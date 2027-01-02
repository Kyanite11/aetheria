// Marbling — ink floating on water, the way suminagashi and Turkish ebru are
// made. Every struck note lets one drop of ink fall; it spreads, and pushes all
// the ink around it outward, so the sheet becomes a drawing of the last notes.
//
// Nothing is simulated on a grid. A drop of radius r moves the point p to
// c + (p - c) * sqrt(1 + r^2 / |p - c|^2), which keeps every area as it was. The
// shader walks back through the drops from the newest to the oldest and undoes
// them one at a time, and carries the derivative along, so each edge is exactly
// one pixel soft however far it has been pulled.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';

const MAX = 72, KEEP = 38;

const FRAG = PRELUDE + `
uniform vec4 uD[${MAX}];   // x, y, radius squared, how long the water moved before the next drop
uniform vec4 uE[${MAX}];   // color 0..3 (0 = clear water), strength, freshness, seed of the water
uniform int uCount;
uniform float uAspect, uPx, uFlow, uComb, uWhirl, uDark;
uniform vec3 uPaper, uInkA, uInkB, uInkC;
vec3 inkOf(float k) { return k < 0.5 ? uPaper : k < 1.5 ? uInkA : k < 2.5 ? uInkB : uInkC; }
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0), q = p;
  mat2 J = mat2(1.0);
  float left = 1.0, wet = 0.0;
  vec3 col = vec3(0.0);
  for (int i = 0; i < uCount + uZero_; i++) {
    vec4 D = uD[i], E = uE[i];
    // the water, back in time to the moment this drop fell
    float w = D.w * uFlow, s = E.w;
    vec2 a = vec2(q.y * 5.1 + s, q.x * 4.3 + s * 1.7), b = vec2(q.y * 11.7 - s * 1.3, q.x * 9.1 + s * 0.8);
    vec2 v = sin(a) + 0.4 * sin(b), dv = cos(a) * vec2(5.1, 4.3) + 0.4 * cos(b) * vec2(11.7, 9.1);
    if (uComb > 0.0) { float cs = q.x * 24.0; v.y += uComb * sin(cs); dv.y += uComb * 24.0 * cos(cs); }
    J = mat2(1.0, -w * dv.y, -w * dv.x, 1.0) * J;
    q -= w * v;
    // a slow turn, faster in the middle
    float l = length(q), th = -w * uWhirl * exp(-l * 3.4), dth = -3.4 * th, co = cos(th), si = sin(th);
    mat2 R = mat2(co, si, -si, co);
    vec2 rq = R * q, n = q / max(l, 1e-4), pr = vec2(-rq.y, rq.x) * dth;
    J = (R + mat2(pr * n.x, pr * n.y)) * J;
    q = rq;
    // the drop
    vec2 u = q - D.xy;
    float d2 = max(dot(u, u), 1e-8), d = sqrt(d2), r = sqrt(D.z);
    vec2 e = u / d;
    float g = max(length(e * J) * uPx, 1e-6);
    float c = clamp(0.5 - (d - r) / g, 0.0, 1.0) * E.y;
    if (c > 0.0) {
      vec3 k = inkOf(E.x);
      float rim = E.x < 0.5 ? 0.0 : exp(-max(r - d, 0.0) / (g * 2.2)) * min(1.0, r / g * 0.2);   // ink gathers at its edge
      k = mix(k, uDark > 0.5 ? k * 1.5 : k * 0.72, rim * 0.6);
      k = mix(k, uDark > 0.5 ? mix(k, vec3(1.0), 0.35) * 1.35 : k * 0.8, E.z * step(0.5, E.x) * smoothstep(0.0, 1.0, d / max(r, 1e-4)));
      col += left * c * k; wet += left * c * step(0.5, E.x);
      left *= 1.0 - c;
      if (left < 0.004) break;
    }
    float t = sqrt(max(1.0 - D.z / d2, 0.0025));
    J = (mat2(t) + outerProduct(e, e) * (min(D.z / d2, 1.0) / t)) * J;
    q = D.xy + u * t;
  }
  fragColor = vec4(col + left * uPaper, 1.0 - wet);
}`;

// The sheet of paper under it all. Where blobs of ink nearly touch, the water between them gets squeezed into a
// bright hair. Only that hair closes, softly, and ink is never taken away.
const SHOW = PRELUDE + `
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uAspect, uDark, uHair;   // uHair: how far to look around, in pixels (0: leave everything as it is)
uniform vec3 uPaper;
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec4 me = texture(uSrc, vUv);
  vec3 col = me.rgb;
  if (uHair > 0.0 && me.a > 0.01) {
    float clear = me.a, n = 1.0; vec3 ink = vec3(0.0); float w = 1e-4;
    for (int i = 0; i < 20 + uZero_; i++) {
      float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 20.0) * uHair;
      vec4 t = textureLod(uSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel, 0.0);
      float k = 1.0 - t.a; clear += t.a; n += 1.0; ink += t.rgb * k * k; w += k * k;
    }
    col = mix(col, ink / w, (1.0 - smoothstep(0.20, 0.45, clear / n)) * smoothstep(0.0, 0.08, me.a));
  }
  float wet = 1.0 - me.a;
  // paper: soft fibers, and ink that sinks in a little unevenly
  float f1 = fbm(p * vec2(38.0, 210.0) + 3.0, 2), f2 = fbm(p * vec2(190.0, 44.0) + 9.0, 2), cloud = fbm(p * 2.6, 3);
  float fiber = (f1 + f2 - 1.0);
  col *= 1.0 + fiber * (uDark > 0.5 ? 0.05 : 0.07) + (cloud - 0.5) * (uDark > 0.5 ? 0.12 : 0.05);
  col = mix(col, uPaper, wet * clamp(0.05 + fiber * 0.22 + (cloud - 0.5) * 0.18, 0.0, 0.3));
  fragColor = vec4(max(col, 0.0), 1.0);
}`;

const palettes: Palette[] = [
  // paper, then three inks (low, middle, high notes)
  { id: 'sumi', name: 'Sumi', colors: ['#ece5d6', '#23262c', '#3b5566', '#a3402c'] },
  { id: 'ebru', name: 'Ebru', colors: ['#efe3cb', '#1f4a5a', '#b8452c', '#dca044'] },
  { id: 'night', name: 'Night water', colors: ['#080b14', '#2c4f9e', '#c06a8e', '#f0c896'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#06110f', '#1c6b5c', '#8cc9a6', '#efd9a0'], dark: true },
  { id: 'plum', name: 'Plum', colors: ['#f1e2dc', '#4a2440', '#b4577a', '#e59a72'] },
  { id: 'indigo', name: 'Indigo', colors: ['#e8e6df', '#1c2f5e', '#5479a8', '#a9bccb'] },
];

const roomAt = (i: number) => Math.max(0, Math.min(1, (MAX - 6 - i) / (MAX - 6 - KEEP)));

interface Drop { x: number; y: number; r2: number; goal: number; age: number; u: number; ink: number; gap: number; seed: number; fade: number }

class Marble implements ArtworkInstance {
  private p: Program; private pShow: Program; private sheet: Target | null = null; private hear = new Hear(0.3, 0.3); private pal = palettes[0];
  private drops: Drop[] = [];                 // newest first
  private last = new Float32Array(16).fill(-9);
  private t = 0; private lastAny = -9; private n = 0; private layout = -1;
  private D = new Float32Array(MAX * 4); private E = new Float32Array(MAX * 4);
  constructor(private ctx: ArtContext) { this.p = ctx.program('marble', FRAG); this.pShow = ctx.program('marble.show', SHOW); }
  resize(w: number, h: number) { if (this.sheet?.w === w && this.sheet.h === h) return; this.sheet?.dispose(); this.sheet = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT); }
  setPalette(p: Palette) { this.pal = p; }
  private rnd(k: number) { const s = Math.sin((this.n + 1) * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); }
  /** Where a pitch lets its ink fall, and how big the drop is. */
  private fall(layout: number, u: number, power: number, A: number, size: number) {
    this.n++;
    const wide = Math.max(A, 1), tall = Math.max(1 / A, 1), a = this.rnd(1) * 6.283, j = this.rnd(2);
    const across = (u - 0.5) * 0.86, up = (j - 0.5) * 0.86;
    let x = 0, y = 0, r = (0.052 + 0.04 * (1 - u)) * (0.6 + 0.6 * power);
    if (layout === 0) { x = Math.cos(a) * 0.014; y = Math.sin(a) * 0.014; r *= 1.3; }
    else if (layout === 1) { const k = Math.min(2, Math.floor(u * 3)); const c = [[-0.33, -0.1], [0.02, 0.17], [0.34, -0.13]][k]; x = (A >= 1 ? c[0] * A : c[1] * 0.9) + Math.cos(a) * 0.01; y = (A >= 1 ? c[1] : c[0]) + Math.sin(a) * 0.01; r *= 0.92; }
    else if (layout === 5) { const h = (u < 0.42 ? 3.6 : 0.46) + Math.sin(this.t * 0.11) * 0.5; x = Math.cos(h) * 0.17; y = Math.sin(h) * 0.17; r *= 1.25; }
    else if (layout === 3) { const h = this.t * 0.17; x = Math.sin(h) * 0.36 * A; y = Math.sin(h * 1.62 + 0.6) * 0.3; r *= 0.95; }
    else { x = (A >= 1 ? across : up) * (A >= 1 ? wide : A); y = (A >= 1 ? up : across) * (A >= 1 ? 1 : tall * A); r = (0.03 + 0.085 * Math.pow(1 - u, 1.4)) * (0.65 + 0.5 * power); }
    // in rings, clear water falls between the inks, as the masters do it
    const rings = layout === 0 || layout === 1 || layout === 3 || layout === 5, clear = rings ? this.n % 2 === 0 : this.n % 4 === 0;
    const goal = Math.pow(r * (0.55 + 0.9 * size) * (clear && rings ? 0.9 : 1), 2);
    return { x, y, r2: 0, goal, age: 0, u, ink: clear ? 0 : u < 0.34 ? 1 : u < 0.68 ? 2 : 3, gap: 0, seed: this.t * 0.21, fade: 1 } as Drop;
  }
  render(f: Frame, out: Target) {
    const P = f.params, layout = Math.round(P.layout ?? 0), size = P.size ?? 0.5, awake = 1 - (f.rest ?? 0), h = this.hear;
    h.update(f);
    const dt = Math.min(0.05, f.dt) * awake;
    if (layout !== this.layout) {
      // a sheet that is already covered, as if the music had been going for a while
      this.layout = layout; this.drops = []; this.last.fill(-9);
      for (let i = 0; i < 60; i++) { this.t += 0.34; const d = this.fall(layout, this.rnd(5), 0.3 + 0.6 * this.rnd(6), f.aspect, size); d.r2 = d.goal; d.age = 9; d.gap = 0.34; this.drops.unshift(d); }
      this.drops.forEach((d, i) => { d.fade = roomAt(i); });
    }
    this.t += dt;
    if (this.drops.length) this.drops[0].gap += dt;
    // a struck pitch lets one drop fall: only where it stands out from its neighbors, and never a rain of them
    if (awake > 0.5 && this.t - this.lastAny > 0.085) {
      let best = -1, bv = 0.34;
      for (let b = 0; b < 16; b++) {
        if (this.t - this.last[b] < 0.42) continue;
        let v = 0; for (let k = 0; k < 4; k++) v = Math.max(v, h.hit[b * 4 + k]);
        if (v > bv) { bv = v; best = b; }
      }
      if (best >= 0) {
        this.last[best] = this.lastAny = this.t;
        this.drops.unshift(this.fall(layout, (best + 0.5) / 16, Math.min(1, bv), f.aspect, size));
        if (this.drops.length > MAX) this.drops.length = MAX;
      }
    }
    const N = this.drops.length;
    for (let i = 0; i < N; i++) {
      const d = this.drops[i];
      d.age += dt;
      if (d.age < 2.2) d.goal += dt * h.at(d.u) * d.goal * 0.55;      // a held note keeps feeding its drop
      d.r2 += (d.goal - d.r2) * (1 - Math.exp(-dt * 4.2));
      // the oldest ink draws together as new notes arrive, a little with each one, and is gone before its place is needed.
      // So nothing vanishes at once, and nothing changes while it's quiet
      const room = roomAt(i);
      d.fade += (Math.min(d.fade, room) - d.fade) * (1 - Math.exp(-dt * 3));
      this.D.set([d.x, d.y, d.r2 * d.fade * d.fade * (3 - 2 * d.fade), d.gap], i * 4);
      this.E.set([d.ink, 1, Math.exp(-d.age * 1.6), d.seed], i * 4);
    }
    while (this.drops.length && this.drops[this.drops.length - 1].fade < 0.02) this.drops.pop();
    const c = this.pal.colors.map(lin), comb = layout === 4 ? 5 : 0, whirl = layout === 5 ? 60 : layout === 0 ? 1.6 : 0;
    this.p.use().v4('uD[0]', this.D).v4('uE[0]', this.E).i('uCount', this.drops.length).f('uAspect', f.aspect).f('uPx', 1 / out.h)
      .f('uFlow', 0.03 * (P.flow ?? 0.5) * f.motion).f('uComb', comb).f('uWhirl', whirl).f('uDark', this.pal.dark ? 1 : 0)
      .v3('uPaper', c[0]).v3('uInkA', c[1]).v3('uInkB', c[2]).v3('uInkC', c[3]);
    blit(this.ctx.gl, this.sheet!);
    // rings are made of fine lines, so those stay exactly as they are
    this.pShow.use().tex('uSrc', this.sheet!.tex).f('uTexel', 1 / out.w, 1 / out.h).f('uHair', layout === 2 || layout === 4 ? 4 * Math.max(0.7, out.h / 1000) : 0)
      .f('uAspect', f.aspect).f('uDark', this.pal.dark ? 1 : 0).v3('uPaper', c[0]);
    blit(this.ctx.gl, out);
  }
  dispose() { this.sheet?.dispose(); }
}

export const marble: ArtworkDef = {
  id: 'marble',
  name: 'Marbling',
  collection: 'Painterly',
  blurb: 'Ink floating on water, like marbled paper. Each struck note lets a drop fall, and it pushes everything around it outward.',
  palettes,
  roles: ['Paper', 'Low notes', 'Middle notes', 'High notes'],
  tint: 1,
  controls: [
    { id: 'layout', label: 'Pattern', hint: 'Where the ink falls', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => ['Rings', 'Three stones', 'Stones', 'Wandering', 'Combed', 'Whirl'][Math.round(v)] ?? '' },
    { id: 'size', label: 'Drop size', hint: 'How much ink each note lets fall', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'flow', label: 'Water', hint: 'How much the water pulls the ink along', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.045, bloom: 0.02, vignette: 0.14, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Marble(ctx),
  variants: [
    { name: 'Floating Ink', palette: 'sumi', params: { layout: 0, size: 0.45, flow: 0.5 } },
    { name: 'Stones', palette: 'ebru', params: { layout: 2, size: 0.6, flow: 0.35 } },
    { name: 'Combed', palette: 'plum', params: { layout: 4, size: 0.55, flow: 0.45 } },
    { name: 'Three Stones', palette: 'night', params: { layout: 1, size: 0.5, flow: 0.5 } },
    { name: 'Whirl', palette: 'jade', params: { layout: 5, size: 0.6, flow: 0.4 } },
    { name: 'Wandering', palette: 'indigo', params: { layout: 3, size: 0.5, flow: 0.55 } },
  ],
};
