/**
 * 26.221: copper balance. Each copper layer's copper as a share of the board, set beside its
 * partner about the middle of the stack; the layer that falls short brought up to its partner by
 * a hatched pour of its own, which is one object of the board (removed, undone and saved as one).
 */
import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc, writeVertices } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { BALANCE_RULE, balanceCopper, balancePolygons, balanceText, copperBalance, removeBalance, shortLayers, type BalanceOptions } from '../src/analysis/copperBalance';
import { runDrc } from '../src/model/drc';
import { repour, setPolygon } from '../src/model/pcbEdit';
import { L } from '../src/model/layers';
import { NO_NET } from '../src/model/pcb';
import { mil } from '../src/core/units';

const OPT: BalanceOptions = { limit: 0.1, width: mil(8), clearance: mil(20), edge: mil(20), net: NO_NET };
const board = () => { const ed = new PcbEditor(readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc')); ed.scene(); return ed; };

describe('copper balance: the report (26.221)', () => {
  it('each copper layer\'s share of the board, the top beside the bottom, and a map of where each is bare', () => {
    const { doc } = board();
    const r = copperBalance(doc)!;
    expect(r.layers.map((l) => l.layer)).toEqual([L.TOP, L.BOTTOM]);
    const [top, bottom] = r.layers as [typeof r.layers[0], typeof r.layers[0]];
    expect([top.partner, bottom.partner]).toEqual([L.BOTTOM, L.TOP]);
    // The demo board: a few tracks and pads on top, a ground pour over most of the bottom
    expect(top.share).toBeGreaterThan(0.02);
    expect(top.share).toBeLessThan(0.25);
    expect(bottom.share).toBeGreaterThan(0.6);
    expect(bottom.share).toBeLessThan(0.95);
    // The board is 40 by 25 mm
    expect(r.boardArea / (393_700.79 ** 2)).toBeGreaterThan(990);
    expect(r.boardArea / (393_700.79 ** 2)).toBeLessThan(1010);
    // The map: every tile on the board between nought and one, and the top's mostly bare where the bottom's is mostly copper
    expect(top.tiles).toHaveLength(r.cols * r.rows);
    expect(top.tiles.every((t) => t === -1 || (t >= 0 && t <= 1))).toBe(true);
    const bare = (t: number[]) => t.filter((x) => x >= 0 && x < 0.1).length / t.filter((x) => x >= 0).length;
    expect(bare(top.tiles)).toBeGreaterThan(0.5);
    expect(bare(bottom.tiles)).toBeLessThan(0.3);
    expect(top.balancing + bottom.balancing).toBe(0);
    // The top falls short of the bottom by more than ten points: it is the one to bring up, to the bottom's share
    expect(shortLayers(r, 0.1)).toEqual([{ layer: L.TOP, name: top.name, share: top.share, target: bottom.share }]);
    expect(shortLayers(r, 0.9)).toEqual([]);
    const text = balanceText(r, 0.1, (a) => `${(a / 393_700.79 ** 2).toFixed(0)} mm2`);
    expect(text).toMatch(/Board area: 1000 mm2/);
    expect(text).toMatch(/Top Layer\s+\d+\.\d %\s+Bottom Layer\s+-\d+\.\d\s+short of its partner/);
  });
});

describe('copper balance: the layer that falls short is brought up to its partner (26.221)', () => {
  it('by a hatched pour named for its layer, with a Clearance rule of its own; the pair is then within the limit', () => {
    const ed = board(), doc = ed.doc;
    const before = copperBalance(doc)!;
    const rules0 = doc.rules.length, polys0 = doc.polygons.length;
    let done: ReturnType<typeof balanceCopper> | null = null;
    ed.undo.transact('Balance copper', (tx) => { done = balanceCopper(doc, OPT, (c) => tx.add(c)); });
    const d = done!;
    expect(d.layers).toHaveLength(1);
    expect(d.layers[0]).toMatchObject({ layer: L.TOP, solid: false });
    const after = copperBalance(doc)!;
    const [top, bottom] = after.layers as [typeof after.layers[0], typeof after.layers[0]];
    // The bottom is three quarters copper: more than a hatch that can be made covers (its gaps as wide as its tracks), so the
    // top comes as near as that hatch brings it, which is within the limit; and what it reached is said as it is
    expect(d.layers[0]!.grid).toBe(mil(16));
    expect(bottom.share - top.share).toBeGreaterThan(0.02);
    expect(bottom.share - top.share).toBeLessThan(OPT.limit);
    expect(shortLayers(after, OPT.limit)).toEqual([]);
    expect(Math.abs(d.layers[0]!.after - top.share)).toBeLessThan(0.005);
    expect(bottom.share).toBeCloseTo(before.layers[1]!.share, 6);
    expect(top.balancing).toBeGreaterThan(0.3);
    // One pour, on the top layer, hatched, on no net, named Balance_L1; its rule first among the Clearance rules
    expect(balancePolygons(doc)).toEqual([polys0]);
    const poly = doc.polygons[polys0]!;
    expect([poly.name, poly.layer, poly.hatch, poly.net]).toEqual(['Balance_L1', L.TOP, '90Degree', NO_NET]);
    expect(doc.rules).toHaveLength(rules0 + 1);
    const rule = doc.rules.find((r) => r.bag.get('NAME') === BALANCE_RULE)!;
    expect([rule.bag.get('SCOPE1EXPRESSION'), rule.bag.get('PRIORITY'), rule.bag.get('GAP')]).toEqual(["InNamedPolygon('Balance_L1')", '1', '20mil']);
    // The board still passes its rules: the balancing copper keeps its distance
    const v = runDrc(doc, new Set(['Clearance', 'ShortCircuit'])).violations;
    expect(v.map((x) => x.message)).toEqual([]);
    // It is copper of the pour: tracks that belong to the polygon
    expect(doc.prims.filter((p) => p.kind === 'track' && p.polygon === polys0).length).toBeGreaterThan(20);
    // Kept in the file as the hatched polygon it is
    const again = readPcbDoc(writePcbDoc(doc), 'Demo.PcbDoc');
    expect(again.polygons.map((p) => p.name)).toContain('Balance_L1');
    expect(Math.abs(copperBalance(again)!.layers[0]!.share - top.share)).toBeLessThan(0.005);
    // One undo takes it all off
    ed.undo.undo();
    expect([doc.polygons.length, doc.rules.length, balancePolygons(doc)]).toEqual([polys0, rules0, []]);
    expect(copperBalance(doc)!.layers[0]!.share).toBeCloseTo(before.layers[0]!.share, 6);
  });

  it('a partner within a hatch\'s reach is met to a point: the hatch is as open as it takes', () => {
    const ed = board(), doc = ed.doc;
    // The bottom's pour made to cover half the board: the bottom is then about four tenths copper
    const O = doc.polygons[0]!.vertices[0]!.p, far = doc.polygons[0]!.vertices[2]!.p;
    const bag = doc.polygons[0]!.bag.clone();
    writeVertices(bag, [{ p: O }, { p: { x: Math.round((O.x + far.x) / 2), y: O.y } }, { p: { x: Math.round((O.x + far.x) / 2), y: far.y } }, { p: { x: O.x, y: far.y } }]);
    ed.undo.transact('Halve the pour', (tx) => { tx.add(setPolygon(doc, 0, bag)); tx.add(repour(doc, 0)); });
    const before = copperBalance(doc)!;
    expect(before.layers[1]!.share).toBeGreaterThan(0.3);
    expect(before.layers[1]!.share).toBeLessThan(0.5);
    let done: ReturnType<typeof balanceCopper> | null = null;
    ed.undo.transact('Balance copper', (tx) => { done = balanceCopper(doc, OPT, (c) => tx.add(c)); });
    const l = done!.layers[0]!;
    expect(l).toMatchObject({ layer: L.TOP, solid: false });
    // (more open than the closest hatch there is)
    expect(l.grid).toBeGreaterThan(mil(20));
    const after = copperBalance(doc)!;
    expect(Math.abs(after.layers[1]!.share - after.layers[0]!.share)).toBeLessThan(0.01);
    expect(Math.abs(l.after - l.target)).toBeLessThan(0.006);
  });

  it('done again it replaces what it made; taken off, the pour and its rule are gone and the other rules stand as they were', () => {
    const ed = board(), doc = ed.doc;
    const order0 = doc.rules.filter((r) => r.bag.get('RULEKIND') === 'Clearance').map((r) => [r.bag.get('NAME'), r.bag.get('PRIORITY')]);
    ed.undo.transact('Balance copper', (tx) => { balanceCopper(doc, OPT, (c) => tx.add(c)); });
    const first = copperBalance(doc)!.layers[0]!.share;
    let again: ReturnType<typeof balanceCopper> | null = null;
    ed.undo.transact('Balance copper', (tx) => { again = balanceCopper(doc, { ...OPT, width: mil(12) }, (c) => tx.add(c)); });
    expect(again!.replaced).toBe(1);
    expect(balancePolygons(doc)).toHaveLength(1);
    expect(Math.abs(copperBalance(doc)!.layers[0]!.share - first)).toBeLessThan(0.03);
    expect(doc.polygons[balancePolygons(doc)[0]!]!.bag.get('TRACKWIDTH')).toBe('12mil');
    let n = 0;
    ed.undo.transact('Remove balancing copper', (tx) => { n = removeBalance(doc, (c) => tx.add(c)); });
    expect(n).toBe(1);
    expect(balancePolygons(doc)).toEqual([]);
    expect(doc.rules.some((r) => r.bag.get('NAME') === BALANCE_RULE)).toBe(false);
    expect(doc.rules.filter((r) => r.bag.get('RULEKIND') === 'Clearance').map((r) => [r.bag.get('NAME'), r.bag.get('PRIORITY')])).toEqual(order0);
    expect(doc.prims.some((p) => p.kind === 'track' && p.layer === L.TOP && p.polygon !== NO_NET)).toBe(false);
  });

  it('layers within the limit are left alone, and where there is little room a solid pour comes as near as it can', () => {
    const ed = board(), doc = ed.doc;
    let none: ReturnType<typeof balanceCopper> | null = null;
    ed.undo.transact('Balance copper', (tx) => { none = balanceCopper(doc, { ...OPT, limit: 0.95 }, (c) => tx.add(c)); });
    expect(none!.layers).toEqual([]);
    expect(ed.undo.canUndo).toBe(false);
    // A clearance so wide that there is little room: the pour is solid, and what it reaches is said to be short of the target
    let wide: ReturnType<typeof balanceCopper> | null = null;
    ed.undo.transact('Balance copper', (tx) => { wide = balanceCopper(doc, { ...OPT, clearance: mil(150), edge: mil(100) }, (c) => tx.add(c)); });
    const w = wide!.layers[0]!;
    expect(w.solid).toBe(true);
    expect(w.after).toBeLessThan(w.target);
    expect(w.after).toBeGreaterThan(w.before + 0.05);
  });
});
