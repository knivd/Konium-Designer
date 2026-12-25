/**
 * 26.271, from the trials: the newer records of a board's texts say a second time where the text
 * stands, and that is what the desktop software goes by. It follows every way a text is written,
 * moved or edited (a text written with it left empty stood at the board's zero there).
 */
import { describe, expect, it } from 'vitest';
import { mil } from '../src/core/units';
import type { PcbRawRecord } from '../src/formats/altium/framing';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { get, put, TEXT, type Field } from '../src/formats/altium/pcbLayouts';
import { encodeText, longText, readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { placement, transformRecord } from '../src/formats/altium/pcbTransform';
import { placeRecord } from '../src/formats/altium/pcblib';
import { followText, placeHolds, settleText } from '../src/formats/altium/textPlace';
import type { PcbDocument } from '../src/model/pcb';
import { strokeOwn, strokeTextWidth } from '../src/formats/gerber/stroke';
import { componentTextChange } from '../src/model/pcbEco';
import { addPrimRecords, freshRecord, replaceRecords } from '../src/model/pcbEdit';
import { L } from '../src/model/layers';
import { frameLines } from '../src/model/textShapes';
import { textBoard } from './tools/text/board';

const g = (s: Uint8Array, f: Field) => get(s, f)!;
const spot = (s: Uint8Array) => [g(s, TEXT.placed), g(s, TEXT.placeX) - g(s, TEXT.x), g(s, TEXT.placeY) - g(s, TEXT.y)];
/** A text as a newer board has it: set by the middle of its box. */
const middled = (text = 'NOTE'): PcbRawRecord => {
  const r = encodeText({ layer: L.TOP_OVERLAY, at: { x: mil(1000), y: mil(2000) }, height: mil(50), text }, { tag: 5, subs: [new Uint8Array(252)] });
  const s = r.subs[0]!; put(s, TEXT.wideIndex, 0xffffffff); put(s, TEXT.invPlace, 5); put(s, TEXT.invWidth, mil(180)); put(s, TEXT.invHeight, mil(60)); put(s, TEXT.placed, 1); put(s, TEXT.placeX, mil(1085)); put(s, TEXT.placeY, mil(2025));
  return r;
};
const board = (...recs: PcbRawRecord[]): PcbDocument => { const d = readPcbDoc(newPcbDocBytes('T.PcbDoc'), 'T.PcbDoc'); addPrimRecords(d, recs.map((rec) => ({ storage: 'Texts6', rec }))).apply(); return d; };
const text = (d: PcbDocument, i = 0) => d.streams.get('Texts6')!.records[i]!;
const edited = (d: PcbDocument, edit: (r: PcbRawRecord) => void) => { const r = text(d), after = { ...r, subs: r.subs.map((x) => x.slice()) }; edit(after); replaceRecords(d, [{ storage: 'Texts6', index: 0, after }]).apply(); return text(d).subs[0]!; };

describe('where a text stands, said twice', () => {
  it('a text written here on a newer board is set by its anchor, whatever its template said', () => {
    const d = board(middled()), rec = freshRecord(d, 'Texts6', (t) => encodeText({ layer: L.TOP_OVERLAY, at: { x: mil(300), y: mil(400) }, height: mil(60), text: 'New' }, t));
    expect(rec.subs[0]!.length).toBe(252); expect(spot(rec.subs[0]!)).toEqual([0, 0, 0]); expect(g(rec.subs[0]!, TEXT.placeX)).toBe(mil(300));
    const long = longText(encodeText({ layer: L.TOP_OVERLAY, at: { x: mil(7), y: mil(8) }, height: mil(60), text: 'Bars' }).subs[0]!); expect(spot(long)).toEqual([0, 0, 0]); expect(g(long, TEXT.placeY)).toBe(mil(8));
  });
  it('moved, turned and turned over, the point goes with the text', () => {
    const r = middled(), turned = transformRecord(r, placement({ x: mil(1000), y: mil(2000) }, 90, { x: mil(10), y: 0 }), 90).subs[0]!;
    expect(spot(turned)).toEqual([1, -mil(25), mil(85)]); expect(placeHolds(turned)).toBe(true);
    const over = transformRecord(r, (p) => ({ x: -p.x, y: p.y }), 0, { mirror: true, flip: true }).subs[0]!; expect(spot(over)).toEqual([1, -mil(85), mil(25)]); expect(placeHolds(over)).toBe(true);
    const placed = placeRecord(r, mil(500), mil(-100), 3).subs[0]!; expect(spot(placed)).toEqual([1, mil(85), mil(25)]);
  });
  it('edited: its place alone takes the point along; its size, turn or words give the place back to the anchor; its layer changes nothing', () => {
    expect(spot(edited(board(middled()), (r) => put(r.subs[0]!, TEXT.x, mil(1500))))).toEqual([1, mil(85), mil(25)]);
    expect(spot(edited(board(middled()), (r) => put(r.subs[0]!, TEXT.layer, L.BOTTOM_OVERLAY)))).toEqual([1, mil(85), mil(25)]);
    expect(spot(edited(board(middled()), (r) => put(r.subs[0]!, TEXT.height, mil(100))))).toEqual([0, 0, 0]);
    expect(spot(edited(board(middled()), (r) => put(r.subs[0]!, TEXT.rotation, 45)))).toEqual([0, 0, 0]);
    expect(spot(edited(board(middled()), (r) => { r.wide = 'Longer words'; }))).toEqual([0, 0, 0]);
  });
  it('a designator given other words stands by its anchor', () => {
    const r = middled('R1'); put(r.subs[0]!, TEXT.isDesignator, 1); put(r.subs[0]!, TEXT.component, 0);
    const d = board(r); (d.prims.find((p) => p.kind === 'text') as { component: number }).component = 0;
    componentTextChange(d, 0, (t) => t.isDesignator, 'R100').apply(); expect(spot(text(d).subs[0]!)).toEqual([0, 0, 0]);
  });
  it('as read and not touched, it is written as it was; one whose second place is another text\'s is put right on saving', () => {
    const good = middled(), lost = middled('LOST'); put(lost.subs[0]!, TEXT.placeX, 0); put(lost.subs[0]!, TEXT.placeY, 0);
    const back = readPcbDoc(writePcbDoc(board(good, lost)), 'T.PcbDoc');
    expect(spot(text(back, 0).subs[0]!)).toEqual([1, mil(85), mil(25)]); expect(spot(text(back, 1).subs[0]!)).toEqual([0, 0, 0]);
  });
  it('shorter records have no second place, and none is made up', () => {
    const r = encodeText({ layer: L.TOP_OVERLAY, at: { x: 1, y: 2 }, height: 3, text: 'A' }), s = r.subs[0]!, was = s.slice();
    settleText(s); followText(r, r); expect(s).toEqual(was); expect(placeHolds(s)).toBe(true);
  });
  it('the board of every kind of text: each stands where its anchor is, in both places', () => {
    const d = readPcbDoc(writePcbDoc(textBoard()), 'Texts.PcbDoc'), recs = d.streams.get('Texts6')!.records;
    expect(recs.length).toBeGreaterThan(10);
    for (const r of recs) { expect(spot(r.subs[0]!)).toEqual([0, 0, 0]); expect(g(r.subs[0]!, TEXT.placeX)).toBeGreaterThan(mil(1000)); expect(g(r.subs[0]!, TEXT.unset1)).toBe(-0x80000000); }
  });
});

describe('a text there as it is here', () => {
  it('the frame of a text of several lines is a sixtieth of the height wider than the longest, and follows other words', () => {
    const r = middled('First line'), s = r.subs[0]!, room = () => g(s, TEXT.invWidth) - 2 * g(s, TEXT.strokeWidth); put(s, TEXT.strokeWidth, mil(5)); r.wide = 'First line\nSecond, set';
    frameLines(r, 'First line\nSecond, set'); const w = strokeTextWidth('Second, set', mil(50));
    expect(room() - w).toBeGreaterThan(mil(50) / 61); expect(room() - w).toBeLessThan(mil(50) / 59);
    frameLines(r, 'First line\nSecond, set wider', undefined, false, 'First line\nSecond, set'); expect(room() - strokeTextWidth('Second, set wider', mil(50))).toBeLessThan(mil(50) / 59);
    // One the desktop software made, exactly as wide as its text, is one that is as large as its text too
    put(s, TEXT.invWidth, 2 * g(s, TEXT.strokeWidth) + Math.round(strokeTextWidth('Second, set wider', mil(50))));
    frameLines(r, 'First\nAB', undefined, false, 'First line\nSecond, set wider'); expect(room()).toBeLessThan(strokeTextWidth('First', mil(50)) + mil(1));
  });
  it('the letters that only this program has in its stroke fonts are named', () => {
    expect(strokeOwn('25°C ±5% µF Щъркел é')).toEqual(['°', '±', 'µ', 'Щ', 'ъ', 'р', 'к', 'е', 'л', 'é']); expect(strokeOwn('R1 100n / 50V ~')).toEqual([]);
  });
});
