// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Annotation, Stats } from './annotations.ts';
import type { Point } from './types.ts';

const clampI = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Calls `cb` with the index of every pixel whose centre lies inside the annotation. */
export function forEachPixel(a: Annotation, kelvin: Float32Array, w: number, h: number, cb: (index: number) => void): void {
  switch (a.type) {
    case 'spot': {
      cb(clampI(Math.floor(a.y), 0, h - 1) * w + clampI(Math.floor(a.x), 0, w - 1));
      return;
    }
    case 'line': {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(a.x2 - a.x1), Math.abs(a.y2 - a.y1))));
      let last = -1;
      for (let i = 0; i <= n; i++) {
        const x = clampI(Math.floor(a.x1 + ((a.x2 - a.x1) * i) / n), 0, w - 1);
        const y = clampI(Math.floor(a.y1 + ((a.y2 - a.y1) * i) / n), 0, h - 1);
        const idx = y * w + x;
        if (idx !== last) cb(idx);
        last = idx;
      }
      return;
    }
    case 'rect': {
      let xa = clampI(Math.ceil(a.x0 - 0.5), 0, w - 1);
      let xb = clampI(Math.ceil(a.x1 - 0.5) - 1, 0, w - 1);
      let ya = clampI(Math.ceil(a.y0 - 0.5), 0, h - 1);
      let yb = clampI(Math.ceil(a.y1 - 0.5) - 1, 0, h - 1);
      if (xb < xa) xa = xb = clampI(Math.floor((a.x0 + a.x1) / 2), 0, w - 1);
      if (yb < ya) ya = yb = clampI(Math.floor((a.y0 + a.y1) / 2), 0, h - 1);
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) cb(y * w + x);
      return;
    }
    case 'ellipse': {
      const cx = (a.x0 + a.x1) / 2;
      const cy = (a.y0 + a.y1) / 2;
      const rx = Math.max(0.5, (a.x1 - a.x0) / 2);
      const ry = Math.max(0.5, (a.y1 - a.y0) / 2);
      const ya = clampI(Math.floor(a.y0), 0, h - 1);
      const yb = clampI(Math.ceil(a.y1), 0, h - 1);
      let any = false;
      for (let y = ya; y <= yb; y++) {
        const dy = (y + 0.5 - cy) / ry;
        if (dy * dy > 1) continue;
        const half = rx * Math.sqrt(1 - dy * dy);
        const xa = clampI(Math.ceil(cx - half - 0.5), 0, w - 1);
        const xb = clampI(Math.floor(cx + half - 0.5), 0, w - 1);
        for (let x = xa; x <= xb; x++) {
          cb(y * w + x);
          any = true;
        }
      }
      if (!any) cb(clampI(Math.floor(cy), 0, h - 1) * w + clampI(Math.floor(cx), 0, w - 1));
      return;
    }
    case 'polygon': {
      const pts = a.pts;
      if (pts.length < 3) {
        if (pts[0]) cb(clampI(Math.floor(pts[0].y), 0, h - 1) * w + clampI(Math.floor(pts[0].x), 0, w - 1));
        return;
      }
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      const ya = clampI(Math.floor(minY), 0, h - 1);
      const yb = clampI(Math.ceil(maxY), 0, h - 1);
      const xs: number[] = [];
      let any = false;
      for (let y = ya; y <= yb; y++) {
        const py = y + 0.5;
        xs.length = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const p = pts[i];
          const q = pts[j];
          if (p.y > py !== q.y > py) xs.push(p.x + ((py - p.y) / (q.y - p.y)) * (q.x - p.x));
        }
        xs.sort((m, n) => m - n);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const xa = clampI(Math.ceil(xs[k] - 0.5), 0, w);
          const xb = clampI(Math.ceil(xs[k + 1] - 0.5) - 1, -1, w - 1);
          for (let x = xa; x <= xb; x++) {
            cb(y * w + x);
            any = true;
          }
        }
      }
      if (!any) cb(clampI(Math.floor(pts[0].y), 0, h - 1) * w + clampI(Math.floor(pts[0].x), 0, w - 1));
      return;
    }
    case 'wand': {
      const mask = magicWand(kelvin, w, h, a.x, a.y, a.tol);
      for (let i = 0; i < mask.length; i++) if (mask[i]) cb(i);
      return;
    }
  }
}

export function statsFor(a: Annotation, kelvin: Float32Array, w: number, h: number): Stats {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let n = 0;
  let iMin = 0;
  let iMax = 0;
  forEachPixel(a, kelvin, w, h, (i) => {
    const v = kelvin[i];
    sum += v;
    n++;
    if (v < min) {
      min = v;
      iMin = i;
    }
    if (v > max) {
      max = v;
      iMax = i;
    }
  });
  const pos = (i: number): Point => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 });
  if (!n) return { min: NaN, max: NaN, avg: NaN, n: 0, minPos: { x: 0, y: 0 }, maxPos: { x: 0, y: 0 } };
  return { min, max, avg: sum / n, n, minPos: pos(iMin), maxPos: pos(iMax) };
}

export interface Profile {
  /** Temperature at each sample, Kelvin. */
  values: Float32Array;
  /** Distance from the start in pixels. */
  dist: Float32Array;
}

/** Samples the pixels under a line, about one sample per pixel, without interpolation. */
export function lineProfile(a: { x1: number; y1: number; x2: number; y2: number }, kelvin: Float32Array, w: number, h: number): Profile {
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
  const n = Math.max(1, Math.ceil(len));
  const values = new Float32Array(n + 1);
  const dist = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const x = clampI(Math.floor(a.x1 + (a.x2 - a.x1) * f), 0, w - 1);
    const y = clampI(Math.floor(a.y1 + (a.y2 - a.y1) * f), 0, h - 1);
    values[i] = kelvin[y * w + x];
    dist[i] = len * f;
  }
  return { values, dist };
}

/** Flood fill (4-connected) of all pixels within ±tol of the seed pixel's temperature. */
export function magicWand(kelvin: Float32Array, w: number, h: number, sx: number, sy: number, tol: number): Uint8Array {
  const mask = new Uint8Array(w * h);
  const x0 = clampI(Math.floor(sx), 0, w - 1);
  const y0 = clampI(Math.floor(sy), 0, h - 1);
  const seed = kelvin[y0 * w + x0];
  const lo = seed - Math.abs(tol);
  const hi = seed + Math.abs(tol);
  const stack = new Int32Array(w * h);
  let sp = 0;
  stack[sp++] = y0 * w + x0;
  mask[y0 * w + x0] = 1;
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w;
    const tryPush = (j: number) => {
      if (!mask[j]) {
        const v = kelvin[j];
        if (v >= lo && v <= hi) {
          mask[j] = 1;
          stack[sp++] = j;
        }
      }
    };
    if (x > 0) tryPush(i - 1);
    if (x < w - 1) tryPush(i + 1);
    if (i >= w) tryPush(i - w);
    if (i < w * (h - 1)) tryPush(i + w);
  }
  return mask;
}

/** SVG path (image coordinates) tracing the boundary of a mask along pixel edges. */
export function maskOutline(mask: Uint8Array, w: number, h: number): string {
  const parts: string[] = [];
  // Horizontal edges, merged into runs.
  for (let y = 0; y <= h; y++) {
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const above = x < w && y > 0 ? mask[(y - 1) * w + x] : 0;
      const below = x < w && y < h ? mask[y * w + x] : 0;
      const edge = above !== below;
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) {
        parts.push(`M${start} ${y}H${x}`);
        start = -1;
      }
    }
  }
  for (let x = 0; x <= w; x++) {
    let start = -1;
    for (let y = 0; y <= h; y++) {
      const left = y < h && x > 0 ? mask[y * w + x - 1] : 0;
      const right = y < h && x < w ? mask[y * w + x] : 0;
      const edge = left !== right;
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) {
        parts.push(`M${x} ${start}V${y}`);
        start = -1;
      }
    }
  }
  return parts.join('');
}

/** Same boundary as a list of segments, for canvas export. */
export function maskSegments(mask: Uint8Array, w: number, h: number): number[] {
  const seg: number[] = [];
  const re = /M(\d+) (\d+)([HV])(\d+)/g;
  const path = maskOutline(mask, w, h);
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) {
    const x = +m[1];
    const y = +m[2];
    if (m[3] === 'H') seg.push(x, y, +m[4], y);
    else seg.push(x, y, x, +m[4]);
  }
  return seg;
}
