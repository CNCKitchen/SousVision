// SPDX-License-Identifier: AGPL-3.0-or-later
export type Unit = 'C' | 'F' | 'K';

export const UNIT_LABEL: Record<Unit, string> = { C: '°C', F: '°F', K: 'K' };

export function kToUnit(k: number, u: Unit): number {
  return u === 'C' ? k - 273.15 : u === 'F' ? (k - 273.15) * 1.8 + 32 : k;
}

export function unitToK(v: number, u: Unit): number {
  return u === 'C' ? v + 273.15 : u === 'F' ? (v - 32) / 1.8 + 273.15 : v;
}

/** Temperature differences scale but do not shift. */
export function deltaToUnit(dk: number, u: Unit): number {
  return u === 'F' ? dk * 1.8 : dk;
}

export function unitToDelta(v: number, u: Unit): number {
  return u === 'F' ? v / 1.8 : v;
}

export function fmtNum(k: number, u: Unit, digits = 1): string {
  if (!Number.isFinite(k)) return '–';
  const v = kToUnit(k, u);
  const s = v.toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

export function fmtTemp(k: number, u: Unit, digits = 1): string {
  return Number.isFinite(k) ? `${fmtNum(k, u, digits)} ${UNIT_LABEL[u]}` : '–';
}

export function fmtDelta(dk: number, u: Unit, digits = 1): string {
  if (!Number.isFinite(dk)) return '–';
  const v = deltaToUnit(dk, u);
  const label = u === 'C' ? 'K' : UNIT_LABEL[u];
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)} ${label}`;
}

/** Parses user input such as "36,5" or "36.5 °C" in the given unit; returns Kelvin or null. */
export function parseTemp(text: string, u: Unit): number | null {
  const m = /-?\d+(?:[.,]\d+)?/.exec(text.replace('−', '-'));
  if (!m) return null;
  const v = Number(m[0].replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  const k = unitToK(v, u);
  return k >= 0 && k < 5000 ? k : null;
}
