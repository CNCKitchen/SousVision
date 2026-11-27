// SPDX-License-Identifier: AGPL-3.0-or-later
import { LUT_SIZE } from './palettes.ts';

export type IsothermMode = 'off' | 'above' | 'below' | 'between';

export interface Isotherm {
  mode: IsothermMode;
  /** Kelvin. `t1` is the threshold for above/below and the lower bound for "between". */
  t1: number;
  t2: number;
  color: string;
  /** Show everything outside the isotherm in greyscale. */
  dimRest: boolean;
}

/** Separate colours for everything hotter or colder than the colour scale. */
export interface OutOfRange {
  on: boolean;
  above: string;
  below: string;
}

/** CSS colour for a temperature outside lo…hi, or null when it is inside (or the option is off). */
export function outsideColor(t: number, lo: number, hi: number, o?: OutOfRange | null): string | null {
  if (!o || !o.on) return null;
  return t > hi ? o.above : t < lo ? o.below : null;
}

function pack(css: string): number {
  const [r, g, b] = parseColor(css);
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

export interface RenderOptions {
  lut: Uint32Array;
  lo: number;
  hi: number;
  /** Optional histogram-equalisation curve from `buildEqualization`. */
  eq?: Float32Array | null;
  isotherm?: Isotherm | null;
  outOfRange?: OutOfRange | null;
}

export function range(kelvin: Float32Array): { min: number; max: number; minIndex: number; maxIndex: number } {
  let min = Infinity;
  let max = -Infinity;
  let minIndex = 0;
  let maxIndex = 0;
  for (let i = 0; i < kelvin.length; i++) {
    const v = kelvin[i];
    if (v < min) {
      min = v;
      minIndex = i;
    }
    if (v > max) {
      max = v;
      maxIndex = i;
    }
  }
  if (!kelvin.length) return { min: 0, max: 1, minIndex: 0, maxIndex: 0 };
  return { min, max, minIndex, maxIndex };
}

export function histogram(kelvin: Float32Array, lo: number, hi: number, bins: number): Uint32Array {
  const h = new Uint32Array(bins);
  const s = bins / (hi - lo || 1);
  for (let i = 0; i < kelvin.length; i++) {
    const b = Math.floor((kelvin[i] - lo) * s);
    if (b >= 0 && b < bins) h[b]++;
    else if (b === bins && kelvin[i] <= hi) h[bins - 1]++;
  }
  return h;
}

/**
 * Histogram equalisation over [lo, hi]: returns a curve mapping the linear position in the
 * range to a palette position so that colours are spent where the pixels are.
 * Counts are clipped (plateau equalisation) so that large uniform areas do not swallow the palette.
 */
export function buildEqualization(kelvin: Float32Array, lo: number, hi: number, bins = 1024): Float32Array {
  const h = histogram(kelvin, lo, hi, bins);
  let total = 0;
  for (let i = 0; i < bins; i++) total += h[i];
  const curve = new Float32Array(bins);
  if (!total) {
    for (let i = 0; i < bins; i++) curve[i] = i / (bins - 1);
    return curve;
  }
  const occupied = h.reduce((n, v) => n + (v ? 1 : 0), 0) || 1;
  const plateau = Math.max(1, (total / occupied) * 4);
  let sum = 0;
  const clipped = new Float64Array(bins);
  for (let i = 0; i < bins; i++) {
    // A small floor keeps empty stretches of the range from collapsing to a single colour.
    clipped[i] = Math.min(h[i], plateau) + (total / bins) * 0.02;
    sum += clipped[i];
  }
  let acc = 0;
  for (let i = 0; i < bins; i++) {
    acc += clipped[i];
    curve[i] = (acc - clipped[i] / 2) / sum;
  }
  return curve;
}

/** Palette position (0–1) for a temperature. */
export function colorPosition(t: number, lo: number, hi: number, eq?: Float32Array | null): number {
  let f = (t - lo) / (hi - lo || 1);
  f = f < 0 ? 0 : f > 1 ? 1 : f;
  if (eq) f = eq[Math.min(eq.length - 1, Math.floor(f * eq.length))];
  return f;
}

export function parseColor(css: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(css.trim());
  if (!m) return [0, 255, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function inIsotherm(t: number, iso: Isotherm): boolean {
  switch (iso.mode) {
    case 'above':
      return t >= iso.t1;
    case 'below':
      return t <= iso.t1;
    case 'between':
      return t >= Math.min(iso.t1, iso.t2) && t <= Math.max(iso.t1, iso.t2);
    default:
      return false;
  }
}

/** Colours a temperature array into packed RGBA pixels. */
export function renderKelvin(kelvin: Float32Array, out: Uint32Array, o: RenderOptions): void {
  const { lut, lo, eq } = o;
  const n = lut.length;
  const scale = 1 / (o.hi - lo || 1);
  const iso = o.isotherm && o.isotherm.mode !== 'off' ? o.isotherm : null;
  const isoColor = iso ? pack(iso.color) : 0;
  const oor = o.outOfRange && o.outOfRange.on ? o.outOfRange : null;
  const over = oor ? pack(oor.above) : 0;
  const under = oor ? pack(oor.below) : 0;
  const hi = o.hi;
  const eqN = eq ? eq.length : 0;
  for (let i = 0; i < kelvin.length; i++) {
    const t = kelvin[i];
    if (iso && inIsotherm(t, iso)) {
      out[i] = isoColor;
      continue;
    }
    if (oor) {
      if (t > hi) {
        out[i] = over;
        continue;
      }
      if (t < lo) {
        out[i] = under;
        continue;
      }
    }
    let f = (t - lo) * scale;
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    if (eq) f = eq[Math.min(eqN - 1, (f * eqN) | 0)];
    let c = lut[(f * (n - 1) + 0.5) | 0];
    if (iso && iso.dimRest) {
      const y = ((c & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + ((c >> 16) & 255) * 0.114) | 0;
      c = (0xff000000 | (y << 16) | (y << 8) | y) >>> 0;
    }
    out[i] = c;
  }
}

export { LUT_SIZE };
