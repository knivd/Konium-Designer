/**
 * A TrueType font read: for putting into a PDF (which glyph a character is, how wide each glyph
 * is, and the few figures a PDF's font descriptor asks for; the font's own bytes go into the PDF
 * whole, pdfDoc.ts), and for plotting a board's TrueType texts (each glyph's outline,
 * model/textShapes.ts).
 */
/** A contour as the font has it: points on the curve and quadratic control points between them, closed. */
export type TtfContour = { x: number; y: number; on: boolean }[];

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
  /** Windows' line above and below the baseline (both positive): its cell, which a board's text height is. */
  winAscent: number; winDescent: number;
  /** A glyph's contours, its parts put together (none: a space, or a font without TrueType outlines). */
  contours(glyph: number): TtfContour[];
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
  const winAscent = os2 !== undefined ? v.getUint16(os2 + 74) : ascent, winDescent = os2 !== undefined ? v.getUint16(os2 + 76) : -descent;

  const glyf = tables.get('glyf'), loca = tables.get('loca'), long = v.getInt16(head + 50) !== 0;
  const contours = (g: number, deep = 0): TtfContour[] => {
    if (glyf === undefined || loca === undefined || g < 0 || g >= numGlyphs || deep > 8) return [];
    const from = long ? v.getUint32(loca + g * 4) : v.getUint16(loca + g * 2) * 2, to = long ? v.getUint32(loca + g * 4 + 4) : v.getUint16(loca + g * 2 + 2) * 2;
    if (to <= from || glyf + from + 10 > v.byteLength) return [];
    const at = glyf + from, count = v.getInt16(at);
    let o = at + 10;
    if (count < 0) {
      // Made of other glyphs, each moved and perhaps scaled
      const out: TtfContour[] = [];
      for (let more = true; more;) {
        const flags = v.getUint16(o), part = v.getUint16(o + 2); o += 4;
        const words = (flags & 1) !== 0, dx = words ? v.getInt16(o) : v.getInt8(o), dy = words ? v.getInt16(o + 2) : v.getInt8(o + 1); o += words ? 4 : 2;
        const f = () => { const x = v.getInt16(o) / 16384; o += 2; return x; };
        let a = 1, b = 0, c = 0, d = 1;
        if (flags & 8) a = d = f(); else if (flags & 0x40) { a = f(); d = f(); } else if (flags & 0x80) { a = f(); b = f(); c = f(); d = f(); }
        // (a part hung on a point of the one before, bit 1 clear, is in no font met: taken as not moved)
        const mx = flags & 2 ? dx : 0, my = flags & 2 ? dy : 0;
        for (const k of contours(part, deep + 1)) out.push(k.map((p) => ({ x: a * p.x + c * p.y + mx, y: b * p.x + d * p.y + my, on: p.on })));
        more = (flags & 0x20) !== 0;
      }
      return out;
    }
    const ends: number[] = [];
    for (let i = 0; i < count; i++, o += 2) ends.push(v.getUint16(o));
    o += 2 + v.getUint16(o);
    const points = (ends.at(-1) ?? -1) + 1, flags: number[] = [];
    while (flags.length < points) { const f = v.getUint8(o++); flags.push(f); if (f & 8) for (let r = v.getUint8(o++); r > 0; r--) flags.push(f); }
    const axis = (short: number, same: number): number[] => {
      let at2 = 0;
      return flags.slice(0, points).map((f) => { if (f & short) { const d = v.getUint8(o++); at2 += f & same ? d : -d; } else if (!(f & same)) { at2 += v.getInt16(o); o += 2; } return at2; });
    };
    const xs = axis(2, 16), ys = axis(4, 32);
    let k = 0;
    return ends.map((e) => { const c: TtfContour = []; for (; k <= e; k++) c.push({ x: xs[k]!, y: ys[k]!, on: (flags[k]! & 1) !== 0 }); return c; });
  };
  return { bytes, unitsPerEm, ascent, descent, capHeight, bbox, italicAngle, numGlyphs, glyph: (c) => map.get(c) ?? 0, advance, winAscent, winDescent, contours };
}
