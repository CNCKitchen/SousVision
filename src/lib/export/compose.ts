// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Renders the annotated image to a canvas for PNG / clipboard / PDF / video export.
// The on-screen overlay is SVG; this is its Canvas 2D counterpart.

import { anchor, type Annotation, type Delta } from '../core/annotations.ts';
import { getLut } from '../core/palettes.ts';
import { colorPosition, inIsotherm } from '../core/render.ts';
import { maskSegments } from '../core/stats.ts';
import { niceTicks } from '../core/ticks.ts';
import type { Transform } from '../core/transform.ts';
import { UNIT_LABEL, fmtDelta, fmtNum, fmtTemp, kToUnit, unitToK, type Unit } from '../core/units.ts';
import type { Doc } from '../state/app.svelte.ts';
import { drawPhoto } from './photo.ts';

export type Layout = 'image' | 'hd' | 'uhd';
export type Background = 'dark' | 'light' | 'transparent';

export interface ComposeOptions {
  layout: Layout;
  background: Background;
  scaleBar: boolean;
  annotations: boolean;
  markers: boolean;
  labels: boolean;
  table: boolean;
  caption: boolean;
  smooth: boolean;
  unit: Unit;
  showHot: boolean;
  showCold: boolean;
  /** Override the colour scale (used for locked-scale batch and comparison exports). */
  range?: { lo: number; hi: number };
}

interface Theme {
  bg: string | null;
  text: string;
  muted: string;
  outline: string | null;
  line: string;
}

const THEMES: Record<Background, Theme> = {
  dark: { bg: '#0e1013', text: '#f2f3f5', muted: '#a3abb5', outline: null, line: '#343a44' },
  light: { bg: '#ffffff', text: '#14171a', muted: '#5c6670', outline: null, line: '#d5d9de' },
  // Over video footage of unknown brightness, text needs its own outline.
  transparent: { bg: null, text: '#ffffff', muted: '#ffffff', outline: 'rgba(0,0,0,0.85)', line: 'rgba(255,255,255,0.7)' },
};

const FONT = `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, opts: { weight?: number; align?: CanvasTextAlign; outline?: string | null } = {}): number {
  ctx.font = `${opts.weight ?? 500} ${size}px ${FONT}`;
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = 'alphabetic';
  if (opts.outline) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, size * 0.24);
    ctx.strokeStyle = opts.outline;
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}

/** The thermal raster (and photo blend) at an arbitrary output size. */
export function drawRaster(ctx: CanvasRenderingContext2D, doc: Doc, x: number, y: number, w: number, h: number, smooth: boolean, range?: { lo: number; hi: number }): void {
  const raster = document.createElement('canvas');
  doc.paint(raster, range);
  ctx.save();
  const blend = doc.s.blend.on && doc.photo;
  if (blend) {
    const pc = document.createElement('canvas');
    pc.width = Math.round(w);
    pc.height = Math.round(h);
    drawPhoto(pc.getContext('2d')!, doc, pc.width, pc.height, JSON.parse(JSON.stringify(doc.s.transform)) as Transform);
    ctx.drawImage(pc, x, y, w, h);
    ctx.globalAlpha = 1 - doc.s.blend.opacity;
  }
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(raster, x, y, w, h);
  ctx.restore();
}

function triangle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, up: boolean, fill: string): void {
  const d = up ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(x, y - r * d);
  ctx.lineTo(x + r * 0.9, y + r * 0.65 * d);
  ctx.lineTo(x - r * 0.9, y + r * 0.65 * d);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.stroke();
}

function labelLines(doc: Doc, a: Annotation, unit: Unit): string[] {
  const m = doc.measures.get(a.id);
  if (!m) return [a.label];
  if (a.type === 'spot') return [`${a.label}  ${fmtTemp(m.stats.avg, unit)}`];
  return [a.label, `↑${fmtNum(m.stats.max, unit)}  ⌀${fmtNum(m.stats.avg, unit)}  ↓${fmtNum(m.stats.min, unit)}`];
}

/** Annotations and hot/cold markers. `s` = output pixels per image pixel, `u` = size unit for strokes and text. */
export function drawAnnotations(ctx: CanvasRenderingContext2D, doc: Doc, ox: number, oy: number, s: number, u: number, o: ComposeOptions): void {
  const X = (v: number) => ox + v * s;
  const Y = (v: number) => oy + v * s;
  const stroke = (path: () => void) => {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, width] of [
      ['rgba(0,0,0,0.75)', 3.6 * u],
      ['#ffffff', 1.7 * u],
    ] as const) {
      ctx.beginPath();
      path();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox - 1, oy - 1, doc.width * s + 2, doc.height * s + 2);
  ctx.clip();

  if (o.annotations) {
    for (const a of doc.s.annotations) {
      const m = doc.measures.get(a.id);
      switch (a.type) {
        case 'spot':
          stroke(() => {
            ctx.arc(X(a.x), Y(a.y), 6.5 * u, 0, Math.PI * 2);
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]) {
              ctx.moveTo(X(a.x) + dx * 5 * u, Y(a.y) + dy * 5 * u);
              ctx.lineTo(X(a.x) + dx * 12 * u, Y(a.y) + dy * 12 * u);
            }
          });
          break;
        case 'line':
          stroke(() => {
            ctx.moveTo(X(a.x1), Y(a.y1));
            ctx.lineTo(X(a.x2), Y(a.y2));
          });
          break;
        case 'rect':
          stroke(() => ctx.rect(X(a.x0), Y(a.y0), (a.x1 - a.x0) * s, (a.y1 - a.y0) * s));
          break;
        case 'ellipse':
          stroke(() => ctx.ellipse(X((a.x0 + a.x1) / 2), Y((a.y0 + a.y1) / 2), Math.max(0.1, ((a.x1 - a.x0) / 2) * s), Math.max(0.1, ((a.y1 - a.y0) / 2) * s), 0, 0, Math.PI * 2));
          break;
        case 'polygon':
          stroke(() => {
            a.pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
            ctx.closePath();
          });
          break;
        case 'wand':
          if (m?.mask) {
            const seg = maskSegments(m.mask, doc.width, doc.height);
            stroke(() => {
              for (let i = 0; i < seg.length; i += 4) {
                ctx.moveTo(X(seg[i]), Y(seg[i + 1]));
                ctx.lineTo(X(seg[i + 2]), Y(seg[i + 3]));
              }
            });
          }
          ctx.beginPath();
          ctx.arc(X(a.x), Y(a.y), 3.5 * u, 0, Math.PI * 2);
          ctx.fillStyle = '#fff';
          ctx.fill();
          ctx.lineWidth = u;
          ctx.strokeStyle = '#000';
          ctx.stroke();
          break;
      }
      if (m && a.type !== 'spot') {
        triangle(ctx, X(m.stats.maxPos.x), Y(m.stats.maxPos.y), 5.5 * u, true, '#ff5545');
        triangle(ctx, X(m.stats.minPos.x), Y(m.stats.minPos.y), 5.5 * u, false, '#4cc3ff');
      }
    }
  }
  if (o.markers) {
    if (o.showHot) triangle(ctx, X(doc.hot.x), Y(doc.hot.y), 8 * u, true, '#ff5545');
    if (o.showCold) triangle(ctx, X(doc.cold.x), Y(doc.cold.y), 8 * u, false, '#4cc3ff');
  }
  ctx.restore();

  if (!o.labels) return;
  const size = 12.5 * u;
  const outline = 'rgba(0,0,0,0.82)';
  if (o.annotations) {
    for (const a of doc.s.annotations) {
      const p = anchor(a);
      const lines = labelLines(doc, a, o.unit);
      const pointLike = a.type === 'spot' || a.type === 'wand';
      const x = X(p.x) + (pointLike ? 13 * u : 2 * u);
      let y = pointLike ? Y(p.y) + 4 * u : Y(p.y) - (lines.length * 14 - 7) * u;
      lines.forEach((line, i) => {
        text(ctx, line, x, y, i ? size * 0.94 : size, '#fff', { weight: i ? 500 : 650, outline });
        y += 14 * u;
      });
    }
  }
  if (o.markers) {
    if (o.showHot) text(ctx, fmtTemp(doc.dataRange.max, o.unit), X(doc.hot.x) + 11 * u, Y(doc.hot.y) + 4 * u, size, '#fff', { weight: 650, outline });
    if (o.showCold) text(ctx, fmtTemp(doc.dataRange.min, o.unit), X(doc.cold.x) + 11 * u, Y(doc.cold.y) + 4 * u, size, '#fff', { weight: 650, outline });
  }
}

/** Vertical colour scale spanning exactly lo…hi. Returns the width used. */
export function drawScaleBar(ctx: CanvasRenderingContext2D, doc: Doc, x: number, y: number, h: number, u: number, theme: Theme, unit: Unit, range?: { lo: number; hi: number }): number {
  const lo = range?.lo ?? doc.lo;
  const hi = range?.hi ?? doc.hi;
  const barW = 26 * u;
  const lut = getLut(doc.s.palette, doc.s.invert).rgb;
  const n = lut.length / 3;
  const iso = doc.s.isotherm;
  // Own out-of-range colours are shown as caps above and below the gradient.
  const caps = !range && doc.s.outOfRange.on;
  if (caps) {
    const cap = 18 * u;
    const gap = 4 * u;
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeStyle = theme.outline ?? theme.line;
    for (const [cy, color] of [
      [y, doc.s.outOfRange.above],
      [y + h - cap, doc.s.outOfRange.below],
    ] as const) {
      ctx.fillStyle = color;
      ctx.fillRect(x, cy, barW, cap);
      ctx.strokeRect(x, cy, barW, cap);
    }
    y += cap + gap;
    h -= (cap + gap) * 2;
  }
  const rows = Math.max(2, Math.round(h));
  for (let i = 0; i < rows; i++) {
    const t = hi - ((i + 0.5) / rows) * (hi - lo);
    if (!range && iso.mode !== 'off' && inIsotherm(t, iso)) ctx.fillStyle = iso.color;
    else {
      const j = Math.round(colorPosition(t, lo, hi, range ? null : doc.eq) * (n - 1)) * 3;
      ctx.fillStyle = `rgb(${lut[j]},${lut[j + 1]},${lut[j + 2]})`;
    }
    ctx.fillRect(x, y + (i * h) / rows, barW, h / rows + 0.6);
  }
  ctx.lineWidth = Math.max(1, u);
  ctx.strokeStyle = theme.outline ?? theme.line;
  ctx.strokeRect(x, y, barW, h);

  const size = 15 * u;
  const tx = x + barW + 9 * u;
  const digits = hi - lo < 15 ? 1 : 0;
  const top = `${kToUnit(hi, unit).toFixed(1)} ${UNIT_LABEL[unit]}`;
  const bottom = `${kToUnit(lo, unit).toFixed(1)} ${UNIT_LABEL[unit]}`;
  let maxW = text(ctx, top, tx, y + size * 0.8, size, theme.text, { weight: 650, outline: theme.outline });
  maxW = Math.max(maxW, text(ctx, bottom, tx, y + h, size, theme.text, { weight: 650, outline: theme.outline }));
  const ticks = niceTicks(kToUnit(lo, unit), kToUnit(hi, unit), Math.max(2, Math.floor(h / (64 * u))));
  for (const v of ticks.values) {
    const ty = y + (1 - (unitToK(v, unit) - lo) / (hi - lo)) * h;
    if (ty < y + size * 1.9 || ty > y + h - size * 1.6) continue;
    ctx.beginPath();
    ctx.moveTo(x + barW, ty);
    ctx.lineTo(x + barW + 5 * u, ty);
    ctx.strokeStyle = theme.outline ? '#fff' : theme.muted;
    ctx.stroke();
    maxW = Math.max(maxW, text(ctx, v.toFixed(Math.max(ticks.digits, digits && ticks.step < 1 ? 1 : 0)), tx, ty + size * 0.33, size * 0.9, theme.muted, { outline: theme.outline }));
  }
  return barW + 9 * u + maxW;
}

/** "Bx1 max − Sp2": the statistic is only named for lines and areas. */
export function deltaLabel(doc: Doc, d: Delta, minus = '−'): string {
  const part = (id: string, stat: string) => {
    const a = doc.s.annotations.find((x) => x.id === id);
    return a ? (a.type === 'spot' ? a.label : `${a.label} ${stat}`) : '?';
  };
  return `${part(d.a, d.statA)} ${minus} ${part(d.b, d.statB)}`;
}

interface TableRow {
  label: string;
  cells: string[];
}

function tableRows(doc: Doc, unit: Unit): { head: string[]; rows: TableRow[]; deltas: TableRow[] } {
  const rows: TableRow[] = [];
  for (const a of doc.s.annotations) {
    const m = doc.measures.get(a.id);
    if (!m) continue;
    rows.push({ label: a.label, cells: a.type === 'spot' ? ['', fmtNum(m.stats.avg, unit), ''] : [fmtNum(m.stats.max, unit), fmtNum(m.stats.avg, unit), fmtNum(m.stats.min, unit)] });
  }
  const deltas = doc.s.deltas.map((d) => ({ label: deltaLabel(doc, d), cells: [fmtDelta(doc.deltaValue(d), unit)] }));
  return { head: ['', 'max', 'avg', 'min'], rows, deltas };
}

function drawTable(ctx: CanvasRenderingContext2D, doc: Doc, x: number, y: number, w: number, maxH: number, u: number, theme: Theme, unit: Unit): void {
  const t = tableRows(doc, unit);
  const size = 15 * u;
  const rowH = 25 * u;
  const cols = [w * 0.46, w * 0.64, w * 0.82, w];
  let cy = y + size;
  text(ctx, `Measurements (${UNIT_LABEL[unit]})`, x, cy, size, theme.text, { weight: 700, outline: theme.outline });
  cy += rowH;
  t.head.slice(1).forEach((hd, i) => text(ctx, hd, x + cols[i + 1], cy, size * 0.85, theme.muted, { align: 'right', outline: theme.outline }));
  cy += rowH * 0.4;
  const rule = () => {
    ctx.beginPath();
    ctx.moveTo(x, cy);
    ctx.lineTo(x + w, cy);
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = Math.max(1, u * 0.8);
    ctx.stroke();
  };
  rule();
  for (const r of t.rows) {
    if (cy + rowH > y + maxH - rowH) {
      text(ctx, '…', x, cy + rowH * 0.75, size, theme.muted, { outline: theme.outline });
      return;
    }
    cy += rowH * 0.75;
    text(ctx, r.label, x, cy, size, theme.text, { weight: 650, outline: theme.outline });
    r.cells.forEach((c, i) => text(ctx, c, x + cols[i + 1], cy, size, theme.text, { align: 'right', outline: theme.outline }));
    cy += rowH * 0.25;
  }
  if (t.deltas.length) {
    cy += rowH * 0.3;
    rule();
    for (const r of t.deltas) {
      if (cy + rowH > y + maxH) return;
      cy += rowH * 0.75;
      text(ctx, `Δ ${r.label}`, x, cy, size * 0.92, theme.text, { outline: theme.outline });
      text(ctx, r.cells[0], x + w, cy, size, theme.text, { weight: 650, align: 'right', outline: theme.outline });
      cy += rowH * 0.25;
    }
  }
}

function captionText(doc: Doc, unit: Unit, includeName: boolean): string {
  const parts: string[] = [];
  if (includeName) parts.push(doc.image.name);
  if (doc.image.radiometry.adjustable) parts.push(`ε ${doc.s.emissivity.toFixed(2)}`, `T refl. ${fmtTemp(doc.s.reflectedK, unit)}`);
  if (doc.image.estimated) parts.push('temperatures estimated from colours');
  if (doc.s.histEq) parts.push('histogram equalised');
  return parts.join('  ·  ');
}

export function composeExport(doc: Doc, o: ComposeOptions): HTMLCanvasElement {
  const theme = THEMES[o.background];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const hasTable = o.table && (doc.s.annotations.length > 0 || doc.s.deltas.length > 0);

  if (o.layout === 'image') {
    // Picture at a comfortable size, optional strip with the scale on the right.
    const long = Math.max(doc.width, doc.height);
    const k = o.smooth ? Math.max(1, 1440 / long) : Math.max(1, Math.round(1440 / long));
    const iw = Math.round(doc.width * k);
    const ih = Math.round(doc.height * k);
    const u = Math.max(1, Math.min(iw, ih) / 760);
    const pad = Math.round(16 * u);
    const barStrip = o.scaleBar ? Math.round(138 * u) : 0;
    const tableW = hasTable ? Math.round(330 * u) : 0;
    const capH = o.caption ? Math.round(34 * u) : 0;
    canvas.width = iw + (barStrip || tableW ? pad : 0) + barStrip + (tableW ? tableW + pad : 0) + (barStrip || tableW ? pad : 0);
    canvas.height = ih + capH;
    const full = barStrip || tableW || capH;
    if (theme.bg && full) {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    drawRaster(ctx, doc, 0, 0, iw, ih, o.smooth, o.range);
    drawAnnotations(ctx, doc, 0, 0, k, u, o);
    let x = iw + pad;
    if (o.scaleBar) {
      drawScaleBar(ctx, doc, x, pad, ih - pad * 2, u, theme, o.unit, o.range);
      x += barStrip;
    }
    if (hasTable) drawTable(ctx, doc, x + (o.scaleBar ? pad : 0), pad, tableW, ih - pad * 2, u, theme, o.unit);
    if (o.caption) text(ctx, captionText(doc, o.unit, true), pad, ih + capH * 0.66, 14 * u, theme.muted, { outline: theme.outline });
    return canvas;
  }

  // Video frame: 16:9 with safe margins, picture left, scale and optional table right.
  const W = o.layout === 'uhd' ? 3840 : 1920;
  const Hh = (W * 9) / 16;
  const u = W / 1920;
  canvas.width = W;
  canvas.height = Hh;
  if (theme.bg) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, Hh);
  }
  // Text sizes are chosen to stay readable in a 1080p video.
  const margin = 54 * u;
  const capH = o.caption ? 50 * u : 0;
  const barW = o.scaleBar ? 200 * u : 0;
  const tableW = hasTable ? 520 * u : 0;
  const gap = 48 * u;
  const availW = W - margin * 2 - (barW ? barW + gap : 0) - (tableW ? tableW + gap : 0);
  const availH = Hh - margin * 2 - capH;
  const k = Math.min(availW / doc.width, availH / doc.height);
  const iw = doc.width * k;
  const ih = doc.height * k;
  const total = iw + (barW ? barW + gap : 0) + (tableW ? tableW + gap : 0);
  let x = (W - total) / 2;
  const y = margin + (availH - ih) / 2;
  drawRaster(ctx, doc, x, y, iw, ih, o.smooth, o.range);
  drawAnnotations(ctx, doc, x, y, k, u * 1.5, o);
  if (o.caption) text(ctx, captionText(doc, o.unit, true), x, y + ih + capH * 0.74, 22 * u, theme.muted, { outline: theme.outline });
  x += iw + gap;
  if (o.scaleBar) {
    drawScaleBar(ctx, doc, x, y, ih, u * 1.8, theme, o.unit, o.range);
    x += barW + gap;
  }
  if (hasTable) drawTable(ctx, doc, x, y, tableW, ih, u * 1.6, theme, o.unit);
  return canvas;
}

/** Just the colour scale on a transparent background, for compositing in a video editor. */
export function composeScaleBar(doc: Doc, unit: Unit, height = 1080, background: Background = 'transparent'): HTMLCanvasElement {
  const u = height / 760;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(190 * u);
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const theme = THEMES[background];
  if (theme.bg) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const pad = 24 * u;
  drawScaleBar(ctx, doc, pad, pad, height - pad * 2, u * 1.25, theme, unit);
  return canvas;
}

export { tableRows };
