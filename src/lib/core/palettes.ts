// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Colour palettes as gradient stops. Inferno and Magma are sampled from the CC0 matplotlib
// colour maps, Cividis from Nuñez et al. (as distributed with matplotlib), Turbo from Google's
// Apache-2.0 colour map.
// "Iron" and "Rainbow" are generic thermography gradients defined here, not vendor data.

export interface Palette {
  id: string;
  name: string;
  stops: string[] | [number, string][];
}

export const PALETTES: Palette[] = [
  {
    id: 'iron',
    name: 'Iron',
    stops: [
      [0, '#00000a'],
      [0.1, '#1b0060'],
      [0.22, '#5a0098'],
      [0.36, '#a2109a'],
      [0.5, '#d83a5c'],
      [0.62, '#f06a1c'],
      [0.74, '#fb9d08'],
      [0.86, '#ffd42a'],
      [0.94, '#fff39a'],
      [1, '#fffff6'],
    ],
  },
  { id: 'white-hot', name: 'White hot', stops: ['#000000', '#ffffff'] },
  { id: 'black-hot', name: 'Black hot', stops: ['#ffffff', '#000000'] },
  {
    id: 'rainbow',
    name: 'Rainbow',
    stops: [
      [0, '#00007f'],
      [0.125, '#0000ff'],
      [0.375, '#00ffff'],
      [0.5, '#00ff7f'],
      [0.625, '#ffff00'],
      [0.875, '#ff0000'],
      [1, '#7f0000'],
    ],
  },
  { id: 'inferno', name: 'Inferno', stops: ['#000004', '#1b0c42', '#4b0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9a06', '#f7d03c', '#fcffa4'] },
  { id: 'magma', name: 'Magma', stops: ['#000004', '#180f3e', '#451077', '#721f81', '#9f2f7f', '#cd4071', '#f1605d', '#fd9567', '#fec98d', '#fcfdbf'] },
  {
    id: 'turbo',
    name: 'Turbo',
    stops: ['#30123b', '#4145ab', '#4675ed', '#39a2fc', '#1bcfd4', '#24eca6', '#61fc6c', '#a4fc3b', '#d1e834', '#f3c63a', '#fe9b2d', '#f36315', '#d93806', '#b11901', '#7a0402'],
  },
  { id: 'cividis', name: 'Cividis', stops: ['#00204d', '#00336f', '#39486b', '#575c6d', '#707173', '#8a8779', '#a69d75', '#c4b56c', '#e4cf5b', '#ffea46'] },
];

/** Used for difference images: blue = B hotter, red = A hotter. */
export const DIVERGING: Palette = {
  id: 'diverging',
  name: 'Blue–white–red',
  stops: ['#08306b', '#2171b5', '#6baed6', '#c6dbef', '#f7f7f7', '#fcbba1', '#fb6a4a', '#cb181d', '#67000d'],
};

export const LUT_SIZE = 1024;

function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** RGB triples, LUT_SIZE entries. */
export function buildRgb(p: Palette, invert = false, size = LUT_SIZE): Uint8Array {
  const stops: [number, [number, number, number]][] = p.stops.map((s, i) =>
    typeof s === 'string' ? [i / (p.stops.length - 1), hex(s)] : [s[0], hex(s[1])],
  );
  const out = new Uint8Array(size * 3);
  let k = 0;
  for (let i = 0; i < size; i++) {
    const t = i / (size - 1);
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
    const j = (invert ? size - 1 - i : i) * 3;
    out[j] = Math.round(c0[0] + (c1[0] - c0[0]) * f);
    out[j + 1] = Math.round(c0[1] + (c1[1] - c0[1]) * f);
    out[j + 2] = Math.round(c0[2] + (c1[2] - c0[2]) * f);
  }
  return out;
}

/** Packed little-endian RGBA (0xAABBGGRR) for writing through a Uint32Array view of ImageData. */
export function packLut(rgb: Uint8Array): Uint32Array {
  const n = rgb.length / 3;
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = (0xff000000 | (rgb[i * 3 + 2] << 16) | (rgb[i * 3 + 1] << 8) | rgb[i * 3]) >>> 0;
  return out;
}

const cache = new Map<string, { rgb: Uint8Array; packed: Uint32Array }>();

export function getPalette(id: string): Palette {
  return PALETTES.find((p) => p.id === id) ?? (id === DIVERGING.id ? DIVERGING : PALETTES[0]);
}

export function getLut(id: string, invert = false): { rgb: Uint8Array; packed: Uint32Array } {
  const key = `${id}|${invert}`;
  let hit = cache.get(key);
  if (!hit) {
    const rgb = buildRgb(getPalette(id), invert);
    hit = { rgb, packed: packLut(rgb) };
    cache.set(key, hit);
  }
  return hit;
}

/** CSS gradient (cold → hot, left → right) for palette swatches. */
export function cssGradient(id: string, invert = false, direction = 'to right'): string {
  const { rgb } = getLut(id, invert);
  const parts: string[] = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const j = Math.round((i / steps) * (LUT_SIZE - 1)) * 3;
    parts.push(`rgb(${rgb[j]},${rgb[j + 1]},${rgb[j + 2]}) ${((i / steps) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(${direction}, ${parts.join(',')})`;
}

export function lutColor(rgb: Uint8Array, t: number): string {
  const n = rgb.length / 3;
  const j = Math.min(n - 1, Math.max(0, Math.round(t * (n - 1)))) * 3;
  return `rgb(${rgb[j]},${rgb[j + 1]},${rgb[j + 2]})`;
}
