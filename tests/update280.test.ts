/**
 * 26.280: a symbol drawn again about another reference point. Update From Libraries keeps the pins of a placed part on their
 * wires, whichever way it is turned; and the chips of the circuit blocks, whose symbols have their reference point in the
 * middle now, stand in their circuits as they did.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SCH_UNIT } from '../src/core/units';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { demoSchDoc } from '../src/formats/synthetic/demo';
import { demoSchLib } from '../src/formats/synthetic/demoLib';
import type { PropertyBag } from '../src/formats/altium/props';
import { SR, bagOf, deriveObject, schCoord, setSchCoord, type SchDocument } from '../src/model/sch';
import { replaceBags } from '../src/model/schEdit';
import { identity, transformBag, withChildren } from '../src/model/schTransform';
import { applyPartUpdates, updatedPart } from '../src/model/schUpdate';
import { blockSymbol, loadBlockParts } from '../src/design/parts';
import { corner } from '../src/design/draw';

const lib = readSchLib(demoSchLib(), 'Demo.SchLib'), sym = (ref: string) => lib.symbols.find((s) => s.libRef === ref)!;
const part = (d: SchDocument, des: string) => d.objects.find((o) => o.kind === 'component' && o.designator === des)!;
const pins = (d: SchDocument, des: string) => Object.fromEntries(d.objects.flatMap((o) => (o.kind === 'pin' && o.owner === part(d, des).index ? [[o.designator, `${o.at.x / SCH_UNIT},${o.at.y / SCH_UNIT}/${o.orient}`]] : [])));
const place = (d: SchDocument, des: string) => { const b = bagOf(d, part(d, des))!; return [schCoord(b, 'LOCATION.X') / SCH_UNIT, schCoord(b, 'LOCATION.Y') / SCH_UNIT]; };
/** The symbol about another point: everything in it moved by x and y (10 mil). */
const about = (ref: string, x: number, y: number, more: (b: PropertyBag) => void = () => undefined) => ({ libRef: ref, bags: sym(ref).bags.map((b, i) => { const c = i ? transformBag(b, { ...identity(), d: { x: x * SCH_UNIT, y: y * SCH_UNIT } }) : b.clone(); if (i) more(c); return c; }) });
const isPin = (b: PropertyBag, n: string) => b.int('RECORD', -1) === SR.PIN && b.get('DESIGNATOR') === n;

describe('a part whose symbol has its reference point somewhere else since (26.280)', () => {
  for (const [quarter, mirrorX] of [[0, false], [1, false], [2, true], [3, true]] as const) it(`its pins stay on their wires, turned ${quarter * 90} degrees${mirrorX ? ' and over' : ''}`, () => {
    const d = readSchDoc(demoSchDoc(), 'Demo.SchDoc'), [px, py] = place(d, 'U1');
    replaceBags(d, withChildren(d, [part(d, 'U1').index]).map((i) => ({ index: i, before: bagOf(d, d.objects[i]!)!.clone(), after: transformBag(bagOf(d, d.objects[i]!)!, { ...identity({ x: px! * SCH_UNIT, y: py! * SCH_UNIT }), quarter, mirrorX }) }))).apply();
    const before = pins(d, 'U1'), was = place(d, 'U1');
    const ch = applyPartUpdates(d, [updatedPart(d, part(d, 'U1').index, about('LDO SOT-223', -50, -30), 'Demo.SchLib')!]); ch.apply();
    expect(pins(d, 'U1')).toEqual(before);
    // (its own place has gone the other way, so that the symbol lies where it lay)
    const now = place(d, 'U1'); expect([Math.abs(now[0]! - was[0]!), Math.abs(now[1]! - was[1]!)].sort((a, b) => a - b)).toEqual([30, 50]);
    ch.revert(); expect([pins(d, 'U1'), place(d, 'U1')]).toEqual([before, was]);
  });
  it('a body made wider as well: at least half of the pins stay; one pin moved in the library moves alone', () => {
    const d = readSchDoc(demoSchDoc(), 'Demo.SchDoc'), before = pins(d, 'U1');
    applyPartUpdates(d, [updatedPart(d, part(d, 'U1').index, about('LDO SOT-223', -50, -30, (b) => { if (isPin(b, '1')) setSchCoord(b, 'LOCATION.X', schCoord(b, 'LOCATION.X') + 10 * SCH_UNIT); }), 'Demo.SchLib')!]).apply();
    const now = pins(d, 'U1'); expect(Object.keys(before).filter((k) => now[k] !== before[k])).toEqual(['1']);
    const e = readSchDoc(demoSchDoc(), 'Demo.SchDoc'), stood = place(e, 'U1');
    applyPartUpdates(e, [updatedPart(e, part(e, 'U1').index, about('LDO SOT-223', 0, 0, (b) => { if (isPin(b, '1')) setSchCoord(b, 'LOCATION.X', schCoord(b, 'LOCATION.X') + 10 * SCH_UNIT); }), 'Demo.SchLib')!]).apply();
    expect(place(e, 'U1')).toEqual(stood); expect(Object.keys(before).filter((k) => pins(e, 'U1')[k] !== before[k])).toEqual(['1']);
  });
  it('pins set out anew, or another symbol chosen: the place stays', () => {
    let n = 0;
    const d = readSchDoc(demoSchDoc(), 'Demo.SchDoc'), stood = place(d, 'U1');
    applyPartUpdates(d, [updatedPart(d, part(d, 'U1').index, about('LDO SOT-223', 0, 0, (b) => { if (b.int('RECORD', -1) === SR.PIN) setSchCoord(b, 'LOCATION.Y', schCoord(b, 'LOCATION.Y') + 10 * ++n * SCH_UNIT); }), 'Demo.SchLib')!]).apply();
    expect(place(d, 'U1')).toEqual(stood);
    const at = place(d, 'C1'); applyPartUpdates(d, [updatedPart(d, part(d, 'C1').index, about('Res', 20, 20), 'Demo.SchLib')!]).apply(); expect(place(d, 'C1')).toEqual(at);
  });
});

describe('the circuit blocks\' own parts (26.280)', () => {
  beforeAll(async () => { await loadBlockParts(); });
  it('a chip\'s box lies evenly about its reference point, on the 100 mil grid, and is placed by its top left corner', () => {
    for (const mpn of ['TPS54202DDCR', 'STM32G431CBT6', 'ESP32-S3-WROOM-1-N16R8', 'SHT40-AD1B-R2', 'TYPE-C-31-M-12']) {
      const s = blockSymbol(mpn)!, rect = s.bags.map((b, i) => deriveObject(b, i)).find((o) => o.kind === 'rect') as { a: { x: number; y: number }; b: { x: number; y: number } };
      expect([rect.a.x + rect.b.x, rect.a.y + rect.b.y].map(Math.abs), mpn).toEqual([0, 0]);
      const [x, y] = corner(s as never); expect([x, y], mpn).toEqual([Math.min(rect.a.x, rect.b.x) / SCH_UNIT, Math.max(rect.a.y, rect.b.y) / SCH_UNIT]); expect([Math.abs(x % 10), Math.abs(y % 10)], mpn).toEqual([0, 0]);
    }
    // (a transistor's or a diode's drawing is no box: placed by its reference point)
    expect(corner(blockSymbol('AO3400A') as never)).toEqual([0, 0]);
  });
});
