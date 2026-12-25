/**
 * Supply pins by way of their capacitors, and lengths made equal after routing (26.268): boards of
 * this program's own.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { ROUTING, type RoutingPlan } from '../src/ai/jobs';
import { routeBrief } from '../src/ai/routeBrief';
import { ROUTING_SAMPLE, routingSampleBytes } from '../src/formats/synthetic/routingSample';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { newRule, ruleKind, ruleName } from '../src/formats/altium/rules';
import { autoroute } from '../src/model/autoroute';
import { connections, copperIslands, runDrc } from '../src/model/drc';
import type { PcbDocument, PcbPad, PcbTrack, PcbVia } from '../src/model/pcb';
import { addNet, addTracks, addVias, replaceRules } from '../src/model/pcbEdit';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { diffPairBag, setDiffPairs } from '../src/model/diffPairs';
import { equaliseNetLengths } from '../src/model/tuneEdit';
import { distToSegment } from '../src/core/geom';
import { mil, mm } from '../src/core/units';
import { L } from '../src/model/layers';
import { routeByPlan, routeResultText, routingOnBoard, type Commit, type RouteRun } from '../src/model/planRoute';
import { BY_PIN, BY_PIN_PLANE, byCapacitor, supplyPins, type SupplyPin } from '../src/model/supplyPins';
import { netLength } from '../src/model/lengthTune';
import { UndoStack } from '../src/core/undo';

let placed: Uint8Array;
beforeAll(async () => { placed = await routingSampleBytes(); });
const board = () => readPcbDoc(placed, ROUTING_SAMPLE.name);
const net = (doc: PcbDocument, name: string) => doc.nets.findIndex((n) => n.name === name);
const same = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
const name = (doc: PcbDocument, p: PcbPad) => `${doc.components[p.component]!.designator}-${p.name}`;

/** How many tracks end on a pin: one where the pin hangs on its capacitor, more where its net goes on from it. */
const ends = (doc: PcbDocument, x: SupplyPin) => doc.prims.filter((p) => p.kind === 'track' && p.net === x.pin.net && p.layer === x.pin.layer && [p.a, p.b].some((q) => same(q, x.pin.at))).length;

describe('supply pins and their capacitors', { timeout: 60_000 }, () => {
  it('each supply pin of a chip has the nearest capacitor between its net and ground', () => {
    const doc = board(), pins = supplyPins(doc);
    expect(pins.length).toBeGreaterThan(2);
    for (const x of pins) {
      expect(doc.components[x.pin.component]!.designator).toMatch(/^U/); expect(doc.components[x.cap.component]!.designator).toMatch(/^C/);
      expect(x.cap.net).toBe(x.pin.net); expect(x.distance).toBeLessThanOrEqual(BY_PIN);
      expect(doc.nets[x.pin.net]!.name).not.toBe('GND');
    }
    expect(supplyPins(doc, () => 1)).toEqual([]);
  });
  it('the connections in that order: every pin joined to its capacitor alone, the net still whole, the other nets as they were', () => {
    const doc = board(), all = connections(doc), s = byCapacitor(doc, all, all);
    expect(s.pins.length).toBeGreaterThan(2);
    for (const x of s.pins) { const mine = s.conns.filter((c) => c.net === x.pin.net && (same(c.a, x.pin.at) || same(c.b, x.pin.at))); expect(mine, name(doc, x.pin)).toHaveLength(1); expect(same(mine[0]!.a, x.cap.at)).toBe(true); }
    expect(s.conns.length).toBe(all.length);
    const sig = net(doc, 'SCL'); expect(s.conns.filter((c) => c.net === sig)).toEqual(all.filter((c) => c.net === sig));
    // Some of a net's connections picked: they stay as they are
    const some = all.filter((c) => c.net === s.pins[0]!.pin.net).slice(0, 1); expect(byCapacitor(doc, some, all).conns).toEqual(some);
  });
  it('routed: the supply reaches the capacitor and goes on to the pin; joined the shortest way, some pins feed others', async () => {
    const run = async (by: boolean) => {
      const doc = board(), all = connections(doc), s = byCapacitor(doc, all, all);
      const r = await autoroute(doc, by ? s.conns : all, { verify: true, keepOff: by ? s.keepOff : undefined });
      addTracks(doc, r.tracks).apply(); if (r.vias.length) addVias(doc, r.vias).apply();
      return { doc, r, ends: s.pins.filter((x) => !r.failed.some((c) => c.net === x.pin.net && same(c.b, x.pin.at))).map((x) => ends(doc, x)) };
    };
    const now = await run(true), before = await run(false);
    expect(now.ends.length).toBeGreaterThan(3); expect(new Set(now.ends)).toEqual(new Set([1]));
    expect(before.ends.some((n) => n > 1)).toBe(true);
    expect(runDrc(now.doc).violations.filter((v) => ['Clearance', 'ShortCircuit'].includes(v.kind))).toEqual([]);
  });
});

const plan = (doc: PcbDocument, extra: { bus?: object; usb?: object; power?: object[] } = {}): RoutingPlan => {
  const b = routeBrief(doc)!;
  return ROUTING.check({ summary: '', classes: [{ name: 'Crystal', nets: ['XTAL1', 'XTAL2'], width: 0.25, layers: ['Top Layer'], vias: 'none', order: 0.5 },
    { name: 'USB', nets: ['USB_DP', 'USB_DM'], width: 0.25, layers: ['Top Layer'], vias: 'few', order: 1 }, { name: 'Power', nets: ['VBUS', '+3V3'], width: 0.4, order: 2 }, { name: 'Ground', nets: ['GND'], width: 0.4, order: 3 },
    { name: 'Bus', nets: ['SCL', 'SDA', 'TX', 'RX'], width: 0.25, order: 4, ...extra.bus }, { name: 'Rest', nets: ['NRST', 'LED', 'LED_A', 'SWDIO', 'SWCLK'], order: 5 }],
  via: { diameter: 0.6, hole: 0.3 }, pours: [{ net: 'GND', layer: 'Bottom Layer' }], pairs: [{ name: 'USB', p: 'USB_DP', n: 'USB_DM', gap: 0.2, ...extra.usb }], notes: [] },
  { board: '', brief: '', nets: b.nets, layers: b.layers, previous: '', result: '', remarks: '' });
};
const go = async (doc: PcbDocument, p: RoutingPlan, o: { supplies?: boolean; lengths?: boolean }): Promise<RouteRun> => {
  const u = new UndoStack(), commit: Commit = (fn) => { u.transact('r', (tx) => fn((c) => tx.add(c))); return true; };
  return (await routeByPlan(doc, p, { commit, ...o }))!;
};

describe('pairs matched against one another', () => {
  it('the shorter pair is tuned as one, both tracks together at their gap; then each pair within itself', () => {
    const doc = readPcbDoc(newPcbDocBytes('P.PcbDoc'), 'P.PcbDoc'), O = mil(1000), at = (x: number, y: number) => ({ x: O + mm(x), y: O + mm(y) });
    for (const n of ['A_P', 'A_N', 'B_P', 'B_N']) addNet(doc, n).apply();
    const id = (n: string) => net(doc, n), w = mm(0.2), t = (n: string, x: number, y: number, len: number) => ({ layer: L.TOP, a: at(x, y), b: at(x + len, y), width: w, net: id(n) });
    addTracks(doc, [t('A_P', 5, 10, 60), t('A_N', 5, 10.4, 60), t('B_P', 5, 30, 45), t('B_N', 5, 30.4, 44)]).apply();
    setDiffPairs(doc, [diffPairBag('A', 'A_P', 'A_N'), diffPairBag('B', 'B_P', 'B_N')]).apply();
    const r = newRule('MatchedLengths', 'M', 1);
    for (const [k, v] of Object.entries({ SCOPE1EXPRESSION: 'All', TOLERANCE: '10mil', CHECKOTHERS: 'FALSE', CHECKNETSINDIFFPAIR: 'TRUE', CHECKDIFFPAIRVSDIFFPAIR: 'TRUE' })) r.bag.set(k, v);
    const c = doc.rules.find((x) => ruleKind(x) === 'Clearance')!; c.bag.set('GAP', '6mil'); c.bag.set('GENERICCLEARANCE', '6mil');
    replaceRules(doc, [...doc.rules.filter((x) => ruleKind(x) !== 'MatchedLengths'), r]).apply();
    const rep = equaliseNetLengths(doc, (x) => x.apply(), { style: 'mitered', amplitude: mm(3), space: mm(1), miter: 50 });
    const len = (n: string) => netLength(doc, id(n)) / mm(1);
    expect(rep.short).toBe(0);
    for (const n of ['A_P', 'A_N', 'B_P', 'B_N']) expect(Math.abs(len(n) - 60), n).toBeLessThan(0.26);
    // Through the bumps the two tracks of B stay side by side: hardly a piece of one is further from the other than the pair's pitch
    const of = (n: string) => doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.net === id(n)), other = of('B_N');
    const far = (q: { x: number; y: number }) => Math.min(...other.map((o) => distToSegment(q, o.a, o.b)));
    const long = of('B_P').filter((p) => Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y) > mm(0.8)); expect(long.length).toBeGreaterThan(8);
    expect(long.filter((p) => Math.abs(far({ x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 }) - mm(0.4)) < mm(0.05)).length / long.length).toBeGreaterThan(0.8);
    expect(runDrc(doc).violations.filter((v) => ['Clearance', 'ShortCircuit', 'MatchedLengths'].includes(v.kind))).toEqual([]);
  });
});

describe('the Smart Router', { timeout: 120_000 }, () => {
  it('a rail too wide for some of its pads: those joined narrower, as before, when their capacitor could not be reached', async () => {
    const doc = board(), p = plan(doc);
    p.classes.find((c) => c.name === 'Power')!.width = 0.6;
    const run = await go(doc, p, { supplies: true });
    expect(run.left).toBe(0); expect(run.narrowed).toContain('+3V3'); expect(run.byCap).toBeLessThan(run.caps);
    expect(runDrc(doc).violations.filter((v) => ['Clearance', 'ShortCircuit', 'Width'].includes(v.kind))).toEqual([]);
  });
  it('feeds the supply pins by way of their capacitors, and says how many', async () => {
    const doc = board(), p = plan(doc), run = await go(doc, p, { supplies: true });
    expect(run.left).toBe(0); expect(run.caps).toBeGreaterThan(2); expect(run.byCap).toBe(run.caps); expect(run.plain).toBe(0);
    expect(routeResultText(doc, p, run)).toContain(`Supply pins fed by way of the capacitor beside them: ${run.byCap} of ${run.caps}`);
  });
  it('a supply on a pour: the capacitor beside the pin has the via, the pin its track from the capacitor', async () => {
    const doc = board(), p = plan(doc);
    // (the 3.3 V rail over the bottom too, in place of the ground: what matters is that its pads are to be joined to a pour)
    p.pours = [{ net: '+3V3', layer: 'Bottom Layer', why: '' }];
    const run = await go(doc, p, { supplies: true }), pins = supplyPins(doc, () => BY_PIN_PLANE).filter((x) => x.pin.net === net(doc, '+3V3'));
    expect(pins.length).toBeGreaterThan(3); expect(run.byCap).toBeGreaterThanOrEqual(pins.length - 1);
    // The pin has the one track from its capacitor; the capacitor's pad has the track out to its via
    const vias = doc.prims.filter((q): q is PcbVia => q.kind === 'via' && q.net === net(doc, '+3V3')), out = (q: PcbPad) => doc.prims.some((t) => t.kind === 'track' && t.net === q.net && ((same(t.a, q.at) && vias.some((v) => same(v.at, t.b))) || (same(t.b, q.at) && vias.some((v) => same(v.at, t.a)))));
    const fed = pins.filter((x) => ends(doc, x) === 1 && !out(x.pin) && out(x.cap)); expect(fed.length).toBeGreaterThanOrEqual(pins.length - 1);
  });
  it('a class of one length: its rule, its nets matched after routing, no rule broken', async () => {
    const doc = board(), p = plan(doc, { bus: { match: 2 }, usb: { match: '0.5 mm' } }); expect(p.classes.find((c) => c.name === 'Bus')!.match).toBe(2); expect(p.pairs[0]!.match).toBe(0.5);
    const run = await go(doc, p, { supplies: true, lengths: true });
    expect(routingOnBoard(doc, p).applied).toBe(true);
    const rule = doc.rules.find((r) => ruleName(r) === 'MatchedLengths_Bus')!; expect(ruleKind(rule)).toBe('MatchedLengths'); expect(rule.bag.get('CHECKOTHERS')).toBe('TRUE');
    expect(doc.rules.find((r) => ruleName(r) === 'MatchedLengths_Pair_USB')!.bag.get('CHECKNETSINDIFFPAIR')).toBe('TRUE');
    const len = ['SCL', 'SDA', 'TX', 'RX'].map((n) => netLength(doc, net(doc, n)) / 393700.787);
    expect(run.tuned).toBeGreaterThan(0); expect(run.left).toBe(0);
    if (!run.short.length) expect(Math.max(...len) - Math.min(...len)).toBeLessThanOrEqual(2.01);
    expect(runDrc(doc).violations.filter((v) => ['Clearance', 'ShortCircuit', 'Width'].includes(v.kind))).toEqual([]);
    expect(copperIslands(doc)).toBeTruthy(); expect(doc.prims.filter((x): x is PcbTrack => x.kind === 'track').length).toBeGreaterThan(20);
  });
});
