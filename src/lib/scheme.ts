/**
 * Inventing color schemes for Drift colors and Shuffle: any hue, the same light and dark structure,
 * without the mixes nobody would pick. Works in OKLCH, where "the same lightness" looks the same in every hue.
 */
type V3 = [number, number, number];

const toLin = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const toGam = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);

/** sRGB (0..1) to lightness, chroma, hue in degrees. */
function lch([r, g, b]: number[]): V3 {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360];
}
/** Back to sRGB. A color the screen can't show loses chroma, never its hue or lightness. */
function rgb([L, C, H]: V3): V3 {
  for (let c = C; ; c *= 0.94) {
    const a = c * Math.cos(H * Math.PI / 180), b = c * Math.sin(H * Math.PI / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const o: V3 = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c < 0.004 || o.every((x) => x > -0.002 && x < 1.002)) return o.map((x) => toGam(Math.min(1, Math.max(0, x)))) as V3;
  }
}

const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** 1 inside lo..hi, easing to 0 over `soft` degrees on both sides. */
const within = (h: number, lo: number, hi: number, soft = 14) => Math.max(0, 1 - Math.max(0, gap(h, (lo + hi) / 2) - (hi - lo) / 2) / soft);

/** How much a set of colors looks like a mistake: 0 is fine, above about 0.25 you notice. `keen` counts paler colors too. */
export function clash(colors: number[][], keen = 1): number {
  const c = colors.map(lch).map(([L, C, H]) => ({ L, H, w: L < 0.24 ? 0 : Math.min(1, Math.max(0, C - 0.02 / keen) * keen / 0.08) }));
  let bad = 0;
  for (const x of c) {
    // a yellow that isn't light turns into olive or mustard, and a strong yellow-green looks sickly
    bad = Math.max(bad, x.w * within(x.H, 92, 128) * Math.min(1, Math.max(0, 0.84 - x.L) / 0.14), x.w * 0.7 * within(x.H, 108, 130, 10));
  }
  for (let i = 0; i < c.length; i++) for (let j = 0; j < i; j++) {
    const w = Math.min(c[i].w, c[j].w);
    if (!w) continue;
    for (const [p, q] of [[c[i].H, c[j].H], [c[j].H, c[i].H]]) {
      bad = Math.max(bad,
        w * within(p, 285, 355) * within(q, 95, 160),           // violet or pink with olive or green
        w * 0.9 * within(p, 12, 48) * within(q, 125, 160),      // red with green
        w * 0.6 * within(p, 295, 330) * within(q, 50, 95));     // purple with orange or yellow
    }
  }
  return bad;
}

/**
 * For the way from one scheme to the next. While a green or olive in it clashes, it fades toward silver, and comes back
 * once it's through. `amount` 0..1, so drift can ease into it from a palette that is green on purpose.
 */
export function soften(colors: number[][], amount = 1): number[][] {
  const bad = Math.min(1, clash(colors, 3) * 1.3) * amount;   // artworks that draw with light make pale colors stronger than they are
  if (bad < 0.01) return colors;
  return colors.map((c) => {
    const [L, C, H] = lch(c), k = L < 0.24 ? 0 : within(H, 92, 160, 30) * bad;
    return k > 0 ? rgb([L, C * (1 - 0.85 * k), H]) : c;
  });
}

/**
 * A new scheme from a base one. All hues turn together, so the relations somebody chose by eye stay;
 * of many tries, take one that doesn't clash, and that the way there from `from` doesn't muddy either.
 */
export function inventScheme(base: number[][], from?: number[][]): V3[] {
  const src = base.map(lch), strongest = (c: V3[]) => c.reduce((a, b) => (b[1] > a[1] ? b : a));
  const main = strongest(src)[2], was = from && strongest(from.map(lch));
  let best: V3[] = [], least = Infinity;
  for (let n = 0; n < 80; n++) {
    const next = Math.random() * 360;
    if (within(next, 175, 265, 20) * 0.6 > Math.random()) continue;   // teals and blues almost never clash: without this they'd win most of the time
    const turn = next - main, strength = 0.75 + Math.random() * 0.45, spread = 0.8 + Math.random() * 0.4;
    const out = src.map(([L, C, H]) => {
      const grey = C < 0.02, off = grey ? 0 : ((H - main + 540) % 360) - 180;   // a grey has no hue of its own: it takes a breath of the main one
      return rgb([L, C * strength + (grey && L > 0.24 ? Math.random() * 0.04 * Math.min(1, (1 - L) / 0.3) : 0), (main + turn + off * spread + (Math.random() - 0.5) * 16 + 720) % 360]);
    });
    const score = clash(out) + (from ? 0.5 * clash(out.map((c, i) => c.map((x, k) => (x + from[i][k]) / 2))) : 0)
      + (was && was[1] > 0.04 ? 0.12 * within(next, was[2] - 30, was[2] + 30, 20) : 0);   // somewhere new each time
    if (score < least) { least = score; best = out; }
    if (score < 0.08) break;
  }
  return best;
}
