import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { newRule } from '../src/formats/altium/rules';
import { readStack } from '../src/model/pcbStack';
import { widthOnLayer } from '../src/model/drc';
import { pairWizardRules } from '../src/model/diffPairs';
import { L } from '../src/model/layers';
import { layerFigures, signalRows } from '../src/analysis/stackImpedance';
import { layerSetup } from '../src/analysis/delay';
import { solveLine } from '../src/analysis/field2d';
import { mil } from '../src/core/units';

describe('impedance from the layer stack, by the field solver (26.219)', () => {
  const doc = readPcbDoc(newPcbDocBytes('Z.PcbDoc'), 'Z.PcbDoc');
  const rows = readStack(doc.board.bag!, doc.board.copperStack);

  it('each signal layer: a track\'s impedance and delay, a pair\'s differential impedance, and the widths that give the impedances asked', { timeout: 60_000 }, () => {
    const layers = signalRows(rows);
    expect(layers.map((r) => r.layer)).toEqual([L.TOP, L.BOTTOM]);
    const kept = new Map();
    const figs = layers.map((r) => layerFigures(rows, r, { width: mil(10), gap: mil(8), ohms: 50, ohmsPair: 100 }, kept)!);
    const top = figs[0]!;
    expect(top.kind).toBe('microstrip');
    expect(top.z0).toBeGreaterThan(20);
    expect(top.z0).toBeLessThan(200);
    // Two tracks side by side: less than twice one track alone (they couple)
    expect(top.zdiff!).toBeLessThan(2 * top.z0);
    expect(top.zdiff!).toBeGreaterThan(top.z0);
    // The widths found give the impedances asked, solved again from the stack
    expect(solveLine(layerSetup(rows, L.TOP, top.widthFor!)!, 4).z0).toBeCloseTo(50, 0);
    expect(Math.abs(solveLine(layerSetup(rows, L.TOP, top.widthForPair!, mil(8))!, 4).pair!.differential - 100)).toBeLessThan(2);
    // A two-layer board is the same from both sides: the bottom layer is the top's figures, solved once
    expect(figs[1]!.z0).toBe(top.z0);
    expect(kept.size).toBe(1);
  });

  it('the pair rule wizard keeps a width of its own for a layer, and widens the layer\'s limits to hold it', () => {
    const { rules, made } = pairWizardRules(doc, { cls: 'All Differential Pairs', prefix: 'P', minW: mil(8), prefW: mil(10), maxW: mil(12), minG: mil(6), prefG: mil(8), maxG: mil(10), uncoupled: mil(500), tol: mil(20),
      layerWidths: new Map([[L.TOP, mil(14.5)]]) });
    const dp = rules.find((r) => r.bag.get('NAME') === made[0])!;
    expect([dp.bag.get('TOPLAYER_MINWIDTH'), dp.bag.get('TOPLAYER_PREFWIDTH'), dp.bag.get('TOPLAYER_MAXWIDTH')]).toEqual(['8mil', '14.5mil', '14.5mil']);
    expect([dp.bag.get('BOTTOMLAYER_MINWIDTH'), dp.bag.get('BOTTOMLAYER_PREFWIDTH'), dp.bag.get('BOTTOMLAYER_MAXWIDTH')]).toEqual(['8mil', '10mil', '12mil']);
  });

  it('a Width rule\'s width on a layer: the layer\'s own where the rule keeps one, else the rule\'s', () => {
    const r = newRule('Width', 'W', 1);
    r.bag.set('MINLIMIT', '6mil'); r.bag.set('PREFEREDWIDTH', '10mil'); r.bag.set('MAXLIMIT', '20mil');
    expect(widthOnLayer(r, L.TOP)).toEqual({ min: mil(6), pref: mil(10), max: mil(20) });
    r.bag.set('TOPLAYER_PREFWIDTH', '13.2mil'); r.bag.set('TOPLAYER_MAXWIDTH', '25mil');
    expect(widthOnLayer(r, L.TOP)).toEqual({ min: mil(6), pref: mil(13.2), max: mil(25) });
    expect(widthOnLayer(r, L.BOTTOM)).toEqual({ min: mil(6), pref: mil(10), max: mil(20) });
  });
});
