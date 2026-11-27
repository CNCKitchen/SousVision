// SPDX-License-Identifier: AGPL-3.0-or-later
// Small PNG writing helpers: CRC, chunk assembly, 16-bit greyscale encoding and text chunks.
import { zlibSync } from 'fflate';
import { PNG_SIG } from '../parsers/png16.ts';

let table: Uint32Array | null = null;

export function crc32(bytes: Uint8Array, seed = 0xffffffff): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = seed;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c;
}

export function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** 16-bit greyscale PNG. `littleEndianSamples` reproduces FLIR's byte-swapped files. */
export function encodeGrey16Png(samples: Uint16Array, width: number, height: number, littleEndianSamples = false): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 16; // bit depth
  ihdr[9] = 0; // greyscale
  const stride = width * 2 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = samples[y * width + x];
      const o = y * stride + 1 + x * 2;
      raw[o] = littleEndianSamples ? v & 0xff : v >> 8;
      raw[o + 1] = littleEndianSamples ? v >> 8 : v & 0xff;
    }
  }
  return concat([new Uint8Array(PNG_SIG), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlibSync(raw)), pngChunk('IEND', new Uint8Array(0))]);
}

/** Inserts tEXt chunks (Latin-1 keyword / text) right after IHDR. */
export function addPngText(png: Uint8Array, entries: Record<string, string>): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (const [key, value] of Object.entries(entries)) {
    const k = key.replace(/[^\x20-\x7e]/g, '').slice(0, 79);
    if (!k) continue;
    const text = Array.from(value, (ch) => (ch.charCodeAt(0) < 256 ? ch : '?')).join('');
    const data = new Uint8Array(k.length + 1 + text.length);
    for (let i = 0; i < k.length; i++) data[i] = k.charCodeAt(i);
    for (let i = 0; i < text.length; i++) data[k.length + 1 + i] = text.charCodeAt(i);
    chunks.push(pngChunk('tEXt', data));
  }
  if (!chunks.length) return png;
  const ihdrEnd = 8 + 12 + 13;
  return concat([png.subarray(0, ihdrEnd), ...chunks, png.subarray(ihdrEnd)]);
}
