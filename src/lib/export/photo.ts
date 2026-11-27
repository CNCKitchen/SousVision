// SPDX-License-Identifier: AGPL-3.0-or-later
import { srcToView, type Transform } from '../core/transform.ts';
import type { Doc } from '../state/app.svelte.ts';

/**
 * Offsets in the FLIR alignment record are in visible-photo pixels at the photo's stored size.
 */
const OFFSET_UNIT = 1;

/** Rectangle of the visible photo (in photo pixels) that the thermal frame covers. */
export function photoFrame(doc: Doc): { x: number; y: number; w: number; h: number } {
  const v = doc.image.visible!;
  const { width: sw, height: sh } = doc.image;
  const b = doc.s.blend;
  const w = v.width / (v.scale * b.scale);
  const h = (w * sh) / sw;
  const cx = v.width / 2 + v.offsetX * OFFSET_UNIT + (b.dx * w) / sw;
  const cy = v.height / 2 + v.offsetY * OFFSET_UNIT + (b.dy * h) / sh;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/**
 * Draws the visible photo registered to the current thermal view (same rotation, flip and crop)
 * so that it fills a canvas of outW × outH.
 */
export function drawPhoto(ctx: CanvasRenderingContext2D, doc: Doc, outW: number, outH: number, t: Transform): void {
  const bmp = doc.photo;
  if (!bmp || !doc.image.visible) return;
  const { width: sw, height: sh } = doc.image;
  const f = photoFrame(doc);
  // Affine map source pixel → view pixel, from three probe points.
  const o = srcToView({ x: 0, y: 0 }, sw, sh, t);
  const ex = srcToView({ x: 1, y: 0 }, sw, sh, t);
  const ey = srcToView({ x: 0, y: 1 }, sw, sh, t);
  const k = outW / doc.width;
  ctx.save();
  ctx.setTransform((ex.x - o.x) * k, (ex.y - o.y) * k, (ey.x - o.x) * k, (ey.y - o.y) * k, o.x * k, o.y * k);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Scale factors between the bitmap and the nominal photo size (they match unless the decoder resized).
  const bx = bmp.width / doc.image.visible.width;
  const by = bmp.height / doc.image.visible.height;
  ctx.drawImage(bmp, f.x * bx, f.y * by, f.w * bx, f.h * by, 0, 0, sw, sh);
  ctx.restore();
  void outH;
}
