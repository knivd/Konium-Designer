import { describe, expect, it } from 'vitest';
import { encodeFill, encodePad, readPcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { addArcs, addNet, addPrimRecords, addTracks, addVias, removePrims } from '../src/model/pcbEdit';
import { autoroute } from '../src/model/autoroute';
import { reflow } from '../src/model/reflow';
import { DEFAULT_EMC, emcCheck } from '../src/analysis/emc';
import { ReturnCost, returnFaults, returnText } from '../src/model/returnCost';
import { mil, mm } from '../src/core/units';
import { L, type LayerId } from '../src/model/layers';
import { connections, runDrc, type Connection } from '../src/model/drc';
import { planFarStitching, planReturnVias } from '../src/model/viaStitch';
import { hopBoard } from './tools/returns/board';
import type { PcbDocument, PcbTrack } from '../src/model/pcb';
import type { Vec2 } from '../src/core/geom';

/**
 * The autorouter and the copper under its tracks (26.263, model/returnCost.ts): boards of this
 * program's own with gaps in a plane, two planes, a pour, and what the router makes of them.
 */

const O = mil(1000), P = (x: number, y: number): Vec2 => ({ x: O + mm(x), y: O + mm(y) });
const PLANE2 = (L.PLANE1 + 1) as LayerId;
function board(stack: LayerId[] = [L.TOP, L.PLANE1, PLANE2, L.BOTTOM], planes: Record<string, string> = { PLANE1NETNAME: 'GND', PLANE2NETNAME: 'GND' }) {
  const doc = readPcbDoc(newPcbDocBytes('T.PcbDoc'), 'T.PcbDoc'), net: Record<string, number> = {};
  for (const n of ['GND', '+3V3', 'SIG', 'CLK']) { addNet(doc, n).apply(); net[n] = doc.nets.length - 1; }
  doc.board.copperStack = stack;
  for (const [k, v] of Object.entries(planes)) doc.board.bag!.set(k, v);
  return { doc, net };
}
const conn = (net: number, a: Vec2, b: Vec2) => ({ net, a, b }) as unknown as Connection;
/** A slot cut in a plane. */
const slot = (doc: PcbDocument, layer: LayerId, a: Vec2, b: Vec2) => addTracks(doc, [{ layer, a, b, width: mm(0.4) }]).apply();
const lay = (doc: PcbDocument, r: Awaited<ReturnType<typeof autoroute>>) => { if (r.tracks.length) addTracks(doc, r.tracks).apply(); if (r.vias.length) addVias(doc, r.vias).apply(); };
const gaps = (doc: PcbDocument) => emcCheck(doc, { ...DEFAULT_EMC, edge: false, layerChange: false, decoupling: false, stitching: false }).findings.length;
const length = (r: { tracks: { a: Vec2; b: Vec2 }[] }) => r.tracks.reduce((n, t) => n + Math.hypot(t.a.x - t.b.x, t.a.y - t.b.y), 0) / mm(1);

describe('a track and the gaps in the copper under it', () => {
  const slotted = () => { const b = board(); slot(b.doc, L.PLANE1, P(30, 10), P(30, 22)); return b; };
  it('goes round the end of a slot that is near, and straight over it when that is not asked for', async () => {
    const { doc, net } = slotted(), c = [conn(net.SIG!, P(10, 20), P(50, 20))];
    const straight = await autoroute(doc, c, { layers: [L.TOP] }), round = await autoroute(doc, c, { layers: [L.TOP], returns: true });
    expect(length(straight)).toBeCloseTo(40, 1);
    expect(length(round)).toBeGreaterThan(40.5); expect(length(round)).toBeLessThan(46);
    // Every point of it clear of the slot's place
    const over = round.tracks.find((t) => (t.a.x - P(30, 0).x) * (t.b.x - P(30, 0).x) <= 0)!, k = (P(30, 0).x - over.a.x) / (over.b.x - over.a.x);
    expect(over.a.y + k * (over.b.y - over.a.y)).toBeGreaterThan(P(0, 22).y);
    lay(doc, round); expect(gaps(doc)).toBe(0);
  });
  it('crosses a slot that would take a longer way round than the current has to go', async () => {
    const { doc, net } = board(); slot(doc, L.PLANE1, P(30, 0), P(30, 100));
    const r = await autoroute(doc, [conn(net.SIG!, P(10, 50), P(50, 50))], { layers: [L.TOP], returns: true });
    expect(r.routed).toBe(1); expect(length(r)).toBeLessThan(41);
  });
  it('a supply is not asked to: its track goes straight', async () => {
    const { doc, net } = slotted();
    const r = await autoroute(doc, [conn(net['+3V3']!, P(10, 20), P(50, 20))], { layers: [L.TOP], returns: true });
    expect(length(r)).toBeCloseTo(40, 1);
  });
  it('without a plane or a pour there is nothing to look after', () => {
    expect(ReturnCost.of(board([L.TOP, L.BOTTOM], {}).doc)).toBeNull();
  });
  it('made free-flowing, a route stays round the slot', async () => {
    const { doc, net } = slotted();
    lay(doc, await autoroute(doc, [conn(net.SIG!, P(10, 20), P(50, 20))], { layers: [L.TOP], returns: true }));
    const shaped = async (returns: boolean) => { const f = await reflow(doc, undefined, { returns }); if (!f.reshaped) return; removePrims(doc, f.remove).apply(); if (f.tracks.length) addTracks(doc, f.tracks).apply(); if (f.arcs.length) addArcs(doc, f.arcs).apply(); };
    const again = doc.prims.slice();
    await shaped(true); expect(gaps(doc)).toBe(0);
    // (not looked after, it is pulled straight over the slot)
    removePrims(doc, doc.prims.filter((p) => 'net' in p && p.net === net.SIG)).apply();
    addTracks(doc, again.filter((p): p is PcbTrack => p.kind === 'track' && p.net === net.SIG)).apply();
    await shaped(false); expect(gaps(doc)).toBeGreaterThan(0);
  });
});

describe('what the copper costs', () => {
  it('a layer change: nothing beside the same copper, a little between two layers of one net, more between two nets', () => {
    const at = (planes: Record<string, string>) => { const { doc } = board([L.TOP, L.PLANE1, L.MID1, PLANE2, L.BOTTOM], planes), r = ReturnCost.of(doc)!; const c = r.cell(P(40, 40).x, P(40, 40).y); return [r.change(0, 2, c), r.change(0, 4, c)]; };
    const same = at({ PLANE1NETNAME: 'GND', PLANE2NETNAME: 'GND' }), two = at({ PLANE1NETNAME: 'GND', PLANE2NETNAME: '+3V3' });
    expect(same[0]).toBe(0); expect(same[1]).toBeGreaterThan(0); expect(two[1]).toBeGreaterThan(3 * same[1]!);
  });
  it('from over one net\'s copper to over another\'s', () => {
    const { doc, net } = board([L.TOP, L.BOTTOM], {});
    addPrimRecords(doc, [['GND', 0, 40], ['+3V3', 40, 80]].map(([n, a, b]) => ({ storage: 'Fills6', rec: encodeFill({ layer: L.BOTTOM, a: P(a as number, 0), b: P(b as number, 60), net: net[n as string]! }) }))).apply();
    const r = ReturnCost.of(doc)!;
    expect(r.path(L.TOP, [P(10, 30), P(30, 30)])).toBe(0);
    expect(r.path(L.TOP, [P(30, 30), P(50, 30)])).toBeGreaterThan(mm(5));
  });
  it('a via that joins its hole to the ones beside it into a longer gap', () => {
    const { doc, net } = board(), v = { diameter: mm(0.6), hole: mm(0.3) }, r = ReturnCost.of(doc)!;
    expect(r.hole(P(40, 40), v)).toBe(0);
    // Four in a row, 1 mm apart: their clearances (0.5 mm round each hole) touch
    r.lay([], [0, 1, 2, 3].map((k) => ({ at: P(40 + k, 40), ...v, net: net.CLK! })));
    expect(r.hole(P(44, 40), v)).toBeGreaterThan(mm(1)); expect(r.hole(P(48, 40), v)).toBe(0);
    // A track across the row pays for the gap it has become; taken back, there is none
    expect(r.path(L.TOP, [P(41.5, 35), P(41.5, 45)])).toBeGreaterThan(mm(3));
    r.clear();
    expect(r.path(L.TOP, [P(41.5, 35), P(41.5, 45)])).toBe(0); expect(r.hole(P(44, 40), v)).toBe(0);
  });
  it('a track in the copper another layer runs over costs more than one beside it, whatever its net', async () => {
    const { doc, net } = board([L.TOP, L.BOTTOM], {});
    addPrimRecords(doc, [{ storage: 'Fills6', rec: encodeFill({ layer: L.BOTTOM, a: P(0, 0), b: P(100, 60), net: net.GND! }) }]).apply();
    const r = ReturnCost.of(doc)!;
    for (const n of [net.SIG!, net['+3V3']!]) { const c = r.for(n), a = c.cell(P(20, 20).x, P(20, 20).y); expect(c.step(1, a, a + 1, 1000)).toBeGreaterThan(c.step(0, a, a + 1, 1000)); }
    // …and leaves a slot for the layer over it
    r.lay([{ layer: L.BOTTOM, a: P(20, 10), b: P(20, 30), width: mm(0.25), net: net.CLK! }], []);
    expect(r.path(L.TOP, [P(10, 20), P(30, 20)])).toBeGreaterThan(mm(10));
    expect(r.path(L.TOP, [P(10, 40), P(30, 40)])).toBe(0);
  });
});

describe('the autorouter', () => {
  it('as it was where return paths are not looked after', async () => {
    const { doc, net } = board(); slot(doc, L.PLANE1, P(30, 10), P(30, 22));
    const c = [conn(net.SIG!, P(10, 20), P(50, 20)), conn(net.CLK!, P(10, 24), P(50, 14))];
    const a = await autoroute(doc, c), b = await autoroute(doc, c, { returns: false });
    expect(b.tracks).toEqual(a.tracks); expect(b.vias).toEqual(a.vias);
  });
  it('a route that is in the plane\'s way is a gap to the next one', async () => {
    const { doc, net } = board([L.TOP, L.BOTTOM], {});
    addPrimRecords(doc, [{ storage: 'Fills6', rec: encodeFill({ layer: L.BOTTOM, a: P(0, 0), b: P(100, 60), net: net.GND! }) }]).apply();
    // CLK is held to the bottom and goes first; SIG on the top, its straight way over the slot's end
    const r = await autoroute(doc, [conn(net.CLK!, P(30, 10), P(30, 21)), conn(net.SIG!, P(10, 20), P(50, 20))], { returns: true, rank: (c) => (c.net === net.CLK ? 0 : 1), how: (c) => ({ layers: [c.net === net.CLK ? L.BOTTOM : L.TOP], vias: 'none' }) });
    const sig = r.tracks.filter((t) => t.net === net.SIG) as unknown as PcbTrack[];
    expect(r.routed).toBe(2); expect(length({ tracks: sig })).toBeGreaterThan(40.3);
  });
});

describe('what is left, in words', () => {
  it('counts the nets over gaps, the crossings and the layer changes of the nets asked for', async () => {
    const { doc, net } = board([L.TOP, L.PLANE1, PLANE2, L.BOTTOM], { PLANE1NETNAME: 'GND', PLANE2NETNAME: '+3V3' });
    slot(doc, L.PLANE1, P(20, 5), P(20, 35));
    addTracks(doc, [{ layer: L.TOP, a: P(10, 20), b: P(30, 20), width: mm(0.2), net: net.SIG }, { layer: L.BOTTOM, a: P(30, 20), b: P(60, 20), width: mm(0.2), net: net.SIG }]).apply();
    addVias(doc, [{ at: P(30, 20), diameter: mm(0.6), hole: mm(0.3), net: net.SIG }]).apply();
    const f = returnFaults(doc);
    expect([f.gaps, f.splits, f.changes, f.said.length]).toEqual([1, 0, 1, 2]);
    expect(returnText(f)).toBe('Return paths: 1 net runs over a gap in the copper under it; 1 layer change has no way back for its return current close by');
    expect(returnFaults(doc, new Set([net.CLK!])).said).toEqual([]); expect(returnText(returnFaults(doc, new Set([net.CLK!])))).toBe('');
  });
});

/* ── 26.264: vias for the return current ── */
describe('a via of the copper\'s own net beside a layer change', () => {
  const two = (over: string) => {
    // Ground poured on both layers (fills), or the bottom of another net
    const { doc, net } = board([L.TOP, L.BOTTOM], {});
    addPrimRecords(doc, [[L.TOP, 'GND'], [L.BOTTOM, over]].map(([l, n]) => ({ storage: 'Fills6', rec: encodeFill({ layer: l as LayerId, a: P(0, 0), b: P(100, 60), net: net[n as string]! }) }))).apply();
    return { doc, net, r: ReturnCost.of(doc)! };
  };
  it('is asked for between two layers of one net, not beside one layer\'s copper, nor between two nets', () => {
    const g = two('GND'), s = two('+3V3'), at = P(40, 30);
    expect(g.r.wayBack(L.TOP, L.BOTTOM, at, mil(50))).toEqual({ net: g.net.GND, layers: [1, 0] });
    expect(s.r.wayBack(L.TOP, L.BOTTOM, at, mil(50))).toBeNull();
    const { doc } = board([L.TOP, L.PLANE1, L.MID1, PLANE2, L.BOTTOM]), r = ReturnCost.of(doc)!;
    expect(r.wayBack(L.TOP, L.MID1, at, mil(50))).toBeNull(); expect(r.wayBack(L.TOP, L.BOTTOM, at, mil(50))).not.toBeNull();
  });
  it('is set by the autorouter near enough for the EMC check, clear of everything, once for changes side by side', async () => {
    const { doc, net } = board([L.TOP, L.PLANE1, PLANE2, L.BOTTOM]);
    // Held to one layer at each end: a change is needed
    addPrimRecords(doc, [[10, 20, net.SIG!, L.TOP], [60, 20, net.SIG!, L.BOTTOM], [10, 24, net.CLK!, L.TOP], [60, 24, net.CLK!, L.BOTTOM]].map(([x, y, n, l], k) => ({ storage: 'Pads6', rec: encodePad({ name: String(k + 1), layer: l as LayerId, at: P(x!, y!), w: mm(1), h: mm(1), shape: 'rect', net: n! }) }))).apply();
    const c = [conn(net.SIG!, P(10, 20), P(60, 20)), conn(net.CLK!, P(10, 24), P(60, 24))];
    const r = await autoroute(doc, c, { returns: true }), gnd = r.vias.filter((v) => v.net === net.GND), sig = r.vias.filter((v) => v.net !== net.GND);
    expect(r.routed).toBe(2); expect(sig.length).toBe(2); expect(r.wayBack).toBe(gnd.length); expect(gnd.length).toBeGreaterThanOrEqual(1); expect(r.noWayBack).toBe(0);
    for (const v of sig) expect(Math.min(...gnd.map((g) => Math.hypot(g.at.x - v.at.x, g.at.y - v.at.y)))).toBeLessThanOrEqual(mil(120));
    lay(doc, r); expect(returnFaults(doc).changes).toBe(0);
    expect(runDrc(doc, new Set(['Clearance', 'ShortCircuit', 'HoleToHoleClearance'])).violations).toEqual([]);
    // (not looked after: none is set)
    expect((await autoroute(board([L.TOP, L.PLANE1, PLANE2, L.BOTTOM]).doc, c)).wayBack).toBe(0);
  });
  it('ground copper far from any via is joined where it is farthest', () => {
    const { doc, net } = two('GND');
    // Vias all over but for one corner
    const at: Vec2[] = []; for (let x = 4; x < 100; x += 9) for (let y = 4; y < 60; y += 9) if (x < 76 || y < 36) at.push(P(x, y));
    addVias(doc, at.map((p) => ({ at: p, diameter: mm(0.6), hole: mm(0.3), net: net.GND }))).apply();
    const far = () => emcCheck(doc, { ...DEFAULT_EMC, gaps: false, edge: false, layerChange: false, decoupling: false }).findings.length;
    expect(far()).toBeGreaterThan(0);
    for (let n = 0; n < 12; n++) { const v = planFarStitching(doc); if (!v.length) break; addVias(doc, v).apply(); }
    expect(far()).toBe(0); expect(runDrc(doc, new Set(['Clearance', 'ShortCircuit', 'HoleToHoleClearance'])).violations).toEqual([]);
  });
});

describe('what the EMC check found, set right (26.265)', () => {
  it('sets a via beside each layer change that has none within reach, and the check then finds nothing', () => {
    const doc = hopBoard(), r = connections(doc), gnd = doc.nets.findIndex((n) => n.name === 'GND');
    return autoroute(doc, r, { returns: false }).then((a) => {
      addTracks(doc, a.tracks).apply(); addVias(doc, a.vias).apply();
      const setup = { ...DEFAULT_EMC, edge: false, decoupling: false }, was = emcCheck(doc, setup);
      expect(was.findings.filter((f) => f.kind === 'layerChange' && f.via?.net === gnd).length).toBe(6);
      const plan = planReturnVias(doc, was, setup.returnVia);
      expect(plan.noRoom).toBe(0);
      expect(plan.vias.length).toBeGreaterThan(1); expect(plan.vias.length).toBeLessThan(6);
      expect(plan.vias.every((v) => v.net === gnd)).toBe(true);
      addVias(doc, plan.vias).apply();
      expect(emcCheck(doc, setup).findings.filter((f) => f.kind === 'layerChange' || f.kind === 'gap')).toEqual([]);
      expect(runDrc(doc).violations.map((v) => v.message)).toEqual([]);
    });
  });
});
