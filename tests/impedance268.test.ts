/**
 * Routing to an impedance (26.268): the line that has it on a layer of the board's stack, the
 * Smart Router's plan with impedances written into its rules layer by layer, and the autorouter
 * at each layer's own width and gap, on Konium's own boards.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { ROUTING, type RoutingPlan } from '../src/ai/jobs';
import { routeBrief } from '../src/ai/routeBrief';
import { lineOnLayer, type LineAsk } from '../src/analysis/controlledLines';
import { layerSetup } from '../src/analysis/delay';
import { solveLine } from '../src/analysis/field2d';
import { ROUTING_SAMPLE, routingSampleBytes } from '../src/formats/synthetic/routingSample';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { ruleKind, ruleName, rulePriority, ruleScope1 } from '../src/formats/altium/rules';
import { autoroute, boardPairs, netWidths } from '../src/model/autoroute';
import { diffPairsOf, pairRule } from '../src/model/diffPairs';
import { runDrc } from '../src/model/drc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { addNet, addPads, addTracks } from '../src/model/pcbEdit';
import { mil, mm } from '../src/core/units';
import { toUnits } from '../src/model/layoutPlan';
import { L } from '../src/model/layers';
import type { PcbDocument, PcbTrack } from '../src/model/pcb';
import { readStack } from '../src/model/pcbStack';
import { linesReady, stackImpedanceText, workOutLines } from '../src/model/planLines';
import { applyRoutingPlan, baseRules, routeByPlan, routeOutcome, routeResultText, routingOnBoard, type Commit } from '../src/model/planRoute';
import { UndoStack } from '../src/core/undo';
import { layerFigures, signalRows } from '../src/analysis/stackImpedance';

const MM = toUnits(1);
let placed: Uint8Array;
beforeAll(async () => { placed = await routingSampleBytes(); });
const board = () => readPcbDoc(placed, ROUTING_SAMPLE.name);
const net = (doc: PcbDocument, name: string) => doc.nets.findIndex((n) => n.name === name);
const tracksOf = (doc: PcbDocument, name: string) => doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.polygon === 0xffff && p.net === net(doc, name));
const signals = ['NRST', 'TX', 'RX', 'LED', 'LED_A', 'SWDIO', 'SWCLK'];
const answer = (usb: object, fast: object = {}) => ({
  summary: 'A USB sensor node.',
  classes: [
    { name: 'Crystal', nets: ['XTAL1', 'XTAL2'], width: 0.25, layers: ['Top Layer'], vias: 'none', order: 1 },
    { name: 'USB', nets: ['USB_DP', 'USB_DM'], width: 0.25, layers: ['Top Layer'], vias: 'few', order: 2 },
    { name: 'Power', nets: ['VBUS', '+3V3'], width: 0.5, order: 3 }, { name: 'Ground', nets: ['GND'], width: 0.4, order: 4 },
    { name: 'Bus', nets: ['SCL', 'SDA'], width: 0.25, order: 5, ...fast }, { name: 'Signals', nets: signals, width: 0, order: 6 },
  ],
  via: { diameter: 0.6, hole: 0.3 }, pours: [{ net: 'GND', layer: 'Bottom Layer' }],
  pairs: [{ name: 'USB', p: 'USB_DP', n: 'USB_DM', gap: 0.2, ...usb }], notes: [],
});
const planFor = (doc: PcbDocument, a: unknown): RoutingPlan => { const b = routeBrief(doc)!; return ROUTING.check(a, { board: '', brief: '', nets: b.nets, layers: b.layers, previous: '', result: '', remarks: '' }); };
const apply = (doc: PcbDocument, plan: RoutingPlan) => { const u = new UndoStack(); let made = applyRoutingPlan(doc, { ...plan, classes: [] , pairs: [], pours: [], via: null }, () => undefined); u.transact('plan', (tx) => { made = applyRoutingPlan(doc, plan, (c) => tx.add(c)); }); return made; };

describe('a line of an impedance on the board\'s stack', { timeout: 60_000 }, () => {
  const doc = () => { const d = board(); return readStack(d.board.bag!, d.board.copperStack); };
  const ask = (o: Partial<LineAsk>): LineAsk => ({ ohms: 50, width: toUnits(0.25), gap: 0, minWidth: toUnits(0.127), maxWidth: toUnits(1.5), minGap: toUnits(0.127), maxGap: toUnits(0.6), ...o });
  const z = (rows: ReturnType<typeof doc>, w: number, g = 0) => { const r = solveLine(layerSetup(rows, L.TOP, w, g || undefined)!, 4); return g ? r.pair!.differential : r.z0; };

  it('a single track and a pair: solved again from the stack, the width gives the impedance, as the Layer Stack Manager\'s own figure does', () => {
    const rows = doc(), one = lineOnLayer(rows, L.TOP, ask({ maxWidth: toUnits(4) }))!, two = lineOnLayer(rows, L.TOP, ask({ ohms: 100, gap: toUnits(0.2), maxWidth: toUnits(2) }))!;
    expect(one.met && two.met).toBe(true);
    expect(z(rows, one.width)).toBeCloseTo(50, -0.5);
    expect(Math.abs(z(rows, two.width, two.gap) - 100)).toBeLessThan(1);
    expect(two.gap).toBe(Math.round(toUnits(0.2)));
    const f = layerFigures(rows, signalRows(rows)[0]!, { width: toUnits(0.25), ohms: 50 })!;
    expect(Math.abs(f.widthFor! / one.width - 1)).toBeLessThan(0.02);
  });
  it('a pair too wide at its gap is brought closer; one too narrow is set further apart', () => {
    const rows = doc(), free = lineOnLayer(rows, L.TOP, ask({ ohms: 100, gap: toUnits(0.3), maxWidth: toUnits(3) }))!;
    const held = lineOnLayer(rows, L.TOP, ask({ ohms: 100, gap: toUnits(0.3), maxWidth: free.width * 0.85 }))!;
    expect(held).toMatchObject({ met: true, width: Math.round(free.width * 0.85) });
    expect(held.gap).toBeLessThan(toUnits(0.3)); expect(held.gap).toBeGreaterThanOrEqual(toUnits(0.127));
    const wide = lineOnLayer(rows, L.TOP, ask({ ohms: 100, gap: toUnits(0.15), width: free.width, minWidth: free.width, maxWidth: free.width * 1.2 }))!;
    expect(wide.met).toBe(true); expect(wide.gap).toBeGreaterThan(toUnits(0.15));
  });
  it('out of reach: the line stays as it was, with the impedance it has and the width that would be needed', () => {
    const rows = doc(), r = lineOnLayer(rows, L.TOP, ask({ ohms: 20, maxWidth: toUnits(0.5) }))!;
    expect(r).toMatchObject({ met: false, width: Math.round(toUnits(0.25)) });
    expect(r.ohms).toBeGreaterThan(20); expect(Math.abs(z(rows, r.needs) - 20)).toBeLessThan(0.5);
  });
});

describe('the plan with impedances', { timeout: 120_000 }, () => {
  it('the answer checked: ohms a number, with its sign or without; nonsense is none', () => {
    const p = planFor(board(), answer({ ohms: '90 Ω' }, { ohms: 50 }));
    expect(p.pairs[0]!.ohms).toBe(90); expect(p.classes.find((c) => c.name === 'Bus')!.ohms).toBe(50);
    expect(planFor(board(), answer({ ohms: 5000 }, { ohms: 'fifty' })).pairs[0]!.ohms).toBeUndefined();
    expect(ROUTING.messages({ board: 'B', brief: '', nets: [], layers: [], previous: '', result: '', remarks: '' })[0]!.content).toContain('"ohms": 90');
  });
  it('becomes the rules: each layer its own width, the pair\'s above its class\'s, its gap in the pair rule; without the impedance they go again', async () => {
    const doc = board(), plan = planFor(doc, answer({ ohms: 100 }, { ohms: 75 }));
    expect(linesReady(doc, plan, baseRules(doc))).toBe(false);
    await workOutLines(doc, plan, baseRules(doc)); expect(linesReady(doc, plan, baseRules(doc))).toBe(true);
    apply(doc, plan);
    const on = routingOnBoard(doc, plan); expect(on.applied).toBe(true);
    const line = on.lines.pairs.get('usb')!, bus = on.lines.classes.get('bus')!;
    expect(line.map((l) => l.layer)).toEqual([L.TOP, L.BOTTOM]);
    const w = netWidths(doc, net(doc, 'USB_DP'), [L.TOP, L.BOTTOM]);
    expect(Math.abs(w[0]! - line[0]!.width)).toBeLessThan(3);
    const width = doc.rules.filter((r) => ruleKind(r) === 'Width').sort((a, b) => rulePriority(a) - rulePriority(b));
    expect(ruleScope1(width[0]!)).toBe("InDifferentialPair('USB')");
    expect(Math.abs(pairRule(doc, L.TOP, diffPairsOf(doc)[0]!).gap - line[0]!.gap)).toBeLessThan(3);
    if (bus[0]!.met) expect(Math.abs(netWidths(doc, net(doc, 'SCL'), [L.TOP])[0]! - bus[0]!.width)).toBeLessThan(3);
    // Written and read back, the board routes the same
    const back = readPcbDoc(writePcbDoc(doc), 'B.PcbDoc'); expect(netWidths(back, net(back, 'USB_DP'), [L.TOP, L.BOTTOM]).map((x, i) => Math.abs(x - w[i]!) < 3)).toEqual([true, true]);
    // The same plan with none: the layers' own widths go, and the pair's Width rule
    const plain = planFor(doc, answer({})); apply(doc, plain);
    const mine = doc.rules.find((r) => ruleName(r) === 'Width_Bus')!; expect(mine.bag.has('TOPLAYER_PREFWIDTH')).toBe(false);
    expect(doc.rules.some((r) => ruleKind(r) === 'Width' && ruleScope1(r).includes('InDifferentialPair'))).toBe(false);
  });
  it('routed: the pair side by side at the width and gap the stack gives, no rule broken, and said', async () => {
    const doc = board(), plan = planFor(doc, answer({ ohms: 100 })), u = new UndoStack();
    const commit: Commit = (fn) => { u.transact('r', (tx) => fn((c) => tx.add(c))); return true; };
    const run = (await routeByPlan(doc, plan, { commit }))!, out = routeOutcome(doc, plan, run.drcBefore);
    const line = routingOnBoard(doc, plan).lines.pairs.get('usb')![0]!;
    expect(run).toMatchObject({ left: 0, coupled: 1, pairs: 1 }); expect(out.violations).toBe(0);
    const ts = [...tracksOf(doc, 'USB_DP'), ...tracksOf(doc, 'USB_DM')]; expect(ts.length).toBeGreaterThan(4);
    for (const t of ts) expect(Math.abs(t.width - line.width)).toBeLessThan(3);
    expect(routeResultText(doc, plan, run, out)).toContain('USB, 100 Ω differential: 0.276 mm wide, 0.2 mm apart on Top Layer and Bottom Layer.');
  });
  it('the board text says what the stack gives', async () => { const t = await stackImpedanceText(board()); expect(t).toMatch(/a track of 50 Ω [\d.]+ mm wide, a pair of 90 Ω/); });
});

describe('Auto Route', { timeout: 60_000 }, () => {
  it('lays the board\'s pairs side by side at their rule\'s width and gap', async () => {
    const doc = board(); apply(doc, planFor(doc, answer({})));
    const pairs = boardPairs(doc); expect(pairs).toHaveLength(1);
    const r = await autoroute(doc, undefined, { pairs });
    expect(r).toMatchObject({ coupled: 1, failed: [] });
    const p = r.tracks.filter((t) => t.net === net(doc, 'USB_DP')), at = pairs[0]!.at(L.TOP); expect(at.gap).toBeCloseTo(0.2 * MM, -1);
    expect(p.length).toBeGreaterThan(1); for (const t of p) expect(Math.abs(t.width - at.width)).toBeLessThan(3);
  });
  it('a net whose rule keeps a width of its own for each layer is laid at it, whatever layer it is on', async () => {
    const doc = board(), r = doc.rules.find((x) => ruleKind(x) === 'Width')!;
    r.bag.set('TOPLAYER_PREFWIDTH', '8mil'); r.bag.set('BOTTOMLAYER_PREFWIDTH', '14mil'); r.bag.set('TOPLAYER_MINWIDTH', '6mil'); r.bag.set('BOTTOMLAYER_MINWIDTH', '6mil'); r.bag.set('TOPLAYER_MAXWIDTH', '20mil'); r.bag.set('BOTTOMLAYER_MAXWIDTH', '20mil');
    expect(netWidths(doc, 3, [L.TOP, L.BOTTOM])).toEqual([80_000, 140_000]);
    const out = await autoroute(doc, undefined, { verify: true });
    const top = out.tracks.filter((t) => t.layer === L.TOP), bottom = out.tracks.filter((t) => t.layer === L.BOTTOM);
    expect(top.length).toBeGreaterThan(5); expect(bottom.length).toBeGreaterThan(5);
    expect(top.filter((t) => t.width === 80_000).length / top.length).toBeGreaterThan(0.95); expect(top.every((t) => t.width <= 80_000)).toBe(true);
    expect(bottom.filter((t) => t.width === 140_000).length / bottom.length).toBeGreaterThan(0.8); expect(bottom.every((t) => t.width <= 140_000)).toBe(true);
  });
  it('a pair wider than the pads it reaches narrows at them, and is still laid as one', async () => {
    // Two rows of pads 0.5 mm apart, 0.3 mm wide; the pair on the middle two of each, its tracks 0.5 mm wide
    const doc = readPcbDoc(newPcbDocBytes('N.PcbDoc'), 'N.PcbDoc'), O = mil(1000), P = (x: number, y: number) => ({ x: O + mm(x), y: O + mm(y) });
    for (const n of ['D+', 'D-', 'X1', 'X2', 'X3', 'X4']) addNet(doc, n).apply();
    const id = (n: string) => net(doc, n), row = (y: number, names: string[]) => addPads(doc, names.map((n, k) => ({ at: P(20 + k * 0.5, y), name: `${n}${y}`, w: mm(0.3), h: mm(1.2), shape: 'rect' as const, layer: L.TOP, net: id(n), hole: 0, rotation: 0 }) as never)).apply();
    row(10, ['X1', 'D+', 'D-', 'X2']); row(30, ['X3', 'D+', 'D-', 'X4']);
    const r0 = doc.rules.find((x) => ruleKind(x) === 'Width')!, c0 = doc.rules.find((x) => ruleKind(x) === 'Clearance')!;
    r0.bag.set('MINLIMIT', '6mil'); r0.bag.set('MAXLIMIT', '30mil'); c0.bag.set('GAP', '6mil'); c0.bag.set('GENERICCLEARANCE', '6mil');
    const wide = mm(0.5), r = await autoroute(doc, undefined, { pairs: [{ p: id('D+'), n: id('D-'), at: () => ({ width: wide, gap: mm(0.2) }) }] });
    expect(r).toMatchObject({ coupled: 1, necked: 2, failed: [] });
    const widths = new Set(r.tracks.map((t) => Math.round((t.width / mm(1)) * 100) / 100)); expect([...widths].sort()).toEqual([0.3, 0.5]);
    const long = (w: number) => r.tracks.filter((t) => Math.abs(t.width - w) < 5).reduce((a, t) => a + Math.hypot(t.a.x - t.b.x, t.a.y - t.b.y), 0);
    expect(long(wide)).toBeGreaterThan(3 * long(mm(0.3)));
    addTracks(doc, r.tracks).apply(); expect(runDrc(doc).violations.filter((v) => v.kind === 'Clearance' || v.kind === 'ShortCircuit')).toEqual([]);
  });
});
