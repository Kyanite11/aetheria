// Four boxy cars out of flat panels, for Night Drive.
//
// The look is the wedge era: folded-paper bodies with hard edges, black trim, louvers over the
// back window, tail lights in a grid. Proportions come from real cars of the time (about 4.3 m
// long, 1.14 m high, a 2.4 m wheelbase), but none of these is a copy of one.
//
// Everything is geometry: every lamp cell, slat and strip is its own flat panel, so the shader
// only has to know what a panel is made of.

import { Mesh, cross, norm, sub, type V3 } from './solid';
import type { GL } from '../../gl/core';

// what a panel is made of (1 is a tire)
const FLANK = 0, RIM = 2, TRIM = 3, GLASS = 4, RED = 5, AMBER = 6, WHITE = 7, HEAD = 8, PLATE = 9, PAINT = 10, BAR = 11, INSIDE = 12;

type Row = number[];
export interface CarShape { mesh: Mesh; axles: [number, number, number, number]; length: number; tail: [number, number]; head: [number, number]; }
interface Spec {
  L: number;
  body: Row[];            // z: shoulder x, shoulder y, crease x, crease y, sill x, sill y, floor y
  rake: [number, number]; // how far the tail and the nose lean at the shoulder
  axles: [number, number, number, number]; // rear z, front z, wheel radius, arch radius
  track: [number, number]; // outer face of the tire, its width
  cabin: Row[];           // z, half width, height: from the foot of the back window to the foot of the windshield
  foot: Row[];            // z, half width of the cabin where it meets the body
  sides: Row[];           // side windows: z at the bottom and top of both ends, from and to (0 belt .. 1 roof)
  glass: number[];        // which cabin segments are windows
  doors: number[];        // shut lines
  slats?: [number, number, number, number]; // louvers: from z, to z, how many, half width
}

const at = (t: Row[], z: number, k: number) => {
  const n = t.length - 1; let i = 0; while (i < n - 1 && z > t[i + 1][0]) i++;
  const u = Math.max(0, Math.min(1, (z - t[i][0]) / (t[i + 1][0] - t[i][0]))); return t[i][k] + (t[i + 1][k] - t[i][k]) * u;
};
const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

class Panels {
  v: number[] = []; ix: number[] = [];
  /** One flat panel, and its twin on the other side of the car. */
  flat(p: V3[], part: number, out: V3, both = true) {
    let n = norm(cross(sub(p[1], p[0]), sub(p[p.length - 1], p[0])));
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
    for (const m of both ? [1, -1] : [1]) { const o = this.v.length / 7; for (const q of p) this.v.push(q[0] * m, q[1], q[2], n[0] * m, n[1], n[2], part); for (let i = 2; i < p.length; i++) this.ix.push(o, o + i - 1, o + i); }
  }
  /** A long panel between two edges: round along its length, sharp at both edges. */
  strip(a: V3[], b: V3[], part: number, out: V3, both = true) {
    const N = a.length - 1, ns = a.map((_, i) => { const l = Math.max(0, i - 1), h = Math.min(N, i + 1); let n = norm(cross(sub(b[i], a[i]), sub(mix3(a[h], b[h], 0.5), mix3(a[l], b[l], 0.5)))); if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]]; return n; });
    for (const m of both ? [1, -1] : [1]) { const o = this.v.length / 7; for (let i = 0; i <= N; i++) { for (const q of [a[i], b[i]]) this.v.push(q[0] * m, q[1], q[2], ns[i][0] * m, ns[i][1], ns[i][2], part); if (i) { const k = o + i * 2; this.ix.push(k - 2, k - 1, k, k, k - 1, k + 1); } } }
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, part: number, both = true) {
    const c = (x: number, y: number, z: number): V3 => [x, y, z];
    this.flat([c(x0, y0, z0), c(x1, y0, z0), c(x1, y1, z0), c(x0, y1, z0)], part, [0, 0, -1], both);
    this.flat([c(x0, y0, z1), c(x1, y0, z1), c(x1, y1, z1), c(x0, y1, z1)], part, [0, 0, 1], both);
    this.flat([c(x0, y1, z0), c(x1, y1, z0), c(x1, y1, z1), c(x0, y1, z1)], part, [0, 1, 0], both);
    this.flat([c(x0, y0, z0), c(x1, y0, z0), c(x1, y0, z1), c(x0, y0, z1)], part, [0, -1, 0], both);
    this.flat([c(x0, y0, z0), c(x0, y1, z0), c(x0, y1, z1), c(x0, y0, z1)], part, [-1, 0, 0], both);
    this.flat([c(x1, y0, z0), c(x1, y1, z0), c(x1, y1, z1), c(x1, y0, z1)], part, [1, 0, 0], both);
  }
}

class Body extends Panels {
  zs: number[] = [];
  constructor(private s: Spec) {
    super();
    const N = 30; for (let i = 0; i <= N; i++) this.zs.push(s.L * i / N);
    for (const r of s.body) if (!this.zs.some((z) => Math.abs(z - r[0]) < 0.03)) this.zs.push(r[0]);
    this.zs.sort((a, b) => a - b);
  }
  /** Corner k of the cross-section: 0 floor, 1 sill, 2 crease, 3 shoulder. */
  corner(k: number, z: number): V3 {
    const b = this.s.body, y = k === 0 ? at(b, z, 7) : k === 1 ? at(b, z, 6) : k === 2 ? at(b, z, 4) : at(b, z, 2);
    const x = k === 0 ? at(b, z, 5) * 0.97 : k === 1 ? at(b, z, 5) : k === 2 ? at(b, z, 3) : at(b, z, 1);
    return [x, y, z + this.lean(y, z)];
  }
  private lean(y: number, z: number) {
    const { L, rake } = this.s, a = Math.max(0, 1 - z / 0.7), b = Math.max(0, 1 - (L - z) / 0.9), up = (q: number) => Math.max(0, Math.min(1, (y - at(this.s.body, q, 4)) / (at(this.s.body, q, 2) - at(this.s.body, q, 4))));
    return a * (rake[0] * up(0) + 0.04 * Math.max(0, 0.45 - y) / 0.2) - b * rake[1] * up(L);
  }
  /** A place on the flank at a height, lifted off it a little. */
  flank(z: number, y: number, off = 0): V3 {
    const p = [0, 1, 2, 3].map((k) => this.corner(k, z)); let k = 0; while (k < 2 && y > p[k + 1][1]) k++;
    const q = mix3(p[k], p[k + 1], (y - p[k][1]) / (p[k + 1][1] - p[k][1])); return [q[0] + off, y, q[2]];
  }
  /** A place on the tail (or nose): x free, at a height. */
  end(x: number, y: number, off: number, nose = false): V3 { const z = nose ? this.s.L : 0, q = this.flank(z, y); return [x, y, q[2] + (nose ? off : -off)]; }
  panel(x0: number, x1: number, y0: number, y1: number, off: number, part: number, nose = false, both = true, skew = 0) {
    this.flat([this.end(x0, y0, off, nose), this.end(x1, y0, off, nose), this.end(x1 + skew, y1, off, nose), this.end(x0, y1, off, nose)], part, [0, 0, nose ? 1 : -1], both);
  }
  /** Cabin side: z along, t from the belt (0) to the edge of the roof (1). */
  side(z: number, t: number, off = 0): V3 { const lo: V3 = [at(this.s.foot, z, 1), this.belt(z) - 0.01, z], hi: V3 = [at(this.s.cabin, z, 1), at(this.s.cabin, z, 2), z], p = mix3(lo, hi, t); return [p[0] + off, p[1] + off * 0.4, z]; }
  belt(z: number) { return at(this.s.body, z, 2); }

  shell() {
    const s = this.s, zs = this.zs, out: V3 = [1, 0, 0], line = (k: number) => zs.map((z) => this.corner(k, z));
    this.strip(line(0), line(1), TRIM, out); this.strip(line(1), line(2), FLANK, out); this.strip(line(2), line(3), FLANK, [1, 0.3, 0]);
    // deck and hood, with a slight crown and a fold where the middle begins
    const fold = zs.map((z): V3 => { const p = this.corner(3, z); return [p[0] * 0.72, p[1] + 0.022, p[2]]; });
    this.strip(line(3), fold, PAINT, [0, 1, 0]); this.strip(fold, fold.map((p): V3 => [0, p[1] + 0.006, p[2]]), PAINT, [0, 1, 0]);
    this.strip(line(0), line(0).map((p): V3 => [0, p[1], p[2]]), INSIDE, [0, -1, 0]);
    // both ends
    for (const z of [0, s.L]) for (let k = 0; k < 3; k++) { const a = this.corner(k, z), b = this.corner(k + 1, z); this.flat([[-a[0], a[1], a[2]], a, b, [-b[0], b[1], b[2]]], k ? PAINT : TRIM, [0, 0, z ? 1 : -1], false); }
    for (const z of [0, s.L]) { const a = this.corner(3, z); this.flat([[-a[0], a[1], a[2]], a, [a[0] * 0.72, a[1] + 0.022, a[2]], [-a[0] * 0.72, a[1] + 0.022, a[2]]], PAINT, [0, 0, z ? 1 : -1], false); }
    // shut lines
    for (const z of s.doors) { const y0 = at(s.body, z, 6) + 0.02, y1 = this.belt(z) - 0.012, y = [y0, at(s.body, z, 4), y1]; this.strip(y.map((q) => this.flank(z - 0.006, q, 0.005)), y.map((q) => this.flank(z + 0.006, q, 0.005)), INSIDE, out); }
  }
  /** A strip of trim that runs along the flank, between two heights over the crease. */
  rub(z0: number, z1: number, lo: number, hi: number, part = TRIM) {
    const q: number[] = []; for (let i = 0; i <= 24; i++) q.push(z0 + (z1 - z0) * i / 24); const c = (z: number) => at(this.s.body, z, 4);
    this.strip(q.map((z) => this.flank(z, c(z) + lo, 0.010)), q.map((z) => this.flank(z, c(z) + hi, 0.010)), part, [1, 0, 0]);
  }
  arches(part: number, wide = 0.028) {
    const [r, f, , R] = this.s.axles, wr = this.s.axles[2], M = 18;
    for (const zc of [r, f]) {
      const ring = (rad: number, off: number) => { const o: V3[] = []; for (let i = 0; i <= M; i++) { const a = -0.12 + (Math.PI + 0.24) * i / M, z = zc + Math.cos(a) * rad, y = wr + Math.sin(a) * rad; const p = this.flank(Math.max(0.02, Math.min(this.s.L - 0.02, z)), Math.min(y, this.belt(z) - 0.008)); o.push([p[0] + off, Math.min(y, this.belt(z) - 0.008), z]); } return o; };
      this.strip(ring(R - 0.004, wide), ring(R + 0.035, wide), part, [1, 0, 0]); this.strip(ring(R + 0.035, wide), ring(R + 0.062, 0.001), part, [1, 0.5, 0]); this.strip(ring(R - 0.004, wide), ring(R - 0.004, -0.12), INSIDE, [0, -1, 0]);
    }
  }
  top() {
    const s = this.s, c = s.cabin;
    for (let i = 1; i < c.length; i++) {
      const [z0, x0, y0] = c[i - 1], [z1, x1, y1] = c[i], P = (e: number, t: number, off = 0): V3 => { const n = norm([0, z1 - z0, -(y1 - y0)]); return [e * (x0 + (x1 - x0) * t) , y0 + (y1 - y0) * t + n[1] * off, z0 + (z1 - z0) * t + n[2] * off]; };
      const n: V3 = [0, 1, i === 1 ? -0.4 : 0.2];
      this.flat([P(-1, 0), P(1, 0), P(1, 1), P(-1, 1)], PAINT, n, false);
      if (s.glass.includes(i - 1)) {
        const m = 0.045 / Math.hypot(z1 - z0, y1 - y0), g = 0.93;
        this.flat([P(-g, m), P(g, m), P(g, 1 - m), P(-g, 1 - m)], TRIM, n, false);
        const G = (e: number, t: number) => P(e, t, 0.006); this.flat([G(-g + 0.03, m * 1.6), G(g - 0.03, m * 1.6), G(g - 0.03, 1 - m * 1.6), G(-g + 0.03, 1 - m * 1.6)], GLASS, n, false);
      }
      const N = 8, a: V3[] = [], b: V3[] = []; for (let k = 0; k <= N; k++) { const z = z0 + (z1 - z0) * k / N; a.push(this.side(z, 0)); b.push(this.side(z, 1)); }
      this.strip(a, b, PAINT, [1, 0.3, 0]);
    }
    for (const [zb0, zt0, zb1, zt1, t0, t1] of s.sides) for (const [grow, off, part] of [[0.02, 0.005, TRIM], [0, 0.011, GLASS]]) {
      const N = 8, a: V3[] = [], b: V3[] = [];
      for (let k = 0; k <= N; k++) { const u = k / N; a.push(this.side(zb0 - grow + (zb1 - zb0 + 2 * grow) * u, t0 - grow * 1.6, off)); b.push(this.side(zt0 - grow + (zt1 - zt0 + 2 * grow) * u, t1 + grow * 1.6, off)); }
      this.strip(a, b, part, [1, 0.3, 0]);
    }
    if (s.slats) {
      // each louver lies almost level, its back edge standing clear of the window under it
      const [z0, z1, n, w] = s.slats, Y = (z: number) => at(c, z, 2);
      for (let k = 0; k < n; k++) {
        const a = z0 + (z1 - z0) * k / n, b = a + (z1 - z0) / n * 0.86, wa = w * at(c, a, 1) / at(c, z0, 1), wb = w * at(c, b, 1) / at(c, z0, 1), ya = Y(a) + 0.058, yb = Y(b) + 0.020;
        this.flat([[-wa, ya, a], [wa, ya, a], [wb, yb, b], [-wb, yb, b]], TRIM, [0, 1, 0], false);
        this.flat([[-wa, ya, a], [wa, ya, a], [wa, ya - 0.022, a + 0.004], [-wa, ya - 0.022, a + 0.004]], TRIM, [0, 0, -1], false);
        this.flat([[-wa, ya - 0.022, a + 0.004], [wa, ya - 0.022, a + 0.004], [wb, yb - 0.022, b], [-wb, yb - 0.022, b]], INSIDE, [0, -1, 0], false);
      }
      const e0 = z0 - 0.02, e1 = z1 + 0.02, x = (z: number) => w * at(c, z, 1) / at(c, z0, 1);
      this.flat([[x(e0) - 0.01, Y(e0) + 0.068, e0], [x(e0) + 0.025, Y(e0) + 0.068, e0], [x(e1) + 0.025, Y(e1) + 0.062, e1], [x(e1) - 0.01, Y(e1) + 0.062, e1]], TRIM, [0, 1, 0]); this.flat([[x(e0) + 0.025, Y(e0) + 0.068, e0], [x(e0) + 0.025, Y(e0) - 0.02, e0], [x(e1) + 0.025, Y(e1) - 0.02, e1], [x(e1) + 0.025, Y(e1) + 0.062, e1]], TRIM, [1, 0, 0]);
    }
  }
  /** A bumper that wraps round the corner. */
  bumper(nose: boolean, y0: number, y1: number, out: number, back: number, part = TRIM) {
    const L = this.s.L, z = (q: number) => nose ? L - q : q, dir = nose ? 1 : -1, N = 5, lo: V3[] = [], hi: V3[] = [];
    for (let i = 0; i <= N; i++) { const q = z(back * (1 - i / N)); const a = this.flank(q, y0, out * 0.6), b = this.flank(q, y1, out * 0.6); lo.push(a); hi.push(b); }
    this.strip(lo, hi, part, [1, 0, 0]);
    const a = lo[N], b = hi[N], A: V3 = [a[0] - 0.06, y0, a[2] + dir * out], B: V3 = [b[0] - 0.06, y1, b[2] + dir * out];
    this.flat([a, A, B, b], part, [0.7, 0, dir * 0.7]);
    this.flat([[-A[0], A[1], A[2]], A, B, [-B[0], B[1], B[2]]], part, [0, 0, dir], false);
    const bi: V3 = [B[0], y1, b[2] - dir * 0.02]; this.flat([[-B[0], y1, B[2]], B, bi, [-bi[0], y1, bi[2]]], part, [0, 1, 0], false); this.flat([B, b, bi], part, [0, 1, 0]);
    this.strip(hi, hi.map((p): V3 => [p[0] - out, p[1] + 0.004, p[2]]), part, [0, 1, 0]);
  }
  wheels() {
    const { axles: [r, f, R], track: [X, w] } = this.s, M = 28, k = R / 0.335;
    const turned = (z: number, prof: number[][]) => {
      for (let i = 1; i < prof.length; i++) for (const m of [1, -1]) {
        const p = prof[i - 1], q = prof[i], o = this.v.length / 7, dx = q[0] - p[0], dr = q[1] - p[1], l = Math.hypot(dx, dr) || 1;
        for (let j = 0; j <= M; j++) { const a = j / M * Math.PI * 2, c = Math.cos(a), n = Math.sin(a); for (const e of [p, q]) this.v.push(m * e[0], R + n * e[1], z + c * e[1], m * -dr / l, n * dx / l, c * dx / l, q[2]); if (j) { const g = o + j * 2; this.ix.push(g - 2, g - 1, g, g, g - 1, g + 1); } }
      }
    };
    for (const z of [r, f]) {
      turned(z, [[X - w, 0.2 * k, 1], [X - w, 0.315 * k, 1], [X - w + 0.02, 0.335 * k, 1], [X - 0.02, 0.335 * k, 1], [X, 0.318 * k, 1], [X, 0.225 * k, 1], [X - 0.006, 0.217 * k, 2], [X - 0.05, 0.205 * k, 2], [X - 0.03, 0.07 * k, 2], [X - 0.012, 0.055 * k, 2], [X - 0.012, 0, 2]]);
      turned(z, [[X - w - 0.06, 0, 12], [X - w - 0.06, 0.31 * k, 12]]);
    }
  }
  mirrors(z: number, y: number, x: number, part: number) { this.box(x, x + 0.17, y, y + 0.10, z - 0.045, z + 0.045, part); this.box(x - 0.10, x + 0.01, y + 0.01, y + 0.04, z - 0.02, z + 0.025, TRIM); }
  pipes(xs: number[], y: number, r: number, part = RIM) {
    for (const x of xs) { const a: V3[] = [], b: V3[] = [], c: V3[] = [], z = this.end(0, y, 0)[2] - 0.075; for (let i = 0; i <= 10; i++) { const t = i / 10 * Math.PI * 2, p = Math.cos(t), q = Math.sin(t); a.push([x + p * r, y + q * r, z]); b.push([x + p * r, y + q * r, z + 0.2]); c.push([x + p * r * 0.74, y + q * r * 0.74, z]); } this.strip(a, b, TRIM, [0, 1, 0]); this.strip(a, c, part === RIM ? PAINT : part, [0, 0, -1]); this.flat(c.slice(0, 10).map((p): V3 => [p[0], p[1], p[2] + 0.02]), INSIDE, [0, 0, -1]); }
  }
  done(gl: GL, max: number, tail: [number, number], head: [number, number]): CarShape {
    return { mesh: new Mesh(gl, new Float32Array(this.v), [3, 4], new Uint16Array(this.ix), [4, 4], max), axles: this.s.axles, length: this.s.L, tail, head };
  }
}

/** The one you follow: a low steel wedge, louvers over the back, a wall of square lamps. */
function wedge(gl: GL, max: number) {
  const b = new Body({
    L: 4.3, rake: [0.05, 0.10], axles: [0.88, 3.30, 0.335, 0.378], track: [0.925, 0.235],
    //      z     shoulder x,y   crease x,y     sill x,y     floor
    body: [[0, 0.835, 0.815, 0.885, 0.545, 0.835, 0.355, 0.315], [0.45, 0.865, 0.825, 0.935, 0.55, 0.885, 0.305, 0.245], [0.95, 0.872, 0.82, 0.95, 0.55, 0.90, 0.25, 0.165], [2.1, 0.862, 0.785, 0.935, 0.535, 0.895, 0.25, 0.16], [3.2, 0.862, 0.752, 0.94, 0.52, 0.90, 0.25, 0.165], [3.85, 0.835, 0.660, 0.905, 0.485, 0.865, 0.26, 0.18], [4.3, 0.77, 0.565, 0.83, 0.46, 0.80, 0.28, 0.20]],
    cabin: [[0.16, 0.735, 0.835], [1.62, 0.575, 1.115], [2.18, 0.57, 1.13], [3.12, 0.735, 0.775]], foot: [[0.16, 0.775], [1.0, 0.815], [2.2, 0.82], [3.12, 0.775]],
    sides: [[0.80, 1.18, 1.42, 1.53, 0.16, 0.84], [1.55, 1.64, 2.90, 2.30, 0.13, 0.86]], glass: [0, 2], doors: [1.50, 2.98], slats: [0.36, 1.50, 5, 0.66],
  });
  b.shell(); b.top(); b.arches(FLANK); b.wheels(); b.rub(0.02, 4.28, -0.022, 0.022); b.mirrors(2.72, 0.80, 0.86, TRIM);
  // a short ducktail over the lamps
  const e = b.corner(3, 0), t0: V3 = [e[0] - 0.015, e[1] + 0.012, e[2] + 0.24], t1: V3 = [e[0] - 0.005, e[1] + 0.058, e[2] - 0.02], t2: V3 = [e[0] - 0.005, e[1] - 0.004, e[2] - 0.004];
  const M = (p: V3): V3 => [-p[0], p[1], p[2]];
  b.flat([M(t0), t0, t1, M(t1)], PAINT, [0, 1, -0.2], false); b.flat([M(t1), t1, t2, M(t2)], PAINT, [0, 0, -1], false); b.flat([M(t2), t2, [e[0] - 0.01, e[1] - 0.005, e[2]], [-e[0] + 0.01, e[1] - 0.005, e[2]]], TRIM, [0, -1, 0], false); b.flat([t0, t1, t2, [e[0] - 0.005, e[1] - 0.004, e[2] + 0.24]], PAINT, [1, 0, 0]);
  // the lamp wall: three rows of cells in a black frame that runs from side to side
  b.panel(-0.835, 0.835, 0.565, 0.785, 0.010, TRIM, false, false);
  const cols = [[0.315, 0.375, WHITE], [0.385, 0.482, RED], [0.492, 0.589, RED], [0.599, 0.696, RED], [0.706, 0.803, AMBER]];
  for (const [x0, x1, part] of cols) for (let r = 0; r < 3; r++) b.panel(x0, x1, 0.580 + r * 0.066, 0.580 + r * 0.066 + 0.057, 0.020, part);
  for (let r = 0; r < 4; r++) b.panel(0.215, 0.300, 0.582 + r * 0.050, 0.582 + r * 0.050 + 0.030, 0.018, INSIDE);
  b.panel(-0.195, 0.195, 0.610, 0.735, 0.018, PLATE, false, false);
  b.panel(-0.80, 0.80, 0.792, 0.801, 0.014, BAR, false, false);   // one fine line of light under the tail's edge
  b.bumper(false, 0.350, 0.525, 0.045, 0.50); b.bumper(true, 0.28, 0.445, 0.045, 0.45);
  for (let i = 0; i < 9; i++) b.panel(-0.60 + i * 0.135, -0.60 + i * 0.135 + 0.115, 0.445, 0.462, 0.052, INSIDE, false, false);
  b.panel(-0.62, 0.62, 0.365, 0.415, 0.052, INSIDE, false, false); for (let i = 0; i < 6; i++) b.panel(i * 0.11 - 0.005, i * 0.11 + 0.005, 0.365, 0.415, 0.058, TRIM, false, i > 0);
  b.pipes([0.50], 0.305, 0.040);
  // nose: two square lamps a side in a black mask
  b.panel(-0.78, 0.78, 0.468, 0.552, 0.008, TRIM, true, false); for (const x of [0.42, 0.59]) b.panel(x, x + 0.15, 0.476, 0.545, 0.016, HEAD, true); b.panel(0.50, 0.72, 0.385, 0.415, 0.052, AMBER, true); b.panel(-0.42, 0.42, 0.30, 0.36, 0.052, INSIDE, true, false);
  return b.done(gl, max, [0.60, 0.675], [0.58, 0.51]);
}

/** A small sharp hatchback with a black band of lamps. */
function hatch(gl: GL, max: number) {
  const b = new Body({
    L: 4.15, rake: [0.10, 0.03], axles: [0.80, 3.20, 0.305, 0.36], track: [0.815, 0.195],
    body: [[0, 0.745, 0.905, 0.80, 0.60, 0.765, 0.35, 0.30], [0.4, 0.775, 0.91, 0.825, 0.60, 0.795, 0.27, 0.18], [2.0, 0.785, 0.88, 0.83, 0.59, 0.805, 0.26, 0.17], [3.3, 0.775, 0.80, 0.825, 0.58, 0.80, 0.26, 0.17], [4.15, 0.715, 0.70, 0.77, 0.56, 0.745, 0.29, 0.20]],
    cabin: [[0.20, 0.64, 0.92], [1.28, 0.565, 1.285], [2.25, 0.56, 1.305], [3.02, 0.665, 0.855]], foot: [[0.20, 0.70], [1.2, 0.745], [2.3, 0.75], [3.02, 0.71]],
    sides: [[0.62, 1.02, 1.42, 1.48, 0.12, 0.86], [1.55, 1.58, 2.84, 2.32, 0.11, 0.88]], glass: [0, 2], doors: [1.50, 2.86],
  });
  b.shell(); b.top(); b.arches(FLANK, 0.02); b.wheels(); b.rub(0.05, 4.1, -0.03, 0.02); b.mirrors(2.66, 0.90, 0.78, TRIM);
  const e = b.corner(3, 0); b.box(-0.70, 0.70, e[1] + 0.015, e[1] + 0.05, e[2] - 0.03, e[2] + 0.14, TRIM, false);
  b.panel(-0.745, 0.745, 0.66, 0.845, 0.010, TRIM, false, false);
  for (const [x0, x1, part] of [[0.36, 0.555, RED], [0.565, 0.725, RED]]) b.panel(x0, x1, 0.745, 0.832, 0.018, part); b.panel(0.36, 0.52, 0.672, 0.735, 0.018, WHITE); b.panel(0.53, 0.725, 0.672, 0.735, 0.018, AMBER);
  b.panel(-0.24, 0.24, 0.685, 0.805, 0.018, PLATE, false, false);
  b.bumper(false, 0.36, 0.56, 0.06, 0.42); b.bumper(true, 0.32, 0.53, 0.06, 0.42); b.pipes([0.45], 0.27, 0.036);
  b.panel(-0.70, 0.70, 0.575, 0.675, 0.008, TRIM, true, false); b.panel(0.40, 0.68, 0.583, 0.668, 0.016, HEAD, true); b.panel(0.44, 0.68, 0.43, 0.475, 0.066, AMBER, true);
  return b.done(gl, max, [0.54, 0.79], [0.54, 0.625]);
}

/** A family sedan drawn with a ruler. */
function sedan(gl: GL, max: number) {
  const b = new Body({
    L: 4.6, rake: [0.03, 0.02], axles: [0.98, 3.66, 0.315, 0.365], track: [0.835, 0.20],
    body: [[0, 0.785, 0.935, 0.825, 0.66, 0.79, 0.36, 0.31], [0.4, 0.80, 0.94, 0.845, 0.66, 0.815, 0.28, 0.20], [2.2, 0.805, 0.925, 0.85, 0.65, 0.825, 0.27, 0.19], [3.9, 0.795, 0.895, 0.845, 0.64, 0.82, 0.28, 0.19], [4.6, 0.755, 0.855, 0.80, 0.63, 0.77, 0.31, 0.22]],
    cabin: [[0.98, 0.68, 0.95], [1.42, 0.60, 1.375], [2.62, 0.595, 1.395], [3.20, 0.69, 0.935]], foot: [[0.98, 0.745], [1.6, 0.765], [2.6, 0.765], [3.20, 0.74]],
    sides: [[1.22, 1.46, 1.98, 1.98, 0.12, 0.88], [2.06, 2.06, 3.04, 2.63, 0.12, 0.88]], glass: [0, 2], doors: [1.24, 2.02, 3.06],
  });
  b.shell(); b.top(); b.arches(FLANK, 0.012); b.wheels(); b.rub(0.05, 4.55, -0.035, 0.015); b.mirrors(2.88, 0.95, 0.80, TRIM);
  b.panel(-0.77, 0.77, 0.655, 0.885, 0.006, TRIM, false, false);
  for (const [x0, x1, part] of [[0.38, 0.47, WHITE], [0.48, 0.625, RED], [0.635, 0.76, AMBER]]) b.panel(x0, x1, 0.67, 0.87, 0.014, part); b.panel(-0.26, 0.26, 0.70, 0.83, 0.014, PLATE, false, false);
  b.bumper(false, 0.36, 0.60, 0.09, 0.40); b.bumper(true, 0.36, 0.58, 0.09, 0.40); b.pipes([0.50], 0.285, 0.032);
  b.panel(-0.74, 0.74, 0.65, 0.825, 0.006, TRIM, true, false); b.panel(0.44, 0.63, 0.665, 0.81, 0.014, HEAD, true); b.panel(0.64, 0.73, 0.665, 0.81, 0.014, AMBER, true);
  for (let i = 0; i < 4; i++) b.panel(-0.40, 0.40, 0.675 + i * 0.036, 0.688 + i * 0.036, 0.012, PLATE, true, false);
  return b.done(gl, max, [0.55, 0.77], [0.535, 0.735]);
}

/** Wide, very low, with a wing. */
function exotic(gl: GL, max: number) {
  const b = new Body({
    L: 4.2, rake: [-0.06, 0.12], axles: [0.86, 3.30, 0.335, 0.380], track: [0.985, 0.30],
    body: [[0, 0.80, 0.80, 0.90, 0.60, 0.83, 0.34, 0.29], [0.45, 0.84, 0.835, 0.955, 0.60, 0.92, 0.26, 0.16], [0.95, 0.835, 0.83, 0.965, 0.58, 0.95, 0.24, 0.14], [2.0, 0.80, 0.765, 0.92, 0.50, 0.945, 0.22, 0.12], [3.2, 0.82, 0.752, 0.935, 0.48, 0.945, 0.22, 0.12], [3.8, 0.80, 0.60, 0.91, 0.40, 0.90, 0.23, 0.13], [4.2, 0.72, 0.445, 0.82, 0.36, 0.82, 0.24, 0.15]],
    cabin: [[0.42, 0.52, 0.85], [1.40, 0.49, 1.045], [1.98, 0.50, 1.075], [3.10, 0.70, 0.775]], foot: [[0.42, 0.62], [1.3, 0.74], [2.2, 0.77], [3.10, 0.745]],
    sides: [[1.32, 1.52, 2.88, 2.12, 0.14, 0.86]], glass: [2], doors: [1.42, 2.95], slats: [0.56, 1.32, 5, 0.40],
  });
  b.shell(); b.top(); b.arches(FLANK, 0.05); b.wheels(); b.mirrors(2.70, 0.80, 0.80, TRIM);
  // wing on two posts, air boxes behind the windows
  b.box(-0.92, 0.92, 1.055, 1.085, -0.06, 0.26, PAINT, false); b.box(0.92, 0.945, 1.0, 1.12, -0.08, 0.28, PAINT); b.box(0.52, 0.56, 0.82, 1.06, 0.06, 0.20, PAINT);
  b.flat([[0.62, 0.845, 1.25], [0.80, 0.835, 1.25], [0.78, 0.94, 1.18], [0.60, 0.96, 1.18]], INSIDE, [0, 0, 1]); b.flat([[0.60, 0.96, 1.18], [0.78, 0.94, 1.18], [0.80, 0.84, 0.60], [0.60, 0.85, 0.60]], PAINT, [0, 1, 0]); b.flat([[0.78, 0.94, 1.18], [0.80, 0.835, 1.25], [0.80, 0.84, 0.60]], PAINT, [1, 0, 0]);
  b.panel(0.40, 0.84, 0.60, 0.755, 0.008, TRIM, false, true, -0.05); for (const [x0, x1, part] of [[0.42, 0.52, WHITE], [0.53, 0.67, RED], [0.68, 0.80, AMBER]]) { b.panel(x0, x1, 0.612, 0.675, 0.016, part === AMBER ? AMBER : RED); b.panel(x0, x1, 0.682, 0.745, 0.016, part, false, true, x1 > 0.79 ? -0.025 : 0); }
  b.panel(-0.24, 0.24, 0.40, 0.51, 0.030, PLATE, false, false); b.panel(-0.80, 0.80, 0.34, 0.56, 0.010, TRIM, false, false); b.panel(-0.58, 0.58, 0.295, 0.35, 0.02, INSIDE, false, false); b.pipes([0.32, 0.42], 0.31, 0.042);
  b.bumper(true, 0.24, 0.345, 0.03, 0.4); b.panel(0.42, 0.72, 0.365, 0.43, 0.012, HEAD, true);
  return b.done(gl, max, [0.60, 0.68], [0.57, 0.40]);
}

export const carShapes = (gl: GL, max: number): CarShape[] => [wedge(gl, 2), hatch(gl, max), sedan(gl, max), exotic(gl, max)];
