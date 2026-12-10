// SPDX-License-Identifier: AGPL-3.0-or-later
import { TYPE_PREFIX, mapAnnotation, type Annotation, type AnnotationType, type Delta, type StatKey, type Stats } from '../core/annotations.ts';
import { contentHash } from '../core/bytes.ts';
import { estimateFromColors } from '../core/estimate.ts';
import { getLut } from '../core/palettes.ts';
import { fixedRadiometry, signalToKelvin } from '../core/radiometry.ts';
import { buildEqualization, range, renderKelvin, type Isotherm, type OutOfRange } from '../core/render.ts';
import { lineProfile, magicWand, maskOutline, statsFor, type Profile } from '../core/stats.ts';
import { IDENTITY, applyTransform, cropView, flipHorizontal, flipVertical, rotate, srcToView, viewToSrc, type Transform } from '../core/transform.ts';
import type { Point, Rect, ThermalImage } from '../core/types.ts';
import type { Unit } from '../core/units.ts';
import { parseThermalFile } from '../parsers/index.ts';
// A real Fluke TC01A file; serial number, place name and GPS position were blanked.
import demoUrl from '../../assets/demo/FLUKE-20261127152327198.jpg?url';

export type Tool = 'select' | 'spot' | 'line' | 'rect' | 'ellipse' | 'polygon' | 'wand' | 'crop';

export interface BlendState {
  on: boolean;
  /** 0 = thermal only, 1 = photo only. */
  opacity: number;
  /** Fine adjustment on top of the stored alignment, in thermal pixels / scale factor. */
  dx: number;
  dy: number;
  scale: number;
}

/** Everything the user can change about one image. Serialisable: this is what undo and storage keep. */
export interface DocState {
  v: 1;
  palette: string;
  invert: boolean;
  histEq: boolean;
  auto: boolean;
  lo: number;
  hi: number;
  emissivity: number;
  reflectedK: number;
  transform: Transform;
  annotations: Annotation[];
  deltas: Delta[];
  isotherm: Isotherm;
  outOfRange: OutOfRange;
  blend: BlendState;
}

export interface Settings {
  unit: Unit;
  smooth: boolean;
  showHot: boolean;
  showCold: boolean;
  showLabels: boolean;
  showHistogram: boolean;
  stripPrivate: boolean;
  palette: string;
  invert: boolean;
  csvSemicolon: boolean;
  wandTol: number;
  /** Last used out-of-range colours, the starting point for newly opened images. */
  outOfRange: OutOfRange;
}

export interface Measure {
  stats: Stats;
  profile?: Profile;
  /** Outline path for magic-wand areas, view coordinates. */
  outline?: string;
  mask?: Uint8Array;
}

const KEY = 'sousvision:';

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(KEY + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(KEY + key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    // Storage full or blocked: the app still works, it just forgets.
  }
}

function defaultSettings(): Settings {
  let semicolon = false;
  try {
    semicolon = (1.5).toLocaleString().includes(',');
  } catch {
    /* ignore */
  }
  return { unit: 'C', smooth: true, showHot: true, showCold: true, showLabels: true, showHistogram: true, stripPrivate: true, palette: 'iron', invert: false, csvSemicolon: semicolon, wandTol: 1.5, outOfRange: { on: false, above: '#e8e8e8', below: '#3a3a3a' } };
}

let uid = 0;
export function newId(): string {
  return `${Date.now().toString(36)}${(uid++).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Stored state is merged over defaults field by field so that old or damaged entries cannot break loading. */
function reviveState(base: DocState, stored: unknown): DocState {
  if (!stored || typeof stored !== 'object') return base;
  const s = stored as Partial<DocState>;
  const out: DocState = { ...base };
  if (typeof s.palette === 'string') out.palette = s.palette;
  out.invert = !!s.invert;
  out.histEq = !!s.histEq;
  out.auto = s.auto !== false;
  out.lo = num(s.lo, base.lo);
  out.hi = num(s.hi, base.hi);
  out.emissivity = Math.min(1, Math.max(0.01, num(s.emissivity, base.emissivity)));
  out.reflectedK = num(s.reflectedK, base.reflectedK);
  if (s.transform && typeof s.transform === 'object') {
    const t = s.transform as Transform;
    const c = t.crop;
    out.transform = {
      rot: ([0, 1, 2, 3].includes(t.rot) ? t.rot : 0) as Transform['rot'],
      flipH: !!t.flipH,
      crop: c && [c.x, c.y, c.w, c.h].every((v) => typeof v === 'number' && Number.isFinite(v)) ? { x: c.x, y: c.y, w: c.w, h: c.h } : null,
    };
  }
  if (Array.isArray(s.annotations)) {
    out.annotations = s.annotations.filter((a) => {
      if (!a || typeof a !== 'object' || typeof a.id !== 'string' || typeof a.label !== 'string') return false;
      const nums = (keys: string[]) => keys.every((k) => Number.isFinite((a as unknown as Record<string, unknown>)[k] as number));
      switch (a.type) {
        case 'spot':
          return nums(['x', 'y']);
        case 'wand':
          return nums(['x', 'y', 'tol']);
        case 'line':
          return nums(['x1', 'y1', 'x2', 'y2']);
        case 'rect':
        case 'ellipse':
          return nums(['x0', 'y0', 'x1', 'y1']);
        case 'polygon':
          return Array.isArray(a.pts) && a.pts.length >= 3 && a.pts.length < 2000 && a.pts.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
        default:
          return false;
      }
    });
  }
  if (Array.isArray(s.deltas)) {
    const ids = new Set(out.annotations.map((a) => a.id));
    out.deltas = s.deltas.filter((d) => d && ids.has(d.a) && ids.has(d.b) && typeof d.id === 'string');
  }
  if (s.isotherm && typeof s.isotherm === 'object') {
    const i = s.isotherm;
    out.isotherm = {
      mode: ['off', 'above', 'below', 'between'].includes(i.mode) ? i.mode : 'off',
      t1: num(i.t1, base.isotherm.t1),
      t2: num(i.t2, base.isotherm.t2),
      color: /^#[0-9a-f]{6}$/i.test(i.color) ? i.color : base.isotherm.color,
      dimRest: !!i.dimRest,
    };
  }
  if (s.outOfRange && typeof s.outOfRange === 'object') {
    const o = s.outOfRange;
    const hex = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
    out.outOfRange = { on: !!o.on, above: hex(o.above, base.outOfRange.above), below: hex(o.below, base.outOfRange.below) };
  }
  if (s.blend && typeof s.blend === 'object') {
    const b = s.blend;
    out.blend = { on: !!b.on, opacity: Math.min(1, Math.max(0, num(b.opacity, 0.5))), dx: num(b.dx, 0), dy: num(b.dy, 0), scale: Math.min(2, Math.max(0.5, num(b.scale, 1))) };
  }
  return out;
}

export class Doc {
  readonly image: ThermalImage;
  /** Decoded visible-light photo, when the file has one. */
  photo = $state.raw<ImageBitmap | null>(null);
  s = $state<DocState>(null as unknown as DocState);
  selectedId = $state<string | null>(null);
  canUndo = $state(false);
  canRedo = $state(false);

  #undo: string[] = [];
  #redo: string[] = [];
  #current = '';
  #wandCache = new Map<string, { key: string; mask: Uint8Array; outline: string; k: Float32Array }>();

  constructor(image: ThermalImage, settings: Settings) {
    this.image = image;
    const k = signalToKelvin(image.signal, image.radiometry, image.radiometry.defaults);
    const r = range(k);
    const base: DocState = {
      v: 1,
      palette: settings.palette,
      invert: settings.invert,
      histEq: false,
      auto: true,
      lo: r.min,
      hi: r.max,
      emissivity: image.radiometry.defaults.emissivity,
      reflectedK: image.radiometry.defaults.reflectedK,
      transform: { ...IDENTITY },
      annotations: [],
      deltas: [],
      isotherm: { mode: 'off', t1: r.min + (r.max - r.min) * 0.8, t2: r.max, color: '#00e676', dimRest: false },
      outOfRange: { on: !!settings.outOfRange?.on, above: settings.outOfRange?.above ?? '#e8e8e8', below: settings.outOfRange?.below ?? '#3a3a3a' },
      blend: { on: false, opacity: 0.5, dx: 0, dy: 0, scale: 1 },
    };
    this.s = reviveState(base, load(`doc:${image.id}`));
    this.#current = JSON.stringify(this.s);
  }

  // ── Derived data ──────────────────────────────────────────────────────────────────────────

  /** Signal resampled into the current orientation / crop. */
  view = $derived.by(() => applyTransform(this.image.signal, this.image.width, this.image.height, $state.snapshot(this.s.transform) as Transform));

  get width(): number {
    return this.view.width;
  }
  get height(): number {
    return this.view.height;
  }

  /** Object temperatures in Kelvin with the image-wide emissivity settings. */
  kelvin = $derived.by(() => signalToKelvin(this.view.data, this.image.radiometry, { emissivity: this.s.emissivity, reflectedK: this.s.reflectedK }));

  dataRange = $derived.by(() => range(this.kelvin));

  lo = $derived.by(() => (this.s.auto ? this.dataRange.min : Math.min(this.s.lo, this.s.hi)));
  hi = $derived.by(() => {
    const hi = this.s.auto ? this.dataRange.max : Math.max(this.s.lo, this.s.hi);
    return hi > this.lo ? hi : this.lo + 0.01;
  });

  eq = $derived.by(() => (this.s.histEq ? buildEqualization(this.kelvin, this.lo, this.hi) : null));

  hot = $derived.by((): Point => ({ x: (this.dataRange.maxIndex % this.width) + 0.5, y: Math.floor(this.dataRange.maxIndex / this.width) + 0.5 }));
  cold = $derived.by((): Point => ({ x: (this.dataRange.minIndex % this.width) + 0.5, y: Math.floor(this.dataRange.minIndex / this.width) + 0.5 }));

  /** Statistics per annotation id. */
  measures = $derived.by(() => {
    const out = new Map<string, Measure>();
    const w = this.width;
    const h = this.height;
    const overrides = new Map<string, Float32Array>();
    const live = new Set<string>();
    for (const a of this.s.annotations) {
      let k = this.kelvin;
      if (this.image.radiometry.adjustable && (a.eps != null || a.reflK != null)) {
        const eps = a.eps ?? this.s.emissivity;
        const refl = a.reflK ?? this.s.reflectedK;
        const key = `${eps}|${refl}`;
        k = overrides.get(key) ?? signalToKelvin(this.view.data, this.image.radiometry, { emissivity: eps, reflectedK: refl });
        overrides.set(key, k);
      }
      const plain = $state.snapshot(a) as Annotation;
      const m: Measure = { stats: statsFor(plain, k, w, h) };
      if (plain.type === 'line') m.profile = lineProfile(plain, k, w, h);
      if (plain.type === 'wand') {
        live.add(plain.id);
        const key = `${Math.floor(plain.x)}|${Math.floor(plain.y)}|${plain.tol}`;
        let c = this.#wandCache.get(plain.id);
        if (!c || c.key !== key || c.k !== k) {
          const mask = magicWand(k, w, h, plain.x, plain.y, plain.tol);
          c = { key, mask, outline: maskOutline(mask, w, h), k };
          this.#wandCache.set(plain.id, c);
        }
        m.mask = c.mask;
        m.outline = c.outline;
      }
      out.set(a.id, m);
    }
    for (const id of this.#wandCache.keys()) if (!live.has(id)) this.#wandCache.delete(id);
    return out;
  });

  get selected(): Annotation | null {
    return this.s.annotations.find((a) => a.id === this.selectedId) ?? null;
  }

  statOf(id: string, key: StatKey): number {
    const m = this.measures.get(id);
    return m ? m.stats[key] : NaN;
  }

  deltaValue(d: Delta): number {
    return this.statOf(d.a, d.statA) - this.statOf(d.b, d.statB);
  }

  /** Number of distinct temperature levels the file can show inside the current range. */
  levelsInRange = $derived.by(() => (this.image.stepK ? Math.round((this.hi - this.lo) / this.image.stepK) : Infinity));

  // ── Painting ──────────────────────────────────────────────────────────────────────────────

  /** Colours the current view into a canvas at sensor resolution. */
  paint(canvas: HTMLCanvasElement | OffscreenCanvas, override?: { lo: number; hi: number; palette?: string; invert?: boolean }): void {
    const w = this.width;
    const h = this.height;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const img = ctx.createImageData(w, h);
    const lut = getLut(override?.palette ?? this.s.palette, override?.invert ?? this.s.invert).packed;
    renderKelvin(this.kelvin, new Uint32Array(img.data.buffer), {
      lut,
      lo: override?.lo ?? this.lo,
      hi: override?.hi ?? this.hi,
      eq: override ? null : this.eq,
      isotherm: override ? null : ($state.snapshot(this.s.isotherm) as Isotherm),
      outOfRange: override ? null : ($state.snapshot(this.s.outOfRange) as OutOfRange),
    });
    ctx.putImageData(img, 0, 0);
  }

  // ── History ───────────────────────────────────────────────────────────────────────────────

  /** Call after every completed user action. Records an undo step and remembers the state for the next visit. */
  commit(): void {
    const snap = JSON.stringify(this.s);
    if (snap === this.#current) return;
    this.#undo.push(this.#current);
    if (this.#undo.length > 200) this.#undo.shift();
    this.#redo = [];
    this.#current = snap;
    this.#sync();
  }

  #sync(): void {
    this.canUndo = this.#undo.length > 0;
    this.canRedo = this.#redo.length > 0;
    save(`doc:${this.image.id}`, this.#current);
  }

  undo(): void {
    this.revert();
    const prev = this.#undo.pop();
    if (prev === undefined) return;
    this.#redo.push(this.#current);
    this.#current = prev;
    this.s = JSON.parse(prev);
    this.#sync();
  }

  redo(): void {
    const next = this.#redo.pop();
    if (next === undefined) return;
    this.#undo.push(this.#current);
    this.#current = next;
    this.s = JSON.parse(next);
    this.#sync();
  }

  /** Drops uncommitted changes (e.g. an aborted drag). */
  revert(): void {
    if (JSON.stringify(this.s) !== this.#current) this.s = JSON.parse(this.#current);
  }

  // ── Editing ───────────────────────────────────────────────────────────────────────────────

  nextLabel(type: AnnotationType): string {
    const prefix = TYPE_PREFIX[type];
    let n = 0;
    for (const a of this.s.annotations) {
      const m = new RegExp(`^${prefix}(\\d+)$`).exec(a.label);
      if (m) n = Math.max(n, +m[1]);
    }
    return `${prefix}${n + 1}`;
  }

  add(a: Annotation, select = true): void {
    this.s.annotations.push(a);
    if (select) this.selectedId = a.id;
  }

  remove(id: string): void {
    this.s.annotations = this.s.annotations.filter((a) => a.id !== id);
    this.s.deltas = this.s.deltas.filter((d) => d.a !== id && d.b !== id);
    if (this.selectedId === id) this.selectedId = null;
    this.commit();
  }

  replace(a: Annotation): void {
    const i = this.s.annotations.findIndex((x) => x.id === a.id);
    if (i >= 0) this.s.annotations[i] = a;
  }

  clearAnnotations(): void {
    this.s.annotations = [];
    this.s.deltas = [];
    this.selectedId = null;
    this.commit();
  }

  setRange(lo: number, hi: number): void {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return;
    this.s.auto = false;
    this.s.lo = Math.min(lo, hi);
    this.s.hi = Math.max(lo, hi);
    if (this.s.hi - this.s.lo < 0.05) this.s.hi = this.s.lo + 0.05;
  }

  autoRange(): void {
    this.s.auto = true;
    this.s.lo = this.dataRange.min;
    this.s.hi = this.dataRange.max;
    this.commit();
  }

  fitRangeTo(id: string): void {
    const m = this.measures.get(id);
    if (!m || !(m.stats.n > 1)) return;
    this.setRange(m.stats.min, m.stats.max);
    this.commit();
  }

  #retransform(next: Transform): void {
    const prev = $state.snapshot(this.s.transform) as Transform;
    const { width: sw, height: sh } = this.image;
    this.s.annotations = this.s.annotations.map((a) => mapAnnotation($state.snapshot(a) as Annotation, (p) => srcToView(viewToSrc(p, sw, sh, prev), sw, sh, next)));
    this.s.transform = next;
    this.commit();
  }

  rotate(quarterTurnsCw: number): void {
    this.#retransform(rotate($state.snapshot(this.s.transform) as Transform, quarterTurnsCw));
  }
  flip(axis: 'h' | 'v'): void {
    const t = $state.snapshot(this.s.transform) as Transform;
    this.#retransform(axis === 'h' ? flipHorizontal(t) : flipVertical(t));
  }
  crop(viewRect: Rect): void {
    this.#retransform(cropView($state.snapshot(this.s.transform) as Transform, viewRect, this.image.width, this.image.height));
  }
  resetCrop(): void {
    this.#retransform({ ...($state.snapshot(this.s.transform) as Transform), crop: null });
  }
  resetTransform(): void {
    this.#retransform({ ...IDENTITY });
  }

  forget(): void {
    try {
      localStorage.removeItem(`${KEY}doc:${this.image.id}`);
    } catch {
      /* ignore */
    }
  }
}

export interface PendingPicture {
  name: string;
  bytes: Uint8Array;
  reason: string;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

export type Modal = null | 'export' | 'compare' | 'trend' | 'surface' | 'about' | 'imprint' | 'report';

class AppState {
  docs = $state<Doc[]>([]);
  active = $state(0);
  settings = $state<Settings>({ ...defaultSettings(), ...(load<Partial<Settings>>('settings') ?? {}) });
  tool = $state<Tool>('select');
  modal = $state<Modal>(null);
  /** Pictures without thermal data waiting for the user to describe their colour scale. */
  pending = $state<PendingPicture[]>([]);
  toasts = $state<Toast[]>([]);
  busy = $state(0);
  cursor = $state<{ x: number; y: number; k: number } | null>(null);
  dragOver = $state(false);

  get doc(): Doc | null {
    return this.docs[this.active] ?? null;
  }

  saveSettings(): void {
    save('settings', this.settings);
  }

  toast(text: string, kind: Toast['kind'] = 'info'): void {
    const id = ++uid;
    this.toasts.push({ id, text, kind });
    setTimeout(() => (this.toasts = this.toasts.filter((t) => t.id !== id)), kind === 'error' ? 8000 : 3500);
  }

  addImage(image: ThermalImage): Doc {
    const existing = this.docs.findIndex((d) => d.image.id === image.id);
    if (existing >= 0) {
      this.active = existing;
      return this.docs[existing];
    }
    const doc = new Doc(image, this.settings);
    this.docs.push(doc);
    this.active = this.docs.length - 1;
    if (image.visible && typeof createImageBitmap === 'function') {
      const blob = new Blob([image.visible.bytes as BlobPart], { type: image.visible.mime });
      createImageBitmap(blob).then(
        (bmp) => (doc.photo = bmp),
        () => undefined, // an undecodable photo only disables blending
      );
    }
    return doc;
  }

  async loadFiles(files: Iterable<File>): Promise<void> {
    const list = [...files];
    if (!list.length) return;
    this.busy++;
    const first = this.docs.length;
    let loaded = 0;
    try {
      for (const file of list) {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const res = parseThermalFile(bytes, file.name || 'pasted image');
          if (res.kind === 'thermal') {
            this.addImage(res.image);
            loaded++;
          } else if (res.kind === 'no-data') {
            this.pending.push({ name: file.name || 'pasted image', bytes, reason: res.reason });
          } else {
            this.toast(`${file.name}: ${res.reason}`, 'error');
          }
        } catch (e) {
          this.toast(`${file.name}: could not be read (${(e as Error)?.message ?? e})`, 'error');
        }
        // Let the UI breathe between large files.
        await new Promise((r) => setTimeout(r));
      }
    } finally {
      this.busy--;
    }
    if (loaded > 1 && this.docs.length > first) this.active = first;
  }

  async loadDemo(): Promise<void> {
    this.busy++;
    try {
      const response = await fetch(demoUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const res = parseThermalFile(new Uint8Array(await response.arrayBuffer()), 'FLUKE-20261127152327198.jpg');
      if (res.kind === 'thermal') this.addImage(res.image);
      else this.toast('The demo image could not be read', 'error');
    } catch (e) {
      this.toast(`The demo image could not be loaded (${(e as Error)?.message ?? e})`, 'error');
    } finally {
      this.busy--;
    }
  }

  /** Creates an estimated image from a plain picture. */
  addEstimated(p: PendingPicture, rgba: Uint8ClampedArray, width: number, height: number, palette: string, invert: boolean, loK: number, hiK: number): void {
    const kelvin = estimateFromColors(rgba, palette, invert, loK, hiK);
    const image: ThermalImage = {
      id: `${contentHash(p.bytes)}e${palette}${invert ? 'i' : ''}${Math.round(loK * 10)}_${Math.round(hiK * 10)}`,
      name: p.name,
      format: 'estimated',
      camera: 'Unknown (estimated from colours)',
      width,
      height,
      signal: kelvin,
      radiometry: fixedRadiometry('Temperatures estimated from the colours of this picture'),
      stepK: (hiK - loK) / 255,
      meta: [
        { label: 'Source', value: 'Colours of a picture without embedded thermal data' },
        { label: 'Assumed palette', value: `${palette}${invert ? ' (inverted)' : ''}` },
        { label: 'Assumed scale', value: `${(loK - 273.15).toFixed(1)} … ${(hiK - 273.15).toFixed(1)} °C` },
      ],
      estimated: true,
      warnings: [],
    };
    this.addImage(image);
  }

  close(index: number): void {
    const doc = this.docs[index];
    if (!doc) return;
    doc.photo?.close();
    this.docs.splice(index, 1);
    if (this.active >= this.docs.length) this.active = Math.max(0, this.docs.length - 1);
    else if (index < this.active) this.active--;
  }

  /** Batch: copy the active image's palette, range and display mode to every open image. */
  applyLookToAll(): void {
    const src = this.doc;
    if (!src) return;
    const { palette, invert, histEq } = src.s;
    const lo = src.lo;
    const hi = src.hi;
    const iso = $state.snapshot(src.s.isotherm) as Isotherm;
    const oor = $state.snapshot(src.s.outOfRange) as OutOfRange;
    for (const d of this.docs) {
      if (d === src) continue;
      d.s.palette = palette;
      d.s.invert = invert;
      d.s.histEq = histEq;
      d.s.auto = false;
      d.s.lo = lo;
      d.s.hi = hi;
      d.s.isotherm = { ...iso };
      d.s.outOfRange = { ...oor };
      d.commit();
    }
    if (src.s.auto) {
      src.s.auto = false;
      src.s.lo = lo;
      src.s.hi = hi;
      src.commit();
    }
    this.toast(`Palette and range applied to ${this.docs.length} images`);
  }
}

export const app = new AppState();
