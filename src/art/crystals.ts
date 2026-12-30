// Crystals: quartz points grown over a small planet (and into geodes, crowns and caves).
// Every crystal belongs to a pitch. A struck note sends light up through its crystals, root to tip,
// and they grow and settle, so the skyline around the edge is the spectrum.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail } from './lib/hear';
import { Mesh, SmoothTarget, lookAt, mul, perspective, setM4, type V3 } from './lib/solid';
import { DEPTH_FRAG, INST, QUARTZ_FRAG, QUARTZ_VERT, QuartzShapes, SHAPES, } from './lib/quartz';
import { Rng, clamp, lerp } from '../lib/rng';

const BANDS = 64;
const MAX = 3600;

const palettes: Palette[] = [
  // background, root, tip, light inside, light inside (treble), rim light
  { id: 'amethyst', name: 'Amethyst', colors: ['#130f1a', '#bfb0dc', '#5f2bb8', '#ffb070', '#ffc9b8', '#8fa8ff'], dark: true },
  { id: 'citrine', name: 'Smoky citrine', colors: ['#17110c', '#d8c4a4', '#c8791e', '#ffb648', '#ffe2a0', '#9fb4c8'], dark: true },
  { id: 'aura', name: 'Aqua aura', colors: ['#0c1419', '#c4dbe2', '#3aa0c8', '#ffc890', '#9ff0ff', '#c79cff'], dark: true },
  { id: 'rose', name: 'Rose quartz', colors: ['#1b1115', '#ecd2d0', '#e08a9a', '#ffb888', '#ffd0dc', '#a8b4e8'], dark: true },
  { id: 'tourmaline', name: 'Tourmaline', colors: ['#0e1512', '#5aa884', '#d8588c', '#ffc27a', '#ff9ab8', '#8fe0c8'], dark: true },
  { id: 'clear', name: 'Clear quartz', colors: ['#18130f', '#d9d2c8', '#d8dce0', '#ffb060', '#ffe0b0', '#a8c4e0'], dark: true },
];

const BACK = PRELUDE + `
uniform vec3 uBg, uSky, uGlow;
uniform float uAspect;
uniform vec2 uC;
void main() {
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / min(1.0, uAspect) - uC;
  float r = length(q);
  vec3 c = uBg * (0.55 + 0.5 * vUv.y) + uSky * 0.75 * exp(-r * r * 3.2);
  c *= 0.94 + 0.12 * fbm(q * 2.6 + 3.0, 3);
  fragColor = vec4(c, 1.0);
}`;

const CORE_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
uniform mat4 uVP; uniform mat3 uRot;
out vec3 vN; out vec3 vL;
void main() { vL = aP; vN = uRot * aP; gl_Position = uVP * vec4(vN * 0.985, 1.0); }`;
const CORE_FRAG = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vL;
out vec4 fragColor;
uniform sampler2D uBand;
uniform vec3 uRootCol, uGlowA, uGlowB;
uniform float uInner;
void main() {
  float x = 0.5 + asin(clamp(normalize(vL).y, -1.0, 1.0)) / 3.14159265;
  float s = textureLod(uBand, vec2(((1.0 - x) * 63.0 + 0.5) / 64.0, 0.5), 0.0).g;
  fragColor = vec4(uRootCol * 0.03 + mix(uGlowA, uGlowB, 1.0 - x) * s * uInner * 0.25, 1.0);
}`;

const FINAL = PRELUDE + `
uniform sampler2D uSrc;
void main() { fragColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;

/** Collects crystals into one instance buffer. */
class Bed {
  d = new Float32Array(MAX * INST);
  n = 0;
  add(root: V3, R: number, axis: V3, roll: number, len: number, pitch: number, shape: number, rank: number, up: V3, delay: number, lead: number, seed: number, reach: number, pale: number) {
    if (this.n >= MAX) return;
    this.d.set([...root, R, ...axis, roll, len, clamp(pitch), shape, rank, ...up, delay, lead, seed, reach, pale], this.n++ * INST);
  }
}
const unit = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Bass at the top of the globe, treble at the bottom; clusters of points with fine ones between them. */
function planet(rng: Rng): Bed {
  const b = new Bed(), G = Math.PI * (3 - Math.sqrt(5));
  const spot = (i: number, n: number, jit: number): V3 => {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * G;
    return unit([Math.cos(a) * r + rng.gauss() * jit, y + rng.gauss() * jit, Math.sin(a) * r + rng.gauss() * jit]);
  };
  const pitchOf = (p: V3) => 0.5 - Math.asin(clamp(p[1], -1, 1)) / Math.PI;
  const lean = (p: V3, c: V3, k: number): V3 => unit([p[0] + (p[0] - c[0]) * k + rng.gauss() * 0.09, p[1] + (p[1] - c[1]) * k + rng.gauss() * 0.09, p[2] + (p[2] - c[2]) * k + rng.gauss() * 0.09]);
  const N = 150;
  for (let i = 0; i < N; i++) {
    const c = spot(i, N, 0.05), x = pitchOf(c), big = lerp(1, 0.42, Math.pow(x, 0.8)) * rng.range(0.75, 1.2), delay = rng.next() * 0.08;
    const giant = rng.chance(0.16) ? 1.35 : 1;
    b.add(c, 0.08 * big * rng.range(0.85, 1.15), lean(c, c, 0), rng.next() * 6.28, 0.56 * big * giant, x, rng.int(0, SHAPES - 1), rng.next() * 0.25, c, delay, 1, rng.next(), 1, 0);
    const m = rng.int(5, 9);
    for (let k = 0; k < m; k++) {
      const s = 0.12 * big * rng.range(0.7, 1.5) , a = rng.next() * 6.28;
      const h = Math.abs(c[1]) < 0.9 ? [0, 1, 0] as V3 : [1, 0, 0] as V3;
      const t = unit([c[1] * h[2] - c[2] * h[1], c[2] * h[0] - c[0] * h[2], c[0] * h[1] - c[1] * h[0]]);
      const u: V3 = [c[1] * t[2] - c[2] * t[1], c[2] * t[0] - c[0] * t[2], c[0] * t[1] - c[1] * t[0]];
      const p = unit([c[0] + (t[0] * Math.cos(a) + u[0] * Math.sin(a)) * s, c[1] + (t[1] * Math.cos(a) + u[1] * Math.sin(a)) * s, c[2] + (t[2] * Math.cos(a) + u[2] * Math.sin(a)) * s]);
      const f = rng.range(0.35, 0.8);
      b.add(p, 0.055 * big * f * rng.range(0.8, 1.5), lean(p, c, rng.range(1.2, 3.2)), rng.next() * 6.28, 0.52 * big * f, pitchOf(p), rng.int(0, SHAPES - 1), 0.1 + rng.next() * 0.7, p, delay + 0.05 + rng.next() * 0.08, 0.75, rng.next(), 0.9, 0.2);
    }
  }
  const D = 2100;
  for (let i = 0; i < D; i++) {
    const p = spot(i, D, 0.02), x = pitchOf(p), f = lerp(1, 0.6, x) * rng.range(0.6, 1.3);
    b.add(p, 0.046 * f, lean(p, p, 0), rng.next() * 6.28, 0.17 * f, x, rng.int(0, SHAPES - 1), rng.next() * 0.9, p, rng.next() * 0.1, 0.45, rng.next(), 0.5, 0.6);
  }
  return b;
}

/** One tall point rising from a small cluster. */
function point(rng: Rng): Bed {
  const b = new Bed(), U: V3 = [0, 1, 0];
  b.add([0, -1, 0], 0.36, unit([0.03, 1, 0.02]), 0.35, 2.05, 0.3, 2, 0, U, 0, 1, 0.37, 0.12, 0);
  for (let i = 0; i < 46; i++) {
    const a = i * 2.39996 + rng.gauss() * 0.2, r = 0.34 + 0.05 * i ** 0.72 * rng.range(0.8, 1.15), s = Math.pow(1 - i / 46, 0.7) * rng.range(0.5, 1.1);
    const p: V3 = [Math.cos(a) * r, -1.02 - 0.12 * r * r, Math.sin(a) * r];
    b.add(p, 0.13 * s + 0.02, unit([Math.cos(a) * (0.25 + 0.5 * r) + rng.gauss() * 0.1, 1, Math.sin(a) * (0.25 + 0.5 * r) + rng.gauss() * 0.1]), rng.next() * 6.28, 0.85 * s + 0.08, clamp((i + rng.next()) / 46), rng.int(0, SHAPES - 1), i / 60, U, rng.next() * 0.08, 0.9, rng.next(), 0.8, 0.3);
  }
  return b;
}

class Crystals implements ArtworkInstance {
  private pD: Program; private pG: Program; private pB: Program; private pC: Program; private pF: Program;
  private shapes: QuartzShapes; private bed: Mesh; private core: Mesh;
  private n = 0; private form = -1;
  private rt: SmoothTarget | null = null;
  private hear = new Hear(0.4, 0.6);
  private trail: Trail;
  private soft1 = { spec: new Float32Array(BANDS), hit: new Float32Array(BANDS) };
  private soft = { spec: new Float32Array(BANDS), hit: new Float32Array(BANDS) } as Pick<Hear, 'spec' | 'hit'>;
  private band: WebGLTexture; private bd = new Float32Array(BANDS * 4);
  private g = new Float32Array(BANDS); private gv = new Float32Array(BANDS); private sp = new Float32Array(BANDS);
  private yaw = 0; private pal = palettes[0]; private w = 1; private h = 1;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pD = ctx.program('crystals.depth', DEPTH_FRAG, QUARTZ_VERT);
    this.pG = ctx.program('crystals.glass', QUARTZ_FRAG, QUARTZ_VERT);
    this.pB = ctx.program('crystals.back', BACK);
    this.pC = ctx.program('crystals.core', CORE_FRAG, CORE_VERT);
    this.pF = ctx.program('crystals.final', FINAL);
    this.shapes = new QuartzShapes(gl);
    this.bed = this.shapes.mesh(MAX);
    const v: number[] = [], S = 64, T = 40, at = (i: number, j: number) => { const a = (i / S) * 6.28318530718, t = (j / T) * Math.PI; v.push(Math.cos(a) * Math.sin(t), Math.cos(t), Math.sin(a) * Math.sin(t)); };
    for (let j = 0; j < T; j++) for (let i = 0; i < S; i++) { at(i, j); at(i + 1, j); at(i + 1, j + 1); at(i, j); at(i + 1, j + 1); at(i, j + 1); }
    this.core = new Mesh(gl, new Float32Array(v), [3]);
    this.trail = new Trail(gl, 256);
    this.band = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.band);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, BANDS, 1, 0, gl.RGBA, gl.FLOAT, this.bd);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h && this.rt) return;
    this.w = w; this.h = h;
    this.rt?.dispose();
    const k = this.ctx.tier >= 2 || this.ctx.preview ? 1 : 0.8, gl = this.ctx.gl;
    this.rt = new SmoothTarget(gl, Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), this.ctx.caps.floatRT, 4);
    // the glass looks through to the last picture, softly: it needs mipmaps
    gl.bindTexture(gl.TEXTURE_2D, this.rt.tex); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.rt.out.clear();
  }
  setPalette(p: Palette) { this.pal = p; }
  private listen(f: Frame) {
    const H = this.hear, dt = Math.min(0.05, f.realDt);
    H.update(f);
    // the front of the climbing light is soft: a fast but rounded attack
    const q = 1 - Math.exp(-dt / 0.05);
    for (let k = 0; k < BANDS; k++) {
      this.soft1.hit[k] += (H.hit[k] - this.soft1.hit[k]) * q; this.soft1.spec[k] += (H.spec[k] - this.soft1.spec[k]) * q;
      this.soft.hit[k] += (this.soft1.hit[k] - this.soft.hit[k]) * q; this.soft.spec[k] += (this.soft1.spec[k] - this.soft.spec[k]) * q;
    }
    this.trail.push(this.soft as Hear, f.realDt);
    for (let k = 0; k < BANDS; k++) {
      // each pitch grows on a spring: quick up, a small overshoot, a slow settle
      const want = Math.min(1, 0.75 * H.spec[k] + 0.45 * H.hit[k]), up = want > this.g[k], w = up ? 15 : 5.5, z = up ? 0.7 : 0.95;
      this.gv[k] += ((want - this.g[k]) * w * w - 2 * z * w * this.gv[k]) * dt;
      this.g[k] = clamp(this.g[k] + this.gv[k] * dt, -0.1, 1.25);
    }
    for (let k = 0; k < BANDS; k++) {
      let s = 0, q = 0;
      for (let j = -5; j <= 5; j++) { const i = k + j; if (i < 0 || i >= BANDS) continue; const w = Math.exp(-j * j / 9); s += w * (H.hit[i] + 0.12 * H.spec[i]); q += w; }
      this.sp[k] = s / q;
      this.bd[k * 4] = this.g[k]; this.bd[k * 4 + 1] = this.sp[k]; this.bd[k * 4 + 2] = H.spec[k]; this.bd[k * 4 + 3] = H.hit[k];
    }
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.band); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BANDS, 1, gl.RGBA, gl.FLOAT, this.bd);
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, rt = this.rt!, P = f.params, form = Math.round(P.form ?? 0);
    if (form !== this.form) { const b = [planet, point][form](new Rng(11)); this.n = b.n; this.bed.setInstances(b.d, b.n); this.form = form; }
    this.listen(f);
    this.yaw += f.dt * (0.05 + 0.06 * this.hear.energy) * f.motion;
    const c = this.pal.colors.map(lin);
    // camera
    const fov = 0.92, fit = Math.min(1, f.aspect * 1.02), zoom = lerp(0.72, 1.5, P.zoom ?? 0.5) * (f.orbit.zoom ?? 1);
    const dist = 2.0 / (Math.tan(fov / 2) * fit * zoom) + 0.35, eye: V3 = [0, 0, dist];
    const vp = mul(perspective(fov, f.aspect, 0.05, 30), lookAt(eye, [0, 0, 0]));
    const ya = this.yaw + f.orbit.yaw, ti = lerp(-0.2, 1.1, P.tilt ?? 0.4) + f.orbit.pitch, cy = Math.cos(ya), sy = Math.sin(ya), cx = Math.cos(ti), sx = Math.sin(ti);
    const rot = new Float32Array([cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
    const sky: V3 = [0, 1, 2].map((i) => c[0][i] * 1.6 + 0.035 * c[5][i] + 0.02 * c[2][i]) as V3;
    const warm: V3 = [0, 1, 2].map((i) => lerp([1, 0.965, 0.92][i], c[4][i], 0.12)) as V3;

    rt.begin(0, 0, 0, 1);
    gl.disable(gl.DEPTH_TEST);
    this.pB.use().f('uAspect', f.aspect).f('uC', 0, 0).v3('uBg', c[0]).v3('uSky', sky);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    const sharp = lerp(0.75, 2.3, P.sharp ?? 0.4);
    const place = (p: Program) => {
      setM4(gl, p.loc('uVP'), vp); gl.uniformMatrix3fv(p.loc('uRot'), false, rot);
      p.v3('uEye', eye).f('uHeight', lerp(0.45, 1.65, P.height ?? 0.5)).f('uReach', lerp(0.3, 1.5, P.reach ?? 0.5)).f('uCount', lerp(0.2, 1.05, P.count ?? 0.7)).f('uThick', lerp(0.6, 1.6, P.thick ?? 0.4))
        .f('uHide', form === 0 ? 0.97 : 0).f('uWrap', 0).f('uTravel', 0).f('uFlip', 0);
      return p;
    };
    this.pC.use().tex('uBand', this.band).v3('uRootCol', c[1]).v3('uGlowA', c[3]).v3('uGlowB', c[4]).f('uInner', lerp(0.2, 1.8, P.inner ?? 0.5));
    setM4(gl, this.pC.loc('uVP'), vp); gl.uniformMatrix3fv(this.pC.loc('uRot'), false, rot);
    if (form === 0) this.core.draw();
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.colorMask(false, false, false, false);
    place(this.shapes.bind(this.pD.use().tex('uBand', this.band), sharp)); this.bed.draw(this.n);
    gl.colorMask(true, true, true, true); gl.depthMask(false);
    const p = place(this.shapes.bind(this.pG.use().tex('uBand', this.band), sharp));
    p.tex('uTrail', this.trail.tex).tex('uPrev', rt.tex).f('uTrailHead', ...this.trail.head)
      .v3('uBg', c[0]).v3('uSky', sky).v3('uKeyCol', warm).v3('uRimCol', c[5]).v3('uRootCol', c[1]).v3('uTipCol', c[2]).v3('uGlowA', c[3]).v3('uGlowB', c[4]).v3('uHaze', sky)
      .f('uClear', P.clear ?? 0.5).f('uInner', lerp(0.2, 1.8, P.inner ?? 0.5)).f('uClimb', 0.6).f('uPx', 2 * Math.tan(fov / 2) / rt.h).f('uIrid', this.pal.id === 'aura' ? 0.75 : 0).f('uHazeK', 0).f('uCrowd', 2.2)
      .i('uBounce', this.ctx.preview || this.ctx.tier < 1 ? 2 : 3);
    this.bed.draw(this.n);
    rt.end();
    gl.bindTexture(gl.TEXTURE_2D, rt.tex); gl.generateMipmap(gl.TEXTURE_2D);
    this.pF.use().tex('uSrc', rt.tex);
    blit(gl, out);
  }
  dispose() {
    const gl = this.ctx.gl;
    this.rt?.dispose(); this.shapes.dispose(); this.bed.dispose(); this.core.dispose(); this.trail.dispose(); gl.deleteTexture(this.band);
  }
}

export const crystals: ArtworkDef = {
  id: 'crystals',
  name: 'Crystals',
  collection: 'Form',
  blurb: 'A small planet grown over with quartz. Every crystal has its own note: when it plays, light climbs through it and it grows, so the skyline is the music.',
  palettes,
  roles: ['Background', 'Root', 'Tip', 'Light (bass)', 'Light (treble)', 'Rim light'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'How the crystals have grown', min: 0, max: 5, step: 1, default: 0, hidden: true },
    { id: 'count', label: 'Crystals', hint: 'How many have grown', min: 0, max: 1, step: 0.01, default: 0.75 },
    { id: 'height', label: 'Height', hint: 'Short stubs to tall spires', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'sharp', label: 'Sharpness', hint: 'Blunt tips to long needles', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'clear', label: 'Clarity', hint: 'Cloudy mineral to clear glass', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'inner', label: 'Inner light', hint: 'How brightly a note glows inside its crystals', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'reach', label: 'Growth', hint: 'How far a crystal grows when its note plays', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'How close the camera is', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look from the side or onto the top', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
  ],
  finish: { grain: 0.03, bloom: 0.09, vignette: 0.2, lift: [0.003, 0.003, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Crystals(ctx),
  drift: 0.4,
  draggable: true,
  variants: [
    { name: 'Little Planet', params: { form: 0 }, palette: 'amethyst' },
    { name: 'Point', params: { form: 1, tilt: 0.25 }, palette: 'amethyst' },
  ],
};
