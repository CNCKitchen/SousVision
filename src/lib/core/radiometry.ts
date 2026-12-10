// SPDX-License-Identifier: AGPL-3.0-or-later
import type { RadParams, Radiometry, ThermalImage } from './types.ts';

export const C2K = 273.15;

function clampEps(e: number): number {
  return Number.isFinite(e) ? Math.min(1, Math.max(0.01, e)) : 1;
}

/**
 * Fluke TC01A (iSee app). The file stores apparent (blackbody) temperature as raw/64 Kelvin.
 * Grey-body correction with the Stefan–Boltzmann T⁴ law reproduces the values the app shows.
 */
export function flukeRadiometry(defaults: RadParams): Radiometry {
  return {
    adjustable: true,
    defaults,
    description: 'Apparent temperature (raw / 64 K), corrected with T⁴ grey-body model',
    toKelvin(signal, p) {
      const t = signal / 64;
      const e = clampEps(p.emissivity);
      const t4 = (t ** 4 - (1 - e) * p.reflectedK ** 4) / e;
      return t4 > 0 ? Math.sqrt(Math.sqrt(t4)) : 0;
    },
  };
}

export interface FlirCalibration {
  R1: number;
  R2: number;
  B: number;
  F: number;
  O: number;
  /** IR window temperature (K) and transmission. */
  windowK: number;
  windowTau: number;
  /** Atmosphere: temperature (K), relative humidity 0–1, object distance (m), and the five constants. */
  atmK: number;
  humidity: number;
  distance: number;
  alpha1: number;
  alpha2: number;
  beta1: number;
  beta2: number;
  X: number;
}

/** Atmospheric transmission over `distance` metres (standard FLIR model). */
export function atmosphericTau(c: FlirCalibration): number {
  const d = c.distance;
  if (!(d > 0) || !Number.isFinite(d)) return 1;
  const tC = c.atmK - C2K;
  const h2o = c.humidity * Math.exp(1.5587 + 0.06939 * tC - 0.00027816 * tC * tC + 0.00000068455 * tC * tC * tC);
  const sd = Math.sqrt(d);
  const sh = Math.sqrt(Math.max(0, h2o));
  const tau = c.X * Math.exp(-sd * (c.alpha1 + c.beta1 * sh)) + (1 - c.X) * Math.exp(-sd * (c.alpha2 + c.beta2 * sh));
  return Number.isFinite(tau) && tau > 0.3 && tau <= 1 ? tau : 1;
}

/**
 * FLIR radiometric JPEG. Raw counts are linear in radiance; Planck constants from the file
 * convert between counts and temperature. Reflection, atmosphere and the external IR window
 * are removed before inverting.
 */
export function flirRadiometry(c: FlirCalibration, defaults: RadParams): Radiometry {
  const planck = (tK: number) => c.R1 / (c.R2 * (Math.exp(c.B / tK) - c.F)) - c.O;
  const tauA = atmosphericTau(c);
  const tauW = c.windowTau > 0.05 && c.windowTau <= 1 ? c.windowTau : 1;
  const sAtm = planck(c.atmK);
  const sWin = planck(c.windowK);
  return {
    adjustable: true,
    defaults,
    description: 'Planck model with reflection, atmosphere and IR-window compensation',
    toKelvin(signal, p) {
      const e = clampEps(p.emissivity);
      const obj =
        signal / e / tauA / tauW -
        ((1 - e) / e) * planck(p.reflectedK) -
        ((1 - tauA) / (e * tauA)) * sAtm -
        ((1 - tauW) / (e * tauA * tauW)) * sWin;
      const arg = c.R1 / (c.R2 * (obj + c.O)) + c.F;
      if (!(arg > 1)) return 0;
      const t = c.B / Math.log(arg);
      return Number.isFinite(t) && t > 0 ? t : 0;
    },
  };
}

/**
 * Temperatures that are already final: estimated from colours, computed images, or cameras that
 * store a finished temperature matrix (infiRay) instead of a signal this app can convert.
 */
export function fixedRadiometry(description = 'Fixed values, no radiometric model', defaults?: RadParams): Radiometry {
  return {
    adjustable: false,
    defaults: defaults ?? { emissivity: 1, reflectedK: 293.15 },
    description,
    toKelvin: (s) => s,
  };
}

/** Converts a whole signal array. Uint16 inputs go through a lookup table. */
export function signalToKelvin(signal: Uint16Array | Float32Array, rad: Radiometry, p: RadParams): Float32Array {
  const out = new Float32Array(signal.length);
  if (signal instanceof Uint16Array) {
    const lut = new Float32Array(65536).fill(-1);
    for (let i = 0; i < signal.length; i++) {
      const s = signal[i];
      let v = lut[s];
      if (v < 0) v = lut[s] = rad.toKelvin(s, p);
      out[i] = v;
    }
  } else {
    for (let i = 0; i < signal.length; i++) out[i] = rad.toKelvin(signal[i], p);
  }
  return out;
}

export function imageKelvin(img: ThermalImage, p?: RadParams): Float32Array {
  return signalToKelvin(img.signal, img.radiometry, p ?? img.radiometry.defaults);
}
