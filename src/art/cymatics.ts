// Cymatics — sound made visible on a plate of sand or a dish of water.
//
// Every stretch of the scale has its own figure, simple for low notes and
// intricate for high ones. The plate rings with all the notes that sound now,
// each as strongly as it is played, so the figure is a true mixture and turns
// into the next one as the notes change. Sand is thrown off wherever the plate
// moves and gathers along the lines that stay still; water shows the same
// figure as light focused by its waves.
//
// The grains live in a float texture (one position per texel), moved by a
// fragment pass. They are drawn as points into a height map that is then lit
// like real little dunes.

import { PRELUDE, PingPong, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { blendAdd, blendOff } from './lib/gfx';
import { Hear } from './lib/hear';
import { env } from '../audio/features';

const NOTES = 9; // figures, from the lowest notes to the highest

const FIELD = `
uniform float uW[${NOTES * 2}];    // how strongly each figure rings (second half: the right-hand twin)
uniform float uFine;               // how intricate the figures are
uniform int uPlate, uFold;
// value, slope x, slope y, curvature of the plate at p (radius 1)
vec4 field(vec2 p, float id, float t) {
  vec4 o = vec4(0.0);
  for (int j = 0; j < ${NOTES} + uZero_; j++) {
    float w = uW[j + (id > 0.5 ? ${NOTES} : 0)];
    if (w < 0.004) continue;
    float fj = float(j), k = (3.1 + fj * 2.35) * (0.55 + 0.75 * uFine) * (id > 0.5 ? 1.5 : 1.0), off = mod(fj, 2.0) * 0.5;
    vec4 s = vec4(0.0);
    for (int i = 0; i < uFold + uZero_; i++) {
      float a = (float(i) + off) * 3.14159265 / float(uFold);
      vec2 d = vec2(cos(a), sin(a)) * k;
      float ph = dot(d, p), c = cos(ph), n = sin(ph);
      s += vec4(c, -d * n, -k * k * c);
    }
    o += s * w * (mod(fj, 3.0) < 1.5 ? 1.0 : -1.0) * (t > 0.0 ? cos(t * (0.8 + fj * 0.23) + fj * 2.0) : 1.0);
  }
  return o * 1.7 / sqrt(float(uFold));
}
float plateSdf(vec2 p) {
  if (uPlate == 1) { vec2 d = abs(p) - vec2(0.86); return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.07; }
  if (uPlate == 2) { vec2 q = abs(p.yx); return max(dot(q, vec2(0.5, 0.8660254)), q.x) - 0.92; }
  return length(p) - 1.0;
}
`;

const SIM = PRELUDE + FIELD + `
uniform sampler2D uPos;
uniform float uAmp, uHop, uDt, uSeed, uInit;
void main() {
  ivec2 ci = ivec2(gl_FragCoord.xy);
  float id = uPlate == 3 ? float(ci.x % 2) : 0.0;
  vec4 s = texelFetch(uPos, ci, 0);
  vec2 p = s.xy;
  vec2 h = hash22(gl_FragCoord.xy * 1.37 + uSeed);
  if (uInit > 0.5) {
    float r = sqrt(h.x) * 0.95, t = h.y * 6.28318;
    fragColor = vec4(uPlate == 1 ? (h * 2.0 - 1.0) * 0.86 : vec2(cos(t), sin(t)) * r * (uPlate == 2 ? 0.92 : 1.0), id, h.x);
    return;
  }
  vec4 f = field(p, id, 0.0);
  float shake = min(abs(f.x), 1.3);
  // toward the nearest still line, as fast as the plate throws it, never past the line
  vec2 to = -f.x * f.yz / (dot(f.yz, f.yz) + 3.0);
  float l = length(to);
  p += to * min(1.0, 0.16 / max(l, 1e-4)) * (1.0 - exp(-uDt * uAmp * (3.0 + 5.0 * fract(s.w * 7.3))));
  p += (h - 0.5) * uAmp * (0.0035 + 0.022 * shake) * (1.0 + 2.2 * uHop) * sqrt(clamp(uDt * 60.0, 0.0, 3.0));
  float e = plateSdf(p) + 0.035;
  if (e > 0.0) p -= normalize(p + 1e-5) * (e + 0.03 * h.x);
  fragColor = vec4(p, id, s.w);
}`;

const GRAIN_V = `#version 300 es
precision highp float;
uniform sampler2D uPos;
uniform int uW;
uniform float uAspect, uScale, uPt;
uniform vec2 uSep;
out float vTone;
void main() {
  int i = gl_VertexID;
  vec4 s = texelFetch(uPos, ivec2(i % uW, i / uW), 0);
  vec2 w = vec2(uAspect * 0.5, 0.5) + (s.z > 0.5 ? uSep : -uSep) + s.xy * uScale;
  gl_Position = vec4(w.x / uAspect * 2.0 - 1.0, w.y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = uPt;
  vTone = fract(s.w * 91.7);
}`;
const GRAIN_F = PRELUDE.replace('in vec2 vUv;', 'in float vTone;') + `
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.1, d);
  fragColor = vec4(a, a * vTone, 0.0, 1.0);
}`;

const SHOW = PRELUDE + FIELD + `
uniform sampler2D uSand;
uniform float uAspect, uScale, uT, uAmp, uWater, uPx;
uniform vec2 uSep, uTexel;
uniform vec3 uBg, uMetal, uRim, uGrain;
void main() {
  vec2 c = vec2(vUv.x * uAspect, vUv.y) - vec2(uAspect * 0.5, 0.5);
  float id = 0.0;
  if (uPlate == 3) { id = dot(c, uSep) > 0.0 ? 1.0 : 0.0; c += id > 0.5 ? -uSep : uSep; }
  vec2 p = c / uScale;
  float sd = plateSdf(p), px = 1.2 * uPx / uScale;
  vec3 col = uBg * (1.0 + 0.6 * exp(-max(sd, 0.0) * 2.2));
  // the shadow it stands in
  col *= 1.0 - 0.55 * exp(-max(plateSdf(p + vec2(-0.03, 0.06)), 0.0) * 9.0);
  float in_ = smoothstep(px, -px, sd);
  if (in_ > 0.0) {
    vec4 f = field(p, id, uWater > 0.5 ? uT * 1.3 : 0.0);
    float r = length(p);
    vec3 s;
    if (uWater > 0.5) {
      // the skin of the water, lit by a window at the upper left and a ring lamp straight above
      vec2 g = f.yz * (0.085 + 0.05 * uAmp) / (0.6 + 0.6 * uFine);
      vec3 n = normalize(vec3(-g, 1.0)), v = normalize(vec3(-p * 0.35, 2.2));
      vec3 re = reflect(-v, n);
      float key = max(dot(n, normalize(vec3(-0.55, 0.65, 0.6))), 0.0);
      float win = smoothstep(0.9, 1.0, dot(re, normalize(vec3(-0.5, 0.62, 0.62))));
      float ring = exp(-pow((length(re.xy) - 0.42) * 15.0, 2.0)) * 0.5 + exp(-pow((length(re.xy) - 0.78) * 9.0, 2.0)) * 0.22;
      // where the surface cups like a lens it focuses light on the bottom of the dish
      float focus = smoothstep(0.35, 1.6, -f.w * 0.012 / (0.5 + 0.7 * uFine)) ;
      s = uMetal * (0.25 + 1.25 * key * key) + uRim * (0.16 * focus + 0.24 * ring + 0.1 * smoothstep(0.2, 1.4, f.x)) + mix(uRim, uGrain, 0.8) * (0.62 * win + 0.42 * ring);
      s *= 1.0 - 0.5 * smoothstep(0.7, 1.0, r);
    } else {
      // metal turned on a lathe: fine rings and two soft fans of light
      float a = atan(p.y, p.x), turned = vnoise(vec2(r * 260.0, 1.0)) * 0.6 + vnoise(vec2(r * 90.0, 5.0)) * 0.4;
      float fan = pow(0.5 + 0.5 * cos(2.0 * (a - 0.9)), 3.0);
      s = uMetal * (0.62 + 0.5 * fan * (0.4 + 0.6 * turned) + 0.14 * (turned - 0.5)) * (1.0 - 0.2 * r);
      // the parts that swing catch the light
      float swing = min(abs(f.x), 1.4);
      s += uRim * 0.085 * uAmp * swing * swing;
      // dunes: height from the grains, lit from the upper left, with a shadow on the metal
      vec2 q = vUv, o = uTexel;
      vec3 g = texture(uSand, q).rgb;
      float h0 = textureLod(uSand, q, 1.0).r, sh = textureLod(uSand, q + vec2(-3.0, 4.0) * o, 2.0).r;
      vec2 gr = vec2(textureLod(uSand, q + vec2(2.0, 0.0) * o, 1.0).r - textureLod(uSand, q - vec2(2.0, 0.0) * o, 1.0).r, textureLod(uSand, q + vec2(0.0, 2.0) * o, 1.0).r - textureLod(uSand, q - vec2(0.0, 2.0) * o, 1.0).r);
      s *= 1.0 - 0.6 * (1.0 - exp(-sh * 0.7));
      float cover = 1.0 - exp(-(g.r * 0.75 + h0 * 0.35)), tone = g.r > 0.01 ? g.g / g.r : 0.5;
      float lit = 0.72 + clamp(dot(gr, vec2(0.42, -0.5)), -0.34, 0.42);
      s = mix(s, uGrain * lit * (0.68 + 0.5 * tone), cover);
    }
    col = mix(col, s, in_);
  }
  // a rounded lip, brighter where it faces the lamp
  float lip = exp(-pow((sd - 0.004) / (0.011 + px), 2.0)), face = 0.45 + 0.55 * dot(normalize(p + 1e-5), vec2(-0.55, 0.83));
  col += uRim * lip * (0.12 + 0.75 * max(face, 0.0));
  fragColor = vec4(col, 1.0);
}`;

const palettes: Palette[] = [
  // background, plate, rim, sand
  { id: 'iron', name: 'Iron', colors: ['#09090a', '#1d1e22', '#8a857c', '#efe6d2'], dark: true },
  { id: 'brass', name: 'Brass', colors: ['#0b0907', '#3a2b18', '#c79a62', '#fff1d6'], dark: true },
  { id: 'indigo', name: 'Indigo', colors: ['#06070d', '#141c38', '#6a7bbd', '#dfe8ff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#050908', '#12281f', '#6fae98', '#e8fff4'], dark: true },
  { id: 'copper', name: 'Copper', colors: ['#0a0708', '#33181a', '#d0785a', '#ffd9b8'], dark: true },
  { id: 'deep', name: 'Deep water', colors: ['#04080c', '#06222e', '#1f8fa6', '#ffe9c4'], dark: true },
];

class Cymatics implements ArtworkInstance {
  private pSim: Program; private pGrain: Program; private pShow: Program;
  private pos!: PingPong;
  private side = 0;
  private sand: Target | null = null;
  private vao: WebGLVertexArrayObject;
  private pal = palettes[0];
  private hear = new Hear(0.35, 0.5);
  private w = new Float32Array(NOTES * 2);
  private amp = 0; private hop = 0; private kickPrev = 0; private init = true; private plate = -1; private t = 0;
  constructor(private ctx: ArtContext) {
    this.pSim = ctx.program('cymatics.sim', SIM);
    this.pGrain = ctx.program('cymatics.grain', GRAIN_F, GRAIN_V);
    this.pShow = ctx.program('cymatics.show', SHOW);
    this.vao = ctx.gl.createVertexArray()!;
  }
  resize(w: number, h: number) {
    const gl = this.ctx.gl;
    if (!this.sand || this.sand.w !== w || this.sand.h !== h) {
      this.sand?.dispose();
      this.sand = new Target(gl, w, h, this.ctx.caps.floatRT);
      gl.bindTexture(gl.TEXTURE_2D, this.sand.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    const side = this.ctx.preview ? 128 : [220, 280, 360, 420][this.ctx.tier] ?? 280;
    if (side === this.side) return;
    this.side = side;
    this.pos?.dispose();
    this.pos = new PingPong(gl, side, side, true, false, true);
    this.init = true;
  }
  setPalette(p: Palette) { this.pal = p; }
  /** How strongly the figure of each stretch of the scale rings, for the pitches lo..hi. */
  private ring(o: number, lo: number, hi: number, f: Frame) {
    const h = this.hear;
    let sum = 0;
    const raw: number[] = this.raw;
    for (let j = 0; j < NOTES; j++) {
      let v = 0;
      for (let i = 0; i < 7; i++) { const x = lo + (hi - lo) * ((j + i / 6) / NOTES); v = Math.max(v, h.at(x) + 0.7 * h.hitAt(x)); }
      raw[j] = Math.pow(v, 2.4); sum += raw[j];
    }
    // when it goes quiet the last figure stays where it is
    if (sum < 0.02 || (f.rest ?? 0) > 0.3) return;
    for (let j = 0; j < NOTES; j++) this.w[o + j] = env(this.w[o + j], raw[j] / sum, f.realDt, 0.16, 0.32);
  }
  private raw = new Array(NOTES).fill(0);
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, a = f.audio, lively = 0.4 + f.shared.lively * 1.2, awake = 1 - (f.rest ?? 0);
    this.hear.update(f);
    const plate = Math.max(0, Math.min(3, Math.round(f.params.plate ?? 0))), water = Math.round(f.params.water ?? 0);
    if (plate !== this.plate) { this.init = true; this.plate = plate; if (this.w.every((x) => x === 0)) { this.w[2] = 0.7; this.w[4] = 0.3; this.w[NOTES + 5] = 1; } }
    if (plate === 3) { this.ring(0, 0, 0.5, f); this.ring(NOTES, 0.42, 1, f); } else this.ring(0, 0.02, 0.92, f);
    const kick = a.kick > 0.35 && a.kick > this.kickPrev + 0.1;
    this.kickPrev = a.kick;
    this.amp = env(this.amp, Math.min(1.25, (0.35 + a.energyFast) * lively) * awake, f.realDt, 0.08, 0.5);
    this.hop = kick ? Math.min(1, this.hop + 0.7 * a.kick * lively) : this.hop * Math.exp(-f.realDt / 0.16);
    this.t += f.dt * (0.35 + 0.9 * this.amp) * f.motion;
    const fold = Math.max(2, Math.min(7, Math.round(f.params.fold ?? 4)));
    const field = (p: Program) => p.fv('uW', this.w).f('uFine', f.params.range ?? 0.5).i('uPlate', plate).i('uFold', fold);
    const portrait = f.aspect < 1.15, zoom = 0.7 + 0.6 * (f.params.zoom ?? 0.5);
    const scale = (plate === 3 ? (portrait ? Math.min(0.225, f.aspect * 0.42) : Math.min(0.33, f.aspect * 0.21)) : Math.min(0.415, f.aspect * 0.44)) * zoom;
    const sep: [number, number] = plate === 3 ? (portrait ? [0, scale * 1.12] : [scale * 1.14, 0]) : [0, 0];
    if (!water) {
      const dt = Math.min(f.dt, 0.05) * f.motion;
      for (let s = 0; s < 2; s++) {
        field(this.pSim.use().tex('uPos', this.pos.read.tex)).f('uAmp', this.amp).f('uHop', this.hop).f('uDt', dt * 0.5).f('uSeed', (f.time * 97 + s * 31) % 811).f('uInit', this.init ? 1 : 0);
        blit(gl, this.pos.write); this.pos.swap(); this.init = false;
      }
      this.sand!.clear();
      blendAdd(gl);
      this.pGrain.use().tex('uPos', this.pos.read.tex).i('uW', this.side).f('uAspect', f.aspect).f('uScale', scale).f('uSep', ...sep).f('uPt', Math.max(1.5, out.h / 460 * (0.75 + 0.5 * (f.params.grain ?? 0.5))));
      gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, this.side * this.side); gl.bindVertexArray(null);
      blendOff(gl);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sand!.tex); gl.generateMipmap(gl.TEXTURE_2D);
    }
    const c = this.pal.colors.map(lin);
    field(this.pShow.use().tex('uSand', this.sand!.tex)).f('uAspect', f.aspect).f('uScale', scale).f('uSep', ...sep).f('uT', this.t).f('uAmp', this.amp).f('uWater', water)
      .f('uPx', 1 / out.h).f('uTexel', 1 / out.w, 1 / out.h).v3('uBg', c[0]).v3('uMetal', c[1]).v3('uRim', c[2]).v3('uGrain', c[3]);
    blit(gl, out);
  }
  dispose() { this.pos?.dispose(); this.sand?.dispose(); this.ctx.gl.deleteVertexArray(this.vao); }
}

export const cymatics: ArtworkDef = {
  id: 'cymatics',
  name: 'Cymatics',
  collection: 'Flow',
  blurb: 'Sand on a ringing plate, or water in a dish. Every note has its own figure, and the sand runs to the still lines of whatever is playing now.',
  palettes,
  roles: ['Background', 'Plate', 'Rim', 'Sand'],
  tint: 3,
  controls: [
    { id: 'plate', label: 'Plate', hint: 'The shape of the plate', min: 0, max: 3, step: 1, default: 0, hidden: true, format: (v) => ['Round', 'Square', 'Hexagon', 'Twin'][Math.round(v)] ?? '' },
    { id: 'water', label: 'Filling', hint: 'Sand on metal, or a dish of water', min: 0, max: 1, step: 1, default: 0, hidden: true, format: (v) => (Math.round(v) ? 'Water' : 'Sand') },
    { id: 'range', label: 'Intricacy', hint: 'From a few broad lines to fine lace', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'fold', label: 'Symmetry', hint: 'How many times the figure repeats around the middle', min: 2, max: 7, step: 1, default: 4, format: (v) => String(Math.round(v) * 2) },
    { id: 'grain', label: 'Grain', hint: 'Size of the sand', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => Math.round(p.water ?? 0) === 0 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further from the plate', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.05, bloom: 0.05, vignette: 0.24, lift: [0.003, 0.003, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 0.97 },
  ambientFps: 30,
  create: (ctx) => new Cymatics(ctx),
  variants: [
    { name: 'Iron disc', params: { plate: 0, water: 0, fold: 4, range: 0.5 }, palette: 'iron' },
    { name: 'Water dish', params: { plate: 0, water: 1, fold: 6, range: 0.75 }, palette: 'deep' },
    { name: 'Square plate', params: { plate: 1, water: 0, fold: 2, range: 0.75 }, palette: 'brass' },
    { name: 'Twin plates', params: { plate: 3, water: 0, fold: 5, range: 0.4 }, palette: 'indigo' },
    { name: 'Hexagon', params: { plate: 2, water: 0, fold: 3, range: 0.7 }, palette: 'jade' },
    { name: 'Star pool', params: { plate: 0, water: 1, fold: 5, range: 0.8 }, palette: 'copper' },
  ],
};
