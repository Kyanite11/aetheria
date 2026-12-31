// Mesh — a net of light hanging in space, bent into a flower, a ring, an hourglass,
// a bottle with no inside, a shell or a knot. Every note is a wave: it starts at one
// place on the net and travels along it, low notes on one side, high notes on the other.
// Open nets thin out to nothing at their ends and closed ones have none, so there is
// no edge to find from any side.

import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import type { Program, Target } from '../gl/core';
import { env } from '../audio/features';
import { Relief, ROW_GLSL, Trail, Wires } from './lib/vectorwire';
import { orbitEye } from './lib/solid';

const FORMS = ['Flower', 'Ring', 'Hourglass', 'Bottle', 'Shell', 'Knot'];

const GEO = ROW_GLSL + `
#define PI 3.14159265
uniform sampler2D uRow;
uniform vec2 uHead;
uniform float uForm, uAmp, uSpan, uTime, uFolds;
// how high the net stands at a pitch, for a wave that left "far" (0..1) of its way ago
vec2 note(float pitch, float far) {
  float a = far * uSpan;
  float b = 0.05 + 0.05 * far;
  return 0.4 * row(uRow, uHead, pitch, a + b) + 0.3 * (row(uRow, uHead, pitch, a) + row(uRow, uHead, pitch, a + 2.0 * b));
}
float soft(float x) { return sqrt(x * x + 0.0025) - 0.05; }
// position, height of the wave (0..1), pitch, struck, how much is left of the net here (0 = dissolved)
void wire(vec2 uv, out vec3 pos, out vec4 inf) {
  float a = uv.x * 2.0 * PI, keep = 1.0, m; vec2 l; vec3 p;
  // the scale runs up and down again around the net, once or in several folds
  float pitch = 0.5 - 0.5 * cos(a * uFolds);
  pitch = mix(pitch, acos(clamp(1.0 - 2.0 * pitch, -1.0, 1.0)) / PI, 0.6);
  if (uForm < 0.5) {
    // a flower: rings run from the heart to a rim that ruffles like silk
    float r = clamp(uv.y, 0.0, 1.0), rr = r * r;
    pitch = mix(0.45, pitch, smoothstep(0.0, 0.22, r));
    l = note(pitch, r); m = l.x * smoothstep(0.03, 0.3, r) * (1.0 - 0.3 * r);
    float ruf = sin(a * uFolds * 2.0 + uTime * 0.32 + r * 2.6) * 0.55 + sin(a * 3.0 - uTime * 0.23 + 1.0) * 0.45;
    float R = 3.0 * r * (1.0 - 0.12 * rr);
    p = vec3(cos(a) * R, 1.35 * rr - 1.0 * rr * rr + 0.52 * rr * r * ruf - 0.35, sin(a) * R);
    p.y += 0.66 * uAmp * m;
    keep = 1.0 - smoothstep(0.55, 1.0, r);
  } else if (uForm < 1.5) {
    // a ring: waves are born on the inside and roll over it to the outer edge
    float b = (uv.y * 2.0 - 1.0) * PI, k = soft(b) / PI;
    l = note(pitch, k * 0.8); m = l.x * (1.0 - 0.75 * smoothstep(0.35, 1.0, k));
    float t = 0.52 + 0.05 * sin(a * 3.0 + uTime * 0.3) + 0.03 * sin(b * 2.0 + a * 2.0 - uTime * 0.4) + 0.52 * uAmp * m;
    float R = 1.28 - cos(b) * t;
    p = vec3(cos(a) * R, sin(b) * t, sin(a) * R);
  } else if (uForm < 2.5) {
    // an hourglass: waves leave the waist, up and down
    float h = uv.y * 2.0 - 1.0, k = soft(h);
    float tw = a + h * 1.3 + uTime * 0.05;
    l = note(pitch, k); m = l.x * (0.3 + 0.7 * smoothstep(0.0, 0.35, k)) * (1.0 - 0.3 * k);
    // both ends open out like a bell and lie flat before they dissolve
    float R = sqrt(0.10 + 5.6 * h * h * (0.35 + 0.65 * abs(h))), sh = 1.35 * log(3.2 * h + sqrt(10.24 * h * h + 1.0)) / 1.8799;
    float flat_ = smoothstep(0.1, 0.8, abs(h)), wv = 0.40 * uAmp * m;
    R += wv * (1.0 - flat_);
    p = vec3(cos(tw) * R, sh + sign(h) * (wv * flat_ * -0.9 + 0.10 * h * h * sin(a * 4.0 + uTime * 0.3)), sin(tw) * R);
    keep = 1.0 - smoothstep(0.55, 1.0, abs(h));
  } else if (uForm < 3.5) {
    // Klein's bottle in its figure-eight form: go around once and you are on the other side
    float b = (uv.y * 2.0 - 1.0) * PI, c = cos(b * 0.5), s = sin(b * 0.5);
    l = note(pitch, soft(b) / PI); m = l.x * (1.0 - 0.6 * smoothstep(0.5, 1.0, abs(b) / PI));
    float g = 0.60 * (1.0 + 0.05 * sin(b * 2.0 + uTime * 0.35)) + 0.42 * uAmp * m;
    float sx = sin(a) * g, sy = sin(2.0 * a) * g;
    float R = 1.32 + c * sx - s * sy;
    p = vec3(cos(b) * R, s * sx + c * sy, sin(b) * R);
  } else if (uForm < 4.5) {
    // a shell: each turn three times the last, waves enter at the mouth and wind inward
    float t = (1.0 - uv.y) * 5.6 * PI, s = 1.55 * exp(-t * 0.1685);
    float k = 1.0 - exp(-t * 0.115);
    l = note(pitch, k * 0.95); m = l.x * smoothstep(0.0, 0.5, t);
    float q = 0.5 + 0.035 * sin(a * 2.0 + uTime * 0.3 + t) + 0.22 * uAmp * m;
    float R = s * (1.0 + q * cos(a) * 0.98), w = t + 0.35;
    p = vec3(cos(w) * R + 0.2, sin(w) * R - 0.08, s * q * sin(a) * 1.05);
    keep = smoothstep(0.0, 0.9, t) * smoothstep(0.03, 0.10, s);
  } else {
    // a trefoil knot: one endless tube, waves run both ways around it
    float t = uv.y * 2.0 * PI, d = (uv.y * 2.0 - 1.0), c3 = cos(3.0 * t), s3 = sin(3.0 * t), c2 = cos(2.0 * t), s2 = sin(2.0 * t);
    float R = 1.12 + 0.52 * c3;
    vec3 c = vec3(R * c2, 0.62 * s3, R * s2), T = normalize(vec3(-1.56 * s3 * c2 - 2.0 * R * s2, 1.86 * c3, -1.56 * s3 * s2 + 2.0 * R * c2));
    vec3 N = vec3(c3 * c2, s3, c3 * s2); N = normalize(N - T * dot(N, T)); vec3 B = cross(T, N);
    float k = (sqrt(d * d + 0.0004) - 0.02);
    l = note(pitch, k); m = l.x * (1.0 - 0.65 * smoothstep(0.5, 1.0, k));
    float q = 0.235 + 0.02 * sin(t * 6.0 + a + uTime * 0.5) + 0.27 * uAmp * m;
    p = c + (N * cos(a) + B * sin(a)) * q;
  }
  pos = p; inf = vec4(m, pitch, l.y, keep);
}
`;
const TONE = `
uniform vec3 uBg, uLow, uHigh, uGlow, uAt;
uniform float uDist, uLight, uBody, uGhost, uDew;
vec3 tone(float p) { return p < 0.5 ? mix(uLow, uGlow, smoothstep(0.02, 0.5, p)) : mix(uGlow, uHigh, smoothstep(0.5, 0.98, p)); }
`;
const INK = TONE + `
vec4 ink(vec2 uv, vec3 pos, vec4 inf, vec3 nrm, float dist, out float width) {
  float face = abs(dot(nrm, normalize(uEye - pos)));
  float near = clamp((uDist + 1.7 - dist) / 3.4, 0.0, 1.0);
  float crest = inf.x * inf.x;
  // threads crowd together where the net turns away from you, so they give way there
  float lit = (0.30 + 2.0 * crest + 0.6 * inf.z * inf.x) * mix(0.28, 1.0, smoothstep(0.0, 0.55, face)) * mix(0.35, 1.0, near * near);
  bead = uDew * (0.8 + 3.5 * crest + 3.0 * inf.z) * step(0.99, uGhost);
  vec3 c = tone(inf.y); c = mix(c, vec3(1.0, 0.96, 0.92), 0.28 * smoothstep(0.35, 1.0, crest));
  width = mix(0.8, 1.7, near) * (0.85 + 0.9 * crest);
  float a = inf.w * inf.w * uGhost;
  return vec4(c * lit * (0.5 + 0.9 * uLight) * a, a * 0.45);
}
`;
const SKIN = TONE + `
vec4 skin(vec2 uv, vec3 pos, vec4 inf, vec3 n, vec3 v) {
  float face = abs(dot(n, v)), rim = pow(1.0 - min(face, 0.999), 3.0);
  if (dot(n, v) < 0.0) n = -n;
  vec3 key = normalize(vec3(0.35, 0.8, 0.45)), hv = normalize(v + key);
  // silk: a soft sheen across the weave
  float sheen = pow(max(dot(n, hv), 1e-3), 12.0), lamb = 0.5 + 0.5 * dot(n, key);
  vec3 t = tone(inf.y);
  vec3 c = uBg * 0.35 + t * (0.022 * lamb * lamb + 0.10 * sheen + 0.10 * rim + 0.24 * inf.x * inf.x);
  return vec4(c, uBody * inf.w * inf.w);
}
`;
const SKY = `
uniform vec3 uBg, uLow, uHigh, uGlow;
uniform float uTime;
uniform vec2 uYP;
vec3 sky(vec3 d, vec2 p) {
  float r = length(p * vec2(0.8, 1.0));
  vec3 c = uBg * (1.0 - 0.6 * smoothstep(0.1, 1.0, r)) + uGlow * 0.035 * exp(-r * r * 5.0);
  float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1.0, 1.0));
  // fine dust far behind the net
  vec2 g = vec2(az * cos(el), el) * 34.0, id = floor(g), h = hash22(id + 3.0), q = fract(g) - 0.2 - 0.6 * h;
  float big = hash12(id + 31.0), px = 34.0 / (uRes.y * uFoc);
  c += mix(uGlow, vec3(1.0), 0.5) * step(0.72, big) * smoothstep(0.02 + px * 1.5, 0.0, length(q)) * (0.04 + 0.3 * pow(max(big - 0.72, 0.0) / 0.28, 5.0)) * smoothstep(1.35, 1.1, abs(el));
  return c;
}
`;

const palettes: Palette[] = [
  // background, low notes, high notes, between
  { id: 'violet', name: 'Violet', colors: ['#0a0712', '#ff7a9c', '#8fb4ff', '#a96cf0'], dark: true },
  { id: 'teal', name: 'Teal', colors: ['#040c10', '#f2c078', '#6fe0ff', '#35b8a0'], dark: true },
  { id: 'amber', name: 'Amber', colors: ['#0d0806', '#ff6238', '#ffe3a8', '#f0963c'], dark: true },
  { id: 'paper', name: 'Moonlight', colors: ['#0a0f1c', '#a8bbe8', '#f4efe0', '#6f8fd0'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#100710', '#ff5f7e', '#ffd0b8', '#d85aa8'], dark: true },
  { id: 'moss', name: 'Moss', colors: ['#070c08', '#e0b860', '#c8f0b0', '#6aa860'], dark: true },
];

/** How each form likes to be looked at: distance, tilt, start angle, threads around, rings along */
const VIEW = [
  { d: 4.5, tilt: 0.66, yaw: 0.6, around: 150, along: 60, su: 300, sv: 150, y: 0.05, body: 0.8 },
  { d: 5.0, tilt: 0.72, yaw: 0.3, around: 132, along: 44, su: 260, sv: 130, y: 0, body: 0.85 },
  { d: 5.0, tilt: 0.34, yaw: 0.2, around: 108, along: 84, su: 220, sv: 200, y: 0, body: 0.75 },
  { d: 5.6, tilt: 0.62, yaw: 0.9, around: 64, along: 128, su: 170, sv: 260, y: 0, body: 0.8 },
  { d: 5.2, tilt: 0.10, yaw: 0.35, around: 64, along: 170, su: 150, sv: 400, y: 0, body: 0.92 },
  { d: 4.9, tilt: 0.95, yaw: 0.2, around: 28, along: 220, su: 72, sv: 460, y: 0, body: 0.9 },
];

class Mesh implements ArtworkInstance {
  private w: Wires;
  private relief = new Relief(2.8, 0.05, 0.32);
  private rows: Trail;
  private aspect = 1.6;
  private spin = 0; private turn = 0.1; private t = 0;
  private c = palettes[0].colors.map(lin);
  constructor(private ctx: ArtContext) {
    this.w = new Wires(ctx, 'mesh', { geometry: GEO, ink: INK, skin: SKIN, sky: SKY, normals: true });
    this.rows = new Trail(ctx.gl);
  }
  resize(w: number, h: number) { this.aspect = w / h; this.w.resize(w, h); }
  setPalette(p: Palette) { this.c = p.colors.map(lin); }
  render(f: Frame, out: Target) {
    const P = f.params, h = this.relief, form = Math.max(0, Math.min(5, Math.round(P.form ?? 0))), V = VIEW[form], dt = Math.min(f.dt, 0.1);
    h.update(f); h.shape(f.realDt);
    this.rows.push(h.rows, dt);
    this.t += dt * f.motion;
    this.turn = env(this.turn, (P.spin ?? 0.4) * (0.10 + 0.22 * h.energy), f.realDt, 1.2, 1.6);
    this.spin += this.turn * dt * f.motion;
    const c = this.c, body = P.veil ?? 0.6, dist = V.d * (1.55 - 0.95 * (P.zoom ?? 0.5)) / (f.orbit.zoom ?? 1);
    // pitch can go all the way over the top and underneath, never through the pole
    const tilt = Math.max(-1.5, Math.min(1.5, V.tilt + 1.2 * ((P.tilt ?? 0.5) - 0.5) + f.orbit.pitch * 1.1));
    const eye = orbitEye([0, V.y, 0], dist, V.yaw + this.spin * (form === 4 ? 0 : 1) + (form === 4 ? 0.5 * Math.sin(this.spin * 0.9) : 0) + f.orbit.yaw, tilt);
    const foc = 1.22 * Math.min(1, this.aspect / 1.12);
    const k = this.ctx.preview ? 0.5 : [0.6, 0.75, 1, 1][Math.max(0, Math.min(3, this.ctx.tier))], dens = 0.45 + 1.0 * (P.threads ?? 0.5);
    const even = (x: number) => Math.max(8, 2 * Math.round(x / 2));
    const around = even(V.around * dens * (this.ctx.preview ? 0.55 : 1)), along = even(V.along * dens * (this.ctx.preview ? 0.55 : 1));
    const su = Math.round(V.su * k), sv = Math.round(V.sv * k);
    const set = (ghost: number) => (p: Program) => p
      .tex('uRow', this.rows.tex).f('uHead', ...this.rows.head)
      .f('uForm', form).f('uAmp', 0.25 + 1.5 * (P.waves ?? 0.55)).f('uSpan', 6.4 - 4.6 * (P.flow ?? 0.5)).f('uTime', this.t)
      .f('uDist', dist).f('uLight', P.glow ?? 0.5).f('uBody', body * V.body + 0.08).f('uGhost', ghost).f('uDew', 0.9 * (P.dew ?? 0.5)).f('uFolds', Math.round(P.folds ?? 1))
      .v3('uBg', c[0]).v3('uLow', c[1]).v3('uHigh', c[2]).v3('uGlow', c[3]) as unknown as void;
    const w = this.w, closedV = form === 1 || form === 3 || form === 5;
    w.begin({ eye, at: [0, V.y, 0], foc, near: 0.05, far: 40 }, set(1));
    // the far side first, seen faintly through the net
    const ghost = 0.42 * (1 - 0.75 * body);
    w.lines(set(ghost), around, sv, 0, { closed: true, halo: 0, depth: false });
    w.lines(set(ghost), along, su, 1, { closed: closedV, halo: 0, depth: false });
    w.skin(set(1), sv, su, 0);
    w.lines(set(1), around, sv, 0, { closed: true, halo: 0.9, bias: 0.0008, cross: along, crossClosed: closedV });
    w.lines(set(0.8), along, su, 1, { closed: closedV, halo: 0.8, bias: 0.0008 });
    w.end(out);
  }
  dispose() { this.w.dispose(); this.rows.dispose(); }
}

export const mesh: ArtworkDef = {
  id: 'mesh',
  name: 'Mesh',
  collection: 'Line',
  blurb: 'A net of light hanging in space. Every note starts a wave that travels along the net, low notes on one side and high notes on the other.',
  palettes,
  roles: ['Background', 'Low notes', 'High notes', 'Between'],
  tint: 3,
  draggable: true,
  drift: 0.35,
  controls: [
    { id: 'form', label: 'Form', hint: 'The shape the net is bent into', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'waves', label: 'Waves', hint: 'How far the notes lift the net', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'flow', label: 'Flow', hint: 'How fast the waves travel', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'threads', label: 'Threads', hint: 'How finely the net is woven', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'folds', label: 'Folds', hint: 'How often the scale from low to high repeats around the net', min: 1, max: 6, step: 1, default: 1 },
    { id: 'dew', label: 'Dew', hint: 'Drops of light where the threads cross', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'glow', label: 'Glow', hint: 'How brightly the threads shine', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'veil', label: 'Veil', hint: 'An open net you look through, or closed silk', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'spin', label: 'Turn', hint: 'How fast the net turns', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look from the side or from above', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'zoom', label: 'Zoom', hint: 'Step back or come close', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.13, vignette: 0.2, lift: [0.003, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Mesh(ctx),
  variants: [
    { name: 'Flower', params: { form: 0, folds: 3 }, palette: 'violet' },
    { name: 'Ring', params: { form: 1, folds: 2 }, palette: 'teal' },
    { name: 'Hourglass', params: { form: 2, folds: 2 }, palette: 'amber' },
    { name: 'Bottle', params: { form: 3 }, palette: 'rose' },
    { name: 'Shell', params: { form: 4 }, palette: 'paper' },
    { name: 'Knot', params: { form: 5 }, palette: 'moss' },
  ],
};
