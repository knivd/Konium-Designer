// The faces PDFs are set in, packed into the build: Arimo (the metric twin of Arial) and Tinos (of Times New
// Roman), regular and bold, in the Latin, Latin Extended, Cyrillic and Greek parts the @fontsource packages
// carry them in (SIL Open Font License 1.1; their notices go with the build: tests/tools/notices.mjs).
// Shared by the app's build, the command-line tool's and the tests (vite.config.ts, vite.cli.config.ts).
//
// The packages hold each part as a WOFF file, which is a TrueType file with its tables compressed one by one.
// A PDF takes the TrueType file, so each is unwrapped here; the module virtual:pdffonts then gives every file
// gzipped, in base64 (src/formats/pdf/fonts.ts unpacks them when a PDF is first written).
import { readFileSync } from 'node:fs';
import { gzipSync, inflateSync } from 'node:zlib';

export const PDF_FONT_PACKAGES = ['@fontsource/arimo', '@fontsource/tinos'];
const PARTS = ['latin', 'latin-ext', 'cyrillic', 'greek'];
const FACES = { sans: ['arimo', 400], sansBold: ['arimo', 700], serif: ['tinos', 400], serifBold: ['tinos', 700] };

/** A WOFF file's TrueType file: the same tables, uncompressed, behind a TrueType directory. */
export function woffToTtf(woff) {
  const v = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (v.getUint32(0) !== 0x774f4646) throw new Error('not a WOFF file');
  const flavor = v.getUint32(4), n = v.getUint16(12);
  if (flavor !== 0x00010000) throw new Error('the WOFF file does not hold TrueType outlines');
  const tables = [];
  for (let i = 0; i < n; i++) {
    const at = 44 + i * 20, offset = v.getUint32(at + 4), comp = v.getUint32(at + 8), orig = v.getUint32(at + 12);
    const raw = woff.subarray(offset, offset + comp);
    const data = comp < orig ? inflateSync(raw) : raw;
    if (data.length !== orig) throw new Error('a table of the WOFF file does not unpack to its length');
    tables.push({ tag: v.getUint32(at), checksum: v.getUint32(at + 16), data });
  }
  const pad = (len) => (len + 3) & ~3;
  const out = new Uint8Array(12 + n * 16 + tables.reduce((s, t) => s + pad(t.data.length), 0));
  const o = new DataView(out.buffer);
  const pow = 2 ** Math.floor(Math.log2(n));
  o.setUint32(0, flavor); o.setUint16(4, n); o.setUint16(6, pow * 16); o.setUint16(8, Math.log2(pow)); o.setUint16(10, n * 16 - pow * 16);
  let at = 12 + n * 16;
  tables.forEach((t, i) => {
    const d = 12 + i * 16;
    o.setUint32(d, t.tag); o.setUint32(d + 4, t.checksum); o.setUint32(d + 8, at); o.setUint32(d + 12, t.data.length);
    out.set(t.data, at);
    at += pad(t.data.length);
  });
  return out;
}

export function pdfFontsPlugin(root) {
  return {
    name: 'konium-pdffonts',
    resolveId(id) { return id === 'virtual:pdffonts' ? '\0virtual:pdffonts' : null; },
    load(id) {
      if (id !== '\0virtual:pdffonts') return null;
      const pack = (family, weight, part) => gzipSync(woffToTtf(readFileSync(new URL(`./node_modules/@fontsource/${family}/files/${family}-${part}-${weight}-normal.woff`, root))), { level: 9 }).toString('base64');
      const faces = Object.fromEntries(Object.entries(FACES).map(([k, [family, weight]]) => [k, PARTS.map((part) => pack(family, weight, part))]));
      return `export const faces = ${JSON.stringify(faces)};\n`;
    },
  };
}
