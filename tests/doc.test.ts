// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest';
import { estimateFromColors, guessPalette } from '../src/lib/core/estimate.ts';
import { buildRgb, getPalette } from '../src/lib/core/palettes.ts';
import { addPngText, crc32, encodeGrey16Png } from '../src/lib/core/pngwrite.ts';
import { niceTicks } from '../src/lib/core/ticks.ts';
import { buildFlukeFile } from '../src/lib/demo/synth.ts';
import { csvJoin } from '../src/lib/export/download.ts';
import { Pdf, textWidth, toWinAnsi } from '../src/lib/export/pdf.ts';
import { parseThermalFile } from '../src/lib/parsers/index.ts';
import { decodeGreyPng } from '../src/lib/parsers/png16.ts';
import { Doc, app } from '../src/lib/state/app.svelte.ts';
import { DEMO_NAME, demoFile } from './helpers.ts';

// Minimal localStorage for the persistence tests.
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
});

function demoDoc(): Doc {
  const res = parseThermalFile(demoFile(), DEMO_NAME);
  if (res.kind !== 'thermal') throw new Error('demo did not parse');
  return new Doc(res.image, app.settings);
}

describe('document state', () => {
  beforeEach(() => store.clear());

  it('starts with the file emissivity and an automatic range', () => {
    const d = demoDoc();
    expect(d.s.emissivity).toBe(0.95);
    expect(d.s.auto).toBe(true);
    expect(d.lo).toBeCloseTo(d.dataRange.min);
    expect(d.hi).toBeCloseTo(d.dataRange.max);
    expect([d.width, d.height]).toEqual([192, 256]);
  });

  it('keeps every measurement on the same pixels through rotate, flip and crop', () => {
    const d = demoDoc();
    d.add({ id: 's', type: 'spot', label: 'Sp1', x: 61.5, y: 76.5 });
    d.add({ id: 'r', type: 'rect', label: 'Bx1', x0: 40, y0: 60, x1: 90, y1: 110 });
    // Off-grid corners, as drawn by hand: no polygon edge passes exactly through a pixel centre,
    // so the set of covered pixels must be identical in every orientation.
    d.add({ id: 'e', type: 'ellipse', label: 'El1', x0: 100.3, y0: 150.2, x1: 140.6, y1: 200.9 });
    d.add({ id: 'p', type: 'polygon', label: 'Po1', pts: [{ x: 20.3, y: 20.2 }, { x: 80.6, y: 30.4 }, { x: 50.1, y: 90.7 }] });
    d.commit();
    const before = ['s', 'r', 'e', 'p'].map((id) => ({ ...d.measures.get(id)!.stats }));
    const same = () => {
      ['s', 'r', 'e', 'p'].forEach((id, i) => {
        const now = d.measures.get(id)!.stats;
        expect(now.max, id).toBe(before[i].max);
        expect(now.min, id).toBe(before[i].min);
        expect(now.n, id).toBe(before[i].n);
        expect(now.avg, id).toBeCloseTo(before[i].avg, 3);
      });
    };
    d.rotate(1);
    expect([d.width, d.height]).toEqual([256, 192]);
    same();
    d.flip('h');
    d.flip('v');
    d.rotate(-1);
    same();
    // The view is now upside down; this crop still contains every shape.
    d.crop({ x: 40, y: 40, w: 145, h: 205 });
    expect([d.width, d.height]).toEqual([145, 205]);
    same();
    d.resetTransform();
    same();
    const spot = d.s.annotations.find((a) => a.id === 's') as { x: number; y: number };
    expect(spot.x).toBeCloseTo(61.5, 9);
    expect(spot.y).toBeCloseTo(76.5, 9);
    // A crop that cuts through a shape measures only what is left of it.
    d.crop({ x: 0, y: 0, w: 60, h: 256 });
    expect(d.measures.get('r')!.stats.n).toBe(20 * 50);
  });

  it('undo and redo step through committed actions', () => {
    const d = demoDoc();
    d.add({ id: 'a', type: 'spot', label: 'Sp1', x: 5, y: 5 });
    d.commit();
    d.setRange(300, 310);
    d.commit();
    d.s.palette = 'turbo';
    d.commit();
    expect(d.canUndo).toBe(true);
    d.undo();
    expect(d.s.palette).not.toBe('turbo');
    d.undo();
    expect(d.s.auto).toBe(true);
    d.undo();
    expect(d.s.annotations).toHaveLength(0);
    expect(d.canUndo).toBe(false);
    d.redo();
    d.redo();
    expect(d.s.annotations).toHaveLength(1);
    expect([d.lo, d.hi]).toEqual([300, 310]);
    d.s.palette = 'magma'; // a new action clears the redo history
    d.commit();
    expect(d.canRedo).toBe(false);
  });

  it('uncommitted changes can be dropped', () => {
    const d = demoDoc();
    d.add({ id: 'a', type: 'spot', label: 'Sp1', x: 5, y: 5 });
    d.revert();
    expect(d.s.annotations).toHaveLength(0);
  });

  it('remembers measurements per file and ignores damaged storage', () => {
    const d = demoDoc();
    d.add({ id: 'a', type: 'line', label: 'Li1', x1: 1, y1: 2, x2: 30, y2: 40 });
    d.s.emissivity = 0.8;
    d.commit();
    const again = demoDoc();
    expect(again.s.annotations).toHaveLength(1);
    expect(again.s.emissivity).toBe(0.8);

    const key = [...store.keys()].find((k) => k.includes('doc:'))!;
    store.set(key, '{"annotations":[{"type":"spot","id":"x","label":"bad","x":"NaN"},{"type":"rect"},7],"emissivity":99,"transform":{"rot":9},"isotherm":{"mode":"weird","color":"red"}}');
    const repaired = demoDoc();
    expect(repaired.s.annotations).toHaveLength(0);
    expect(repaired.s.emissivity).toBe(1);
    expect(repaired.s.transform.rot).toBe(0);
    expect(repaired.s.isotherm.mode).toBe('off');
    store.set(key, 'not json at all');
    expect(demoDoc().s.annotations).toHaveLength(0);
  });

  it('per-measurement emissivity only affects that measurement', () => {
    const d = demoDoc();
    // The warm palm of the hand, well above the reflected temperature.
    d.add({ id: 'a', type: 'spot', label: 'Sp1', x: 85.5, y: 128.5 });
    d.add({ id: 'b', type: 'spot', label: 'Sp2', x: 85.5, y: 128.5, eps: 0.6 });
    const a = d.measures.get('a')!.stats.avg;
    const b = d.measures.get('b')!.stats.avg;
    expect(b).toBeGreaterThan(a + 3);
    d.s.deltas.push({ id: 'd', a: 'b', b: 'a', statA: 'avg', statB: 'avg' });
    expect(d.deltaValue(d.s.deltas[0])).toBeCloseTo(b - a, 4);
    d.remove('a');
    expect(d.s.deltas).toHaveLength(0);
  });

  it('labels count up per type and fit-to-selection sets the exact range', () => {
    const d = demoDoc();
    d.add({ id: 'a', type: 'spot', label: d.nextLabel('spot'), x: 1, y: 1 });
    d.add({ id: 'b', type: 'spot', label: d.nextLabel('spot'), x: 2, y: 2 });
    d.add({ id: 'c', type: 'rect', label: d.nextLabel('rect'), x0: 40, y0: 60, x1: 90, y1: 110 });
    expect(d.s.annotations.map((x) => x.label)).toEqual(['Sp1', 'Sp2', 'Bx1']);
    d.fitRangeTo('c');
    const st = d.measures.get('c')!.stats;
    expect([d.lo, d.hi]).toEqual([st.min, st.max]);
    expect(d.levelsInRange).toBeGreaterThan(10);
  });

  it('warns about private fields in the metadata', () => {
    const res = parseThermalFile(buildFlukeFile({ width: 4, height: 4, raw: new Uint16Array(16).fill(19000), gps: { lat: 1, lon: 2 } }), 'x.jpg');
    expect(res.kind === 'thermal' && res.image.meta.filter((m) => m.private).length).toBe(3);
  });
});

describe('colour-based estimate', () => {
  it('recovers the palette position from clean colours and picks the right palette', () => {
    for (const id of ['iron', 'turbo', 'white-hot', 'inferno']) {
      const lut = buildRgb(getPalette(id), false, 256);
      const rgba = new Uint8ClampedArray(256 * 4);
      for (let i = 0; i < 256; i++) rgba.set([lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2], 255], i * 4);
      const k = estimateFromColors(rgba, id, false, 290, 310);
      // 5-bit colour quantisation limits accuracy; a few percent of the span is expected.
      for (let i = 0; i < 256; i += 5) expect(Math.abs(k[i] - (290 + (i / 255) * 20)), `${id} level ${i}`).toBeLessThan(id === 'white-hot' ? 0.4 : 1.2);
      expect(guessPalette(rgba)[0].id, id).toBe(id);
    }
  });
});

describe('export helpers', () => {
  it('writes PNG text chunks that survive a decode', () => {
    const png = encodeGrey16Png(new Uint16Array([1, 2, 3, 4]), 2, 2);
    const tagged = addPngText(png, { Software: 'SousVision', Note: 'ε ≈ 0.95 °C' });
    expect(new TextDecoder('latin1').decode(tagged)).toContain('Software\0SousVision');
    expect(decodeGreyPng(tagged).width).toBe(2);
    expect((crc32(new TextEncoder().encode('123456789')) ^ 0xffffffff) >>> 0).toBe(0xcbf43926);
  });
  it('formats CSV for both number conventions', () => {
    expect(csvJoin([['a', 1.5], ['x;y', 2]], false)).toBe('a,1.5\r\nx;y,2\r\n'.replace('x;y', '"x;y"'));
    expect(csvJoin([['a', 1.5]], true)).toBe('a;1,5\r\n');
  });
  it('builds a structurally valid PDF', () => {
    const pdf = new Pdf();
    pdf.text('Report (ε 0.95) – 20 °C', 40, 40, 12, { bold: true });
    pdf.image(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 10, 10, 40, 60, 100, 100);
    pdf.addPage();
    pdf.text('page 2', 40, 40);
    const bytes = pdf.build({ title: 'T (1)' });
    const s = Buffer.from(bytes).toString('latin1'); // byte-for-byte, unlike TextDecoder's windows-1252
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('/Count 2');
    expect(s).toContain('(Report \\(e 0.95\\) \x96 20 \xb0C) Tj');
    // every xref offset points at the object it claims
    const xref = +/startxref\n(\d+)/.exec(s)![1];
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const offsets = [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]);
    offsets.forEach((o, i) => expect(s.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect(toWinAnsi('⌀ 3 × 4 日')).toBe('avg  3 \xd7 4 ?');
    expect(textWidth('0000', 10)).toBeCloseTo(22.24);
  });
  it('picks round tick values', () => {
    expect(niceTicks(16.3, 34.6, 6).values).toEqual([18, 20, 22, 24, 26, 28, 30, 32, 34]);
    expect(niceTicks(16.3, 34.6, 3).values).toEqual([20, 25, 30]);
    expect(niceTicks(0, 1, 5).values).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(-3, 3, 6).values).toContain(0);
    expect(niceTicks(5, 5).values).toEqual([5]);
  });
});
