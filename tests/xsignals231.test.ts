import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { PropertyBag } from '../src/formats/altium/props';
import { newRule, ruleKind } from '../src/formats/altium/rules';
import { addArcs, addPads, addTracks, addVias, replaceRules } from '../src/model/pcbEdit';
import { L } from '../src/model/layers';
import type { PcbDocument, PcbPad } from '../src/model/pcb';
import { runDrc } from '../src/model/drc';
import { evalQuery, queryContext } from '../src/model/query';
import { netLength, ruleTarget } from '../src/model/lengthTune';
import { PATH_REFUSAL, describePath, isPath, padPath, seriesChain, seriesParts, type NetPath } from '../src/model/netPath';
import { tuneTarget } from '../src/model/tuneEdit';
import { settings, updateSettings } from '../src/core/settings';
import { padByLabel, padLabel, readXSignals, setXSignals, xsignalBetween, xsignalClasses, xsignalInfo, xsignalsThrough, type XSignal } from '../src/model/xsignals';
import { viaHeight } from '../src/analysis/delay';
import { mil } from '../src/core/units';

/**
 * 26.231 (R25a): the routed length between two pads, and xSignals. A net's length is the sum of
 * its copper; the length between two of its pads is the shortest way along it, and over several
 * nets where a series part leads from one to the next. Rules whose scope names an xSignal check
 * that length, and length tuning tunes to it.
 */

const M = (x: number, y: number) => ({ x: mil(x), y: mil(y) });
const W = mil(10);

/** A new board with these nets and parts (each with pads: name, place, net). */
function board(nets: string[], parts: Record<string, [string, number, number, string, ('top' | 'bottom' | 'through')?][]> = {}): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Paths.PcbDoc'), 'Paths.PcbDoc');
  for (const name of nets) doc.nets.push({ index: doc.nets.length, name, bag: PropertyBag.from({ NAME: name, VISIBLE: 'TRUE' }) });
  for (const [designator, pads] of Object.entries(parts)) {
    const component = doc.components.length;
    doc.components.push({ index: component, designator, pattern: 'P', at: M(pads[0]![1], pads[0]![2]), rotation: 0, layer: L.TOP, bag: PropertyBag.from({ PATTERN: 'P' }), nameOn: true, commentOn: false });
    addPads(doc, pads.map(([name, x, y, net, side]) => ({
      name, at: M(x, y), w: mil(60), h: mil(60), shape: 'rect' as const, net: nets.indexOf(net), component,
      layer: side === 'through' ? L.MULTI : side === 'bottom' ? L.BOTTOM : L.TOP, ...(side === 'through' ? { hole: mil(30) } : {}),
    }))).apply();
  }
  return doc;
}
const track = (doc: PcbDocument, net: number, pts: [number, number][], layer: number = L.TOP) =>
  addTracks(doc, pts.slice(1).map((p, i) => ({ layer, a: M(...pts[i]!), b: M(...p), width: W, net }))).apply();
const pad = (doc: PcbDocument, label: string) => padByLabel(doc, label);
const path = (doc: PcbDocument, a: string, b: string): NetPath => { const r = padPath(doc, pad(doc, a), pad(doc, b)); if (!isPath(r)) throw new Error(`no path: ${r}`); return r; };
const withRule = (doc: PcbDocument, kind: string, scope: string, props: Record<string, string>): void => {
  const r = newRule(kind, `${kind}_X`, 1);
  r.bag.set('SCOPE1EXPRESSION', scope);
  for (const [k, v] of Object.entries(props)) r.bag.set(k, v);
  replaceRules(doc, [...doc.rules.filter((x) => ruleKind(x) !== kind), r]).apply();
};

/** A net with a branch: U1 and U2 at the ends of a bar, U3 at the foot of a stem from its middle. */
function branched(oneBar = false): PcbDocument {
  const doc = board(['A'], { U1: [['1', 1000, 1000, 'A']], U2: [['1', 3000, 1000, 'A']], U3: [['1', 2000, 2000, 'A']] });
  if (oneBar) track(doc, 0, [[1000, 1000], [3000, 1000]]); else track(doc, 0, [[1000, 1000], [2000, 1000], [3000, 1000]]);
  track(doc, 0, [[2000, 1000], [2000, 2000]]);
  return doc;
}
/** A driver, a series resistor and a receiver: U1-1, net A, R1, net B, U2-1. */
function series(): PcbDocument {
  const doc = board(['A', 'B', 'C'], { U1: [['1', 1000, 5000, 'A']], R1: [['1', 2000, 5000, 'A'], ['2', 2100, 5000, 'B']], U2: [['1', 3000, 5000, 'B'], ['2', 3000, 6000, 'C'], ['3', 3000, 6500, 'C']] });
  track(doc, 0, [[1000, 5000], [2000, 5000]]);
  track(doc, 1, [[2100, 5000], [3000, 5000]]);
  return doc;
}

describe('the routed length between two pads (26.231)', () => {
  it('on a net with a branch it is the way between the two pads, not the net\'s length', () => {
    const doc = branched();
    expect(netLength(doc, 0)).toBe(mil(3000));
    const ends = path(doc, 'U1-1', 'U2-1'), foot = path(doc, 'U1-1', 'U3-1');
    expect(ends.length).toBeCloseTo(mil(2000), 3);
    expect(foot.length).toBeCloseTo(mil(2000), 3);
    expect(foot.copper).toBeCloseTo(mil(2000), 3);
    expect([foot.inside, foot.vias, foot.viaLength, foot.parts.length]).toEqual([0, 0, 0, 0]);
    expect(foot.nets).toEqual([0]);
    // The pads at its ends and the two tracks walked, in order; the third track is not on the way
    expect(foot.prims.map((i) => doc.prims[i]!.kind)).toEqual(['pad', 'track', 'track', 'pad']);
    expect(foot.prims[0]).toBe(pad(doc, 'U1-1'));
    expect(foot.prims.at(-1)).toBe(pad(doc, 'U3-1'));
    expect(foot.lines.length).toBe(2);
  });

  it('a stem that ends on the middle of a track joins it there', () => {
    const doc = branched(true);
    const foot = path(doc, 'U1-1', 'U3-1');
    expect(foot.length).toBeCloseTo(mil(2000), 3);
    expect(path(doc, 'U3-1', 'U2-1').length).toBeCloseTo(mil(2000), 3);
    expect(path(doc, 'U1-1', 'U2-1').length).toBeCloseTo(mil(2000), 3);
  });

  it('a loop is taken by its shorter side, and copper laid twice counts once', () => {
    const doc = board(['A'], { U1: [['1', 1000, 1000, 'A']], U2: [['1', 2000, 1000, 'A']] });
    track(doc, 0, [[1000, 1000], [2000, 1000]]);
    track(doc, 0, [[1000, 1000], [1000, 1500], [2000, 1500], [2000, 1000]]);
    track(doc, 0, [[1200, 1000], [1800, 1000]]);
    expect(netLength(doc, 0)).toBe(mil(1000 + 2000 + 600));
    expect(path(doc, 'U1-1', 'U2-1').length).toBeCloseTo(mil(1000), 3);
  });

  it('an arc counts by its length, and a track that stops short of the pad\'s centre by the rest to the centre', () => {
    const doc = board(['A'], { U1: [['1', 1000, 1000, 'A']], U2: [['1', 2100, 2100, 'A']] });
    track(doc, 0, [[1020, 1000], [2000, 1000]]);
    addArcs(doc, [{ layer: L.TOP, c: M(2000, 1100), r: mil(100), start: 270, end: 360, width: W, net: 0 }]).apply();
    track(doc, 0, [[2100, 1100], [2100, 2100]]);
    const p = path(doc, 'U1-1', 'U2-1');
    expect(p.inside).toBeCloseTo(mil(20), 3);
    expect(p.copper).toBeCloseTo(mil(980) + (Math.PI / 2) * mil(100) + mil(1000), 0);
    expect(p.length).toBeCloseTo(p.copper + p.inside, 6);
    expect(p.prims.map((i) => doc.prims[i]!.kind)).toEqual(['pad', 'track', 'arc', 'track', 'pad']);
  });

  it('a via counts by its height between the two layers, and a track that only passes one does not pay it', () => {
    const doc = board(['A'], { U1: [['1', 1000, 3000, 'A']], U2: [['1', 3000, 3000, 'A', 'bottom']], U3: [['1', 3000, 3500, 'A']] });
    track(doc, 0, [[1000, 3000], [2000, 3000]]);
    addVias(doc, [{ at: M(2000, 3000), diameter: mil(50), hole: mil(28), net: 0 }]).apply();
    track(doc, 0, [[2000, 3000], [3000, 3000]], L.BOTTOM);
    track(doc, 0, [[2000, 3000], [2000, 3500], [3000, 3500]]);
    const h = viaHeight(doc)(L.TOP, L.BOTTOM);
    expect(h).toBeGreaterThan(0);
    const down = path(doc, 'U1-1', 'U2-1'), level = path(doc, 'U1-1', 'U3-1');
    expect([down.vias, down.viaLength]).toEqual([1, h]);
    expect(down.copper).toBeCloseTo(mil(2000), 3);
    expect(down.length).toBeCloseTo(mil(2000) + h, 3);
    expect(down.prims.map((i) => doc.prims[i]!.kind)).toEqual(['pad', 'track', 'via', 'track', 'pad']);
    expect([level.vias, level.viaLength]).toEqual([0, 0]);
    expect(level.length).toBeCloseTo(mil(2500), 3);
  });

  it('a through-hole pad is left on either side at no cost when it is an end, and at its height when it is passed', () => {
    const doc = board(['A'], { J1: [['1', 1000, 1000, 'A', 'through']], J2: [['1', 2000, 1000, 'A', 'through']], U1: [['1', 3000, 1000, 'A', 'bottom']] });
    track(doc, 0, [[1000, 1000], [2000, 1000]]);
    track(doc, 0, [[2000, 1000], [3000, 1000]], L.BOTTOM);
    expect(path(doc, 'J1-1', 'J2-1').length).toBeCloseTo(mil(1000), 3);
    expect(path(doc, 'J2-1', 'U1-1').length).toBeCloseTo(mil(1000), 3);
    const through = path(doc, 'J1-1', 'U1-1');
    expect(through.vias).toBe(1);
    expect(through.length).toBeCloseTo(mil(2000) + viaHeight(doc)(L.TOP, L.BOTTOM), 3);
  });

  it('two pads on two nets are joined through a series part, which itself counts nothing', () => {
    const doc = series();
    const parts = seriesParts(doc);
    expect(parts.map((s) => doc.components[s.component]!.designator)).toEqual(['R1']);
    expect(seriesChain(doc, 0, 1)!.length).toBe(1);
    expect(seriesChain(doc, 0, 2)).toBeNull();
    const p = path(doc, 'U1-1', 'U2-1');
    expect(p.length).toBeCloseTo(mil(1900), 3);
    expect(p.nets).toEqual([0, 1]);
    expect(p.parts.map((c) => doc.components[c]!.designator)).toEqual(['R1']);
    expect(p.prims.map((i) => { const q = doc.prims[i]!; return q.kind === 'pad' ? padLabel(doc, q as PcbPad) : q.kind; })).toEqual(['U1-1', 'track', 'R1-1', 'R1-2', 'track', 'U2-1']);
    // The other way round it is the same length
    expect(path(doc, 'U2-1', 'U1-1').length).toBeCloseTo(mil(1900), 3);
  });

  it('says why there is no path', () => {
    const doc = series();
    const no = (a: string, b: string) => padPath(doc, pad(doc, a), pad(doc, b));
    expect(no('U1-1', 'U1-1')).toBe('same');
    expect(no('U1-1', 'U2-2')).toBe('unjoined');
    expect(padPath(doc, pad(doc, 'U1-1'), doc.prims.findIndex((p) => p.kind === 'track'))).toBe('pads');
    // Not routed all the way: the track of net B taken away
    const open = board(['A'], { U1: [['1', 1000, 1000, 'A']], U2: [['1', 3000, 1000, 'A']] });
    track(open, 0, [[1000, 1000], [2000, 1000]]);
    expect(padPath(open, pad(open, 'U1-1'), pad(open, 'U2-1'))).toBe('open');
    for (const text of Object.values(PATH_REFUSAL)) expect(text).toMatch(/^[A-Z].*[a-z)]$/);
  });
});

describe('xSignals (26.231)', () => {
  const two = (): { doc: PcbDocument; list: XSignal[] } => {
    // Two signals through series resistors, the second 400 mil shorter
    const doc = board(['A', 'B', 'C', 'D', 'E'], {
      U1: [['1', 1000, 5000, 'A'], ['2', 1000, 6000, 'C']], R1: [['1', 2000, 5000, 'A'], ['2', 2100, 5000, 'B']], R2: [['1', 2000, 6000, 'C'], ['2', 2100, 6000, 'D']],
      U2: [['1', 3000, 5000, 'B'], ['2', 2600, 6000, 'D'], ['3', 3000, 7000, 'E']],
    });
    track(doc, 0, [[1000, 5000], [2000, 5000]]); track(doc, 1, [[2100, 5000], [3000, 5000]]);
    track(doc, 2, [[1000, 6000], [2000, 6000]]); track(doc, 3, [[2100, 6000], [2600, 6000]]);
    const made = xsignalsThrough(doc, [doc.components.findIndex((c) => c.designator === 'R1'), doc.components.findIndex((c) => c.designator === 'R2')], []);
    expect(made.left).toEqual([]);
    const list = made.made.map((x) => ({ ...x, cls: 'BUS' }));
    setXSignals(doc, list).apply();
    return { doc, list };
  };

  it('are made through series parts, named after their nets, and kept in the board\'s file', () => {
    const { doc, list } = two();
    expect(list).toEqual([{ name: 'A_B', from: 'U1-1', to: 'U2-1', cls: 'BUS' }, { name: 'C_D', from: 'U1-2', to: 'U2-2', cls: 'BUS' }]);
    expect(xsignalClasses(list)).toEqual(['BUS']);
    const back = readPcbDoc(writePcbDoc(doc), 'Paths.PcbDoc');
    expect(readXSignals(back.board.bag)).toEqual(list);
    // One between two picked pads: on one net it has the net's name; a name taken is numbered
    const a = pad(doc, 'U1-1'), b = pad(doc, 'R1-1');
    expect(xsignalBetween(doc, a, b, [])).toEqual({ name: 'A', from: 'U1-1', to: 'R1-1', cls: '' });
    expect(xsignalBetween(doc, a, pad(doc, 'U2-1'), ['A_B'])).toMatchObject({ name: 'A_B_2' });
    expect(xsignalBetween(doc, a, pad(doc, 'U2-3'), [])).toBe('unjoined');
    // A part that is not in series is left out and named
    expect(xsignalsThrough(doc, [doc.components.findIndex((c) => c.designator === 'U2')], []).left).toEqual(['U2: not a part of two pads between two nets']);
  });

  it('have the path\'s length, and their primitives answer InxSignal and InxSignalClass', () => {
    const { doc } = two();
    const info = xsignalInfo(doc);
    expect(info.paths.map((p) => (isPath(p) ? Math.round(p.length / mil(1)) : p))).toEqual([1900, 1500]);
    expect(xsignalInfo(doc)).toBe(info);
    const ctx = queryContext(doc);
    const onAB = doc.prims.find((p) => p.kind === 'track' && p.net === 1)!, onCD = doc.prims.find((p) => p.kind === 'track' && p.net === 3)!, off = doc.prims[pad(doc, 'U2-3')]!;
    expect(evalQuery("InxSignal('A_B')", onAB, ctx)).toBe(true);
    expect(evalQuery("InxSignal('A_B')", onCD, ctx)).toBe(false);
    expect(evalQuery("InxSignalClass('BUS')", onCD, ctx)).toBe(true);
    expect(evalQuery("InxSignalClass('BUS')", off, ctx)).toBe(false);
    expect(evalQuery("InxSignalClass('All xSignals')", onAB, ctx)).toBe(true);
    expect(evalQuery("InxSignalClass('All xSignals')", off, ctx)).toBe(false);
    // A name none of them has is not decided: it may be an xSignal of the file that is not read
    expect(evalQuery("InxSignal('Other')", onAB, ctx)).toBeNull();
    expect(evalQuery("InxSignalClass('DDR')", onAB, ctx)).toBeNull();
    // An xSignal whose pad is gone, or that is not routed through, has no length and says why
    setXSignals(doc, [...info.list, { name: 'Gone', from: 'U9-1', to: 'U2-1', cls: '' }, { name: 'Apart', from: 'U1-1', to: 'U2-3', cls: '' }]).apply();
    expect(xsignalInfo(doc).paths.slice(2)).toEqual(['missing', 'unjoined']);
  });

  it('a Length rule about an xSignal checks the path, and leaves the nets alone', () => {
    const { doc } = two();
    withRule(doc, 'Length', "InxSignal('A_B')", { MINLIMIT: '100mil', MAXLIMIT: '1500mil' });
    const v = runDrc(doc, new Set(['Length'])).violations;
    expect(v.length).toBe(1);
    expect(v[0]!.message).toBe('Length Constraint (Min=100mil) (Max=1500mil): xSignal A_B Signal Length = 1900mil');
    withRule(doc, 'Length', "InxSignal('A_B')", { MINLIMIT: '100mil', MAXLIMIT: '2000mil' });
    expect(runDrc(doc, new Set(['Length'])).violations).toEqual([]);
  });

  it('a Matched Lengths rule about a class of xSignals matches their paths, and tuning takes its target from it', () => {
    const { doc } = two();
    withRule(doc, 'MatchedLengths', "InxSignalClass('BUS')", { TOLERANCE: '100mil' });
    const v = runDrc(doc, new Set(['MatchedLengths'])).violations;
    expect(v.map((x) => x.message)).toEqual(['Matched Lengths Constraint (Tolerance=100mil): xSignal C_D Length = 1500mil, 400mil shorter than xSignal A_B (1900mil)']);
    // Net D (500 mil of track) is on the short xSignal: it is to gain the 400 mil the xSignal lacks
    expect(netLength(doc, 3)).toBe(mil(500));
    const t = ruleTarget(doc, 3)!;
    expect(t.why).toBe('MatchedLengths_X, xSignal C_D');
    expect(t.target).toBeCloseTo(mil(900), 3);
    // A net no xSignal passes is asked as before
    expect(ruleTarget(doc, 4)).toBeNull();
    withRule(doc, 'MatchedLengths', "InxSignalClass('BUS')", { TOLERANCE: '500mil' });
    expect(runDrc(doc, new Set(['MatchedLengths'])).violations).toEqual([]);
  });

  it('a net is tuned to a length of the xSignal that passes it, with no rule', () => {
    const { doc } = two();
    const was = { pcbTuneTarget: settings.pcbTuneTarget, pcbTuneXSignal: settings.pcbTuneXSignal, pcbTuneXSignalLength: settings.pcbTuneXSignalLength };
    try {
      updateSettings({ pcbTuneTarget: 'xsignal', pcbTuneXSignal: 'C_D', pcbTuneXSignalLength: 2000 });
      // The xSignal is 1500 mil and is to be 2000: net D, 500 mil of track, is to be 1000
      const t = tuneTarget(doc, 3)!;
      expect(t.why).toBe('xSignal C_D');
      expect(t.target).toBeCloseTo(mil(1000), 3);
      // A net the xSignal does not pass has no such target
      expect(tuneTarget(doc, 1)).toBeNull();
    } finally { updateSettings(was); }
  });

  it('is said in words: the two pads, the length, what it is made of and the parts crossed', () => {
    const { doc } = two();
    const p = padPath(doc, pad(doc, 'U1-1'), pad(doc, 'U2-1')) as NetPath;
    const fmt = (n: number) => `${Math.round(n / mil(1))}mil`;
    expect(describePath(doc, p, (q) => padLabel(doc, q), fmt)).toBe('U1-1 to U2-1: 1900mil, through R1');
    expect(describePath(doc, { ...p, inside: mil(20), vias: 2, viaLength: mil(124), parts: [] }, (q) => padLabel(doc, q), fmt)).toBe('U1-1 to U2-1: 1900mil (tracks and arcs 1900mil, inside pads and vias 20mil, 2 layer changes 124mil)');
  });
});
