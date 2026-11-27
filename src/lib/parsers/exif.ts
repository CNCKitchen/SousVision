// SPDX-License-Identifier: AGPL-3.0-or-later
// Minimal EXIF reader: just enough to report capture time and whether a GPS position is embedded.
import { Reader, startsWith } from '../core/bytes.ts';

export interface ExifSummary {
  make?: string;
  model?: string;
  dateTime?: string;
  gps?: { lat: number; lon: number };
}

const EXIF_SIG = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];

export function isExifSegment(payload: Uint8Array): boolean {
  return startsWith(payload, EXIF_SIG);
}

interface Entry {
  type: number;
  count: number;
  valueOffset: number; // absolute offset of the value bytes
}

function readIfd(r: Reader, off: number): Map<number, Entry> {
  const out = new Map<number, Entry>();
  const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  const n = r.u16(off);
  if (n > 512) return out;
  for (let i = 0; i < n; i++) {
    const e = off + 2 + i * 12;
    const tag = r.u16(e);
    const type = r.u16(e + 2);
    const count = r.u32(e + 4);
    const size = (sizes[type] ?? 0) * count;
    if (!size || size > 65536) continue;
    out.set(tag, { type, count, valueOffset: size <= 4 ? e + 8 : r.u32(e + 8) });
  }
  return out;
}

function ascii(r: Reader, e?: Entry): string | undefined {
  if (!e || e.type !== 2) return undefined;
  const s = r.str(e.valueOffset, Math.min(e.count, 128));
  return s || undefined;
}

function dms(r: Reader, e?: Entry): number | undefined {
  if (!e || e.type !== 5 || e.count !== 3) return undefined;
  let v = 0;
  for (let i = 0; i < 3; i++) {
    const num = r.u32(e.valueOffset + i * 8);
    const den = r.u32(e.valueOffset + i * 8 + 4);
    if (!den) return undefined;
    v += num / den / 60 ** i;
  }
  return v;
}

export function parseExif(payload: Uint8Array): ExifSummary {
  const out: ExifSummary = {};
  try {
    const tiff = payload.subarray(6);
    if (tiff.length < 8) return out;
    const le = tiff[0] === 0x49;
    const r = new Reader(tiff, le);
    if (r.u16(2) !== 42) return out;
    const ifd0 = readIfd(r, r.u32(4));
    out.make = ascii(r, ifd0.get(0x010f));
    out.model = ascii(r, ifd0.get(0x0110));
    out.dateTime = ascii(r, ifd0.get(0x0132));
    const exifPtr = ifd0.get(0x8769);
    if (exifPtr) {
      const sub = readIfd(r, r.u32(exifPtr.valueOffset));
      out.dateTime = ascii(r, sub.get(0x9003)) ?? out.dateTime;
    }
    const gpsPtr = ifd0.get(0x8825);
    if (gpsPtr) {
      const g = readIfd(r, r.u32(gpsPtr.valueOffset));
      const lat = dms(r, g.get(2));
      const lon = dms(r, g.get(4));
      if (lat !== undefined && lon !== undefined) {
        const south = ascii(r, g.get(1)) === 'S';
        const west = ascii(r, g.get(3)) === 'W';
        if (lat !== 0 || lon !== 0) out.gps = { lat: south ? -lat : lat, lon: west ? -lon : lon };
      }
    }
    if (out.dateTime) {
      const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/.exec(out.dateTime);
      out.dateTime = m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}` : undefined;
    }
  } catch {
    // EXIF is informational only; ignore malformed blocks.
  }
  return out;
}
