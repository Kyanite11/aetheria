// Scope — the figure an oscilloscope draws when music steers its beam. The
// beam runs one closed path; every pitch adds its own small circle to it, as
// strongly as it sounds. Low notes shape the whole figure, high notes add fine
// petals, and silence leaves a plain ring.
//
// The glow of the phosphor is real history: each older figure is worked out
// again from what the music was at that moment, a little wider and dimmer, so
// the trail is as sharp as the beam and never smears.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Echo } from './lib/echo';
import { WIRE_FRAG, Wires, turn, wireVert } from './lib/orbwires';

const palettes: Palette[] = [
  // background, beam, afterglow
  { id: 'amber', name: 'Amber', colors: ['#0d0a08', '#ffc37e', '#e0503f'], dark: true },
  { id: 'phosphor', name: 'Phosphor', colors: ['#060b08', '#b4ffc8', '#1f9f8c'], dark: true },
  { id: 'ice', name: 'Ice', colors: ['#06080d', '#dcecff', '#5a72e0'], dark: true },
  { id: 'rose', name: 'Rose gold', colors: ['#0c0809', '#ffdcc6', '#c95f86'], dark: true },
  { id: 'violet', name: 'Violet', colors: ['#0a0812', '#f0dcff', '#7a4fd0'], dark: true },
  { id: 'gold', name: 'Gold', colors: ['#0b0a07', '#fff0c0', '#a8782c'], dark: true },
];

const CURVE = `
uniform int uForm;
uniform float uFold, uSwing, uSpan, uRest;
uniform vec3 uBeam, uTail;
#define TAU 6.2831853
float past(float c) { return uCount < 1.5 ? 0.0 : c / (uCount - 1.0); }
// the loudness of voice i of 7, low to high
float voice(int i, float ago) {
  float p = 0.05 + 0.125 * float(i);
  vec2 a = trail(p - 0.035, ago), b = trail(p, ago), c = trail(p + 0.035, ago), d = trail(p + 0.07, ago);
  vec2 v = max(max(a, b), max(c, d));
  return (v.x * v.x * 0.9 + v.y * 0.35) * uSwing;
}
vec2 cis(float a) { return vec2(cos(a), sin(a)); }
vec3 curve(float c, float u) {
  float age = past(c), ago = age * uSpan, T = uTime - ago * 0.6, a = u * TAU;
  if (uForm == 0) {
    // rosette: every voice turns a whole number of folds faster than the last, so the figure always closes
    vec2 z = 0.62 * cis(a + T * 0.05);
    for (int i = 0; i < 7 + uZero_; i++) {
      float n = float(i / 2 + 1), s = i % 2 == 0 ? -1.0 : 1.0;
      float k = 1.0 + s * n * uFold;
      z += (0.06 / (1.0 + float(i)) + 0.5 * voice(i, ago) / (1.0 + 0.32 * float(i) + 0.045 * float(i * i))) * cis(k * a + s * T * (0.16 + 0.05 * float(i)) + float(i));
    }
    return vec3(z * (0.72 + 0.34 * age), 0.0);
  }
  if (uForm == 1) {
    // Lissajous: two swings at right angles, the loudest voices bending them
    float A = uFold, B = uFold - 1.0;
    vec2 z = vec2(sin(A * a + T * 0.22), sin(B * a)) * vec2(1.0, 0.74);
    for (int i = 0; i < 7 + uZero_; i++) {
      float n = float(i + 2), v = 0.3 * voice(i, ago) / (1.0 + 0.3 * float(i));
      z += v * vec2(sin((A + n) * a + T * 0.3 + float(i)), sin((B + n) * a - T * 0.26 + float(i) * 2.0));
    }
    return vec3(z * (0.8 + 0.12 * age), 0.0);
  }
  if (uForm == 2) {
    // sweep: the beam runs left to right, older sweeps stand behind it
    float x = u * 2.0 - 1.0, w = pow(max(cos(x * 1.5708), 0.0), 1.5), y = 0.0;
    for (int i = 0; i < 7 + uZero_; i++) y += (0.012 + 0.42 * voice(i, ago)) / (1.0 + 0.4 * float(i)) * sin(x * (2.2 + 2.5 * float(i)) * 1.5708 * 1.3 - T * (0.7 + 0.35 * float(i)) + float(i) * 1.7);
    float z = 1.0 / (1.0 + age * 1.5);
    return vec3(x * 1.35 * z * (0.75 + 0.25 * uFold / 5.0), y * w * z + (1.0 - z) * 0.95 - 0.34, 0.0);
  }
  if (uForm == 3) {
    // harmonograph: one long line, swinging out from the middle; its length is the last few seconds
    float turns = 34.0, th = u * turns * TAU, back = (1.0 - u) * uSpan;
    vec2 z = 0.75 * cis(th * (1.0 + 0.004 * uFold));
    for (int i = 0; i < 4 + uZero_; i++) {
      float s = i % 2 == 0 ? -1.0 : 1.0, n = float(i / 2 + 1);
      z += (0.12 / float(i + 1) + 0.52 * voice(i + 1, back) / (1.0 + 0.4 * float(i))) * cis((1.0 + s * n * uFold + 0.0016 * s) * th + s * uTime * 0.09 + float(i));
    }
    return vec3(z * (0.12 + 0.72 * u), 0.0);
  }
  // halo: a ring whose edge carries the wave, older rings drift outward like smoke rings
  float r = 0.5, h = 0.0, mirror = abs(u * 2.0 - 1.0) * 3.14159265;
  for (int i = 0; i < 7 + uZero_; i++) h += (0.01 + 0.28 * voice(i, ago)) / (1.0 + 0.3 * float(i)) * cos(mirror * (float(i) + 1.0) * uFold * 0.5 * 2.0 + T * (i % 2 == 0 ? 0.4 : -0.4) * 0.0 + float(i) * 0.9);
  return vec3(vec2(sin(a), cos(a)) * (r + h * (0.6 + 0.4 * age) + 0.42 * age), 0.0);
}
vec4 ink(float c, float u, vec3 p, float z) {
  float age = past(c), light = pow(1.0 - age, 1.7);
  if (uForm == 3) { float e = smoothstep(0.0, 0.03, u) * smoothstep(1.0, 0.985, u); return vec4(mix(uTail, uBeam, smoothstep(0.15, 1.0, u)) * (0.16 + 0.5 * u * u) * e, 0.85); }
  float ends = uForm == 2 ? smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u) : 1.0;
  float first = c < 0.5 ? 1.0 : 0.34;
  return vec4(mix(uBeam, uTail, smoothstep(0.0, 0.5, age)) * light * first * ends, c < 0.5 ? 1.5 : 0.8);
}
`;

const SHOW = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg;
uniform float uHaze;
void main() {
  vec3 l = texture(uSrc, vUv).rgb;
  vec3 h = textureLod(uSrc, vUv, 4.0).rgb * 0.4 + textureLod(uSrc, vUv, 5.5).rgb * 0.7 + textureLod(uSrc, vUv, 7.0).rgb * 0.6;
  // crossing beams grow brighter but keep their color
  l = l / (1.0 + 0.28 * max(l.r, max(l.g, l.b)));
  fragColor = vec4(uBg + l + h * uHaze, 1.0);
}`;

class Scope implements ArtworkInstance {
  private pBeam: Program; private pShow: Program;
  private wires: Wires;
  private hear = new Hear(0.45, 0.45);
  private echo: Echo;
  private sheet: Target | null = null;
  private pal = palettes[0];
  private t = 20;
  private m = turn(0, 0);
  constructor(private ctx: ArtContext) {
    this.pBeam = ctx.program('scope.beam', WIRE_FRAG, wireVert(CURVE)); this.pShow = ctx.program('scope.show', SHOW);
    this.wires = new Wires(ctx.gl); this.echo = new Echo(ctx.gl, 400, 2, 0.06);
  }
  resize(w: number, h: number) {
    if (this.sheet && this.sheet.w === w && this.sheet.h === h) return;
    const gl = this.ctx.gl;
    this.sheet?.dispose(); this.sheet = new Target(gl, w, h, this.ctx.caps.floatRT);
    gl.bindTexture(gl.TEXTURE_2D, this.sheet.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, A = f.aspect, form = Math.round(P.form ?? 0), trail = P.trail ?? 0.5;
    this.hear.update(f); this.echo.push(this.hear, f);
    this.t += f.dt * (0.6 + 0.8 * this.hear.energy) * f.motion;
    const c = this.pal.colors.map(lin), pv = this.ctx.preview;
    const count = form === 3 ? 1 : Math.round((pv ? 0.6 : 1) * (6 + 34 * trail)), seg = form === 3 ? (pv ? 2400 : 7000) : pv ? 420 : 900;
    this.sheet!.clear(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const size = Math.min(0.42, A * 0.43) * (0.7 + 0.6 * (P.zoom ?? 0.5));
    turn(f.orbit.yaw, f.orbit.pitch, this.m);
    const p = this.echo.bind(this.pBeam.use()).f('uAspect', A).f('uPx', 1 / out.h).f('uSize', size * (form === 2 && A > 1 ? 1.22 : 1)).f('uWidth', (0.5 + 0.9 * (P.weight ?? 0.4)) * Math.max(out.h / 1000, 0.6)).f('uHalo', 6)
      .f('uTime', this.t).f('uAdd', form === 3 ? 0.8 : 1).f('uGlow', 0.16).f('uCentre', A / 2, 0.5).i('uForm', form).f('uFold', Math.round(P.fold ?? 5)).f('uSwing', (0.35 + 1.3 * (P.swing ?? 0.5)) * (0.5 + f.shared.lively)).f('uSpan', form === 3 ? 2 + 4 * trail : 0.5 + 2 * trail)
      .v3('uBeam', c[1]).v3('uTail', c[2]);
    gl.uniformMatrix3fv(p.loc('uTurn'), false, this.m);
    this.wires.draw(p, seg, count);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sheet!.tex); gl.generateMipmap(gl.TEXTURE_2D);
    this.pShow.use().tex('uSrc', this.sheet!.tex).v3('uBg', c[0]).f('uHaze', 0.42);
    blit(gl, out);
  }
  dispose() { this.sheet?.dispose(); this.echo.dispose(); this.wires.dispose(); }
}

export const scope: ArtworkDef = {
  id: 'scope',
  name: 'Scope',
  collection: 'Line',
  blurb: 'The figure an oscilloscope draws when music steers its beam. Low notes shape the whole loop, high notes add fine petals, and silence leaves a plain ring.',
  palettes,
  roles: ['Background', 'Beam', 'Afterglow'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Figure', hint: 'The path the beam runs', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => ['Rosette', 'Lissajous', 'Sweep', 'Harmonograph', 'Halo'][Math.round(v)] ?? '' },
    { id: 'fold', label: 'Petals', hint: 'How many times the figure repeats on its way around', min: 2, max: 9, step: 1, default: 5, format: (v) => String(Math.round(v)) },
    { id: 'swing', label: 'Swing', hint: 'How far the notes push the beam', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'trail', label: 'Afterglow', hint: 'How long the phosphor remembers', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Line weight', hint: 'Thickness of the beam', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further away', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.08, vignette: 0.2, lift: [0.004, 0.003, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Scope(ctx),
  draggable: true,
  variants: [
    { name: 'Amber', palette: 'amber', params: { form: 0, fold: 5 } },
    { name: 'Lissajous', palette: 'ice', params: { form: 1, fold: 3, trail: 0.4 } },
    { name: 'Harmonograph', palette: 'rose', params: { form: 3, fold: 3, trail: 0.4, weight: 0.25 } },
    { name: 'Sweep', palette: 'phosphor', params: { form: 2, fold: 5, trail: 0.7 } },
    { name: 'Halo', palette: 'violet', params: { form: 4, fold: 3, trail: 0.8 } },
    { name: 'Trefoil', palette: 'gold', params: { form: 0, fold: 3, trail: 0.85, weight: 0.2, swing: 0.6 } },
  ],
};
