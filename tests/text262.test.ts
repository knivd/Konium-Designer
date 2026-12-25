import { describe, expect, it } from 'vitest';
import { encodeText, readPcbDoc, rebuildPrims } from '../src/formats/altium/pcbdoc';
import { PCB_TAG, type PcbRawRecord } from '../src/formats/altium/framing';
import { TEXT, get, put } from '../src/formats/altium/pcbLayouts';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { gridCovers, gridGlyph, GRID_SCALE } from '../src/formats/gerber/strokeGrid';
import { textBoard } from './tools/text/board';
import { strokeBox, strokeLacks, strokeText, strokeTextWidth, strokesOf } from '../src/formats/gerber/stroke';
import { barcodeWords, fontNotes, frameLines, textInk, textShape } from '../src/model/textShapes';
import { barcodeShape } from '../src/model/barcode';
import { defaultGerberSetup, gerberFiles } from '../src/formats/gerber/gerber';
import { readGerber } from '../src/formats/gerber/gerberRead';
import { runDrc } from '../src/model/drc';
import { mil } from '../src/core/units';
import { L } from '../src/model/layers';
import { NO_NET, type PcbDocument, type PcbText } from '../src/model/pcb';
import type { Vec2 } from '../src/core/geom';

/**
 * A board's text made as it is seen (26.262): stroke texts in the letters of the three stroke fonts,
 * TrueType texts by their outlines, frames laid out line by line, all from one place (model/textShapes.ts).
 * Everything here is made by this project: texts of its own on its own boards, in the program's own fonts.
 */

const at = { x: 0, y: 0 }, K = 1 / GRID_SCALE;
const text = (s: string, o: Partial<PcbText> = {}): PcbText => ({ kind: 'text', src: { storage: 'Texts6', index: -1 }, layer: L.TOP_OVERLAY, at, height: mil(60), rotation: 0, mirrored: false, strokeWidth: mil(6), text: s,
  component: NO_NET, isComment: false, isDesignator: false, fontType: 0, fontName: 'Arial', bold: false, italic: false, ...o } as PcbText);
const box = (ps: Vec2[]) => ({ x0: Math.min(...ps.map((p) => p.x)), x1: Math.max(...ps.map((p) => p.x)), y0: Math.min(...ps.map((p) => p.y)), y1: Math.max(...ps.map((p) => p.y)) });
const units = (s: string, o = {}) => strokeText(s, at, 6 * K, 0, false, o).map((l) => l.map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]));

describe('the Default stroke font', () => {
  it('has every letter of the keyboard, the accents of Europe, Cyrillic and the marks of values', () => {
    let ascii = ''; for (let c = 33; c < 127; c++) ascii += String.fromCharCode(c);
    expect(strokeLacks(ascii)).toEqual([]);
    expect(strokeLacks('°±µØøΩ×÷·π€£ßæ ÄÖÜäöüéèêëçñåžščřůőűąęśź')).toEqual([]);
    expect(strokeLacks('АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяЁёЇї')).toEqual([]);
    expect(strokeLacks('漢 A')).toEqual(['漢']);
    expect(gridCovers('A\nB')).toBe(true);
  });
  it('moves on by the ink and a third of the height, five sixths of it at least; r, j and k by all of it', () => {
    expect(['A', 'I', '1', '.', 'r', 'j', 'k', ' ', 'm', 'o'].map((c) => gridGlyph(c)!.advance)).toEqual([6, 5, 5, 5, 6, 6, 6, 6, 6, 6]);
    expect(strokeTextWidth('AIA', 6 * K)).toBeCloseTo(6 + 5 + 4, 6);
  });
  it('A comes to a point, K has one arm on the other, small letters hang below the line', () => {
    expect(units('A')).toEqual([[[0, 3], [4, 3]], [[0, 0], [0, 4], [2, 6], [4, 4], [4, 0]]]);
    expect(units('K')[2]).toEqual([[1, 3], [4, 0]]);
    expect(Math.min(...units('gjpqy').flat().map((p) => p[1]!))).toBe(-2);
  });
  it('an accented letter is the letter with its accent over it', () => {
    const plain = units('a'), marked = units('á');
    expect(marked.slice(0, plain.length)).toEqual(plain);
    expect(Math.min(...marked.at(-1)!.map((p) => p[1]!))).toBeGreaterThan(4);
    expect(gridGlyph('Й')!.lines.length).toBe(gridGlyph('И')!.lines.length + 1);
  });
});

describe('the Sans Serif and Serif stroke fonts', () => {
  it('are fonts of their own, the capitals as high as the text', () => {
    const cap = (font: number) => box(strokeText('H', at, mil(60), 0, false, { font }).flat());
    for (const f of [2, 3]) expect(cap(f).y1 / mil(60)).toBeCloseTo(GRID_SCALE, 6);
    expect(new Set([1, 2, 3].map((font) => JSON.stringify(strokeText('Rag', at, mil(60), 0, false, { font })))).size).toBe(3);
  });
  it('a full stop stands on the baseline in both', () => {
    for (const font of [2, 3]) expect(box(strokeText('.', at, mil(60), 0, false, { font }).flat()).y0).toBeCloseTo(0, 6);
  });
  it('Sans Serif: digits 17 units of 1.1 apart, capitals 21 high', () => {
    const two = strokeText('88', at, 21 * K, 0, false, { font: 2 }), n = two.length / 2;
    expect(two[n]![0]!.x - two[0]![0]!.x).toBeCloseTo(17 * 1.1, 6);
  });
  it('a letter they lack comes from the Default font', () => {
    expect(strokeText('Ж', at, mil(60), 0, false, { font: 2 })).toEqual(strokeText('Ж', at, mil(60)));
  });
});

describe('a text of several lines', () => {
  const rows = (o = {}, s = 'AB\nCDE') => { const ls = units(s, { strokeWidth: 1, ...o }); return ls; };
  it('has its first line on top (it had been the lowest)', () => {
    const ls = rows(), first = ls.slice(0, 2).flat(), last = ls.slice(-1)[0]!;
    expect(Math.min(...first.map((p) => p[1]!))).toBeGreaterThan(Math.max(...last.map((p) => p[1]!)));
    // A stroke in from the corner, a fifth of a line between two
    expect(Math.min(...ls.flat().map((p) => p[0]!))).toBe(1);
    expect(Math.min(...ls.flat().map((p) => p[1]!))).toBe(1);
    expect(Math.min(...first.map((p) => p[1]!)) - 1).toBeCloseTo(8 * 1.2, 6);
  });
  it('stands on what hangs below its line, and makes room for it above', () => {
    const foot = (s: string) => Math.min(...units(s, { strokeWidth: 1 }).flat().map((p) => p[1]!));
    expect(foot('A\ng')).toBe(1);
    const base = (s: string) => Math.min(...units(s, { strokeWidth: 1 }).slice(0, 2).flat().map((p) => p[1]!));
    expect(base('A\ng') - base('A\nx')).toBeCloseTo(2 + 0, 6);
  });
  it('is set to a side and a height of its frame, and folded at its width', () => {
    const f = (place: number, s = 'A') => box(strokeText(s, at, 6 * K, 0, false, { strokeWidth: 1, frame: { w: 40, h: 30, place } }).flat());
    expect([f(1), f(5), f(9)].map((b) => [Math.round(b.x0), Math.round(b.y0)])).toEqual([[1, 23], [18, 12], [35, 1]]);
    const fold = units('AAAA BBBB', { strokeWidth: 1, frame: { w: 30, h: 0, place: 3 } });
    expect(new Set(fold.map((l) => Math.min(...l.map((p) => p[1]!)) > 7)).size).toBe(2);
    expect(Math.max(...fold.flat().map((p) => p[0]!))).toBeLessThanOrEqual(29);
  });
  it('a line end at its very end is no line', () => {
    expect(units('A\n', { strokeWidth: 1 })).toEqual(units('A', { strokeWidth: 1, frame: { place: 3 } }));
  });
  it('is written as a frame of its own size, in records that have one', () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const rec: PcbRawRecord = { tag: PCB_TAG.TEXT, subs: [new Uint8Array(252), new Uint8Array(1)] };
    put(rec.subs[0]!, TEXT.height, mil(60)); put(rec.subs[0]!, TEXT.strokeWidth, mil(10));
    frameLines(rec, 'ONE', doc); expect(get(rec.subs[0]!, TEXT.frame)).toBe(0);
    frameLines(rec, 'ONE\nTWO', doc);
    expect([get(rec.subs[0]!, TEXT.frame), get(rec.subs[0]!, TEXT.invPlace)]).toEqual([1, 3]);
    const b = strokeBox('ONE\nTWO', at, mil(60), 0, false, { strokeWidth: mil(10), frame: { place: 3 } });
    expect(get(rec.subs[0]!, TEXT.invWidth)).toBe(Math.ceil(b[2]!.x + mil(1))); expect(get(rec.subs[0]!, TEXT.invHeight)).toBe(Math.ceil(b[2]!.y));
    // Another text: a frame that was as large as its text goes on being so, one of its own width folds at it
    frameLines(rec, 'ONE\nTWO AND MORE', doc, false, 'ONE\nTWO'); const wide = get(rec.subs[0]!, TEXT.invWidth)!; expect(wide).toBeGreaterThan(2 * Math.ceil(b[2]!.x));
    put(rec.subs[0]!, TEXT.invWidth, wide + mil(50)); const high = get(rec.subs[0]!, TEXT.invHeight)!;
    frameLines(rec, 'ONE\nTWO AND MORE AND MORE', doc, false, 'ONE\nTWO AND MORE'); expect(get(rec.subs[0]!, TEXT.invWidth)).toBe(wide + mil(50)); expect(get(rec.subs[0]!, TEXT.invHeight)).toBeGreaterThan(high);
    // (a record too short for a frame is left as it is)
    const short = encodeText({ layer: L.TOP_OVERLAY, at, height: mil(60), text: 'A\nB' }); expect(short.subs[0]!.length).toBeLessThan(231);
  });
});

describe('TrueType text', () => {
  const cap = 0.716, em = (h: number) => h / 1.117;
  it('is its letters\' outlines at the font\'s own size: on the baseline, from its first ink', () => {
    const s = textShape(text('HO', { fontType: 1 }))!;
    expect(s.face).toBe('twin'); expect(s.pieces.length).toBe(2);
    expect(s.pieces.map((p) => p.holes.length).sort()).toEqual([0, 1]);
    const b = box(s.pieces.flatMap((p) => p.outline));
    expect(Math.abs(b.x0)).toBeLessThan(2);
    // (a capital H is 0.716 em high in Arial: its twin's is brought to it)
    const h = box(s.pieces.find((p) => !p.holes.length)!.outline);
    expect(h.y0).toBeCloseTo(0, 0); expect(h.y1 / em(mil(60))).toBeCloseTo(cap, 2);
  });
  it('inverted: a box with the letters out of it, their insides filled again; or a rectangle of its own size', () => {
    const s = textShape(text('O', { fontType: 1, inverted: { margin: mil(5) } }))!;
    expect(s.pieces.map((p) => p.holes.length)).toEqual([1, 0]);
    const ink = box(textShape(text('O', { fontType: 1 }))!.pieces[0]!.outline), out = box(s.pieces[0]!.outline);
    expect((ink.x0 - out.x0) / mil(5)).toBeCloseTo(1, 3); expect((out.y1 - ink.y1) / mil(5)).toBeCloseTo(1, 3);
    const r = textShape(text('O', { fontType: 1, inverted: { margin: mil(5), rect: { w: mil(300), h: mil(100), place: 5, offset: 0 } } }))!, q = box(r.pieces[0]!.outline), hole = box(r.pieces[0]!.holes[0]!);
    expect([q.x0, q.y0, q.x1, q.y1]).toEqual([0, 0, mil(300), mil(100)]);
    expect((hole.x0 + hole.x1) / 2 / mil(150)).toBeCloseTo(1, 3); expect((hole.y0 + hole.y1) / 2 / mil(50)).toBeCloseTo(1, 3);
  });
  it('an inverted frame has its text the margin in from the corner it stands to', () => {
    const r = textShape(text('H', { fontType: 1, inverted: { margin: mil(5), rect: { w: mil(300), h: mil(100), place: 3, offset: 0 } } }))!, hole = box(r.pieces[0]!.holes[0]!);
    expect(hole.x0 / mil(5)).toBeCloseTo(1, 3); expect(hole.y0 / mil(5)).toBeCloseTo(1, 3);
  });
  it('turned and mirrored with its record', () => {
    const b = box(textShape(text('H', { fontType: 1, rotation: 90 }))!.pieces[0]!.outline), m = box(textShape(text('H', { fontType: 1, mirrored: true }))!.pieces[0]!.outline);
    expect(b.x1).toBeCloseTo(0, 0); expect(b.y0).toBeGreaterThan(-2); expect(m.x1).toBeLessThan(2); expect(m.x0).toBeLessThan(-mil(20));
  });
  it('several lines: the first on top, each to its side, folded at the frame\'s width', () => {
    const s = textShape(text('HHHH\nI', { fontType: 1, frame: { w: mil(400), h: mil(200), place: 9 } }))!, b = s.pieces.map((p) => box(p.outline));
    const low = Math.min(...b.map((q) => q.y0)), last = b.filter((q) => q.y0 < low + 10);
    expect(last.length).toBe(1); expect(last[0]!.x1).toBeCloseTo(mil(400), -1); expect(low).toBeCloseTo(0, 0);
    const fold = textShape(text('HHHH HHHH', { fontType: 1, frame: { w: mil(250), h: 0, place: 3 } }))!;
    expect(new Set(fold.pieces.map((p) => Math.round(box(p.outline).y0 / mil(10)))).size).toBe(2);
  });
  it('a font that is not there is stood in for, and said', () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'); doc.prims = [...doc.prims, text('Name', { fontType: 1, fontName: 'Nonesuch' }), text('漢')];
    expect(textShape(doc.prims.at(-2) as PcbText, doc)!.face).toBe('other');
    const notes = fontNotes(doc); expect(notes.length).toBe(2);
    expect(notes[0]).toContain('Nonesuch'); expect(notes[1]).toContain('漢');
    expect(fontNotes(readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'))).toEqual([]);
  });
});

describe('one shape everywhere', () => {
  const board = (t: PcbText): PcbDocument => { const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'); doc.prims = [...doc.prims.filter((p) => p.kind !== 'text'), t]; return doc; };
  const silk = (doc: PcbDocument) => { const f = gerberFiles(doc, defaultGerberSetup(doc)).files.find((x) => /\.GTO$/i.test(x.name))!; return readGerber(f.text); };
  it('the Gerber file has the outlines the screen draws', () => {
    const t = text('Ro8', { fontType: 1, at: { x: mil(500), y: mil(500) } }), doc = board(t), ink = textInk(t, doc)!;
    const regions = silk(doc).objects.filter((o) => o.kind === 'region');
    expect(regions.length).toBeGreaterThanOrEqual(ink.pieces!.length);
    expect(ink.pieces!.map((p) => p.holes.length)).toEqual(expect.arrayContaining([1, 1, 2]));
  });
  it('and the strokes of a stroke text', () => {
    const t = text('R1\nC2', { at: { x: mil(500), y: mil(500) } }), doc = board(t), none = silk(board(text(' '))).objects.length;
    expect(silk(doc).objects.length - none).toBe(strokesOf(t).reduce((n, l) => n + l.length - 1, 0));
  });
  it('a letter is copper to the design rule check where its outline is, not where its box is', () => {
    const t = text('L', { fontType: 1, layer: L.TOP, height: mil(200), at: { x: mil(-3000), y: mil(-3000) } });
    // A pad inside the corner of an L, well off its two bars
    const pad = (x: number, y: number) => ({ kind: 'pad', src: { storage: 'Pads6', index: -1 }, name: '1', layer: L.TOP, at: { x: t.at.x + mil(x), y: t.at.y + mil(y) }, rotation: 0, top: { w: mil(20), h: mil(20), shape: 'rect', cornerPct: 0 },
      mid: { w: 0, h: 0, shape: 'rect', cornerPct: 0 }, bot: { w: 0, h: 0, shape: 'rect', cornerPct: 0 }, hole: 0, plated: true, net: 0, component: NO_NET, locked: false }) as unknown as PcbDocument['prims'][number];
    const hits = (x: number, y: number) => { const doc = board(t); doc.prims = [...doc.prims, pad(x, y)]; const i = doc.prims.length - 1; return runDrc(doc, new Set(['Clearance', 'ShortCircuit'])).violations.filter((v) => v.prims.includes(i) && v.prims.includes(i - 1)).length; };
    expect(hits(70, 85)).toBe(0); expect(hits(12, 85)).toBeGreaterThan(0);
  });
  it('a barcode\'s words are its font\'s own letters', () => {
    const t = text('K1', { fontType: 2, barcode: { type: 'code39', byFull: true, fullWidth: mil(600), height: mil(200), marginX: mil(20), marginY: mil(20), minWidth: mil(10), font: 'Arial', showText: true, inverted: false } as unknown as PcbText['barcode'] });
    const lab = barcodeShape(t.text, t.at, 0, false, t.height, t.barcode!).label;
    if (!lab) throw new Error('no words'); expect(barcodeWords(t, undefined, lab).length).toBe(2);
  });
  it('nothing else in the program draws a board\'s text', () => {
    const src = import.meta.glob(['../src/editors/pcb/PcbEditor.ts', '../src/render/gl3d/boardTexture.ts', '../src/model/pour.ts', '../src/model/drcMore.ts', '../src/formats/gerber/gerber.ts', '../src/formats/easyeda/writeStdPcb.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(src).length).toBe(6); for (const [f, code] of Object.entries(src)) expect(code, f).toMatch(/textShapes/);
  });
  it('a board of every kind of text: frames, borders and fonts read back from their records', () => {
    const doc = textBoard(); rebuildPrims(doc);
    const by = (s: string) => doc.prims.find((p): p is PcbText => p.kind === 'text' && p.text.startsWith(s))!;
    expect(by('Sans').strokeFont).toBe(2); expect(by('Serif').strokeFont).toBe(3); expect(by('Default').strokeFont).toBeUndefined();
    expect(by('First').frame?.place).toBe(3); expect(by('To the').frame).toEqual({ w: mil(900), h: mil(420), place: 7 });
    expect(by('RESET').inverted).toEqual({ margin: mil(25) }); expect(by('OUT').inverted?.rect).toMatchObject({ w: mil(700), h: mil(220), place: 5 });
    for (const p of doc.prims) if (p.kind === 'text') expect(textInk(p, doc), p.text).not.toBeNull();
    expect(fontNotes(doc)).toEqual([]);
  });
});
