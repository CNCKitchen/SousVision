// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Builders for synthetic camera files. They follow the documented layouts exactly, so the same
// bytes exercise the real parsers in CI (where the private sample photos are not available)
// and provide the in-app demo image. No vendor data is involved.

import { concat, encodeGrey16Png } from '../core/pngwrite.ts';

const enc = new TextEncoder();
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0x7f);

function segment(marker: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = (payload.length + 2) >> 8;
  out[3] = (payload.length + 2) & 0xff;
  out.set(payload, 4);
  return out;
}

/**
 * A structurally valid JPEG shell (it is never decoded, only walked). It deliberately contains
 * FF D9 byte pairs inside a segment and stuffed FF 00 / restart markers in the scan data.
 */
export function shellJpeg(width: number, height: number, extraSegments: Uint8Array[] = []): Uint8Array {
  const sof = new Uint8Array([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
  const decoy = concat([ascii('decoy'), new Uint8Array([0xff, 0xd9, 0x00, 0xff, 0xd9])]);
  const scan: number[] = [];
  for (let i = 0; i < 64; i++) scan.push((i * 37) & 0x7f, 0xff, 0x00);
  scan.push(0xff, 0xd0, 0x12, 0x34, 0xff, 0xd1, 0x56);
  return concat([
    new Uint8Array([0xff, 0xd8]),
    segment(0xe0, concat([ascii('JFIF'), new Uint8Array([0, 1, 1, 0, 0, 1, 0, 1, 0, 0])])),
    ...extraSegments,
    segment(0xec, decoy),
    segment(0xc0, sof),
    segment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array(scan),
    new Uint8Array([0xff, 0xd9]),
  ]);
}

export interface FlukeSpec {
  width: number;
  height: number;
  /** Apparent temperature × 64, row-major. */
  raw: Uint16Array;
  emissivity?: number;
  reflectedC?: number;
  /** 14 digits, YYYYMMDDHHMMSS. */
  timestamp?: string;
  make?: string;
  model?: string;
  serial?: string;
  province?: string;
  gps?: { lat: number; lon: number };
  version?: number;
}

export function buildFlukeFile(s: FlukeSpec): Uint8Array {
  // The picture is the sensor image scaled up, in the same orientation.
  const scale = 1080 / Math.min(s.width, s.height);
  const jpeg = shellJpeg(Math.round(s.width * scale), Math.round(s.height * scale));
  const signed = Array.from(new Int8Array(s.raw.buffer, s.raw.byteOffset, s.raw.byteLength));
  const json = enc.encode(
    JSON.stringify({
      distance: 0.25,
      fileName: 'synthetic.jpg',
      firmwareVer: '0.00.00.00',
      minMaxTempDataString: '[null]',
      paletteSaveInfo: '1_Synthetic',
      province: s.province ?? 'Exampletown',
      sn: s.serial ?? 'SYNTH001',
      temperatureDataJson: JSON.stringify(signed),
    }),
  );
  const json2 = enc.encode('{"HT_target":[0.0,0.0],"LT_target":[0.0,0.0]}');
  const footer = new Uint8Array(190);
  const fv = new DataView(footer.buffer);
  fv.setUint32(8, jpeg.length, true);
  fv.setUint16(12, 1, true);
  fv.setUint16(14, Math.round(s.width * scale), true);
  fv.setUint16(16, Math.round(s.height * scale), true);
  footer.set(ascii((s.timestamp ?? '20260102030405').padEnd(14, '0').slice(0, 14)), 18);
  fv.setFloat32(32, s.emissivity ?? 0.95, true);
  fv.setFloat32(36, s.reflectedC ?? 25, true);
  footer.fill(0x20, 50, 146);
  footer.set(ascii((s.make ?? 'synth').slice(0, 30)), 50);
  footer.set(ascii((s.model ?? 'DEMO').slice(0, 30)), 82);
  footer.set(ascii('SerialNO'), 114);
  if (s.gps) {
    fv.setFloat64(146, s.gps.lon, true);
    fv.setFloat64(154, s.gps.lat, true);
  }
  const head = new Uint8Array(8);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, s.version ?? 2, true);
  hv.setUint32(4, json.length, true);
  const len2 = new Uint8Array(4);
  new DataView(len2.buffer).setUint32(0, json2.length, true);
  return concat([jpeg, head, json, len2, json2, footer]);
}

export interface FlirSpec {
  width: number;
  height: number;
  raw: Uint16Array;
  emissivity?: number;
  reflectedK?: number;
  model?: string;
  serial?: string;
  /** Byte order of the FFF header and index. */
  bigEndian?: boolean;
  /** Embedded visible-light JPEG and its alignment. */
  visible?: { jpeg: Uint8Array; scale: number; offsetX: number; offsetY: number };
  planck?: { R1: number; R2: number; B: number; F: number; O: number };
  windowTau?: number;
}

export function buildFlirFile(s: FlirSpec): Uint8Array {
  const be = s.bigEndian ?? true;
  const pl = s.planck ?? { R1: 17904, R2: 0.0125, B: 1435, F: 1, O: -2550 };

  const cam = new Uint8Array(0x400);
  const cv = new DataView(cam.buffer);
  cv.setUint16(0, 2, true);
  cv.setFloat32(0x20, s.emissivity ?? 0.95, true);
  cv.setFloat32(0x24, 1, true); // distance
  cv.setFloat32(0x28, s.reflectedK ?? 295.15, true);
  cv.setFloat32(0x2c, 293.15, true);
  cv.setFloat32(0x30, 298.15, true);
  cv.setFloat32(0x34, s.windowTau ?? 0.8, true);
  cv.setFloat32(0x3c, 0.5, true);
  cv.setFloat32(0x58, pl.R1, true);
  cv.setFloat32(0x5c, pl.B, true);
  cv.setFloat32(0x60, pl.F, true);
  cv.setFloat32(0x70, 0.006569, true);
  cv.setFloat32(0x74, 0.01262, true);
  cv.setFloat32(0x78, -0.002276, true);
  cv.setFloat32(0x7c, -0.00667, true);
  cv.setFloat32(0x80, 1.9, true);
  cam.set(ascii(s.model ?? 'FLIR ONE Synthetic'), 0xd4);
  cam.set(ascii(s.serial ?? 'SYNTH0001'), 0x104);
  cv.setInt32(0x308, pl.O, true);
  cv.setFloat32(0x30c, pl.R2, true);

  const rawHead = new Uint8Array(32);
  const rv = new DataView(rawHead.buffer);
  rv.setUint16(0, 2, true);
  rv.setUint16(2, s.width, true);
  rv.setUint16(4, s.height, true);
  const rawRec = concat([rawHead, encodeGrey16Png(s.raw, s.width, s.height, true)]);

  const records: [number, Uint8Array][] = [];
  if (s.visible) {
    const h = new Uint8Array(32);
    new DataView(h.buffer).setUint16(0, 2, true);
    records.push([0x0e, concat([h, s.visible.jpeg])]);
  }
  records.push([0x20, cam], [0x01, rawRec]);
  if (s.visible) {
    const pip = new Uint8Array(96);
    const pv = new DataView(pip.buffer);
    pv.setFloat32(0, s.visible.scale, true);
    pv.setInt16(4, s.visible.offsetX, true);
    pv.setInt16(6, s.visible.offsetY, true);
    records.push([0x2a, pip]);
  }

  const headerLen = 64;
  const indexLen = records.length * 32;
  const header = new Uint8Array(headerLen + indexLen);
  const hv = new DataView(header.buffer);
  header.set(ascii('FFF'), 0);
  header.set(ascii('SYNTH'), 4);
  hv.setUint32(20, 101, !be);
  hv.setUint32(24, headerLen, !be);
  hv.setUint32(28, records.length, !be);
  let off = headerLen + indexLen;
  records.forEach(([type, data], i) => {
    const e = headerLen + i * 32;
    hv.setUint16(e, type, !be);
    hv.setUint16(e + 2, 1, !be);
    hv.setUint32(e + 4, 100, !be);
    hv.setUint32(e + 8, i + 1, !be);
    hv.setUint32(e + 12, off, !be);
    hv.setUint32(e + 16, data.length, !be);
    off += data.length;
  });
  const fff = concat([header, ...records.map((r) => r[1])]);

  const maxPayload = 65535 - 2 - 8;
  const count = Math.ceil(fff.length / maxPayload);
  const segs: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const part = fff.subarray(i * maxPayload, (i + 1) * maxPayload);
    segs.push(segment(0xe1, concat([ascii('FLIR'), new Uint8Array([0, 1, i, count - 1]), part])));
  }
  return concat([shellJpeg(s.width, s.height, segs)]);
}

/** Inverse of the FLIR conversion for the default synthetic calibration; used to author scenes. */
export function flirCountsFor(tK: number, emissivity = 0.95, reflectedK = 295.15, windowTau = 0.8): number {
  const R1 = 17904, R2 = 0.0125, B = 1435, F = 1, O = -2550;
  const planck = (t: number) => R1 / (R2 * (Math.exp(B / t) - F)) - O;
  // Atmosphere is ignored here; the parser's model adds < 0.3 K at 1 m.
  const s = (planck(tK) + ((1 - emissivity) / emissivity) * planck(reflectedK) + ((1 - windowTau) / (emissivity * windowTau)) * planck(298.15)) * emissivity * windowTau;
  return Math.max(0, Math.min(65535, Math.round(s)));
}

/** A made-up scene: a warm circuit board with hot components on a cool bench. Kelvin. */
export function demoScene(width: number, height: number): Float32Array {
  const t = new Float32Array(width * height);
  const blobs = [
    { x: 0.32, y: 0.3, r: 0.07, dt: 38 },
    { x: 0.62, y: 0.44, r: 0.045, dt: 24 },
    { x: 0.45, y: 0.68, r: 0.1, dt: 14 },
    { x: 0.72, y: 0.74, r: 0.03, dt: 30 },
  ];
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      let k = 294.5 + 1.2 * v + 0.6 * Math.sin(u * 5);
      // board
      const inBoard = u > 0.14 && u < 0.86 && v > 0.14 && v < 0.88;
      if (inBoard) k += 4 + 2.5 * Math.sin(u * 9) * Math.cos(v * 7);
      // trace
      if (inBoard && Math.abs(v - (0.3 + 0.24 * (u - 0.32) / 0.3)) < 0.012 && u > 0.32 && u < 0.62) k += 6;
      for (const b of blobs) {
        const d2 = ((u - b.x) ** 2 + ((v - b.y) * height / width) ** 2) / (b.r * b.r);
        k += b.dt * Math.exp(-d2 * 1.6);
      }
      // cold spot
      const dc = ((u - 0.85) ** 2 + ((v - 0.1) * height / width) ** 2) / 0.004;
      k -= 7 * Math.exp(-dc);
      t[y * width + x] = k + rnd() * 0.12;
    }
  }
  return t;
}

/** Demo file in the Fluke layout (192 × 256, 1/16 K steps). */
export function buildDemoFile(): Uint8Array {
  const width = 192;
  const height = 256;
  const scene = demoScene(width, height);
  const raw = new Uint16Array(width * height);
  const eps = 0.95;
  const refl = 298.15;
  for (let i = 0; i < raw.length; i++) {
    // Store apparent temperature so that the corrected value equals the scene temperature.
    const app = Math.sqrt(Math.sqrt(eps * scene[i] ** 4 + (1 - eps) * refl ** 4));
    raw[i] = Math.round((app * 64) / 4) * 4;
  }
  return buildFlukeFile({ width, height, raw, make: 'synthetic', model: 'DEMO', timestamp: '20260101120000', serial: 'DEMO-0000', province: 'Nowhere' });
}
