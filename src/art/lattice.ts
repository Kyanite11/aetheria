// Lattice — woven sculptures of crossing loops around a flat disc, on
// lib/print. Every loop is a pitch (low to high and back round): it swells and
// grows bolder as it plays, and a struck note runs round it as a bright bead of
// ink. The far side of the weave passes behind the disc, the near side in front.

import type { Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Print, TAU, clamp01, ease, legible, mixc } from './lib/print';

const palettes: Palette[] = [
  // background, disc, lattice, orbit lines
  { id: 'dusk', name: 'Dusk', colors: ['#3a3647', '#f39a1f', '#f3e9d6', '#f3e9d6'], dark: true },
  { id: 'deco', name: 'Brick', colors: ['#e9dcc0', '#d4482d', '#1e2a36', '#1e2a36'] },
  { id: 'navy', name: 'Navy', colors: ['#16233a', '#f2c14e', '#f4ecdc', '#f2c14e'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#2a1a22', '#e86a7a', '#ffe8d6', '#ffe8d6'], dark: true },
  { id: 'brick', name: 'Brick', colors: ['#c4472b', '#f0b548', '#fbeed8', '#fbeed8'] },
];
const NPT = 132;

class Lattice implements ArtworkInstance {
  private p: Print;
  private hear = new Hear(0.42, 0.7);
  private pal = palettes[0];
  private spin = 0; private orbA = 0.6; private orbB = 2.6; private t = 0;
  private pts = new Float32Array(NPT * 6);
  constructor(ctx: ArtContext) { this.p = new Print(ctx, 'lattice', 90000); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const h = this.hear, P = f.params, A = f.aspect, p = this.p, c = this.pal.colors.map(lin), form = Math.round(P.form ?? 0); h.update(f);
    const dt = f.dt * f.motion; this.t += dt; this.spin += dt * (0.05 + 0.1 * h.energy); this.orbA += dt * (0.08 + 0.7 * h.low * h.low); this.orbB -= dt * (0.06 + 0.8 * h.high * h.high);
    const W = Math.min(1, 0.26 + 0.6 * A), R = 0.37 * W * (0.78 + 0.44 * (P.size ?? 0.5)) * (f.orbit.zoom ?? 1), reach = 0.3 + 1.4 * (P.reach ?? 0.5), n = Math.round((24 + 24 * (P.count ?? 0.5)) * (form === 3 ? 1.5 : 1)), cx = form === 1 ? A * 0.46 : A / 2, dx = form === 1 ? A * 0.46 + 0.2 * Math.min(1, A) : cx, cy = form === 0 ? 0.52 : 0.5, dy = form === 0 ? 0.37 : form === 1 ? 0.62 : 0.5;
    const discR = [0.215, 0.27, 0.19, 0.17][form] * W * (0.85 + 0.3 * (P.size ?? 0.5)) * (1 + 0.04 * h.low);
    p.begin(f, out, c[0]);
    const orbit = (r: number, a: number, v: number, dot: number[]) => { p.ink(c[3], 0.55 + 0.45 * v); p.ring(cx, 0.5, r, 0.0009 + 0.0016 * v); p.ink(dot); p.disc(cx + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0.0085 + 0.004 * v); };
    const o1 = 0.465 * W, o2 = 0.435 * W; if (form !== 1) orbit(o1, this.orbA, h.low, c[1]); if (form === 0 || form === 2) orbit(o2, this.orbB, h.high, c[2]);
    const yaw = f.orbit.yaw * 0.8, cy0 = Math.cos(yaw), sy0 = Math.sin(yaw), tilt = [0.62, 0.2, 1.12, 0.66][form] + f.orbit.pitch * 0.6, ct = Math.cos(tilt), st = Math.sin(tilt), Q = this.pts;
    const front = legible(c[1], c[2], c[0]), weave = (near: boolean) => {
      for (let i = 0; i < n; i++) {
        const u = i / n, phi = this.spin + u * TAU, pitch = 1 - Math.abs(u * 2 - 1), v = 0.4 * h.at(pitch) + 0.3 * (h.at(pitch - 0.035) + h.at(pitch + 0.035)), hit = h.hitAt(pitch), loud = v * Math.min(1, 0.35 + v), r = R * (0.86 + 0.2 * reach * loud);
        let any = false;
        for (let k = 0; k < NPT; k++) {
          const th = (k / NPT) * TAU, C = Math.cos(th), S = Math.sin(th); let x = 0, y = 0, z = 0;
          if (form === 0) { const lx = r * (0.6 + 0.5 * C), lz = r * 0.34 * S; x = lx * Math.cos(phi) - lz * Math.sin(phi); z = lx * Math.sin(phi) + lz * Math.cos(phi); y = r * 0.5 * S + 0.16 * R; }
          else if (form === 1) { const w = 0.24 + 0.86 * Math.pow(Math.abs(S), 1.4), q = phi + S * 1.1; x = C * r * w * Math.cos(q); z = C * r * w * Math.sin(q); y = S * r * 1.12; }
          else if (form === 2) { // two families of true circles on a torus (Villarceau's)
            const a = 0.72 * r, b = 0.36 * r, s = Math.sqrt(a * a - b * b), fl = i % 2 ? 1 : -1, X = a * C, Y = fl * (b + a * S); x = X * s / a * Math.cos(phi) - Y * Math.sin(phi); z = X * s / a * Math.sin(phi) + Y * Math.cos(phi); y = b * C; }
          else { const e = r * 0.44 * C, g = r * 0.17 * S, tw = u * Math.PI + this.spin * 0.4, a = e * Math.cos(tw) - g * Math.sin(tw), b = e * Math.sin(tw) + g * Math.cos(tw), lx = r * 0.76 + a; x = lx * Math.cos(phi); z = lx * Math.sin(phi); y = b; }
          const xr = x * cy0 - z * sy0, zr = x * sy0 + z * cy0, yy = y * ct + zr * st, zz = -y * st + zr * ct, d = clamp01(0.5 - zz / (R * 2));
          // the bead: a struck note going round its loop
          let b = (k / NPT - this.t * 0.22 - i * 0.382) % 1; if (b < 0) b += 1; const bead = hit * Math.exp(-Math.pow((b - 0.5) / 0.11, 2)) * Math.min(1, reach);
          const o = k * 6; Q[o] = cx + xr; Q[o + 1] = cy + yy; Q[o + 2] = (0.0007 + 0.0007 * d + 0.0017 * loud * reach) * (0.7 + 0.3 * W) + 0.0032 * bead; const side = near ? ease(0.5, 0.56, d) : 1; Q[o + 3] = (0.34 + 0.66 * d) * side; Q[o + 4] = bead; if (side > 0) any = true;
        }
        if (!any) continue;
        for (let k = 0; k < NPT; k++) { const o = k * 6; p.to(Q[o], Q[o + 1], Q[o + 2], Q[o + 3], clamp01(Q[o + 4] * 1.4)); } p.stroke(true);
      }
    };
    const strike = legible(c[0], c[1], c[2]);
    p.ink(c[2], 1, mixc(c[2], strike, 0.85)); weave(false); p.flush();
    p.ink(c[1]); p.disc(dx, dy, discR); p.flush();
    p.clipDisc(dx, dy, discR); p.ink(front); weave(true); p.flush(); p.noClip();
    p.finish(P.border ?? 0, this.pal.dark ? mixc(c[0], c[2], 0.9) : mixc(c[0], [1, 1, 1], 0.3), c[2]);
  }
  dispose() { this.p.dispose(); }
}

export const lattice: ArtworkDef = {
  id: 'lattice',
  name: 'Lattice',
  collection: 'Poster',
  blurb: 'Woven sculptures of crossing loops around a flat disc. Every loop is a pitch: it swells as it plays, and a struck note runs round it.',
  palettes,
  roles: ['Background', 'Disc', 'Lattice', 'Orbits'],
  tint: 1,
  controls: [
    { id: 'form', label: 'Sculpture', hint: 'Woven structure', min: 0, max: 3, step: 1, default: 0, hidden: true, format: (v) => ['Bowl', 'Hourglass', 'Halo', 'Mobius'][Math.round(v)] ?? '' },
    { id: 'reach', label: 'Swell', hint: 'How far a loop grows when its note plays', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'count', label: 'Loops', hint: 'An open weave or a dense one', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Scale', hint: 'Size of the sculpture', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'border', label: 'Border', hint: 'Width of the paper around the picture', min: 0, max: 1, step: 0.01, default: 0 },
  ],
  finish: { grain: 0.06, bloom: 0, vignette: 0.1, lift: [0.004, 0.004, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Lattice(ctx),
  drift: 0.5,
  draggable: true,
  variants: [
    { name: 'Woven Bowl', params: { form: 0 }, palette: 'dusk' },
    { name: 'Hourglass Spire', params: { form: 1 }, palette: 'deco' },
    { name: 'Crown Halo', params: { form: 2 }, palette: 'navy' },
    { name: 'Mobius Weave', params: { form: 3 }, palette: 'rose' },
  ],
};
