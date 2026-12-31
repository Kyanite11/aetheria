// Tunnel — the spectrum drawn as a ring at the centre, every frame. The past
// rings stream outward toward you, so you travel down a tunnel made of the
// music you just heard. Bass sits at the bottom of the ring and highs at the
// top (pitch is height); each beat's ring is drawn a little stronger and
// travels outward as a visible wave.

import type { ArtContext, ArtworkDef, Frame, Palette } from './types';
import { FlowArt, type Warp } from './lib/flow';
import { Hear } from './lib/hear';
import { env, SPEC_N } from '../audio/features';

const RING = 220;

const palettes: Palette[] = [
  // background, low (bass), high (treble)
  { id: 'dusk', name: 'Dusk', colors: ['#0b0810', '#ff9a62', '#b98cff'], dark: true },
  { id: 'deep', name: 'Deep field', colors: ['#04060c', '#5fb8ff', '#e3f0ff'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#0d0706', '#ff5a3c', '#ffd28a'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#050b0a', '#2fd6a0', '#e8ffd9'], dark: true },
  { id: 'gold', name: 'Gilded', colors: ['#0a0806', '#e6a855', '#f6efe0'], dark: true },
];

class Tunnel extends FlowArt {
  private hear = new Hear(0.2, 0.5);
  private sm = new Float32Array(SPEC_N);
  private now = new Float32Array(RING * 2);
  private was = new Float32Array(RING * 2);
  private cut = 0;
  private first = true;
  private zoom = 1.5;
  private pts: number[] = [];
  private spin = 0;
  private driftT = 0;
  private hit = 0;
  constructor(ctx: ArtContext) { super(ctx, 'tunnel', palettes[0]); }
  protected warp(f: Frame): Warp {
    const a = f.audio;
    const lively = 0.4 + f.shared.lively * 1.2;
    const speed = f.params.speed ?? 0.5;
    const warpMode = Math.round(f.params.warp ?? 0);
    this.driftT += f.dt * (0.28 + 0.25 * a.energySlow);
    const cx = this.aspect / 2 + (warpMode === 3 ? Math.sin(this.driftT) * 0.12 * this.aspect : 0);
    const cy = 0.5 + (warpMode === 3 ? Math.cos(this.driftT * 0.77) * 0.1 : 0);
    this.zoom = 1.12 + (0.5 + 1.6 * a.energyFast * lively) * (0.4 + speed);
    return {
      // the music drives you down the tunnel; silence lets you drift
      zoom: this.zoom,
      rot: 0.05 + 0.3 * (a.centroid - 0.5) * lively + 1.6 * (f.params.twist ?? 0),
      dx: 0, dy: 0,
      flow: warpMode === 3 ? 0.055 : 0.015,
      flowScale: warpMode === 3 ? 2.4 : 3,
      keep: 0.02 + 0.22 * (f.params.trail ?? 0.5),
      soften: 0.02,
      sharp: 0.75,
      swirl: warpMode === 1 ? (0.42 + 0.45 * a.energySlow) : 0,
      ripple: warpMode === 2 ? (0.045 + 0.05 * a.energyFast * lively) : 0,
      rippleFreq: 20,
      cx, cy,
      glow: 0.22,
    };
  }
  /** Loudness around the half ring, m 0 (bass) .. 1 (highs): a smooth curve through the pitches, level at both ends so the halves join without a corner. */
  private curve(src: Float32Array, m: number) {
    const N = SPEC_N, p = Math.pow(m, 1.15) * (N - 1), i = Math.floor(p), t = p - i;
    const at = (k: number) => src[k < 0 ? -k : k > N - 1 ? 2 * (N - 1) - k : k];
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), t2 = t * t, t3 = t2 * t;
    // cubic B-spline: rounder than the raw bins, never overshoots
    return (a * (1 - 3 * t + 3 * t2 - t3) + b * (4 - 6 * t2 + 3 * t3) + c * (1 + 3 * t + 3 * t2 - 3 * t3) + d * t3) / 6;
  }
  protected draw(f: Frame) {
    const a = f.audio;
    const lively = 0.4 + f.shared.lively * 1.2;
    const N = SPEC_N;
    this.hear.update(f);
    for (let k = 0; k < N; k++) this.sm[k] = env(this.sm[k], 0.45 * a.spectrum[k] + 0.62 * this.hear.spec[k], f.realDt, 0.03, 0.14);
    this.hit = env(this.hit, a.kick, f.realDt, 0.03, 0.12);
    this.spin += f.dt * 0.04;
    const warpMode = Math.round(f.params.warp ?? 0);
    const cx = this.aspect / 2 + (warpMode === 3 ? Math.sin(this.driftT) * 0.12 * this.aspect : 0);
    const cy = 0.5 + (warpMode === 3 ? Math.cos(this.driftT * 0.77) * 0.1 : 0);
    const R0 = 0.07 + 0.035 * (f.params.size ?? 0.5);
    const depth = 0.078 * lively;
    const shape = Math.round(f.params.shape ?? 0);
    const sides = Math.round(f.params.sides ?? 6), cornered = shape === 1 || shape === 2 || shape === 4;
    // as many points as make every corner fall exactly on one of them, so no corner is ever cut
    const M = cornered ? Math.round(RING / sides) * sides : RING;
    if (M !== this.cut) { this.cut = M; this.first = true; }
    // colour: bass end warm, treble end cool; the whole ring leans with the music's brightness
    const lo = this.col(1), hi = this.col(2);
    const c = a.centroid;
    const ca = lo.map((x, i) => x + (hi[i] - x) * c * 0.35);
    const cb = lo.map((x, i) => x + (hi[i] - x) * (0.65 + c * 0.35));
    // how far the ring moved since the last frame: fill the gap, so its trail is a surface and not a stack of thin lines
    let move = 0;
    for (let i = 0; i <= M; i++) { const r = this.curve(this.sm, i / M) * depth; this.now[i] = r; move = Math.max(move, Math.abs(r - this.was[i])); }
    const travel = Math.log(this.zoom) * Math.max(f.dt, 1e-4);
    const steps = this.first ? 1 : Math.min(6, Math.max(1, Math.ceil((move + (R0 + depth * 0.5) * travel) / (this.px * 1.7))));
    this.first = false;
    // the same light per second on a 30, 60 or 144 Hz screen
    const per = Math.min(2, Math.max(0.35, f.realDt * 60)) * (warpMode === 1 ? 0.72 : 1);
    // cornered rings start with a corner at the bottom, so they stand the same left and right, like the music in them
    // two mirrored halves, each from the bass at the bottom to the highs at the top
    for (const side of [1, -1]) for (let st = 1; st <= steps; st++) {
      const q = st / steps, pts = this.pts, out = Math.exp(travel * (1 - q)); // where that ring has travelled to by now
      pts.length = 0;
      let len = 0, px0 = 0, py0 = 0;
      for (let i = 0; i <= M; i++) {
        const m = i / M;
        const th = -Math.PI / 2 + side * m * Math.PI + this.spin;
        // the ring's shape: circle, polygon, web, dots, star or harmonic
        let shapeK = 1;
        if (shape === 1 || shape === 2) {
          const seg = (Math.PI * 2) / sides;
          const u = ((side * m * Math.PI + 100 * Math.PI) % seg) - seg / 2;
          shapeK = Math.cos(Math.PI / sides) / Math.cos(u);
        } else if (shape === 4) {
          // star polygon: alternating crisp peaks and recessed valleys
          const seg = (Math.PI * 2) / sides;
          const u = Math.abs((((side * m * Math.PI + 100 * Math.PI) % seg) / seg) * 2 - 1);
          shapeK = 0.68 + 0.56 * u;
        }
        const r = (R0 * shapeK + this.was[i] + (this.now[i] - this.was[i]) * q) * out;
        const x = cx + Math.cos(th) * r, y = cy + Math.sin(th) * r;
        if (i) len += Math.hypot(x - px0, y - py0);
        px0 = x; py0 = y;
        // a pitch that was just struck burns brighter, and the tunnel carries that light away as a rail
        const lit = this.curve(this.hear.hit, m);
        const al = per * (0.3 + 0.16 * this.hit + 0.62 * lit) / Math.pow(steps, 0.8);
        pts.push(x, y, this.px * (1.1 + 0.5 * this.hit + 1.1 * lit), shape === 3 ? al * Math.min(1, Math.max(0, (Math.abs(Math.sin(m * Math.PI * 24)) - 0.45) * 5)) : al);
      }
      this.line(pts, ca, cb, 0.85, 4, 1 / Math.max(len, 1e-3));
    }
    this.was.set(this.now);
    if (shape === 2 || shape === 4) {
      // web / star: radial spokes from every corner that stream into long luminous rails
      for (let k = 0; k < sides; k++) {
        const part = k / sides, m = part <= 0.5 ? part * 2 : 2 - part * 2, th = -Math.PI / 2 + this.spin + part * Math.PI * 2;
        const r0 = R0 * (shape === 4 ? 1.24 : 1) + this.curve(this.sm, m) * depth, r1 = r0 * 1.38;
        const pts = this.pts;
        pts.length = 0;
        pts.push(cx + Math.cos(th) * r0, cy + Math.sin(th) * r0, this.px * 0.9, 0.72, cx + Math.cos(th) * r1, cy + Math.sin(th) * r1, this.px * 0.9, 0.18);
        this.line(pts, cb, ca, 0.7, 3, 0);
      }
    }
    if (shape === 5) {
      // harmonic mode: a fine inner waveform ring nested inside the spectrum tunnel
      const pts = this.pts;
      pts.length = 0;
      const W = a.wave.length;
      const rIn = R0 * 0.62;
      const wAmp = 0.022 * lively;
      for (let i = 0; i <= 160; i++) {
        const u = i / 160;
        const th = u * Math.PI * 2 - this.spin * 1.6;
        // read between the samples, and close the ring without a step
        const p = u * (W - 1) * 0.5, wi = Math.floor(p), w0 = a.wave[wi] + (a.wave[Math.min(W - 1, wi + 1)] - a.wave[wi]) * (p - wi), join = Math.min(1, Math.min(u, 1 - u) * 12);
        const r = rIn + w0 * wAmp * join * join * (3 - 2 * join);
        pts.push(cx + Math.cos(th) * r, cy + Math.sin(th) * r, this.px * 0.9, 0.75);
      }
      this.line(pts, cb, ca, 0.7, 3, 0);
    }
  }
}

export const tunnel: ArtworkDef = {
  id: 'tunnel',
  name: 'Tunnel',
  collection: 'Cosmos',
  blurb: 'The spectrum as a ring, every frame. You travel down a tunnel of what you just heard; beats roll outward as waves.',
  palettes,
  roles: ['Background', 'Low', 'High'],
  tint: 1,
  controls: [
    { id: 'shape', label: 'Shape', hint: 'The shape of each ring', min: 0, max: 5, step: 1, default: 0, format: (v) => ['Circle', 'Polygon', 'Web', 'Dots', 'Star', 'Harmonic'][Math.round(v)] ?? '' },
    { id: 'warp', label: 'Warp field', hint: 'How space bends as rings stream past', min: 0, max: 3, step: 1, default: 0, format: (v) => ['Clean', 'Vortex', 'Ripple', 'Drift'][Math.round(v)] ?? '' },
    { id: 'sides', label: 'Sides', hint: 'Corners of polygon, web and star rings', min: 3, max: 12, step: 1, default: 6, format: (v) => String(Math.round(v)) },
    { id: 'speed', label: 'Speed', hint: 'How fast the tunnel carries you', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'trail', label: 'Trail', hint: 'How long rings stay visible as they fly past', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'size', label: 'Ring size', hint: 'Size of the newest ring', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'twist', label: 'Twist', hint: 'How much the tunnel turns as it carries you', min: -0.5, max: 0.5, step: 0.01, default: 0 },
  ],
  finish: { grain: 0.04, bloom: 0.09, vignette: 0.22, lift: [0.003, 0.003, 0.005], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Tunnel(ctx),
  variants: [
    { name: 'Classic', params: { shape: 0, warp: 0, twist: 0, speed: 0.5, trail: 0.5 }, palette: 'dusk' },
    { name: 'Vortex', params: { shape: 0, warp: 1, twist: 0.12, speed: 0.55, trail: 0.78 }, palette: 'gold' },
    { name: 'Hexagon', params: { shape: 1, warp: 0, sides: 6, twist: 0.05 }, palette: 'deep' },
    { name: 'Starlight', params: { shape: 4, warp: 1, sides: 7, twist: -0.08, trail: 0.65 }, palette: 'ember' },
    { name: 'Web', params: { shape: 2, warp: 0, sides: 9, twist: 0.12, trail: 0.42 }, palette: 'jade' },
    { name: 'Harmonic', params: { shape: 5, warp: 2, twist: 0.04, speed: 0.45, trail: 0.68 }, palette: 'dusk' },
    { name: 'Pulse dots', params: { shape: 3, warp: 3, twist: -0.1, trail: 0.45 }, palette: 'deep' },
    { name: 'Square Corridor', params: { shape: 1, warp: 0, sides: 4, twist: 0, size: 0.58, speed: 0.55, trail: 0.68 }, palette: 'gold' },
  ],
};
