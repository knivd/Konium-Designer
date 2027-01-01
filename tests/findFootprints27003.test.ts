/**
 * 27.003: footprints for the parts of a schematic that has none (one redrawn from a PDF): what the drawing says of a package, what may be
 * taken and why, and the footprints put on the sheets. The designs here are Konium's own.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { makeDesign } from '../src/cli/make';
import type { ReadPdf } from '../src/cli/schematic';
import { UndoStack } from '../src/core/undo';
import { EXAMPLES } from '../src/design/examples';
import { loadBlockParts } from '../src/design/parts';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { readSchDoc, writeSchDoc } from '../src/formats/altium/schdoc';
import { compileProject } from '../src/model/compile';
import { fitOf, needsOf, offersFor, packageIn, putFootprints, sizeIn, usualSize, type Need, type Shelf } from '../src/model/findFootprints';
import { makePart, partFootprint, type SymbolDef } from '../src/model/partPackage';
import { sharedOf } from '../src/model/schParts';
import { starterFootprints } from '../src/model/starter/footprints';
import { ADVICE } from '../src/app/dialogs/CheckResult';
import { openSchematic, readSchematic } from '../src/schread';
import { withFootprints } from '../src/schread/footprints';

const need = (o: Partial<Need> & { refs?: string[] }): Need => ({ key: 'k', parts: (o.refs ?? ['R1']).map((ref) => ({ ref, at: [] })), value: '', libRef: '', pins: ['1', '2'].map((number) => ({ number, name: '' })), sides: 2, guessed: false, notes: [], kind: 'resistor', ...o });
const shelf = (chip = ''): Shelf => ({ footprints: [{ library: 'Starter', list: starterFootprints() }], symbols: [], parts: [], chip });
const best = (n: Need, chip = '') => { const o = offersFor(n, shelf(chip))[0]; return o ? `${o.footprint.name} ${o.why}${o.sound ? '' : '?'}` : ''; };

describe('what a drawing says of a package', () => {
  it('a chip part\'s size, and not a value or a number that looks like one', () => { expect(['R0402', '100nF/0805', '0402 (1005)', '1608M', '2012 metric', '0603 pF', '1206k', 'RC0603FR'].map(sizeIn)).toEqual(['0402', '0805', '0402', '0603', '0805', '', '', '0603']); });
  it('packages by the names they go by', () => {
    const of = (t: string) => { const p = packageIn(t); return p ? `${p.name}${p.loose ? '?' : ''}` : ''; };
    expect(['SOT23', 'SOT-23-5', 'SO8', 'SOIC_8', 'TSSOP20', 'QFN32', 'DO-214AC', 'TO-252', 'hello']
      .map(of)).toEqual(['SOT-23', 'SOT-25', 'SOIC-8', 'SOIC-8', 'TSSOP-20', 'QFN-32?', 'SMA', of('DPAK'), '']);
  });
  it('the size most of its parts have', () => { expect(usualSize([need({ notes: ['0402'] }), need({ notes: ['0402', '1%'], refs: ['R2', 'R3'] }), need({ kind: 'capacitor', notes: ['0805'] })])).toBe('0402'); expect(usualSize([need({})])).toBe(''); });
});

describe('what a part may take', () => {
  it('the size beside it, or else the size chosen; large values are not taken for small chips', () => {
    expect(best(need({ notes: ['0805'] }), '0402')).toMatch(/^RESC2013X\d+N drawing$/); expect(best(need({}), '0402')).toMatch(/^RESC1005X\d+N usual$/); expect(best(need({}))).toBe('');
    expect(best(need({ kind: 'capacitor', refs: ['C1'], value: '100n' }), '0603')).toMatch(/usual$/); for (const [v, z] of [['22uF', '0603'], ['4.7u', '0402'], ['47u', '0805']] as const) expect(best(need({ kind: 'capacitor', refs: ['C1'], value: v }), z), v).toMatch(/usual\?$/); expect(best(need({ kind: 'capacitor', refs: ['C1'], value: '10u' }), '0603')).toMatch(/usual$/);
  });
  it('a diode whose pins are A and K takes the program\'s own footprint with its cathode on pad 1', () => {
    const pins = [{ number: 'A', name: '' }, { number: 'K', name: '' }], n = need({ kind: 'led', refs: ['D1'], value: 'Green', pins }), own: Shelf = { ...shelf('0603'), footprints: [{ library: 'Konium Footprints.PcbLib', list: starterFootprints() }] }, o = offersFor(n, own)[0]!; expect([o.footprint.name, o.sound, [...o.numbers!]]).toEqual(['LED 0603', true, [['K', '1'], ['A', '2']]]); expect(offersFor(n, shelf('0603'))[0]).toMatchObject({ sound: false, fit: { missing: ['A', 'K'] } });
  });
  it('a header by its pins, to be looked at; a package by name, with the pins that have no pad', () => {
    const pins = (n: number) => Array.from({ length: n }, (_, i) => ({ number: String(i + 1), name: '' }));
    expect(best(need({ kind: 'connector', refs: ['J1'], pins: pins(6), sides: 1 }))).toBe('HDR1X6 guess?'); expect(best(need({ kind: 'connector', refs: ['J1'], pins: pins(6), sides: 2 }))).toBe('HDR2X3 guess?');
    expect(best(need({ kind: 'transistor', refs: ['Q1'], pins: pins(3), notes: ['SOT-23'] }))).toBe('SOT-23 drawing'); const o = offersFor(need({ kind: 'transistor', refs: ['Q1'], pins: pins(5), notes: ['SOT-23'] }), shelf())[0]!; expect([o.sound, o.fit.missing]).toEqual([false, ['4', '5']]);
    expect(fitOf(pins(2), ['1', '2', '3', ''])).toEqual({ missing: [], spare: ['3'] });
  });
  it('a known part by its number: its own footprint, and its pins\' numbers by their names where the drawing had none', () => {
    const sot = starterFootprints().find((f) => f.name === 'SOT-23')!, names = ['VIN', 'GND', 'VOUT'];
    const part = makePart({ mpn: 'AXR1234-33', maker: 'Made Up', device: 'AXR1234', description: 'A regulator', packageName: 'SOT-23', from: 'drawn', footprint: sot, symbol: threePins(), pins: names.map((name, i) => ({ number: String(i + 1), name, type: 'passive' })), datasheet: { url: '', title: '', sha256: '', pages: 0, pinPages: [], packagePages: [] }, app: 'test', by: 'hand' });
    const n = need({ kind: 'other', refs: ['U1'], value: 'AXR1234-33', pins: [{ number: '1', name: 'VOUT' }, { number: '2', name: 'VIN' }, { number: '3', name: 'GND' }], guessed: true }), o = offersFor(n, { ...shelf(), parts: [{ part, library: 'Yours' }] })[0]!;
    expect([o.footprint.name, o.why, o.sound, [...o.numbers!]]).toEqual([partFootprint(part)!.name, 'number', true, [['1', '3'], ['2', '1'], ['3', '2']]]);
    expect(offersFor({ ...n, value: 'AXR1234' }, { ...shelf(), parts: [{ part, library: 'Yours' }] })[0]).toMatchObject({ why: 'guess', sound: false });
  });
});
/** The symbol of a part of the design below: what it looks like is no matter here. */
function threePins(): SymbolDef { const d = readSchDoc(sheet, 'A.SchDoc'), c = d.objects.find((o) => o.kind === 'component')!; return { libRef: 'AXR1234-33', bags: d.objects.filter((o) => o.index === c.index || o.owner === c.index).map((o) => { const b = d.records[o.index + 1]!.bag!.clone(); if (o.index !== c.index) b.set('OWNERINDEX', '0'); return b; }) }; }

let pdf: Uint8Array, sheet: Uint8Array, was: Map<string, string>;
beforeAll(async () => {
  await loadBlockParts(); const e = EXAMPLES.find((x) => x.name === 'Motor Controller')!, io = memoryIo(); await makeDesign(io, { name: e.name, uses: e.asks } as never, '/m', { sheetOnly: true }); const files = Object.fromEntries(io.files), prj = Object.keys(files).find((k) => /\.prjpcb$/i.test(k))!; sheet = Object.entries(files).find(([k]) => /\.schdoc$/i.test(k))![1];
  was = new Map(compileProject([{ name: 'a', doc: readSchDoc(sheet, 'a') }], {}).components.map((c) => [c.designator, c.footprint])); const out = memoryIo(files); expect(await cli(['outputs', prj, 'schematic-pdf', '-o', '/out'], out)).toBe(0); pdf = [...out.files].find(([k]) => /\.pdf$/i.test(k))![1];
}, 60000);

describe('a schematic that came from a PDF', () => {
  it('takes the footprints of the design it was printed from, or none', async () => {
    const o = await openSchematic(pdf, 'Motor.pdf'), r0 = await readSchematic(o, [1]), r = await withFootprints(r0, ''); await o.pdf.close();
    const now = compileProject(r.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), { scope: 3 }).components, got = now.filter((c) => c.footprint); expect(now).toHaveLength(was.size); expect(got.length).toBeGreaterThan(9); for (const c of got) expect(c.footprint, c.designator).toBe(was.get(c.designator));
    expect(got.map((c) => c.designator)).toEqual(expect.arrayContaining(['U1', 'U2', 'U3', 'D1', 'L1'])); expect(r.left.flatMap((l) => l.parts)).toEqual(expect.arrayContaining(['R1', 'C1']));
    // (its library has just those, and the project lists it)
    expect(readPcbLib(r.footprints!.bytes, 'x').footprints.map((f) => f.name).sort()).toEqual([...new Set(got.map((c) => c.footprint))].sort()); expect(new TextDecoder('latin1').decode(r.project.bytes)).toContain('Motor Footprints.PcbLib');
  }, 60000);
  it('on the sheets: one undo step, parts of a kind together, what a part had kept beside it', async () => {
    const o = await openSchematic(pdf, 'Motor.pdf'), r = await readSchematic(o, [1]); await o.pdf.close(); const name = r.sheets[0]!.name, doc = readSchDoc(r.sheets[0]!.bytes, name), before = writeSchDoc(doc), needs = needsOf([{ name, doc }]), undo = new UndoStack();
    expect(needs.find((n) => n.parts.some((p) => p.ref === 'C4'))!.parts.length).toBeGreaterThan(5); expect(needs.reduce((n, x) => n + x.parts.length, 0)).toBe(r.parts);
    const taken = needs.filter((n) => n.kind === 'resistor').map((n) => ({ need: n, offer: offersFor(n, shelf('0603'))[0]! })); let n = 0; undo.transact('Find Footprints', (tx) => { n = putFootprints(doc, name, taken, (c) => tx.add(c)); }); expect(n).toBe(taken.reduce((k, t) => k + t.need.parts.length, 0)); expect(needsOf([{ name, doc }]).some((x) => x.kind === 'resistor')).toBe(false); expect(needsOf([{ name, doc }], true).some((x) => x.kind === 'resistor')).toBe(true);
    const again = needsOf([{ name, doc }], true).filter((x) => x.kind === 'resistor').map((x) => ({ need: x, offer: offersFor(x, shelf('0805'))[0]! })); undo.transact('Find Footprints', (tx) => { putFootprints(doc, name, again, (c) => tx.add(c)); }); const f = sharedOf(doc, again[0]!.need.parts[0]!.at[0]!.index).footprints; expect(f.map((x) => x.current)).toEqual([false, true]);
    undo.undo(); undo.undo(); expect(writeSchDoc(doc)).toEqual(before);
  }, 60000);
  it('from the command line: --footprints with a size, and what is left told', async () => {
    const io = memoryIo({ 'M.pdf': pdf }); expect(await cli(['schematic', 'M.pdf', '--footprints', '0603', '--json', '-o', 'out'], io), io.errors.join('\n')).toBe(0); const r = JSON.parse(io.said.join('\n')) as ReadPdf; expect(r.files).toContain('M Footprints.PcbLib'); const sum = (l: { parts: string[] }[]) => l.reduce((n, x) => n + x.parts.length, 0); expect(sum(r.footprints!.given) + sum(r.footprints!.left)).toBe(r.parts); expect(sum(r.footprints!.given)).toBeGreaterThan(30);
    const bad = memoryIo({ 'M.pdf': pdf }); expect(await cli(['schematic', 'M.pdf', '--footprints', '0604'], bad)).toBe(2); expect(bad.errors.join(' ')).toContain('0603'); const none = memoryIo({ 'M.pdf': pdf }); await cli(['schematic', 'M.pdf', '-o', 'out'], none); expect(none.said.join('\n')).toContain('no footprints yet');
  }, 90000);
  it('the message after it offers them', () => { expect(ADVICE.schematic.next).toEqual(['Find Footprints...', 'tools.findFootprints']); expect(ADVICE.component.next).toBeUndefined(); });
});
