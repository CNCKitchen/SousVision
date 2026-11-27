// SPDX-License-Identifier: AGPL-3.0-or-later
// Fails when a dependency that ends up in the shipped app is not under a permissive licence.
// Usage: node scripts/check-licenses.mjs [--all]   (--all also checks build-time dependencies)
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const allowed = /^(MIT|ISC|0BSD|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|BlueOak-1\.0\.0|CC0-1\.0|Unlicense|Python-2\.0|CC-BY-4\.0)$/;
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const lock = read(join(root, 'package-lock.json'));
const all = process.argv.includes('--all');
// Build tools that never reach the browser and whose licence is still AGPL-compatible.
// lightningcss (MPL-2.0) is pulled in by Vite for CSS minification.
const buildOnlyExceptions = /^lightningcss(-|$)/;

let bad = 0;
const rows = [];
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path || (!all && meta.dev)) continue;
  const pj = join(root, path, 'package.json');
  if (!existsSync(pj)) continue; // optional platform packages that are not installed
  const pkg = read(pj);
  const licence = typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? 'UNKNOWN');
  // "(MIT OR Apache-2.0)" style expressions pass when every alternative or part is allowed.
  const parts = licence.replace(/[()]/g, '').split(/\s+(?:OR|AND)\s+/);
  const exception = meta.dev && buildOnlyExceptions.test(pkg.name);
  const ok = exception || parts.every((p) => allowed.test(p));
  if (!ok) bad++;
  rows.push(`${exception ? 'note' : ok ? 'ok  ' : 'FAIL'} ${pkg.name}@${pkg.version}  ${licence}${exception ? '  (build-time only, not shipped)' : ''}`);
}
console.log(rows.filter((r) => !all || !r.startsWith('ok')).join('\n'));
console.log(`${rows.length} ${all ? 'packages (runtime and build-time)' : 'runtime packages'} checked, ${bad} not permissive`);
process.exit(bad ? 1 : 0);
