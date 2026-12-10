// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { imageKelvin, signalToKelvin } from '../src/lib/core/radiometry.ts';
import { range } from '../src/lib/core/render.ts';
import { buildFlirFile, buildFlukeFile, buildInfirayFile, flirCountsFor, shellJpeg } from '../src/lib/demo/synth.ts';
import { parseThermalFile } from '../src/lib/parsers/index.ts';
import { walkJpeg } from '../src/lib/parsers/jpeg.ts';
import { decodeGreyPng } from '../src/lib/parsers/png16.ts';
import { encodeGrey16Png } from '../src/lib/core/pngwrite.ts';
import { flukePlugin } from '../src/lib/parsers/fluke.ts';
import { flirPlugin } from '../src/lib/parsers/flir.ts';
import { infirayPlugin } from '../src/lib/parsers/infiray.ts';
import { C, DEMO_NAME, demoFile, sample, sampleNames } from './helpers.ts';

function thermal(bytes: Uint8Array, name = 'x.jpg') {
  const r = parseThermalFile(bytes, name);
  if (r.kind !== 'thermal') throw new Error(`expected thermal data, got ${r.kind}: ${r.reason}`);
  return r.image;
}

describe('JPEG walker', () => {
  it('finds the true end despite FF D9 decoys and stuffed bytes', () => {
    const jpeg = shellJpeg(300, 400);
    const withTrailer = new Uint8Array(jpeg.length + 6);
    withTrailer.set(jpeg);
    withTrailer.set([1, 2, 0xff, 0xd9, 3, 4], jpeg.length);
    const info = walkJpeg(withTrailer);
    expect(info.end).toBe(jpeg.length);
    expect([info.width, info.height]).toEqual([300, 400]);
  });
  it('rejects truncated files', () => {
    const jpeg = shellJpeg(10, 10);
    expect(() => walkJpeg(jpeg.subarray(0, jpeg.length - 2))).toThrow();
    expect(() => walkJpeg(new Uint8Array([1, 2, 3, 4, 5]))).toThrow();
  });
});

describe('16-bit PNG decoder', () => {
  it('round-trips 16-bit greyscale without losing precision', () => {
    const w = 37, h = 11;
    const src = new Uint16Array(w * h).map((_, i) => (i * 2654435761) & 0xffff);
    const png = decodeGreyPng(encodeGrey16Png(src, w, h));
    expect([png.width, png.height, png.bitDepth]).toEqual([w, h, 16]);
    for (let i = 0; i < src.length; i++) expect((png.data[2 * i] << 8) | png.data[2 * i + 1]).toBe(src[i]);
  });
  it('refuses a stream that inflates beyond its header size', () => {
    const png = encodeGrey16Png(new Uint16Array(64 * 64), 64, 64);
    const lie = png.slice();
    new DataView(lie.buffer).setUint32(16, 8); // claim 8 px wide
    expect(() => decodeGreyPng(lie)).toThrow();
  });
});

describe('Fluke parser — synthetic fixture', () => {
  const w = 12, h = 16;
  const raw = new Uint16Array(w * h).map((_, i) => 18560 + (i % 50) * 4);
  raw[5 * w + 7] = 19660;
  const file = buildFlukeFile({ width: w, height: h, raw, timestamp: '20260304050607', gps: { lat: 12.5, lon: -45.25 } });

  it('reads size, orientation, raw values and metadata', () => {
    expect(flukePlugin.detect(file)).toBe(true);
    const img = thermal(file);
    expect(img.format).toBe('fluke-isee');
    expect([img.width, img.height]).toEqual([w, h]);
    expect(Array.from(img.signal)).toEqual(Array.from(raw));
    expect(img.capturedAt).toBe('2026-03-04 05:06:07');
    expect(img.camera).toBe('Synth DEMO');
    expect(img.radiometry.defaults.emissivity).toBeCloseTo(0.95, 5);
    expect(img.radiometry.defaults.reflectedK).toBeCloseTo(298.15, 3);
    expect(img.stepK).toBeCloseTo(1 / 16);
  });
  it('applies the T⁴ emissivity model (raw 19660 → 34.46 °C at ε 0.95)', () => {
    const img = thermal(file);
    const k = imageKelvin(img);
    expect(C(k[5 * w + 7])).toBeCloseTo(34.46, 1);
    // ε = 1 returns the stored apparent temperature unchanged
    const k1 = signalToKelvin(img.signal, img.radiometry, { emissivity: 1, reflectedK: 298.15 });
    expect(k1[5 * w + 7]).toBeCloseTo(19660 / 64, 3);
  });
  it('flags serial number, town and GPS position as private', () => {
    const priv = thermal(file).meta.filter((m) => m.private).map((m) => m.label);
    expect(priv).toEqual(expect.arrayContaining(['Serial number', 'Location', 'GPS position']));
    const gps = thermal(file).meta.find((m) => m.label === 'GPS position')!;
    expect(gps.value).toBe('12.50000, -45.25000');
  });
  it('keeps landscape data landscape', () => {
    const img = thermal(buildFlukeFile({ width: 16, height: 12, raw: new Uint16Array(192).fill(19000) }));
    expect([img.width, img.height]).toEqual([16, 12]);
  });
});

describe('bundled demo image', () => {
  it('parses as a Fluke TC01A file with the camera\'s own min / max', () => {
    const img = thermal(demoFile(), DEMO_NAME);
    expect(img.camera).toBe('Fluke TC01A');
    expect([img.width, img.height]).toEqual([192, 256]);
    // The iSee app recorded its maximum, 34.52 °C, at (85, 128) and its minimum, 16.72 °C, at (32, 198).
    const k = imageKelvin(img);
    expect(C(k[128 * 192 + 85])).toBeCloseTo(34.52, 1);
    expect(Math.abs(C(k[198 * 192 + 32]) - 16.72)).toBeLessThan(0.3);
    const r = range(k);
    expect(Math.abs(C(r.max) - 34.52)).toBeLessThan(0.6);
    expect(Math.abs(C(r.min) - 16.72)).toBeLessThan(0.6);
  });
  it('carries no private metadata', () => {
    const img = thermal(demoFile(), DEMO_NAME);
    expect(img.meta.filter((m) => m.private)).toEqual([]);
  });
});

describe('FLIR parser — synthetic fixture', () => {
  const w = 20, h = 15;
  const temps = Array.from({ length: w * h }, (_, i) => 293.15 + (i % 40));
  const raw = Uint16Array.from(temps, (t) => flirCountsFor(t));

  for (const bigEndian of [true, false]) {
    it(`decodes byte-swapped 16-bit PNG data (${bigEndian ? 'big' : 'little'}-endian FFF header)`, () => {
      const file = buildFlirFile({ width: w, height: h, raw, bigEndian });
      expect(flirPlugin.detect(file)).toBe(true);
      const img = thermal(file);
      expect(img.format).toBe('flir-fff');
      expect([img.width, img.height]).toEqual([w, h]);
      expect(Array.from(img.signal)).toEqual(Array.from(raw));
      const k = imageKelvin(img);
      for (let i = 0; i < k.length; i += 7) expect(Math.abs(k[i] - temps[i])).toBeLessThan(0.35);
      expect(img.meta.find((m) => m.label === 'Serial number')?.private).toBe(true);
    });
  }
  it('spans several APP1 segments', () => {
    let seed = 7;
    const big = new Uint16Array(320 * 240).map(() => 14000 + ((seed = (seed * 1664525 + 1013904223) >>> 0) >>> 20));
    const file = buildFlirFile({ width: 320, height: 240, raw: big });
    let segs = 0;
    for (const s of walkJpeg(file).segments) if (s.marker === 0xe1) segs++;
    expect(segs).toBeGreaterThan(1);
    expect(Array.from(thermal(file).signal.subarray(0, 50))).toEqual(Array.from(big.subarray(0, 50)));
  });
  it('needs the IR-window term: τ 0.8 vs 1.0 changes a hot pixel by several kelvin', () => {
    const img = thermal(buildFlirFile({ width: w, height: h, raw }));
    const noWin = thermal(buildFlirFile({ width: w, height: h, raw, windowTau: 1 }));
    const a = imageKelvin(img)[39];
    const b = imageKelvin(noWin)[39];
    expect(a - b).toBeGreaterThan(3);
  });
  it('exposes the embedded photo and its alignment', () => {
    const img = thermal(buildFlirFile({ width: w, height: h, raw, visible: { jpeg: shellJpeg(1440, 1080), scale: 1.25, offsetX: -40, offsetY: 16 } }));
    expect(img.visible).toMatchObject({ width: 1440, height: 1080, offsetX: -40, offsetY: 16 });
    expect(img.visible!.scale).toBeCloseTo(1.25);
  });
});

describe('infiRay T3 parser — synthetic fixture', () => {
  const w = 160;
  const h = 120;
  const celsius = Float32Array.from({ length: w * h }, (_, i) => 20 + (i % w) / 8);
  const raw = Uint16Array.from(celsius, (t) => 4000 + Math.round((t - 20) * 60));
  const file = buildInfirayFile({ width: w, height: h, raw, celsius, emissivity: 0.78, timestamp: '20260203040506' });

  it('reads size, temperatures and metadata', () => {
    expect(infirayPlugin.detect(file)).toBe(true);
    const img = thermal(file);
    expect(img.format).toBe('infiray-xtherm');
    expect(img.camera).toBe('infiRay T3-317-13');
    expect([img.width, img.height]).toEqual([w, h]);
    expect(img.capturedAt).toBe('2026-02-03 04:05:06');
    expect(img.warnings).toEqual([]);
    const k = imageKelvin(img);
    for (let i = 0; i < k.length; i += 37) expect(k[i]).toBeCloseTo(celsius[i] + 273.15, 4);
    expect(img.meta.find((m) => m.label === 'Stored emissivity')?.value).toBe('0.78');
    expect(img.meta.find((m) => m.label === 'Raw signal range')?.value).toBe(`${raw[0]} – ${raw[raw.length - 1]} (uint16)`);
  });
  it('reads the settings and the spot positions the camera recorded', () => {
    const img = thermal(buildInfirayFile({ width: w, height: h, raw, celsius, refTempC: 18, ambientC: 21.5, humidity: 0.6, distanceM: 3 }));
    expect(img.meta.find((m) => m.label === 'Stored reflected temp.')?.value).toBe('18.0 °C');
    expect(img.meta.find((m) => m.label === 'Ambient temperature')?.value).toBe('21.5 °C');
    expect(img.meta.find((m) => m.label === 'Relative humidity')?.value).toBe('60 %');
    expect(img.meta.find((m) => m.label === 'Distance')?.value).toBe('3 m');
    expect(img.meta.find((m) => m.label === 'Shutter temperature')?.value).toBe('28.6 °C');
    // The fixture scene is hottest at the right edge of the first row, coldest at 0,0.
    expect(img.meta.find((m) => m.label === 'Hot spot')?.value).toBe(`x ${w - 1}, y 0 (${raw[w - 1]})`);
    expect(img.meta.find((m) => m.label === 'Cold spot')?.value).toBe(`x 0, y 0 (${raw[0]})`);
  });
  it('uses the camera temperatures as they are, so ε cannot be re-applied', () => {
    const img = thermal(file);
    expect(img.estimated).toBe(false);
    expect(img.radiometry.adjustable).toBe(false);
    expect(img.radiometry.defaults.emissivity).toBeCloseTo(0.78, 3);
    expect(img.radiometry.defaults.reflectedK).toBeCloseTo(298.15, 2);
  });
  it('marks the serial number as private', () => {
    const img = thermal(buildInfirayFile({ width: w, height: h, raw, celsius, serial: 'SYNTH42' }));
    expect(img.meta.find((m) => m.label === 'Serial number')).toMatchObject({ value: 'SYNTH42', private: true });
  });
  it('reads the full 384 × 288 frame of a T3 module', () => {
    const big = new Float32Array(384 * 288).map((_, i) => 60 + (i % 512) / 64);
    const img = thermal(buildInfirayFile({ width: 384, height: 288, raw: new Uint16Array(384 * 288).fill(1972), celsius: big }));
    expect([img.width, img.height]).toEqual([384, 288]);
    expect(imageKelvin(img)[288 * 192 + 192]).toBeCloseTo(big[288 * 192 + 192] + 273.15, 4);
  });
  it('refuses a blob whose header and matrix disagree, and a PNG without a blob', () => {
    expect(infirayPlugin.detect(encodeGrey16Png(raw, w, h))).toBe(false);
    expect(parseThermalFile(encodeGrey16Png(raw, w, h), 'plain.png').kind).toBe('no-data');
    // The header sits right before its timestamp, wherever the PNG ends.
    const stamp = '20260203040506';
    let at = -1;
    for (let i = 0; at < 0 && i < file.length - stamp.length; i++) {
      let ok = true;
      for (let j = 0; ok && j < stamp.length; j++) ok = file[i + j] === stamp.charCodeAt(j);
      if (ok) at = i;
    }
    expect(at).toBeGreaterThan(0);
    const broken = file.slice();
    new DataView(broken.buffer).setFloat32(at - 13 + 1, 4000, true); // max temperature
    expect(parseThermalFile(broken, 'broken.png').kind).not.toBe('thermal');
  });
});

describe('untrusted input', () => {
  const files = [
    buildFlukeFile({ width: 12, height: 16, raw: new Uint16Array(192).fill(19000) }),
    buildFlirFile({ width: 20, height: 15, raw: new Uint16Array(300).fill(15000) }),
    buildInfirayFile({ width: 8, height: 8, raw: new Uint16Array(64).fill(5000), celsius: new Float32Array(64).fill(20) }),
  ];
  it('never throws on truncated or corrupted files', () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    for (const f of files) {
      for (let cut = 0; cut < f.length; cut += Math.max(1, Math.floor(f.length / 150))) {
        expect(['thermal', 'no-data', 'error']).toContain(parseThermalFile(f.subarray(0, cut), 'cut.jpg').kind);
      }
      for (let n = 0; n < 300; n++) {
        const g = f.slice();
        for (let k = 0; k < 1 + (n % 8); k++) g[Math.floor(rnd() * g.length)] = Math.floor(rnd() * 256);
        expect(['thermal', 'no-data', 'error']).toContain(parseThermalFile(g, 'fuzz.jpg').kind);
      }
    }
  });
  it('reports plain pictures as "no data" and junk as errors', () => {
    expect(parseThermalFile(shellJpeg(64, 48), 'plain.jpg').kind).toBe('no-data');
    expect(parseThermalFile(new Uint8Array(100), 'junk.bin').kind).toBe('error');
    expect(parseThermalFile(new TextEncoder().encode('hello world, this is not an image'), 'a.txt').kind).toBe('error');
  });
  it('rejects non-byte values in the Fluke temperature array', () => {
    const f = buildFlukeFile({ width: 2, height: 2, raw: new Uint16Array(4).fill(19000) });
    const text = new TextDecoder('latin1').decode(f).replace('[56,74,', '[5e9,74,');
    const g = Uint8Array.from(text, (c) => c.charCodeAt(0));
    expect(parseThermalFile(g, 'bad.jpg').kind).not.toBe('thermal');
  });
});

// ── Real camera files (private, not in the repository) ───────────────────────────────────────

const fluke = sampleNames('FLUKE-');
const flir = sampleNames('FLIR_');

describe.skipIf(fluke.length === 0)('Fluke TC01A samples', () => {
  it('loads every sample as 192 × 256', () => {
    expect(fluke.length).toBeGreaterThanOrEqual(4);
    for (const name of fluke) {
      const img = thermal(sample(name)!, name);
      expect([img.width, img.height], name).toEqual([192, 256]);
      expect(img.warnings, name).toEqual([]);
      expect(img.camera, name).toBe('Fluke TC01A');
      const r = range(imageKelvin(img));
      expect(C(r.min)).toBeGreaterThan(-20);
      expect(C(r.max)).toBeLessThan(150);
    }
  });
  it('reproduces the golden values of FLUKE-20261127152308491.jpg', () => {
    const img = thermal(sample('FLUKE-20261127152308491.jpg')!);
    let lo = 65535, hi = 0;
    const distinct = new Set<number>();
    for (const v of img.signal) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      distinct.add(v);
      expect(v % 4).toBe(0);
    }
    expect([lo, hi, distinct.size]).toEqual([18556, 19664, 226]);
    expect(img.signal[132 * 192 + 82]).toBe(19660);
    expect(img.signal[212 * 192 + 9]).toBe(18560);
    const k = imageKelvin(img);
    expect(Math.abs(C(k[132 * 192 + 82]) - 34.459)).toBeLessThan(0.3);
    expect(Math.abs(C(k[212 * 192 + 9]) - 16.418)).toBeLessThan(0.3);
  });
  it('reproduces the golden values of FLUKE-20261127152410171.jpg', () => {
    const img = thermal(sample('FLUKE-20261127152410171.jpg')!);
    expect(img.signal[205 * 192 + 50]).toBe(19800);
    expect(img.signal[139 * 192 + 162]).toBe(18356);
    const k = imageKelvin(img);
    expect(Math.abs(C(k[205 * 192 + 50]) - 36.619)).toBeLessThan(0.3);
    expect(Math.abs(C(k[139 * 192 + 162]) - 13.193)).toBeLessThan(0.3);
  });
  it("matches the app's own min/max record in every sample", () => {
    let checked = 0;
    for (const name of fluke) {
      const bytes = sample(name)!;
      const img = thermal(bytes, name);
      const k = imageKelvin(img);
      const end = walkJpeg(bytes).end;
      const len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(end + 4, true);
      const json = JSON.parse(new TextDecoder().decode(bytes.subarray(end + 8, end + 8 + len)));
      const r = range(k);
      // The app leaves these fields empty in some files (min/max display switched off).
      if (json.highTemp || json.lowTemp) {
        // The app's extremes are taken a pixel or so away from the true extremes of the stored
        // frame (e.g. raw 18356 next to 18340), so the global min/max get a wider tolerance.
        // The value at the pixel the app names is checked strictly below.
        expect(Math.abs(C(r.max) - json.highTemp), `${name} max`).toBeLessThan(0.6);
        expect(Math.abs(C(r.min) - json.lowTemp), `${name} min`).toBeLessThan(0.6);
        checked++;
      }
      const rec = JSON.parse(json.minMaxTempDataString)?.[0];
      if (rec?.maxTemperaturePixel) {
        const { x, y } = rec.maxTemperaturePixel;
        expect(Math.abs(C(k[y * 192 + x]) - rec.maxTemperature), `${name} max pixel`).toBeLessThan(0.3);
        const lowPx = rec.minTemperaturePixel;
        expect(Math.abs(C(k[lowPx.y * 192 + lowPx.x]) - rec.minTemperature), `${name} min pixel`).toBeLessThan(0.3);
        const avg = k.reduce((a, b) => a + b, 0) / k.length;
        expect(Math.abs(C(avg) - rec.averageTemperature), `${name} average`).toBeLessThan(0.3);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });
});

describe.skipIf(flir.length === 0)('FLIR ONE Pro samples', () => {
  it('loads every sample as 640 × 480 with photo and calibration', () => {
    expect(flir.length).toBeGreaterThanOrEqual(6);
    for (const name of flir) {
      const img = thermal(sample(name)!, name);
      expect([img.width, img.height], name).toEqual([640, 480]);
      expect(img.sensor, name).toEqual({ width: 160, height: 120 });
      expect(img.visible?.width, name).toBe(1440);
      expect(img.meta.some((m) => m.label === 'GPS position'), `${name} GPS`).toBe(false);
      expect(img.radiometry.defaults.emissivity).toBeCloseTo(0.95, 4);
      const r = range(imageKelvin(img));
      expect(C(r.min), name).toBeGreaterThan(-100); // one sample is a winter sky
      expect(C(r.max), name).toBeLessThan(200);
    }
  });
  it('reproduces the golden values of FLIR_20261124_083710_945.jpg', () => {
    const img = thermal(sample('FLIR_20261124_083710_945.jpg')!);
    let lo = 65535, hi = 0;
    for (const v of img.signal) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect([lo, hi]).toEqual([13293, 19843]);
    const k = imageKelvin(img);
    const at = (x: number, y: number) => C(k[y * 640 + x]);
    expect(Math.abs(at(116, 121) - 53.6)).toBeLessThan(0.3);
    expect(Math.abs(at(178, 372) - 54.6)).toBeLessThan(0.3);
    const r = range(k);
    expect([r.maxIndex % 640, Math.floor(r.maxIndex / 640)]).toEqual([458, 234]);
    expect(Math.abs(C(r.max) - 58.3)).toBeLessThan(0.3);
  });
});

// ── infiRay T3 samples (private, not in the repository) ──────────────────────────────────────

const infiray = sampleNames('T3-');

describe.skipIf(infiray.length === 0)('infiRay T3 samples', () => {
  it('loads every sample as a 384 × 288 frame within the camera\'s own min / max', () => {
    expect(infiray.length).toBeGreaterThanOrEqual(2);
    for (const name of infiray) {
      const img = thermal(sample(name)!, name);
      expect([img.width, img.height], name).toEqual([384, 288]);
      expect(img.warnings, name).toEqual([]);
      expect(img.camera, name).toBe('infiRay T3-317-13');
      expect(img.radiometry.adjustable, name).toBe(false);
      const r = range(imageKelvin(img));
      expect(C(r.min), name).toBeGreaterThan(-20);
      expect(C(r.max), name).toBeLessThan(150);
      const hdr = img.meta.find((m) => m.label === 'Camera min / max')!.value;
      const [lo, hi] = hdr.match(/-?\d+\.\d/g)!.map(Number);
      expect(Math.abs(C(r.min) - lo), name).toBeLessThan(1);
      expect(Math.abs(C(r.max) - hi), name).toBeLessThan(1);
    }
  });
  it('reproduces the app readings of T3-20261202164256.jpg', () => {
    const img = thermal(sample('T3-20261202164256.jpg')!);
    const r = range(imageKelvin(img));
    expect(C(r.min)).toBeCloseTo(17.61, 1);
    expect(C(r.max)).toBeCloseTo(39.28, 1); // the app's centre spot reads 39.4 °C
    expect(img.meta.find((m) => m.label === 'Camera centre spot')?.value).toBe('37.1 °C');
    expect(img.meta.find((m) => m.label === 'Stored emissivity')?.value).toBe('0.98');
    expect(img.meta.find((m) => m.label === 'Raw signal range')?.value).toBe('5316 – 6430 (uint16)');
    // The camera block's own readings of where the hot and the cold pixel are.
    expect(img.meta.find((m) => m.label === 'Hot spot')?.value).toBe('x 195, y 156 (6430)');
    expect(img.meta.find((m) => m.label === 'Cold spot')?.value).toBe('x 42, y 0 (5316)');
  });
});
