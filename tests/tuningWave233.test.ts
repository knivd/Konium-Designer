import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { PropertyBag } from '../src/formats/altium/props';
import { newRule, ruleKind } from '../src/formats/altium/rules';
import { addTracks, replaceRules } from '../src/model/pcbEdit';
import { L } from '../src/model/layers';
import type { PcbDocument, PcbTrack } from '../src/model/pcb';
import { accordion, matchedGroups, netLength, piecesLength, ruleTarget, type TunePattern } from '../src/model/lengthTune';
import { tuneChanges } from '../src/model/tuneEdit';
import { setUnionMeta, smartOf, unionOf } from '../src/model/unions';
import { readTuning, rebuildTuning, shapeOf, tuningOutcome, tuningPieces, type Tuning } from '../src/model/tuning';
import { readSmartTuning, waveGain, wavePieces, writeSmartTuning } from '../src/model/tuningWave';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { TUNING_GRIP, TuningGripTool, tuningGrips } from '../src/editors/pcb/TuningGripTool';
import { decimalComma, mil, mm, parseLength, parseLengthIn } from '../src/core/units';
import type { Change } from '../src/core/undo';
import type { ToolPointer } from '../src/core/tools';
import { GAP, PITCH, W, wavedBoard as waved } from './tools/tuning/waveBoard';

/**
 * 26.233: what a forum comment of 14 Dec found in 26.232's length tuning, and what a board with
 * the desktop software's own tunings showed. Its Rounded tuning is a wave about the track's line
 * and keeps its settings in a record: read as that, made again as that from either end, and the
 * record written again. A handle grows the tuning from the end that is held. The tuning target
 * takes a Matched Lengths rule by its ticks. A comma is read as the decimal sign.
 * (The record here is of this file's own making, in the form read from that board.)
 */

const M = (x: number, y: number) => ({ x: mil(x), y: mil(y) });
const at = (x: number, y: number): ToolPointer => ({ world: M(x, y), raw: M(x, y), button: 0, shift: false, ctrl: false, alt: false });

const read = (doc: PcbDocument, u: number): Tuning => { const t = readTuning(doc, u); if (typeof t === 'string') throw new Error(t); return t; };
const withRule = (doc: PcbDocument, kind: string, scope: string, props: Record<string, string>): void => {
  const r = newRule(kind, `${kind}_X`, 1);
  r.bag.set('SCOPE1EXPRESSION', scope);
  for (const [k, v] of Object.entries(props)) r.bag.set(k, v);
  replaceRules(doc, [...doc.rules.filter((x) => ruleKind(x) !== kind), r]).apply();
};

describe('the wave itself (26.233)', () => {
  it('is half circles a pitch apart on the line, by turns to either side, after a lead; what is left over is straight', () => {
    const { pieces, shape } = wavePieces(M(0, 0), M(1000, 0), PITCH, { anchor: 'start', keep: PITCH, side: -1 });
    // (1000 − 30) / 30 = 32 arcs and 10 mil over
    expect(shape).toEqual({ lead: PITCH, tail: mil(10), first: -1, arcs: 32 });
    expect(pieces.map((p) => p.t).join('')).toBe(`line${'arc'.repeat(32)}line`);
    const arcs = pieces.filter((p) => p.t === 'arc');
    expect(arcs.every((p) => p.t === 'arc' && p.r === PITCH / 2 && p.c.y === 0 && Math.abs(p.sweep) === 180)).toBe(true);
    expect(arcs.slice(0, 3).map((p) => (p.t === 'arc' ? [p.c.x / mil(1), p.sweep] : 0))).toEqual([[45, 180], [75, -180], [105, 180]]);
    // Each arc adds half a circle less its diameter
    expect(piecesLength(pieces) - mil(1000)).toBeCloseTo(32 * waveGain(PITCH), 0);
    expect(waveGain(PITCH)).toBeCloseTo((Math.PI / 2 - 1) * PITCH, 6);
  });

  it('laid from its end, it keeps the tail and the side of its last arc, and leaves what it is told to at the start', () => {
    const back = wavePieces(M(0, 0), M(1000, 0), PITCH, { anchor: 'end', keep: mil(10), side: 1, least: PITCH });
    expect(back.shape).toEqual({ lead: PITCH, tail: mil(10), first: -1, arcs: 32 });
    const odd = wavePieces(M(0, 0), M(970, 0), PITCH, { anchor: 'end', keep: mil(10), side: 1, least: PITCH });
    expect(odd.shape).toEqual({ lead: PITCH, tail: mil(10), first: 1, arcs: 31 });
    // No more arcs than it is allowed; too short for one, it is the straight track
    expect(wavePieces(M(0, 0), M(1000, 0), PITCH, { anchor: 'start', keep: 0, side: 1, most: 4.7 }).shape.arcs).toBe(4);
    expect(wavePieces(M(0, 0), M(20, 0), PITCH, { anchor: 'start', keep: 0, side: 1 }).pieces).toEqual([{ t: 'line', a: M(0, 0), b: M(20, 0) }]);
  });

  it('its record is read, and written again with its ends, its pieces and its box in their places', () => {
    const { doc, u } = waved();
    const rec = smartOf(doc, u)!.rec;
    expect(readSmartTuning(rec)).toEqual({ s: M(2000, 2000), e: M(3500, 2000), width: W, gap: GAP, amplitude: mil(100), style: 2, clip: true, mode: 2, target: null });
    const keys = rec.split('|').filter(Boolean).map((kv) => kv.split('=')[0]!);
    // The pieces come after the line and before its ends; the box is last, from the corner of greatest x and least y
    expect(keys.indexOf('ACCLIST0X1')).toBe(keys.indexOf('LINE0.WIDTH') + 1);
    expect(keys.indexOf('SX')).toBeGreaterThan(keys.lastIndexOf('ACCLIST50WIDTH'));
    expect(rec).toContain('|ACCLIST1X=2045mil|ACCLIST1Y=2000mil|ACCLIST1R=15mil|ACCLIST1A1=180.000|ACCLIST1A2=360.000|ACCLIST1WIDTH=10mil|');
    expect(rec).toContain('|ACCLIST2X=2075mil|ACCLIST2Y=2000mil|ACCLIST2R=15mil|ACCLIST2A1=0.000|ACCLIST2A2=180.000|');
    expect(rec.endsWith('|MAINCONTOURVERTEXCOUNT=4|KIND0=0|VX0=3500mil|VY0=1895mil|CX0=0mil|CY0=0mil|SA0= 0.00000000000000E+0000|EA0= 0.00000000000000E+0000|R0=0mil'
      + '|KIND1=0|VX1=2000mil|VY1=1895mil|CX1=0mil|CY1=0mil|SA1= 0.00000000000000E+0000|EA1= 0.00000000000000E+0000|R1=0mil'
      + '|KIND2=0|VX2=2000mil|VY2=2105mil|CX2=0mil|CY2=0mil|SA2= 0.00000000000000E+0000|EA2= 0.00000000000000E+0000|R2=0mil'
      + '|KIND3=0|VX3=3500mil|VY3=2105mil|CX3=0mil|CY3=0mil|SA3= 0.00000000000000E+0000|EA3= 0.00000000000000E+0000|R3=0mil')).toBe(true);
    // Written again from what it says, it is the same text
    const t = read(doc, u), same = tuningPieces(doc, t, { ...shapeOf(t), u0: 0, u1: t.straight, target: null });
    expect(writeSmartTuning(rec, { s: t.a, e: t.b, width: W, pieces: same.pieces, gap: GAP, amplitude: mil(100), netLength: 0 })).toBe(rec);
    expect(readSmartTuning('|UNIONINDEX=3|UNIONTYPE=1|X=1mil')).toBeNull();
  });
});

describe('the desktop software\'s Rounded tuning on a board (26.233)', () => {
  it('is read as a wave: its lead, arcs and tail, its gap and maximum amplitude, and the straight track that goes on from each end', () => {
    const { doc, u } = waved();
    const t = read(doc, u), w = t.wave!;
    expect([t.a, t.b]).toEqual([M(2000, 2000), M(3500, 2000)]);
    expect(t.smart).toBe(true);
    expect(w.shape).toEqual({ lead: PITCH, tail: 0, first: -1, arcs: 49 });
    expect([w.gap, w.maxAmplitude, w.clip]).toEqual([GAP, mil(100), true]);
    expect([w.room0, w.room1]).toEqual([mil(1000), mil(1500)]);
    expect(w.before && w.after).toBeTruthy();
    expect(t.pattern).toEqual({ style: 'rounded', amplitude: PITCH / 2, space: GAP, miter: 100 });
    expect([t.bumps, t.u0, t.u1, t.both]).toEqual([49, PITCH, mil(1500), false]);
    expect(netLength(doc, 0)).toBeCloseTo(mil(4000) + 49 * waveGain(PITCH), -1);
    // One whose record says another style is read from its copper as before
    const other = waved();
    setUnionMeta(other.doc, [...other.doc.unionNames!], [smartOf(other.doc, other.u)!.rec.replace('|STYLE=2|', '|STYLE=1|')]).apply();
    expect(read(other.doc, other.u).wave).toBeUndefined();
  });

  it('has a handle at each end of its box, on the track\'s line, and none for its height', () => {
    const { doc, u } = waved();
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.select(ed.unionKeys(u));
    const t = read(doc, u);
    expect(tuningGrips(t)).toEqual([M(2000, 2000), M(3500, 2000)]);
    expect(ed.grips().map((g) => g.at)).toEqual([M(2000, 2000), M(3500, 2000)]);
  });

  it('either end lengthens and shortens it: the arcs grow from the end that is held, into the track beyond, and the record follows', () => {
    const { doc, u } = waved();
    const ed = new PcbEditor(doc);
    ed.scene();
    const l0 = netLength(doc, 0), count = () => doc.prims.filter((p) => p.kind === 'arc').length;
    const drag = (k: number, to: [number, number]) => {
      ed.select(ed.unionKeys(u));
      const t = read(doc, u), tool = new TuningGripTool(ed, t, k, ed.grips()[k]!.at);
      ed.setTool(tool);
      tool.pointerMove(at(...to));
      const hint = tool.hint();
      tool.pointerUp(at(...to));
      return hint;
    };
    // The end, 300 mil on: ten more arcs, the lead at the start as it was, and the track beyond 300 mil shorter
    expect(drag(TUNING_GRIP.end, [3800, 2040])).toMatch(/^Stretch 1800mil: 59 arcs, the net [0-9.]+mil\. Release to keep/);
    let t = read(doc, u);
    expect([t.a, t.b]).toEqual([M(2000, 2000), M(3800, 2000)]);
    expect(t.wave!.shape).toEqual({ lead: PITCH, tail: 0, first: -1, arcs: 59 });
    expect(t.wave!.room1).toBe(mil(1200));
    expect(count()).toBe(59);
    expect(netLength(doc, 0)).toBeCloseTo(l0 + 10 * waveGain(PITCH), -1);
    expect(readSmartTuning(smartOf(doc, u)!.rec)).toMatchObject({ s: M(2000, 2000), e: M(3800, 2000) });
    // The start, 300 mil back: ten more at that end, the last arc where it was
    drag(TUNING_GRIP.start, [1700, 1960]);
    t = read(doc, u);
    expect([t.a, t.b]).toEqual([M(1700, 2000), M(3800, 2000)]);
    expect(t.wave!.shape).toEqual({ lead: PITCH, tail: 0, first: -1, arcs: 69 });
    expect(t.wave!.room0).toBe(mil(700));
    // …and in again by 450: the start's track is longer by that, fifteen arcs fewer
    drag(TUNING_GRIP.start, [2150, 2000]);
    t = read(doc, u);
    expect(t.a).toEqual(M(2150, 2000));
    expect(t.wave!.shape.arcs).toBe(54);
    expect(t.wave!.room0).toBe(mil(1150));
    // The copper is one line from end to end still, with nothing laid twice
    const tracks = doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.net === 0);
    expect(tracks.filter((p) => unionOf(doc, p) === 0).map((p) => [p.a.x, p.b.x].sort((x, y) => x - y).map((v) => v / mil(1)))).toEqual(expect.arrayContaining([[1000, 2150], [3800, 5000]]));
    expect(netLength(doc, 0)).toBeCloseTo(mil(4000) + 54 * waveGain(PITCH), -1);
    // Past the end of the track beyond it goes no further
    drag(TUNING_GRIP.end, [5600, 2000]);
    t = read(doc, u);
    expect(t.b).toEqual(M(5000, 2000));
    expect(t.wave!.after).toBeNull();
    // Each drag is one step of undo; saved and read again it is the same tuning
    const back = readPcbDoc(writePcbDoc(doc), 'Wave.PcbDoc');
    expect(read(back, u).wave!.shape).toEqual(t.wave!.shape);
    ed.undo.undo(); ed.undo.undo(); ed.undo.undo(); ed.undo.undo();
    expect(read(doc, u).wave!.shape).toEqual({ lead: PITCH, tail: 0, first: -1, arcs: 49 });
    expect(netLength(doc, 0)).toBeCloseTo(l0, 0);
  });

  it('stops at a length the rules give where its Clip To Target Length is on, and says so; off, it fills its box', () => {
    const { doc, u } = waved();
    const l0 = netLength(doc, 0), target = l0 + 3.5 * waveGain(PITCH);
    withRule(doc, 'Length', 'All', { MINLIMIT: '0mil', MAXLIMIT: `${(target / mil(1)).toFixed(4)}mil` });
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.select(ed.unionKeys(u));
    const t = read(doc, u), tool = new TuningGripTool(ed, t, TUNING_GRIP.end, ed.grips()[TUNING_GRIP.end]!.at);
    ed.setTool(tool);
    tool.pointerMove(at(4400, 2000));
    expect(tool.hint()).toContain('52 arcs');
    expect(tool.hint()).toContain("It stops at the rule's length: a longer stretch adds no more");
    tool.pointerUp(at(4400, 2000));
    expect(read(doc, u).wave!.shape.arcs).toBe(52);
    // The same with the clip off in its record: thirty more arcs in 900 mil
    const free = waved({ clip: false });
    withRule(free.doc, 'Length', 'All', { MINLIMIT: '0mil', MAXLIMIT: `${(target / mil(1)).toFixed(4)}mil` });
    const ed2 = new PcbEditor(free.doc);
    ed2.scene();
    ed2.select(ed2.unionKeys(free.u));
    const tool2 = new TuningGripTool(ed2, read(free.doc, free.u), TUNING_GRIP.end, ed2.grips()[TUNING_GRIP.end]!.at);
    ed2.setTool(tool2);
    tool2.pointerMove(at(4400, 2000));
    expect(tool2.hint()).toContain('79 arcs');
    expect(tool2.hint()).not.toContain('It stops');
  });

  it('made again with another gap or maximum amplitude, it is a wave of that gap in the same box and its record says so', () => {
    const { doc, u } = waved();
    const t = read(doc, u);
    const wide: TunePattern = { ...t.pattern, space: mil(40), amplitude: mil(25) };
    const o = tuningOutcome(doc, t, { pattern: wide, side: t.side, u0: 0, u1: t.straight, target: null, anchor: 'start' });
    // A pitch of 50: a lead of one pitch, then (1500 − 50) / 50 = 29 arcs
    expect(o.result.bumps).toBe(29);
    const steps: Change[] = [];
    rebuildTuning(doc, t, o.result.pieces, (c) => { c.apply(); steps.push(c); }, { box: o.result.box!, gap: mil(40), maxAmplitude: mil(60) });
    const now = read(doc, u);
    expect(now.wave!.shape).toEqual({ lead: mil(50), tail: 0, first: -1, arcs: 29 });
    expect([now.wave!.gap, now.wave!.maxAmplitude]).toEqual([mil(40), mil(60)]);
    expect(netLength(doc, 0)).toBeCloseTo(o.after, 0);
    const rec = smartOf(doc, u)!.rec;
    expect(rec).toContain('|GAP=40mil|STYLE=2|AMPLITUDE=60mil|TOLERANCE=60mil|');
    expect(rec).toContain('|VX0=3500mil|VY0=1935mil|');
    for (const c of steps.reverse()) c.revert();
    expect(read(doc, u).wave!.shape.arcs).toBe(49);
  });
});

describe('a tuning made here: the end in the hand is the one that grows (26.233)', () => {
  it('with the net at a length the rules give, the start handle no longer carries the bumps along', () => {
    const doc = readPcbDoc(newPcbDocBytes('Tuning.PcbDoc'), 'Tuning.PcbDoc');
    doc.nets.push({ index: 0, name: 'A', bag: PropertyBag.from({ NAME: 'A', VISIBLE: 'TRUE' }) });
    addTracks(doc, [{ layer: L.TOP, a: M(1500, 2000), b: M(4500, 2000), width: W, net: 0 }]).apply();
    const track = doc.prims.find((p): p is PcbTrack => p.kind === 'track')!;
    const pat: TunePattern = { style: 'mitered', amplitude: mil(100), space: mil(10), miter: 50 };
    const r = accordion(track.a, track.b, mil(1000), mil(2000), 1, mil(600), pat, pat.space + W, mil(10));
    tuneChanges(doc, [{ track, pieces: r.pieces }], (c) => c.apply());
    const u = unionOf(doc, doc.prims.find((p) => p.kind === 'track')!);
    // A Length rule whose maximum is what the net now measures: the tuning is at its target
    withRule(doc, 'Length', 'All', { MINLIMIT: '0mil', MAXLIMIT: `${(netLength(doc, 0) / mil(1)).toFixed(4)}mil` });
    const t = read(doc, u);
    const far = (pieces: ReturnType<typeof tuningPieces>['pieces']) => Math.max(...pieces.flatMap((p) => (p.t === 'line' && Math.abs(p.a.y - mil(2000)) > mil(50) ? [p.a.x, p.b.x] : [])));
    const near = (pieces: ReturnType<typeof tuningPieces>['pieces']) => Math.min(...pieces.flatMap((p) => (p.t === 'line' && Math.abs(p.a.y - mil(2000)) > mil(50) ? [p.a.x, p.b.x] : [])));
    const asIs = tuningPieces(doc, t, { ...shapeOf(t), target: netLength(doc, 0) });
    // The start taken 500 mil back with the end held: the bumps stay against the end
    const held = tuningPieces(doc, t, { ...shapeOf(t), u0: t.u0 - mil(500), target: netLength(doc, 0), anchor: 'end' });
    expect(held.bumps).toBe(asIs.bumps);
    expect(Math.abs(far(held.pieces) - far(asIs.pieces))).toBeLessThan(mil(25));
    expect(Math.abs(piecesLength(held.pieces) - piecesLength(asIs.pieces))).toBeLessThan(mil(1));
    // (laid from the start, as before 26.233, they would have gone back with it)
    const carried = tuningPieces(doc, t, { ...shapeOf(t), u0: t.u0 - mil(500), target: netLength(doc, 0) });
    expect(near(carried.pieces)).toBeLessThan(near(asIs.pieces) - mil(400));
    // The pieces still run from the track's start to its end
    expect(held.pieces[0]).toMatchObject({ t: 'line', a: M(1500, 2000) });
    expect(held.pieces.at(-1)).toMatchObject({ t: 'line', b: M(4500, 2000) });
    // The handle says why a longer stretch adds nothing
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.select(ed.unionKeys(u));
    const tool = new TuningGripTool(ed, t, TUNING_GRIP.start, ed.grips()[TUNING_GRIP.start]!.at);
    ed.setTool(tool);
    tool.pointerMove(at(1900, 2050));
    expect(tool.hint()).toContain("It stops at the rule's length: a longer stretch adds no more");
  });
});

describe('the tuning target and a Matched Lengths rule\'s ticks (26.233)', () => {
  function nets(): PcbDocument {
    const doc = readPcbDoc(newPcbDocBytes('Rules.PcbDoc'), 'Rules.PcbDoc');
    for (const name of ['A', 'B', 'P', 'N']) doc.nets.push({ index: doc.nets.length, name, bag: PropertyBag.from({ NAME: name, VISIBLE: 'TRUE' }) });
    addTracks(doc, [1000, 1400, 800, 900].map((len, net) => ({ layer: L.TOP, a: M(1000, 2000 + net * 100), b: M(1000 + len, 2000 + net * 100), width: W, net }))).apply();
    doc.diffPairs = [PropertyBag.from({ NAME: 'PN', POSITIVENETNAME: 'P', NEGATIVENETNAME: 'N' })];
    return doc;
  }

  it('a rule ticked for pairs alone gives a plain net no target; ticked for the group, the longest of the plain nets', () => {
    const doc = nets();
    withRule(doc, 'MatchedLengths', 'All', { TOLERANCE: '10mil', CHECKNETSINDIFFPAIR: 'TRUE', CHECKDIFFPAIRVSDIFFPAIR: 'FALSE', CHECKXSIGNALS: 'FALSE', CHECKOTHERS: 'FALSE' });
    const rule = doc.rules.find((r) => ruleKind(r) === 'MatchedLengths')!;
    expect(matchedGroups(doc, rule)).toEqual([[2, 3]]);
    expect(ruleTarget(doc, 0)).toBeNull();
    // The shorter net of the pair is matched to the longer
    expect(ruleTarget(doc, 2)).toEqual({ target: mil(900), why: 'MatchedLengths_X' });
    withRule(doc, 'MatchedLengths', 'All', { TOLERANCE: '10mil', CHECKOTHERS: 'TRUE' });
    expect(matchedGroups(doc, doc.rules.find((r) => ruleKind(r) === 'MatchedLengths')!)).toEqual([[0, 1]]);
    expect(ruleTarget(doc, 0)).toEqual({ target: mil(1400), why: 'MatchedLengths_X' });
    expect(ruleTarget(doc, 2)).toBeNull();
    // A file that does not say has the group matched, as the rule check reads it
    const r = newRule('MatchedLengths', 'Plain', 1);
    r.bag.set('SCOPE1EXPRESSION', 'All'); r.bag.delete('CHECKOTHERS');
    replaceRules(doc, [r]).apply();
    expect(ruleTarget(doc, 0)).toEqual({ target: mil(1400), why: 'Plain' });
  });
});

describe('a comma for the decimal sign (26.233)', () => {
  it('is read as the point in a typed length, with or without its unit', () => {
    expect(decimalComma('0,5')).toBe('0.5');
    expect(decimalComma(' -0,25mm ')).toBe(' -0.25mm ');
    expect(parseLength('0,5mm')).toBe(mm(0.5));
    expect(parseLength('12,5mil')).toBe(mil(12.5));
    expect(parseLengthIn('0,5', 'mm')).toBe(mm(0.5));
    expect(parseLengthIn('0,5', 'mil')).toBe(mil(0.5));
    expect(parseLengthIn(',5', 'mm')).toBe(mm(0.5));
    expect(parseLengthIn('-1,5mm', 'mil')).toBe(mm(-1.5));
    // As before with a point
    expect(parseLengthIn('0.5', 'mm')).toBe(mm(0.5));
    expect(parseLengthIn('10mil', 'mm')).toBe(mil(10));
  });

  it('is left alone where it is not one: a list, a number with both signs, text', () => {
    for (const s of ['10, 20', '1,000.5', '1.000,5', '1,2,3', 'a,b', '10mil,20mil', '5,']) expect(decimalComma(s)).toBe(s);
    expect(parseLength('1,000.5mil')).toBeUndefined();
    expect(parseLengthIn('10, 20', 'mil')).toBeUndefined();
  });
});
