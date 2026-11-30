/**
 * The Polygon Connect Style is a rule of two scopes, between a pad or a via and the pour that meets
 * it: a rule may name the pour (InPolygonClass, InNamedPolygon) under either scope. Until 26.216
 * a repour asked only whether the pad matched the first scope, so a rule that named the pour was
 * never taken, and pads meant to be joined directly got thermal reliefs.
 */
import { describe, expect, it } from 'vitest';
import { PropertyBag } from '../src/formats/altium/props';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { BINARY_KINDS, newRule, ruleName, type PcbClass } from '../src/formats/altium/rules';
import { ruleBetween } from '../src/model/drc';
import { inPour, type PcbDocument } from '../src/model/pcb';
import { computePour, pourPrim } from '../src/model/pour';

const area = (r: ReturnType<typeof computePour>) => r.regions.reduce((s, x) => {
  const of = (o: { x: number; y: number }[]) => Math.abs(o.reduce((a, p, i) => { const q = o[(i + 1) % o.length]!; return a + p.x * q.y - q.x * p.y; }, 0) / 2);
  return s + of(x.outline) - x.holes.reduce((h, o) => h + of(o), 0);
}, 0);

/** The demo board without its poured copper, with a rule above its own (All, All: Relief) that joins directly what its two scopes take. */
function board(scope1: string, scope2: string, members: string[] = []): PcbDocument {
  const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
  doc.prims = doc.prims.filter((p) => !inPour(p));
  const rule = newRule('PolygonConnect', 'PolygonConnect_Solid', 1);
  rule.bag.set('SCOPE1EXPRESSION', scope1); rule.bag.set('SCOPE2EXPRESSION', scope2); rule.bag.set('CONNECTSTYLE', 'Direct');
  for (const r of doc.rules) if (r.bag.get('RULEKIND') === 'PolygonConnect') r.bag.set('PRIORITY', '2');
  doc.rules = [...doc.rules, rule];
  const cls: PcbClass = { name: 'Solid', kind: 7, members, superClass: false, bag: PropertyBag.from({ NAME: 'Solid', KIND: '7', SUPERCLASS: 'FALSE', ...Object.fromEntries(members.map((m, i) => [`M${i}`, m])) }) };
  doc.classes = [...doc.classes, cls];
  return doc;
}
const pourOf = (doc: PcbDocument) => computePour(doc, doc.polygons[0]!);
const ruleAt = (doc: PcbDocument) => {
  const poly = doc.polygons[0]!, pad = doc.prims.find((p) => (p.kind === 'pad' || p.kind === 'via') && p.net === poly.net)!;
  return ruleName(ruleBetween(doc, 'PolygonConnect', pad, pourPrim(poly))!);
};

describe('the Polygon Connect Style between a pad and its pour (26.216)', () => {
  const relief = area(pourOf(board('InNet(\'No Such Net\')', 'All')));

  it('a rule that names the pour\'s class joins its pads directly, under either scope', () => {
    const name = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc').polygons[0]!.name;
    for (const [s1, s2] of [['InPolygonClass(\'Solid\')', 'All'], ['All', 'InPolygonClass(\'Solid\')'], [`InNamedPolygon('${name}')`, 'IsPad Or IsVia']]) {
      const doc = board(s1!, s2!, [name]);
      expect(ruleAt(doc), `${s1} / ${s2}`).toBe('PolygonConnect_Solid');
      // (no gap is cut round the pads and no spokes are laid: more copper than with reliefs)
      expect(area(pourOf(doc)), `${s1} / ${s2}`).toBeGreaterThan(relief * 1.0005);
    }
  });

  it('a pour that is not of the class keeps the rule below, and its reliefs', () => {
    const doc = board('InPolygonClass(\'Solid\')', 'All', ['Some Other Pour']);
    expect(ruleAt(doc)).toBe('PolygonConnect');
    expect(area(pourOf(doc))).toBeCloseTo(relief, -3);
  });

  it('both scopes are asked: a rule for vias only leaves the pads their reliefs', () => {
    const vias = board('IsVia', 'InPolygonClass(\'Solid\')', [readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc').polygons[0]!.name]);
    const poly = vias.polygons[0]!, self = pourPrim(poly);
    const same = vias.prims.filter((p) => (p.kind === 'pad' || p.kind === 'via') && p.net === poly.net);
    for (const p of same) expect(ruleName(ruleBetween(vias, 'PolygonConnect', p, self)!)).toBe(p.kind === 'via' ? 'PolygonConnect_Solid' : 'PolygonConnect');
  });

  it('the rule has two scopes in the rules editor, as it has in the file', () => {
    expect(BINARY_KINDS.has('PolygonConnect')).toBe(true);
  });
});
