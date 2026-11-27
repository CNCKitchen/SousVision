// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point } from './types.ts';

interface Base {
  id: string;
  label: string;
  /** Per-measurement overrides; null/undefined = use the image-wide setting. */
  eps?: number | null;
  reflK?: number | null;
}

export interface Spot extends Base {
  type: 'spot';
  x: number;
  y: number;
}
export interface Line extends Base {
  type: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface Box extends Base {
  type: 'rect' | 'ellipse';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Polygon extends Base {
  type: 'polygon';
  pts: Point[];
}
export interface Wand extends Base {
  type: 'wand';
  x: number;
  y: number;
  /** Tolerance around the seed temperature, Kelvin. */
  tol: number;
}

export type Annotation = Spot | Line | Box | Polygon | Wand;
export type AnnotationType = Annotation['type'];
export type StatKey = 'avg' | 'max' | 'min';

/** Difference between two measurements: value(a) − value(b). */
export interface Delta {
  id: string;
  a: string;
  b: string;
  statA: StatKey;
  statB: StatKey;
}

export interface Stats {
  min: number;
  max: number;
  avg: number;
  n: number;
  /** Pixel centres of the extremes, view coordinates. */
  minPos: Point;
  maxPos: Point;
}

export const TYPE_PREFIX: Record<AnnotationType, string> = { spot: 'Sp', line: 'Li', rect: 'Bx', ellipse: 'El', polygon: 'Po', wand: 'Wa' };
export const TYPE_NAME: Record<AnnotationType, string> = { spot: 'Spot', line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', polygon: 'Polygon', wand: 'Magic wand' };

export function isArea(a: Annotation): boolean {
  return a.type !== 'spot' && a.type !== 'line';
}

/** Applies a point mapping (rotation, flip, crop, move) to an annotation. */
export function mapAnnotation<T extends Annotation>(a: T, f: (p: Point) => Point): T {
  switch (a.type) {
    case 'spot':
    case 'wand': {
      const p = f({ x: a.x, y: a.y });
      return { ...a, x: p.x, y: p.y };
    }
    case 'line': {
      const p = f({ x: a.x1, y: a.y1 });
      const q = f({ x: a.x2, y: a.y2 });
      return { ...a, x1: p.x, y1: p.y, x2: q.x, y2: q.y };
    }
    case 'rect':
    case 'ellipse': {
      const p = f({ x: a.x0, y: a.y0 });
      const q = f({ x: a.x1, y: a.y1 });
      return { ...a, x0: Math.min(p.x, q.x), y0: Math.min(p.y, q.y), x1: Math.max(p.x, q.x), y1: Math.max(p.y, q.y) };
    }
    case 'polygon':
      return { ...a, pts: a.pts.map(f) };
  }
}

export function translate<T extends Annotation>(a: T, dx: number, dy: number): T {
  return mapAnnotation(a, (p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** Where the label is anchored (view coordinates). */
export function anchor(a: Annotation): Point {
  switch (a.type) {
    case 'spot':
    case 'wand':
      return { x: a.x, y: a.y };
    case 'line':
      return { x: a.x1, y: a.y1 };
    case 'rect':
    case 'ellipse':
      return { x: a.x0, y: a.y0 };
    case 'polygon': {
      let best = a.pts[0] ?? { x: 0, y: 0 };
      for (const p of a.pts) if (p.y < best.y || (p.y === best.y && p.x < best.x)) best = p;
      return best;
    }
  }
}

/** Draggable handles; `index` identifies the handle for `moveHandle`. */
export function handles(a: Annotation): Point[] {
  switch (a.type) {
    case 'line':
      return [
        { x: a.x1, y: a.y1 },
        { x: a.x2, y: a.y2 },
      ];
    case 'rect':
    case 'ellipse':
      return [
        { x: a.x0, y: a.y0 },
        { x: a.x1, y: a.y0 },
        { x: a.x1, y: a.y1 },
        { x: a.x0, y: a.y1 },
      ];
    case 'polygon':
      return a.pts;
    default:
      return [];
  }
}

export function moveHandle<T extends Annotation>(a: T, index: number, p: Point): T {
  switch (a.type) {
    case 'line':
      return index === 0 ? { ...a, x1: p.x, y1: p.y } : { ...a, x2: p.x, y2: p.y };
    case 'rect':
    case 'ellipse': {
      // The opposite corner stays fixed.
      const fx = index === 0 || index === 3 ? a.x1 : a.x0;
      const fy = index === 0 || index === 1 ? a.y1 : a.y0;
      return { ...a, x0: Math.min(fx, p.x), x1: Math.max(fx, p.x), y0: Math.min(fy, p.y), y1: Math.max(fy, p.y) };
    }
    case 'polygon':
      return { ...a, pts: a.pts.map((q, i) => (i === index ? p : q)) };
    default:
      return a;
  }
}

/** After a corner drag crosses the fixed corner the handle index changes; find it again. */
export function nearestHandle(a: Annotation, p: Point): number {
  let best = 0;
  let bd = Infinity;
  handles(a).forEach((h, i) => {
    const d = (h.x - p.x) ** 2 + (h.y - p.y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}
