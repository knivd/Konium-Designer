import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { PropertyBag } from '../src/formats/altium/props';
import { newRule, ruleKind } from '../src/formats/altium/rules';
import { addTracks, addVias, replaceRules } from '../src/model/pcbEdit';
import { addStackLayer, readStack, setStack } from '../src/model/pcbStack';
import { runDrc } from '../src/model/drc';
import { L, type LayerId } from '../src/model/layers';
import type { PcbDocument } from '../src/model/pcb';
import { ruleTarget } from '../src/model/lengthTune';
import { equaliseNetLengths, tunePattern, tuneTarget } from '../src/model/tuneEdit';
import { PS_PER_UNIT, delayPerUnit, delayText, effectiveEr, layerSection, layerSetup, netTiming, netTimings, viaDelay } from '../src/analysis/delay';
import { solveLine } from '../src/analysis/field2d';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { LengthTuneTool } from '../src/editors/pcb/LengthTuneTool';
import { settings, updateSettings } from '../src/core/settings';
import { mil } from '../src/core/units';
import type { ToolPointer } from '../src/core/tools';

const M = (x: number, y: number) => ({ x: mil(x), y: mil(y) });
const track = (x0: number, y0: number, x1: number, y1: number, net: number, layer: LayerId = L.TOP) => ({ layer, a: M(x0, y0), b: M(x1, y1), width: mil(10), net });
const at = (x: number, y: number): ToolPointer => ({ world: M(x, y), raw: M(x, y), button: 0, shift: false, ctrl: false, alt: false });

/** A new two-layer board with three nets: A on the top, B half on the top and half on the bottom through a via, C on the bottom. */
function board(): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Timing.PcbDoc'), 'Timing.PcbDoc');
  for (const name of ['A', 'B', 'C']) doc.nets.push({ index: doc.nets.length, name, bag: PropertyBag.from({ NAME: name, VISIBLE: 'TRUE' }) });
  addTracks(doc, [track(1500, 2000, 4500, 2000, 0), track(1500, 2600, 3500, 2600, 1), track(3500, 2600, 4300, 2600, 1, L.BOTTOM), track(1500, 3200, 4000, 3200, 2, L.BOTTOM)]).apply();
  addVias(doc, [{ at: M(3500, 2600), diameter: mil(28), hole: mil(14), net: 1 }]).apply();
  return doc;
}
/** A rule of a kind for every net, with these properties. */
function withRule(doc: PcbDocument, kind: string, props: Record<string, string>): void {
  const r = newRule(kind, `${kind}_T`, 1);
  for (const [k, v] of Object.entries(props)) r.bag.set(k, v);
  replaceRules(doc, [...doc.rules.filter((x) => ruleKind(x) !== kind), r]).apply();
}

describe('delay from the layer stack (26.219)', () => {
  it('a track on an outer layer: the field solver\'s effective constant for its width, between air and the board material', () => {
    const doc = board(), rows = readStack(doc.board.bag!, doc.board.copperStack);
    const section = layerSection(rows, L.TOP)!;
    expect(section.kind).toBe('microstrip');
    const setup = layerSetup(rows, L.TOP, mil(10))!;
    const eff = effectiveEr(setup);
    expect(eff).toBeGreaterThan(1.5);
    expect(eff).toBeLessThan(section.below?.er ?? section.over!.er);
    // The solver's own figure, on the grid delays are solved on
    expect(eff).toBeCloseTo(solveLine(setup, 4).eff, 9);
    const per = delayPerUnit(doc);
    expect(per(L.TOP, mil(10))).toBeCloseTo(PS_PER_UNIT * Math.sqrt(eff), 12);
    // A wider track has more of its field in the board: slower
    expect(per(L.TOP, mil(40))).toBeGreaterThan(per(L.TOP, mil(10)));
    // About 6 ps a millimetre on ordinary board material
    const psPerMm = per(L.TOP, mil(10)) * 393_700.79;
    expect(psPerMm).toBeGreaterThan(4.5);
    expect(psPerMm).toBeLessThan(7.5);
  });
  it('a track between two dielectrics of one constant runs wholly in it; a via is timed through the dielectrics between the two layers', () => {
    const doc = board();
    let rows = readStack(doc.board.bag!, doc.board.copperStack);
    for (let k = 0; k < 2; k++) rows = addStackLayer(rows, rows.findIndex((r) => r.layer === L.TOP), false)!.rows;
    setStack(doc, rows).apply();
    rows = readStack(doc.board.bag!, doc.board.copperStack);
    const inner = rows.find((r) => r.kind === 'signal' && r.layer !== L.TOP && r.layer !== L.BOTTOM)!;
    const s = layerSection(rows, inner.layer!)!;
    expect(s.kind).toBe('stripline');
    if (Math.abs(s.below!.er - s.over!.er) < 1e-6) expect(delayPerUnit(doc)(inner.layer!, mil(8))).toBeCloseTo(PS_PER_UNIT * Math.sqrt(s.below!.er), 12);
    // Top to bottom: every dielectric at its own speed (and the inner copper passed on the way)
    const want = rows.reduce((sum, r, i) => {
      if (r.kind === 'dielectric') return sum + r.height * Math.sqrt(Math.max(r.dielConst, 1));
      if ((r.kind === 'signal' || r.kind === 'plane') && r.layer !== L.TOP && r.layer !== L.BOTTOM) { const d = rows.slice(0, i).reverse().find((x) => x.kind === 'dielectric')!; return sum + r.copper * Math.sqrt(Math.max(d.dielConst, 1)); }
      return sum;
    }, 0) * PS_PER_UNIT;
    expect(viaDelay(doc)(L.TOP, L.BOTTOM)).toBeCloseTo(want, 9);
    expect(viaDelay(doc)(L.TOP, L.TOP)).toBe(0);
    expect(viaDelay(doc)(L.TOP, inner.layer!)).toBeLessThan(viaDelay(doc)(L.TOP, L.BOTTOM));
  });
  it('a net\'s delay: each track by its layer, and the via it changes layer by; a via its net leaves on one layer adds nothing', () => {
    const doc = board(), per = delayPerUnit(doc), through = viaDelay(doc);
    const t = netTimings(doc);
    expect(t.get(0)!.length).toBe(mil(3000));
    expect(t.get(0)!.delay).toBeCloseTo(mil(3000) * per(L.TOP, mil(10)), 6);
    expect(t.get(0)!.vias).toBe(0);
    const b = t.get(1)!;
    expect(b.vias).toBe(1);
    expect(b.viaDelay).toBeCloseTo(through(L.TOP, L.BOTTOM), 9);
    expect(b.delay).toBeCloseTo(mil(2000) * per(L.TOP, mil(10)) + mil(800) * per(L.BOTTOM, mil(10)) + through(L.TOP, L.BOTTOM), 6);
    expect(netTiming(doc, 1)).toEqual(b);
    // A via on net A where only its top track passes: a test point, not a change of layer
    addVias(doc, [{ at: M(4500, 2000), diameter: mil(28), hole: mil(14), net: 0 }]).apply();
    expect(netTiming(doc, 0).vias).toBe(0);
    expect(delayText(438.26)).toBe('438.3 ps');
    expect(delayText(1250)).toBe('1.25 ns');
  });
});

describe('Length and Matched Lengths rules in delay units (26.219)', () => {
  it('a Length rule in delay units is checked in picoseconds, and says so', () => {
    const doc = board(), a = netTiming(doc, 0).delay;
    withRule(doc, 'Length', { USEDELAYUNITS: 'TRUE', MINDELAY: String(Math.round(a) + 50), MAXDELAY: '5000' });
    const v = runDrc(doc, new Set(['Length'])).violations;
    expect(v.length).toBe(3);
    expect(v[0]!.message).toMatch(/Length Constraint \(Min=\d+ps\) \(Max=5000ps\): Net \w Signal Delay = [\d.]+ps/);
    withRule(doc, 'Length', { USEDELAYUNITS: 'TRUE', MINDELAY: '0', MAXDELAY: '5000' });
    expect(runDrc(doc, new Set(['Length'])).violations).toEqual([]);
  });
  it('the target From Rules is in the rule\'s own units: the greatest delay among the matched nets', () => {
    const doc = board();
    withRule(doc, 'MatchedLengths', { USEDELAYUNITS: 'TRUE', DELAYTOLERANCE: '2', CHECKOTHERS: 'TRUE' });
    const longest = Math.max(...[0, 1, 2].map((n) => netTiming(doc, n).delay));
    const t = ruleTarget(doc, 2)!;
    expect(t.ps).toBe(true);
    expect(t.target).toBeCloseTo(longest, 9);
    // By length the same rule gives the longest length
    withRule(doc, 'MatchedLengths', { USEDELAYUNITS: 'FALSE', TOLERANCE: '10mil' });
    expect(ruleTarget(doc, 2)).toEqual({ target: mil(3000), why: 'MatchedLengths_T' });
  });
});

describe('length tuning in time (26.219)', () => {
  it('a group of nets tuned to a stated number of picoseconds: a Length rule\'s minimum in delay units, each net by its own layers', () => {
    const doc = board();
    const before = [0, 1, 2].map((n) => netTiming(doc, n));
    withRule(doc, 'Length', { USEDELAYUNITS: 'TRUE', MINDELAY: '600', MAXDELAY: '610' });
    const r = equaliseNetLengths(doc, (c) => c.apply());
    expect(r.short).toBe(0);
    expect(r.nets.length).toBe(3);
    const after = [0, 1, 2].map((n) => netTiming(doc, n));
    for (const [n, t] of after.entries()) {
      expect(r.nets.find((x) => x.name === 'ABC'[n])!.ps).toBe(true);
      expect(t.delay, `net ${'ABC'[n]}`).toBeGreaterThan(600 - 0.05);
      expect(t.delay, `net ${'ABC'[n]}`).toBeLessThan(600.5);
      expect(t.length).toBeGreaterThan(before[n]!.length);
    }
    // It is their times that are one now, not their lengths: the net that changes layer is shorter by what its via takes
    expect(after[1]!.length).toBeLessThan(after[0]!.length - mil(5));
    expect((after[0]!.length - after[1]!.length) * delayPerUnit(doc)(L.TOP, mil(10))).toBeCloseTo(after[1]!.viaDelay, 0);
    expect(runDrc(doc, new Set(['Length', 'Clearance', 'ShortCircuit'])).violations).toEqual([]);
  });
  it('Matched Lengths in delay units: the shorter nets are brought to the slowest within the tolerance in picoseconds', () => {
    const doc = board();
    withRule(doc, 'MatchedLengths', { USEDELAYUNITS: 'TRUE', DELAYTOLERANCE: '1', CHECKOTHERS: 'TRUE' });
    expect(runDrc(doc, new Set(['MatchedLengths'])).violations.length).toBeGreaterThan(0);
    const r = equaliseNetLengths(doc, (c) => c.apply());
    expect(r.short).toBe(0);
    const d = [0, 1, 2].map((n) => netTiming(doc, n).delay);
    expect(Math.max(...d) - Math.min(...d)).toBeLessThan(1);
    expect(runDrc(doc, new Set(['MatchedLengths'])).violations).toEqual([]);
  });
  it('the tool tunes to a time typed in picoseconds, and to a layer\'s own pattern where one is kept for it', () => {
    const doc = board(), ed = new PcbEditor(doc);
    ed.scene();
    const was = { ...settings };
    try {
      updateSettings({ pcbTuneTarget: 'manual', pcbTuneUnits: 'delay', pcbTuneManualPs: 560, pcbTuneLayers: { [String(L.BOTTOM)]: { style: 'mitered', amplitude: 60, space: 30, miter: 50 } } });
      expect(tuneTarget(doc, 2)).toEqual({ target: 560, why: 'Manual', ps: true });
      // The bottom layer has a pattern of its own; the top takes the common one
      expect(tunePattern(L.BOTTOM).amplitude).toBe(mil(60));
      expect(tunePattern(L.TOP).amplitude).toBe(mil(settings.pcbTuneAmplitude));
      const tool = new LengthTuneTool(ed, false);
      ed.setTool(tool);
      // Net C, on the bottom: click its track near its start, move along it and to one side, click
      tool.pointerMove(at(1700, 3200)); tool.pointerDown(at(1700, 3200));
      tool.pointerMove(at(3900, 3260));
      expect(tool.hint()).toMatch(/C: [\d.]+ ps of 560 ps \(100%, Manual\)/);
      tool.pointerDown(at(3900, 3260));
      ed.setTool(null);
      const t = netTiming(ed.doc, 2);
      expect(t.delay).toBeGreaterThan(559.9);
      expect(t.delay).toBeLessThan(560.5);
      // The bumps are the bottom layer's own: none higher than its 60 mil
      const ys = ed.doc.prims.filter((p) => p.kind === 'track' && p.net === 2).flatMap((p) => (p.kind === 'track' ? [p.a.y, p.b.y] : []));
      expect(Math.max(...ys) - mil(3200)).toBeLessThanOrEqual(mil(60) + 1);
      expect(Math.max(...ys)).toBeGreaterThan(mil(3200));
    } finally { updateSettings(was); }
  });
});
