/**
 * Keep-outs and the pads they reach, as the desktop software's own check has them (its report on a board made from blocks,
 * 30 Dec 2026: a keep-out region round a connector's pegs and round the screws' holes against the pads in and beside it), and
 * the boards made from blocks since: rings that stay clear of the hole, and a rule for holes without copper in them.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { newRule, ruleKind, rulePriority } from '../src/formats/altium/rules';
import { oneRing } from '../src/formats/features';
import { EXPORTERS } from '../src/formats/exporters';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { pointInPoly, type Vec2 } from '../src/core/geom';
import { mm } from '../src/core/units';
import { L, type LayerId } from '../src/model/layers';
import { distance, copperShapes, runDrc } from '../src/model/drc';
import { NO_NET, inPour, type PcbDocument, type PcbPad, type PcbPrim, type PcbRegion, type PcbTrack } from '../src/model/pcb';
import type { FootprintFinder } from '../src/model/pcbEco';
import { makeBoard, type BoardMade } from '../src/design/board';
import { compiled } from '../src/design/check';
import { compose } from '../src/design/compose';
import { blockLibrary } from '../src/design/library';
import { loadBlockParts } from '../src/design/parts';

const P = (x: number, y: number): Vec2 => ({ x: 10_000_000 + mm(x), y: 10_000_000 + mm(y) }), src = (storage: string) => ({ storage, index: -1 });
const ring = (x: number, y: number, r: number): Vec2[] => Array.from({ length: 32 }, (_, k) => P(x + r * Math.cos(k * Math.PI / 16), y + r * Math.sin(k * Math.PI / 16)));
const add = (doc: PcbDocument, ...p: PcbPrim[]) => { doc.prims = [...doc.prims, ...p]; return doc.prims.length - p.length; };
const region = (outline: Vec2[], o: Partial<PcbRegion> = {}): PcbRegion => ({ kind: 'region', src: src('Regions6'), layer: L.KEEPOUT, outline, holes: [], regionKind: 0, boardCutout: false, net: NO_NET, polygon: NO_NET, component: NO_NET, locked: false, keepout: false, ...o });
const st = (w: number, h = w, shape: 'rect' | 'round' = 'rect') => ({ w: mm(w), h: mm(h), shape, cornerPct: 0 });
const pad = (x: number, y: number, w: number, o: Partial<PcbPad> = {}): PcbPad => ({ kind: 'pad', src: src('Pads6'), name: '1', layer: L.TOP, at: P(x, y), rotation: 0, top: st(w), mid: st(w), bot: st(w), hole: 0, plated: true, net: NO_NET, component: NO_NET, locked: false, ...o } as PcbPad);
/** A hole and no copper: a screw's, a peg's. */
const bare = (x: number, y: number, d: number, o: Partial<PcbPad> = {}): PcbPad => pad(x, y, d, { layer: L.MULTI, hole: mm(d), plated: false, top: st(d, d, 'round'), mid: st(d, d, 'round'), bot: st(d, d, 'round'), ...o });
const track = (a: [number, number], b: [number, number], net: number, layer: LayerId = L.TOP, width = 0.2): PcbTrack => ({ kind: 'track', src: src('Tracks6'), layer, a: P(...a), b: P(...b), width: mm(width), net, component: NO_NET, polygon: NO_NET, locked: false, keepout: false });
/** The demo's nets, parts and layers with nothing on the board, and one clearance rule. */
const board = (set: Record<string, string> = {}): PcbDocument => { const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'); doc.prims = []; const r = newRule('Clearance', 'Clearance', 1); for (const [k, v] of Object.entries({ GAP: '0.16mm', GENERICCLEARANCE: '0.16mm', ...set })) r.bag.set(k, v); doc.rules = [r]; return doc; };
const found = (doc: PcbDocument) => runDrc(doc, new Set(['Clearance'])).violations.map((v) => /\((.*?) </.exec(v.message)![1]!);

describe('a keep-out and the pads it reaches', () => {
  it('a hole in one is a collision, plated or not, on a net or on none', () => {
    const doc = board(); add(doc, region(ring(5, 5, 3.2)), bare(5, 5, 3.2)); expect(found(doc)).toEqual(['Collision']);
    const two = board(); add(two, region(ring(5, 5, 3.2)), pad(5, 5, 2, { layer: L.MULTI, hole: mm(1), net: 1 })); expect(found(two)).toEqual(['Collision']);
  });
  it('one round a hole that stays clear of it is none, and still keeps tracks out', () => {
    const doc = board(); add(doc, region(ring(5, 5, 3.2), { holes: [ring(5, 5, 1.9).reverse()] }), bare(5, 5, 3.2)); expect(found(doc)).toEqual([]);
    add(doc, track([8.3, 2], [8.3, 8], 1)); expect(found(doc)).toHaveLength(1);
  });
  it("a part's own keeps out its own pads too: both the peg in it and the contact beside it", () => {
    const doc = board(); add(doc, region(ring(5, 5, 0.4), { component: 0 }), bare(5, 5, 0.6, { component: 0 }), pad(6, 5, 1, { component: 0, net: 1 }));
    expect(found(doc)).toEqual(['Collision', expect.stringMatching(/^(0\.1mm|3\.9\d*mil)$/)]);
  });
  it('one that lets pads be lets them be', () => {
    const doc = board(); add(doc, region(ring(5, 5, 0.4), { component: 0, keepout: true, keepoutRestrictions: 0x07 }), bare(5, 5, 0.6, { component: 0 }), pad(6, 5, 1, { component: 0, net: 1 })); expect(found(doc)).toEqual([]);
  });
  it('copper on no net beside one is left alone, as before', () => {
    const doc = board(); add(doc, region(ring(5, 5, 0.4)), pad(6, 5, 1), track([4.5, 3], [4.5, 7], NO_NET)); expect(found(doc)).toEqual([]);
  });
});

describe('a hole without copper in it', () => {
  it('is a pad to a clearance rule, and one of its own can ask for more', () => {
    const near = [bare(5, 5, 0.6), track([5.6, 3], [5.6, 7], 1)] as const;   // 0.2 mm apart
    const doc = board(); add(doc, ...near); expect(found(doc)).toEqual([]);
    const wide = board({ GAP: '0.25mm', GENERICCLEARANCE: '0.25mm' }); add(wide, ...near); expect(found(wide)).toHaveLength(1);
    const own = board({ PRIORITY: '2' }), r = newRule('Clearance', 'Holes', 1); for (const [k, v] of Object.entries({ GAP: '0.25mm', GENERICCLEARANCE: '0.25mm', SCOPE1EXPRESSION: "IsThruPin And (PadIsPlated = 'False')", SCOPE2EXPRESSION: 'Not IsPad' })) r.bag.set(k, v); own.rules = [...own.rules, r];
    add(own, ...near, pad(5, 6, 1, { net: 1 }), pad(8, 5, 1, { layer: L.MULTI, hole: mm(0.6), net: 2 }), track([8.8, 3], [8.8, 7], 1)); expect(found(own)).toHaveLength(1);   // the hole and the track; not its neighbour pad, nor a plated hole
  });
});

describe('a board made from blocks', () => {
  let m: BoardMade; beforeAll(async () => {
    await loadBlockParts(); const c = compose([{ block: 'usb-c', values: { data: false } }, { block: 'charger-li', values: { charge: 0.45 } }]); expect(c.faults).toEqual([]);
    const lib = readPcbLib(blockLibrary(c.file!, 'Sheet.PcbLib'), 'Sheet.PcbLib'), find: FootprintFinder = (n) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === n.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
    m = await makeBoard(c, compiled(c.file!, 'Sheet.SchDoc'), find, 'Charger.PcbDoc');
  }, 120000);
  const holes = () => m.doc.prims.filter((p): p is PcbPad => p.kind === 'pad' && p.hole > 0 && !p.plated);
  const outs = () => m.doc.prims.filter((p): p is PcbRegion => p.kind === 'region' && p.layer === L.KEEPOUT);
  it('has no fault, and a keep-out for each screw that stays clear of its hole', () => {
    expect([m.faults, m.open]).toEqual([[], 0]); expect(holes().length).toBe(6); expect(outs().length).toBe(4);
    for (const r of outs()) { expect(r.component).toBe(NO_NET); expect(r.holes).toHaveLength(1); const h = holes().find((p) => pointInPoly(p.at, r.outline))!; expect(distance({ t: 'poly', pts: r.outline, holes: r.holes }, { t: 'circle', c: h.at, r: h.hole / 2 })).toBeGreaterThan(mm(0.25)); }
  });
  it('keeps every track, via and pour a quarter of a millimetre from them, by a rule that says so', () => {
    const rules = m.doc.rules.filter((r) => ruleKind(r) === 'Clearance').sort((a, b) => rulePriority(a) - rulePriority(b)); expect(rules.map((r) => r.bag.get('SCOPE1EXPRESSION'))).toEqual(["IsThruPin And (PadIsPlated = 'False')", 'All']);
    const copper = copperShapes(m.doc).filter((s) => !s.role && m.doc.prims[s.prim]!.kind !== 'pad'); expect(copper.some((s) => inPour(m.doc.prims[s.prim]!))).toBe(true);
    for (const h of holes()) expect(Math.min(...copper.map((s) => distance(s.g, { t: 'circle', c: h.at, r: h.hole / 2 })))).toBeGreaterThan(mm(0.249));
  });
});

describe('a keep-out with a hole in it, in other tools\' files', () => {
  it('is one ring round the hole, not an area over it', () => {
    const r = { outline: ring(5, 5, 3), holes: [ring(5, 5, 1)] }, one = oneRing(r); expect(pointInPoly(P(5, 5), one)).toBe(false); expect(pointInPoly(P(7, 5.2), one)).toBe(true); expect(pointInPoly(P(3, 5.2), one)).toBe(true); expect(oneRing({ outline: r.outline, holes: [] })).toBe(r.outline);
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'); add(doc, region(r.outline, { holes: r.holes }));
    for (const id of ['kicad', 'pads', 'easyeda', 'specctra']) {
      const f = EXPORTERS.find((e) => e.id === id)!.run({ name: 'X', sheets: [], board: doc, schLibs: [], pcbLibs: [], hierarchyMode: 0, variables: [] }).files.map((x) => new TextDecoder().decode(x.bytes)).join('\n');
      const solid = { ...doc, prims: [...doc.prims.slice(0, -1), region(r.outline)] }; const g = EXPORTERS.find((e) => e.id === id)!.run({ name: 'X', sheets: [], board: solid, schLibs: [], pcbLibs: [], hierarchyMode: 0, variables: [] }).files.map((x) => new TextDecoder().decode(x.bytes)).join('\n');
      expect(f.length - g.length, id).toBeGreaterThan(300);   // the hole's own corners are there
    }
  });
});
