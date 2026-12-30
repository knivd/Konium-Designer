/**
 * From a design made of blocks to a board (R35, 26.275): src/design/board.ts places and routes it by what the blocks know of
 * their layout; the router's own tracks give way at a price (src/model/contest.ts); labels and designators stand where they can
 * be read (src/model/silkPlace.ts). And what was put right in the parts of the program it uses.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeFill, encodePad, readPcbDoc, writePcbDoc, writeVertices } from '../src/formats/altium/pcbdoc';
import { bomLines, jlcBomCsv, lineChoices, linesByNumber } from '../src/model/activeBom';
import { bomItems, defaultBomSetup } from '../src/model/bom';
import { buyOf, resistanceCode } from '../src/design/numbers';
import { exportBoard } from '../src/formats/kicad/exportPcb';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { newPolygonProps } from '../src/formats/altium/polygonProps';
import { ruleKind, ruleLength } from '../src/formats/altium/rules';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { L, type LayerId } from '../src/model/layers';
import { NO_NET, type PcbDocument, type PcbText } from '../src/model/pcb';
import { addNet, addPads, addPolygon, addPrimRecords, addTracks, removePrims, repour, replaceRules } from '../src/model/pcbEdit';
import { autoroute } from '../src/model/autoroute';
import { Contest } from '../src/model/contest';
import { connections, runDrc } from '../src/model/drc';
import { FAB_PROFILES, checkAgainstProfile } from '../src/model/fabProfiles';
import { partFacts, toUnits } from '../src/model/layoutPlan';
import { readStack } from '../src/model/pcbStack';
import { planStitching } from '../src/model/viaStitch';
import type { FootprintFinder } from '../src/model/pcbEco';
import { mm } from '../src/core/units';
import { boardRules, makeBoard, widthFor, type BoardMade, type BoardOptions } from '../src/design/board';
import { layoutOf } from '../src/design/layout';
import { BLOCKS, VARIANTS } from '../src/design/blocks';
import { defaults } from '../src/design/block';
import { compiled } from '../src/design/check';
import { compose, type Ask, type Composed } from '../src/design/compose';
import { EXAMPLES } from '../src/design/examples';
import { blockLibrary } from '../src/design/library';
import { loadBlockParts } from '../src/design/parts';

beforeAll(async () => { await loadBlockParts(); });
const segDist = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };

const CHARGER: Ask[] = [{ block: 'usb-c', title: 'USB-C power', values: { data: false } }, { block: 'charger-li', title: 'Cell charger', values: { charge: 0.45 } }];
const made = async (asks: Ask[], name: string, o: BoardOptions = {}): Promise<{ c: Composed; m: BoardMade }> => {
  const c = compose(asks); expect(c.faults).toEqual([]);
  const lib = readPcbLib(blockLibrary(c.file!, 'Sheet.PcbLib'), 'Sheet.PcbLib'), find: FootprintFinder = (n) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === n.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
  return { c, m: await makeBoard(c, compiled(c.file!, 'Sheet.SchDoc'), find, name, o) };
};
const example = (name: string) => EXAMPLES.find((e) => e.name === name)!.asks;
const boxOf = (doc: PcbDocument, ref: string) => partFacts(doc).find((f) => f.designator === ref)!.box!;
const refsOf = (c: Composed, block: string) => new Map(c.placed.find((p) => p.block.id === block)!.parts.map((p) => [p.own, p.ref]));
const texts = (doc: PcbDocument) => doc.prims.filter((p): p is PcbText => p.kind === 'text' && !p.hidden);

describe('what the blocks know of their layout', () => {
  it('its main part and those at an edge are there in every variant, all else it names in one of them at least', () => {
    for (const b of BLOCKS) {
      const all = new Set<string>(), nets = new Set<string>(), named = new Set<string>(), said = new Set<string>();
      for (const v of VARIANTS[b.id] ?? [{}]) {
        const vals = defaults(b, v), c = b.make(vals), own = new Set(c.parts.map((p) => p.ref)), l = b.layout?.(vals, own) ?? layoutOf(b.id, vals, own), of = `${b.id} ${JSON.stringify(v)}`;
        for (const r of own) all.add(r); for (const n of Object.keys(c.nets)) nets.add(n);
        for (const r of [l.main, ...(l.edges?.parts ?? []), ...(l.feels ? [l.feels] : []), ...(l.hot ? [l.hot] : [])]) expect(own.has(r), `${of}: ${r}`).toBe(true);
        for (const [r, to, d] of l.near) { named.add(r).add(to.split('.')[0]!); expect(d).toBeGreaterThan(0); } for (const n of [...(l.short ?? []), ...Object.keys(l.carries ?? {})]) said.add(n);
      }
      expect([...named].filter((r) => !all.has(r)), b.id).toEqual([]); expect([...said].filter((n) => !nets.has(n)), b.id).toEqual([]);
    }
  });
});

describe('a board from a design', () => {
  it('comes out whole and clean: every connection routed, nothing broken, screws and labels in their places', async () => {
    const { c, m } = await made(example('Two Rails from 12 V'), 'Two Rails.PcbDoc'), doc = m.doc, dc = refsOf(c, 'dc-in');
    expect(m.left).toEqual([]); expect(m.open).toBe(0); expect(m.faults.map((v) => v.message)).toEqual([]); expect(m.tries).toBe(1); expect(m.layers).toBe(2);
    expect(doc.components.length).toBe(c.parts);
    // It is saved and read again as it is
    const back = readPcbDoc(writePcbDoc(doc), 'Two Rails.PcbDoc'); expect(connections(back)).toEqual([]); expect(runDrc(back).violations).toEqual([]);
    // The supply comes in at the left, its contacts named beside it
    const o = { x: Math.min(...doc.board.outline.map((p) => p.x)), y: Math.min(...doc.board.outline.map((p) => p.y)) }, j = boxOf(doc, dc.get('J1')!);
    expect((j.minX - o.x) / toUnits(1)).toBeLessThan(2); expect(texts(doc).some((t) => t.text === '12 V IN')).toBe(true);
    // Four holes for M3 with nothing under their heads
    const holes = doc.prims.flatMap((p) => (p.kind === 'pad' && p.component === NO_NET && p.hole ? [p] : [])); expect(holes.length).toBe(4);
    for (const h of holes) for (const p of doc.prims) if (p.kind === 'track' && p.net !== NO_NET) expect(segDist(h.at, p.a, p.b) - p.width / 2).toBeGreaterThanOrEqual(toUnits(3.2) - 2);
    // Supplies as wide as their amperes ask, at least on the most of their way
    const rail = c.rails.find((r) => r.net === '5V')!, need = toUnits(widthFor(rail.takes.mean)), n = doc.nets.findIndex((x) => x.name === '5V'); let wide = 0, all = 0;
    for (const p of doc.prims) if (p.kind === 'track' && p.net === n) { const l = Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y); all += l; if (p.width >= need) wide += l; }
    expect(wide / all).toBeGreaterThan(0.7);
    // Ground on both sides
    expect(doc.polygons.map((p) => [doc.nets[p.net]?.name, p.layer]).sort()).toEqual([['GND', L.TOP], ['GND', L.BOTTOM]].sort());
  }, 120_000);

  it('a radio looks out over the top edge with no copper under its antenna, and the thermometer stands off what is hot', async () => {
    const { c, m } = await made(example('Wi-Fi Climate Sensor'), 'Climate.PcbDoc'), doc = m.doc, u = refsOf(c, 'mcu-esp32-s3').get('U1')!, b = boxOf(doc, u), top = Math.max(...doc.board.outline.map((p) => p.y));
    expect(m.open).toBe(0); expect(m.faults.map((v) => v.message)).toEqual([]);
    expect(b.maxY).toBeGreaterThan(top - toUnits(1));
    const anten = { minX: b.minX, maxX: b.maxX, minY: b.maxY - toUnits(5.5), maxY: b.maxY }, inside = (p: { x: number; y: number }) => p.x > anten.minX && p.x < anten.maxX && p.y > anten.minY && p.y < anten.maxY;
    for (const p of doc.prims) { if (p.kind === 'track' && p.net !== NO_NET) expect(inside(p.a) || inside(p.b)).toBe(false); if (p.kind === 'via') expect(inside(p.at)).toBe(false); }
    const t = boxOf(doc, refsOf(c, 'sensor-sht40').get('U1')!), h = boxOf(doc, refsOf(c, 'buck-5v').get('U1')!); expect(Math.hypot((t.minX + t.maxX - h.minX - h.maxX) / 2, (t.minY + t.maxY - h.minY - h.maxY) / 2)).toBeGreaterThan(toUnits(8));
  }, 120_000);

  it('four layers when asked: ground and the main supply inside', async () => {
    const { m } = await made(CHARGER, 'Charger.PcbDoc', { layers: 4 }), doc = m.doc, rows = readStack(doc.board.bag!, doc.board.copperStack).filter((r) => r.kind === 'signal');
    expect(m.layers).toBe(4); expect(m.open).toBe(0); expect(m.faults.map((v) => v.message)).toEqual([]); expect(rows.map((r) => r.name)).toEqual(['Top Layer', 'Ground', 'Supply', 'Bottom Layer']);
    expect(doc.nets[doc.polygons.find((p) => p.layer === rows[1]!.layer)!.net]!.name).toBe('GND'); expect(doc.nets[doc.polygons.find((p) => p.layer === rows[2]!.layer)!.net]!.name).not.toBe('GND');
  }, 120_000);

  it('a size that is asked for is kept, with no screws if none are wanted; it stops when told to', async () => {
    const { m } = await made(CHARGER, 'Charger.PcbDoc', { size: [50, 40], holes: false }); expect([m.plan.w, m.plan.h]).toEqual([50, 40]); expect(m.plan.holes).toEqual([]); expect(m.open).toBe(0);
    const job = { cancelled: false, paused: false }, late = await made(CHARGER, 'Charger.PcbDoc', { job, say: (t) => { if (/^Routing/.test(t)) job.cancelled = true; } }); expect(late.m.tries).toBe(1); expect(late.m.open).toBeGreaterThan(0);
  }, 120_000);

  it('its rules are inside what the board houses make, by the figures of their own pages', () => {
    const doc = readPcbDoc(newPcbDocBytes('Rules.PcbDoc'), 'Rules.PcbDoc'), rules = boardRules(doc), of = (kind: string, key: string) => ruleLength(rules.find((r) => ruleKind(r) === kind)!, key, '0mil') + 2;
    // (Eurocircuits' cheapest class wants a wider ring, Aisler's tin finish wider tracks: both make these boards in their next service)
    for (const p of FAB_PROFILES.filter((x) => !/^(eurocircuits-proto|aisler-hasl)$/.test(x.id))) {
      expect(of('Width', 'MINLIMIT'), p.id).toBeGreaterThanOrEqual(p.track); expect(of('Clearance', 'GAP'), p.id).toBeGreaterThanOrEqual(p.space); expect(of('HoleSize', 'MINLIMIT'), p.id).toBeGreaterThanOrEqual(p.drill);
      expect((of('RoutingVias', 'WIDTH') - of('RoutingVias', 'HOLEWIDTH')) / 2 + 2, p.id).toBeGreaterThanOrEqual(p.ring); expect(of('HoleToHoleClearance', 'GAP'), p.id).toBeGreaterThanOrEqual(p.holeToHole); expect(of('BoardOutlineClearance', 'GAP'), p.id).toBeGreaterThanOrEqual(p.edge);
      expect(of('MinimumSolderMaskSliver', 'MINSOLDERMASKWIDTH'), p.id).toBeGreaterThanOrEqual(p.maskSliver); expect(of('SilkToSolderMaskClearance', 'MINSILKSCREENTOMASKGAP') + of('SolderMaskExpansion', 'EXPANSION'), p.id).toBeGreaterThanOrEqual(p.silkToPad);
    }
  });
  it('tracks for their amperes: 1 A in 0.3 mm of 35 µm copper is 10 degrees warmer, and more needs more', () => { expect(widthFor(1)).toBeGreaterThan(0.25); expect(widthFor(1)).toBeLessThan(0.35); expect(widthFor(2.5)).toBeGreaterThan(widthFor(2)); });
});

describe('routes that give way at a price', () => {
  it('a way through another route costs, the more the oftener that was ripped up; beside it nothing', () => {
    const c = new Contest({ minX: 0, minY: 0, maxX: mm(20), maxY: mm(20) }, [L.TOP, L.BOTTOM]), t = (y: number) => ({ layer: L.TOP as LayerId, a: { x: mm(2), y: mm(y) }, b: { x: mm(18), y: mm(y) }, width: mm(0.2), net: 1 });
    c.lay([t(5)], [], mm(0.2), mm(0.2), 4); c.lay([t(15)], [], mm(0.2), mm(0.2), 20);
    const over = (y: number, l: LayerId = L.TOP) => c.path(l, [{ x: mm(10), y: mm(y - 2) }, { x: mm(10), y: mm(y + 2) }]);
    expect(over(5)).toBeGreaterThan(0); expect(over(15)).toBeGreaterThan(4 * over(5)); expect(over(10)).toBe(0); expect(over(5, L.BOTTOM)).toBe(0); expect(c.hole({ x: mm(10), y: mm(5) }, { diameter: mm(0.6) })).toBeGreaterThan(0); expect(c.hole({ x: mm(10), y: mm(10) }, { diameter: mm(0.6) })).toBe(0);
  });
  it('routes the demo board as whole and as clean as the usual way', async () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'); removePrims(doc, doc.prims.filter((p) => ((p.kind === 'track' || p.kind === 'arc') && p.layer <= 32 && p.polygon === 0xffff) || p.kind === 'via')).apply();
    const conns = connections(doc), r = await autoroute(doc, conns, { negotiate: true, verify: true }); expect(r.failed).toEqual([]); expect(r.routed).toBe(conns.length); expect(r.passes).toBeLessThan(40);
  });
});

describe('what is bought', () => {
  it('everything the blocks take has a maker\'s number, of the size, dielectric and volts asked for or better', () => {
    const none = new Set<string>();
    for (const b of BLOCKS) for (const v of VARIANTS[b.id] ?? [{}]) for (const p of b.make(defaults(b, v)).parts) if (typeof p.is !== 'string' && !buyOf(p.is)) none.add(JSON.stringify(p.is));
    expect([...none]).toEqual([]);
    expect([10e3, 5.1e3, 60.4, 549, 453e3, 1.37e3, 100, 1e6, 2.2e6].map(resistanceCode)).toEqual(['10K', '5K1', '60R4', '549R', '453K', '1K37', '100R', '1M', '2M2']);
    expect(buyOf({ c: 100e-9, volts: 16 })!.mpn).toBe('CL10B104KB8NNNC'); expect(buyOf({ c: 100e-9, volts: 60 })!.mpn).toBe('CL10B104KC8NNNC'); expect(buyOf({ c: 100e-9, volts: 200 })).toBeNull(); expect(buyOf({ c: 4.7e-6, volts: 10 })).toBeNull(); expect(buyOf({ led: 'White', pkg: '0603' })).toBeNull();
  });
  it('the houses\' bills name them, and parts of one value and different numbers have a line each', () => {
    const c = compose([{ block: 'dc-in', values: { v: 24 } }, { block: 'buck-40v', values: { vout: 5 }, nets: { VIN: '24V' } }, { block: 'ldo-3v3', nets: { VIN: '5V' } }, { block: 'mcu-stm32g431', values: { crystal: false } }, { block: 'lamp' }]); expect(c.faults).toEqual([]);
    const items = bomItems(compiled(c.file!, 'Sheet.SchDoc').components), lines = linesByNumber(bomLines(items, { ...defaultBomSetup(), group: ['Comment', 'Footprint'] }, null)), csv = jlcBomCsv(lines).split('\r\n');
    expect(csv[0]).toBe('Comment,Designator,Footprint,LCSC Part #,Manufacturer Part Number'); expect(csv.slice(1, -1).filter((l) => !/,[A-Z0-9][A-Z0-9.,/ -]{5,}"?$/i.test(l))).toEqual([]);
    const hundred = lines.filter((l) => l.parts[0]!.Comment === '100n'); expect(hundred.map((l) => lineChoices(l)[0]!.mpn).sort()).toEqual(['CL10B104KB8NNNC', 'CL10B104KC8NNNC']); expect(hundred.find((l) => lineChoices(l)[0]!.mpn === 'CL10B104KC8NNNC')!.designators.length).toBe(1);
  });
});

describe('put right on the way', () => {
  const O = mm(25), at = (x: number, y: number) => ({ x: O + mm(x), y: O + mm(y) });
  const plain = (w = 30, h = 20) => { const doc = readPcbDoc(newPcbDocBytes('B.PcbDoc', undefined, [at(0, 0), at(w, 0), at(w, h), at(0, h)].map((p) => ({ p }))), 'B.PcbDoc'); addNet(doc, 'GND').apply(); return { doc, gnd: doc.nets.length - 1 }; };
  const pour = (doc: PcbDocument, layer: 'TOP' | 'BOTTOM', net: number, w = 30, h = 20) => { const bag = newPolygonProps(layer, net, `GND_${layer}`, doc.polygons.length); writeVertices(bag, [at(0, 0), at(w, 0), at(w, h), at(0, h)].map((p) => ({ p }))); return bag; };
  it('vias that join ground copper keep the Board Outline Clearance off the edge', () => {
    const { doc, gnd } = plain(); for (const l of ['TOP', 'BOTTOM'] as const) { addPolygon(doc, pour(doc, l, gnd)).apply(); repour(doc, doc.polygons.length - 1).apply(); }
    const rules = boardRules(doc); rules.find((r) => ruleKind(r) === 'BoardOutlineClearance')!.bag.set('GAP', `${1 / 0.0254}mil`); replaceRules(doc, rules).apply();
    const vias = planStitching(doc, { net: gnd, grid: mm(1), diameter: mm(0.6), hole: mm(0.3) }); expect(vias.length).toBeGreaterThan(50);
    const rim = doc.board.outline; for (const v of vias) for (const [i, p] of rim.entries()) expect(segDist(v.at, p, rim[(i + 1) % rim.length]!)).toBeGreaterThanOrEqual(mm(1.3) - 2);
  });
  it('a house\'s limits are held against the mask as the board\'s own rule opens it', () => {
    const { doc, gnd } = plain(); const pads = [0, 0.5].map((x, k) => ({ storage: 'Pads6', rec: encodePad({ name: String(k + 1), layer: L.TOP, at: at(10 + x, 10), w: mm(0.28), h: mm(1), shape: 'rect', hole: 0, net: k ? NO_NET : gnd }) })); addPrimRecords(doc, pads).apply();
    const jlc = FAB_PROFILES.find((x) => /jlc/i.test(x.id))!, slivers = () => checkAgainstProfile(doc, jlc).violations.filter((v) => /MaskSliver/.test(v.kind)).length, set = (e: string) => { const rules = doc.rules.map((r) => ({ ...r, bag: r.bag.clone() })); for (const r of rules) if (ruleKind(r) === 'SolderMaskExpansion') r.bag.set('EXPANSION', e); replaceRules(doc, rules).apply(); };
    set('4mil'); const wide = slivers(); set('1mil'); expect(wide).toBeGreaterThan(0); expect(slivers()).toBe(0);
  });
  it('a pour stays joined to a long pad by its side, though its far copper is another piece', () => {
    const { doc, gnd } = plain(); addPads(doc, [{ name: '1', layer: L.TOP, at: at(15, 10), w: mm(6), h: mm(1), shape: 'rect', hole: 0, net: gnd }] as never).apply();
    // Tracks of another net close round the pad, 0.7 mm off its long sides and further at its ends
    addNet(doc, 'X').apply(); const x = doc.nets.length - 1, c = [at(11, 8.4), at(19, 8.4), at(19, 11.6), at(11, 11.6)]; addTracks(doc, c.map((a, i) => ({ layer: L.TOP, a, b: c[(i + 1) % 4]!, width: mm(0.2), net: x }))).apply();
    const bag = pour(doc, 'TOP', gnd); bag.set('REMOVEDEAD', 'TRUE'); addPolygon(doc, bag).apply(); repour(doc, 0).apply();
    const near = doc.prims.some((p) => p.kind === 'region' && p.polygon === 0 && p.outline.some((q) => Math.abs(q.x - at(15, 10).x) < mm(4) && Math.abs(q.y - at(15, 10).y) < mm(1.6))); expect(near).toBe(true);
    expect(runDrc(doc).violations.filter((v) => v.kind === 'DeadCopper')).toEqual([]);
  });
  it('poured copper keeps the whole clearance from the round ends of tracks, wide ones too', () => {
    const { doc, gnd } = plain(); addNet(doc, 'X').apply(); const x = doc.nets.length - 1;
    addTracks(doc, [0.2, 0.7, 1.8, 3].map((w, k) => ({ layer: L.TOP, a: at(5 + k * 6, 6), b: at(5 + k * 6 + k * 0.7, 13), width: mm(w), net: x }))).apply(); const bag = pour(doc, 'TOP', gnd); bag.set('REMOVEDEAD', 'FALSE'); addPolygon(doc, bag).apply(); repour(doc, 0).apply();
    const gap = ruleLength(doc.rules.find((r) => ruleKind(r) === 'Clearance')!, 'GAP', '0mil'); expect(gap).toBeGreaterThan(0);
    for (const t of doc.prims) if (t.kind === 'track' && t.net === x) { let near = Infinity; for (const r of doc.prims) if (r.kind === 'region' && r.polygon === 0) for (const o of [r.outline, ...r.holes]) o.forEach((a, i) => { const b = o[(i + 1) % o.length]!; near = Math.min(near, segDist(a, t.a, t.b), segDist(t.a, a, b), segDist(t.b, a, b)); }); expect(near - t.width / 2).toBeGreaterThanOrEqual(gap - 2); expect(near - t.width / 2).toBeLessThan(gap + 5_000); }
  });
  it('a keep-out round a screw\'s hole lets the hole itself be in KiCad, one elsewhere keeps pads out too', () => {
    const { doc } = plain(), ring = (x: number) => ({ storage: 'Fills6', rec: encodeFill({ layer: L.KEEPOUT, a: at(x - 3, 7), b: at(x + 3, 13) }) }); addPads(doc, [{ name: '1', layer: L.MULTI, at: at(8, 10), w: mm(3.2), h: mm(3.2), shape: 'round', hole: mm(3.2), plated: false }]).apply(); addPrimRecords(doc, [ring(8), ring(20)]).apply();
    const text = exportBoard({ name: 'B', board: doc, footprintLib: 'B' }).text, zones = text.split('(name "Keep-out")').slice(1).map((z) => /\(pads (\w+)\)/.exec(z)![1]); expect(zones.sort()).toEqual(['allowed', 'not_allowed']);
  });
  it('the texts a board gets are off its pads and inside its edge', async () => {
    const { m } = await made(CHARGER, 'Charger.PcbDoc'), doc = m.doc, names = texts(doc).filter((t) => t.isDesignator); expect(names.length).toBe(doc.components.length);
    expect(m.faults.filter((v) => /Silk/.test(v.kind))).toEqual([]);
  }, 120_000);
});
