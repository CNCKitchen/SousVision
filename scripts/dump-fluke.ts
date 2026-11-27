// SPDX-License-Identifier: AGPL-3.0-or-later
// Dev helper: node scripts/dump-fluke.ts <file>  — prints trailer structure without private values.
import { readFileSync } from 'node:fs';
import { walkJpeg } from '../src/lib/parsers/jpeg.ts';
const b = new Uint8Array(readFileSync(process.argv[2]));
const j = walkJpeg(b);
console.log('jpeg', j.width, j.height, 'end', j.end, 'file', b.length, 'markers', [...new Set(j.segments.map((s) => s.marker.toString(16)))].join(','));
const dv = new DataView(b.buffer, b.byteOffset);
const ver = dv.getUint32(j.end, true), len1 = dv.getUint32(j.end + 4, true);
console.log('ver', ver, 'len1', len1);
const obj = JSON.parse(new TextDecoder().decode(b.subarray(j.end + 8, j.end + 8 + len1)));
for (const [k, v] of Object.entries(obj)) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  const priv = k === 'sn' || k === 'province';
  console.log(' ', k, typeof v, 'len', s.length, priv ? '<redacted>' : s.slice(0, 110));
}
let p = j.end + 8 + len1;
const len2 = dv.getUint32(p, true);
console.log('len2', len2, new TextDecoder().decode(b.subarray(p + 4, p + 4 + Math.min(len2, 200))));
p += 4 + len2;
const f = b.subarray(p);
console.log('footer len', f.length);
for (let i = 0; i < f.length; i += 16) {
  const row = [...f.subarray(i, i + 16)];
  console.log(i.toString().padStart(3), row.map((x) => x.toString(16).padStart(2, '0')).join(' '), row.map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join(''));
}
