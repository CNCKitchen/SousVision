// SPDX-License-Identifier: AGPL-3.0-or-later
import { Unzlib } from 'fflate';
import { Reader, startsWith } from '../core/bytes.ts';
import { LIMITS, ParseError } from '../core/types.ts';

export const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface GreyPng {
  width: number;
  height: number;
  bitDepth: 8 | 16;
  /** Raw sample bytes after unfiltering: 1 or 2 bytes per pixel, PNG (big-endian) order. */
  data: Uint8Array;
}

/**
 * Minimal PNG decoder for non-interlaced greyscale images at full bit depth.
 * A <canvas> would truncate 16-bit samples to 8 bits, so this is done by hand.
 */
export function decodeGreyPng(bytes: Uint8Array): GreyPng {
  if (!startsWith(bytes, PNG_SIG)) throw new ParseError('Not a PNG stream');
  const r = new Reader(bytes, false);
  let p = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  const idat: Uint8Array[] = [];
  let seenEnd = false;
  while (p + 12 <= bytes.length && !seenEnd) {
    const len = r.u32(p);
    const type = r.str(p + 4, 4);
    const body = r.slice(p + 8, len);
    if (type === 'IHDR') {
      width = r.u32(p + 8);
      height = r.u32(p + 12);
      bitDepth = r.u8(p + 16);
      const colorType = r.u8(p + 17);
      const interlace = r.u8(p + 20);
      if (colorType !== 0) throw new ParseError(`Unsupported PNG colour type ${colorType} (expected greyscale)`);
      if (bitDepth !== 8 && bitDepth !== 16) throw new ParseError(`Unsupported PNG bit depth ${bitDepth}`);
      if (interlace !== 0) throw new ParseError('Interlaced PNG is not supported');
      if (width < 1 || height < 1 || width > LIMITS.maxDimension || height > LIMITS.maxDimension || width * height > LIMITS.maxPixels) {
        throw new ParseError(`Unreasonable PNG size ${width}×${height}`);
      }
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      seenEnd = true;
    }
    p += 12 + len;
  }
  if (!width || !idat.length) throw new ParseError('PNG has no image data');

  const bpp = bitDepth / 8;
  const stride = width * bpp;
  const expected = (stride + 1) * height;
  const raw = inflateBounded(idat, expected);
  if (raw.length < expected) throw new ParseError('PNG image data is truncated');

  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    const up = dst - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0;
      const b = y > 0 ? out[up + x] : 0;
      const c = x >= bpp && y > 0 ? out[up + x - bpp] : 0;
      let v = raw[src + x];
      switch (filter) {
        case 0:
          break;
        case 1:
          v += a;
          break;
        case 2:
          v += b;
          break;
        case 3:
          v += (a + b) >> 1;
          break;
        case 4: {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default:
          throw new ParseError(`Corrupt PNG: unknown filter ${filter}`);
      }
      out[dst + x] = v & 0xff;
    }
  }
  return { width, height, bitDepth: bitDepth as 8 | 16, data: out };
}

/** Inflates zlib data but refuses to produce more than `limit` bytes (zip-bomb guard). */
function inflateBounded(chunks: Uint8Array[], limit: number): Uint8Array {
  const out = new Uint8Array(limit);
  let n = 0;
  let overflow = false;
  const inflater = new Unzlib((chunk) => {
    if (overflow) return;
    if (n + chunk.length > limit) {
      overflow = true;
      return;
    }
    out.set(chunk, n);
    n += chunk.length;
  });
  try {
    for (let i = 0; i < chunks.length && !overflow; i++) {
      // Feed in slices so an oversized stream is abandoned early.
      const c = chunks[i];
      for (let o = 0; o < c.length && !overflow; o += 65536) {
        inflater.push(c.subarray(o, Math.min(c.length, o + 65536)), i === chunks.length - 1 && o + 65536 >= c.length);
      }
    }
  } catch (e) {
    throw new ParseError(`Corrupt PNG data: ${(e as Error).message ?? e}`);
  }
  if (overflow) throw new ParseError('PNG data is larger than its header claims');
  return out.subarray(0, n);
}
