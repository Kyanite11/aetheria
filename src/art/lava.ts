// Lava Lamp: warm wax in a slow liquid. Every blob is a bell-shaped field; where the fields add up
// to more than 1 there is wax, so blobs stretch toward each other, neck, merge and let go by themselves.
// The surface is solved in depth per pixel (two Newton steps), so the wax is round and lit in 3D.
// Each blob belongs to a pitch: a struck note warms it, it glows and rises, cools and sinks. Bass lifts the big wax.

import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { env } from '../audio/features';
import { Hear } from './lib/hear';

const palettes: Palette[] = [
  // background, liquid, low wax, high wax, hot
  { id: 'dusk', name: 'Dusk', colors: ['#070918', '#1f2a72', '#5a4fd0', '#e588c4', '#ffdccb'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#14060c', '#5a1430', '#c42a1c', '#f58a2c', '#ffd98a'], dark: true },
  { id: 'apricot', name: 'Plum and apricot', colors: ['#0e0716', '#431a63', '#b8306e', '#ff8d6b', '#ffe0a8'], dark: true },
  { id: 'lagoon', name: 'Lagoon', colors: ['#03121b', '#0b4a5c', '#d8452f', '#ffab58', '#ffe9b8'], dark: true },
  { id: 'honey', name: 'Honey', colors: ['#0f0b06', '#4d3410', '#b8620f', '#f2bd45', '#fff0b4'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#04110e', '#0e4a3c', '#1f9a68', '#c8dc78', '#fff3bd'], dark: true },
];

const MAX = 48;
const WAX = PRELUDE + `
uniform vec4 uV;          // aspect, units per pixel, stickiness, count
uniform vec4 uB[${MAX}];  // place, radius, glow
uniform vec4 uS[${MAX}];  // direction, drawn out behind (+) or ahead (-), pitch
uniform vec3 uBg, uLiq, uLow, uHigh, uHot;
uniform vec4 uLamp;       // where the warm light sits (xy), how far it reaches, how strong
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * vec2(uV.x, 1.0) * uV.w;
  float k = uV.z, Z = 0.0, f0 = 0.0, edge = 0.0, heat = 0.0, hue = 0.0, core = 0.0;
  vec3 halo = vec3(0.0), g = vec3(0.0);
  float gz = 0.0;
  for (int pass = 0; pass < 3 + uZero_; pass++) {
    float F = 0.0, dF = 0.0, h = 0.0, c = 0.0, co = 0.0; vec2 dg = vec2(0.0);
    for (int i = 0; i < ${MAX} + uZero_; i++) {
      vec4 b = uB[i];
      if (b.z <= 0.0) break;
      vec4 s = uS[i];
      vec2 d = p - b.xy, n = s.xy, t = vec2(-n.y, n.x);
      // round in front, drawn out behind: the way a drop moves
      float al = dot(d, n), sl = 1.0 / (al * s.z < 0.0 ? 1.0 + abs(s.z) : 1.0), sc = 1.0 + 0.22 * abs(s.z); al *= sl;
      float ir = 1.0 / (b.z * b.z), back = al * s.z < 0.0 ? al * al * ir : 0.0;
      sc *= 1.0 + 0.45 * abs(s.z) * back / (1.0 + back);     // the tail gets thinner
      float ac = dot(d, t) * sc;
      float q = (al * al + ac * ac) * ir;
      float w = exp(k * (1.0 - q - Z * ir));
      F += w; dF += w * ir;
      dg += w * ir * (n * al * sl + t * ac * sc);
      h += w * b.w; c += w * s.w; co += w * b.w / (1.0 + 2.2 * q + 2.2 * q * q);
      if (pass == 0) { float y = 1.0 + 0.3 * q; halo += mix(uLow, uHigh, s.w) * b.w / (y * y * y); }
    }
    F = max(F, 1e-12);
    float f = log(F);
    if (pass == 0) { f0 = f; edge = f / max(2.0 * k * length(dg) / F * uV.y * uV.w, 1e-6); if (f < 0.0) { heat = h / F; hue = c / F; core = co / F; g = vec3(dg, 0.0); break; } }
    if (pass < 2) Z = max(0.0, Z + f * F / max(k * dF, 1e-6));
    heat = h / F; hue = c / F; core = co / F; g = vec3(dg, dF);
  }
  float z = sqrt(Z);
  // the liquid: deep at the edges, warm where the lamp shines into it, tinted by the wax that glows in it
  vec2 lp = (p - uLamp.xy) / uLamp.z;
  float lit = exp(-dot(lp, lp));
  vec3 col = mix(uBg, uLiq, 0.10 + 0.62 * lit * uLamp.w) + halo * 0.055;
  if (edge > -1.0) {
    vec3 N = normalize(vec3(g.xy, g.z * z) + vec3(0.0, 0.0, 1e-5));
    vec3 wax = mix(uLow, uHigh, smoothstep(0.0, 1.0, hue));
    float mx = max(wax.r, max(wax.g, wax.b));
    vec3 deep = wax * (wax / mx);
    vec2 toL = uLamp.xy - p; toL /= max(length(toL), 0.25);
    float wrap = 0.5 + 0.5 * dot(N, normalize(vec3(toL, 0.55)));         // light from the lamp, soft around the body
    float sky = 0.5 + 0.5 * dot(N, normalize(vec3(-0.35, 0.75, 0.6)));
    float thin = pow(1.0 - N.z, 2.0);                                    // thin wax lets the light through
    vec3 body = deep * (0.05 + 0.55 * wrap * wrap * (0.45 + 0.75 * lit)) + wax * thin * (0.10 + 0.35 * lit) + deep * 0.07 * sky * sky;
    // warmth from inside: brightest where the wax is thick
    float hc = core * 1.5; hc = 1.25 * hc / (0.55 + hc);
    vec3 warm = mix(wax, uHot, clamp(hc * 0.75, 0.0, 0.85));
    body += wax * heat * (0.18 + 0.35 * N.z) + warm * hc * (0.10 + 0.65 * N.z * N.z);
    float sp = pow(max(0.0, dot(N, normalize(vec3(-0.42, 0.62, 0.9)))), 34.0);
    body += mix(uHot, vec3(1.0), 0.25) * sp * 0.10;
    col = mix(col, body, smoothstep(-0.8, 0.8, edge));
  }
  fragColor = vec4(col, 1.0);
}`;

const FORMS = ['Tank', 'Column', 'Wall', 'Beads', 'Drips'];
const fr = (x: number) => x - Math.floor(x);

class Lava implements ArtworkInstance {
  private p: Program; private hear = new Hear(0.3, 0.5);
  private B = new Float32Array(MAX * 4); private S = new Float32Array(MAX * 4);
  // per blob: height 0..1, speed, temperature, glow; and the pool: lift and its speed
  private h = new Float32Array(MAX); private v = new Float32Array(MAX); private T = new Float32Array(MAX); private g = new Float32Array(MAX); private used = new Float32Array(MAX); private spent = new Uint8Array(MAX);
  private pl = new Float32Array(8); private pv = new Float32Array(8); private pg = new Float32Array(8);
  private t = 0;
  constructor(private ctx: ArtContext, private pal: Palette) {
    this.p = ctx.program('lava.wax', WAX);
    // begin in the middle of things, not with everything on the floor
    for (let i = 0; i < MAX; i++) { this.h[i] = fr(i * 0.7549 + i * i * 0.137 + 0.2) * 0.75; this.T[i] = 0.35 + 0.6 * fr(i * 0.382); this.spent[i] = (i >> 1) % 2; }
  }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const H = this.hear, P = f.params, rest = f.rest ?? 0, dt = Math.min(f.dt, 0.05), rdt = f.realDt; H.update(f);
    const form = Math.round(P.form), a = f.aspect, gl = this.ctx.gl, port = a < 1;
    this.t += dt * (0.6 + 0.5 * H.energy);
    const n = Math.min(MAX - 8, Math.max(3, Math.round(P.count * (port ? 0.7 : 1)))), size = (0.7 + 0.6 * P.wax) * (port ? 0.72 : 1);
    let mh = 0; for (let k = 0; k < 64; k++) mh += H.hit[k] / 64;
    const heatUp = 0.35 + 1.3 * P.heat, B = this.B, S = this.S; B.fill(0);
    let o = 0;
    const put = (x: number, y: number, r: number, glow: number, dx: number, dy: number, st: number, pitch: number) => {
      if (o >= MAX) return; const j = o++ * 4;
      B[j] = x; B[j + 1] = y; B[j + 2] = r; B[j + 3] = glow; S[j] = dx; S[j + 1] = dy; S[j + 2] = st; S[j + 3] = pitch;
    };
    // the big wax, moved by the bass: a slow spring, so it swells up and settles
    const pools = form === 2 ? 0 : form === 1 ? 3 : 6;
    for (let i = 0; i < pools; i++) {
      const pi = (0.22 * (i + 0.5)) / pools, want = 0.55 * H.at(pi) + 0.6 * H.hitAt(pi);
      this.pv[i] += (26 * (want - this.pl[i]) - 6.5 * this.pv[i]) * dt; this.pl[i] += this.pv[i] * dt;
      this.pg[i] = env(this.pg[i], 0.2 * H.at(pi) + 0.5 * H.hitAt(pi) * H.hitAt(pi), rdt, 0.07, 0.8);
      const L = this.pl[i], u = (i + 0.5) / pools, sw = Math.sin(this.t * 0.33 + i * 2.1), glow = 0.10 + this.pg[i];
      if (form === 1) put((u - 0.5) * 0.62 + 0.04 * sw, -1.16 + 0.05 * sw + 0.30 * L, 0.42 * (0.9 + 0.12 * P.wax), glow, 0, 1, 0, 0.05);
      else { const top = form === 4 ? -1 : 1; put((u * 2 - 1) * (a + 0.1) + 0.06 * sw, top * (-1.27 + 0.05 * sw + 0.40 * L), 0.50 * (port ? 0.62 : 1), glow, 0, 1, 0, 0.02 + 0.10 * u); }
    }
    // how much wax is on its way up: one big low blob at a time, and never more than a quarter of the others
    const lows = Math.max(1, Math.round(n * 0.3)), most = Math.max(1, Math.round((n - lows) * 0.27)); let upLow = 0, upRest = 0;
    for (let i = 0; i < n; i++) if (!this.spent[i] && this.h[i] > 0.1 && this.v[i] > 0.02) { if (i < lows) upLow++; else upRest++; }
    for (let i = 0; i < n; i++) {
      const r1 = fr(i * 0.61803 + 0.13), r2 = fr(i * 0.41421 + 0.37), u = (i + 0.5) / n, x0 = 0.04 + 0.94 * u, pi = pools ? 0.17 + 0.81 * u : x0; // the lowest notes belong to the big wax
      // a pitch that never rests stops surprising its blob, so it can cool and come back down
      const raw = Math.min(1, Math.max(0, H.hitAt(pi) - 0.16 - 0.6 * mh) * 1.9), hit = Math.max(0, raw - 0.85 * this.used[i]), sp = H.at(pi) * (1 - this.used[i]);
      this.used[i] = env(this.used[i], raw, rdt, 3, 5);
      this.g[i] = env(this.g[i], Math.max(1.05 * hit + 0.25 * raw, 0.32 * sp), rdt, 0.045, 0.75);
      // warm wax is lighter than the liquid, cool wax heavier; a little lamp heat at the bottom keeps it going in silence
      const h = this.h[i], lamp = (h < 0.2 ? 0.30 + 0.25 * r2 : 0.05) * (0.7 + 0.7 * rest);
      // rising wax keeps its warmth; up at the top it cools, and then it sinks all the way
      const loss = 0.17 + 1.6 * Math.max(0, h - 0.45 - 0.3 * r1) + (this.v[i] < 0 ? 0.35 : 0) + (h < 0.12 ? 0.25 : 0);
      // every blob has its own ceiling; once there it is spent, and no note can hold it up until it has been down again
      if (form !== 2) { if (h > 0.50 + 0.42 * r1) this.spent[i] = 1; else if (h < 0.10) this.spent[i] = 0; } else this.spent[i] = 0;
      const warm = this.spent[i] ? 0 : 1;
      this.T[i] = Math.min(1.1, this.T[i] + dt * (warm * (hit * 4 * heatUp * Math.max(0.15, 1.1 - 0.85 * h) + 0.12 * sp * heatUp + lamp) - this.T[i] * (warm ? loss : 1.5)));
      if (form !== 2 && warm && h < 0.10 && (i < lows ? upLow >= 1 : upRest >= most)) this.T[i] = Math.min(this.T[i], 0.44); // it waits its turn, glowing
      else if (warm && h < 0.10 && this.T[i] > 0.5) { if (i < lows) upLow++; else upRest++; }
      const up = this.T[i] - 0.42, want = up > 0 ? Math.min(0.42, up * 0.6) * Math.min(1, (1.02 - h) * 4) : Math.max(-0.12 - 0.09 * r2, up * 0.5) * Math.min(1, (h + 0.02) * 5);
      this.v[i] = env(this.v[i], want, dt, 0.28, 0.6); this.h[i] = Math.min(1.05, Math.max(-0.05, h + this.v[i] * dt));
      const st = Math.max(-0.12, Math.min(0.8, this.v[i] * 2.4)), sway = Math.sin(this.t * (0.21 + 0.13 * r1) + i * 1.7) * 0.5 + Math.sin(this.t * 0.13 + i * 4.1) * 0.5;
      const hh = this.h[i], out1 = Math.min(1, Math.max(0, (hh - 0.02) * 5)), glow = 0.10 + (0.20 * Math.min(1, this.T[i]) - 0.04) * out1 + this.g[i];
      // low notes are big, high ones small
      const hue = form === 2 ? u : 0.08 + (u - 0.08) * out1; // it takes its own color as it leaves the big wax
      const r = size * (0.215 - 0.115 * Math.pow(u, 0.8)) * (0.86 + 0.28 * r2);
      if (form === 0) put((x0 * 2 - 1) * (a - 0.16) + 0.05 * sway, -1.0 + 1.78 * hh, r, glow, 0, 1, st, hue);
      else if (form === 1) put((r1 - 0.5) * 0.62 + 0.07 * sway, -0.98 + 1.8 * hh, r * 1.05, glow, 0, 1, st, hue);
      else if (form === 2) {
        // a full wall: spread evenly by the golden ratio, every blob drifting around its own place
        const y = fr(i * 0.61803 + 0.4), big = Math.sqrt((2 * a * 2.2) / n);
        put((u * 2 - 1) * (a + 0.08) + 0.3 * big * sway, -1.1 + 2.2 * y + (hh - 0.3) * 0.6, size * big * (0.34 + 0.22 * r2), glow, 0, 1, st * 0.6, hue);
      } else if (form === 3) put((r1 * 2 - 1) * (a - 0.06) + 0.05 * sway, -1.0 + 1.9 * hh, r * 0.62, glow, 0, 1, st, hue);
      else put((x0 * 2 - 1) * (a - 0.12) + 0.03 * sway, 1.02 - 1.6 * hh, r * 0.85, glow, 0, -1, 0.2 + 1.3 * Math.max(0, hh) + Math.max(0, st), hue);
    }
    const c = this.pal.colors.map(lin), p = this.p.use(), z = 1 / (P.zoom * (f.orbit.zoom ?? 1)), low = 0.85 + 0.15 * H.low;
    p.f('uV', a, 2 / this.hOf(out), 1.1 + 2.6 * (1 - P.stick), z)
      .f('uLamp', 0, form === 4 ? 1.15 : -1.15, form === 1 ? 1.15 : 1.55, (0.35 + 1.1 * P.glow) * low)
      .v3('uBg', c[0]).v3('uLiq', c[1]).v3('uLow', c[2]).v3('uHigh', c[3]).v3('uHot', c[4]);
    gl.uniform4fv(p.loc('uB[0]'), B); gl.uniform4fv(p.loc('uS[0]'), S);
    blit(gl, out);
  }
  private hOf(t: Target) { return t.h; }
  dispose() {}
}

export const lava: ArtworkDef = {
  id: 'lava', name: 'Lava Lamp', collection: 'Form',
  blurb: 'Warm wax in a slow liquid. Every blob has its own pitch: a struck note warms it, so it glows and rises, then cools and sinks. Bass lifts the big wax.',
  palettes, roles: ['Background', 'Liquid', 'Low wax', 'High wax', 'Hot'], tint: 3,
  controls: [
    { id: 'form', label: 'Form', hint: 'How the wax is arranged', min: 0, max: 4, step: 1, default: 2, hidden: true, format: (v) => FORMS[Math.round(v)] ?? '' },
    { id: 'count', label: 'Blobs', hint: 'How many blobs share the notes', min: 6, max: 38, step: 1, default: 24 },
    { id: 'wax', label: 'Wax', hint: 'How big the blobs are', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'stick', label: 'Stickiness', hint: 'How readily blobs reach for each other and merge', min: 0, max: 1, step: 0.01, default: 0.85 },
    { id: 'heat', label: 'Heat', hint: 'How high a note lifts its blob', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'glow', label: 'Lamp', hint: 'How brightly the lamp shines into the liquid', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or farther away', min: 0.95, max: 1.8, step: 0.01, default: 1, group: 'camera' },
  ],
  finish: { grain: 0.035, bloom: 0.1, vignette: 0.18, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1.05 },
  create: (ctx) => new Lava(ctx, palettes[0]),
  variants: [
    { name: 'Wall', params: { form: 2, count: 24, wax: 0.5, stick: 0.85 }, palette: 'dusk' },
    { name: 'Tank', params: { form: 0, count: 15, wax: 0.75, stick: 0.65 }, palette: 'ember' },
    { name: 'Column', params: { form: 1, count: 12, wax: 0.6, stick: 0.5 }, palette: 'lagoon' },
    { name: 'Drips', params: { form: 4, count: 14, wax: 0.7, stick: 0.7 }, palette: 'honey' },
    { name: 'Beads', params: { form: 3, count: 30, stick: 0.4 }, palette: 'jade' },
  ],
};
