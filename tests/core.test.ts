// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { handles, mapAnnotation, moveHandle, type Annotation } from '../src/lib/core/annotations.ts';
import { PALETTES, buildRgb, getLut } from '../src/lib/core/palettes.ts';
import { flirRadiometry, flukeRadiometry } from '../src/lib/core/radiometry.ts';
import { buildEqualization, histogram, outsideColor, renderKelvin } from '../src/lib/core/render.ts';
import { lineProfile, magicWand, maskOutline, statsFor } from '../src/lib/core/stats.ts';
import { IDENTITY, applyTransform, cropView, flipHorizontal, flipVertical, rotate, srcToView, viewSize, viewToSrc, type Transform } from '../src/lib/core/transform.ts';
import { fmtDelta, fmtTemp, kToUnit, parseTemp, unitToK } from '../src/lib/core/units.ts';

const base = { id: 'a', label: 'A' };

describe('units', () => {
  it('converts and formats', () => {
    expect(kToUnit(273.15, 'C')).toBeCloseTo(0);
    expect(kToUnit(373.15, 'F')).toBeCloseTo(212);
    expect(unitToK(98.6, 'F')).toBeCloseTo(310.15);
    expect(fmtTemp(293.15, 'C')).toBe('20.0 °C');
    expect(fmtTemp(273.13, 'C')).toBe('0.0 °C');
    expect(fmtDelta(10, 'F')).toBe('+18.0 °F');
    expect(fmtDelta(-2.5, 'C')).toBe('−2.5 K');
  });
  it('parses typed values with comma or dot', () => {
    expect(parseTemp('36,5', 'C')).toBeCloseTo(309.65);
    expect(parseTemp(' -4.25 °C', 'C')).toBeCloseTo(268.9);
    expect(parseTemp('abc', 'C')).toBeNull();
  });
});

describe('radiometry', () => {
  it('Fluke: lower emissivity raises hot objects and lowers cold ones', () => {
    const rad = flukeRadiometry({ emissivity: 0.95, reflectedK: 298.15 });
    const hot = 330 * 64, cold = 280 * 64;
    expect(rad.toKelvin(hot, { emissivity: 0.5, reflectedK: 298.15 })).toBeGreaterThan(rad.toKelvin(hot, rad.defaults));
    expect(rad.toKelvin(cold, { emissivity: 0.5, reflectedK: 298.15 })).toBeLessThan(rad.toKelvin(cold, rad.defaults));
    expect(rad.toKelvin(298.15 * 64, { emissivity: 0.3, reflectedK: 298.15 })).toBeCloseTo(298.15, 3);
    expect(rad.toKelvin(100, { emissivity: 0.01, reflectedK: 400 })).toBe(0); // impossible input stays finite
  });
  it('FLIR: monotonic in signal and finite at the extremes', () => {
    const rad = flirRadiometry(
      { R1: 17904, R2: 0.0125, B: 1435, F: 1, O: -2550, windowK: 298.15, windowTau: 0.8, atmK: 293.15, humidity: 0.5, distance: 1, alpha1: 0.006569, alpha2: 0.01262, beta1: -0.002276, beta2: -0.00667, X: 1.9 },
      { emissivity: 0.95, reflectedK: 295.15 },
    );
    let prev = 0;
    for (let s = 9000; s < 60000; s += 500) {
      const t = rad.toKelvin(s, rad.defaults);
      expect(t).toBeGreaterThan(prev);
      prev = t;
    }
    expect(Number.isFinite(rad.toKelvin(0, rad.defaults))).toBe(true);
    expect(Number.isFinite(rad.toKelvin(65535, rad.defaults))).toBe(true);
  });
});

describe('palettes and rendering', () => {
  it('has the eight required palettes with sane endpoints', () => {
    expect(PALETTES.map((p) => p.id)).toEqual(['iron', 'white-hot', 'black-hot', 'rainbow', 'inferno', 'magma', 'turbo', 'cividis']);
    const wh = buildRgb(PALETTES[1]);
    expect([wh[0], wh[wh.length - 1]]).toEqual([0, 255]);
    const inv = buildRgb(PALETTES[1], true);
    expect([inv[0], inv[inv.length - 1]]).toEqual([255, 0]);
  });
  it('clamps outside the range and paints isotherms', () => {
    const k = new Float32Array([280, 300, 320, 340]);
    const out = new Uint32Array(4);
    const lut = getLut('white-hot').packed;
    renderKelvin(k, out, { lut, lo: 300, hi: 320 });
    expect(out[0]).toBe(out[1]);
    expect(out[2]).toBe(out[3]);
    expect(out[1] & 0xff).toBe(0);
    expect(out[2] & 0xff).toBe(255);
    renderKelvin(k, out, { lut, lo: 280, hi: 340, isotherm: { mode: 'above', t1: 330, t2: 0, color: '#ff0000', dimRest: false } });
    expect(out[3]).toBe(0xff0000ff);
    expect(out[2]).not.toBe(0xff0000ff);
    renderKelvin(k, out, { lut, lo: 280, hi: 340, isotherm: { mode: 'between', t1: 325, t2: 290, color: '#00ff00', dimRest: true } });
    expect([out[0] === 0xff00ff00, out[1] === 0xff00ff00, out[2] === 0xff00ff00, out[3] === 0xff00ff00]).toEqual([false, true, true, false]);
  });
  it('paints temperatures outside the range in their own colours when asked', () => {
    const k = new Float32Array([280, 300, 310, 320, 340]);
    const out = new Uint32Array(5);
    const lut = getLut('rainbow').packed;
    const outOfRange = { on: true, above: '#ffffff', below: '#102030' };
    renderKelvin(k, out, { lut, lo: 300, hi: 320, outOfRange });
    expect(out[0]).toBe(0xff302010); // below → #102030 (packed as ABGR)
    expect(out[4]).toBe(0xffffffff); // above
    expect(out[1]).toBe(lut[0]); // the limits themselves belong to the scale
    expect(out[3]).toBe(lut[lut.length - 1]);
    renderKelvin(k, out, { lut, lo: 300, hi: 320, outOfRange: { ...outOfRange, on: false } });
    expect([out[0], out[4]]).toEqual([lut[0], lut[lut.length - 1]]);
    // an isotherm still wins over the out-of-range colour
    renderKelvin(k, out, { lut, lo: 300, hi: 320, outOfRange, isotherm: { mode: 'above', t1: 330, t2: 0, color: '#ff0000', dimRest: false } });
    expect(out[4]).toBe(0xff0000ff);
    expect(outsideColor(340, 300, 320, outOfRange)).toBe('#ffffff');
    expect(outsideColor(310, 300, 320, outOfRange)).toBeNull();
  });
  it('histogram equalisation is monotonic and spends colours on populated bins', () => {
    const k = new Float32Array(1000);
    for (let i = 0; i < 1000; i++) k[i] = i < 900 ? 300 + (i % 10) * 0.1 : 300 + i * 0.05;
    const eq = buildEqualization(k, 300, 350, 256);
    for (let i = 1; i < eq.length; i++) expect(eq[i]).toBeGreaterThanOrEqual(eq[i - 1]);
    expect(eq[5]).toBeGreaterThan(5 / 256); // the crowded first bins get more than their linear share
    expect(histogram(k, 300, 350, 10).reduce((a, b) => a + b, 0)).toBe(1000);
  });
});

describe('transform', () => {
  const w = 5, h = 3;
  const src = new Uint16Array(w * h).map((_, i) => i);
  const all: Transform[] = [];
  for (const rot of [0, 1, 2, 3] as const) for (const flipH of [false, true]) for (const crop of [null, { x: 1, y: 0, w: 3, h: 2 }]) all.push({ rot, flipH, crop });

  it('point mapping is the inverse of itself for every orientation', () => {
    for (const t of all) {
      const p = { x: 2.25, y: 1.5 };
      const q = viewToSrc(srcToView(p, w, h, t), w, h, t);
      expect(q.x).toBeCloseTo(p.x);
      expect(q.y).toBeCloseTo(p.y);
    }
  });
  it('resampling agrees with point mapping', () => {
    for (const t of all) {
      const v = applyTransform(src, w, h, t);
      expect([v.width, v.height]).toEqual(Object.values(viewSize(w, h, t)));
      const srcPt = { x: 2.5, y: 1.5 }; // centre of source pixel (2,1) = value 7
      const p = srcToView(srcPt, w, h, t);
      expect(v.data[Math.floor(p.y) * v.width + Math.floor(p.x)]).toBe(7);
    }
  });
  it('rotates clockwise and flips the view as seen', () => {
    const r = applyTransform(src, w, h, rotate(IDENTITY, 1));
    expect([r.width, r.height]).toEqual([3, 5]);
    expect(Array.from(r.data.subarray(0, 3))).toEqual([10, 5, 0]); // left column, bottom to top
    for (const t of all) {
      const before = applyTransform(src, w, h, t);
      const fh = applyTransform(src, w, h, flipHorizontal(t));
      const fv = applyTransform(src, w, h, flipVertical(t));
      for (let y = 0; y < before.height; y++) {
        for (let x = 0; x < before.width; x++) {
          expect(fh.data[y * before.width + (before.width - 1 - x)]).toBe(before.data[y * before.width + x]);
          expect(fv.data[(before.height - 1 - y) * before.width + x]).toBe(before.data[y * before.width + x]);
        }
      }
    }
  });
  it('crops in view coordinates, also after rotating', () => {
    const t = cropView(rotate(IDENTITY, 1), { x: 0, y: 1, w: 2, h: 3 }, w, h);
    const v = applyTransform(src, w, h, t);
    const full = applyTransform(src, w, h, rotate(IDENTITY, 1));
    expect([v.width, v.height]).toEqual([2, 3]);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) expect(v.data[y * 2 + x]).toBe(full.data[(y + 1) * 3 + x]);
  });
});

describe('measurements', () => {
  const w = 10, h = 8;
  const k = new Float32Array(w * h).map((_, i) => 300 + (i % w) + Math.floor(i / w) * 10);

  it('spot reads exactly one pixel', () => {
    const s = statsFor({ ...base, type: 'spot', x: 3.7, y: 2.2 }, k, w, h);
    expect([s.n, s.min, s.max, s.avg]).toEqual([1, 323, 323, 323]);
  });
  it('rectangle covers pixels whose centres are inside', () => {
    const s = statsFor({ ...base, type: 'rect', x0: 2, y0: 1, x1: 5, y1: 3 }, k, w, h);
    expect(s.n).toBe(6);
    expect([s.min, s.max]).toEqual([312, 324]);
    expect(s.avg).toBeCloseTo(318);
    expect(s.maxPos).toEqual({ x: 4.5, y: 2.5 });
    expect(statsFor({ ...base, type: 'rect', x0: 2.1, y0: 1.1, x1: 2.2, y1: 1.2 }, k, w, h).n).toBe(1);
  });
  it('ellipse and polygon agree with direct point tests', () => {
    const e: Annotation = { ...base, type: 'ellipse', x0: 1, y0: 1, x1: 9, y1: 7 };
    let expectE = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((x + 0.5 - 5) / 4) ** 2 + ((y + 0.5 - 4) / 3) ** 2 <= 1) expectE++;
    expect(statsFor(e, k, w, h).n).toBe(expectE);
    const tri: Annotation = { ...base, type: 'polygon', pts: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 0, y: 8 }] };
    let expectT = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x + 0.5 + y + 0.5 < 8) expectT++;
    expect(statsFor(tri, k, w, h).n).toBe(expectT);
  });
  it('line profile samples along the line', () => {
    const p = lineProfile({ x1: 0.5, y1: 0.5, x2: 9.5, y2: 0.5 }, k, w, h);
    expect(p.values.length).toBe(10);
    expect(Array.from(p.values)).toEqual([300, 301, 302, 303, 304, 305, 306, 307, 308, 309]);
    expect(p.dist[9]).toBeCloseTo(9);
    const s = statsFor({ ...base, type: 'line', x1: 0.5, y1: 0.5, x2: 9.5, y2: 0.5 }, k, w, h);
    expect([s.n, s.min, s.max]).toEqual([10, 300, 309]);
  });
  it('magic wand floods connected pixels within tolerance only', () => {
    const t = new Float32Array(25).fill(300);
    for (const i of [6, 7, 8, 11, 12, 13]) t[i] = 320; // connected hot block
    t[24] = 320; // isolated hot pixel
    const m = magicWand(t, 5, 5, 2.5, 2.5, 1);
    expect(Array.from(m).reduce((a, b) => a + b, 0)).toBe(6);
    expect(m[24]).toBe(0);
    expect(statsFor({ ...base, type: 'wand', x: 2.5, y: 2.5, tol: 1 }, t, 5, 5).n).toBe(6);
    expect(maskOutline(m, 5, 5)).toContain('M1 1H4');
  });
  it('annotations follow geometric mappings and handle drags', () => {
    const r: Annotation = { ...base, type: 'rect', x0: 1, y0: 2, x1: 4, y1: 3 };
    const rot = mapAnnotation(r, (p) => ({ x: 8 - p.y, y: p.x }));
    expect(rot).toMatchObject({ x0: 5, y0: 1, x1: 6, y1: 4 });
    const moved = moveHandle(r, 2, { x: 0, y: 0 }); // drag bottom-right past top-left
    expect(moved).toMatchObject({ x0: 0, y0: 0, x1: 1, y1: 2 });
    expect(handles(r)).toHaveLength(4);
  });
});
