// Contours — a map drawn in fine lines, of a land made by the music. Every
// pitch has its own hill. While a note sounds its hill stands; when it is
// struck, a ring leaves the hill and travels over the land, and all the lines
// bend and light up as it passes.
//
// The land is worked out once a frame into a small height map and read back
// through a cubic spline, so the slope is known exactly at every pixel: each
// line has the same width everywhere, and where the land is too steep to draw
// every line they melt into an even tone instead of shimmering.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, TRAIL_GLSL } from './lib/hear';
import { Echo } from './lib/echo';
import { env } from '../audio/features';
import { Mesh, SmoothTarget, lookAt, mul, orbitEye, perspective } from './lib/solid';

const HILLS = 18;

const LAND = PRELUDE + TRAIL_GLSL + `
uniform vec4 uRect;               // center and half size of the piece of land, in frame heights
uniform vec4 uHill[${HILLS}];     // x, y, pitch, size
uniform float uUp[${HILLS}];      // how high each hill stands now
uniform float uT, uRise, uRing, uWild;
// noise on a cubic B-spline: plain noise has creases along its grid, and every contour line turned a corner there
float roundNoise(vec2 p) {
  vec2 i = floor(p), f = p - i, g = 1.0 - f;
  vec4 X = vec4(g.x * g.x * g.x, 4.0 - 6.0 * f.x * f.x + 3.0 * f.x * f.x * f.x, 4.0 - 6.0 * g.x * g.x + 3.0 * g.x * g.x * g.x, f.x * f.x * f.x) / 6.0;
  vec4 Y = vec4(g.y * g.y * g.y, 4.0 - 6.0 * f.y * f.y + 3.0 * f.y * f.y * f.y, 4.0 - 6.0 * g.y * g.y + 3.0 * g.y * g.y * g.y, f.y * f.y * f.y) / 6.0;
  float s = 0.0;
  for (int k = 0; k < 16 + uZero_; k++) { ivec2 o = ivec2(k & 3, k >> 2); s += hash12(i + vec2(o) - 1.0) * X[o.x] * Y[o.y]; }
  return 0.5 + (s - 0.5) * 1.7;
}
float hillsides(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3 + uZero_; i++) { s += a * roundNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.13; a *= 0.5; }
  return s;
}
void main() {
  vec2 p = uRect.xy + (vUv * 2.0 - 1.0) * uRect.zw;
  float h = (hillsides(p * 1.25 + vec2(uT * 0.012, -uT * 0.008)) - 0.44) * 0.62 * uWild, lit = 0.0;
  for (int i = 0; i < ${HILLS} + uZero_; i++) {
    vec4 H = uHill[i];
    vec2 q = p - H.xy;
    float d = length(q), ago = d * 1.75;
    float now = uUp[i];
    // a wide, round average over time: a sudden note would otherwise put a corner in every line it crosses
    float a = 0.0, b = 0.0;
    for (int j = 0; j < 7 + uZero_; j++) {
      float o = float(j) - 3.0, k = exp(-o * o * 0.28) / 3.31;
      a += k * trailRound(H.z, max(ago + o * 0.055, 0.0)).y; b += k * trailRound(H.z, ago + 0.29 + o * 0.06).y;
    }
    float far = exp(-d * 2.6) * smoothstep(0.0, 0.09, d);
    h += uRise * now * exp(-d * d / (H.w * H.w)) + uRing * (a - 0.7 * b) * far;
    lit += now * exp(-d * d / (H.w * H.w * 1.6)) * 0.55 + a * far * 1.1;
  }
  fragColor = vec4(h, lit, 0.0, 1.0);
}`;

const DRAW = `
uniform sampler2D uLand;
uniform vec4 uRect;
uniform vec2 uTexel;
uniform vec3 uPaper, uLow, uHigh, uMajor;
uniform float uSpacing, uWidth, uShade, uFog;
// cubic B-spline: value and light, smooth to the second derivative
vec2 land(vec2 w) {
  vec2 uv = ((w - uRect.xy) / uRect.zw * 0.5 + 0.5) / uTexel - 0.5, i = floor(uv), f = uv - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f * f - 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = (i - 0.5 + w1 / g0) * uTexel, b = (i + 1.5 + w3 / g1) * uTexel;
  return (textureLod(uLand, a, 0.0).rg * g0.x + textureLod(uLand, vec2(b.x, a.y), 0.0).rg * g1.x) * g0.y
       + (textureLod(uLand, vec2(a.x, b.y), 0.0).rg * g0.x + textureLod(uLand, b, 0.0).rg * g1.x) * g1.y;
}
// x = coverage of a line every 1 unit of s, thinner than ideal ones fading to their average tone
float lines(float s, float slope, float width) {
  float k = max(slope, 0.003), d = abs(fract(s + 0.5) - 0.5) / k;
  float l = smoothstep(width + 0.75, width - 0.75, d) * min(1.0, width / 0.6 + 0.3);
  l *= smoothstep(0.0012, 0.006, slope);   // on level ground a line would spread into a blot
  return mix(l, min(1.0, 2.0 * width * k), smoothstep(0.22, 0.48, k));
}
vec3 map(vec2 w, vec2 dx, vec2 dy, float far) {
  float e = max(uTexel.x * uRect.z, 0.0015);
  vec2 c = land(w);
  vec2 g = vec2(land(w + vec2(e, 0.0)).x - land(w - vec2(e, 0.0)).x, land(w + vec2(0.0, e)).x - land(w - vec2(0.0, e)).x) / (2.0 * e);
  float h = c.x, lit = clamp(c.y, 0.0, 1.4), s = h / uSpacing;
  float slope = length(vec2(dot(g, dx), dot(g, dy))) / uSpacing;
  vec3 ink = mix(uLow, uHigh, smoothstep(-0.2, 0.42, h));
  // a wash of color by height, and the light of a low sun on the slopes
  vec3 col = mix(uPaper, ink, 0.025 + 0.05 * smoothstep(-0.25, 0.5, h) + 0.11 * min(lit, 1.0));
  float q = e * 7.0; // the shading looks at a wider stretch, so it stays silky
  vec2 G = vec2(land(w + vec2(q, 0.0)).x - land(w - vec2(q, 0.0)).x, land(w + vec2(0.0, q)).x - land(w - vec2(0.0, q)).x) / (2.0 * q);
  float sun = dot(normalize(vec3(-G * 1.1, 1.0)), normalize(vec3(-0.6, 0.62, 0.62))) - 0.62;
  col *= 1.0 + uShade * clamp(sun * 1.35, -0.42, 0.42);
  float fine = lines(s, slope, uWidth), major = lines(s / 5.0, slope / 5.0, uWidth * 1.75);
  vec3 hot = mix(ink, uMajor, min(1.0, lit * 0.95));
  col = mix(col, hot, fine * (0.42 + 0.55 * min(lit, 1.0)));
  col = mix(col, mix(uMajor, hot, 0.3), major * (0.6 + 0.4 * min(lit, 1.0)));
  return mix(col, uPaper, far);
}
`;
const FLAT = PRELUDE + DRAW + `
uniform vec2 uView;
void main() {
  vec2 w = (vUv * 2.0 - 1.0) * uView;
  fragColor = vec4(map(w, dFdx(w), dFdy(w), 0.0), 1.0);
}`;
const TILT_V = `#version 300 es
precision highp float;
layout(location=0) in vec2 aP;
uniform mat4 uCam;
uniform vec4 uRect;
uniform sampler2D uLand;
uniform float uLift;
out vec2 vW;
out float vFar;
void main() {
  vW = uRect.xy + aP * uRect.zw;
  float h = textureLod(uLand, aP * 0.5 + 0.5, 0.0).r;
  gl_Position = uCam * vec4(vW.x, h * uLift, -vW.y, 1.0);
  vec2 e = abs(aP);
  vFar = max(smoothstep(0.62, 0.97, length(aP)), smoothstep(0.85, 0.99, max(e.x, e.y)));
}`;
const TILT_F = PRELUDE.replace('in vec2 vUv;', 'in vec2 vW;\nin float vFar;') + DRAW + `
void main() { fragColor = vec4(map(vW, dFdx(vW), dFdy(vW), vFar), 1.0); }`;
const COPY = PRELUDE + `uniform sampler2D uSrc; void main() { fragColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;

const palettes: Palette[] = [
  // paper, low ink, high ink, index line
  { id: 'night', name: 'Night survey', colors: ['#0b0c0e', '#4f7fa8', '#e6c48a', '#f2ede2'], dark: true },
  { id: 'paper', name: 'Field map', colors: ['#efe8da', '#8a6a4a', '#3d5a6c', '#2a2622'] },
  { id: 'ember', name: 'Ember', colors: ['#0d0807', '#a23b2a', '#ffcf8a', '#ffe9cc'], dark: true },
  { id: 'mint', name: 'Mint', colors: ['#06100e', '#2c7a6a', '#c9ffe9', '#e9fff8'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#0c0a14', '#5c55b8', '#ff9f7a', '#ffe6d2'], dark: true },
  { id: 'chart', name: 'Sea chart', colors: ['#dfe6e2', '#4d8794', '#c2683f', '#1f3a45'] },
];

class Contours implements ArtworkInstance {
  private pLand: Program; private pFlat: Program; private pTilt: Program; private pCopy: Program;
  private hear = new Hear(0.4, 0.4);
  private echo: Echo;
  private land: Target;
  private grid: Mesh;
  private solid: SmoothTarget | null = null;
  private pal = palettes[0];
  private hills = new Float32Array(HILLS * 4);
  private up = new Float32Array(HILLS);
  private t = 0;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pLand = ctx.program('contours.land', LAND); this.pFlat = ctx.program('contours.flat', FLAT);
    this.pTilt = ctx.program('contours.tilt', TILT_F, TILT_V); this.pCopy = ctx.program('contours.copy', COPY);
    this.echo = new Echo(gl, 256, 2, 0.05);
    const f32 = !!gl.getExtension('OES_texture_float_linear');
    this.land = ctx.preview ? new Target(gl, 200, 125, true, true, gl.CLAMP_TO_EDGE, f32) : new Target(gl, 480, 300, true, true, gl.CLAMP_TO_EDGE, f32);
    const nx = ctx.preview ? 120 : 280, ny = ctx.preview ? 80 : 190, v = new Float32Array((nx + 1) * (ny + 1) * 2), ix = new Uint32Array(nx * ny * 6);
    let o = 0;
    for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) { v[o++] = x / nx * 2 - 1; v[o++] = y / ny * 2 - 1; }
    o = 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const a = y * (nx + 1) + x, b = a + nx + 1; ix.set([a, a + 1, b, b, a + 1, b + 1], o); o += 6; }
    this.grid = new Mesh(gl, v, [2], ix);
  }
  resize(w: number, h: number) { if (this.solid && (this.solid.w !== w || this.solid.h !== h)) { this.solid.dispose(); this.solid = null; } }
  setPalette(p: Palette) { this.pal = p; }
  /** Where each pitch has its hill. */
  private place(layout: number, A: number) {
    for (let i = 0; i < HILLS; i++) {
      const u = (i + 0.5) / HILLS, t = this.t;
      let x = 0, y = 0, s = 0.15 - 0.045 * u;
      if (layout === 1) { const a = -Math.PI / 2 - u * Math.PI * 2, r = 0.33 * Math.min(1, A * 1.1); x = Math.cos(a) * r * (A > 1 ? 1.25 : 1); y = Math.sin(a) * r; s = 0.115 - 0.03 * u; }
      else if (layout === 2) { const a = i * 2.39996 + 0.4, r = Math.sqrt((i + 0.35) / HILLS); x = Math.cos(a) * r * A * 0.46; y = Math.sin(a) * r * 0.44; s = 0.125 - 0.035 * u; }
      else {
        // a range of hills, low notes at the left (on a phone: at the bottom)
        const along = (u - 0.5) * 0.9, side = 0.17 * Math.sin(u * 7 + t * 0.05) + 0.055 * Math.sin(u * 17 - t * 0.03);
        if (A >= 1) { x = along * A; y = side; } else { x = side * A; y = along; }
      }
      this.hills.set([x, y, 0.02 + 0.95 * u, s], i * 4);
    }
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, A = f.aspect, P = f.params;
    this.hear.update(f); this.echo.push(this.hear, f);
    this.t += f.dt * (0.6 + 0.9 * this.hear.energy) * f.motion;
    const layout = Math.round(P.layout ?? 0), lively = 0.35 + 0.65 * f.shared.lively * 2, power = 0.45 + 1.1 * (P.rings ?? 0.5);
    this.place(layout, A);
    const tilt = Math.max(0, Math.min(1.25, (P.tilt ?? 0) * 1.12 + f.orbit.pitch * -1 * (P.tilt ? 1 : 0))), flat = tilt < 0.02;
    const zoom = (0.6 + 0.8 * (P.zoom ?? 0.5)) * (f.orbit.zoom ?? 1), m = flat ? 1 / zoom : 1.3;
    const rect: [number, number, number, number] = [0, 0, Math.max(A * 0.5, flat ? 0 : 0.6) * m * 1.02, 0.5 * m * 1.02];
    // hills swell and settle like breath; the quick part of the music is the light and the rings
    for (let i = 0; i < HILLS; i++) this.up[i] = env(this.up[i], this.hear.at(this.hills[i * 4 + 2]), f.dt, 1.1, 2.4);
    gl.uniform1fv(this.pLand.use().loc('uUp[0]'), this.up);
    this.echo.bind(this.pLand).v4('uHill[0]', this.hills).f('uRect', ...rect).f('uT', this.t).f('uRise', 0.34 * lively).f('uRing', 0.13 * lively * power).f('uWild', 0.4 + 1.2 * (P.land ?? 0.5));
    blit(gl, this.land);
    const c = this.pal.colors.map(lin), dark = this.pal.dark, px = Math.max(1, out.h / 1000);
    const set = (p: Program) => p.tex('uLand', this.land.tex).f('uRect', ...rect).f('uTexel', 1 / this.land.w, 1 / this.land.h)
      .v3('uPaper', c[0]).v3('uLow', c[1]).v3('uHigh', c[2]).v3('uMajor', c[3])
      .f('uSpacing', 0.014 + 0.034 * Math.pow(1 - (P.density ?? 0.5), 1.5)).f('uWidth', (dark ? 0.55 : 0.6) * px).f('uShade', (dark ? 1.15 : 0.42) * (P.shade ?? 0.5) * 2);
    if (flat) {
      set(this.pFlat.use()).f('uView', A * 0.5 / zoom, 0.5 / zoom);
      blit(gl, out);
      return;
    }
    if (!this.solid) this.solid = new SmoothTarget(gl, out.w, out.h, this.ctx.caps.floatRT, 4);
    this.solid.begin(c[0][0], c[0][1], c[0][2], 1);
    const eye = orbitEye([0, 0.02, 0], 1.62 / zoom * Math.max(1, 1.25 / Math.max(A, 0.55)), f.orbit.yaw + 0.22 * Math.sin(this.t * 0.06), Math.PI / 2 - tilt);
    const cam = mul(perspective(0.62, A, 0.05, 12), lookAt(eye, [0, 0.02, 0]));
    const p = set(this.pTilt.use()).f('uLift', 0.55);
    gl.uniformMatrix4fv(p.loc('uCam'), false, cam);
    this.grid.draw();
    this.solid.end();
    this.pCopy.use().tex('uSrc', this.solid.tex);
    blit(gl, out);
  }
  dispose() { this.land.dispose(); this.echo.dispose(); this.grid.dispose(); this.solid?.dispose(); }
}

export const contours: ArtworkDef = {
  id: 'contours',
  name: 'Contours',
  collection: 'Line',
  blurb: 'A map in fine lines of a land the music makes. Every pitch has its own hill, and a struck note sends a ring over the land that bends each line it passes.',
  palettes,
  roles: ['Paper', 'Low ink', 'High ink', 'Index lines'],
  tint: 2,
  controls: [
    { id: 'layout', label: 'Hills', hint: 'How the hills are laid out', min: 0, max: 2, step: 1, default: 0, hidden: true, format: (v) => ['Range', 'Crater', 'Scattered'][Math.round(v)] ?? '' },
    { id: 'density', label: 'Line density', hint: 'How closely the contours are drawn', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'rings', label: 'Rings', hint: 'How strongly a struck note ripples over the land', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'land', label: 'Land', hint: 'From a calm plain to wild country', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'shade', label: 'Relief', hint: 'Light and shade on the slopes', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'tilt', label: 'Tilt', hint: 'From a flat map to a land you look across', min: 0, max: 1, step: 0.01, default: 0, group: 'camera' },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further away', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.04, vignette: 0.18, lift: [0.003, 0.003, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 0.95 },
  ambientFps: 30,
  create: (ctx) => new Contours(ctx),
  draggable: true,
  variants: [
    { name: 'Night survey', palette: 'night', params: { layout: 0, density: 0.5 } },
    { name: 'High country', palette: 'dusk', params: { layout: 0, tilt: 0.85, density: 0.6, rings: 0.65, land: 0.6, zoom: 0.6 } },
    { name: 'Field map', palette: 'paper', params: { layout: 2, density: 0.7, land: 0.7, shade: 0.7 } },
    { name: 'Crater', palette: 'ember', params: { layout: 1, density: 0.55, land: 0.2, rings: 0.6 } },
    { name: 'Still pool', palette: 'mint', params: { layout: 2, density: 0.75, land: 0, rings: 0.8, shade: 0.4 } },
    { name: 'Island model', palette: 'chart', params: { layout: 1, tilt: 0.6, density: 0.55, land: 0.35, shade: 0.8, zoom: 0.55 } },
  ],
};
