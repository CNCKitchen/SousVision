// SPDX-License-Identifier: AGPL-3.0-or-later
import { LIMITS, ParseError, type ParserPlugin, type ThermalImage } from '../core/types.ts';
import { flirPlugin } from './flir.ts';
import { flukePlugin } from './fluke.ts';
import { infirayPlugin } from './infiray.ts';

/** Add new camera formats here; each plugin turns a file into the common ThermalImage model. */
export const plugins: ParserPlugin[] = [infirayPlugin, flukePlugin, flirPlugin];

export type ParseResult =
  | { kind: 'thermal'; image: ThermalImage }
  /** A readable picture without radiometric data: offer colour-based estimation. */
  | { kind: 'no-data'; reason: string }
  | { kind: 'error'; reason: string };

const IMAGE_MAGIC: [string, number[]][] = [
  ['jpeg', [0xff, 0xd8, 0xff]],
  ['png', [0x89, 0x50, 0x4e, 0x47]],
  ['webp', [0x52, 0x49, 0x46, 0x46]],
  ['gif', [0x47, 0x49, 0x46, 0x38]],
  ['bmp', [0x42, 0x4d]],
];

export function looksLikeImage(bytes: Uint8Array): boolean {
  return IMAGE_MAGIC.some(([, sig]) => sig.every((v, i) => bytes[i] === v));
}

export function parseThermalFile(bytes: Uint8Array, name: string): ParseResult {
  if (bytes.length > LIMITS.maxFileBytes) return { kind: 'error', reason: 'File is larger than 64 MB.' };
  if (bytes.length < 16) return { kind: 'error', reason: 'File is empty or too small.' };
  let failure: string | null = null;
  for (const plugin of plugins) {
    let hit = false;
    try {
      hit = plugin.detect(bytes);
      if (!hit) continue;
      return { kind: 'thermal', image: plugin.parse(bytes, name) };
    } catch (e) {
      // Malformed or unexpected data must never take the app down.
      const msg = e instanceof ParseError ? e.message : `Unexpected error (${(e as Error)?.message ?? e})`;
      if (hit) failure = `${plugin.label}: ${msg}`;
    }
  }
  if (looksLikeImage(bytes)) {
    return {
      kind: 'no-data',
      reason: failure
        ? `Embedded thermal data could not be read (${failure}).`
        : 'No embedded thermal data found. The file may have been re-encoded by a messenger or photo app, or comes from an unsupported camera.',
    };
  }
  return { kind: 'error', reason: failure ?? 'Not a supported image file.' };
}
