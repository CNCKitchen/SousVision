// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Fluke TC01A images saved by the "iSee" Android app.
// Layout: ordinary JPEG, then a trailer:
//   u32 LE version (2) · u32 LE length · UTF-8 JSON · u32 LE length · second JSON · 190-byte footer
// The first JSON carries `temperatureDataJson`, a string holding a JSON array of signed bytes.
// Read as uint16 LE they are apparent temperatures in 1/64 K, row-major, in the JPEG's orientation.

import { Reader, contentHash } from '../core/bytes.ts';
import { C2K, flukeRadiometry } from '../core/radiometry.ts';
import { LIMITS, ParseError, type MetaEntry, type ParserPlugin, type ThermalImage } from '../core/types.ts';
import { isJpeg, walkJpeg } from './jpeg.ts';

const FOOTER_LEN = 190;
const KEY = 'temperatureDataJson';
const KEY_BYTES = Array.from(KEY, (c) => c.charCodeAt(0));

function findKey(b: Uint8Array, from: number, to: number): boolean {
  const limit = Math.min(b.length, to) - KEY_BYTES.length;
  const first = KEY_BYTES[0];
  for (let i = b.indexOf(first, from); i >= 0 && i <= limit; i = b.indexOf(first, i + 1)) {
    let j = 1;
    while (j < KEY_BYTES.length && b[i + j] === KEY_BYTES[j]) j++;
    if (j === KEY_BYTES.length) return true;
  }
  return false;
}

interface Footer {
  width: number;
  height: number;
  timestamp?: string;
  emissivity?: number;
  reflectedC?: number;
  make?: string;
  model?: string;
  gps?: { lat: number; lon: number };
}

function parseFooter(f: Uint8Array, jpegLength: number): Footer | null {
  if (f.length < 48) return null;
  const r = new Reader(f, true);
  if (r.u32(8) !== jpegLength) return null;
  const out: Footer = { width: r.u16(14), height: r.u16(16) };
  const ts = r.str(18, 14);
  if (/^\d{14}$/.test(ts)) {
    out.timestamp = `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)} ${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)}`;
  }
  // Emissivity and reflected temperature follow the timestamp; scan a small window so that
  // a shifted layout in a future app version degrades to defaults instead of nonsense.
  for (let o = 32; o + 8 <= Math.min(f.length, 64); o++) {
    const e = r.f32(o);
    const t = r.f32(o + 4);
    if (e >= 0.01 && e <= 1 && t > -60 && t < 500 && Math.abs(e * 100 - Math.round(e * 100)) < 1e-3) {
      out.emissivity = e;
      out.reflectedC = t;
      break;
    }
  }
  // Fixed-width, space-padded strings: make at 50, model at 82 (32 bytes each).
  const word = (off: number) => {
    const w = f.length >= off + 32 ? r.str(off, 32) : '';
    return /^[A-Za-z][\w -]{1,30}$/.test(w) ? w : undefined;
  };
  out.make = word(50);
  out.model = word(82);
  // Two float64 values after the strings hold a GPS position when the phone had a fix.
  if (f.length >= 162) {
    const dv = new DataView(f.buffer, f.byteOffset, f.byteLength);
    const lon = dv.getFloat64(146, true);
    const lat = dv.getFloat64(154, true);
    const ok = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    if (ok && (Math.abs(lat) > 1e-6 || Math.abs(lon) > 1e-6)) out.gps = { lat, lon };
  }
  return out;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const flukePlugin: ParserPlugin = {
  id: 'fluke-isee',
  label: 'Fluke TC01A (iSee)',

  detect(bytes) {
    if (!isJpeg(bytes)) return false;
    try {
      const { end } = walkJpeg(bytes);
      if (bytes.length - end < 64) return false;
      // Trailer: u32 version, u32 length, then a JSON object that contains the temperature key.
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const len = dv.getUint32(end + 4, true);
      if (bytes[end + 8] !== 0x7b || len > bytes.length - end - 8) return false;
      return findKey(bytes, end + 8, end + 8 + len);
    } catch {
      return false;
    }
  },

  parse(bytes, name) {
    const jpeg = walkJpeg(bytes);
    const r = new Reader(bytes, true);
    let p = jpeg.end;
    const version = r.u32(p);
    const len1 = r.u32(p + 4);
    if (len1 < 2 || len1 > LIMITS.maxFileBytes) throw new ParseError('Fluke trailer: implausible metadata length');
    const jsonText = new TextDecoder('utf-8', { fatal: false }).decode(r.slice(p + 8, len1));
    p += 8 + len1;
    const main = safeJson(jsonText);
    if (!main || typeof main !== 'object') throw new ParseError('Fluke trailer: metadata is not valid JSON');
    const j = main as Record<string, unknown>;

    // Second JSON block (HT_target / LT_target) is skipped; the footer is whatever remains.
    let footer: Footer | null = null;
    if (p + 4 <= bytes.length) {
      const len2 = r.u32(p);
      const fStart = p + 4 + len2;
      if (fStart <= bytes.length) footer = parseFooter(bytes.subarray(fStart), jpeg.end);
    }
    if (!footer && bytes.length - jpeg.end > FOOTER_LEN) {
      footer = parseFooter(bytes.subarray(bytes.length - FOOTER_LEN), jpeg.end);
    }

    const rawField = j[KEY];
    const arr = typeof rawField === 'string' ? safeJson(rawField) : rawField;
    if (!Array.isArray(arr) || arr.length < 2 || arr.length % 2 !== 0) {
      throw new ParseError('Fluke trailer: temperature data missing or malformed');
    }
    const count = arr.length / 2;
    if (count > LIMITS.maxPixels) throw new ParseError('Fluke trailer: temperature array too large');

    // The footer stores the JPEG size, not the sensor size, so the sensor size is inferred:
    // the data is in the JPEG's orientation, so width / height must match the picture's aspect ratio.
    let width = 0;
    let height = 0;
    if (footer && footer.width * footer.height === count) {
      width = footer.width;
      height = footer.height;
    } else if (jpeg.width > 0 && jpeg.height > 0) {
      const w = Math.round(Math.sqrt((count * jpeg.width) / jpeg.height));
      if (w > 0 && count % w === 0) {
        width = w;
        height = count / w;
      }
    }
    if (!width) {
      const portrait = jpeg.height >= jpeg.width;
      const candidates: [number, number][] = [
        [192, 256],
        [256, 192],
        [120, 160],
        [160, 120],
        [240, 320],
        [320, 240],
        [384, 512],
        [512, 384],
      ];
      const hit = candidates.find(([w, h]) => w * h === count && h >= w === portrait);
      if (!hit) throw new ParseError(`Fluke trailer: cannot determine image size for ${count} pixels`);
      [width, height] = hit;
    }

    const signal = new Uint16Array(count);
    let lo = 65535;
    let hi = 0;
    for (let i = 0; i < count; i++) {
      const a = arr[2 * i];
      const b = arr[2 * i + 1];
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < -128 || a > 255 || b < -128 || b > 255) {
        throw new ParseError('Fluke trailer: temperature data contains non-byte values');
      }
      const v = (a & 0xff) | ((b & 0xff) << 8);
      signal[i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const warnings: string[] = [];
    if (version !== 2) warnings.push(`Unknown trailer version ${version}; decoded with the version 2 layout.`);
    if (lo / 64 < 150 || hi / 64 > 1300) warnings.push('Temperature data is outside the plausible range; the file layout may have changed.');

    // float32 → tidy decimal (0.949999988 → 0.95)
    const emissivity = Math.round((footer?.emissivity ?? 0.95) * 1000) / 1000;
    const reflectedC = footer?.reflectedC ?? 25;
    const make = footer?.make ? footer.make.charAt(0).toUpperCase() + footer.make.slice(1) : 'Fluke';
    const model = footer?.model ?? 'TC01A';

    const meta: MetaEntry[] = [
      { label: 'Camera', value: `${make} ${model}` },
      { label: 'File format', value: `iSee trailer v${version}` },
      { label: 'Thermal resolution', value: `${width} × ${height}` },
    ];
    if (footer?.timestamp) meta.push({ label: 'Captured', value: footer.timestamp });
    meta.push({ label: 'Stored emissivity', value: emissivity.toFixed(2) });
    meta.push({ label: 'Stored reflected temp.', value: `${reflectedC.toFixed(1)} °C` });
    const dist = j['distance'];
    if (typeof dist === 'number' || typeof dist === 'string') meta.push({ label: 'Distance setting', value: String(dist).slice(0, 40) });
    const sn = j['sn'];
    if (typeof sn === 'string' && sn) meta.push({ label: 'Serial number', value: sn.slice(0, 80), private: true });
    const province = j['province'];
    if (typeof province === 'string' && province) meta.push({ label: 'Location', value: province.slice(0, 120), private: true });
    if (footer?.gps) {
      meta.push({ label: 'GPS position', value: `${footer.gps.lat.toFixed(5)}, ${footer.gps.lon.toFixed(5)}`, private: true });
    }
    const fw = j['firmwareVer'];
    if (typeof fw === 'string' && fw) meta.push({ label: 'Firmware', value: fw.slice(0, 40) });

    const img: ThermalImage = {
      id: contentHash(bytes),
      name,
      format: this.id,
      camera: `${make} ${model}`,
      width,
      height,
      signal,
      radiometry: flukeRadiometry({ emissivity, reflectedK: reflectedC + C2K }),
      stepK: 1 / 16,
      capturedAt: footer?.timestamp,
      meta,
      estimated: false,
      warnings,
    };
    return img;
  },
};
