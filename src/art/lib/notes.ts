// Turns Hear's `hit` curve into single notes: "pitch k was struck, this hard".
// For artworks where every note becomes one thing (a ring on the water, a lantern).

import { SPEC_N, env } from '../../audio/features';
import type { Hear } from './hear';

export interface Note { k: number; pitch: number; v: number }

export class Notes {
  /** The notes of this frame (reused; valid until the next update). */
  list: Note[] = [];
  private floor = new Float32Array(SPEC_N);
  private wait = 0;
  private pool: Note[] = [];
  /** `gap` is the least time between two notes, `rise` how far a pitch must jump to count (0..1). */
  constructor(public gap = 0.08, public rise = 0.3, public perFrame = 2) {}
  update(h: Hear, dt: number, lo = 0, hi = SPEC_N) {
    this.list.length = 0;
    this.wait -= dt;
    const hit = h.hit, fl = this.floor;
    if (this.wait <= 0) {
      for (let n = 0; n < this.perFrame; n++) {
        let best = -1, bv = this.rise;
        for (let k = lo; k < hi; k++) {
          const v = hit[k];
          if (v < (k > 0 ? hit[k - 1] : 0) || v < (k < SPEC_N - 1 ? hit[k + 1] : 0)) continue;
          // a peak that also stands in the spectrum reads as a note, a broad hiss doesn't
          const r = (v - fl[k]) * (0.55 + 0.45 * h.spec[k]);
          if (r > bv) { bv = r; best = k; }
        }
        if (best < 0) break;
        const o = this.pool[n] ??= { k: 0, pitch: 0, v: 0 };
        o.k = best; o.pitch = best / (SPEC_N - 1); o.v = Math.min(1, bv * 1.15);
        this.list.push(o);
        for (let k = Math.max(0, best - 4); k <= Math.min(SPEC_N - 1, best + 4); k++) fl[k] = Math.max(fl[k], hit[k]);
        this.wait = this.gap;
      }
    }
    for (let k = 0; k < SPEC_N; k++) fl[k] = Math.min(hit[k] + 0.04, env(fl[k], hit[k], dt, 0.6, 0.12));
    return this.list;
  }
}
