import { describe, expect, it } from 'vitest';
import { readPcbDoc, writeVertices } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { PropertyBag } from '../src/formats/altium/props';
import { newPolygonProps } from '../src/formats/altium/polygonProps';
import { addPolygon, repour, repourMany, setPolygon } from '../src/model/pcbEdit';
import { pourList, pourRank, pouredBefore } from '../src/model/pour';
import { pourOrder } from '../src/model/polygonOps';
import { inPour, type PcbDocument } from '../src/model/pcb';
import { mil } from '../src/core/units';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { evalQuery, queryContext, unsupportedIn } from '../src/model/query';

/**
 * 26.233: the pour order decides which pour takes the copper where two of different nets overlap.
 * A report of 19 Dec: Bring to front did nothing for pours, since a pour was poured around the
 * copper of every other pour that was there, whatever the order. Now a pour is poured around the
 * pours before it alone, and the pours after it are poured again around it.
 */

const sq = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x: mil(x!), y: mil(y!) }));
function board(): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Pours.PcbDoc'), 'Pours.PcbDoc');
  for (const name of ['A', 'B', 'C']) doc.nets.push({ index: doc.nets.length, name, bag: PropertyBag.from({ NAME: name, VISIBLE: 'TRUE' }) });
  return doc;
}
function pour(doc: PcbDocument, net: number, outline: ReturnType<typeof sq>, layer: 'TOP' | 'BOTTOM' = 'TOP'): number {
  const i = doc.polygons.length;
  const bag = newPolygonProps(layer, net, `P${i}`, i, true);
  bag.set('REMOVEDEAD', 'FALSE'); // (nothing of its net is on the board to hold the copper)
  writeVertices(bag, outline.map((p) => ({ p })));
  addPolygon(doc, bag).apply();
  return i;
}
/** The copper area of a pour, in square mils. */
const copper = (doc: PcbDocument, i: number): number => doc.prims.reduce((s, p) => {
  if (p.kind !== 'region' || !inPour(p) || p.polygon !== i) return s;
  const a = (o: { x: number; y: number }[]) => Math.abs(o.reduce((t, v, k) => { const n = o[(k + 1) % o.length]!; return t + v.x * n.y - n.x * v.y; }, 0) / 2);
  return s + (a(p.outline) - p.holes.reduce((t, h) => t + a(h), 0)) / (mil(1) * mil(1));
}, 0);
const setRank = (doc: PcbDocument, order: number[]) => order.forEach((i, k) => { const b = doc.polygons[i]!.bag.clone(); b.set('POURINDEX', String(k)); setPolygon(doc, i, b).apply(); });

describe('pour order (26.233)', () => {
  it('a pour is poured around the pours before it, and takes the copper from the pours after it', () => {
    const doc = board();
    const big = pour(doc, 0, sq(1000, 1000, 3000, 3000)), island = pour(doc, 1, sq(1800, 1800, 2200, 2200));
    expect([pourRank(doc, big), pourRank(doc, island)]).toEqual([0, 1]);
    expect(pouredBefore(doc, big, island)).toBe(true);
    repourMany(doc, [big, island]).apply();
    // The large pour is first: it takes its whole outline and the island inside it gets nothing
    expect(copper(doc, big)).toBeCloseTo(2000 * 2000, -3);
    expect(copper(doc, island)).toBe(0);
    // The island brought to the front: it has its copper and the large pour is poured around it
    const order = pourOrder(doc, new Set([island]), true);
    expect([...order].sort((a, b) => a[1] - b[1]).map(([i]) => i)).toEqual([island, big]);
    setRank(doc, [island, big]);
    repourMany(doc, [island, big]).apply();
    expect(copper(doc, island)).toBeCloseTo(400 * 400, -3);
    expect(copper(doc, big)).toBeLessThan(2000 * 2000 - 400 * 400);
    expect(copper(doc, big)).toBeGreaterThan(2000 * 2000 - 460 * 460);
    // Sent to the back again, all is as it was
    setRank(doc, [big, island]);
    repourMany(doc, [big, island]).apply();
    expect(copper(doc, island)).toBe(0);
    expect(copper(doc, big)).toBeCloseTo(2000 * 2000, -3);
  });

  it('pouring one pour again pours the later pours that overlap it too, and no others', () => {
    const doc = board();
    const first = pour(doc, 0, sq(1000, 1000, 2000, 2000)), second = pour(doc, 1, sq(1500, 1500, 3000, 3000)), third = pour(doc, 2, sq(2800, 2800, 4000, 4000));
    const apart = pour(doc, 1, sq(6000, 6000, 7000, 7000)), below = pour(doc, 1, sq(1000, 1000, 2000, 2000), 'BOTTOM');
    expect(pourList(doc, [first])).toEqual([first, second, third]);
    expect(pourList(doc, [second])).toEqual([second, third]);
    expect(pourList(doc, [third, first])).toEqual([first, second, third]);
    expect(pourList(doc, [apart])).toEqual([apart]);
    expect(pourList(doc, [below])).toEqual([below]);
    repourMany(doc, doc.polygons.map((p) => p.index)).apply();
    const was = [first, second, third].map((i) => copper(doc, i));
    expect(was[0]).toBeCloseTo(1000 * 1000, -3);
    expect(was[1]!).toBeLessThan(1500 * 1500 - 500 * 500);
    // The first pour made smaller: poured again alone, and the second fills what it gave up
    const b = doc.polygons[first]!.bag.clone();
    writeVertices(b, sq(1000, 1000, 1400, 1400).map((p) => ({ p })));
    setPolygon(doc, first, b).apply();
    const change = repour(doc, first);
    change.apply();
    expect(copper(doc, first)).toBeCloseTo(400 * 400, -3);
    expect(copper(doc, second)).toBeGreaterThan(was[1]! + 400 * 400);
    expect(copper(doc, second)).toBeLessThanOrEqual(1500 * 1500 + 1);
    // One step back puts every pour's copper where it was; forward again, the same as before
    const now = [first, second, third].map((i) => copper(doc, i));
    change.revert();
    setPolygon(doc, first, (() => { const o = doc.polygons[first]!.bag.clone(); writeVertices(o, sq(1000, 1000, 2000, 2000).map((p) => ({ p }))); return o; })()).apply();
    expect([second, third].map((i) => copper(doc, i))).toEqual(was.slice(1));
    change.apply();
    expect([second, third].map((i) => copper(doc, i))).toEqual(now.slice(1));
  });

  it('a shelved pour is passed over, and pours of the same order are taken by their place in the file', () => {
    const doc = board();
    const a = pour(doc, 0, sq(1000, 1000, 2000, 2000)), b = pour(doc, 1, sq(1500, 1500, 3000, 3000));
    for (const i of [a, b]) { const bag = doc.polygons[i]!.bag.clone(); bag.set('POURINDEX', '0'); setPolygon(doc, i, bag).apply(); }
    expect(pouredBefore(doc, a, b)).toBe(true);
    expect(pouredBefore(doc, b, a)).toBe(false);
    const bag = doc.polygons[b]!.bag.clone(); bag.set('SHELVED', 'TRUE'); setPolygon(doc, b, bag).apply();
    expect(pourList(doc, [a])).toEqual([a]);
    repourMany(doc, [a, b]).apply();
    expect(copper(doc, b)).toBe(0);
  });

  it('read from another program\'s file, a pour without copper is poured around the copper the file came with', () => {
    const doc = board();
    const early = pour(doc, 0, sq(1000, 1000, 3000, 3000)), late = pour(doc, 1, sq(1800, 1800, 2200, 2200));
    // The later pour has copper (as a file gives it); the earlier one is poured alone
    setRank(doc, [late, early]);
    repourMany(doc, [late]).apply();
    setRank(doc, [early, late]);
    const had = copper(doc, late);
    expect(had).toBeCloseTo(400 * 400, -3);
    repourMany(doc, [early], true).apply();
    expect(copper(doc, late)).toBe(had);
    expect(copper(doc, early)).toBeLessThan(2000 * 2000 - 400 * 400);
  });
});

describe('scope words the same report\'s Messages showed as not evaluated (26.233)', () => {
  it('IsThruPin is a pad with a hole and IsSMTPin a pad without one, as IsThruPad and IsSMTPad are', () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'), ctx = queryContext(doc);
    expect(unsupportedIn('IsThruPin Or IsSMTPin')).toEqual([]);
    const pads = doc.prims.filter((p) => p.kind === 'pad');
    expect(pads.some((p) => p.kind === 'pad' && p.hole > 0) && pads.some((p) => p.kind === 'pad' && p.hole === 0)).toBe(true);
    for (const p of doc.prims) {
      expect(evalQuery('IsThruPin', p, ctx)).toBe(p.kind === 'pad' && p.hole > 0);
      expect(evalQuery('IsSMTPin', p, ctx)).toBe(evalQuery('IsSMTPad', p, ctx));
    }
  });
});
