// SPDX-License-Identifier: AGPL-3.0-or-later
// ThermalCheck — Copyright (C) 2026 Stefan Hermann and contributors

/** Parameters the user may change after capture. */
export interface RadParams {
  /** Emissivity of the measured surface, 0 < ε ≤ 1. */
  emissivity: number;
  /** Reflected apparent temperature in Kelvin. */
  reflectedK: number;
}

/**
 * Maps a camera-native signal sample to an object temperature.
 * Each file format supplies its own model.
 */
export interface Radiometry {
  /** False when ε / reflected temperature cannot be re-applied (estimated images). */
  adjustable: boolean;
  /** Values stored in the file. */
  defaults: RadParams;
  /** Short human-readable description of the model. */
  description: string;
  toKelvin(signal: number, p: RadParams): number;
}

export interface MetaEntry {
  label: string;
  value: string;
  /** Personal data (serial number, location …) that is stripped from exports by default. */
  private?: boolean;
}

export interface VisibleImage {
  /** Encoded image bytes (JPEG). */
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
  /** Field-of-view ratio visible : thermal ("Real2IR"). */
  scale: number;
  /** Offset of the thermal centre in visible-image pixels. */
  offsetX: number;
  offsetY: number;
}

/** The one internal model every parser plugin produces. */
export interface ThermalImage {
  /** Content hash, used as the key for remembered annotations. */
  id: string;
  name: string;
  /** Parser plugin id. */
  format: string;
  camera: string;
  width: number;
  height: number;
  /** Camera-native per-pixel signal, row-major. Uint16 for raw counts, Float32 when already Kelvin. */
  signal: Uint16Array | Float32Array;
  radiometry: Radiometry;
  /** Native detector resolution when it differs from the stored array. */
  sensor?: { width: number; height: number };
  /** Smallest temperature step the file can represent, in Kelvin (approximate). */
  stepK?: number;
  /** Range the camera is calibrated for, when the file states it. */
  calibratedRange?: { minK: number; maxK: number };
  /** Local capture time, ISO-like "YYYY-MM-DD HH:MM:SS". */
  capturedAt?: string;
  meta: MetaEntry[];
  visible?: VisibleImage;
  /** True when temperatures were guessed from colours instead of read from radiometric data. */
  estimated: boolean;
  warnings: string[];
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ParserPlugin {
  id: string;
  label: string;
  /** Cheap check on the raw bytes. */
  detect(bytes: Uint8Array): boolean;
  /** Full parse; throws ParseError on malformed input. */
  parse(bytes: Uint8Array, name: string): ThermalImage;
}

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}

/** Hard limits for untrusted input. */
export const LIMITS = {
  maxFileBytes: 64 * 1024 * 1024,
  maxPixels: 4096 * 4096,
  maxDimension: 8192,
};
