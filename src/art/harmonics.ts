// Harmonics: one figure of light made of many fine nested strands, the way a
// harmonograph draws. Each figure is a sum of a few turning circles; the ratio
// between them is the interval being played (3:2 a fifth, 5:4 a third), and
// when the harmony moves on, the figure melts into the next one.
//   - A strand is a pitch: the lowest notes are the outer strands, the
//     highest the inner ones.
//   - The music enters every strand at one place and runs around it both ways:
//     a struck note is a bead of light with a tail, a held one a glow and a
//     swell in the strand.
//   - Bass, middle and treble each feed an overtone that bends the whole figure.
//
// Forms: Silk (a 3D Lissajous figure), Rosette, Torus (a knot wound on a ring),
// Shell (a figure repeated smaller and smaller, turning), Ribbon (a broad
// figure of eight), Crown (a tall standing ring).

import { type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Silk, setM3, smooth, turn } from './lib/silk';
import { env } from '../audio/features';

const T = 6; // circles per figure
const DIST = 7.5; // from the eye

const LINES = TRAIL_GLSL + `
uniform vec4 uTa[${T}];   // amplitude xyz, frequency
uniform vec4 uTp[${T}];   // phase xyz, how much smaller toward the inner strands
uniform vec4 uTd[${T}];   // how far the phase fans out across the strands
uniform vec2 uCenter;
uniform float uOpen, uLines, uFan, uSwell, uHw, uFocus, uRun, uDist, uScale, uBase;
uniform mat3 uView;
uniform vec3 uLow, uMid, uHigh, uLight;
uniform vec2 uStretch;
void main() {
  float id = float(gl_InstanceID);
  float s = id / max(uLines - 1.0, 1.0);
  float edge = clamp(uLines - id, 0.0, 1.0);
  // strands sit a touch unevenly, like real thread, so sheets of them never beat against each other
  float sj = s + (hash11(id * 7.31 + 1.7) - 0.5) * 0.55 / uLines;
  float c = (sj - 0.5) * 2.0;
  float t = (lineU() - 0.5) * 2.0 * PI;   // 0 where the music comes in, both ends meet at the far side
  vec3 P = vec3(0.0), D = vec3(0.0);
  for (int i = 0; i < ${T} + uZero_; i++) {
    vec4 a = uTa[i], p = uTp[i];
    float w = 1.0 - p.w * sj;
    vec3 th = a.w * t + p.xyz + uTd[i].xyz * c * uFan;
    P += w * a.xyz * sin(th);
    D += w * a.xyz * a.w * cos(th);
  }
  // how long ago the music passed this place on the strand
  float far = abs(t) / PI;
  float ago = sqrt(far * far + 0.0005) * uRun;
  float pitch = 0.02 + 0.94 * s;
  vec2 m0 = trail(pitch, ago - 0.05), m1 = trail(pitch, ago), m2 = trail(pitch, ago + 0.05);
  float room = 1.0 - smoothstep(0.7, 1.0, far);
  vec2 m = m1 * room, soft = (m0 + m1 + m1 + m2) * 0.25 * room;
  P *= 1.0 + uSwell * (soft.x * 0.7 + soft.y) * (1.0 - far * 0.5);
  P.xy *= uStretch; D.xy *= uStretch;
  vec3 v = uView * P, dv = uView * D;
  float z = uDist - v.z, k = uScale / z;
  vec2 q = v.xy * k - uCenter;
  vec2 dq = (dv.xy + v.xy * dv.z / z) * k;
  float near = clamp((v.z + 1.3) / 2.6, 0.0, 1.0);
  float blur = uFocus * pow(abs(v.z - 0.35), 1.6) * 5.0;
  // light: the resting silk, the held notes, the struck ones
  float light = uBase * (0.5 + 0.5 * hash11(id + 3.1)) + 0.9 * m.x * m.x + 4.0 * m.y * m.y * exp(-far);
  light *= mix(1.0, 1.0 - smoothstep(0.55, 1.0, far), uOpen);
  light *= mix(0.3, 1.15, near * near) * edge;
  vec3 col = ramp(uLow, uMid, uHigh, s);
  col = mix(col, uLight, clamp(m.y * 0.6, 0.0, 0.5));
  // where a strand turns straight toward the eye it thins out, so the edges of the cloth stay soft
  light *= mix(0.35, 1.0, smoothstep(0.0, 0.25, length(dq)));
  silk(q, dq, uHw * mix(0.65, 1.25, near) * (1.0 + 0.9 * m.y), blur, light, col);
}`;

const palettes: Palette[] = [
  // background, low strands, middle strands, high strands, struck notes
  { id: 'brass', name: 'Brass', colors: ['#0c0907', '#b8542a', '#e9b46a', '#7fa6b8', '#fff1d6'], dark: true },
  { id: 'phosphor', name: 'Lagoon', colors: ['#040a0c', '#1f7fa8', '#4fd8c2', '#d8e8a0', '#eafff6'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#0d0709', '#a8325e', '#ff8a86', '#ffd2a0', '#fff0e4'], dark: true },
  { id: 'cobalt', name: 'Cobalt', colors: ['#05070f', '#3a4fd0', '#7fa0ff', '#f0a8c8', '#f4eeff'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0d0605', '#a82a1c', '#ff7a3a', '#ffcf80', '#fff0d0'], dark: true },
  { id: 'moss', name: 'Moss', colors: ['#080a07', '#3f8a5a', '#d0b04a', '#f2d8a8', '#fffbe8'], dark: true },
];

const FORMS = ['Silk', 'Rosette', 'Torus', 'Shell', 'Ribbon', 'Crown'];

const H = Math.PI / 2;

/** Small-integer ratio closest to x (p/q with p,q up to 5, never 1:1). */
function interval(x: number): [number, number] {
  while (x > 2.02) x /= 2;
  let best: [number, number] = [3, 2], err = 1e9;
  for (const [p, q] of [[2, 1], [3, 2], [4, 3], [5, 3], [5, 4], [5, 2]] as [number, number][]) {
    const e = Math.abs(p / q - x) * (1 + 0.05 * (p + q));
    if (e < err) { err = e; best = [p, q]; }
  }
  return best;
}

class Harmonics implements ArtworkInstance {
  private silk: Silk;
  private hear = new Hear(0.35, 0.5);
  private trail: Trail;
  private pal = palettes[0].colors.map(lin);
  private ta = new Float32Array(T * 4); private tp = new Float32Array(T * 4); private td = new Float32Array(T * 4);
  private from: [number, number] = [3, 2];
  private to: [number, number] = [3, 2];
  private mix = 1;
  private hold = 3;
  private phase = Math.random() * 40;
  private spin = 0;
  private over = [0, 0, 0];
  private form = -1;
  private box = [0, 0, 0];
  constructor(private ctx: ArtContext) {
    this.silk = new Silk(ctx, 'harmonics', LINES);
    this.trail = new Trail(ctx.gl, 512);
  }
  resize(w: number, h: number) { this.silk.resize(w, h); }
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }

  /** Write the circles of a figure. p and q may be between two whole numbers: then its ends hang open. */
  private figure(form: number, [p, q]: [number, number], relief: number) {
    const { ta, tp, td, phase: g } = this;
    let i = 0;
    const put = (n: number, ax: number, ay: number, az: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number, less: number) => {
      const j = i * 4; i++;
      ta[j] = ax; ta[j + 1] = ay; ta[j + 2] = az; ta[j + 3] = n;
      tp[j] = px; tp[j + 1] = py; tp[j + 2] = pz; tp[j + 3] = less;
      td[j] = dx; td[j + 1] = dy; td[j + 2] = dz; td[j + 3] = 0;
    };
    // a circle in the picture plane, turning n times: x = cos, y = sin
    const circle = (n: number, r: number, ph: number, fan: number, less: number) => put(n, r, r, 0, ph + H, ph, 0, fan, fan, 0, less);
    const [lo, mi, hi] = this.over, z = relief;
    if (form === 0) {
      const r = p + q - 2;
      put(p, 0.92, 0, 0, g * 0.21, 0, 0, 0.55, 0, 0, 0.32);
      put(q, 0, 0.86, 0, 0, g * 0.13 + 1.1, 0, 0, -0.42, 0, 0.32);
      put(r, 0, 0, 0.75 * z, 0, 0, g * 0.17, 0, 0, 0.5, 0.2);
      put(p + q, 0.05 + 0.16 * mi, 0.05 + 0.16 * mi, 0.1, g * 0.31, g * 0.31 + H, 0, 0.9, 0.9, 0, 0);
      put(1, 0.2 * lo, 0.12 * lo, 0.2 * lo, g * 0.09, g * 0.12, 0, -0.5, 0.4, 0, 0);
      put(2 * p + 1, 0.07 * hi, 0.07 * hi, 0.07 * hi, g * 0.4, g * 0.3, 0, 1.6, 1.6, 1.2, 0);
    } else if (form === 1) {
      const S = p + q;
      circle(1, 0.62, 0, 0, 0.35);
      circle(1 - S, 0.36 + 0.12 * lo, g * 0.2, 0.5, 0.1);
      circle(1 + S, 0.1 + 0.16 * mi, -g * 0.16, 0.9, 0);
      put(S, 0, 0, 0.3 * z, 0, 0, g * 0.23, 0, 0, 0.9, 0);
      circle(1 - 2 * S, 0.05 + 0.1 * hi, g * 0.33, 1.3, 0);
      put(S * 2, 0, 0, 0.16 * z * (0.3 + mi), 0, 0, g * 0.3, 0, 0, 1.4, 0);
    } else if (form === 2) {
      // a knot wound p times around and q·2+1 times through a ring
      const w = 2 * p + 1, r = 0.42 + 0.1 * lo;
      circle(q, 0.72, 0, 0.12, 0);
      circle(q + w, r / 2, g * 0.3, 0.75, 0.2);
      circle(q - w, r / 2, -g * 0.3, -0.75, 0.2);
      put(w, 0, 0, r * z, 0, 0, g * 0.3, 0, 0, 0.75, 0.2);
      circle(q + 2 * w, 0.03 + 0.09 * mi, g * 0.5, 1.4, 0);
      put(3 * w, 0, 0, 0.08 * hi, 0, 0, g * 0.4, 0, 0, 2, 0);
    } else if (form === 3) {
      const S = p + q, tw = 0.85;
      circle(1, 0.8, 0, tw, 0.96);
      circle(1 - S, 0.2 + 0.1 * mi, g * 0.12, -tw * (S - 1) + 0.6, 0.96);
      circle(1 + S, 0.09 + 0.1 * hi, 0, tw * (S + 1), 0.96);
      put(0, 0, 0, 0.75 * z, 0, 0, 0, 0, 0, 1.3, 0);
      put(S, 0, 0, 0.16 * z + 0.14 * lo, 0, 0, g * 0.2, 0, 0, tw * S, 0.9);
      put(2, 0.05 * lo, 0.05 * lo, 0, 0, H, 0, 0, 0, 0, 0.9);
    } else if (form === 4) {
      put(1, 1.12, 0, 0, g * 0.05, 0, 0, 0.35, 0, 0, 0.18);
      put(2, 0, 0.42, 0, 0, g * 0.1, 0, 0, 0.95, 0, 0);
      put(1, 0, 0.14, 0.7 * z, 0, g * 0.07, g * 0.05 + H, 0, -0.9, 0.7, 0.1);
      put(p + 1, 0, 0.05 + 0.16 * mi, 0.12 * mi, 0, g * 0.22, g * 0.2, 0, 1.4, 1, 0);
      put(p + q, 0.05 * hi, 0.05 + 0.08 * hi, 0, g * 0.3, g * 0.35, 0, 1.2, 2, 0, 0);
      put(3, 0.06 * lo, 0.16 * lo, 0.1, g * 0.1, g * 0.15, 0, 0.6, 0.8, 0, 0);
    } else {
      // a ring seen from the side; the strands stack up its height, waves run around it
      const S = p + q - 1;
      put(1, 0.98, 0, 0.98, H, 0, 0, 0, 0, 0, 0.12);
      put(0, 0, 0.42, 0, 0, 0, 0, 0, 0.95, 0, 0);
      put(S, 0, 0.16 + 0.12 * lo, 0, 0, g * 0.2, 0, 0, 0.7, 0, 0);
      put(S - 1, 0.1 * mi, 0.06, 0.1 * mi, g * 0.2, -g * 0.15, H, 0.5, -1.2, 0.5, 0);
      put(S + 1, 0.12 * z, 0, -0.12 * z, H, 0, 0, 1.4, 0, 1.4, 0);
      put(2 * S, 0, 0.03 + 0.07 * hi, 0, 0, g * 0.4, 0, 0, 2, 0, 0);
    }
    while (i < T) put(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  }

  /** The interval between the two strongest pitches; the figure follows it, unhurried. */
  private listen(f: Frame) {
    const s = this.hear.spec;
    this.hold -= f.realDt * (0.5 + this.hear.energy);
    if (this.mix < 1) { this.mix = Math.min(1, this.mix + f.realDt / 4.5); return; }
    if (this.hold > 0) return;
    let b1 = -1, b2 = -1, v1 = 0, v2 = 0;
    for (let k = 4; k < 50; k++) {
      const v = s[k];
      if (v < s[k - 1] || v < s[k + 1]) continue;
      if (v > v1) { if (k - b1 > 3) { b2 = b1; v2 = v1; } b1 = k; v1 = v; } else if (v > v2 && k - b1 > 3) { b2 = k; v2 = v; }
    }
    let r: [number, number];
    if (b1 > 0 && b2 > 0 && v2 > 0.2) r = interval(Math.pow(350, Math.abs(b1 - b2) / 64));
    else { if (this.hold > -9) return; r = ([[3, 2], [4, 3], [5, 3], [2, 1], [5, 4]] as [number, number][])[Math.floor(Math.random() * 5)]; }
    if (r[0] === this.to[0] && r[1] === this.to[1]) { this.hold = 0.8; return; }
    this.from = this.to; this.to = r; this.mix = 0; this.hold = 7;
  }

  /** Where the figure sits on screen, so it can fill the frame without ever leaving it. */
  private fit(view: Float32Array, wide: number, fan: number, aspect: number, dt: number) {
    const { ta, tp, td, box } = this;
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (let j = 0; j < 5; j++) {
      const s = j / 4, c = (s - 0.5) * 2;
      for (let n = 0; n < 72; n++) {
        const t = (n / 72 - 0.5) * 2 * Math.PI;
        let x = 0, y = 0, z = 0;
        for (let i = 0; i < T * 4; i += 4) {
          const w = 1 - tp[i + 3] * s, th = ta[i + 3] * t;
          x += w * ta[i] * Math.sin(th + tp[i] + td[i] * c * fan);
          y += w * ta[i + 1] * Math.sin(th + tp[i + 1] + td[i + 1] * c * fan);
          z += w * ta[i + 2] * Math.sin(th + tp[i + 2] + td[i + 2] * c * fan);
        }
        x *= wide;
        const k = 1 / (DIST - (view[2] * x + view[5] * y + view[8] * z)), u = (view[0] * x + view[3] * y + view[6] * z) * k, v = (view[1] * x + view[4] * y + view[7] * z) * k;
        x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
      }
    }
    const want = [(x0 + x1) / 2, (y0 + y1) / 2, Math.min(0.88 * aspect / (x1 - x0), 0.86 / (y1 - y0))], e = box[2] ? 1 - Math.exp(-dt * 1.4) : 1;
    for (let i = 0; i < 3; i++) box[i] += (want[i] - box[i]) * e;
    return box;
  }

  render(f: Frame, out: Target) {
    const { ctx, silk, hear } = this, P = f.params, gl = ctx.gl, rest = f.rest ?? 0;
    hear.update(f);
    this.trail.push(hear, f.dt);
    this.listen(f);
    const form = Math.round(P.form ?? 0);
    if (form !== this.form) { this.form = form; this.box[2] = 0; this.from = this.to; this.mix = 1; }
    const live = hear.energy;
    this.phase += f.dt * (0.35 + 1.1 * live) * (1 - 0.5 * rest) * f.motion;
    this.spin += f.dt * (0.05 + 0.07 * live) * f.motion;
    const over = P.overtones ?? 0.5;
    const lv = [hear.low, hear.mid, hear.high];
    for (let i = 0; i < 3; i++) this.over[i] = env(this.over[i], lv[i] * over * 1.7, f.realDt, 0.18, 1.1);
    const e = smooth(this.mix);
    this.figure(form, [this.from[0] + (this.to[0] - this.from[0]) * e, this.from[1] + (this.to[1] - this.from[1]) * e], P.relief ?? 0.6);

    const most = ctx.preview ? 90 : [110, 160, 260, 260][ctx.tier];
    const lines = Math.min(most, P.strands ?? 150), segs = ctx.preview ? 260 : ctx.tier < 1 ? 360 : 560;
    const zoom = (0.7 + 0.75 * (P.zoom ?? 0.4)) * (f.orbit.zoom ?? 1);
    const pitch0 = [0.15, 0.4, 0.62, 0.4, 0.2, 0.42][form] + ((P.tilt ?? 0.5) - 0.5) * 1.6;
    const free = form === 0 || form === 4;
    const yaw = free ? 0.55 * Math.sin(this.spin * 1.3) : 0, roll = form === 1 || form === 2 || form === 3 ? this.spin : 0.08 * Math.sin(this.spin);
    // turning flat figures happens in their own plane, under the tilt
    const view = turn(yaw + f.orbit.yaw, pitch0 + f.orbit.pitch + 0.1 * Math.sin(this.spin * 1.7), 0);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    if (roll && !free) for (let r = 0; r < 3; r++) { const a = view[r], b = view[3 + r]; view[r] = a * cr + b * sr; view[3 + r] = -a * sr + b * cr; }
    const c = this.pal, wide = form === 0 || form === 4 ? Math.min(1.3, Math.max(0.9, f.aspect * 0.82)) : 1;

    const fan = 0.15 + 1.5 * (P.fan ?? 0.5), box = this.fit(view, wide, fan, f.aspect, f.realDt), scale = box[2] * zoom;

    silk.begin();
    const p = silk.use(0, segs);
    p.v4('uTa[0]', this.ta).v4('uTp[0]', this.tp).v4('uTd[0]', this.td);
    setM3(gl, p.loc('uView'), view);
    p.f('uOpen', smooth(Math.sin(Math.PI * e) * 3)).f('uLines', lines).f('uFan', fan)
      .f('uSwell', 0.07).f('uHw', silk.weight * (0.35 + 0.75 * (P.weight ?? 0.35))).f('uFocus', (P.focus ?? 0.35) * silk.weight)
      .f('uRun', 2.3).f('uDist', DIST).f('uScale', scale).f('uCenter', box[0] * scale, box[1] * scale)
      .f('uBase', (0.075 + 0.05 * rest) * Math.pow(150 / lines, 0.6)).f('uStretch', wide, 1)
      .v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uLight', c[4])
      .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
    silk.draw(Math.ceil(lines), segs);
    silk.end(out, c[0], c[1], c[4], [0, 0, 0.6, 0.02]);
  }
  dispose() { this.silk.dispose(); this.trail.dispose(); }
}

export const harmonics: ArtworkDef = {
  id: 'harmonics',
  name: 'Harmonics',
  collection: 'Line',
  blurb: 'A figure of fine nested strands, low notes outside and high notes inside. Struck notes run around it as beads of light, and the harmony decides its shape.',
  palettes,
  roles: ['Background', 'Low strands', 'Middle strands', 'High strands', 'Struck notes'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Figure', hint: 'The kind of figure the strands draw', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'strands', label: 'Strands', hint: 'How many fine lines the figure is made of', min: 30, max: 260, step: 1, default: 150, format: (v) => String(Math.round(v)) },
    { id: 'fan', label: 'Fan', hint: 'Strands close together like a cord, or spread out like cloth', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'relief', label: 'Relief', hint: 'Flat on the page or deep in space', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'overtones', label: 'Overtones', hint: 'How far bass, middle and treble bend the figure', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'weight', label: 'Weight', hint: 'Thickness of the strands', min: 0, max: 1, step: 0.01, default: 0.35 },
    { id: 'zoom', label: 'Zoom', hint: 'The whole figure, or close to the strands', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'From the front or from above', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'focus', label: 'Soft focus', hint: 'How soon near and far strands go out of focus', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.09, vignette: 0.2, lift: [0.003, 0.0025, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Harmonics(ctx),
  draggable: true,
  drift: 0.5,
  variants: [
    { name: 'Silk', params: { form: 0 }, palette: 'brass' },
    { name: 'Rosette', params: { form: 1 }, palette: 'rose' },
    { name: 'Torus', params: { form: 2 }, palette: 'phosphor' },
    { name: 'Shell', params: { form: 3 }, palette: 'cobalt' },
    { name: 'Ribbon', params: { form: 4 }, palette: 'ember' },
    { name: 'Crown', params: { form: 5 }, palette: 'moss' },
  ],
};
