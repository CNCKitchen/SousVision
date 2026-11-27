// SPDX-License-Identifier: AGPL-3.0-or-later

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function baseName(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\w.()\- ]+/g, '_') || 'thermal';
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality));
}

/** CSV cell formatting with either "," + "." or ";" + "," conventions. */
export function csvJoin(rows: (string | number)[][], semicolon: boolean): string {
  const sep = semicolon ? ';' : ',';
  const cell = (v: string | number) => {
    if (typeof v === 'number') return semicolon ? String(v).replace('.', ',') : String(v);
    return /[",;\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return rows.map((r) => r.map(cell).join(sep)).join('\r\n') + '\r\n';
}
