import { describe, expect, it } from 'vitest';
import { get, PAD } from '../src/formats/altium/pcbLayouts';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import type { PropertyBag } from '../src/formats/altium/props';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { readSchLib } from '../src/formats/altium/schlib';
import { importCadstar, listCadstar, takesCadstar } from '../src/formats/cadstar/import';
import { isCadstarParts, readParts } from '../src/formats/cadstar/lib';
import { arcOf, parseCadstar, ringOf } from '../src/formats/cadstar/read';
import { IMPORTERS, type ImportResult } from '../src/formats/importers';
import { compileProject } from '../src/model/compile';
import { runDrc } from '../src/model/drc';
import { L } from '../src/model/layers';
import type { PcbDocument, PcbPrim, Src } from '../src/model/pcb';
import { SR, type SchDocument } from '../src/model/sch';
import { bytes, cpa, csa, footprints, parts, symbols } from './tools/cadstar/samples';
import { boardNets, filterBoard } from './tools/pcad/boards';
import { filter } from './tools/pcad/samples';

const mil = (v: number) => Math.round(v / 1000) / 10, run = (...l: [string, string][]): Promise<ImportResult> => importCadstar(l.map(([path, text]) => ({ path, bytes: bytes(text) }))), said = (r: ImportResult): string[] => r.messages.map((m) => `${m.level} ${m.message}`);
const sheetsOf = (r: ImportResult): { name: string; doc: SchDocument }[] => r.projects[0]!.documents.filter((d) => /\.schdoc$/i.test(d.name)).map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) }));
const bagsOf = (d: SchDocument): PropertyBag[] => d.records.flatMap((r) => (r.bag ? [r.bag] : []));
/** Its own mask or paste expansion, where a pad says one. */
const own1 = (d: PcbDocument, p: { src: Src }, manual: typeof PAD.solderManual): number => { const sub = d.streams.get(p.src.storage)!.records[p.src.index]!.subs[4]!; return mil(get(sub, manual) ?? 0); };
const boardOf = (r: ImportResult): PcbDocument => { const d = r.projects[0]!.documents.find((x) => /\.pcbdoc$/i.test(x.name))!; return readPcbDoc(d.bytes, d.name); };
const of = <K extends PcbPrim['kind']>(d: PcbDocument, k: K) => d.prims.filter((p): p is Extract<PcbPrim, { kind: K }> => p.kind === k);
/** The file's nets, supplies' own pins and P-CAD's names for those nobody named left out. */
const NETS = Object.fromEntries(Object.entries(filter.nets).map(([k, l]) => [k.replace(/^~(.*)/, (_, s: string) => [...s].map((c) => `${c}\\`).join('')), l.filter((p) => !p.startsWith('PWR')).sort()]));

describe('CADSTAR archives (26.257)', () => {
  it('a file is known by what it says it is', () => {
    const kinds = [['a.csa', csa()], ['a.cpa', cpa()], ['b.csa', symbols()], ['b.cpa', footprints()], ['b.lib', parts()]] as const;
    for (const [n, t] of kinds) { expect(takesCadstar(n, t.slice(0, 4096)), n).toBe(true); expect(IMPORTERS.find((i) => i.takes(n, t.slice(0, 4096)))!.id).toBe('cadstar'); }
    expect([takesCadstar('a.lib', '* a model\n.SUBCKT X 1 2\nR1 1 2 1k\n.ENDS'), takesCadstar('a.lib', '.model D1 D(Is=1n)\n*STM D'), takesCadstar('a.csa', 'PK'), takesCadstar('a.txt', csa().slice(0, 4096))]).toEqual([false, false, false, false]);
    expect(isCadstarParts('.R1K (12) :1 ;A resistor\nR0603 (Reflow)\nRES\n1.1!U 2.1!U\n')).toBe(true);
    expect(listCadstar(kinds.map(([path, t]) => ({ path, bytes: bytes(t) })))).toEqual([{ path: 'a.csa', kind: 'Schematic and board' }, { path: 'b.lib', kind: 'Library' }]);
    expect(listCadstar([{ path: 'b.csa', bytes: bytes(symbols()) }, { path: 'c.cpa', bytes: bytes(footprints()) }]).map((x) => x.path)).toEqual(['b.csa', 'c.cpa']);
  });

  it('a schematic: every net the same, gates as units, supplies, sheets as blocks on the one above', async () => {
    const r = await run(['Filter.csa', csa()]), sheets = sheetsOf(r), c = compileProject(sheets, { scope: 3, allowPortNetNames: true });
    expect(said(r)).toEqual(['info From CADSTAR 18.0: 3 sheets, 9 parts, 5 symbols', 'info A wire that runs over the end of a pin or a wire of another net does not join it in CADSTAR: taken round it here']);
    expect(sheets.map((s) => s.name)).toEqual(['Filter Main.SchDoc', 'Filter Input.SchDoc', 'Filter Output.SchDoc']);
    const got = new Map(c.nets.filter((n) => n.pins.length > 1).map((n) => [n.pins.map((p) => `${p.designator}-${p.pin}`).sort().join(' '), n.name]));
    for (const [name, pins] of Object.entries(NETS)) if (pins.length > 1) { expect([...got.keys()], name).toContain(pins.join(' ')); if (!/^NET\d/.test(name)) expect(got.get(pins.join(' '))).toBe(name); }
    const [main, input] = sheets.map((s) => bagsOf(s.doc)), text = (d: typeof main, rec: number, key = 'TEXT') => d!.filter((b) => b.int('RECORD') === rec).map((b) => b.get(key));
    expect([text(main, SR.SHEET_NAME), text(main, SR.FILE_NAME), text(main, SR.SHEET_ENTRY, 'NAME').sort()]).toEqual([['Input stage', 'Output stage'], ['Filter Input.SchDoc', 'Filter Output.SchDoc'], ['BUF', 'BUF', 'CLK']]);
    expect([text(input, SR.PORT, 'NAME'), text(input, SR.POWER_PORT).sort()]).toEqual([['BUF'], ['+5V', 'GND', 'GND']]);
    // Words with what their fields stood for; two lines from one text; a bar is a line over its letters
    expect(text(input, SR.LABEL)).toEqual(expect.arrayContaining(['Low-pass filter', 'Drawn for', 'the tests', 'Sheet 1 of 3, not READY']));
    // Each symbol's pins are the lines to its terminals; the words beside them are their names
    const lib = readSchLib(r.projects[0]!.documents.find((d) => /\.schlib$/i.test(d.name))!.bytes, 'F.SchLib'), pinsOf = (n: string) => lib.symbols.find((s) => s.libRef === n)!.bags.flatMap((b) => (b.int('RECORD') === SR.PIN ? [`${b.get('OWNERPARTID')}:${b.get('DESIGNATOR')} ${b.get('NAME')} ${b.int('PINLENGTH')}`] : []));
    expect(pinsOf('CNT1')).toEqual(['1:1 CLK 20', '1:2 O\\E\\ 20', '1:3 Q 20', '1:4 Q\\ 20', '0:5 +5V 0']);
    expect(pinsOf('AMP2')).toEqual(['1:2 2 20', '1:3 3 20', '1:1 1 20', '2:6 6 20', '2:5 5 20', '2:7 7 20', '0:8 +5V 0', '0:4 GND 0']);
  });

  it('angles before archive 9 are tenths of a degree', async () => {
    const places = async (t: string) => sheetsOf(await run(['A.csa', t])).map((s) => bagsOf(s.doc).flatMap((b) => (b.int('RECORD') === SR.COMPONENT ? [`${b.get('ORIENTATION')} ${b.get('ISMIRRORED')} ${b.get('LOCATION.X')}`] : [])));
    expect(await places(csa({ version: 8 }))).toEqual(await places(csa()));
  });

  it('a board: nets on the pads, both sides, copper as it is poured, planes, keep-outs, rules', async () => {
    const r = await run(['Filter.cpa', cpa()]), d = boardOf(r), pins: Record<string, string[]> = {};
    expect(said(r)).toEqual(['info Board from CADSTAR 18.0: 3 copper layers, 11 parts, 33 pads, 1 via, 5 tracks, 2 polygons, 11 nets', 'info 1 polygon that is not poured in the file is not poured here']);
    for (const p of of(d, 'pad')) if (p.component >= 0 && d.nets[p.net]) (pins[d.nets[p.net]!.name] ??= []).push(`${d.components[p.component]!.designator}-${p.name}`);
    for (const [k, l] of Object.entries(boardNets)) if (!/^NET\d/.test(k)) expect(pins[k.replace(/^~(.*)/, (_, s: string) => [...s].map((c) => `${c}\\`).join(''))]?.sort(), k).toEqual([...l].sort());
    // Turned over from left to right and then turned there: the same places as the board it is made of
    const x0 = d.board.origin?.x ?? 0, y0 = d.board.origin?.y ?? 0;
    for (const p of filterBoard.parts) { const c = d.components.find((q) => q.designator === p.ref)!; expect([mil(c.at.x - x0), mil(c.at.y - y0), c.layer], p.ref).toEqual([...p.at, p.flip ? L.BOTTOM : L.TOP]); expect(((c.rotation - (p.flip ? 180 - (p.turn ?? 0) : p.turn ?? 0)) % 360 + 360) % 360).toBe(0); }
    // Text for the side that is up, on the part's own layer
    expect(of(d, 'text').filter((t) => t.text === 'down').map((t) => d.components[t.component]!.designator)).toEqual(['U2']);
    // The ground is the file's copper: its shape and its lines, half a pen larger than their corners
    const poured = of(d, 'region').filter((q) => q.polygon < 0xffff && q.polygon >= 0), at = poured[0]!.outline;
    expect([d.polygons.filter((p) => p.layer === L.TOP || p.layer === L.BOTTOM).length, poured.length, poured[0]!.holes?.length, of(d, 'track').filter((t) => t.polygon === 0).length, mil(Math.min(...at.map((p) => p.x)) - x0), mil(Math.max(...at.map((p) => p.x)) - x0)]).toEqual([2, 1, 3, 1, 300, 2100]);
    const rule = (n: string) => d.rules.find((q) => q.bag.get('NAME') === n)?.bag;
    expect([rule('Clearance_Polygons_0_381mm')?.get('GAP'), rule('Clearance_Polygons_Pads_0_4318mm')?.get('GAP'), rule('PolygonConnect_Vias')?.get('CONNECTSTYLE'), rule('BoardOutlineClearance')?.get('GAP')]).toEqual(['0.381mm', '0.4318mm', 'Direct', '0.508mm']);
    expect(of(d, 'region').filter((q) => q.keepout).map((q) => [q.layer, q.keepoutRestrictions, d.components[q.component]?.designator ?? ''])).toEqual([[L.TOP, 1, 'U1'], [L.TOP, 6, '']]);
    const wrong = runDrc(d).violations.filter((v) => /^(Short|Clearance|UnRouted.*Polygon)/i.test(v.message));
    expect(wrong.map((v) => v.message)).toEqual([]);
  });

  it('pads: shapes that are not even about their hole, openings that are not the copper, pads another part has', async () => {
    const d = boardOf(await run(['Filter.cpa', cpa()])), pad = (ref: string, name: string) => of(d, 'pad').find((p) => d.components[p.component]?.designator === ref && p.name === name)!;
    // Rounded: 36 by 40, its mask's opening 48; a rectangle with its paste 6 less
    expect([mil(pad('R1', '1').top.w), mil(pad('R1', '1').top.h), pad('R1', '1').top.shape, own1(d, pad('R1', '1'), PAD.solderManual)]).toEqual([36, 40, 'roundrect', 4]);
    expect([mil(pad('U1', '1').top.w), mil(pad('U1', '1').top.h), own1(d, pad('U1', '1'), PAD.pasteManual)]).toEqual([80, 24, -5]);
    // R4's first pad has a shape by its corners, with no opening
    const own = of(d, 'region').filter((q) => d.components[q.component]?.designator === 'R4');
    expect(own.map((q) => [q.layer, q.outline.length])).toEqual(expect.arrayContaining([[L.TOP, 8]]));
    expect(own.some((q) => q.layer === L.TOP_SOLDER)).toBe(false);
    const screw = of(d, 'pad').find((p) => mil(p.hole ?? 0) === 125)!;
    expect([screw.plated, own1(d, screw, PAD.solderManual), screw.net < 0 || !d.nets[screw.net]]).toEqual([false, 7.5, true]);
  });

  it('a schematic and its board in one project, the same names on both', async () => {
    const r = await run(['Filter.csa', csa()], ['Other.cpa', cpa()]);
    expect(r.projects.map((p) => p.documents.map((d) => d.name))).toEqual([['Filter Main.SchDoc', 'Filter Input.SchDoc', 'Filter Output.SchDoc', 'Filter.PcbDoc', 'Filter.SchLib', 'Filter.PcbLib']]);
    expect(said(r).at(-1)).toBe('info 2 parts on the board only: H1, H2');
    expect(boardOf(r).nets.map((n) => n.name)).toEqual(expect.arrayContaining(['+5V', 'BUF', 'OUT', 'Q\\0\\']));
  });

  it('libraries: parts name symbols, footprints, pins; without them each archive is one', async () => {
    const r = await run(['Parts.csa', symbols()], ['Parts.cpa', footprints()], ['Parts.lib', parts()]), sch = readSchLib(r.libraries[0]!.bytes, 'P.SchLib'), pcb = readPcbLib(r.libraries[1]!.bytes, 'P.PcbLib');
    expect(said(r)).toEqual(['info CADSTAR library: 5 components, 5 footprints']);
    expect(sch.symbols.map((s) => `${s.libRef} ${s.parts}`).sort()).toEqual(['AMP2 2', 'CAP 1', 'CNT1 1', 'HDR4 1', 'RES 1']);
    expect(pcb.footprints.map((f) => f.name).sort()).toEqual(['C0603', 'HDR1X4', 'R0603', 'SO8', 'SOT23-6']);
    // A pin that has a name goes by it, and has the pad of its number
    const cnt = sch.symbols.find((s) => s.libRef === 'CNT1')!, maps = cnt.bags.flatMap((b) => (b.int('RECORD') === SR.MAP_DEFINER ? [`${b.get('DESINTF')}>${b.get('DESIMP0')}`] : []));
    expect(cnt.bags.flatMap((b) => (b.int('RECORD') === SR.PIN ? [`${b.get('DESIGNATOR')} ${b.get('NAME')}`] : []))).toEqual(['A1 CLK', 'A2 O\\E\\', '3 Q', '4 Q\\', '5 +5V']);
    expect(maps).toEqual(['A1>1', 'A2>2', '3>3', '4>4', '5>5']);
    const [a] = readParts('.X (1) ;Said & \n so\n"P 1" (big)\n*VALUE 4 uH\n*PLB 1="A &\n B"\nSYM (other)\n1.0!I &\n2.0!TD:3\n/GND 3.0!G\n.END\n');
    expect([a!.name, a!.pattern, a!.symbols, a!.pins.map((p) => [p.des, p.name, p.part, p.sym, p.type]), a!.attrs.map((x) => `${x.name}=${x.text}`)]).toEqual(['X', 'P 1 (big)', [{ part: 1, name: 'SYM (other)' }], [['1', 'A   B', 1, 1, 2], ['2', '', 1, 2, 9], ['3', 'GND', 0, 0, 10]], ['Description=Said   so', 'Value=4 uH']]);
    expect((await run(['A.csa', symbols()], ['B.cpa', footprints()])).libraries.map((l) => l.name)).toEqual(['A.SchLib', 'B.PcbLib']);
  });

  it('brackets, quotes and arcs', async () => {
    expect(parseCadstar('x (a "b (c) \\"d\\" \\\\" 3 (e) ) z')).toEqual({ name: 'A', args: ['b (c) "d" \\', '3'], kids: [{ name: 'E', args: [], kids: [] }] });
    expect(() => parseCadstar('(a (b)')).toThrow('the file is not whole');
    expect(arcOf({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, false)).toEqual({ at: { x: 0, y: 0 }, r: 10, start: 90, sweep: 270 });
    const ring = ringOf([{ a: { x: 100, y: 0 }, b: { x: -100, y: 0 }, arc: arcOf({ x: 100, y: 0 }, { x: -100, y: 0 }, { x: 0, y: 0 }, true) }, { a: { x: -100, y: 0 }, b: { x: 100, y: 0 }, arc: arcOf({ x: -100, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }, true) }]);
    expect([ring.length, ring.every((p) => Math.abs(Math.hypot(p.x, p.y) - 100) < 1), ring[12]!.y > 90]).toEqual([48, true, true]);
    for (const cut of [500, 5000, 15_000]) expect(said(await run(['A.csa', csa().slice(0, cut)]))[0]).toMatch(/^error Not imported: it ends in the middle/);
    expect(said(await run(['A.csa', '(CADSTARSCM (HEADER (FORMAT DESIGN 2 19)))']))).toEqual(['error Not imported: a CADSTAR archive with no schematic in it']);
  });
});
