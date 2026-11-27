// SPDX-License-Identifier: AGPL-3.0-or-later
import { ParseError } from './types.ts';

/** Bounds-checked little/big-endian reader over a Uint8Array. */
export class Reader {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  le: boolean;

  constructor(bytes: Uint8Array, littleEndian = true) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.le = littleEndian;
  }

  get length(): number {
    return this.bytes.length;
  }

  private need(off: number, n: number): void {
    if (!Number.isInteger(off) || off < 0 || off + n > this.bytes.length) {
      throw new ParseError(`Read of ${n} bytes at ${off} is outside the data (${this.bytes.length} bytes)`);
    }
  }

  u8(off: number): number {
    this.need(off, 1);
    return this.bytes[off];
  }
  u16(off: number): number {
    this.need(off, 2);
    return this.view.getUint16(off, this.le);
  }
  i16(off: number): number {
    this.need(off, 2);
    return this.view.getInt16(off, this.le);
  }
  u32(off: number): number {
    this.need(off, 4);
    return this.view.getUint32(off, this.le);
  }
  i32(off: number): number {
    this.need(off, 4);
    return this.view.getInt32(off, this.le);
  }
  f32(off: number): number {
    this.need(off, 4);
    return this.view.getFloat32(off, this.le);
  }
  slice(off: number, len: number): Uint8Array {
    this.need(off, len);
    return this.bytes.subarray(off, off + len);
  }
  /** NUL-terminated / padded ASCII string, non-printable bytes dropped. */
  str(off: number, len: number): string {
    this.need(off, len);
    let s = '';
    for (let i = 0; i < len; i++) {
      const c = this.bytes[off + i];
      if (c === 0) break;
      if (c >= 0x20 && c < 0x7f) s += String.fromCharCode(c);
    }
    return s.trim();
  }
}

export function startsWith(bytes: Uint8Array, sig: ArrayLike<number>, at = 0): boolean {
  if (at + sig.length > bytes.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[at + i] !== sig[i]) return false;
  return true;
}

/** Fast non-cryptographic content hash (two FNV-1a passes), hex. Only used as a storage key. */
export function contentHash(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 0x01000193);
    b = Math.imul(b ^ bytes[bytes.length - 1 - i], 0x85ebca6b) + 0x1b873593;
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return hex(a) + hex(b) + bytes.length.toString(16);
}
