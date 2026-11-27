// SPDX-License-Identifier: AGPL-3.0-or-later
// Dev helper: node scripts/dump-flir.ts <file>  — prints FFF structure; private values are masked.
import { readFileSync } from 'node:fs';
import { walkJpeg } from '../src/lib/parsers/jpeg.ts';
import { extractFff, readFffIndex, flirPlugin } from '../src/lib/parsers/flir.ts';
import { imageKelvin } from '../src/lib/core/radiometry.ts';
const b = new Uint8Array(readFileSync(process.argv[2]));
const j = walkJpeg(b);
console.log('jpeg', j.width, j.height, 'end', j.end, 'file', b.length);
const fff = extractFff(b, j)!;
const recs = readFffIndex(fff);
for (const r of recs) console.log('rec', r.type.toString(16), 'off', r.offset, 'len', r.length);
const hex = (u: Uint8Array) => [...u].map((x) => x.toString(16).padStart(2, '0')).join(' ');
for (const t of [0x2a, 0x21, 0x22]) {
  const r = recs.find((x) => x.type === t);
  if (r) console.log(t.toString(16), hex(fff.subarray(r.offset, r.offset + Math.min(r.length, 96))));
}
const img = flirPlugin.parse(b, 'x');
for (const m of img.meta) console.log(' ', m.label, '=', m.private ? '<private, present>' : m.value);
const k = imageKelvin(img);
let lo = 1e9, hi = -1e9, sl = 65535, sh = 0;
for (let i = 0; i < k.length; i++) { if (k[i] < lo) lo = k[i]; if (k[i] > hi) hi = k[i]; sl = Math.min(sl, img.signal[i]); sh = Math.max(sh, img.signal[i]); }
console.log('raw', sl, sh, 'C', (lo - 273.15).toFixed(2), (hi - 273.15).toFixed(2), 'step', img.stepK, 'warn', img.warnings);
const at = (x: number, y: number) => (k[y * img.width + x] - 273.15).toFixed(2);
console.log('golden', at(116, 121), at(178, 372), at(458, 234));
