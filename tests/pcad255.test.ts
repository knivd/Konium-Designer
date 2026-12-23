import { describe, expect, it } from 'vitest';
import { IMPORTERS, type ImportResult } from '../src/formats/importers';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { linesAt } from '../src/formats/schWires';
import { isPcadAscii, parsePcad, portNumber, readPcadAscii } from '../src/formats/pcad/ascii';
import { readPcadBinary } from '../src/formats/pcad/binary';
import { explode, unpack } from '../src/formats/pcad/explode';
import { importPcad, listPcad, takesPcad } from '../src/formats/pcad/import';
import { barred } from '../src/formats/pcad/model';
import { compileProject } from '../src/model/compile';
import { SR } from '../src/model/sch';
import { asBinary, implode } from './tools/pcad/binary';
import { asText, bytes1251, filter } from './tools/pcad/samples';

const head = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 4096)), text = bytes1251(asText(filter)), binary = asBinary(filter);
const docs = (r: ImportResult) => r.projects[0]!.documents.filter((d) => /\.schdoc$/i.test(d.name)).map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) }));
const nets = (r: ImportResult) => compileProject(docs(r), { scope: 3, allowPortNetNames: true }).nets.filter((n) => n.pins.length > 1).map((n) => `${n.auto ? '' : n.name.replace(/(.)\\/g, '~$1').replace(/(?<=~.)~/g, '')}: ${n.pins.map((p) => `${p.designator}-${p.pin}`).sort().join(' ')}`).sort();
/** The nets the sample says it has, its supplies' own symbols left out: here they are power ports. */
const own = Object.entries(filter.nets).map(([n, l]) => `${/^NET\d/.test(n) ? '' : n}: ${l.filter((p) => !p.startsWith('PWR')).sort().join(' ')}`).sort();

describe('P-CAD schematics (26.255)', () => {
  it('a file is known by what is in it, binary or text; other tools\' .sch files are left to theirs', () => {
    expect([takesPcad('a.sch', head(text)), takesPcad('A.SCH', head(binary)), takesPcad('a.sch', 'EESchema Schematic File Version 4'), takesPcad('a.sch', 'v 20130925 2'), takesPcad('a.pdf', head(binary))]).toEqual([true, true, false, false, false]);
    expect([text, binary, new TextEncoder().encode('v 20130925 2\nC 0 0 1 0 0 a.sym'), new TextEncoder().encode('<?xml version="1.0"?>\n<!DOCTYPE eagle SYSTEM "eagle.dtd">\n<eagle version="9.0">')].map((b) => IMPORTERS.find((i) => i.takes('a.sch', head(b)))!.id)).toEqual(['pcad', 'pcad', 'geda', 'eagle']);
    expect([isPcadAscii('; saved by hand\r\nTangoPRO_ASCII "a"'), isPcadAscii('pcad_ascii "a"'), isPcadAscii('ACCEL')]).toEqual([true, true, false]);
    expect(listPcad([{ path: 'x/a.sch', bytes: binary }, { path: 'x/b.sch', bytes: new Uint8Array(4) }])).toEqual([{ path: 'x/a.sch', kind: 'Schematic' }]);
  });

  it('the packing: what is packed comes out the same, in as many blocks as there are, and what is broken says so', () => {
    const d = Uint8Array.from({ length: 40_000 }, (_, i) => (i % 7 ? (i * i) % 251 : i & 3)), z = implode(d);
    expect(z.length).toBeLessThan(d.length * 1.13);
    expect(explode(z, 0)).toEqual(d);
    const small = asBinary(filter, undefined, 700), blocks = unpack(small);
    expect([blocks.length > 20, blocks.every((b) => b.length <= 700)]).toEqual([true, true]);
    expect(() => explode(z.subarray(0, 50), 0)).toThrow('cut short');
    expect(() => unpack(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toThrow('not a P-CAD file');
    const a = readPcadBinary(small), b = readPcadBinary(binary);
    expect(a).toEqual(b);
  });

  it('the text: brackets, words in quotes with their marks, remarks, and lengths in any unit', () => {
    const r = parsePcad('ACCEL_ASCII "C:\\\\a\\"b.sch" ; a remark (not read\n(One (TWO 1.5mm -2 mil) "x\\ny" three)');
    expect(r.items.map((x) => (typeof x === 'object' && 'k' in x ? x.k : x))).toHaveLength(2);
    const a = readPcadAscii(asText(filter)), m = readPcadAscii(asText(filter, 'mm'));
    expect(m.sheets.map((s) => s.wires.map((w) => [w.a, w.b].map((p) => [p.x, p.y].map((v) => Math.round(v / 100)))))).toEqual(a.sheets.map((s) => s.wires.map((w) => [w.a, w.b].map((p) => [p.x, p.y].map((v) => Math.round(v / 100))))));
    expect([portNumber('NoAngle_Sgl_Vert'), portNumber('BothAngle_Sgl_Horz'), portNumber('NoOutline_Sgl_Vert'), portNumber('NoOutline_Dbl_Horz')]).toEqual([1, 8, 19, 24]);
    expect([barred('~CS'), barred('R/~W~x'), barred('A')]).toEqual(['C\\S\\', 'R/W\\x', 'A']);
    expect(() => readPcadAscii('ACCEL_ASCII "a" (asciiHeader (fileUnits mil)) (pcbDesign "x")')).toThrow('a board, not a schematic');
  });

  it('the nets are P-CAD\'s own from the text, from its millimetres and from the binary file', async () => {
    for (const bytes of [text, bytes1251(asText(filter, 'mm')), binary]) {
      const r = await importPcad([{ path: 'Filter.sch', bytes }]);
      expect(r.messages.filter((m) => m.level !== 'info')).toEqual([]);
      expect(nets(r)).toEqual(own);
      expect(r.projects[0]!.documents.map((d) => d.name)).toEqual(['Filter Input.SchDoc', 'Filter Output.SchDoc', 'Filter.SchLib']);
    }
  });

  it('both kinds of file give the same sheets: parts, their turns, words and supplies', async () => {
    const [a, b] = await Promise.all([text, binary].map(async (bytes) => docs(await importPcad([{ path: 'Filter.sch', bytes }])))), seen = (l: typeof a) => l!.map(({ doc }) => doc.objects.map((o) => { const { index: _i, bag: _b, uniqueId: _u, ...rest } = o as unknown as Record<string, unknown>; return JSON.stringify(rest, (k, v: unknown) => (k === 'bag' || k === 'uniqueId' || k === 'id' ? undefined : typeof v === 'number' ? Math.round(v / 1000) : v)); }).sort());
    expect(a!.map((d) => d.doc.objects.length)).toEqual(b!.map((d) => d.doc.objects.length));
    expect(seen(a).map((l) => l.length)).toEqual(seen(b).map((l) => l.length));
    const parts = (l: typeof a) => l!.flatMap(({ doc }) => doc.objects.flatMap((o) => (o.kind === 'component' ? [`${o.libRef} ${o.orient} ${!!o.mirrored} ${o.partId} ${Math.round(o.at.x / 1e5)},${Math.round(o.at.y / 1e5)}`] : [])));
    expect(parts(a)).toEqual(parts(b));
    // Turned first and then turned over in P-CAD, the other way about here
    expect(parts(a).filter((p) => /true/.test(p))).toHaveLength(1);
    const words = a!.flatMap(({ doc }) => doc.objects.flatMap((o) => (o.kind === 'text' && o.role === 'label' ? [o.text] : [])));
    expect(words).toContain('ФИЛЬТР НИЖНИХ ЧАСТОТ');
    const ports = a!.flatMap(({ doc }) => doc.objects.flatMap((o) => (o.kind === 'power' ? [[o.text, o.style, o.showText]] : [])));
    expect(new Set(ports.map((p) => p.join(' ')))).toEqual(new Set(['GND 2 false', '+5V 1 true']));
  });

  it('a wire over the end of another net\'s pin goes round it, and the note says so', async () => {
    const r = await importPcad([{ path: 'Filter.sch', bytes: binary }]);
    expect(r.messages.some((m) => /taken round it/.test(m.message))).toBe(true);
    const wires = docs(r)[1]!.doc.objects.flatMap((o) => (o.kind === 'wire' && o.pts.length === 6 && o.pts[0]!.x === o.pts[5]!.x ? [o.pts.map((p) => p.x - o.pts[0]!.x)] : []));
    // Out by 50 thousandths where R3 and R4 meet, and back
    expect(wires.map((l) => l.map((x) => Math.abs(x) / 10_000))).toEqual([[0, 0, 50, 50, 0, 0]]);
    expect(r.projects[0]!.prj.bytes.length).toBeGreaterThan(100);
    // (which wires run through a point)
    const at = linesAt([[{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 5, y: -5 }, { x: 5, y: 5 }], [{ x: 0, y: -5 }, { x: 10, y: 5 }], [{ x: 6, y: 0 }, { x: 9, y: 0 }]]);
    expect([at({ x: 5, y: 0 }), at({ x: 6, y: 0 }), at({ x: 0, y: 1 })]).toEqual([[0, 1, 2], [0, 3], []]);
  });

  it('the library: a part of two gates, its supply pins in no symbol, its pattern, and the design\'s particulars', async () => {
    const r = await importPcad([{ path: 'Filter.sch', bytes: text }]), lib = readSchLib(r.projects[0]!.documents.at(-1)!.bytes, 'Filter.SchLib');
    expect(lib.symbols.map((c) => c.libRef).sort()).toEqual(['AMP2', 'CAP', 'CNT1', 'HDR4', 'RES']);
    const amp = lib.symbols.find((c) => c.libRef === 'AMP2')!, pins = amp.bags.flatMap((b) => (b.int('RECORD') === SR.PIN ? [`${b.get('DESIGNATOR')}:${b.int('OWNERPARTID')}`] : []));
    expect([amp.description, pins.sort()]).toEqual(['Two amplifiers', ['1:1', '2:1', '3:1', '4:0', '5:2', '6:2', '7:2', '8:0']]);
    const params = docs(r)[0]!.doc.records.flatMap(({ bag: b }) => (b?.int('RECORD') === SR.PARAMETER && !b.int('OWNERINDEX') ? [`${b.get('NAME')}=${b.get('TEXT')}`] : []));
    expect(params).toEqual(expect.arrayContaining(['Title=Low-pass filter', 'Author=Tests', 'Revision=B', 'DocumentNumber=KD-7']));
  });

  it('an unknown record is told, not hidden; a board is refused by its name', async () => {
    const r = await importPcad([{ path: 'b.sch', bytes: asBinary(filter, 'P-CAD 2004 PCB V18.04.6156') }]);
    expect(r.projects).toEqual([]);
    expect(r.messages.map((m) => m.message)).toEqual(['Not imported: a board, not a schematic']);
  });
});
