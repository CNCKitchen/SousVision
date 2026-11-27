// SPDX-License-Identifier: AGPL-3.0-or-later
import { ParseError } from '../core/types.ts';

export interface JpegSegment {
  marker: number;
  /** Start of the segment payload (after the 2-byte length). */
  start: number;
  /** End of the payload (exclusive). */
  end: number;
}

export interface JpegInfo {
  segments: JpegSegment[];
  /** Offset just past the EOI marker, i.e. where trailing data starts. */
  end: number;
  width: number;
  height: number;
}

export function isJpeg(b: Uint8Array): boolean {
  return b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/**
 * Walks the JPEG marker structure to find the real end of the image.
 * Searching for the last FF D9 is not safe: trailers and embedded thumbnails
 * may contain that byte pair.
 */
export function walkJpeg(b: Uint8Array): JpegInfo {
  if (!isJpeg(b)) throw new ParseError('Not a JPEG file');
  const n = b.length;
  const segments: JpegSegment[] = [];
  let width = 0;
  let height = 0;
  let p = 2;
  while (p + 1 < n) {
    if (b[p] !== 0xff) throw new ParseError(`Corrupt JPEG: expected marker at byte ${p}`);
    while (p + 1 < n && b[p + 1] === 0xff) p++; // fill bytes
    if (p + 1 >= n) break;
    const m = b[p + 1];
    p += 2;
    if (m === 0xd9) return { segments, end: p, width, height };
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xd8) continue; // no payload
    if (p + 2 > n) break;
    const len = (b[p] << 8) | b[p + 1];
    if (len < 2 || p + len > n) throw new ParseError(`Corrupt JPEG: bad segment length at byte ${p}`);
    segments.push({ marker: m, start: p + 2, end: p + len });
    const isSof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (isSof && len >= 7) {
      height = (b[p + 3] << 8) | b[p + 4];
      width = (b[p + 5] << 8) | b[p + 6];
    }
    p += len;
    if (m === 0xda) {
      // Entropy-coded data: skip to the next real marker.
      for (;;) {
        const q = b.indexOf(0xff, p);
        if (q < 0 || q + 1 >= n) throw new ParseError('Corrupt JPEG: scan data runs past the end of the file');
        const nx = b[q + 1];
        if (nx === 0x00 || (nx >= 0xd0 && nx <= 0xd7)) {
          p = q + 2;
        } else if (nx === 0xff) {
          p = q + 1;
        } else {
          p = q;
          break;
        }
      }
    }
  }
  throw new ParseError('Corrupt JPEG: no end-of-image marker');
}
