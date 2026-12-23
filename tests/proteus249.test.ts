/** Proteus schematics read (26.249, R29): Proteus 7's .DSN and Proteus 8's projects, from small designs of this project's own. */
import { describe, expect, it } from 'vitest';
import { importerFor, IMPORTERS, type ImportResult } from '../src/formats/importers';
import { importProteus } from '../src/formats/proteus/import';
import { isProteusDsn, readProteusCdb, readProteusDsn } from '../src/formats/proteus/read';
import { barred, packagingOf } from '../src/formats/proteus/sch';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { iniGet, readPrjPcb } from '../src/formats/altium/prjpcb';
import { compileProject, type CompiledNet } from '../src/model/compile';
import { Scene } from '../src/render/Scene';
import { sceneToSvg } from '../src/render/svgExport';
import { amplifier, timer } from './tools/proteus/samples';
import { writeCdb, writeDsn, writeProject } from './tools/proteus/write';

const sheetsOf = (r: ImportResult) => r.projects[0]!.documents.filter((d) => d.name.endsWith('.SchDoc')).map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) }));
const compiled = (r: ImportResult, scope: number) => compileProject(sheetsOf(r), { scope, allowPortNetNames: true });
const table = (nets: CompiledNet[]) => Object.fromEntries(nets.map((n) => [n.name, n.pins.map((p) => `${p.designator}-${p.pin}`).join(' ')]));
const said = (r: ImportResult) => r.messages.map((m) => m.message).join('\n');

const TIMER = {
  GND: 'C1-1 D1-2 R2-2 U1-1 U2-7', NetR1_1: 'R1-1 U1-7', OUT: 'D1-1 U1-3 U2-4 U2-5', TRIG: 'C1-2 R2-1 U1-2 U1-6', 'VCC/VDD': 'R1-2 U1-4 U1-8 U2-14',
};
const AMPLIFIER = {
  '+12V': 'R12-2 R22-2 U3-8 U4-8', AMP1_GND: 'U3-4', AMP1_OUT: 'U3-6 U3-7 U4-3', AMP1_VREF: 'R11-1 R12-1 U3-2', AMP2_GND: 'U4-4', AMP2_VREF: 'R21-1 R22-1 U4-2',
  'D\\O\\N\\E\\': 'U4-6 U4-7', D0: 'R2-2', D1: 'R3-2', GND: 'Q1-1 Q1-2 Q1-3', NetR10_1: 'R10-1 R11-2 U3-1', NetR10_2: 'R10-2 U3-5', NetR20_1: 'R20-1 R21-2 U4-1', NetR20_2: 'R20-2 U4-5',
  SYNC: 'Q1-4 U3-3', 'VCC/VDD': 'R1-1', VREF: 'Q1-5 Q1-6 Q1-7 Q1-8 R1-2',
};

describe('Proteus files read (26.249)', () => {
  it('every version of the schematic, its wires where the objects say they stand', () => {
    for (const version of [750, 800, 805, 810, 814, 817, 821, 826, 830, 847, 907]) {
      const d = readProteusDsn(writeDsn(timer(), version)), c = d.circuits[0]!;
      expect([d.version, d.circuits.length, d.devices.size, d.packagings.size, c.objects.length, c.wires.size, c.graphs], String(version)).toEqual([version, 2, 7, 1, 25, 17, 1]);
      expect(c.objects.filter((o) => o.kind === 'terminal').length).toBe(9);
      const u1 = c.objects.find((o) => o.kind === 'part' && o.ref.text === 'U1');
      expect(u1?.kind === 'part' && u1.wires.filter(Boolean).length).toBe(7);
      const c1 = c.objects.find((o) => o.kind === 'part' && o.ref.text === 'C1');
      expect(c1?.kind === 'part' && [c1.noSim, c1.noPcb, c1.turn]).toEqual([true, false, 90]);
      expect(d.title).toBe('Lamp & timer');
      expect(d.numbers.get('U1')?.[2]).toEqual(version < 800 ? ['Q', '3'] : undefined);
    }
  });

  it('the list of parts and sheets, in each of its forms', () => {
    for (const v of [2, 3, 5, 7]) {
      const c = readProteusCdb(writeCdb(amplifier(), v));
      expect(c.modules.map((m) => [m.name, m.sheet, m.object, m.root])).toEqual([['ROOT', 0, 0, true], ['AMP1', 1, 21, false], ['AMP2', 1, 22, false]]);
      expect(c.sheets.filter((s) => s.module).map((s) => [s.circuit, s.module, s.title, s.order])).toEqual([[1, 1, 'Main', 10], [2, 1, 'Gate', 20], [4, 2, '', 10], [5, 3, '', 10]]);
      expect(c.parts.length).toBe(14);
    }
  });

  it('a damaged file is said to be one, whatever the damage', () => {
    const whole = writeDsn(timer(), 847);
    for (let n = 40; n < whole.length; n += 211) expect(() => readProteusDsn(whole.subarray(0, n)), String(n)).toThrow(/early or is damaged|not |past the end|no end|bytes|where|of \d+/);
    // Bytes changed here and there: read, or refused in words
    let seed = 7;
    const next = () => (seed = (seed * 16_807) % 2_147_483_647);
    for (let i = 0; i < 60; i++) {
      const b = whole.slice();
      for (let k = 0; k < 4; k++) b[0x3dc + (next() % (b.length - 0x3dc))] = next() & 255;
      try { readProteusDsn(b); } catch (e) { expect((e as Error).name + (e as Error).message, String(i)).not.toMatch(/RangeError|TypeError|undefined|offset/i); }
    }
  }, 60_000);

  it('files are told by what they are: OrCAD, Specctra and Proteus all write .dsn', () => {
    const dsn = writeDsn(timer(), 750), text = new TextEncoder();
    expect(importerFor('Lamp.DSN', dsn)?.id).toBe('proteus');
    expect(importerFor('Lamp.pdsprj', writeProject(timer()))?.id).toBe('proteus');
    expect(importerFor('Lamp.dsn', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))?.id).toBe('orcad');
    expect(importerFor('Lamp.dsn', text.encode('(pcb Lamp.dsn'))?.id).not.toBe('proteus');
    expect(isProteusDsn('ISIS SCHEMATIC FILE')).toBe(true);
    const p = IMPORTERS.find((i) => i.id === 'proteus')!;
    expect(p.list([{ path: 'a/Lamp.pdsprj' }, { path: 'a/Lamp.DSN', bytes: dsn }, { path: 'a/Other.dsn', bytes: text.encode('(pcb') }])).toEqual([{ path: 'a/Lamp.pdsprj', kind: 'Project' }, { path: 'a/Lamp.DSN', kind: 'Schematic' }]);
  });
});

describe('Proteus schematics as sheets (26.249)', () => {
  it('one sheet, from Proteus 7 and from 8: the nets are the file\'s own', async () => {
    for (const f of [{ path: 'Lamp.DSN', bytes: writeDsn(timer(), 750) }, { path: 'Lamp.pdsprj', bytes: writeProject(timer(), 847) }, { path: 'Lamp.pdsprj', bytes: writeProject(timer(), 805) }]) {
      const r = await importProteus([f]);
      expect(r.messages.filter((m) => m.level === 'error')).toEqual([]);
      expect(said(r)).not.toContain('drawn otherwise');
      expect(r.projects[0]!.documents.map((d) => d.name)).toEqual(['Lamp.SchDoc', 'Lamp.SchLib']);
      expect(table(compiled(r, 3).nets)).toEqual(TIMER);
      const prj = readPrjPcb(r.projects[0]!.prj.bytes, 'a.PrjPcb');
      expect([iniGet(prj, 'Design', 'HierarchyMode'), iniGet(prj, 'Design', 'AllowPortNetNames')]).toEqual(['3', '1']);
    }
  });

  it('what is on the sheet: parts, labels in place of a name\'s terminals, pictures, a turned box, texts', async () => {
    const r = await importProteus([{ path: 'Lamp.pdsprj', bytes: writeProject(timer()) }]), { doc } = sheetsOf(r)[0]!;
    const of = <K extends (typeof doc.objects)[number]['kind']>(kind: K) => doc.objects.filter((o): o is Extract<(typeof doc.objects)[number], { kind: K }> => o.kind === kind);
    expect(of('component').map((c) => c.libRef)).toEqual(['KTIM8', 'KRES', 'KCAP', 'KRES', 'KLED', 'KNAND']);
    expect(doc.records.find((x) => x.bag?.get('LIBREFERENCE') === 'KNAND')?.bag?.get('CURRENTPARTID')).toBe('2');
    const texts = of('text');
    expect(texts.filter((t) => t.role === 'netlabel').map((t) => t.text).sort()).toEqual(['OUT', 'OUT', 'OUT', 'TRIG', 'TRIG']);
    expect(texts.filter((t) => t.role === 'designator').map((t) => t.text)).toEqual(['U1', 'R1', 'C1', 'R2', 'D1', 'U2']);
    expect(of('power').map((p) => p.text).sort()).toEqual(['GND', 'GND', 'GND', 'GND', 'VCC/VDD', 'VCC/VDD']);
    expect(of('port')).toEqual([]);
    // Two lines of a note are two labels; the title block's fields are the project's
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['The lamp lights while', 'the timer runs', '=Title', '1', 'CLASS=SLOW', '1%']));
    expect(doc.records.some((x) => x.bag?.get('NAME') === 'Title' && x.bag.get('TEXT') === 'Lamp & timer')).toBe(true);
    // The picture as a bitmap file
    const img = of('image')[0]!;
    expect([img.file, img.embedded]).toEqual(['Picture1.bmp', true]);
    // The capacitor's box is turned with its own turn, then with the part: it lies across the wire between its pins
    const cap = of('component').find((c) => c.libRef === 'KCAP')!, box = of('rect').find((o) => o.owner === cap.index)!;
    expect([Math.abs(box.a.x - box.b.x), Math.abs(box.a.y - box.b.y)].map((v) => v / 100_000)).toEqual([16, 8]);
    // Pins: the reset's bubble and bar, the clock's wedge, the gate's hidden supplies
    const pins = of('pin');
    expect(pins.find((p) => p.name === 'R\\S\\T\\')?.symbols.outerEdge).toBe(1);
    expect(pins.find((p) => p.name === 'TH')?.symbols.innerEdge).toBe(3);
    expect(pins.filter((p) => p.hidden).map((p) => doc.records[p.index + 1]?.bag?.get('HIDDENNETNAME') ?? doc.records[p.index]?.bag?.get('HIDDENNETNAME')).filter(Boolean).slice(0, 2).sort()).toEqual(['GND', 'VCC/VDD']);
    expect(said(r)).toContain('1 place where a wire runs over a pin or a wire\'s end that Proteus does not join to it: led round it');
    expect(said(r)).toContain('1 graph of Proteus\'s simulator left out');
    expect(said(r)).toContain('1 probe or generator of Proteus\'s simulator: drawn as it is');
  });

  it('two root sheets with sub-circuits: names joined as Proteus joins them, a sub-circuit\'s own with its name in front', async () => {
    for (const f of [{ path: 'Amp.pdsprj', bytes: writeProject(amplifier(), 805) }, { path: 'Amp.pdsprj', bytes: writeProject(amplifier(), 847) }, { path: 'Amp.DSN', bytes: writeDsn(amplifier(), 750) }]) {
      const r = await importProteus([f]);
      expect(said(r)).not.toContain('drawn otherwise');
      expect(table(compiled(r, 2).nets)).toEqual(AMPLIFIER);
      expect(iniGet(readPrjPcb(r.projects[0]!.prj.bytes, 'a.PrjPcb'), 'Design', 'HierarchyMode')).toBe('2');
    }
    const r = await importProteus([{ path: 'Amp.pdsprj', bytes: writeProject(amplifier()) }]), sheets = sheetsOf(r);
    expect(sheets.map((s) => s.name)).toEqual(['Amp.SchDoc', 'Amp Main.SchDoc', 'Amp Gate.SchDoc', 'Amp AMP1.SchDoc', 'Amp AMP2.SchDoc']);
    const main = sheets[1]!.doc.objects;
    expect(main.filter((o) => o.kind === 'sheetentry').map((o) => o.kind === 'sheetentry' && [o.name, o.side])).toEqual([['IN', 0], ['OUT', 1], ['IN', 0], ['OUT', 1]]);
    expect(main.filter((o) => o.kind === 'bus').length).toBe(2);
    // Inside: a port for each of the block's, the rest of a name's places labels
    expect(sheets[3]!.doc.objects.filter((o) => o.kind === 'port').map((o) => o.kind === 'port' && o.name)).toEqual(['IN', 'OUT']);
  });

  it('the library: a part\'s units, its pins\' numbers from its packaging, one for each pad', async () => {
    const r = await importProteus([{ path: 'Lamp.DSN', bytes: writeDsn(timer(), 750) }]), lib = readSchLib(r.projects[0]!.documents[1]!.bytes, 'Lamp.SchLib');
    expect(lib.symbols.map((s) => s.libRef).sort()).toEqual(['KCAP', 'KLED', 'KNAND', 'KRES', 'KTIM8']);
    const gate = lib.symbols.find((s) => s.libRef === 'KNAND')!;
    const pins = gate.bags.filter((x) => x.get('RECORD') === '2').map((x) => `${x.get('OWNERPARTID')}:${x.get('DESIGNATOR')}`);
    expect(pins.filter((p) => !/:(7|14)$/.test(p))).toEqual(['1:1', '1:2', '1:3', '2:4', '2:5', '2:6', '3:9', '3:10', '3:8', '4:12', '4:13', '4:11']);
    const amp = await importProteus([{ path: 'Amp.pdsprj', bytes: writeProject(amplifier()) }]), fet = readSchLib(amp.projects[0]!.documents.at(-1)!.bytes, 'Amp.SchLib').symbols.find((s) => s.libRef === 'KFET')!;
    expect(fet.bags.filter((x) => x.get('RECORD') === '2').map((x) => x.get('DESIGNATOR'))).toEqual(['4', '5', '6', '7', '8', '1', '2', '3']);
  });

  it('packagings in both of their forms, and names with a bar', () => {
    expect(packagingOf('{*DEVICE}\n*PINOUT A\n{ELEMENTS=1}\n{PIN "1" = 9}\n\n*PINOUT B\n{ELEMENTS=2}\n{PIN "1" = 7/8,5/6}\n', 'b')).toEqual({ elements: 2, pins: new Map([['1', ['7/8', '5/6']]]) });
    expect(packagingOf('*PINOUT X\nELEMENTS=2\nIP A = 1,9\nPP VCC = 14\n', 'DIL14')).toEqual({ elements: 2, pins: new Map([['A', ['1', '9']], ['VCC', ['14']]]) });
    expect(packagingOf('{*DEVICE}\n{PREFIX=U}\n', 'DIL14')).toBeNull();
    expect([barred('$RST$'), barred('$OE'), barred('PB2/$SS$/OC')]).toEqual(['R\\S\\T\\', 'O\\E\\', 'PB2/S\\S\\/OC']);
  });

  it('what is not a design of Proteus\'s is refused in words', async () => {
    const r = await importProteus([{ path: 'Lamp.pdsprj', bytes: new Uint8Array([1, 2, 3]) }, { path: 'Old.DSN', bytes: (() => { const b = writeDsn(timer(), 750).slice(); b[0xa7] = 0x58; b[0xa8] = 2; b[0xa9] = 0x58; b[0xaa] = 2; return b; })() }]);
    expect(r.projects).toEqual([]);
    expect(r.messages.map((m) => m.message)).toEqual(['Not imported: Not a ZIP file', 'Not imported: a schematic of Proteus 6.0: open and save it in Proteus 7 or 8 first']);
  });
});

describe('circles and fills on paper (26.249)', () => {
  it('a small whole circle is drawn, and the triangles of one fill are one path', () => {
    const s = new Scene({ x: 0, y: 0 }), g = s.group('a');
    s.arc(g, { x: 0, y: 0 }, 285_000, 0, 360, 60_000, 0xff000000);
    s.inOrder = true;
    s.polygon(g, [{ x: 0, y: 0 }, { x: 1e6, y: 0 }, { x: 1e6, y: 1e6 }, { x: 0, y: 1e6 }], [0, 1, 2, 0, 3, 2], 0xff0000ff);
    const svg = sceneToSvg(s, { minX: -2e6, minY: -2e6, maxX: 2e6, maxY: 2e6 }, { mode: 'colour', minStroke: 1 } as never);
    expect(svg).toMatch(/<path d="M28\.5,0 A28\.5,28\.5 0 0,0 -28\.5,-?0 A28\.5,28\.5 0 0,0 28\.5,-?0Z" fill="none"/);
    expect(svg.match(/fill="(?!none)[^"]*"/g)?.length).toBe(1);
    // both ways round alike, so that where two overlap they do not cancel out
    expect(svg).toMatch(/M0,-?0 L100,-?0 L100,-100Z ?M0,-?0 L100,-100 L0,-100Z/);
  });
});
