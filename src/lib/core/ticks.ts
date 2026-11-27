// SPDX-License-Identifier: AGPL-3.0-or-later

/** "Nice" tick values (1-2-5 steps) covering [lo, hi] with about `target` ticks. */
export function niceTicks(lo: number, hi: number, target = 6): { values: number[]; step: number; digits: number } {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return { values: [lo], step: 1, digits: 1 };
  const raw = span / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const values: number[] = [];
  // Multiples of the step, cleaned of binary noise such as 0.6000000000000001.
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) values.push(k === 0 ? 0 : +(k * step).toPrecision(12));
  return { values, step, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
}
