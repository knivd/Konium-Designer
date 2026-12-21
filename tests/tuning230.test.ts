import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { PropertyBag } from '../src/formats/altium/props';
import { TRACK, get, put } from '../src/formats/altium/pcbLayouts';
import { addTracks, replaceRecords } from '../src/model/pcbEdit';
import { L } from '../src/model/layers';
import { NO_NET, type PcbDocument, type PcbTrack } from '../src/model/pcb';
import { accordion, netLength, piecesLength, type TunePattern } from '../src/model/lengthTune';
import { tuneChanges } from '../src/model/tuneEdit';
import { setUnionMeta, unionMembers, unionOf } from '../src/model/unions';
import { isTuningUnion, lengthWithout, readTuning, rebuildTuning, shapeOf, straightenTuning, tuningOf, tuningOutcome, tuningPieces, type Tuning } from '../src/model/tuning';
import { copperCornerAt, type CornerSpec } from '../src/model/corners';
import { cutSelected, lockedCornerAt, lockedSelectedCorners } from '../src/editors/pcb/cornerOps';
import { PcbEditor, primKey } from '../src/editors/pcb/PcbEditor';
import { TUNING_GRIP, TuningGripTool, tuningGrips } from '../src/editors/pcb/TuningGripTool';
import { mil } from '../src/core/units';
import type { Change } from '../src/core/undo';
import type { ToolPointer } from '../src/core/tools';

/**
 * 26.230 (R25a): a length tuning as an object. Read back from its copper (where its track runs, the
 * stretch and side its bumps take, their height, gap and corners), made again in another shape by
 * its handles and its properties; and corners with a locked track, counted and asked about.
 */

const M = (x: number, y: number) => ({ x: mil(x), y: mil(y) });
const at = (x: number, y: number): ToolPointer => ({ world: M(x, y), raw: M(x, y), button: 0, shift: false, ctrl: false, alt: false });
const W = mil(10);

/** A new board with a net A, a straight track of it from (1500, 2000) to (4500, 2000), and a net B beside it. */
function board(): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Tuning.PcbDoc'), 'Tuning.PcbDoc');
  for (const name of ['A', 'B']) doc.nets.push({ index: doc.nets.length, name, bag: PropertyBag.from({ NAME: name, VISIBLE: 'TRUE' }) });
  addTracks(doc, [{ layer: L.TOP, a: M(1500, 2000), b: M(4500, 2000), width: W, net: 0 }, { layer: L.TOP, a: M(1500, 3000), b: M(4500, 3000), width: W, net: 1 }]).apply();
  return doc;
}
const pattern = (style: TunePattern['style'], miter = 50): TunePattern => ({ style, amplitude: mil(100), space: mil(10), miter });
/** The track of net A tuned by `need` more, between two places along it; the union it became. */
function tuned(doc: PcbDocument, pat: TunePattern, need = mil(600), u0 = mil(500), u1 = mil(2500), side: 1 | -1 = 1): number {
  const t = doc.prims.find((p): p is PcbTrack => p.kind === 'track' && p.net === 0)!;
  const r = accordion(t.a, t.b, u0, u1, side, need, pat, pat.space + t.width, mil(10));
  expect(r.bumps).toBeGreaterThan(0);
  tuneChanges(doc, [{ track: t, pieces: r.pieces }], (c) => c.apply());
  const any = doc.prims.find((p) => (p.kind === 'track' || p.kind === 'arc') && p.net === 0)!;
  return unionOf(doc, any);
}
const read = (doc: PcbDocument, u: number): Tuning => { const t = readTuning(doc, u); if (typeof t === 'string') throw new Error(t); return t; };

describe('a tuning read back from its copper (26.230)', () => {
  // 26.233 (a forum comment of 14 Dec): a bump lower than its pitch has no legs, and was read back at the wrong pitch,
  // so taking a handle drew it again finer. Read back, every style gives the gap and the height it was made with.
  for (const style of ['mitered', 'arcs', 'rounded'] as const) for (const [amplitude, space] of [[20, 20], [12, 30], [50, 20], [30, 10]] as const) {
    it(`${style}, ${amplitude} mil high with ${space} mil between: made again from what is read, it is the same copper`, () => {
      const doc = board();
      const pat: TunePattern = { style, amplitude: mil(amplitude), space: mil(space), miter: 100 };
      const u = tuned(doc, pat, Infinity, mil(500), mil(2500));
      const t = read(doc, u);
      expect(Math.abs(t.pattern.amplitude - pat.amplitude)).toBeLessThanOrEqual(2);
      expect(Math.abs(t.pattern.space - pat.space)).toBeLessThanOrEqual(4);
      const again = tuningPieces(doc, t, shapeOf(t));
      expect(again.bumps).toBe(t.bumps);
      expect(Math.abs(piecesLength(again.pieces) - t.length)).toBeLessThan(mil(0.5));
    });
  }
  for (const style of ['mitered', 'arcs', 'rounded'] as const) {
    it(`${style}: its track, side, stretch, height, gap, corners and bumps`, () => {
      const doc = board(), before = netLength(doc, 0);
      const u = tuned(doc, pattern(style));
      expect(isTuningUnion(doc, u)).toBe(true);
      const t = read(doc, u);
      expect([t.a, t.b]).toEqual([M(1500, 2000), M(4500, 2000)]);
      expect(t.net).toBe(0);
      expect(t.layer).toBe(L.TOP);
      expect(t.width).toBe(W);
      expect(t.side).toBe(1);
      expect(t.smart).toBe(false);
      expect(t.both).toBe(false);
      expect(t.pattern.style).toBe(style);
      expect(Math.abs(t.pattern.space - mil(10))).toBeLessThan(mil(0.2));
      expect(t.pattern.amplitude).toBeGreaterThan(mil(40));
      expect(t.pattern.amplitude).toBeLessThanOrEqual(mil(100));
      // (a rounded bump's corner is half the pitch whatever the miter says)
      if (style === 'rounded') expect(t.pattern.miter).toBe(100); else expect(Math.abs(t.pattern.miter - 50)).toBeLessThanOrEqual(2);
      expect(t.u0).toBeGreaterThanOrEqual(mil(495));
      expect(t.u1).toBeLessThanOrEqual(mil(2505));
      expect(t.bumps).toBeGreaterThan(1);
      expect(t.straight).toBe(mil(3000));
      // The net gained what was asked for, and the tuning knows the net's length without it
      expect(Math.abs(netLength(doc, 0) - (before + mil(600)))).toBeLessThan(mil(1));
      expect(Math.abs(lengthWithout(doc, t) - before)).toBeLessThan(mil(0.01));
      // Any of its tracks leads to it
      expect(tuningOf(doc, t.prims[3]!)?.union).toBe(u);
    });
  }

  it('a wide track with close bumps: pieces shorter than a quarter of its width are still followed in their order', () => {
    const doc = readPcbDoc(newPcbDocBytes('Wide.PcbDoc'), 'Wide.PcbDoc');
    doc.nets.push({ index: 0, name: 'A', bag: PropertyBag.from({ NAME: 'A', VISIBLE: 'TRUE' }) });
    const wide = mil(24);
    addTracks(doc, [{ layer: L.TOP, a: M(1000, 1000), b: M(3000, 1000), width: wide, net: 0 }]).apply();
    for (const style of ['rounded', 'arcs', 'mitered'] as const) {
      const t0 = doc.prims.find((p): p is PcbTrack => p.kind === 'track' && p.net === 0)!;
      const pat: TunePattern = { style, amplitude: mil(60), space: mil(20), miter: 90 };
      const r = accordion(t0.a, t0.b, mil(300), mil(1700), 1, mil(333), pat, pat.space + wide, mil(10));
      const changes: Change[] = [];
      tuneChanges(doc, [{ track: t0, pieces: r.pieces }], (c) => { c.apply(); changes.push(c); });
      const u = unionOf(doc, doc.prims.find((p) => (p.kind === 'track' || p.kind === 'arc') && p.net === 0)!);
      const t = read(doc, u);
      expect(t.prims.length, style).toBe(unionMembers(doc, u).prims.length);
      expect(t.bumps, style).toBe(r.bumps);
      expect(Math.abs(t.length - (mil(2000) + mil(333))), style).toBeLessThan(mil(1));
      // Its shortest piece is shorter than the loose measure of "one point"
      const shortest = Math.min(...t.prims.map((p) => (p.kind === 'track' ? Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) : Infinity)));
      if (style !== 'rounded') expect(shortest, style).toBeLessThan(wide / 4);
      for (const c of changes.reverse()) c.revert();
    }
  });

  it('on the other side of the track; a union that is no tuning; a tuning of two nets', () => {
    const doc = board();
    const u = tuned(doc, pattern('mitered'), mil(400), mil(500), mil(2500), -1);
    expect(read(doc, u).side).toBe(-1);
    // (the plain track of net B is in no union)
    expect(tuningOf(doc, doc.prims.find((p) => p.kind === 'track' && p.net === 1)!)).toBeNull();
    expect(readTuning(doc, 99)).toBe('not a tuning');
    // The other net's track put in the union: a pair's tuning is not one object
    const other = doc.prims.find((p): p is PcbTrack => p.kind === 'track' && p.net === 1)!;
    const rec = doc.streams.get('Tracks6')!.records[other.src.index]!;
    const s = rec.subs[0]!.slice(); put(s, { off: 36, t: 'u32' }, u);
    replaceRecords(doc, [{ storage: 'Tracks6', index: other.src.index, after: { tag: rec.tag, subs: [s, ...rec.subs.slice(1)] } }]).apply();
    expect(readTuning(doc, u)).toBe('pair');
  });
});

describe('a tuning made again (26.230)', () => {
  it('to a length of the net: it lands on it; with no target: as many bumps as the stretch holds', () => {
    const doc = board(), u = tuned(doc, pattern('mitered'));
    const t = read(doc, u), base = lengthWithout(doc, t);
    // (the stretch it has holds the bumps it has: for more it takes more of the track when told it may)
    const held = tuningOutcome(doc, t, { ...shapeOf(t), target: base + mil(900) });
    expect(held.after).toBeLessThan(base + mil(900) - mil(50));
    const to = tuningOutcome(doc, t, { ...shapeOf(t), target: base + mil(900), grow: true });
    expect(Math.abs(to.after - (base + mil(900)))).toBeLessThan(mil(1));
    // A shorter net than it has: fewer or lower bumps, landing on it too
    const down = tuningOutcome(doc, t, { ...shapeOf(t), target: base + mil(250), grow: true });
    expect(Math.abs(down.after - (base + mil(250)))).toBeLessThan(mil(1));
    // The length it has: the bumps it has, not one more for a rounding
    const same = tuningOutcome(doc, t, { ...shapeOf(t), target: Math.round(to.before), grow: true });
    expect(same.result.bumps).toBe(t.bumps);
    expect(Math.abs(same.after - to.before)).toBeLessThan(mil(0.1));
    const fill = tuningOutcome(doc, t, { ...shapeOf(t), target: null });
    // (its own shape with no target makes the tuning it is: the stretch is full of bumps of its height)
    expect(fill.result.bumps).toBe(t.bumps);
    expect(Math.abs(fill.after - to.before)).toBeLessThan(mil(1));
    // Higher bumps over the same stretch: longer; a shorter stretch: fewer bumps
    const high = tuningOutcome(doc, t, { ...shapeOf(t), pattern: { ...t.pattern, amplitude: mil(200) } });
    expect(high.after).toBeGreaterThan(fill.after);
    const less = tuningPieces(doc, t, { ...shapeOf(t), u1: t.u0 + (t.u1 - t.u0) / 2 });
    expect(less.bumps).toBeLessThan(fill.result.bumps);
    // A target the net already passes without the bumps: the straight track
    expect(tuningPieces(doc, t, { ...shapeOf(t), target: base - mil(5) })).toEqual({ pieces: [{ t: 'line', a: t.a, b: t.b }], added: 0, bumps: 0 });
  });

  it('keeps its union and name, is read back in its new shape, and one undo puts the old one back', () => {
    const doc = board(), u = tuned(doc, pattern('mitered'));
    const t = read(doc, u), name = t.name, n0 = unionMembers(doc, u).prims.length, l0 = netLength(doc, 0);
    const shape = { ...shapeOf(t), pattern: { style: 'rounded' as const, amplitude: mil(60), space: mil(16), miter: 100 }, side: -1 as const };
    const made = tuningPieces(doc, t, shape);
    const done: Change[] = [];
    rebuildTuning(doc, t, made.pieces, (c) => { c.apply(); done.push(c); });
    const again = read(doc, u);
    expect(again.name).toBe(name);
    expect(again.side).toBe(-1);
    expect(again.pattern.style).toBe('rounded');
    expect(Math.abs(again.pattern.amplitude - mil(60))).toBeLessThan(mil(0.5));
    expect(Math.abs(again.pattern.space - mil(16))).toBeLessThan(mil(0.5));
    expect([again.a, again.b]).toEqual([t.a, t.b]);
    expect(again.bumps).toBe(made.bumps);
    // (nothing of net A is left outside the union: the old copper went)
    expect(doc.prims.filter((p) => (p.kind === 'track' || p.kind === 'arc') && p.net === 0).every((p) => unionOf(doc, p) === u)).toBe(true);
    for (const c of done.reverse()) c.revert();
    expect(unionMembers(doc, u).prims.length).toBe(n0);
    expect(netLength(doc, 0)).toBe(l0);
    expect(read(doc, u).pattern.style).toBe('mitered');
  });

  it('one the desktop software made: its own record goes when it is made again, the union and its name stay', () => {
    const doc = board(), u = tuned(doc, pattern('arcs'));
    setUnionMeta(doc, doc.unionNames ?? [], [`|UNIONINDEX=${u}|UNIONTYPE=4|SOMETHING=1`, '|UNIONINDEX=77|UNIONTYPE=1']).apply();
    const t = read(doc, u);
    expect(t.smart).toBe(true);
    rebuildTuning(doc, t, tuningPieces(doc, t, { ...shapeOf(t), pattern: { ...t.pattern, amplitude: mil(50) } }).pieces, (c) => c.apply());
    expect(doc.smartUnions).toEqual(['|UNIONINDEX=77|UNIONTYPE=1']);
    expect(doc.unionNames!.some((n) => n.index === u && /^Interactive Length Tunings/.test(n.name))).toBe(true);
    expect(read(doc, u).smart).toBe(false);
  });

  it('straightened: the plain track back in its place, in no union', () => {
    const doc = board(), u = tuned(doc, pattern('mitered'));
    const t = read(doc, u);
    straightenTuning(doc, t, (c) => c.apply());
    const mine = doc.prims.filter((p) => (p.kind === 'track' || p.kind === 'arc') && p.net === 0);
    expect(mine.length).toBe(1);
    expect(mine[0]!.kind === 'track' && [mine[0]!.a, mine[0]!.b]).toEqual([M(1500, 2000), M(4500, 2000)]);
    expect(unionOf(doc, mine[0]!)).toBe(0);
    expect((doc.unionNames ?? []).some((n) => n.index === u)).toBe(false);
    expect(netLength(doc, 0)).toBe(mil(3000));
  });
});

describe('a selected tuning\'s handles (26.230)', () => {
  function selected() {
    const doc = board(), u = tuned(doc, pattern('mitered'));
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.select(ed.unionKeys(u));
    return { doc, ed, u };
  }

  it('three of them: its two ends at half its height, and the middle of its top; none for a part of it or a locked one', () => {
    const { doc, ed, u } = selected();
    const t = read(doc, u), g = ed.grips();
    expect(g.length).toBe(3);
    expect(g.map((x) => x.at)).toEqual(tuningGrips(t));
    expect(g[TUNING_GRIP.height]!.at.y).toBe(mil(2000) + t.pattern.amplitude);
    expect(g[TUNING_GRIP.start]!.at).toEqual({ x: mil(1500) + t.u0, y: mil(2000) + Math.round(t.pattern.amplitude / 2) });
    // One track of it alone selected: a track's own handles (its two ends)
    ed.select([primKey(t.prims.find((p) => p.kind === 'track')!)]);
    expect(ed.grips().length).toBe(2);
    // A locked track in it: no handles
    const tr = t.prims.find((p): p is PcbTrack => p.kind === 'track')!, rec = doc.streams.get('Tracks6')!.records[tr.src.index]!;
    const s = rec.subs[0]!.slice(); put(s, TRACK.flags1, get(s, TRACK.flags1)! & ~0x04);
    replaceRecords(doc, [{ storage: 'Tracks6', index: tr.src.index, after: { tag: rec.tag, subs: [s, ...rec.subs.slice(1)] } }]).apply();
    ed.select(ed.unionKeys(u));
    expect(ed.grips().length).toBe(0);
  });

  it('a click on a handle, with no drag, changes nothing', () => {
    const { doc, ed, u } = selected();
    const t = read(doc, u), n = doc.prims.length, l0 = netLength(doc, 0), can = ed.undo.canUndo;
    for (const k of [TUNING_GRIP.start, TUNING_GRIP.end, TUNING_GRIP.height]) {
      const g = ed.grips()[k]!, tool = new TuningGripTool(ed, t, k, g.at);
      ed.setTool(tool);
      tool.pointerUp({ ...at(0, 0), world: g.at, raw: g.at });
    }
    expect(doc.prims.length).toBe(n);
    expect(netLength(doc, 0)).toBe(l0);
    expect(ed.undo.canUndo).toBe(can);
    expect(read(doc, u).prims).toEqual(t.prims);
  });

  it('the top dragged up makes it higher and longer, in one step that undo takes back; dragged across the track it turns over', () => {
    const { doc, ed, u } = selected();
    const t = read(doc, u), l0 = netLength(doc, 0), g = ed.grips()[TUNING_GRIP.height]!;
    const tool = new TuningGripTool(ed, t, TUNING_GRIP.height, g.at);
    ed.setTool(tool);
    tool.pointerMove(at(3000, 2180));
    expect(tool.hint()).toMatch(/^Height 180mil: \d+ bumps, the net /);
    expect(tool.overlay()!.segments!.length).toBeGreaterThan(10);
    tool.pointerUp(at(3000, 2180));
    const high = read(doc, u);
    expect(Math.abs(high.pattern.amplitude - mil(180))).toBeLessThan(mil(0.5));
    expect(netLength(doc, 0)).toBeGreaterThan(l0);
    // (it is selected whole again, with its handles where it now is)
    expect(ed.selection.size).toBe(high.prims.length);
    expect(ed.grips()[TUNING_GRIP.height]!.at.y).toBe(mil(2000) + high.pattern.amplitude);
    ed.undo.undo();
    expect(netLength(doc, 0)).toBe(l0);
    ed.select(ed.unionKeys(u));
    const t2 = read(doc, u), tool2 = new TuningGripTool(ed, t2, TUNING_GRIP.height, ed.grips()[TUNING_GRIP.height]!.at);
    ed.setTool(tool2);
    tool2.pointerUp(at(3000, 1900));
    const turned = read(doc, u);
    expect(turned.side).toBe(-1);
    expect(Math.abs(turned.pattern.amplitude - mil(100))).toBeLessThan(mil(0.5));
  });

  it('an end dragged in makes the stretch shorter and takes bumps away; dragged out, more; Esc leaves it', () => {
    const { doc, ed, u } = selected();
    const t = read(doc, u), l0 = netLength(doc, 0);
    const tool = new TuningGripTool(ed, t, TUNING_GRIP.end, ed.grips()[TUNING_GRIP.end]!.at);
    ed.setTool(tool);
    tool.pointerMove(at(4400, 2050));
    tool.pointerUp(at(4400, 2050));
    const wide = read(doc, u);
    expect(wide.bumps).toBeGreaterThan(t.bumps);
    expect(wide.u1).toBeGreaterThan(t.u1);
    expect(netLength(doc, 0)).toBeGreaterThan(l0);
    ed.select(ed.unionKeys(u));
    const tool2 = new TuningGripTool(ed, wide, TUNING_GRIP.start, ed.grips()[TUNING_GRIP.start]!.at);
    ed.setTool(tool2);
    tool2.pointerMove(at(3600, 2050));
    tool2.pointerUp(at(3600, 2050));
    const narrow = read(doc, u);
    expect(narrow.bumps).toBeLessThan(wide.bumps);
    expect(narrow.u0).toBeGreaterThanOrEqual(mil(2095));
    const l1 = netLength(doc, 0);
    ed.select(ed.unionKeys(u));
    const tool3 = new TuningGripTool(ed, narrow, TUNING_GRIP.end, ed.grips()[TUNING_GRIP.end]!.at);
    ed.setTool(tool3);
    tool3.pointerMove(at(3000, 2050));
    expect(tool3.key('Escape')).toBe(true);
    expect(netLength(doc, 0)).toBe(l1);
  });
});

describe('corners with a locked track (26.230)', () => {
  const spec: CornerSpec = { style: 'fillet', radius: mil(50), first: 0, second: 0 };
  /** Three tracks of net A that make two corners, the middle one locked or not. */
  function corners(lockMiddle: boolean) {
    const doc = readPcbDoc(newPcbDocBytes('Corners.PcbDoc'), 'Corners.PcbDoc');
    doc.nets.push({ index: 0, name: 'A', bag: PropertyBag.from({ NAME: 'A', VISIBLE: 'TRUE' }) });
    addTracks(doc, [{ layer: L.TOP, a: M(1000, 1000), b: M(2000, 1000), width: W, net: 0 }, { layer: L.TOP, a: M(2000, 1000), b: M(2000, 2000), width: W, net: 0 },
      { layer: L.TOP, a: M(2000, 2000), b: M(3000, 2000), width: W, net: 0 }, { layer: L.TOP, a: M(3000, 2000), b: M(3000, 3000), width: W, net: 0 }]).apply();
    if (lockMiddle) {
      const tr = doc.prims.find((p): p is PcbTrack => p.kind === 'track' && p.a.y !== p.b.y && p.a.x === mil(2000))!, rec = doc.streams.get('Tracks6')!.records[tr.src.index]!;
      const s = rec.subs[0]!.slice(); put(s, TRACK.flags1, get(s, TRACK.flags1)! & ~0x04);
      replaceRecords(doc, [{ storage: 'Tracks6', index: tr.src.index, after: { tag: rec.tag, subs: [s, ...rec.subs.slice(1)] } }]).apply();
    }
    const ed = new PcbEditor(doc);
    ed.scene();
    ed.select(doc.prims.filter((p) => p.kind === 'track').map(primKey));
    return { doc, ed };
  }
  const arcs = (doc: PcbDocument) => doc.prims.filter((p) => p.kind === 'arc' && p.component === NO_NET).length;

  it('is no corner to cut unless asked for, and is found as a locked one', () => {
    const { doc, ed } = corners(true);
    expect(doc.prims.filter((p) => p.kind === 'track' && p.locked).length).toBe(1);
    expect(copperCornerAt(doc.prims, M(2000, 1000), mil(5))).toBeNull();
    expect(copperCornerAt(doc.prims, M(2000, 1000), mil(5), undefined, true)?.locked).toBe(true);
    expect(copperCornerAt(doc.prims, M(3000, 2000), mil(5), undefined, true)?.locked).toBeUndefined();
    expect(lockedCornerAt(ed, M(2000, 1000), mil(5))?.copper.locked).toBe(true);
    expect(lockedCornerAt(ed, M(3000, 2000), mil(5))).toBeNull();
  });

  it('Fillet Selected Corners leaves them and says how many; told to, it cuts them too', () => {
    const { doc, ed } = corners(true);
    expect(lockedSelectedCorners(ed)).toBe(2);
    const r = cutSelected(ed, spec);
    expect(r).toMatchObject({ cut: 1, left: 0, locked: 2 });
    expect(arcs(doc)).toBe(1);
    // The locked track is as it was
    expect(doc.prims.some((p) => p.kind === 'track' && p.locked && p.a.x === mil(2000) && p.a.y === mil(1000) && p.b.y === mil(2000))).toBe(true);
    const b = corners(true);
    const all = cutSelected(b.ed, spec, true);
    expect(all).toMatchObject({ cut: 3, left: 0, locked: 0 });
    expect(arcs(b.doc)).toBe(3);
    // (the locked track, shortened at both ends, is still locked)
    expect(b.doc.prims.filter((p) => p.kind === 'track' && p.locked).length).toBe(1);
    // With nothing locked there is nothing to count
    const c = corners(false);
    expect(lockedSelectedCorners(c.ed)).toBe(0);
    expect(cutSelected(c.ed, spec)).toMatchObject({ cut: 3, locked: 0 });
  });
});
