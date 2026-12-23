import { describe, expect, it } from 'vitest';
import { importGeda, listGeda, takesGeda } from '../src/formats/geda/import';
import { attrOf, barredText, readGeda, type GPart } from '../src/formats/geda/read';
import { pathLines } from '../src/formats/geda/sch';
import { GENERAL_SYMBOLS, generalSymbol } from '../src/formats/geda/symbols';
import { IMPORTERS, type ImportResult } from '../src/formats/importers';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { compileProject } from '../src/model/compile';
import { bytesOf, clock, driver, filterSheet, filterSymbol, project, twoFilters } from './tools/geda/samples';

const file = (path: string, text: string) => ({ path, bytes: bytesOf(text) });
const compiled = (r: ImportResult) => { const s = r.projects[0]!.documents.filter((d) => /\.schdoc$/i.test(d.name)).map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) })); return compileProject(s, { scope: s.some((x) => x.doc.objects.some((o) => o.kind === 'sheetsymbol')) ? 2 : 3 }); };
const nets = (r: ImportResult) => compiled(r).nets.filter((n) => n.pins.length > 1).map((n) => `${n.auto ? '' : n.name}: ${n.pins.map((p) => `${p.designator}-${p.pin}`).sort().join(' ')}`).sort();

describe('gEDA schematics (26.253)', () => {
  it('a file is known by its first line: other tools\' .sch files are not taken', () => {
    expect([takesGeda('a.sch', clock().slice(0, 100)), takesGeda('a.sym', filterSymbol().slice(0, 100)), takesGeda('a.sch', '<?xml version="1.0"?><eagle>'), takesGeda('a.sch', 'EESchema Schematic File Version 4')]).toEqual([true, true, false, false]);
    expect([IMPORTERS.find((i) => i.takes('a.sch', clock()))!.id, IMPORTERS.find((i) => i.takes('a.sch', '<?xml version="1.0"?>\n<!DOCTYPE eagle SYSTEM "eagle.dtd">\n<eagle version="9.0">'))!.id]).toEqual(['geda', 'eagle']);
  });

  it('what a file holds: attributes, words of several lines, a symbol kept in it put back to its own place', () => {
    const { version, objects } = readGeda(clock());
    expect([version, ['part', 'net', 'text', 'box', 'path'].map((k) => objects.filter((o) => o.kind === k).length)]).toEqual([20130925, [7, 16, 1, 1, 1]]);
    expect(objects.find((o) => o.kind === 'text')!).toMatchObject({ size: 20, text: 'A clock\nof two gates' });
    const own = readGeda(driver()).objects.find((o): o is GPart => o.kind === 'part' && !!o.own)!.own!;
    // Turned a quarter clockwise on the sheet: its pins one above the other in the symbol
    expect(own.flatMap((o) => (o.kind === 'pin' ? [[o.at, o.inner]] : []))).toEqual([[{ x: 300, y: 0 }, { x: 300, y: 300 }], [{ x: 300, y: 1400 }, { x: 300, y: 1100 }]]);
    expect([attrOf({ text: 'value=1=2' } as never), attrOf({ text: 'a = b' } as never), barredText('\\_CS\\_/x')]).toEqual([{ name: 'value', value: '1=2' }, null, 'C\\S\\/x']);
    expect(pathLines('m 0,0 l 10,0 0,10 z M 5,5 C 5,6 6,7 7,7').map((l) => [l.pts.length, l.closed])).toEqual([[3, true], [13, false]]);
  });

  it('the general symbols: a pin for each number, every one joining outside its drawing', () => {
    for (const n of GENERAL_SYMBOLS) {
      const s = generalSymbol(`${n}.sym`)!, pins = s.flatMap((o) => (o.kind === 'pin' ? [o] : []));
      expect(pins.every((p) => p.at.x % 100 === 0 && p.at.y % 100 === 0 && (p.at.x === p.inner.x || p.at.y === p.inner.y)), n).toBe(true);
      expect(new Set(pins.map((p) => p.attrs[0]!.text)).size, n).toBe(pins.length);
    }
  });

  it('two pages of one design: gates as units, supplies as hidden pins, a name one net over both', async () => {
    const files = [file('clock.sch', clock()), file('driver.sch', driver()), file('project', project)];
    expect(listGeda(files).map((x) => x.path)).toEqual(['clock.sch']);
    const r = await importGeda(files);
    expect(r.projects.map((p) => p.documents.map((d) => d.name))).toEqual([['clock.SchDoc', 'driver.SchDoc', 'clock.SchLib']]);
    expect(r.messages.map((m) => m.message)).toEqual(['From gEDA: 2 sheets, 7 parts, 6 symbols']);
    // As the netlister of Lepton EDA has them (tests/tools/geda: it was run on these files)
    expect(nets(r)).toEqual([': C1-2 U1-2', ': R1-1 U1-1', ': R1-2 U1-10 U1-3 U1-9', ': R2-1 U2-2', 'CLK: D1-2 U1-8 U2-1', 'GND: C1-1 R2-2 U1-7 U2-4', 'Vcc: D1-1 U1-14 U2-3']);
    const gate = compiled(r).components.find((c) => c.designator === 'U1')!, lib = readSchLib(r.projects[0]!.documents.at(-1)!.bytes, 'clock.SchLib');
    expect([gate.parts, gate.footprint]).toEqual([4, 'DIP14']);
    expect(lib.symbols.map((s) => s.libRef).sort()).toEqual(['7400-1', 'capacitor-1', 'driver-1', 'led-2', 'resistor-1', 'resistor-2']);
    // Alone each is a design of its own
    expect((await importGeda([file('clock.sch', clock()), file('driver.sch', driver())])).projects.map((p) => p.name)).toEqual(['clock', 'driver']);
  });

  it('a part with a schematic of its own is a sheet symbol; its pins\' names are ports there', async () => {
    const r = await importGeda([file('two.sch', twoFilters()), file('filter.sch', filterSheet()), file('filter.sym', filterSymbol())]);
    expect(r.projects.map((p) => p.documents.map((d) => d.name))).toEqual([['two.SchDoc', 'filter.SchDoc', 'two.SchLib']]);
    const c = compiled(r), of = (d: string, pin: string) => c.nets.find((n) => n.pins.some((p) => p.designator === d && p.pin === pin));
    const [r1, r2] = c.components.map((x) => x.designator).filter((d) => d.startsWith('R1')).sort();
    expect(c.components).toHaveLength(6);
    expect(of(r1!, '2')).toBe(of(r2!, '1'));
    expect(of(r2!, '2')).toBe(of('R9', '1'));
    expect(of(r1!, '1')).toBe(of('V1', '1'));
    // Without its files: a box, and both are said
    const bare = await importGeda([file('two.sch', twoFilters())]);
    expect(bare.messages.filter((m) => m.level === 'warn').map((m) => m.message.replace(/:.*/, ''))).toEqual(["1 symbol not in the schematic, not among gEDA's general ones and without its file (.sym)"]);
    // Symbols alone: a library
    const lib = await importGeda([file('filter.sym', filterSymbol())]);
    expect(lib.libraries.map((l) => [l.name, readSchLib(l.bytes, l.name).symbols.map((s) => s.libRef)])).toEqual([['filter.SchLib', ['filter']]]);
  });

  it('symbols that are nowhere: a box with a pin where each net ends, supplies by their names; a frame; a picture', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const text = ['v 20130925 2', 'C 0 0 0 0 0 title-A4.sym', 'C 0 0 0 0 0 Ours-title-B.sym', 'C 3000 3000 1 0 0 maker-9.sym', '{', 'T 3000 4000 5 10 1 1 0 0 1', 'refdes=U7', '}', 'C 2000 4100 1 0 0 5V-plus-7.sym', 'C 5100 2300 1 0 1 gnd-big.sym',
      'N 3000 3600 2200 3600 4', 'N 2200 3600 2200 4100 4', 'N 3000 3200 2500 3200 4', '{', 'T 2500 3250 5 10 1 1 0 0 1', 'netname=IN', '}', 'N 4400 3400 5000 3400 4', 'N 5000 3400 5000 2600 4', 'G 8000 5000 600 400 0 0 1', 'our logo.png', png, '.', 'G 9000 5000 600 400 0 0 0', 'elsewhere.png', ''].join('\n');
    const r = await importGeda([file('a.sch', text)]), doc = readSchDoc(r.projects[0]!.documents[0]!.bytes, 'a.SchDoc');
    expect(r.messages.map((m) => m.message.replace(/:.*/, ''))).toEqual(['From gEDA', "1 symbol not in the schematic, not among gEDA's general ones and without its file (.sym)", '2 supplies known by the name of their symbols alone, no file with it', '1 picture that is not in the schematic itself left out']);
    expect(compiled(r).nets.map((n) => `${n.name}: ${n.pins.map((p) => `${p.designator}-${p.pin}`)}`).sort()).toEqual(['+5V: U7-1', 'GND: U7-3', 'IN: U7-2']);
    expect(doc.objects.flatMap((o) => (o.kind === 'image' ? [o.file] : []))).toEqual(['our logo.png']);
    const words = doc.objects.flatMap((o) => (o.kind === 'text' ? [o.text] : []));
    expect(['Title', 'Revision', 'Drawn by'].every((w) => words.includes(w))).toBe(true);
  });
});
