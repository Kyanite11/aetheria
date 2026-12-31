// Slipstream — racing low over a land made of lines of light. The land is the
// music: low notes rise on the left, high notes on the right, as peaks on the
// skyline that rush toward you and past. Every struck note also sends a light
// racing ahead of you along its line.

import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import type { Program, Target } from '../gl/core';
import { env } from '../audio/features';
import { Relief, ROW_GLSL, Trail, Wires, type Camera } from './lib/vectorwire';
import type { V3 } from './lib/solid';

const MODES = ['Vector Chase', 'Canyon', 'Light Ribbons', 'Tube', 'Two Skies', 'Dawn Pass'];
/** Trail rows are laid down per distance flown: 60 rows = this many units. */
const REACH = 8;

const GEO = ROW_GLSL + `
uniform sampler2D uLand, uBeam;
uniform vec2 uLandHead, uBeamHead;
uniform float uMode, uWide, uRelief, uCurve, uBirth, uLanes, uFar, uClear, uCalm;
uniform vec4 uPh, uPh2;   // where along the road we are, as phases (so hours of flight never lose precision)
float depthOf(float v) { return 0.6 + 20.0 * v + (uFar - 20.6) * v * v * v * v; }
vec2 bend(float z) {
  return vec2(5.2 * (sin(uPh.x + z * 0.047) - sin(uPh.x)) + 2.4 * (sin(uPh.y + z * 0.083) - sin(uPh.y)),
              1.5 * (sin(uPh.z + z * 0.061) - sin(uPh.z))) * uCurve;
}
vec2 land(float pitch, float z, float blur) {
  // new land is born at uBirth and comes toward you with the flight
  float a = (uBirth - z) / ${REACH.toFixed(1)};
  return 0.5 * row(uLand, uLandHead, pitch, a) + 0.25 * (row(uLand, uLandHead, pitch, a - blur) + row(uLand, uLandHead, pitch, a + blur));
}
float roll(float x, float z) { return sin(uPh2.x + z * 0.21 + x * 0.34) * sin(uPh2.y + z * 0.13 - x * 0.23); }
void wire(vec2 uv, out vec3 pos, out vec4 inf) {
  float z = depthOf(clamp(uv.y, -0.01, 1.0)), s = uv.x * 2.0 - 1.0, x, y, m, pitch, k;
  float blur = 0.042 + 0.0009 * z;
  float behind = exp(-max(z - uBirth, 0.0) / 11.0), settle = mix(0.42, 1.0, smoothstep(3.0, 24.0, z)) * behind;
  vec2 b = bend(z), l;
  if (uMode < 0.5 || uMode > 4.5) {
    // open land with a clear way through the middle
    x = s * (19.0 + 15.0 * s * s); k = abs(x);
    pitch = 0.5 + sign(x) * max(k - uClear, 0.0) / 44.0;
    l = land(pitch, z, blur); m = l.x;
    float way = smoothstep(uClear * 0.7, uClear * 0.7 + 6.5, k), edge = 1.0 - smoothstep(24.0, 34.0, k);
    y = (m * 9.0 * uRelief * settle * (0.05 + 0.95 * way) * edge + (0.42 + 0.35 * uRelief) * (1.0 + 2.6 * uCalm) * (0.5 + 0.5 * roll(x, z)) * way);
    if (uMode > 4.5) y += (1.4 * way + 3.4 * smoothstep(5.0, 26.0, k)) * (0.75 + 0.25 * roll(x * 0.7 + 3.0, z * 0.8)) * behind * uRelief;
    inf = vec4(m * way, pitch, l.y, s);
    if (k < uClear) inf.y = 0.05;
  } else if (uMode < 1.5) {
    // a canyon: a flat floor between two walls, each wall as high as its music
    k = abs(s); float t = smoothstep(0.0, 1.0, max(k - 0.16, 0.0) / 0.84);
    pitch = s < 0.0 ? 0.46 - 0.44 * t : 0.54 + 0.44 * t;
    l = land(pitch, z, blur); m = l.x;
    vec2 rim = land(s < 0.0 ? 0.2 : 0.75, z, blur * 1.5);
    float wall = t * t * (3.0 - 2.0 * t), high = 3.2 + 8.0 * rim.x * uRelief * settle + 0.7 * roll(s * 3.0, z);
    x = sign(s) * (min(k, 0.16) / 0.16 * 1.9 + 2.6 * pow(max(t, 1e-4), 0.62) + 8.0 * pow(max(t - 0.62, 0.0), 1.4) - 2.1 * m * uRelief * settle * wall * (1.0 - wall) * 3.0);
    y = wall * high + m * 1.6 * uRelief * settle * t * smoothstep(0.75, 1.0, t);
    inf = vec4(m * (0.25 + 0.75 * t), k < 0.16 ? 0.05 : pitch, l.y, s);
  } else if (uMode < 2.5) {
    // ribbons of light weaving through empty space
    float n = 9.0, f = clamp(uv.x, 0.0, 0.9999) * n, i = floor(f), w = fract(f) - 0.5, h = fract(i * 0.618 + 0.13);
    pitch = clamp((i + 0.5 + w * 0.6) / n, 0.0, 1.0);
    l = 0.5 * (land(pitch, z, 0.03 + blur) + land(pitch, z, 0.09 + blur)); m = l.x;
    float ang = i / n * 6.2832 + 0.6 * sin(uPh2.x * 1.0 + z * 0.05 + h * 6.28), rad = (3.6 + 3.2 * h + 1.1 * sin(uPh2.y + z * 0.09 + h * 9.0)) ;
    float tw = ang + 1.5708 + 1.1 * sin(uPh2.x + z * 0.11 + h * 12.0);
    float amp = 2.6 * m * uRelief * settle;
    x = cos(ang) * (rad + amp) * 1.35 + cos(tw) * w * (1.0 + 1.1 * m);
    y = 1.2 + sin(ang) * (rad + amp) * 0.86 + sin(tw) * w * (1.0 + 1.1 * m);
    inf = vec4(m, pitch, l.y, w);
  } else if (uMode < 3.5) {
    // a tube: low notes underneath, high notes overhead, bulging into the way
    float an = s * 3.14159265; k = abs(s);
    pitch = 0.03 + 0.94 * k;
    l = land(pitch, z, blur); m = l.x;
    float R = 4.1 + 0.3 * sin(an * 3.0 + uPh2.x + z * 0.1) - 2.7 * m * uRelief * mix(0.75, 1.0, settle) * (0.75 + 0.25 * cos(an * 2.0));
    x = sin(an) * R * 1.12; y = 1.35 - cos(an) * R;
    inf = vec4(m, pitch, l.y, s);
  } else {
    // two skies: the low notes under you, the high notes above you
    float up = step(0.0, s), q = (up > 0.5 ? s * 2.0 - 1.0 : s * 2.0 + 1.0);
    x = q * 32.0;
    pitch = up > 0.5 ? 0.98 - 0.46 * abs(q) : 0.02 + 0.46 * abs(q);
    l = land(pitch, z, blur); m = l.x;
    float way = smoothstep(0.8, 6.0, abs(x)), edge = 1.0 - smoothstep(0.7, 1.0, abs(q));
    y = m * 4.6 * uRelief * settle * (0.12 + 0.88 * way) * edge + 0.7 * roll(x + up * 9.0, z) * way;
    y = up > 0.5 ? 6.4 - y : y - 1.2;
    inf = vec4(m, pitch, l.y, abs(q));
  }
  pos = vec3(x * uWide + b.x, y + b.y, -z);
}
`;

const INK = `
uniform vec3 uLow, uHigh, uGlow;
uniform float uLight, uBeams, uSpeedT;
vec3 tone(float p) { vec3 m = uGlow * 1.3; return p < 0.5 ? mix(uLow, m, smoothstep(0.12, 0.62, p)) : mix(m, uHigh, smoothstep(0.38, 0.88, p)); }
vec4 ink(vec2 uv, vec3 pos, vec4 inf, vec3 nrm, float dist, out float width) {
  float z = -pos.z, lane = floor(uv.x * uLanes), h1 = hash12(vec2(lane, 3.7)), h2 = hash12(vec2(lane, 9.1));
  // lights racing ahead: a struck note leaves from under you and flies to the skyline along its line
  float v = 24.0 + 16.0 * h1;
  float on = step(0.62, h2);
  float beam = row(uBeam, uBeamHead, clamp(inf.y + (h1 - 0.5) * 0.02, 0.0, 1.0), z / v).y;
  beam = beam * beam * (3.0 - 2.0 * beam) * on;
  // quiet traffic that is always there, so the speed can be felt
  float c = fract((z - uSpeedT * (7.0 + 9.0 * h2)) / (26.0 + 20.0 * h1) + h2 * 7.0);
  float far = smoothstep(uFar * 0.42, uFar * 0.95, z), near = smoothstep(0.7, 3.4, z);
  float traffic = c * c * c * c * c * smoothstep(1.0, 0.985, c) * step(0.72, h1);
  float crest = inf.x * inf.x;
  float lit = 0.13 + 0.06 * uLight + 1.5 * crest + 0.6 * inf.z * inf.x + 0.35 * traffic;
  if (uMode > 1.5 && uMode < 2.5) { lit = 0.16 + 1.5 * inf.x + 0.5 * traffic; float e = abs(inf.w) * 2.0; lit *= 0.55 + 0.9 * e * e; }
  vec3 col = tone(inf.y) * lit * (0.55 + 0.75 * uLight);
  col = mix(col, uGlow * lit * 0.9, far * 0.6);
  vec3 hot = mix(tone(inf.y), vec3(1.0, 0.95, 0.88), 0.22);
  col += hot * beam * uBeams * 2.3;
  float a = near * (1.0 - far);
  if (uMode < 0.5 || uMode > 3.5) a *= 1.0 - smoothstep(0.72, 1.0, abs(inf.w));
  width = clamp(8.5 / z, 0.62, 3.4) * (0.75 + 0.7 * crest + 1.1 * beam * uBeams);
  return vec4(col * a, a * 0.6);
}
`;

const SKY = ROW_GLSL + `
uniform sampler2D uBeam;
uniform vec2 uBeamHead;
uniform vec3 uBg, uLow, uHigh, uGlow;
uniform float uMode, uTime, uWide, uBirth, uDawn, uClear;
vec3 sky(vec3 d, vec2 p) {
  float el = asin(clamp(d.y, -1.0, 1.0)), az = atan(d.x, -d.z);
  // the glow sits behind the skyline, stronger where the music is
  float x = tan(clamp(az, -1.2, 1.2)) * uBirth / uWide, k = abs(x);
  float pitch = 0.5 + x / 44.0;
  float e = max(el, 0.0) + max(-el, 0.0) * 1.6;
  float live = 0.0;
  for (int i = 0; i < 7 + uZero_; i++) live += row(uBeam, uBeamHead, pitch + (float(i) - 3.0) * 0.035, 0.05 + abs(float(i) - 3.0) * 0.12).x * 0.143;
  float mid = exp(-az * az * 2.4);
  vec3 tint = mix(uLow, uHigh, smoothstep(-0.55, 0.55, az));
  vec3 c = uBg * (1.0 - 0.35 * smoothstep(0.0, 0.9, e));
  c += uGlow * (0.30 + 0.12 * uDawn) * exp(-e * mix(8.5, 3.6, uDawn)) * (0.35 + 0.65 * mid);
  if (uMode > 1.5 && uMode < 3.5) { float r = length(vec2(az, el)); c = uBg * 0.8 + uGlow * 0.5 * exp(-r * 6.0) + uGlow * 0.035 * exp(-r * 1.2); }
  if (uMode > 1.5 && uMode < 3.5) { tint = uGlow; e += 0.6; }
  c += tint * 0.10 * (0.6 + 0.4 * uDawn) * exp(-e * 2.6);
  if (uMode < 0.5 || uMode > 4.5) c += mix(tint, uGlow, 0.4) * 0.5 * live * live * exp(-e * 7.5);
  // stars, each a soft round point, thinning out toward the glow
  vec2 g = vec2(az, el) * 46.0, id = floor(g);
  vec2 h = hash22(id + 7.0), q = fract(g) - 0.2 - 0.6 * h;
  float big = hash12(id + 31.0), tw = 0.7 + 0.3 * sin(uTime * (0.3 + big) + big * 40.0);
  float px = 46.0 / (uRes.y * uFoc), r = 0.018 + 0.03 * big * big;
  float st = step(0.80, h.x * 0.6 + big * 0.55) * smoothstep(r + px * 1.4, r * 0.3, length(q)) * tw;
  c += mix(vec3(1.0, 0.95, 0.9), tint, 0.35) * st * (0.12 + 0.6 * big * big * big) * smoothstep(0.10, 0.45, uMode > 1.5 && uMode < 2.5 ? abs(el) + 0.15 : el) * (1.0 - 0.75 * uDawn);
  return c;
}
`;

const SKIN = `
uniform vec3 uBg, uLow, uHigh, uGlow;
uniform float uMode, uFar, uBody, uDawn, uLanes;
vec4 skin(vec2 uv, vec3 pos, vec4 inf, vec3 n, vec3 v) {
  float z = -pos.z, face = abs(dot(n, v));
  float far = smoothstep(uFar * 0.35, uFar * 0.97, z);
  vec3 tint = inf.y < 0.5 ? mix(uLow, uGlow * 1.3, smoothstep(0.12, 0.62, inf.y)) : mix(uGlow * 1.3, uHigh, smoothstep(0.38, 0.88, inf.y));
  if (uMode > 1.5 && uMode < 2.5) {
    // ribbons are thin, lit silk: brighter where they turn edge-on and where the note passes
    if (fract(uv.x * 9.0) > 1.0 - 9.2 / uLanes) discard;
    float turn = 1.0 - face;
    return vec4(tint * (0.5 + 1.6 * inf.x + 1.4 * turn * turn * turn), (0.05 + 0.26 * inf.x * inf.x) * smoothstep(1.0, 5.0, z) * (1.0 - far));
  }
  // dark polished ground: it mirrors the glow of the skyline where it lies flat to your view
  vec3 r = reflect(-v, n);
  float rim = pow(max(1.0 - face, 1e-3), 4.0), gloss = exp(-abs(r.y) * 5.0) * (0.06 + 0.94 * rim);
  vec3 c = uBg * 0.36 + tint * 0.06 * inf.x * inf.x + mix(tint, uGlow, 0.65) * gloss * (0.16 + 0.12 * uDawn);
  c = mix(c, uGlow * 0.30 + uBg * 0.6, smoothstep(12.0, uFar * 0.85, z) * (0.55 + 0.35 * uDawn));
  float a = (1.0 - far) * uBody * smoothstep(0.6, 1.4, z);
  if (uMode < 0.5 || uMode > 3.5) a *= 1.0 - smoothstep(0.72, 1.0, abs(inf.w));
  return vec4(c, a);
}
`;

const palettes: Palette[] = [
  // background, low notes (left), high notes (right), skyline glow
  { id: 'obsidian', name: 'Obsidian', colors: ['#070811', '#ff9a5c', '#6fb4ff', '#c9709a'], dark: true },
  { id: 'vermilion', name: 'Vermilion', colors: ['#0d0608', '#ff5a3c', '#ffc98a', '#c23a3a'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#040b0d', '#3fe0b0', '#ffdf9a', '#2a9aa0'], dark: true },
  { id: 'paper', name: 'Drafting', colors: ['#0a1428', '#e8efff', '#7fb0ff', '#4a78c8'], dark: true },
  { id: 'dawn', name: 'Dawn', colors: ['#1c1830', '#ff8f6b', '#ffd9a8', '#f0a080'], dark: true },
  { id: 'orchid', name: 'Orchid', colors: ['#0b0716', '#b07cff', '#ff9ecb', '#6a4ad0'], dark: true },
];

class Slipstream implements ArtworkInstance {
  private w: Wires;
  private relief = new Relief(2.0, 0.055, 0.55);
  private land: Trail;
  private beam: Trail;
  private dist = 0; private speed = 6; private traffic = 0;
  private aspect = 1.6;
  private c = palettes[0].colors.map(lin);
  private bank = 0;
  private calm = 0;
  constructor(private ctx: ArtContext) {
    this.w = new Wires(ctx, 'slipstream', { geometry: GEO, ink: INK, skin: SKIN, sky: SKY });
    this.land = new Trail(ctx.gl); this.beam = new Trail(ctx.gl);
  }
  resize(w: number, h: number) { this.aspect = w / h; this.w.resize(w, h); }
  setPalette(p: Palette) { this.c = p.colors.map(lin); }
  private bend(z: number, curve: number): [number, number] {
    const a = this.dist * 0.047, b = this.dist * 0.083, c = this.dist * 0.061 + 1;
    return [(5.2 * (Math.sin(a + z * 0.047) - Math.sin(a)) + 2.4 * (Math.sin(b + z * 0.083) - Math.sin(b))) * curve, 1.5 * (Math.sin(c + z * 0.061) - Math.sin(c)) * curve];
  }
  render(f: Frame, out: Target) {
    const P = f.params, h = this.relief, mode = Math.round(P.mode ?? 0), rest = f.rest ?? 0;
    h.update(f); h.shape(f.realDt);
    // with the music gone, the land settles into slow rolling hills
    this.calm = env(this.calm, rest, f.realDt, 3, 1.5);
    // the flight: faster with the phrase, never on a single beat
    const want = (3.2 + 15 * (P.speed ?? 0.5)) * (0.5 + 0.55 * h.energy + 0.25 * f.audio.energySlow) * (1 - 0.6 * rest);
    this.speed = env(this.speed, want, f.realDt, 0.9, 1.4);
    const step = this.speed * Math.min(f.dt, 0.1) * f.motion;
    this.dist += step; this.traffic += Math.min(f.dt, 0.1) * f.motion * (0.5 + 0.6 * h.energy);
    this.land.push(h.rows, step / REACH);
    this.beam.push(h.rows, f.realDt);

    const curve = 1.5 * (P.curves ?? 0.5), wide = Math.max(0.42, Math.min(1, this.aspect / 1.35)) * (mode === 0 || mode >= 4 ? 0.75 + 0.5 * (P.width ?? 0.5) : 0.8 + 0.4 * (P.width ?? 0.5));
    const far = 88, birth = mode === 3 ? 26 : mode === 1 ? 30 : 33;
    const TAU = Math.PI * 2, ph = (k: number, o = 0) => (this.dist * k + o) % TAU;
    const c = this.c, tilt = P.altitude ?? 0.35;
    // the camera rides the road, looks into the bend and leans with it
    const soft = (x: number, m: number) => m * Math.tanh(x / m);
    const yaw = soft(f.orbit.yaw, 0.55), up = Math.max(0, tilt + 0.6 * f.orbit.pitch);
    const inside = mode === 2 || mode === 3 || mode === 4;
    const eyeY = inside ? 1.25 + (up - 0.35) * 1.6 : (mode === 5 ? 1.7 : 1.15) + 3.4 * up;
    const [lx, ly] = this.bend(11, curve), [ax] = this.bend(5, curve), [bx] = this.bend(17, curve);
    this.bank = env(this.bank, soft((bx - 2 * lx + ax) * 0.085, 0.4), f.realDt, 0.4, 0.4);
    const tx = lx * 0.8 + Math.tan(yaw) * 11, down = inside ? (up - 0.35) * 2.4 : 0.5 + 3.4 * up;
    const cam: Camera = {
      eye: [0, eyeY, 0], at: [tx, eyeY + ly * 0.8 - down, -11],
      up: [Math.sin(-this.bank), Math.cos(this.bank), 0] as V3,
      foc: (0.62 + 0.62 * (P.zoom ?? 0.45)) * (f.orbit.zoom ?? 1), near: 0.3, far: 140,
      shift: [0, inside ? 0 : 0.03],
    };
    const lanes = this.ctx.preview ? 84 : [110, 150, 210, 240][Math.max(0, Math.min(3, this.ctx.tier))], segs = this.ctx.preview ? 110 : this.ctx.tier < 1 ? 150 : 230;
    const count = mode === 2 ? Math.round(lanes * 0.8 / 9) * 9 : mode === 3 ? Math.round(lanes * 0.3) * 2 : lanes;
    const set = (p: Program) => p
      .tex('uLand', this.land.tex).tex('uBeam', this.beam.tex).f('uLandHead', ...this.land.head).f('uBeamHead', ...this.beam.head)
      .f('uMode', mode).f('uWide', wide).f('uRelief', 0.35 + 1.1 * (P.height ?? 0.6)).f('uCurve', curve).f('uBirth', birth).f('uLanes', count).f('uFar', far)
      .f('uClear', mode === 5 ? 2.6 : 1.5)
      .f('uPh', ph(0.047), ph(0.083), ph(0.061, 1), 0).f('uPh2', ph(0.21), ph(0.13), 0, 0)
      .f('uTime', f.time).f('uSpeedT', this.traffic).f('uLight', P.glow ?? 0.5).f('uBeams', P.beams ?? 0.7).f('uCalm', this.calm)
      .f('uDawn', mode === 5 ? 1 : 0).f('uBody', 1)
      .v3('uBg', c[0]).v3('uLow', c[1]).v3('uHigh', c[2]).v3('uGlow', c[3]) as unknown as void;
    this.w.begin(cam, set);
    // the skin shares its columns with the lines, so no line ever sinks into it
    this.w.skin(set, segs, count, 0, mode !== 2);
    this.w.lines(set, count, segs, 0, { halo: 1 });
    this.w.end(out);
  }
  dispose() { this.w.dispose(); this.land.dispose(); this.beam.dispose(); }
}

export const slipstream: ArtworkDef = {
  id: 'slipstream',
  name: 'Slipstream',
  collection: 'Line',
  blurb: 'You race low over a land made of lines of light. Notes rise as peaks on the skyline, low ones left and high ones right, and rush toward you, while each new note sends a light racing ahead along its line.',
  palettes,
  roles: ['Background', 'Low notes', 'High notes', 'Skyline'],
  tint: 1,
  draggable: true,
  controls: [
    { id: 'mode', label: 'Track', hint: 'The land you fly through', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => MODES[Math.round(v)] ?? '' },
    { id: 'height', label: 'Height', hint: 'How high the notes rise', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'speed', label: 'Speed', hint: 'How fast you fly', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'beams', label: 'Chasing lights', hint: 'How bright the lights are that each note sends ahead', min: 0, max: 1, step: 0.01, default: 0.7 },
    { id: 'glow', label: 'Line light', hint: 'How brightly the lines glow', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'width', label: 'Width', hint: 'How far apart the lines run', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'curves', label: 'Curves', hint: 'How much the way bends, and how far you lean into it', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'altitude', label: 'Altitude', hint: 'Skim the ground or fly high above it', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
    { id: 'zoom', label: 'Zoom', hint: 'A wide view or a closer one', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.12, vignette: 0.2, lift: [0.003, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Slipstream(ctx),
  variants: [
    { name: 'Vector Chase', params: { mode: 0 }, palette: 'obsidian' },
    { name: 'Canyon', params: { mode: 1, height: 0.6, curves: 0.6 }, palette: 'vermilion' },
    { name: 'Light Ribbons', params: { mode: 2, speed: 0.55, beams: 0.8 }, palette: 'orchid' },
    { name: 'Tube', params: { mode: 3, speed: 0.55, curves: 0.7 }, palette: 'jade' },
    { name: 'Two Skies', params: { mode: 4, height: 0.6 }, palette: 'paper' },
    { name: 'Dawn Pass', params: { mode: 5, height: 0.6, speed: 0.35, altitude: 0.5 }, palette: 'dawn' },
  ],
};
