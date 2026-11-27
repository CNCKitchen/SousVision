// SPDX-License-Identifier: AGPL-3.0-or-later
//
// FLIR radiometric JPEG ("FFF" data in APP1 segments).
// Written from the public ExifTool FLIR tag documentation and inspection of FLIR ONE Pro files.
//
//   APP1 "FLIR\0" 0x01 <index> <last> <payload…>   → concatenate payloads in index order = FFF blob
//   FFF header: "FFF\0", creator[16], u32 version @20, u32 index offset @24, u32 record count @28
//   Index entry (32 bytes): u16 type, u16 subtype, u32 version, u32 id, u32 offset, u32 length
//   Record 0x01 raw data, 0x20 camera info, 0x0E embedded photo, 0x2A picture-in-picture alignment

import { Reader, contentHash, startsWith } from '../core/bytes.ts';
import { C2K, flirRadiometry, signalToKelvin, type FlirCalibration } from '../core/radiometry.ts';
import { LIMITS, ParseError, type MetaEntry, type ParserPlugin, type ThermalImage, type VisibleImage } from '../core/types.ts';
import { isExifSegment, parseExif } from './exif.ts';
import { isJpeg, walkJpeg, type JpegInfo } from './jpeg.ts';
import { PNG_SIG, decodeGreyPng } from './png16.ts';

const FLIR_SIG = [0x46, 0x4c, 0x49, 0x52, 0x00]; // "FLIR\0"
const FFF_SIG = [0x46, 0x46, 0x46, 0x00]; // "FFF\0"

const REC_RAW = 0x01;
const REC_EMBEDDED = 0x0e;
const REC_CAMERA = 0x20;
const REC_PIP = 0x2a;

/** Collects the FLIR APP1 payloads into one FFF blob. Returns null when there are none. */
export function extractFff(bytes: Uint8Array, jpeg: JpegInfo): Uint8Array | null {
  const parts = new Map<number, Uint8Array>();
  let last = -1;
  for (const s of jpeg.segments) {
    if (s.marker !== 0xe1 || s.end - s.start < 8) continue;
    const seg = bytes.subarray(s.start, s.end);
    if (!startsWith(seg, FLIR_SIG)) continue;
    const index = seg[6];
    last = Math.max(last, seg[7]);
    if (!parts.has(index)) parts.set(index, seg.subarray(8));
  }
  if (!parts.size) return null;
  let total = 0;
  for (let i = 0; i <= last; i++) {
    const part = parts.get(i);
    if (!part) throw new ParseError(`FLIR data is incomplete: segment ${i + 1} of ${last + 1} is missing`);
    total += part.length;
  }
  if (total > LIMITS.maxFileBytes) throw new ParseError('FLIR data is implausibly large');
  const out = new Uint8Array(total);
  let o = 0;
  for (let i = 0; i <= last; i++) {
    const part = parts.get(i)!;
    out.set(part, o);
    o += part.length;
  }
  return out;
}

interface FffRecord {
  type: number;
  offset: number;
  length: number;
}

export function readFffIndex(fff: Uint8Array): FffRecord[] {
  if (!startsWith(fff, FFF_SIG)) throw new ParseError('FLIR data does not start with an FFF header');
  const r = new Reader(fff, false);
  // Byte order is not fixed: the format version must come out as 100–199.
  let v = r.u32(20);
  if (v < 100 || v >= 200) {
    r.le = true;
    v = r.u32(20);
    if (v < 100 || v >= 200) throw new ParseError('Unsupported FFF version');
  }
  const indexOff = r.u32(24);
  const count = r.u32(28);
  if (count > 4096) throw new ParseError('Implausible FFF record count');
  const records: FffRecord[] = [];
  for (let i = 0; i < count; i++) {
    const e = indexOff + i * 32;
    const type = r.u16(e);
    const offset = r.u32(e + 12);
    const length = r.u32(e + 16);
    if (type === 0 || length === 0) continue; // free entries
    if (offset + length > fff.length) continue; // truncated record: ignore rather than fail
    records.push({ type, offset, length });
  }
  return records;
}

/** Record payloads start with a u16 byte-order mark that reads as a small number in the right order. */
function recordReader(fff: Uint8Array, rec: FffRecord): Reader {
  const r = new Reader(fff.subarray(rec.offset, rec.offset + rec.length), true);
  if (r.length >= 2 && r.u16(0) >= 0x0100) r.le = false;
  return r;
}

function readRaw(fff: Uint8Array, rec: FffRecord): { width: number; height: number; signal: Uint16Array } {
  const r = recordReader(fff, rec);
  const width = r.u16(2);
  const height = r.u16(4);
  if (width < 1 || height < 1 || width * height > LIMITS.maxPixels) throw new ParseError(`Unreasonable thermal image size ${width}×${height}`);
  const body = r.slice(32, r.length - 32);
  const signal = new Uint16Array(width * height);
  if (startsWith(body, PNG_SIG)) {
    const png = decodeGreyPng(body);
    if (png.width !== width || png.height !== height) throw new ParseError('FLIR raw image size does not match its header');
    if (png.bitDepth !== 16) throw new ParseError('FLIR raw image is not 16-bit');
    // FLIR writes the samples little-endian, i.e. byte-swapped relative to the PNG specification.
    const d = png.data;
    for (let i = 0; i < signal.length; i++) signal[i] = d[2 * i] | (d[2 * i + 1] << 8);
  } else if (body.length >= width * height * 2) {
    // Uncompressed variant used by some other cameras (untested).
    for (let i = 0; i < signal.length; i++) signal[i] = r.u16(32 + 2 * i);
  } else {
    throw new ParseError('Unsupported FLIR raw data encoding (expected 16-bit PNG)');
  }
  return { width, height, signal };
}

interface CameraInfo {
  cal: FlirCalibration;
  emissivity: number;
  reflectedK: number;
  model: string;
  serial: string;
  software: string;
  lens: string;
  rangeMinK: number;
  rangeMaxK: number;
}

function readCamera(fff: Uint8Array, rec: FffRecord): CameraInfo {
  const r = recordReader(fff, rec);
  if (r.length < 0x310) throw new ParseError('FLIR camera record is too short');
  const pos = (v: number, fallback: number) => (Number.isFinite(v) && v > 0 ? v : fallback);
  let humidity = r.f32(0x3c);
  if (humidity > 2) humidity /= 100; // some cameras store percent
  const cal: FlirCalibration = {
    R1: r.f32(0x58),
    B: r.f32(0x5c),
    F: r.f32(0x60),
    O: r.i32(0x308),
    R2: r.f32(0x30c),
    windowK: pos(r.f32(0x30), 293.15),
    windowTau: pos(r.f32(0x34), 1),
    atmK: pos(r.f32(0x2c), 293.15),
    humidity: Number.isFinite(humidity) && humidity >= 0 ? humidity : 0.5,
    distance: pos(r.f32(0x24), 0),
    alpha1: r.f32(0x70),
    alpha2: r.f32(0x74),
    beta1: r.f32(0x78),
    beta2: r.f32(0x7c),
    X: r.f32(0x80),
  };
  for (const k of ['R1', 'B', 'F', 'R2'] as const) {
    if (!Number.isFinite(cal[k]) || cal[k] <= 0) throw new ParseError('FLIR calibration constants are missing or invalid');
  }
  const emissivity = r.f32(0x20);
  return {
    cal,
    emissivity: emissivity > 0 && emissivity <= 1 ? Math.round(emissivity * 1000) / 1000 : 0.95,
    reflectedK: Math.round(pos(r.f32(0x28), 293.15) * 100) / 100,
    model: r.str(0xd4, 32),
    serial: r.str(0x104, 16),
    software: r.str(0x114, 16),
    lens: r.length >= 0x190 ? r.str(0x170, 32) : '',
    rangeMaxK: r.f32(0x90),
    rangeMinK: r.f32(0x94),
  };
}

function readVisible(fff: Uint8Array, rec: FffRecord, pip: FffRecord | undefined): VisibleImage | undefined {
  try {
    const r = recordReader(fff, rec);
    const body = r.slice(32, r.length - 32);
    if (!isJpeg(body)) return undefined;
    const info = walkJpeg(body);
    if (!info.width || !info.height) return undefined;
    let scale = 1;
    let offsetX = 0;
    let offsetY = 0;
    if (pip && pip.length >= 8) {
      const p = new Reader(fff.subarray(pip.offset, pip.offset + pip.length), true);
      let s = p.f32(0);
      if (!(s > 0.2 && s < 20)) {
        p.le = false;
        s = p.f32(0);
      }
      if (s > 0.2 && s < 20) {
        scale = s;
        offsetX = p.i16(4);
        offsetY = p.i16(6);
      }
    }
    return { bytes: body.slice(0, info.end), mime: 'image/jpeg', width: info.width, height: info.height, scale, offsetX, offsetY };
  } catch {
    return undefined; // the photo is optional
  }
}

export const flirPlugin: ParserPlugin = {
  id: 'flir-fff',
  label: 'FLIR radiometric JPEG',

  detect(bytes) {
    if (!isJpeg(bytes)) return false;
    // FLIR APP1 segments sit near the start; a cheap scan avoids walking every JPEG twice.
    const n = Math.min(bytes.length - 12, 256 * 1024);
    for (let i = 2; i < n; i++) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xe1 && startsWith(bytes, FLIR_SIG, i + 4) && startsWith(bytes, FFF_SIG, i + 12)) return true;
    }
    return false;
  },

  parse(bytes, name) {
    const jpeg = walkJpeg(bytes);
    const fff = extractFff(bytes, jpeg);
    if (!fff) throw new ParseError('No FLIR radiometric data in this JPEG');
    const records = readFffIndex(fff);
    const find = (t: number) => records.find((x) => x.type === t);
    const rawRec = find(REC_RAW);
    const camRec = find(REC_CAMERA);
    if (!rawRec) throw new ParseError('FLIR file has no raw thermal image');
    if (!camRec) throw new ParseError('FLIR file has no camera calibration record');

    const raw = readRaw(fff, rawRec);
    const cam = readCamera(fff, camRec);
    const embedded = find(REC_EMBEDDED);
    const visible = embedded ? readVisible(fff, embedded, find(REC_PIP)) : undefined;

    let exif = {} as ReturnType<typeof parseExif>;
    for (const s of jpeg.segments) {
      if (s.marker === 0xe1 && isExifSegment(bytes.subarray(s.start, s.end))) {
        exif = parseExif(bytes.subarray(s.start, s.end));
        break;
      }
    }

    const model = cam.model || exif.model || 'FLIR camera';
    const camera = /flir/i.test(model) ? model : `FLIR ${model}`;
    const isOne = /flir one/i.test(model) || /one/i.test(model);
    const sensor = isOne && raw.width === 640 && raw.height === 480 ? { width: 160, height: 120 } : undefined;

    const meta: MetaEntry[] = [
      { label: 'Camera', value: camera },
      { label: 'File format', value: 'FLIR radiometric JPEG (FFF)' },
      { label: 'Thermal resolution', value: `${raw.width} × ${raw.height}${sensor ? ` (sensor ${sensor.width} × ${sensor.height}, upscaled by the camera)` : ''}` },
    ];
    if (exif.dateTime) meta.push({ label: 'Captured', value: exif.dateTime });
    meta.push({ label: 'Stored emissivity', value: cam.emissivity.toFixed(2) });
    meta.push({ label: 'Stored reflected temp.', value: `${(cam.reflectedK - C2K).toFixed(1)} °C` });
    if (cam.cal.distance > 0) meta.push({ label: 'Object distance', value: `${cam.cal.distance.toFixed(2)} m` });
    meta.push({ label: 'IR window', value: `τ ${cam.cal.windowTau.toFixed(2)} at ${(cam.cal.windowK - C2K).toFixed(1)} °C` });
    meta.push({ label: 'Atmosphere', value: `${(cam.cal.atmK - C2K).toFixed(1)} °C, ${(cam.cal.humidity * 100).toFixed(0)} % RH` });
    meta.push({ label: 'Planck constants', value: `R1 ${cam.cal.R1}, R2 ${+cam.cal.R2.toPrecision(6)}, B ${cam.cal.B}, F ${cam.cal.F}, O ${cam.cal.O}` });
    if (cam.lens) meta.push({ label: 'Lens', value: cam.lens });
    if (cam.software) meta.push({ label: 'Camera software', value: cam.software });
    if (visible) meta.push({ label: 'Visible photo', value: `${visible.width} × ${visible.height}, scale ${visible.scale.toFixed(3)}, offset ${visible.offsetX}/${visible.offsetY}` });
    if (cam.serial) meta.push({ label: 'Serial number', value: cam.serial, private: true });
    if (exif.gps) meta.push({ label: 'GPS position', value: `${exif.gps.lat.toFixed(5)}, ${exif.gps.lon.toFixed(5)}`, private: true });

    const warnings: string[] = [];
    if (!isOne) warnings.push(`Decoding of "${model}" files is untested; only the FLIR ONE Pro has been verified.`);

    // Sensitivity near room temperature, used to warn about banding in narrow ranges.
    const rad = flirRadiometry(cam.cal, { emissivity: cam.emissivity, reflectedK: cam.reflectedK });
    let mid = 0;
    for (let i = 0; i < raw.signal.length; i += 97) mid += raw.signal[i];
    mid = Math.round(mid / Math.ceil(raw.signal.length / 97));
    const stepK = Math.abs(rad.toKelvin(mid + 1, rad.defaults) - rad.toKelvin(mid, rad.defaults));

    // Readings outside the range the camera was calibrated for are extrapolations.
    let calibratedRange: ThermalImage['calibratedRange'];
    if (cam.rangeMinK > 100 && cam.rangeMaxK > cam.rangeMinK && cam.rangeMaxK < 3000) {
      calibratedRange = { minK: cam.rangeMinK, maxK: cam.rangeMaxK };
      meta.push({ label: 'Calibrated range', value: `${(cam.rangeMinK - C2K).toFixed(0)} … ${(cam.rangeMaxK - C2K).toFixed(0)} °C` });
      const k = signalToKelvin(raw.signal, rad, rad.defaults);
      let outside = 0;
      for (let i = 0; i < k.length; i++) if (k[i] < cam.rangeMinK || k[i] > cam.rangeMaxK) outside++;
      if (outside) {
        const pct = (outside / k.length) * 100;
        warnings.push(`${pct < 0.1 ? '< 0.1' : pct.toFixed(1)} % of the pixels are outside the camera's calibrated range (${(cam.rangeMinK - C2K).toFixed(0)} … ${(cam.rangeMaxK - C2K).toFixed(0)} °C); those readings are unreliable.`);
      }
    }

    return {
      id: contentHash(bytes),
      name,
      format: this.id,
      camera,
      width: raw.width,
      height: raw.height,
      signal: raw.signal,
      radiometry: rad,
      sensor,
      stepK: stepK > 0 && stepK < 5 ? stepK : undefined,
      calibratedRange,
      capturedAt: exif.dateTime,
      meta,
      visible,
      estimated: false,
      warnings,
    } satisfies ThermalImage;
  },
};
