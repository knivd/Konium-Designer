/** A picture file's pixels where there is no window to ask (the command-line tool): PNG by this program's own reader, JPEG by pdf.js, in a PDF of one page made for it. */
import { readPng } from '../formats/pdf/svgPdf';
import { openDrawnPdf } from './pdf';
import type { Picture } from './trace';

/** The size that a JPEG says it has, and how many colours. */
function jpegSize(b: Uint8Array): { width: number; height: number; colours: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null; for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]!; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: b[i + 5]! * 256 + b[i + 6]!, width: b[i + 7]! * 256 + b[i + 8]!, colours: b[i + 9]! }; if (m === 0xff) { i++; continue; } if (m === 1 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue; } i += 2 + b[i + 2]! * 256 + b[i + 3]!; } return null;
}
/** A PDF of one page that is the JPEG, a point to the pixel. */
function around(b: Uint8Array, s: { width: number; height: number; colours: number }): Uint8Array {
  const text = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0)), draw = `${s.width} 0 0 ${s.height} 0 0 cm /I Do`, out: Uint8Array[] = [], at: number[] = []; let n = 0; const put = (p: Uint8Array) => { out.push(p); n += p.length; }, obj = (t: string) => { at.push(n); put(text(`${at.length} 0 obj\n${t}`)); };
  put(text('%PDF-1.4\n')); obj('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'); obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'); obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${s.width} ${s.height}] /Resources << /XObject << /I 5 0 R >> >> /Contents 4 0 R >>\nendobj\n`); obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
  obj(`<< /Type /XObject /Subtype /Image /Width ${s.width} /Height ${s.height} /ColorSpace /${s.colours === 1 ? 'DeviceGray' : s.colours === 4 ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${b.length} >>\nstream\n`); put(b); put(text('\nendstream\nendobj\n'));
  const x = n; put(text(`xref\n0 6\n0000000000 65535 f \n${at.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`)); const all = new Uint8Array(n); let k = 0; for (const p of out) { all.set(p, k); k += p.length; } return all;
}

export async function pixelsOf(bytes: Uint8Array, name: string): Promise<Picture> {
  const p = readPng(bytes), rgb = p?.rgb; if (p && rgb) { const n = p.width * p.height, per = rgb.length >= n * 3 ? 3 : 1, data = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { const a = p.alpha ? p.alpha[i]! / 255 : 1; for (let c = 0; c < 3; c++) data[i * 3 + c] = Math.round(rgb[i * per + (per === 3 ? c : 0)]! * a + 255 * (1 - a)); } return { width: p.width, height: p.height, data, step: 3 }; }
  const s = jpegSize(bytes); if (s && s.width > 0 && s.height > 0) { const d = await openDrawnPdf(around(bytes, s), name), got = await d.picture(1); d.close(); if (got) return got; }
  throw new Error(`${name}: from here a picture is read from a PNG or a JPEG file`);
}
