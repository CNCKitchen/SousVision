// SPDX-License-Identifier: AGPL-3.0-or-later
//
// infiRay (Xtherm) - files written by the Android app that ships with infiRay USB
// modules (here a T3 module, module name "T3-317-13", 384 x 288 sensor).
//
// The app writes the rendered picture as a PNG - with a .jpg extension - and appends
// a fixed-size blob after the IEND chunk:
//
//   +0            uint16 LE raw frame, w x h sensor counts
//   +w*h*2        frame statistics: FPA codes, max and min count with the pixel each
//                 was found at, average count, centre count, three user spot counts
//   +223488       camera block: calibration constants and the settings in force
//   +224266       u8 flag, f32 max, f32 min, f32 centre value, char[14] timestamp
//   +224293       float32 LE temperature matrix in degrees C, w x h, row-major
//   ...           zero padding (the blob is always 1 535 212 bytes)
//   end - 177     footer: "InfIRaY", module name char[32], serial char[32], signature
//
// Offsets are derived from the timestamp, not hard-coded, so a shifted layout in a
// future app version is detected instead of read as nonsense.
//
// The temperature matrix is the signal. It is what the camera computed and what its
// own app shows, so emissivity and reflected temperature are reported but cannot be
// re-applied. The raw counts are not dead data either - the camera block carries
// every constant the camera's conversion needs - but re-deriving temperatures from
// them would only recompute what the file already stores.

import { Reader, contentHash, startsWith } from '../core/bytes.ts';
import { C2K, fixedRadiometry } from '../core/radiometry.ts';
import { LIMITS, ParseError, type MetaEntry, type ParserPlugin, type ThermalImage } from '../core/types.ts';
import { isJpeg, walkJpeg } from './jpeg.ts';
import { PNG_SIG } from './png16.ts';

const MAGIC = 'InfIRaY';
const MAGIC_BYTES = Uint8Array.from(MAGIC, (c) => c.charCodeAt(0));
/** Bytes between the flag byte and the timestamp: flag + three float32 values. */
const HEADER_BEFORE_TS = 13;
/** The camera block sits this many bytes before the temperature header. */
const CAMERA_BLOCK = 778;

/** Field offsets inside the camera block. Before the calibration constants sit
 *  cal_00 (u16, offset of the camera's temperature table) at +0 and the detector
 *  temperature code (u16) at +4; both are only needed to recompute temperatures. */
const CB_SHUTTER = 2; // u16, shutter temperature in 0.1 K steps above 273.15
const CB_CAL01 = 6; // f32 x5, calibration constants cal_01 .. cal_05
const CB_CORRECTION = 26; // f32, user temperature correction
const CB_REFLECTED = 30; // f32, reflected temperature in degrees C
const CB_AMBIENT = 34; // f32, ambient temperature in degrees C
const CB_HUMIDITY = 38; // f32, relative humidity as a fraction
const CB_EMISSIVITY = 42; // f32, emissivity in force
const CB_DISTANCE = 46; // u16, measurement distance in metres
const CB_FIRMWARE = 48; // char[16]
const CB_SERIAL = 64; // char[16]
const CB_MODULE = 80; // char[16]

/** Field offsets inside the frame statistics record behind the raw frame. The
 *  record starts with the FPA average and the FPA temperature code (both u16),
 *  which only the camera's own conversion needs. */
const ST_MAX_X = 4;
const ST_MAX_Y = 6;
const ST_MAX_RAW = 8;
const ST_MIN_X = 10;
const ST_MIN_Y = 12;
const ST_MIN_RAW = 14;
const ST_AVERAGE_RAW = 16;
const ST_CENTRE_RAW = 24;
const STATS_SIZE = 32;

/** Sensor sizes of the modules these apps drive; the blob stores no width or height. */
const SENSORS: [number, number][] = [
  [384, 288],
  [256, 192],
  [512, 384],
  [640, 512],
  [320, 240],
  [160, 120],
  [128, 96],
];

function indexOfBytes(b: Uint8Array, needle: Uint8Array, from = 0): number {
  const first = needle[0];
  for (let i = b.indexOf(first, from); i >= 0; i = b.indexOf(first, i + 1)) {
    let j = 1;
    while (j < needle.length && b[i + j] === needle[j]) j++;
    if (j === needle.length) return i;
  }
  return -1;
}

/** End of the image container: where the appended blob starts. */
function containerEnd(b: Uint8Array): number {
  if (isJpeg(b)) {
    try {
      return walkJpeg(b).end;
    } catch {
      return -1;
    }
  }
  if (!startsWith(b, PNG_SIG)) return -1;
  // Walk the chunk table: scanning for the "IEND" bytes is not safe, the blob may contain them.
  const r = new Reader(b, false);
  let p = 8;
  while (p + 12 <= b.length) {
    const len = r.u32(p);
    const type = r.str(p + 4, 4);
    if (len > b.length - p - 12) return -1;
    if (type === 'IEND') return p + 12 + len;
    p += 12 + len;
  }
  return -1;
}

/** First 14-digit timestamp (YYYYMMDDhhmmss, year 20xx) at or after `from`. */
function findTimestamp(b: Uint8Array, from: number, to: number): number {
  for (let i = Math.max(0, from); i + 14 <= to; i++) {
    let ok = b[i] === 0x32 && b[i + 1] === 0x30;
    for (let j = 0; ok && j < 14; j++) ok = b[i + j] >= 0x30 && b[i + j] <= 0x39;
    if (!ok) continue;
    const month = (b[i + 4] - 0x30) * 10 + (b[i + 5] - 0x30);
    const day = (b[i + 6] - 0x30) * 10 + (b[i + 7] - 0x30);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return i;
  }
  return -1;
}

function stamp(text: string): string | undefined {
  if (!/^\d{14}$/.test(text)) return undefined;
  return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)} ${text.slice(8, 10)}:${text.slice(10, 12)}:${text.slice(12, 14)}`;
}

const inRange = (v: number) => Number.isFinite(v) && v > -60 && v < 700;

interface Located {
  /** Start of the appended blob. */
  blobStart: number;
  blob: Uint8Array;
  /** Offsets inside the blob. */
  magic: number;
  header: number;
  matrix: number;
  timestamp: string;
  maxC: number;
  minC: number;
  centreC: number;
}

function locate(bytes: Uint8Array): Located {
  const blobStart = containerEnd(bytes);
  if (blobStart < 0) throw new ParseError('No image container end found');
  const blob = bytes.subarray(blobStart);
  if (blob.length < 1024) throw new ParseError('No data appended to the image');
  const magic = indexOfBytes(blob.subarray(Math.max(0, blob.length - 8192)), MAGIC_BYTES);
  const magicAt = magic < 0 ? -1 : Math.max(0, blob.length - 8192) + magic;
  if (magicAt < 0) throw new ParseError('No infiRay footer');

  const ts = findTimestamp(blob, 0, magicAt);
  if (ts < 0) throw new ParseError('No timestamp in the appended data');
  const header = ts - HEADER_BEFORE_TS;
  if (header < 0) throw new ParseError('Temperature header runs before the raw frame');
  const r = new Reader(blob, true);
  const maxC = r.f32(header + 1);
  const minC = r.f32(header + 5);
  const centreC = r.f32(header + 9);
  if (!inRange(maxC) || !inRange(minC) || !inRange(centreC) || maxC <= minC) {
    throw new ParseError('Implausible temperature header values');
  }
  const matrix = ts + 14;
  if (matrix + 4 > magicAt) throw new ParseError('Temperature matrix does not fit before the footer');
  return { blobStart, blob, magic: magicAt, header, matrix, timestamp: r.str(ts, 14), maxC, minC, centreC };
}

/** Reads the float32 °C matrix of `count` pixels; returns null if the data is not a temperature field. */
function readMatrix(loc: Located, count: number): Float32Array | null {
  if (count > LIMITS.maxPixels || loc.matrix + count * 4 > loc.magic) return null;
  const copy = new Uint8Array(count * 4);
  copy.set(loc.blob.subarray(loc.matrix, loc.matrix + count * 4));
  const c = new Float32Array(copy.buffer);
  // The camera's own min/max frame the matrix; a wrong pixel count does not.
  const lo = loc.minC - 2;
  const hi = loc.maxC + 2;
  let ok = 0;
  for (let i = 0; i < count; i++) if (c[i] >= lo && c[i] <= hi) ok++;
  return ok >= count - Math.max(1, Math.round(count * 0.05)) ? c : null;
}

/** Smallest gap between neighbouring distinct values, a stand-in for the file's quantisation. */
function stepK(c: Float32Array): number {
  const s = Float32Array.from(c).sort();
  const gaps: number[] = [];
  for (let i = 1; i < s.length && gaps.length < 4096; i++) {
    const d = s[i] - s[i - 1];
    if (d > 1e-6) gaps.push(d);
  }
  if (!gaps.length) return 0;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/** What the camera recorded about the raw frame, including where hot and cold pixel sit. */
interface FrameStats {
  maxX: number;
  maxY: number;
  maxRaw: number;
  minX: number;
  minY: number;
  minRaw: number;
  averageRaw: number;
  centreRaw: number;
}

function readStats(r: Reader, at: number, width: number, height: number): FrameStats | null {
  if (at < 0 || at + STATS_SIZE > r.length) return null;
  const s = {
    maxX: r.u16(at + ST_MAX_X),
    maxY: r.u16(at + ST_MAX_Y),
    maxRaw: r.u16(at + ST_MAX_RAW),
    minX: r.u16(at + ST_MIN_X),
    minY: r.u16(at + ST_MIN_Y),
    minRaw: r.u16(at + ST_MIN_RAW),
    averageRaw: r.u16(at + ST_AVERAGE_RAW),
    centreRaw: r.u16(at + ST_CENTRE_RAW),
  };
  if (s.maxRaw === 0 || s.maxRaw < s.minRaw) return null;
  if (s.maxX >= width || s.maxY >= height || s.minX >= width || s.minY >= height) return null;
  return s;
}

/** Calibration constants and settings the camera had in force when it wrote the file.
 *  `cal` and `correction` are read but unused by the viewer: they are what anyone
 *  recomputing temperatures from the raw counts would need. */
interface CameraSettings {
  cal: number[];
  correction: number;
  reflectedC: number;
  ambientC: number;
  humidity: number;
  emissivity: number;
  distanceM: number;
  shutterC: number;
  firmware: string;
  serial: string;
  module: string;
}

function readCamera(r: Reader, at: number): CameraSettings | null {
  if (at < 0 || at + CB_MODULE + 16 > r.length) return null;
  const firmware = r.str(at + CB_FIRMWARE, 16);
  // The version string is the most recognisable field of the block; without it the
  // block is not where it should be and its numbers mean nothing.
  if (!/^\d+\.\d+\.\d+/.test(firmware)) return null;
  const cal: number[] = [];
  for (let i = 0; i < 5; i++) cal.push(r.f32(at + CB_CAL01 + i * 4));
  return {
    cal,
    correction: r.f32(at + CB_CORRECTION),
    reflectedC: r.f32(at + CB_REFLECTED),
    ambientC: r.f32(at + CB_AMBIENT),
    humidity: r.f32(at + CB_HUMIDITY),
    emissivity: r.f32(at + CB_EMISSIVITY),
    distanceM: r.u16(at + CB_DISTANCE),
    shutterC: r.u16(at + CB_SHUTTER) / 10 - C2K,
    firmware,
    serial: r.str(at + CB_SERIAL, 16),
    module: r.str(at + CB_MODULE, 32),
  };
}

export const infirayPlugin: ParserPlugin = {
  id: 'infiray-xtherm',
  label: 'infiRay (Xtherm)',

  detect(bytes) {
    try {
      locate(bytes);
      return true;
    } catch {
      return false;
    }
  },

  parse(bytes, name) {
    const loc = locate(bytes);
    const r = new Reader(loc.blob, true);
    const warnings: string[] = [];

    let width = 0;
    let height = 0;
    let celsius: Float32Array | null = null;
    for (const [w, h] of SENSORS) {
      const m = readMatrix(loc, w * h);
      if (m) {
        [width, height] = [w, h];
        celsius = m;
        break;
      }
    }
    if (!celsius) throw new ParseError('Cannot determine the sensor size of the appended temperature matrix');

    // Raw sensor counts. They cannot be verified against the matrix here: the camera
    // writes both from its own pipeline, and in one of three reference files the two
    // are demonstrably not the same instant.
    let rawMin = 0;
    let rawMax = 0;
    const count = width * height;
    if (count * 2 <= loc.header) {
      // The blob can start at an odd byte, so the counts are copied rather than viewed in place.
      const raw = new Uint16Array(count);
      for (let i = 0; i < count; i++) raw[i] = loc.blob[2 * i] | (loc.blob[2 * i + 1] << 8);
      rawMin = 65535;
      for (let i = 0; i < count; i++) {
        const v = raw[i];
        if (v < rawMin) rawMin = v;
        if (v > rawMax) rawMax = v;
      }
      if (rawMax <= rawMin) warnings.push('The raw frame in the file is constant; the matrix may be from a different frame.');
    } else {
      warnings.push('The raw sensor frame is missing; only the camera’s temperature matrix was read.');
    }

    const stats = readStats(r, count * 2, width, height);
    const cam = readCamera(r, loc.header - CAMERA_BLOCK);

    let module = cam?.module ?? '';
    let serial = cam?.serial ?? '';
    const footerModule = r.str(loc.magic + 32, 32);
    const footerSerial = r.str(loc.magic + 64, 16);
    if (footerModule && footerModule !== module) module = footerModule;
    if (footerSerial && footerSerial !== serial) serial = footerSerial;

    // Fall back to the defaults the cameras use when the block is not where it should be.
    const emissivity = cam && cam.emissivity >= 0.01 && cam.emissivity <= 1 ? Math.round(cam.emissivity * 1000) / 1000 : 0.95;
    const reflectedC = cam && inRange(cam.reflectedC) ? Math.round(cam.reflectedC * 10) / 10 : 25;
    if (!cam) warnings.push('The camera block of the file is not at the known offset; emissivity and reflected temperature fall back to defaults.');

    const captured = stamp(loc.timestamp);
    if (!captured) warnings.push(`The stored timestamp "${loc.timestamp}" is not a date.`);

    const camera = module ? `infiRay ${module}` : 'infiRay';
    const meta: MetaEntry[] = [
      { label: 'Camera', value: camera },
      { label: 'File format', value: 'infiRay (Xtherm) appended blob' },
      { label: 'Thermal resolution', value: `${width} × ${height}` },
    ];
    if (captured) meta.push({ label: 'Captured', value: captured });
    meta.push({ label: 'Stored emissivity', value: emissivity.toFixed(2) });
    meta.push({ label: 'Stored reflected temp.', value: `${reflectedC.toFixed(1)} °C` });
    if (cam && inRange(cam.ambientC)) meta.push({ label: 'Ambient temperature', value: `${cam.ambientC.toFixed(1)} °C` });
    if (cam && cam.humidity > 0 && cam.humidity <= 1) meta.push({ label: 'Relative humidity', value: `${Math.round(cam.humidity * 100)} %` });
    if (cam && cam.distanceM > 0 && cam.distanceM < 10000) meta.push({ label: 'Distance', value: `${cam.distanceM} m` });
    if (cam && cam.shutterC > -30 && cam.shutterC < 80) meta.push({ label: 'Shutter temperature', value: `${cam.shutterC.toFixed(1)} °C` });
    meta.push({ label: 'Camera min / max', value: `${loc.minC.toFixed(1)} … ${loc.maxC.toFixed(1)} °C` });
    meta.push({ label: 'Camera centre spot', value: `${loc.centreC.toFixed(1)} °C` });
    if (stats) {
      meta.push({ label: 'Hot spot', value: `x ${stats.maxX}, y ${stats.maxY} (${stats.maxRaw})` });
      meta.push({ label: 'Cold spot', value: `x ${stats.minX}, y ${stats.minY} (${stats.minRaw})` });
    }
    if (rawMax > rawMin) meta.push({ label: 'Raw signal range', value: `${rawMin} – ${rawMax} (uint16)` });
    if (cam?.firmware) meta.push({ label: 'Firmware', value: cam.firmware.slice(0, 40) });
    if (serial) meta.push({ label: 'Serial number', value: serial.slice(0, 40), private: true });

    const signal = new Float32Array(celsius.length);
    for (let i = 0; i < celsius.length; i++) signal[i] = celsius[i] + C2K;

    return {
      id: contentHash(bytes),
      name,
      format: this.id,
      camera,
      width,
      height,
      signal,
      radiometry: fixedRadiometry(
        'Temperatures were computed by the camera and stored as a matrix',
        { emissivity, reflectedK: reflectedC + C2K },
      ),
      stepK: stepK(celsius),
      capturedAt: captured,
      meta,
      estimated: false,
      warnings,
    };
  },
};
