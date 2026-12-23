import { describe, expect, it } from 'vitest';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { readSchLib } from '../src/formats/altium/schlib';
import { libraryObjects } from '../src/formats/pcad/libbinary';
import { SR } from '../src/model/sch';
import { IMPORTERS, type ImportResult } from '../src/formats/importers';
import { importPcad, listPcad, readPcadBoard, takesPcad } from '../src/formats/pcad/import';
import { parsePcad } from '../src/formats/pcad/ascii';
import { cornersOf, enhanced } from '../src/formats/pcad/pcbascii';
import { PcadText } from '../src/formats/pcad/ascii';
import { L } from '../src/model/layers';
import type { PcbDocument, PcbPrim } from '../src/model/pcb';
import { computePour } from '../src/model/pour';
import { runDrc } from '../src/model/drc';
import { asBinary } from './tools/pcad/binary';
import { boardBinary, boardBytes, boardNets, filterBoard } from './tools/pcad/boards';
import { libraryBinary, libraryText } from './tools/pcad/library';
import { asText, bytes1251, filter } from './tools/pcad/samples';

const head = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 4096)), mil = (v: number) => Math.round(v / 1000) / 10;
const board = (r: ImportResult): PcbDocument => { const d = r.projects[0]!.documents.find((x) => /\.pcbdoc$/i.test(x.name))!; return readPcbDoc(d.bytes, d.name); };
const alone = async (bytes: Uint8Array) => { const r = await importPcad([{ path: 'Filter.pcb', bytes }]); return { r, doc: board(r) }; };
const pinsOf = (d: PcbDocument): Record<string, string[]> => { const o: Record<string, string[]> = {}; for (const p of d.prims) if (p.kind === 'pad' && p.component >= 0 && d.nets[p.net]) (o[d.nets[p.net]!.name] ??= []).push(`${d.components[p.component]!.designator}-${p.name}`); for (const l of Object.values(o)) l.sort(); return o; };
const of = <K extends PcbPrim['kind']>(d: PcbDocument, k: K) => d.prims.filter((p): p is Extract<PcbPrim, { kind: K }> => p.kind === k);

describe('P-CAD boards (26.256)', () => {
  it('a .pcb is known by what is in it, and goes with the schematic of its name', () => {
    const bin = boardBinary(), txt = boardBytes();
    expect([takesPcad('a.pcb', head(bin)), takesPcad('a.pcb', head(txt)), takesPcad('a.pcb', 'PCB["x" 1000 1000]'), takesPcad('a.pcb', 'PCB FILE 6 VERSION 2.80')]).toEqual([true, true, false, false]);
    expect(IMPORTERS.find((i) => i.takes('a.pcb', head(bin)))!.id).toBe('pcad');
    expect(listPcad([{ path: 'x/A.sch', bytes: asBinary(filter) }, { path: 'x/a.pcb', bytes: bin }, { path: 'x/b.pcb', bytes: txt }])).toEqual([{ path: 'x/A.sch', kind: 'Schematic and board' }, { path: 'x/b.pcb', kind: 'Board' }]);
  });

  it('text, millimetres and binary give the same board: nets on the pads, layers, places', async () => {
    const [a, b, c] = await Promise.all([boardBytes(), boardBytes({ unit: 'mm' }), boardBinary(filterBoard, undefined, 900)].map(async (x) => (await alone(x)).doc)), want = Object.fromEntries(Object.entries(boardNets).map(([n, l]) => [n.replace('~Q0', 'Q\\0\\'), [...l].sort()]));
    for (const d of [a!, b!, c!]) {
      expect(pinsOf(d)).toEqual(want);
      expect(d.components.map((q) => `${q.designator} ${q.pattern.replace(/_1$/, '')} ${q.rotation} ${q.layer === L.BOTTOM ? 'lower' : 'upper'}`)).toEqual(['J1 HDR1X4 0 upper', 'R1 R0603 0 upper', 'C1 C0603 270 upper', 'U1 SO8 90 upper', 'R2 R0603 0 upper', 'U2 SOT23-6 90 lower', 'R3 R0603 0 upper', 'R4 R0603 180 upper', 'J2 HDR1X4 180 upper']);
      expect(of(d, 'track').filter((t) => t.net >= 0 && d.nets[t.net]).map((t) => [d.nets[t.net]!.name, t.layer === L.TOP ? 1 : 2, mil(t.width)])).toEqual([['IN', 1, 12], ['NET00001', 1, 12], ['NET00001', 1, 12], ['CLK', 1, 8], ['CLK', 2, 8]]);
      expect(of(d, 'via').map((v) => [mil(v.diameter), mil(v.hole), d.nets[v.net]!.name])).toEqual([[40, 18, 'CLK']]);
      expect(d.board.outline.length).toBeGreaterThan(8);
      expect(d.polygons.map((p) => [d.nets[p.net]!.name, p.layer === L.BOTTOM])).toEqual([['GND', true]]);
    }
    const spots = (d: PcbDocument) => of(d, 'pad').map((p) => `${p.name} ${Math.round(p.at.x / 100)},${Math.round(p.at.y / 100)} ${p.layer} ${p.rotation}`).sort();
    expect(spots(c!)).toEqual(spots(a!));
  });

  it('pads: a surface one on its part\'s side, square and round with holes, a screw\'s hole with no copper', async () => {
    const { doc } = await alone(boardBinary()), pads = of(doc, 'pad'), at = (ref: string, n: string) => pads.find((p) => p.component >= 0 && doc.components[p.component]!.designator === ref && p.name === n)!;
    expect([at('R1', '1'), at('U2', '1')].map((p) => [p.layer, p.hole])).toEqual([[L.TOP, 0], [L.BOTTOM, 0]]);
    expect([at('J1', '1'), at('J1', '2')].map((p) => [p.layer, mil(p.hole), mil(p.top.w)])).toEqual([[L.MULTI, 38, 60], [L.MULTI, 38, 60]]);
    const free = pads.filter((p) => p.component < 0 || !doc.components[p.component]);
    expect(free.map((p) => [mil(p.hole), p.plated])).toEqual([[125, false], [125, false]]);
  });

  it('a pour joins as the file says: by spokes in the text, solid in the binary one; its distance and the clearances are rules', async () => {
    const [a, b] = await Promise.all([boardBytes(), boardBinary()].map(async (x) => (await alone(x)).doc)), rule = (d: PcbDocument, kind: string) => d.rules.filter((r) => r.bag.get('RULEKIND') === kind);
    expect([rule(a!, 'PolygonConnect')[0]!.bag.get('CONNECTSTYLE'), rule(b!, 'PolygonConnect')[0]!.bag.get('CONNECTSTYLE')]).toEqual(['Relief', 'Direct']);
    const gaps = (d: PcbDocument) => rule(d, 'Clearance').map((r) => `${r.bag.get('NAME')} ${r.bag.get('GAP')}`);
    expect(gaps(b!)).toEqual(expect.arrayContaining(['Clearance_Polygons_0_381mm 0.381mm', 'Clearance_Pads 0.2032mm', 'Clearance_PadsTracks 0.1778mm', 'Clearance 0.1524mm']));
    expect(rule(b!, 'SolderMaskExpansion')[0]!.bag.get('EXPANSION')).toBe('0.127mm');
    expect(of(b!, 'region').filter((r) => r.polygon === 0).length).toBeGreaterThan(0);
    // (its own check finds no short in either)
    for (const d of [a!, b!]) expect(runDrc(d).violations.filter((v) => v.rule === 'ShortCircuit')).toEqual([]);
  });

  it('with its schematic: one project, the board\'s nets named as on the sheets, footprints that both share', async () => {
    for (const [sch, pcb] of [[bytes1251(asText(filter)), boardBytes()], [asBinary(filter), boardBinary()]] as const) {
      const r = await importPcad([{ path: 'Filter.pcb', bytes: pcb }, { path: 'Filter.sch', bytes: sch }]);
      expect(r.projects.map((p) => p.documents.map((d) => d.name))).toEqual([['Filter Input.SchDoc', 'Filter Output.SchDoc', 'Filter.PcbDoc', 'Filter.SchLib', 'Filter.PcbLib']]);
      expect(r.messages.filter((m) => m.level !== 'info')).toEqual([]);
      expect(r.messages.map((m) => m.message).filter((m) => /pads? on another net|only:/.test(m))).toEqual([]);
      const names = board(r).nets.map((n) => n.name).sort();
      // Nets with P-CAD's own numbers are named after a pin on the sheets, and here too
      expect(names).toEqual(['+5V', 'BUF', 'CLK', 'GND', 'IN', 'NetC1_1', 'NetR2_2', 'NetR3_2', 'OUT', 'Q0', 'Q\\0\\']);
    }
  });

  it('the library: a footprint is the pattern unturned, from a part on the lower side too', async () => {
    const { r } = await alone(boardBinary()), lib = readPcbLib(r.projects[0]!.documents.find((d) => /\.pcblib$/i.test(d.name))!.bytes, 'Filter.PcbLib');
    expect(lib.footprints.map((f) => f.name).sort()).toEqual(['C0603', 'HDR1X4', 'R0603', 'SO8', 'SOT23-6']);
  });

  it('planes: one of a net is a plane of it, one cut into pieces a signal layer with their polygons', async () => {
    const { r, doc } = await alone(boardBytes({ plane: true }));
    expect(doc.board.copperStack.length).toBe(4);
    expect(doc.board.copperStack.some((l) => l >= L.PLANE1 && l <= L.PLANE16)).toBe(true);
    // (the plane's net is a polygon in it, as the desktop software has it)
    expect(doc.polygons.map((p) => `${doc.nets[p.net]!.name} ${p.layer >= L.PLANE1 ? 'plane' : p.layer === L.BOTTOM ? 'lower' : 'inner'}`).sort()).toEqual(['+5V inner', 'GND inner', 'GND lower', 'GND plane']);
    expect(r.messages.some((m) => /cut into pieces/.test(m.message))).toBe(true);
  });

  it('an outline with round edges: each point says how far the edge after it turns', () => {
    const root = parsePcad('ACCEL_ASCII "a" (asciiHeader (fileUnits mil)) (e (polyPoint 0 0 0) (polyPoint 100 0 180) (polyPoint 100 100 0) (polyPoint 0 100 0))'), t = new PcadText(root), n = root.items.find((x) => typeof x === 'object' && 'k' in x && x.k === 'e') as never;
    const l = enhanced(t, n, 10), arc = l.find((s) => s.kind === 'arc')!;
    expect(l.map((s) => s.kind)).toEqual(['line', 'arc', 'line', 'line']);
    expect(arc.kind === 'arc' && [arc.at.x / 2540, arc.at.y / 2540, arc.r / 2540, Math.round(arc.start)]).toEqual([100, 50, 50, -90]);
    expect(cornersOf(l).length).toBeGreaterThan(20);
  });

  it('a pour in a full board is poured the same when only what is near it is looked at', async () => {
    const b = readPcadBoard(boardBinary());
    expect([b.parts.length, b.pours.length, b.skipped.size, b.layers.map((l) => l.name).slice(0, 2)]).toEqual([9, 1, 0, ['Top Assy', 'Top Silk']]);
    // An L along two sides, 2,600 short tracks in the corner between its legs, and one across it
    const pours = [{ net: 'GND', layer: 2, pts: [[60, 60], [2300, 60], [2300, 160], [160, 160], [160, 1500], [60, 1500]] as [number, number][], width: 10, backoff: 15 }], near = [{ net: 'CLK', layer: 2, width: 8, pts: [[100, 700], [400, 700]] as [number, number][] }];
    const far = Array.from({ length: 2600 }, (_, i) => { const x = 700 + (i % 65) * 24, y = 500 + Math.floor(i / 65) * 24; return { net: 'CLK', layer: 2, width: 8, pts: [[x, y], [x + 10, y]] as [number, number][] }; });
    const [full, few] = await Promise.all([[...near, ...far], near].map(async (tracks) => (await alone(boardBinary({ ...filterBoard, parts: [], holes: [], vias: [], texts: [], pours, tracks }))).doc));
    const poured = (d: PcbDocument) => computePour(d, d.polygons[0]!).regions.map((r) => [r.outline, r.holes ?? []]);
    expect(of(full!, 'track').length).toBeGreaterThan(2600);
    expect(poured(few!).length).toBeGreaterThan(0);
    expect(poured(full!)).toEqual(poured(few!));
  });

  it('libraries, binary and text: the components with their gates, supplies and pin maps, the patterns with their keep-outs', async () => {
    expect([takesPcad('a.lib', head(libraryBinary())), takesPcad('a.lia', head(libraryText())), takesPcad('a.lib', '.SUBCKT X 1 2'), takesPcad('a.lib', 'DEVICE LIBRARY')]).toEqual([true, true, false, false]);
    for (const [path, bytes] of [['Parts.lib', libraryBinary()], ['Parts.lia', libraryText()]] as const) {
      const r = await importPcad([{ path, bytes }]), sch = readSchLib(r.libraries[0]!.bytes, 'Parts.SchLib'), pcb = readPcbLib(r.libraries[1]!.bytes, 'Parts.PcbLib');
      expect([r.projects, r.messages.map((m) => `${m.level} ${m.message}`)]).toEqual([[], ['info P-CAD library: 7 components, 5 footprints']]);
      expect(sch.symbols.map((s) => `${s.libRef} ${s.parts}`).sort()).toEqual(['+5V 1', 'AMP2 2', 'CAP 1', 'CNT1 1', 'GND 1', 'HDR4 1', 'RES 1']);
      const amp = sch.symbols.find((s) => s.libRef === 'AMP2')!, maps = amp.bags.flatMap((b) => (b.int('RECORD') === SR.MAP_DEFINER ? [`${b.get('DESINTF')}>${b.get('DESIMP0')}`] : []));
      // Its pads are its pattern's by their order, and its pins stand in another
      expect(maps).toEqual(['1>1', '2>2', '3>3', '5>4', '6>5', '7>6', '8>7', '4>8']);
      expect(amp.bags.flatMap((b) => (b.int('RECORD') === SR.PIN ? [`${b.int('OWNERPARTID')}:${b.get('DESIGNATOR')} ${b.get('NAME')}`] : []))).toEqual(['1:2 IN-', '1:3 IN+', '1:1 OUT', '2:6 IN-', '2:5 IN+', '2:7 OUT', '0:8 +5V', '0:4 GND']);
      expect(sch.symbols.find((s) => s.libRef === 'RES')!.bags.some((b) => b.int('RECORD') === SR.MAP_DEFINER)).toBe(false);
      expect(pcb.footprints.map((f) => f.name).sort()).toEqual(['C0603', 'HDR1X4', 'R0603', 'SO8', 'SOT23-6']);
    }
  });

  it('a library whose pages are not where they should be says so', () => {
    const b = libraryBinary();
    new DataView(b.buffer).setInt32(12, 99, true);
    expect(() => libraryObjects(b)).toThrow('its pages are not where they should be');
    const c = libraryBinary(), v = new DataView(c.buffer);
    for (let p = 1024; p < c.length; p += 1024) if (v.getUint16(p + 16, true) === 0) v.setInt32(p + 4, 1, true);
    expect(() => libraryObjects(c)).toThrow('its pages go round in a circle');
  });

  it('a schematic under a board\'s name is refused by what it is', async () => {
    const r = await importPcad([{ path: 'x.pcb', bytes: asBinary(filter) }]);
    expect([r.projects, r.messages.map((m) => m.message)]).toEqual([[], ['Board not imported: a schematic, not a board']]);
  });
});
