// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SAMPLES = join(import.meta.dirname, '..', 'samples');

export function sample(name: string): Uint8Array | null {
  const p = join(SAMPLES, name);
  return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
}

export function sampleNames(prefix: string): string[] {
  if (!existsSync(SAMPLES)) return [];
  return readdirSync(SAMPLES)
    .filter((f) => f.startsWith(prefix) && /\.jpe?g$/i.test(f))
    .sort();
}

export const C = (k: number) => k - 273.15;

/** The demo image bundled with the app (a real Fluke TC01A file with its private fields blanked). */
export const DEMO_NAME = 'FLUKE-20261127152327198.jpg';
export function demoFile(): Uint8Array {
  return new Uint8Array(readFileSync(join(import.meta.dirname, '..', 'src', 'assets', 'demo', DEMO_NAME)));
}
