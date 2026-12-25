/**
 * A board's TrueType texts as the shapes they are: each letter's outline from its font, filled. The
 * screen, the plots (Gerber, ODB++, prints), pours and checks all take them from here, so what is
 * seen is what is made.
 *
 * Where a text's letters are, from boards with Gerber files made by their own programs (26.262): the
 * height is the font's Windows cell (its ascent and descent together); the position is on the
 * baseline, at the leftmost ink; letters follow by their advance widths, not kerned. Inverted text is
 * a box, the ink grown by the text's margin all round, with the letters cut out of it. [est] Several
 * lines stand a cell apart, the last on the position; an inverted rectangle of its own size.
 *
 * The font: one the board carries (EmbeddedFonts6), else one read from this computer (giveFont),
 * else the program's own twin of Arial or of Times New Roman, which has the same widths. Any other
 * font is stood in for, at its own cell where that is known, and `face` says so.
 */
import * as ClipperNS from 'clipper-lib';
import { signal } from '@preact/signals-core';
import type { Vec2 } from '../core/geom';
import type { PcbDocument, PcbText } from './pcb';
import { cfbStream } from '../formats/cfb/cfb';
import { fontFile, readEmbeddedFonts } from '../formats/altium/embeddedFonts';
import { TEXT, get, put } from '../formats/altium/pcbLayouts';
import { ownFace, type FaceName } from '../formats/pdf/faces';
import { readTtf, type TtfFont } from '../formats/pdf/ttf';
import { framed, strokeBoxOf, strokeLacks, strokesOf } from '../formats/gerber/stroke';
import { settings } from '../core/settings';

type CL = typeof ClipperNS;
const C: CL = (ClipperNS as unknown as { default?: CL }).default ?? ClipperNS;

export interface TextPiece { outline: Vec2[]; holes: Vec2[][] }
export interface TextShape {
  pieces: TextPiece[];
  /** The box of the ink (of an inverted text, its rectangle), turned with the text. */
  box: Vec2[];
  /** Whose outlines they are: the font's own, its metric twin's, or another's that stands in for it. */
  face: 'own' | 'twin' | 'other';
  /** Characters no font at hand has a glyph for. */
  missing: string[];
}

interface Face { kind: TextShape['face']; fonts: TtfFont[]; /** The cell's height over the em's. */ cell: number; /** Leaning, where the font has no italic of its own. */ lean: number; /** How much wider, and how much higher each character, it is drawn than its outline: a stand-in brought to the size of the font it stands in for. */ across?: number; up?: (ch: string) => number }

/* ── The fonts at hand ── */

/** Counts up when a font comes to hand, so that what is drawn is drawn anew. */
export const fontsAtHand = signal(0);
const given = new Map<string, TtfFont | null>();
const nameOf = (family: string, bold: boolean, italic: boolean) => `${family.trim().toLowerCase()}|${bold ? 'b' : ''}${italic ? 'i' : ''}`;

/** A font file of this computer (app/boardOpened.ts reads them, where the browser has been allowed to). */
export function giveFont(family: string, bold: boolean, italic: boolean, bytes: Uint8Array): boolean {
  const f = usable(bytes); given.set(nameOf(family, bold, italic), f);
  if (f) fontsAtHand.value++;
  return !!f;
}
export const hasGivenFont = (family: string, bold: boolean, italic: boolean): boolean => given.has(nameOf(family, bold, italic));

/** A font whose outlines can be drawn (not one of PostScript outlines, nor a broken one). */
function usable(bytes: Uint8Array): TtfFont | null {
  try { const f = readTtf(bytes); return f.unitsPerEm > 0 && [...'AHnx1'].some((c) => f.contours(f.glyph(c.charCodeAt(0))).length) ? f : null; } catch { return null; }
}

interface Carried { data: Uint8Array | undefined; fonts: { family: string; name: string; bold: boolean; italic: boolean; ttf: () => TtfFont | null }[] }
const carried = new WeakMap<object, Carried>();
function carriedBy(doc: PcbDocument | undefined): Carried['fonts'] {
  if (!doc?.cfb) return [];
  const data = cfbStream(doc.cfb.root, 'EmbeddedFonts6/Data'), had = carried.get(doc);
  if (had && had.data === data) return had.fonts;
  const fonts = data?.length ? readEmbeddedFonts(doc.cfb.root).map((f) => {
    let ttf: TtfFont | null | undefined;
    return { family: f.family.toLowerCase(), name: f.name.toLowerCase(), bold: f.bold, italic: f.italic, ttf: () => (ttf === undefined ? (ttf = (() => { try { return usable(fontFile(f)); } catch { return null; } })()) : ttf) };
  }) : [];
  carried.set(doc, { data, fonts });
  return fonts;
}

/** Fonts often met: their Windows cell over their em, and (where a font was at hand to measure) a capital H's height and advance, so that a text in one that stands in for them is about as large as theirs. */
const CELLS: Record<string, [cell: number, cap?: number, wide?: number]> = {
  arial: [1.117], helvetica: [1.117], 'times new roman': [1.107], times: [1.107], 'arial black': [1.41, 0.716, 0.833], 'arial narrow': [1.132, 0.716, 0.592], 'arial rounded mt bold': [1.157, 0.728, 0.76],
  'microsoft sans serif': [1.132, 0.716, 0.722], 'trebuchet ms': [1.161, 0.715, 0.654], 'lucida sans': [1.139, 0.723, 0.735], calibri: [1.221, 0.635, 0.623], consolas: [1.171, 0.638, 0.55], 'courier new': [1.133, 0.592, 0.6],
  verdana: [1.215, 0.727], tahoma: [1.207, 0.727], 'segoe ui': [1.33], georgia: [1.136], 'comic sans ms': [1.394], impact: [1.22], 'lucida console': [1],
};
/** A twin has the widths of its font but not quite its heights: a capital's or a figure's, a small letter's, an ascender's, over the twin's own [measured on the fonts]. */
const twinUp = (of: [number, number, number]) => (ch: string): number => (/[\p{Lu}\p{Nd}]/u.test(ch) ? of[0] : /[bdfhijklt]/.test(ch) ? of[2] : /\p{Ll}/u.test(ch) ? of[1] : 1);
const SANS_UP = twinUp([0.7158 / 0.688, 0.5186 / 0.5283, 0.7158 / 0.7246]), SERIF_UP = twinUp([0.6621 / 0.6548, 0.4473 / 0.459, 1]);
const cellOf = (f: TtfFont): number => (f.winAscent + f.winDescent) / f.unitsPerEm || (f.ascent - f.descent) / f.unitsPerEm;
/** Arial Italic leans 12 degrees. */
const LEAN = Math.tan((12 * Math.PI) / 180);

function faceFor(family: string, bold: boolean, italic: boolean, doc?: PcbDocument): Face {
  const want = (family || 'Arial').trim().toLowerCase(), here = carriedBy(doc).filter((f) => f.family === want || f.name === want);
  const of = (f: TtfFont, leans: boolean): Face => ({ kind: 'own', fonts: [f], cell: cellOf(f), lean: italic && !leans ? LEAN : 0 });
  const exact = here.find((f) => f.bold === bold && f.italic === italic)?.ttf() ?? given.get(nameOf(want, bold, italic));
  if (exact) return of(exact, true);
  // (its own regular, leant, before another font's italic)
  if (italic) { const up = here.find((f) => f.bold === bold && !f.italic)?.ttf() ?? given.get(nameOf(want, bold, false)); if (up) return of(up, false); }
  const twin: [FaceName, FaceName] | null = /^(arial|helvetica)$/.test(want) ? ['sans', 'sansBold'] : /^(times new roman|times)$/.test(want) ? ['serif', 'serifBold'] : null;
  if (twin) { const fonts = ownFace(twin[bold ? 1 : 0]); return { kind: 'twin', fonts, cell: CELLS[want]![0], lean: italic ? LEAN : 0, up: twin[0] === 'sans' ? SANS_UP : SERIF_UP }; }
  const any = here.find((f) => f.ttf())?.ttf(); if (any) return of(any, false);
  const sub = settings.pcbSubstituteFont.trim().toLowerCase(), got = given.get(nameOf(sub, bold, italic));
  const fonts = got ? [got] : ownFace(/times|serif$|georgia/.test(sub) ? (bold ? 'serifBold' : 'serif') : bold || /black|bold|heavy/.test(want) ? 'sansBold' : 'sans');
  const [cell, cap, wide] = CELLS[want] ?? [1.2], f = fonts[0]!, H = f.glyph(72), own = Math.max(0, ...f.contours(H).flat().map((p) => p.y)) / f.unitsPerEm;
  return { kind: 'other', fonts, cell, lean: italic && !got ? LEAN : 0, across: wide ? wide / (f.advance(H) / f.unitsPerEm) : 1, up: cap && own ? () => cap / own : undefined };
}

/* ── A glyph's outline as a polygon, in ems ── */

const outlines = new WeakMap<TtfFont, Map<number, Vec2[][]>>();
function outline(f: TtfFont, g: number): Vec2[][] {
  let of = outlines.get(f); if (!of) outlines.set(f, of = new Map());
  let got = of.get(g);
  if (!got) {
    const k = 1 / f.unitsPerEm, tol = 1 / 4000;
    got = f.contours(g).filter((c) => c.length > 1).map((c) => {
      const out: Vec2[] = [], n = c.length;
      // Between two control points there is a point of the curve half-way
      const full: { x: number; y: number; on: boolean }[] = [];
      for (let i = 0; i < n; i++) { const p = c[i]!, q = c[(i + 1) % n]!; full.push(p); if (!p.on && !q.on) full.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, on: true }); }
      const from = full.findIndex((p) => p.on), m = full.length;
      for (let i = 0; i < m; i++) {
        const p = full[(from + i) % m]!;
        if (p.on) { out.push({ x: p.x * k, y: p.y * k }); continue; }
        const a = full[(from + i - 1 + m) % m]!, b = full[(from + i + 1) % m]!, bend = Math.hypot(a.x - 2 * p.x + b.x, a.y - 2 * p.y + b.y) * k, steps = Math.min(24, Math.max(2, Math.ceil(Math.sqrt(bend / (4 * tol)))));
        for (let s = 1; s < steps; s++) { const t = s / steps, u = 1 - t; out.push({ x: (u * u * a.x + 2 * u * t * p.x + t * t * b.x) * k, y: (u * u * a.y + 2 * u * t * p.y + t * t * b.y) * k }); }
      }
      return out;
    });
    of.set(g, got);
  }
  return got;
}

/* ── A text ── */

type Path = ClipperNS.IntPoint[];
/** Contours made into pieces with their holes: what overlaps joined, by the winding a font means. */
function pieces(type: ClipperNS.ClipType, subject: Path[], clip: Path[]): { X: number; Y: number }[][][] {
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(subject, C.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, C.PolyType.ptClip, true);
  c.Execute(type, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  const out: Path[][] = [];
  const take = (n: ClipperNS.PolyNode): void => { for (const o of n.Childs()) { if (o.Contour().length >= 3) out.push([o.Contour(), ...o.Childs().map((h) => h.Contour()).filter((h) => h.length >= 3)]); for (const h of o.Childs()) take(h); } };
  take(tree as unknown as ClipperNS.PolyNode);
  return out;
}

/** The box about an inverted text: its margin round the ink, or a rectangle of its own with the text placed in it. */
export interface Inverted { margin: number; rect?: { w: number; h: number; /** 1 … 9: left, centre, right by top, middle, bottom. */ place: number; offset: number } }

function build(text: string, t: PcbText, face: Face): TextShape | null {
  const em = t.height / face.cell, missing = new Set<string>();
  // A line about a baseline of its own, its first ink at nought
  const row = (line: string) => {
    const all: Vec2[][] = []; let pen = 0, x0 = Infinity, x1 = -Infinity, y0 = 0, y1 = 0;
    for (const ch of line) {
      const code = ch.codePointAt(0)!; let font = face.fonts.find((f) => f.glyph(code)) ?? ownFace('sans').find((f) => f.glyph(code)), as = code;
      if (!font) { font = face.fonts[0]!; as = 32; if (ch.trim()) { missing.add(ch); as = 63; } }
      const g = font.glyph(as), wide = em * (face.across ?? 1), high = em * (face.up?.(ch) ?? 1);
      for (const c of outline(font, g)) all.push(c.map((p) => {
        const x = pen + (p.x + p.y * face.lean) * wide, y = p.y * high;
        // (a comma's tail does not count for where a line stands)
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y > y1) y1 = y; if (y < y0 && ch !== ',' && ch !== ';') y0 = y;
        return { x, y };
      }));
      pen += (font.advance(g) / font.unitsPerEm) * wide;
    }
    return all.length ? { all, x0, y0, y1, w: x1 - x0 } : { all, x0: 0, y0: 0, y1: 0, w: 0 };
  };
  const inv = t.inverted, rect = inv?.rect && inv.rect.w > 0 && inv.rect.h > 0 ? inv.rect : null, block = !!t.frame || text.includes('\n');
  const rows = block ? framed(text, rect ? 0 : t.frame?.w ?? 0, (l) => row(l).w).map(row) : [row(text)];
  if (!rows.some((r) => r.all.length)) return null;
  // From the last line up: each as high as its own ink (an empty one, as the tallest), a fifth of the tallest between two
  const tall = Math.max(...rows.map((r) => r.y1)), bases: number[] = []; let top = 0;
  for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]!; bases[i] = top - r.y0; top += (r.all.length ? r.y1 : tall) - r.y0 + (i ? 0.2 * tall : 0); }
  const low = rows.at(-1)!.y0, wide = Math.max(...rows.map((r) => r.w));
  // A string stands on its baseline; a frame on its lowest ink (or on its baseline, above which a dash's is), in its own box if it has a larger one
  // (a string's box: its ink about its baseline)
  let W = wide, H = top, edge = 0, place = t.frame?.place || 3, box = block ? { x0: 0, y0: 0, x1: wide, y1: top } : { x0: 0, y0: low, x1: wide, y1: rows[0]!.y1 };
  if (rect) {
    W = rect.w; H = rect.h; place = rect.place; edge = inv!.margin; box = { x0: 0, y0: 0, x1: W, y1: H };
  } else if (block && t.frame) { W = Math.max(W, t.frame.w ?? 0); H = Math.max(H, t.frame.h ?? 0); box = { x0: 0, y0: 0, x1: W, y1: H }; }
  place = Math.min(9, Math.max(1, place)) - 1;
  const col = Math.floor(place / 3), at = place % 3, boxed = !!rect || block;
  // (in a rectangle, letters without a tail stand on its foot by their baseline)
  const up = !boxed ? low : at === 0 ? H - edge - top : at === 1 ? (H - top) / 2 : edge + (!block && low > -0.05 * em ? low : 0);
  const ink: { x: number; y: number }[][] = [];
  rows.forEach((r, i) => { const x = (!boxed ? 0 : col === 0 ? edge : col === 1 ? (W - r.w) / 2 : W - edge - r.w) - r.x0, y = up + bases[i]!; for (const c of r.all) ink.push(c.map((p) => ({ x: p.x + x, y: p.y + y }))); });
  if (inv && !rect) box = { x0: box.x0 - inv.margin, y0: box.y0 - inv.margin, x1: box.x1 + inv.margin, y1: box.y1 + inv.margin };
  const r = (t.rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r), side = t.mirrored ? -1 : 1;
  const put = (x: number, y: number): Vec2 => ({ x: t.at.x + side * x * cos - y * sin, y: t.at.y + side * x * sin + y * cos });
  const corners = [put(box.x0, box.y0), put(box.x1, box.y0), put(box.x1, box.y1), put(box.x0, box.y1)];
  const path = (ps: Vec2[]): Path => ps.map((p) => ({ X: Math.round(p.x), Y: Math.round(p.y) }));
  const letters = ink.map((c) => path(c.map((p) => put(p.x, p.y))));
  const got = inv ? pieces(C.ClipType.ctDifference, [path(corners)], letters) : pieces(C.ClipType.ctUnion, letters, []);
  const back = (p: Path): Vec2[] => p.map((q) => ({ x: q.X, y: q.Y }));
  return { pieces: got.map(([o, ...h]) => ({ outline: back(o!), holes: h.map(back) })), box: corners, face: face.kind, missing: [...missing] };
}

const shapes = new WeakMap<PcbText, { sig: string; shape: TextShape | null }>();
/** A TrueType text's shape (null: another kind of text, a hidden one, or nothing but spaces). `text`: what its special strings say. */
export function textShape(t: PcbText, doc?: PcbDocument, text: string = t.text): TextShape | null {
  if (t.fontType !== 1 || t.hidden || !text.trim() || !(t.height > 0)) return null;
  const i = t.inverted, sig = `${text}|${t.at.x},${t.at.y}|${t.height}|${t.rotation}|${t.mirrored}|${t.fontName}|${t.bold}|${t.italic}|${i ? `${i.margin},${i.rect ? Object.values(i.rect).join() : ''}` : ''}|${t.frame ? Object.values(t.frame).join() : ''}|${fontsAtHand.peek()}|${settings.pcbSubstituteFont}|${carriedBy(doc).length}`;
  const had = shapes.get(t); if (had?.sig === sig) return had.shape;
  const shape = build(text, t, faceFor(t.fontName, t.bold, t.italic, doc));
  shapes.set(t, { sig, shape });
  return shape;
}

/** A board text as it is made, whatever its font: filled pieces, or lines of a width. A barcode has a shape of its own (barcode.ts). */
export interface TextInk { pieces?: TextPiece[]; lines?: Vec2[][]; /** The lines' width. */ width: number; /** The box it takes, turned with it. */ box: Vec2[] }
const inks = new WeakMap<PcbText, { sig: string; ink: TextInk }>();
export function textInk(t: PcbText, doc?: PcbDocument, text: string = t.text): TextInk | null {
  if (t.hidden || t.barcode || !text.trim()) return null;
  if (t.fontType === 1) { const s = textShape(t, doc, text); return s && { pieces: s.pieces, width: 0, box: s.box }; }
  const f = t.frame, sig = `${text}|${t.at.x},${t.at.y}|${t.height}|${t.strokeWidth}|${t.rotation}|${t.mirrored}|${t.strokeFont ?? 1}|${f ? `${f.w},${f.h},${f.place}` : ''}`, had = inks.get(t);
  if (had?.sig === sig) return had.ink;
  const ink: TextInk = { lines: strokesOf(t, text), width: t.strokeWidth || t.height / 10, box: strokeBoxOf(t, text) };
  inks.set(t, { sig, ink });
  return ink;
}

/** A barcode's words (barcode.ts places them) in their own font: each character's outline about the middle of its share. */
export function barcodeWords(t: PcbText, doc: PcbDocument | undefined, words: { chars: { at: Vec2; text: string }[]; em: number }): TextPiece[] {
  const face = faceFor(t.barcode?.font ?? '', false, false, doc), r = (t.rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r), side = t.mirrored ? -1 : 1;
  const all = words.chars.flatMap(({ at, text }) => {
    const code = text.codePointAt(0) ?? 32, font = face.fonts.find((f) => f.glyph(code)) ?? face.fonts[0]!, g = font.glyph(code), half = font.advance(g) / font.unitsPerEm / 2;
    return outline(font, g).map((c): Path => c.map((p) => { const x = side * (p.x - half) * words.em, y = p.y * words.em; return { X: Math.round(at.x + x * cos - y * sin), Y: Math.round(at.y + x * sin + y * cos) }; }));
  });
  return pieces(C.ClipType.ctUnion, all, []).map(([o, ...h]) => ({ outline: o!.map((q) => ({ x: q.X, y: q.Y })), holes: h.map((c) => c.map((q) => ({ x: q.X, y: q.Y }))) }));
}

/**
 * A record's text of several lines is a frame, as the desktop software has every such text (in its records
 * longer than 230 bytes): the frame's flag set, its box as large as the text, and standing at its foot on
 * the left where it was a string. A frame that was as large as its text (`was`) goes on being so; one of a
 * size of its own keeps its width, and is made high enough. `any`: a text of one line too. A frame made here is a
 * sixtieth of the text's height wider than the text: version 17 of the desktop software folds the longest line of
 * one that is exactly as wide (seen there, 25 Dec 2026; frames with 0.004 of the height to spare are not folded).
 */
export function frameLines(rec: { subs: Uint8Array[] }, text: string, doc?: PcbDocument, any = false, was?: string): void {
  const s = rec.subs[0]; if (!s || s.length <= TEXT.frame.off || s[TEXT.kind.off] === 2) return;
  const n = (d: Parameters<typeof get>[1]) => get(s, d) ?? 0, had = n(TEXT.frame) === 1;
  if (!had && !any && !/\n/.test(text.trim())) return;
  let fontName = ''; for (let i = 0; i < 32; i++) { const c = s[TEXT.fontName + 2 * i]! | (s[TEXT.fontName + 2 * i + 1]! << 8); if (!c) break; fontName += String.fromCharCode(c); }
  const size = (of: string, w?: number): Vec2 | undefined => textInk({ kind: 'text', src: { storage: '', index: -1 }, layer: 1, at: { x: 0, y: 0 }, height: n(TEXT.height), rotation: 0, mirrored: false, strokeWidth: n(TEXT.strokeWidth), text: of, component: 0xffff,
    isComment: false, isDesignator: false, fontType: s[TEXT.kind.off] === 1 ? 1 : 0, fontName, bold: n(TEXT.bold) !== 0, italic: n(TEXT.italic) !== 0, strokeFont: n(TEXT.font), frame: { w, place: 3 } } as PcbText, doc)?.box[2];
  const old = had && was !== undefined ? size(was) : undefined, spare = n(TEXT.height) / 60, fits = !had || (!!old && Math.abs(old.x - n(TEXT.invWidth)) < 1.5 * spare && Math.abs(old.y - n(TEXT.invHeight)) < 100);
  if (!had) { put(s, TEXT.frame, 1); put(s, TEXT.invPlace, 3); }
  const box = size(text, fits ? undefined : n(TEXT.invWidth)); if (!box) return;
  if (fits) put(s, TEXT.invWidth, Math.ceil(box.x + spare));
  put(s, TEXT.invHeight, fits ? Math.ceil(box.y) : Math.max(n(TEXT.invHeight), Math.ceil(box.y)));
}

/** What stands in for what on a board: the fonts its texts name that are neither in it nor at hand, for a note. */
export function fontNotes(doc: PcbDocument): string[] {
  const out = new Map<string, string>(), lost = new Set<string>();
  for (const p of doc.prims) {
    if (p.kind !== 'text' || p.hidden) continue;
    const t = p, s = textShape(t, doc);
    if (t.fontType === 0) for (const c of strokeLacks(t.text)) lost.add(c);
    if (!s) continue;
    if (s.face === 'other') out.set(t.fontName.toLowerCase(), t.fontName);
    for (const c of s.missing) lost.add(c);
  }
  return [
    ...(out.size ? [`Text in ${[...out.values()].join(', ')} drawn in another font: the board does not carry ${out.size === 1 ? 'it' : 'them'} (Preferences › PCB Editor › True Type Fonts puts a board's fonts in it)`] : []),
    ...(lost.size ? [`No letter at hand for ${[...lost].slice(0, 12).join(' ')}: drawn as ? (a TrueType font that has it, carried by the board, draws it)`] : []),
  ];
}
