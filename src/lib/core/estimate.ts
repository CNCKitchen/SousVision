// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Fallback for pictures without radiometric data: guess each pixel's temperature from its colour,
// given the palette and the scale limits the user reads off the picture. This is an estimate only.

import { PALETTES, buildRgb, getPalette } from './palettes.ts';

const LEVELS = 256;

function nearestLevel(lut: Uint8Array, r: number, g: number, b: number): { level: number; dist: number } {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < LEVELS; i++) {
    const dr = lut[i * 3] - r;
    const dg = lut[i * 3 + 1] - g;
    const db = lut[i * 3 + 2] - b;
    const d = dr * dr + dg * dg + db * db;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return { level: best, dist: bd };
}

/** RGBA pixels → Kelvin, by nearest palette colour. Colours are quantised to 5 bits per channel and cached. */
export function estimateFromColors(rgba: Uint8ClampedArray | Uint8Array, paletteId: string, invert: boolean, loK: number, hiK: number): Float32Array {
  const lut = buildRgb(getPalette(paletteId), invert, LEVELS);
  const cache = new Int16Array(32768).fill(-1);
  const n = rgba.length >> 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let level = cache[key];
    if (level < 0) level = cache[key] = nearestLevel(lut, (r & 0xf8) | 4, (g & 0xf8) | 4, (b & 0xf8) | 4).level;
    out[i] = loK + (level / (LEVELS - 1)) * (hiK - loK);
  }
  return out;
}

/** Ranks palettes by how well they explain a sample of the picture's colours (lower error = better). */
export function guessPalette(rgba: Uint8ClampedArray | Uint8Array): { id: string; invert: boolean; error: number }[] {
  const n = rgba.length >> 2;
  const step = Math.max(1, Math.floor(n / 1500));
  const results: { id: string; invert: boolean; error: number }[] = [];
  for (const p of PALETTES) {
    if (p.id === 'black-hot') continue; // indistinguishable from inverted white-hot
    const lut = buildRgb(p, false, LEVELS);
    let err = 0;
    let count = 0;
    for (let i = 0; i < n; i += step) {
      err += Math.sqrt(nearestLevel(lut, rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]).dist);
      count++;
    }
    results.push({ id: p.id, invert: false, error: err / Math.max(1, count) });
  }
  return results.sort((a, b) => a.error - b.error);
}
