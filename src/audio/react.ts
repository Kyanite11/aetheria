// The Reactivity slider, for every artwork at once.
//
// Artworks read the same features (kick, spectrum, waveform, …), and each one turns them into
// something else. So the slider works on the features themselves, before any artwork sees them:
// at 50 they pass through untouched, toward 0 everything settles to its own slow average, so
// the picture drifts with the phrase and no longer answers single notes, and toward 100 the
// differences grow: hits are harder, peaks stand further out, quiet stays quiet.

import { SPEC_N, WAVE_N, emptyFeatures, type AudioFeatures } from './features';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** How much of every difference is left: 1 at 50, 2 at 100. */
export const reactGain = (lively: number) => (lively <= 0.5 ? Math.max(0, lively) * 2 : mix(1, 2, (Math.min(1, lively) - 0.5) * 2));

/** The slider's 0..1 as the artworks get it. Narrow on purpose: this value is used here, in `Hear` and again inside many
 *  artworks, so it multiplies with itself. 0 is a calmer version of the picture and 100 a livelier one, never an extreme. */
export const reactivity = (slider: number) => 0.35 + 0.3 * Math.min(1, Math.max(0, slider));

/** For artworks where the slider hardly shows by itself: `low` at 0, 1 at 50, `high` at 100. Takes the value from `reactivity`. */
export const reactPush = (lively: number, low: number, high: number) => { const u = Math.max(-1, Math.min(1, (lively - 0.5) / 0.15)); return u < 0 ? 1 + (1 - low) * u : 1 + (high - 1) * u; };

/** Slow averages of the music, shared by everything on screen. Update once a frame. */
export class Calm {
  spectrum = new Float32Array(SPEC_N);
  bands = new Float32Array(6);
  energy = 0; level = 0;
  update(a: AudioFeatures, dt: number) {
    const k = 1 - Math.exp(-dt / 2.5);
    for (let i = 0; i < SPEC_N; i++) this.spectrum[i] += (a.spectrum[i] - this.spectrum[i]) * k;
    for (let i = 0; i < 6; i++) this.bands[i] += (a.bands[i] - this.bands[i]) * k;
    this.energy += (a.energyFast - this.energy) * k; this.level += (a.level - this.level) * k;
  }
}

/** One artwork's own view of the music. */
export class Reactor {
  private out = emptyFeatures();
  private wave = new Float32Array(WAVE_N);
  apply(a: AudioFeatures, calm: Calm, lively: number): AudioFeatures {
    if (Math.abs(lively - 0.5) < 0.004) return a;
    const g = reactGain(lively), o = this.out, top = Math.min(2, 0.6 + 0.4 * Math.max(1, g));
    // around a slow average, and around nothing for the things that are hits
    const about = (x: number, base: number) => Math.min(top, Math.max(0, base + (x - base) * g)), hit = (x: number) => Math.min(top, x * g);
    const spectrum = o.spectrum, bands = o.bands;
    for (let i = 0; i < SPEC_N; i++) spectrum[i] = about(a.spectrum[i], calm.spectrum[i]);
    for (let i = 0; i < 6; i++) bands[i] = about(a.bands[i], calm.bands[i]);
    for (let i = 0; i < WAVE_N; i++) this.wave[i] = a.wave[i] * (g > 1 ? mix(1, g, 0.6) : g);
    Object.assign(o, a, {
      spectrum, bands, wave: this.wave,
      kick: hit(a.kick), snap: hit(a.snap), onsetEnv: hit(a.onsetEnv), onsetStrength: hit(a.onsetStrength),
      energyFast: about(a.energyFast, calm.energy), level: about(a.level, calm.level),
      energySlow: g > 1 ? Math.min(1, a.energySlow * mix(1, g, 0.35)) : a.energySlow * mix(0.55, 1, g),
      // near 0 only the strongest notes still count as events
      onset: a.onset && a.onsetStrength >= (0.5 - lively) * 1.5,
      bigMoment: a.bigMoment,
    });
    return o;
  }
}
