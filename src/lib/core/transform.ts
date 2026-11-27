// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point, Rect } from './types.ts';

/**
 * View transform, applied in this order: crop (source pixels) → horizontal flip → rotation
 * by `rot` quarter turns clockwise. Vertical flip is a horizontal flip plus two quarter turns.
 */
export interface Transform {
  rot: 0 | 1 | 2 | 3;
  flipH: boolean;
  crop: Rect | null;
}

export const IDENTITY: Transform = { rot: 0, flipH: false, crop: null };

export function cropRect(srcW: number, srcH: number, t: Transform): Rect {
  if (!t.crop) return { x: 0, y: 0, w: srcW, h: srcH };
  const x = Math.min(srcW - 1, Math.max(0, Math.round(t.crop.x)));
  const y = Math.min(srcH - 1, Math.max(0, Math.round(t.crop.y)));
  const w = Math.min(srcW - x, Math.max(1, Math.round(t.crop.w)));
  const h = Math.min(srcH - y, Math.max(1, Math.round(t.crop.h)));
  return { x, y, w, h };
}

export function viewSize(srcW: number, srcH: number, t: Transform): { width: number; height: number } {
  const c = cropRect(srcW, srcH, t);
  return t.rot % 2 ? { width: c.h, height: c.w } : { width: c.w, height: c.h };
}

/** Continuous coordinates: pixel (i, j) covers [i, i+1) × [j, j+1). */
export function srcToView(p: Point, srcW: number, srcH: number, t: Transform): Point {
  const c = cropRect(srcW, srcH, t);
  let x = p.x - c.x;
  let y = p.y - c.y;
  if (t.flipH) x = c.w - x;
  let w = c.w;
  let h = c.h;
  for (let i = 0; i < t.rot; i++) {
    [x, y] = [h - y, x];
    [w, h] = [h, w];
  }
  return { x, y };
}

export function viewToSrc(p: Point, srcW: number, srcH: number, t: Transform): Point {
  const c = cropRect(srcW, srcH, t);
  let { x, y } = p;
  // Size of the view before undoing each quarter turn.
  let w = t.rot % 2 ? c.h : c.w;
  let h = t.rot % 2 ? c.w : c.h;
  for (let i = 0; i < t.rot; i++) {
    [x, y] = [y, w - x];
    [w, h] = [h, w];
  }
  if (t.flipH) x = c.w - x;
  return { x: x + c.x, y: y + c.y };
}

type Typed = Uint16Array | Float32Array | Uint8Array | Uint32Array;

/** Resamples a row-major array into view orientation (nearest pixel, no interpolation). */
export function applyTransform<T extends Typed>(src: T, srcW: number, srcH: number, t: Transform): { data: T; width: number; height: number } {
  const { width, height } = viewSize(srcW, srcH, t);
  if (t.rot === 0 && !t.flipH && !t.crop) return { data: src, width, height };
  const Ctor = src.constructor as new (n: number) => T;
  const out = new Ctor(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = viewToSrc({ x: x + 0.5, y: y + 0.5 }, srcW, srcH, t);
      const sx = Math.min(srcW - 1, Math.max(0, Math.floor(s.x)));
      const sy = Math.min(srcH - 1, Math.max(0, Math.floor(s.y)));
      out[y * width + x] = src[sy * srcW + sx];
    }
  }
  return { data: out, width, height };
}

export function rotate(t: Transform, quarterTurnsCw: number): Transform {
  return { ...t, rot: ((((t.rot + quarterTurnsCw) % 4) + 4) % 4) as Transform['rot'] };
}

/** Mirror the current view left–right. */
export function flipHorizontal(t: Transform): Transform {
  // A flip after rotation equals a flip before it with the rotation reversed.
  return { ...t, flipH: !t.flipH, rot: ((4 - t.rot) % 4) as Transform['rot'] };
}

/** Mirror the current view top–bottom. */
export function flipVertical(t: Transform): Transform {
  return rotate(flipHorizontal(t), 2);
}

/** Crop to a rectangle given in current view coordinates. */
export function cropView(t: Transform, viewRect: Rect, srcW: number, srcH: number): Transform {
  const a = viewToSrc({ x: viewRect.x, y: viewRect.y }, srcW, srcH, t);
  const b = viewToSrc({ x: viewRect.x + viewRect.w, y: viewRect.y + viewRect.h }, srcW, srcH, t);
  const x0 = Math.max(0, Math.round(Math.min(a.x, b.x)));
  const y0 = Math.max(0, Math.round(Math.min(a.y, b.y)));
  const x1 = Math.min(srcW, Math.round(Math.max(a.x, b.x)));
  const y1 = Math.min(srcH, Math.round(Math.max(a.y, b.y)));
  if (x1 - x0 < 2 || y1 - y0 < 2) return t;
  return { ...t, crop: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}
