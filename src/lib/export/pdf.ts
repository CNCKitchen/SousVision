// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A deliberately small PDF 1.4 writer: A4 pages, the two standard Helvetica faces, JPEG images,
// lines. Enough for a measurement report without pulling in a PDF library.

const WIDTHS: number[] = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778,
  722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

// Characters outside Latin-1 that the report uses, mapped to WinAnsi codes or plain replacements.
const MAP: Record<string, string> = { '–': '\x96', '—': '\x97', '…': '\x85', '−': '-', '×': '\xd7', '°': '\xb0', '±': '\xb1', 'ε': 'e', 'Δ': 'd', '⌀': 'avg ', '↑': 'max ', '↓': 'min ', '≈': '~', '·': '\xb7', '’': "'", '“': '"', '”': '"', 'τ': 't' };

export function toWinAnsi(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (MAP[ch] !== undefined) out += MAP[ch];
    else if ((c >= 32 && c < 127) || (c >= 160 && c < 256)) out += ch;
    else out += '?';
  }
  return out;
}

export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of toWinAnsi(s)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c < 127 ? WIDTHS[c - 32] : 556;
  }
  return (w / 1000) * size * (bold ? 1.06 : 1);
}

interface PdfImage {
  name: string;
  jpeg: Uint8Array;
  width: number;
  height: number;
}

export class Pdf {
  static readonly W = 595.28;
  static readonly H = 841.89;
  #pages: string[] = [];
  #cur = '';
  #images: PdfImage[] = [];

  constructor() {
    this.addPage();
  }

  addPage(): void {
    if (this.#cur) this.#pages.push(this.#cur);
    this.#cur = ' ';
  }

  /** Coordinates are in points from the top-left corner. */
  text(s: string, x: number, y: number, size = 10, opts: { bold?: boolean; align?: 'left' | 'right'; gray?: number } = {}): void {
    const str = toWinAnsi(s);
    const esc = str.replace(/[\\()]/g, '\\$&');
    const tx = opts.align === 'right' ? x - textWidth(s, size, opts.bold) : x;
    const g = opts.gray ?? 0;
    this.#cur += `BT ${g.toFixed(2)} g /${opts.bold ? 'F2' : 'F1'} ${size} Tf ${tx.toFixed(2)} ${(Pdf.H - y).toFixed(2)} Td (${esc}) Tj ET\n`;
  }

  line(x1: number, y1: number, x2: number, y2: number, gray = 0.75, width = 0.5): void {
    this.#cur += `${gray.toFixed(2)} G ${width} w ${x1.toFixed(2)} ${(Pdf.H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(Pdf.H - y2).toFixed(2)} l S\n`;
  }

  image(jpeg: Uint8Array, pxW: number, pxH: number, x: number, y: number, w: number, h: number): void {
    const name = `Im${this.#images.length + 1}`;
    this.#images.push({ name, jpeg, width: pxW, height: pxH });
    this.#cur += `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(Pdf.H - y - h).toFixed(2)} cm /${name} Do Q\n`;
  }

  /** Greedy word wrap; returns the lines. */
  wrap(s: string, size: number, maxW: number): string[] {
    const lines: string[] = [];
    let cur = '';
    for (const word of s.split(/\s+/)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && textWidth(next, size) > maxW) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  build(info: { title: string }): Uint8Array {
    const pages = [...this.#pages, this.#cur];
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let pos = 0;
    const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
    const push = (b: Uint8Array) => {
      chunks.push(b);
      pos += b.length;
    };
    const obj = (n: number, body: string, stream?: Uint8Array) => {
      offsets[n] = pos;
      push(latin(`${n} 0 obj\n${body}\n`));
      if (stream) {
        push(latin('stream\n'));
        push(stream);
        push(latin('\nendstream\n'));
      }
      push(latin('endobj\n'));
    };
    // Object numbers: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then images, then page + content pairs.
    const imgBase = 6;
    const pageBase = imgBase + this.#images.length;
    push(latin('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    obj(5, `<< /Title (${toWinAnsi(info.title).replace(/[\\()]/g, '\\$&')}) /Producer (ThermalCheck) >>`);
    this.#images.forEach((im, i) => {
      obj(imgBase + i, `<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>`, im.jpeg);
    });
    const xobjects = this.#images.map((im, i) => `/${im.name} ${imgBase + i} 0 R`).join(' ');
    pages.forEach((content, i) => {
      const data = latin(content);
      obj(pageBase + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${Pdf.W} ${Pdf.H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xobjects} >> >> /Contents ${pageBase + i * 2 + 1} 0 R >>`);
      obj(pageBase + i * 2 + 1, `<< /Length ${data.length} >>`, data);
    });
    const count = pageBase + pages.length * 2;
    const xref = pos;
    let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
    push(latin(`${table}trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    const out = new Uint8Array(pos);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}
