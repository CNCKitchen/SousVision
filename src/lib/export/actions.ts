// SPDX-License-Identifier: AGPL-3.0-or-later
import { zipSync } from 'fflate';
import { TYPE_NAME } from '../core/annotations.ts';
import { addPngText } from '../core/pngwrite.ts';
import { UNIT_LABEL, deltaToUnit, fmtTemp, kToUnit, type Unit } from '../core/units.ts';
import { app, type Doc } from '../state/app.svelte.ts';
import { composeExport, composeScaleBar, deltaLabel, tableRows, type Background, type ComposeOptions } from './compose.ts';
import { baseName, canvasToBlob, csvJoin, downloadBlob } from './download.ts';
import { Pdf } from './pdf.ts';

export function defaultOptions(over: Partial<ComposeOptions> = {}): ComposeOptions {
  const s = app.settings;
  return {
    layout: 'image',
    background: 'dark',
    scaleBar: true,
    annotations: true,
    markers: true,
    labels: s.showLabels,
    table: false,
    caption: false,
    smooth: s.smooth,
    unit: s.unit,
    showHot: s.showHot,
    showCold: s.showCold,
    ...over,
  };
}

/** Text chunks written into exported PNGs. Private entries only when the user opted in. */
export function exportMetadata(doc: Doc, unit: Unit, strip: boolean): Record<string, string> {
  const out: Record<string, string> = {
    Software: 'SousVision',
    Description: `Thermal image, scale ${fmtTemp(doc.lo, unit)} to ${fmtTemp(doc.hi, unit)}, palette ${doc.s.palette}${doc.image.estimated ? ', temperatures estimated from colours' : ''}`,
  };
  if (!strip) {
    out.Source = doc.image.name;
    for (const m of doc.image.meta) out[m.label] = m.value;
  }
  return out;
}

export async function renderPng(doc: Doc, o: ComposeOptions, strip = app.settings.stripPrivate): Promise<Uint8Array> {
  const blob = await canvasToBlob(composeExport(doc, o));
  // Canvas output carries no metadata of the source file; only the entries above are added.
  return addPngText(new Uint8Array(await blob.arrayBuffer()), exportMetadata(doc, o.unit, strip));
}

const pngBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'image/png' });

export async function exportPng(doc: Doc, o: ComposeOptions): Promise<void> {
  const suffix = o.layout === 'hd' ? '_1080p' : o.layout === 'uhd' ? '_4k' : '';
  downloadBlob(pngBlob(await renderPng(doc, o)), `${baseName(doc.image.name)}_thermal${suffix}.png`);
}

export async function exportScaleBar(doc: Doc, unit: Unit, height: number, background: Background): Promise<void> {
  const blob = await canvasToBlob(composeScaleBar(doc, unit, height, background));
  downloadBlob(blob, `${baseName(doc.image.name)}_scale.png`);
}

export async function copyImage(doc: Doc): Promise<void> {
  try {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('Clipboard images are not supported in this browser');
    const o = defaultOptions();
    // Passing a promise keeps the user gesture alive in Safari.
    const item = new ClipboardItem({ 'image/png': canvasToBlob(composeExport(doc, o)) });
    await navigator.clipboard.write([item]);
    app.toast('Image copied to the clipboard');
  } catch (e) {
    app.toast(`Could not copy: ${(e as Error).message}`, 'error');
  }
}

/** Per-pixel temperatures of the current view, one image row per line. */
export function exportMatrixCsv(doc: Doc, unit: Unit): void {
  const { width, height, kelvin } = doc;
  const semi = app.settings.csvSemicolon;
  const sep = semi ? ';' : ',';
  const lines: string[] = new Array(height);
  const row: string[] = new Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = kToUnit(kelvin[y * width + x], unit).toFixed(2);
      row[x] = semi ? v.replace('.', ',') : v;
    }
    lines[y] = row.join(sep);
  }
  downloadBlob(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv' }), `${baseName(doc.image.name)}_temperatures_${unit}.csv`);
}

export function measurementRows(doc: Doc, unit: Unit, strip: boolean): (string | number)[][] {
  const r = (k: number) => +kToUnit(k, unit).toFixed(2);
  const rows: (string | number)[][] = [];
  rows.push(['file', doc.image.name]);
  rows.push(['camera', doc.image.camera]);
  if (doc.image.capturedAt) rows.push(['captured', doc.image.capturedAt]);
  rows.push(['unit', UNIT_LABEL[unit]]);
  if (doc.image.radiometry.adjustable) {
    rows.push(['emissivity', doc.s.emissivity]);
    rows.push(['reflected_temperature', r(doc.s.reflectedK)]);
  }
  if (doc.image.estimated) rows.push(['note', 'temperatures estimated from colours, not measured']);
  rows.push(['image_min', r(doc.dataRange.min)], ['image_max', r(doc.dataRange.max)]);
  if (!strip) for (const m of doc.image.meta.filter((x) => x.private)) rows.push([m.label, m.value]);
  rows.push([]);
  rows.push(['label', 'type', 'min', 'max', 'avg', 'pixels', 'emissivity', 'position']);
  for (const a of doc.s.annotations) {
    const m = doc.measures.get(a.id);
    if (!m) continue;
    const pos =
      a.type === 'spot' || a.type === 'wand'
        ? `${Math.floor(a.x)}/${Math.floor(a.y)}`
        : a.type === 'line'
          ? `${Math.floor(a.x1)}/${Math.floor(a.y1)} - ${Math.floor(a.x2)}/${Math.floor(a.y2)}`
          : a.type === 'polygon'
            ? a.pts.map((p) => `${Math.floor(p.x)}/${Math.floor(p.y)}`).join(' ')
            : `${Math.floor(a.x0)}/${Math.floor(a.y0)} - ${Math.floor(a.x1)}/${Math.floor(a.y1)}`;
    rows.push([a.label, TYPE_NAME[a.type], r(m.stats.min), r(m.stats.max), r(m.stats.avg), m.stats.n, a.eps ?? doc.s.emissivity, pos]);
  }
  if (doc.s.deltas.length) {
    rows.push([]);
    rows.push(['difference', 'value']);
    for (const d of doc.s.deltas) rows.push([deltaLabel(doc, d, '-'), +deltaToUnit(doc.deltaValue(d), unit).toFixed(2)]);
  }
  return rows;
}

export function exportMeasurementsCsv(doc: Doc, unit: Unit): void {
  const csv = csvJoin(measurementRows(doc, unit, app.settings.stripPrivate), app.settings.csvSemicolon);
  downloadBlob(new Blob([csv], { type: 'text/csv' }), `${baseName(doc.image.name)}_measurements.csv`);
}

/** Batch export: every open image as PNG in one ZIP, each with its own palette and range. */
export async function exportAllZip(o: ComposeOptions): Promise<void> {
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const doc of app.docs) {
    let name = `${baseName(doc.image.name)}_thermal.png`;
    for (let i = 2; used.has(name); i++) name = `${baseName(doc.image.name)}_thermal_${i}.png`;
    used.add(name);
    files[name] = await renderPng(doc, o);
    await new Promise((r) => setTimeout(r)); // keep the page responsive
  }
  const zip = zipSync(files, { level: 0 });
  downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), 'sousvision_export.zip');
}

export const LIMITATIONS: string[] = [
  'Detail is limited to the sensor resolution (Fluke TC01A: 256 × 192, infiRay T3: 384 × 288, FLIR ONE Pro: 160 × 120, upscaled by the camera). The tool cannot add detail.',
  'Narrowing the temperature range only spreads the colours over the data that was captured. Fluke files step in 0.0625 K, so narrow ranges show banding.',
  'Changing colours does not improve the absolute accuracy of the camera, and saturated pixels cannot be recovered.',
  'Emissivity and reflected temperature strongly affect readings on shiny or low-emissivity surfaces.',
  'All file formats are reverse-engineered and may stop working after app or firmware updates. Other camera models are untested.',
  'The infiRay app stores the temperatures it computed itself, so emissivity and reflected temperature cannot be re-applied to those files.',
  'Pictures that were re-encoded (messengers, photo apps, screenshots) have lost the embedded data; temperatures estimated from colours are rough guesses.',
  'SousVision is not affiliated with Fluke, FLIR or infiRay and is not a calibrated measuring instrument.',
];

export async function exportPdf(doc: Doc, unit: Unit): Promise<void> {
  const strip = app.settings.stripPrivate;
  const pdf = new Pdf();
  const M = 42;
  const W = Pdf.W - M * 2;
  let y = M + 10;
  pdf.text('Thermal image report', M, y, 18, { bold: true });
  pdf.text('SousVision', Pdf.W - M, y, 9, { align: 'right', gray: 0.45 });
  y += 16;
  pdf.text(doc.image.name, M, y, 10, { gray: 0.35 });
  y += 10;
  pdf.line(M, y, Pdf.W - M, y);
  y += 12;

  const canvas = composeExport(doc, defaultOptions({ background: 'light', unit, scaleBar: true, caption: false, table: false }));
  const jpeg = new Uint8Array(await (await canvasToBlob(flatten(canvas), 'image/jpeg', 0.92)).arrayBuffer());
  const maxH = 400;
  const k = Math.min(W / canvas.width, maxH / canvas.height);
  const iw = canvas.width * k;
  const ih = canvas.height * k;
  pdf.image(jpeg, canvas.width, canvas.height, M + (W - iw) / 2, y, iw, ih);
  y += ih + 20;

  const details: [string, string][] = [
    ['Camera', doc.image.camera],
    ['Captured', doc.image.capturedAt ?? '–'],
    ['Thermal data', doc.image.sensor ? `${doc.image.sensor.width} × ${doc.image.sensor.height} sensor, stored as ${doc.image.width} × ${doc.image.height}` : `${doc.image.width} × ${doc.image.height} px`],
    ['Image range', `${fmtTemp(doc.dataRange.min, unit)} … ${fmtTemp(doc.dataRange.max, unit)}`],
    ['Colour scale', `${fmtTemp(doc.lo, unit)} … ${fmtTemp(doc.hi, unit)}, palette ${doc.s.palette}${doc.s.histEq ? ', histogram equalised' : ''}`],
  ];
  if (doc.image.radiometry.adjustable) details.push(['Emissivity / reflected', `${doc.s.emissivity.toFixed(2)} / ${fmtTemp(doc.s.reflectedK, unit)}`]);
  if (doc.image.estimated) details.push(['Note', 'Temperatures are estimated from colours, not measured.']);
  if (!strip) for (const m of doc.image.meta.filter((x) => x.private)) details.push([m.label, m.value]);

  const ensure = (need: number) => {
    if (y + need > Pdf.H - M - 20) {
      pdf.addPage();
      y = M + 10;
    }
  };

  pdf.text('Image details', M, y, 11, { bold: true });
  y += 15;
  for (const [key, value] of details) {
    ensure(14);
    pdf.text(key, M, y, 9.5, { gray: 0.4 });
    pdf.text(value, M + 130, y, 9.5);
    y += 13.5;
  }

  const t = tableRows(doc, unit);
  if (t.rows.length) {
    y += 12;
    ensure(60);
    pdf.text(`Measurements (${UNIT_LABEL[unit]})`, M, y, 11, { bold: true });
    y += 16;
    const cols = [M + 230, M + 310, M + 390];
    pdf.text('Label', M, y, 9, { gray: 0.4 });
    pdf.text('Type', M + 90, y, 9, { gray: 0.4 });
    ['Max', 'Avg', 'Min'].forEach((h, i) => pdf.text(h, cols[i], y, 9, { gray: 0.4, align: 'right' }));
    pdf.text('Pixels', M + 460, y, 9, { gray: 0.4, align: 'right' });
    y += 5;
    pdf.line(M, y, Pdf.W - M, y);
    y += 12;
    doc.s.annotations.forEach((a, i) => {
      ensure(16);
      const row = t.rows[i];
      const m = doc.measures.get(a.id);
      pdf.text(a.label, M, y, 9.5, { bold: true });
      pdf.text(TYPE_NAME[a.type] + (a.eps != null ? ` (e ${a.eps.toFixed(2)})` : ''), M + 90, y, 9.5);
      row?.cells.forEach((c, j) => pdf.text(c, cols[j], y, 9.5, { align: 'right' }));
      pdf.text(String(m?.stats.n ?? ''), M + 460, y, 9.5, { align: 'right' });
      y += 14;
    });
    for (const d of t.deltas) {
      ensure(16);
      pdf.text(`Difference: ${d.label}`, M, y, 9.5);
      pdf.text(d.cells[0], cols[2], y, 9.5, { bold: true, align: 'right' });
      y += 14;
    }
  }

  y += 14;
  ensure(120);
  pdf.text('Limitations', M, y, 11, { bold: true });
  y += 14;
  for (const item of LIMITATIONS) {
    const lines = pdf.wrap(item, 8.5, W - 12);
    ensure(lines.length * 11 + 4);
    pdf.text('•', M, y, 8.5, { gray: 0.35 });
    for (const line of lines) {
      pdf.text(line, M + 10, y, 8.5, { gray: 0.35 });
      y += 11;
    }
    y += 2;
  }
  downloadBlob(new Blob([pdf.build({ title: `Thermal report ${doc.image.name}` }) as BlobPart], { type: 'application/pdf' }), `${baseName(doc.image.name)}_report.pdf`);
}

/** JPEG has no alpha: paint on white first. */
function flatten(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0);
  return c;
}
