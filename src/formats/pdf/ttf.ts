/**
 * A TrueType font read for putting into a PDF: which glyph a character is, how wide each glyph
 * is, and the few figures a PDF's font descriptor asks for. The font's own bytes go into the PDF
 * whole (pdfDoc.ts); nothing of its outlines is read here.
 */
export interface TtfFont {
  bytes: Uint8Array;
  unitsPerEm: number;
  /** In font units: the line's height above and below the baseline (descent is negative), the capitals' height, the box of all glyphs. */
  ascent: number; descent: number; capHeight: number; bbox: [number, number, number, number];
  italicAngle: number;
  numGlyphs: number;
  /** The glyph of a character (0: the font has none). */
  glyph(codePoint: number): number;
  /** A glyph's advance width, in font units. */
  advance(glyph: number): number;
}

export function readTtf(bytes: Uint8Array): TtfFont {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  const n = v.getUint16(4);
  for (let i = 0; i < n; i++) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!), v.getUint32(at + 8));
  }
  const need = (tag: string): number => { const o = tables.get(tag); if (o === undefined) throw new Error(`The font has no ${tag} table`); return o; };
  const head = need('head'), hhea = need('hhea'), maxp = need('maxp'), hmtx = need('hmtx'), cmap = need('cmap');
  const unitsPerEm = v.getUint16(head + 18);
  const bbox: [number, number, number, number] = [v.getInt16(head + 36), v.getInt16(head + 38), v.getInt16(head + 40), v.getInt16(head + 42)];
  const ascent = v.getInt16(hhea + 4), descent = v.getInt16(hhea + 6), metrics = v.getUint16(hhea + 34);
  const numGlyphs = v.getUint16(maxp + 4);
  const os2 = tables.get('OS/2'), post = tables.get('post');
  const capHeight = os2 !== undefined && v.getUint16(os2) >= 2 ? v.getInt16(os2 + 88) : Math.round(unitsPerEm * 0.7);
  const italicAngle = post !== undefined ? v.getInt32(post + 4) / 65536 : 0;

  // The character map: Unicode with every plane if the font has it, else the basic plane
  let best = -1, format = 0;
  for (let i = 0, count = v.getUint16(cmap + 2); i < count; i++) {
    const platform = v.getUint16(cmap + 4 + i * 8), encoding = v.getUint16(cmap + 6 + i * 8), at = cmap + v.getUint32(cmap + 8 + i * 8);
    const fmt = v.getUint16(at);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode && (fmt === 12 || fmt === 4) && fmt >= format) { best = at; format = fmt; }
  }
  if (best < 0) throw new Error('The font has no Unicode character map');
  const map = new Map<number, number>();
  if (format === 12) {
    for (let g = 0, groups = v.getUint32(best + 12); g < groups; g++) {
      const at = best + 16 + g * 12, first = v.getUint32(at), last = v.getUint32(at + 4), gid = v.getUint32(at + 8);
      for (let c = first; c <= last && c - first < 70000; c++) map.set(c, gid + (c - first));
    }
  } else {
    const segs = v.getUint16(best + 6) / 2, ends = best + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      const end = v.getUint16(ends + s * 2), start = v.getUint16(starts + s * 2), delta = v.getUint16(deltas + s * 2), range = v.getUint16(ranges + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let gid: number;
        if (!range) gid = (c + delta) & 0xffff;
        else { const g = v.getUint16(ranges + s * 2 + range + (c - start) * 2); gid = g ? (g + delta) & 0xffff : 0; }
        if (gid) map.set(c, gid);
      }
    }
  }
  const advance = (g: number): number => v.getUint16(hmtx + Math.min(g, metrics - 1) * 4);
  return { bytes, unitsPerEm, ascent, descent, capHeight, bbox, italicAngle, numGlyphs, glyph: (c) => map.get(c) ?? 0, advance };
}
