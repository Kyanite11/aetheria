// Hallway: a slow walk through architecture that is lit by the music. Every arch
// has lamps hidden in its reveal, one for each pitch: low notes at the foot, high
// ones at the crown, the same left and right. What the music plays now lights the
// arch in front of you, and that light then travels down the hall, arch by arch,
// into the haze. A polished floor or still water doubles it.
//
// How it is drawn: the hall is a row of walls with openings, so a ray is followed
// from wall to wall with exact distances to the outline of each opening. Edges are
// blended by the size of a pixel, which makes them perfectly smooth, and the same
// width blurs the reflections with distance. The floor is a mirror: below it the
// hall is simply looked up upside down.

import { PRELUDE, blit, type GL, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env } from '../audio/features';
import { Hear } from './lib/hear';

const ROWS = 512, RATE = 60, NP = 64;
const FORMS = ['Nave', 'Light frames', 'Moon gates', 'Colonnade', 'Rotunda'];

const FRAG = PRELUDE + `
uniform sampler2D uMusic;      // pitch across, time down: soft level, struck, very soft level
uniform vec2 uHead;
uniform int uForm, uN;
uniform float uAspect, uFov, uPx, uFirst, uIdx, uBay, uThick, uWave, uHaze, uGloss, uTime, uIdle, uNarrow;
uniform vec3 uRo, uTurn;
uniform vec3 uBg, uLow, uHigh, uStone, uSky;

vec3 music(float pitch, float ago) {
  float r = uHead.x - 1.0 - max(ago, 0.0) * ${RATE.toFixed(1)};
  return textureLod(uMusic, vec2((clamp(pitch, 0.0, 1.0) * ${(NP - 1).toFixed(1)} + 0.5) / ${NP.toFixed(1)}, (r + 0.5) / uHead.y), 0.0).rgb;
}
vec3 tone(float s) { return mix(uLow, uHigh, smoothstep(0.02, 0.92, s)); }

// the outline of an opening: x = distance (positive inside the wall), y = pitch along it, 0 at the foot .. 1 at the crown
vec2 outline(vec2 p, float grow, float id) {
  float a = uNarrow + grow, ax = abs(p.x);
  if (uForm == 0) {
    float c = 0.62 * uNarrow, h = 1.55;
    float d = p.y > h ? length(vec2(ax + c, p.y - h)) - (a + c) : ax - a;
    return vec2(d, p.y / (h + 1.5 * uNarrow));
  }
  if (uForm == 1) {
    float H = 2.05 + grow, r = 0.05;
    vec2 q = vec2(ax - a + r, p.y - H + r);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    return vec2(d, (min(p.y, H) + (p.y > H - 0.3 || q.y > q.x ? max(0.0, a - ax) * 0.7 : 0.0)) / (H + 0.7 * a));
  }
  if (uForm == 4) {
    // the shaft winds as it rises
    float w = id * 0.42;
    vec2 q = p - vec2(cos(w), sin(w)) * 0.30;
    float l = length(q);
    return vec2(l - (1.12 * uNarrow + grow), 0.5 + 0.5 * q.y / max(l, 1e-3));
  }
  vec2 q = p - vec2(0.0, 0.80);
  float l = length(q);
  return vec2(l - (1.22 * uNarrow + grow), clamp((atan(q.y, abs(q.x) + 1e-4) + 0.72) / 2.29, 0.0, 1.0));
}

void main() {
  vec2 sp = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0) * uFov;
  float cr = cos(uTurn.z), sr = sin(uTurn.z);
  sp = vec2(sp.x * cr - sp.y * sr, sp.x * sr + sp.y * cr);
  vec3 rd = vec3(sp.x + uTurn.x, sp.y + uTurn.y, 1.0);    // z = 1, so distances are measured along the hall
  bool floorOn = uForm != 4;
  float tf = floorOn && rd.y < -1e-4 ? -uRo.y / rd.y : 1e6;
  vec3 col = vec3(0.0), T = vec3(1.0);
  bool under = false;
  float rl = length(rd);

  // the floor itself: light that spills out of the nearest arches, and how much it mirrors
  vec3 floorCol = vec3(0.0); float mirror = 0.0;
  vec2 wob = vec2(0.0);
  if (tf < 200.0) {
    vec3 F = uRo + rd * tf;
    float fz = (tf - uFirst) / uBay;
    vec3 E = vec3(0.0);
    for (int j = 0; j < 4 + uZero_; j++) {
      float b = floor(fz) - 1.0 + float(j), dz = (fz - b) * uBay - uThick * 0.5;
      float ago = max(0.0, uFirst + b * uBay - uBay) / uWave, near = 1.0 / (1.0 + 3.2 * dz * dz);
      float edge = abs(F.x) - uNarrow;
      vec3 lo = music(0.06, ago), mi = music(0.45, ago), hi = music(0.85, ago);
      E += near * (tone(0.05) * (lo.r + 0.8 * lo.g) * exp(-abs(edge) * 1.6) + tone(0.45) * (mi.b + 0.4 * mi.g) * 0.35 + tone(0.85) * hi.b * 0.22);
    }
    float fr = pow(1.0 - clamp(-rd.y / rl, 0.0, 1.0), 5.0);
    if (uForm == 0 || uForm == 1) {
      // large stone slabs with hair-thin joints
      vec2 g = vec2(F.x / 0.8 + 0.5, (tf + uIdx * uBay - uFirst) / (uBay * 0.5));
      vec2 jw = vec2(uPx * tf / 0.8, uPx * tf * tf / max(uRo.y, 0.1) / (uBay * 0.5));
      vec2 e = abs(fract(g) - 0.5);
      vec2 jn = smoothstep(vec2(0.5) - vec2(0.006) - jw * 1.5, vec2(0.5) - vec2(0.004), e) * clamp(vec2(0.012) / (jw + 0.012), 0.0, 1.0);
      floorCol = uStone * E * 0.42 * (1.0 - 0.55 * max(jn.x, jn.y));
      mirror = mix(0.10, 0.95, fr) + 0.30 * uGloss;
      mirror *= 1.0 - 0.4 * max(jn.x, jn.y);
    } else {
      // still water: long, slow ripples that calm down with distance
      vec2 q = F.xz + vec2(0.0, uIdx * uBay - uFirst);
      q.y = F.x * 0.0 + tf + uIdx * uBay - uFirst;
      float amp = 0.020 * (1.0 - 0.6 * uGloss) / (1.0 + 0.10 * tf * tf);
      wob = amp * vec2(sin(q.x * 7.0 + q.y * 3.1 + uTime * 1.1) + sin(q.x * 3.1 - q.y * 6.7 - uTime * 0.8), sin(q.y * 9.0 + q.x * 2.0 - uTime * 1.3) + sin(q.y * 5.3 - q.x * 4.1 + uTime * 0.9));
      floorCol = uBg * 0.10 + E * uStone * 0.05;
      mirror = mix(0.30, 0.98, fr) + 0.25 * uGloss;
    }
    mirror = min(mirror, 0.96);
  }

  vec3 air = uBg + uSky * 0.10;
  for (int k = 0; k < uN + uZero_; k++) {
    float t = uFirst + float(k) * uBay;
    if (!under && t > tf) { col += T * mix(air, floorCol, exp(-tf * uHaze)); T *= mirror; under = true; rd.xy += wob; }
    if (T.g + T.r + T.b < 0.012) break;
    float id = uIdx + float(k);
    vec2 p = uRo.xy + rd.xy * t, p2 = uRo.xy + rd.xy * (t + uThick);
    if (floorOn) { p.y = abs(p.y); p2.y = abs(p2.y); }
    float w = uPx * t * 0.75 + (under ? (0.030 - 0.022 * uGloss) * (t - tf) * 0.35 : 0.0);
    float fog = exp(-t * uHaze), ago = max(0.0, t - uBay) / uWave;
    vec2 A, B; float cov, cov2, f;
    vec3 surf, inner, glow;
    if (uForm == 3) {
      // two rows of columns; each pair is one pitch, low in front, high far away, and the light climbs as high as it plays
      float r = 0.17, x0 = uNarrow * 1.25, u = (abs(p.x) - x0) / r, H = 2.6;
      float pitch = clamp((t - uBay * 0.6) / (uBay * 11.0), 0.0, 1.0);
      vec3 m = music(pitch, 0.0);
      float base = smoothstep(0.16, 0.06, p.y) * 0.25 + smoothstep(H - 0.22, H - 0.05, p.y) * 0.22;
      float d = max(r * (abs(u) - 1.0 - base), p.y - H);
      cov = 1.0 - smoothstep(-w, w, d); cov2 = 0.0; f = 0.0;
      float n = clamp(u / (1.0 + base), -1.0, 1.0), lim = sqrt(max(0.0, 1.0 - n * n));
      float hgt = 0.10 + 2.1 * clamp(m.r * 1.1 + 0.25 * m.g, 0.0, 1.0);
      float lit = 1.0 - smoothstep(-0.30, 0.05 + w, p.y - hgt);
      float crest = exp(-abs(p.y - hgt) * 14.0);
      vec3 c = tone(pitch);
      surf = uStone * (0.05 + 0.10 * max(0.0, -n * sign(1.0))) * (uSky * 0.6 + uBg) + c * lit * (0.28 + 0.72 * lim) * (0.35 + 0.65 * p.y / max(hgt, 0.2)) * 0.95 + c * crest * lim * (0.3 + 0.9 * m.g);
      inner = vec3(0.0);
      glow = c * exp(-max(d, 0.0) * 5.0) * (1.0 - smoothstep(-0.2, 0.5, p.y - hgt)) * (0.05 + 0.25 * m.g);
    } else {
      float splay = uForm == 0 ? 0.20 : 0.0;
      A = outline(p, splay, id); B = outline(p2, 0.0, id);
      cov = smoothstep(-w, w, A.x);
      cov2 = smoothstep(-w, w, B.x) * (1.0 - cov);
      f = clamp(-A.x / max(B.x - A.x, 1e-4), 0.0, 1.0);
      vec3 m = music(B.y, ago), mp = music(A.y, max(0.0, t - 2.0 * uBay) / uWave);
      vec3 c = tone(B.y), cp = tone(A.y);
      float on = m.r + uIdle, onp = mp.r * 0.6 + mp.b * 0.4 + uIdle;
      // the front of this wall is lit by the lamps behind the arch before it
      float e = max(A.x, 0.0);
      surf = uStone * cp * onp * (0.10 + 0.95 * exp(-e * 2.0)) * 0.95;
      // the reveal: a soft wash from the hidden lamp, and the lamp's own line, bright while a note is struck
      float line = exp(-abs(f - 0.55) * 7.0), hair = smoothstep(0.075, 0.03, abs(f - 0.55));
      float steps = uForm == 0 ? 0.72 + 0.28 * smoothstep(0.1, 0.35, abs(fract(f * 3.0) - 0.5) * 2.0) : 1.0;
      inner = uStone * c * on * (0.16 + 0.75 * line) * steps + c * hair * (0.10 + 0.9 * m.r + 1.7 * m.g);
      glow = c * (0.09 * m.r + 0.20 * m.g + 0.05 * uIdle) * exp(-abs(B.x) * 4.5);
    }
    col += T * cov * mix(air, surf, fog);
    T *= 1.0 - cov;
    col += T * cov2 * mix(air, inner, fog);
    T *= 1.0 - cov2;
    col += T * glow * fog;
  }
  if (!under && tf < 200.0) { col += T * air; T *= 0.5; }
  // the end of the hall: a glow in the haze
  vec2 v = rd.xy / max(uFov, 0.2) + vec2(0.0, uRo.y * 0.02);
  float far = exp(-dot(v, v) * (uForm == 3 ? 3.0 : 26.0));
  if (uForm == 3) {
    float y = abs(rd.y);
    vec3 sky = uBg * 0.8 + uSky * (0.55 * exp(-y * 5.5) + 0.10 * exp(-y * 1.6));
    col += T * (sky + uSky * far * 0.35);
  } else col += T * (air + uSky * far * 0.9);
  col = col / (1.0 + max(col - 0.85, 0.0) * 0.6);
  fragColor = vec4(col, 1.0);
}`;

const palettes: Palette[] = [
  // background, low notes, high notes, stone, the glow at the end
  { id: 'amber', name: 'Candlelight', colors: ['#0d0806', '#e2622c', '#ffd9a0', '#d8c2a6', '#c9783c'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#0b0914', '#e0567c', '#8fc4f2', '#cfc4d8', '#d9807a'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#050e0c', '#1f9c7c', '#e4f2c8', '#c2d4c8', '#7fb79a'], dark: true },
  { id: 'gallery', name: 'Alabaster', colors: ['#0c0b0a', '#c79a6c', '#fff3e0', '#e0d8cc', '#cdb594'], dark: true },
  { id: 'cobalt', name: 'Cobalt', colors: ['#060913', '#3458d8', '#ffb48a', '#c0c8dc', '#8c7cc0'], dark: true },
  { id: 'rose', name: 'Rose window', colors: ['#0e070c', '#8a3fd0', '#ff9f8a', '#dcc6d0', '#d0607e'], dark: true },
];

/** The last seconds of the music, blurred over the pitches so it reads as light and not as bars. */
class Light {
  tex: WebGLTexture; private t = 0; private wrote = -1; private row = new Float32Array(NP * 4);
  constructor(private gl: GL) {
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, NP, ROWS, 0, gl.RGBA, gl.FLOAT, new Float32Array(NP * ROWS * 4));
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  }
  push(h: Hear, dt: number) {
    this.t += Math.min(dt, 0.1);
    const to = Math.floor(this.t * RATE), gl = this.gl, r = this.row;
    if (to === this.wrote) return;
    const blur = (a: Float32Array, k: number, s: number) => { let m = 0, w = 0; const n = Math.ceil(s * 2.5); for (let j = -n; j <= n; j++) { const g = Math.exp(-0.5 * (j / s) * (j / s)); m += g * a[Math.min(NP - 1, Math.max(0, k + j))]; w += g; } return m / w; };
    for (let k = 0; k < NP; k++) {
      r[k * 4] = Math.min(1.2, blur(h.spec, k, 1.6) * 1.25); r[k * 4 + 1] = Math.min(1.2, blur(h.hit, k, 1.3) * 1.1); r[k * 4 + 2] = blur(h.spec, k, 6) * 1.3; r[k * 4 + 3] = 0;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (let i = Math.max(this.wrote + 1, to - ROWS + 1); i <= to; i++) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i % ROWS, NP, 1, gl.RGBA, gl.FLOAT, r);
    this.wrote = to;
  }
  get head(): [number, number] { return [(this.t * RATE) % ROWS, ROWS]; }
  dispose() { this.gl.deleteTexture(this.tex); }
}

class Hallway implements ArtworkInstance {
  private p: Program; private light: Light; private hear = new Hear(0.42, 0.5);
  private pal = palettes[0]; private z = 0.4; private sway = 0; private pace = 0;
  constructor(private ctx: ArtContext) { this.p = ctx.program('hallway', FRAG); this.light = new Light(ctx.gl); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const P = f.params, H = this.hear;
    H.update(f); this.light.push(H, f.realDt);
    const form = Math.max(0, Math.min(FORMS.length - 1, Math.round(P.style ?? 0)));
    const bay = [1.75, 1.35, 1.7, 1.5, 0.95][form] * (0.7 + 0.6 * (P.bays ?? 0.5)), thick = [0.42, 0.34, 0.38, 0.2, 0.26][form];
    this.pace = env(this.pace, (0.12 + 0.85 * (P.speed ?? 0.4)) * (0.55 + 0.75 * H.energy), f.realDt, 1.2, 1.8);
    this.z += f.dt * this.pace * f.motion;
    this.sway += f.dt * 0.22 * f.motion;
    const idx = Math.floor(this.z / bay), first = bay - (this.z - idx * bay) + 0.02;
    const sw = (P.sway ?? 0.4), fov = (0.92 - 0.5 * (P.zoom ?? 0.45)) * (f.aspect < 1 ? 1.12 : 1);
    const eye = form === 4 ? 0 : 0.42 + 0.95 * (P.height ?? 0.4);
    const c = this.pal.colors.map(lin);
    this.p.use().tex('uMusic', this.light.tex).f('uHead', ...this.light.head)
      .i('uForm', form).i('uN', this.ctx.preview ? 14 : 22).f('uAspect', f.aspect).f('uFov', fov).f('uPx', (2 * fov) / f.height)
      .f('uFirst', first).f('uIdx', idx % 1000).f('uBay', bay).f('uThick', thick).f('uWave', 2.5 + 11 * (P.wave ?? 0.4))
      .f('uHaze', 0.03 + 0.16 * (P.haze ?? 0.4)).f('uGloss', P.reflect ?? 0.6).f('uTime', f.time).f('uIdle', 0.10 + 0.06 * H.energy)
      .f('uNarrow', 0.78 + 0.5 * (P.width ?? 0.45))
      .f('uRo', sw * 0.22 * Math.sin(this.sway), eye + sw * 0.03 * Math.sin(this.sway * 1.7), 0)
      .f('uTurn', -sw * 0.07 * Math.sin(this.sway + 0.5), form === 4 ? 0 : (1.02 - eye) * 0.12 + 0.05, form === 4 ? this.sway * 0.35 : sw * 0.02 * Math.sin(this.sway * 0.8))
      .v3('uBg', c[0]).v3('uLow', c[1]).v3('uHigh', c[2]).v3('uStone', c[3]).v3('uSky', c[4] ?? c[1]);
    blit(this.ctx.gl, out);
  }
  dispose() { this.light.dispose(); }
}

export const hallway: ArtworkDef = {
  id: 'hallway',
  name: 'Hallway',
  collection: 'Form',
  blurb: 'A slow walk through halls lit by the music. Low notes light the feet of the arches, high notes the tops, and the light runs away down the hall.',
  palettes,
  roles: ['Background', 'Low notes', 'High notes', 'Stone', 'Far glow'],
  tint: 2,
  controls: [
    { id: 'style', label: 'Architecture', hint: 'What the hall is built of', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'speed', label: 'Walking pace', hint: 'How fast you move through the hall', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'wave', label: 'Light speed', hint: 'How fast the music runs away down the hall', min: 0, max: 1, step: 0.01, default: 0.4, when: (p) => Math.round(p.style ?? 0) !== 3 },
    { id: 'haze', label: 'Haze', hint: 'Clear air or thick mist at the far end', min: 0, max: 1, step: 0.01, default: 0.4 },
    { id: 'reflect', label: 'Polish', hint: 'A worn floor or a perfect mirror', min: 0, max: 1, step: 0.01, default: 0.6, when: (p) => Math.round(p.style ?? 0) !== 4 },
    { id: 'bays', label: 'Spacing', hint: 'Arches close together or far apart', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'width', label: 'Width', hint: 'A narrow passage or a wide hall', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'zoom', label: 'Zoom', hint: 'Wide view or a long lens', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
    { id: 'height', label: 'Eye height', hint: 'Close to the floor or high up', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera', when: (p) => Math.round(p.style ?? 0) !== 4 },
    { id: 'sway', label: 'Sway', hint: 'How much the view drifts from side to side', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Hallway(ctx),
  variants: [
    { name: 'Nave', params: { style: 0 }, palette: 'amber' },
    { name: 'Light frames', params: { style: 1 }, palette: 'dusk' },
    { name: 'Moon gates', params: { style: 2 }, palette: 'cobalt' },
    { name: 'Colonnade', params: { style: 3 }, palette: 'dusk' },
    { name: 'Rotunda', params: { style: 4 }, palette: 'gallery' },
  ],
};
