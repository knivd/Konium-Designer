import { describe, expect, it } from 'vitest';
import { importGeda, listGeda, takesGeda } from '../src/formats/geda/import';
import { convertGedaPcb } from '../src/formats/geda/pcb';
import { readGedaFootprint, readGedaPcb } from '../src/formats/geda/pcbread';
import { IMPORTERS, type ImportResult } from '../src/formats/importers';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { runDrc } from '../src/model/drc';
import { L, mechLayer } from '../src/model/layers';
import { NO_NET, type PcbDocument, type PcbPad } from '../src/model/pcb';
import { mil } from '../src/core/units';
import { bytesOf, clock, driver, project } from './tools/geda/samples';
import { clockBoard, dip, oldBoard, smd } from './tools/geda/board';

const file = (path: string, text: string) => ({ path, bytes: bytesOf(text) });
const open = (text: string): PcbDocument => readPcbDoc(convertGedaPcb(readGedaPcb(text), 'Clock').bytes, 'Clock.PcbDoc');
const boardOf = (r: ImportResult): PcbDocument => { const d = r.projects[0]!.documents.find((x) => /\.pcbdoc$/i.test(x.name))!; return readPcbDoc(d.bytes, d.name); };
const pad = (d: PcbDocument, ref: string, n: string): PcbPad => d.prims.find((p): p is PcbPad => p.kind === 'pad' && p.name === n && d.components[p.component]?.designator === ref)!;
const netsOf = (d: PcbDocument): string[] => d.nets.map((n, i) => `${n.name}: ${d.prims.flatMap((p) => (p.kind === 'pad' && p.net === i ? [`${d.components[p.component]!.designator}-${p.name}`] : [])).sort().join(' ')}`).sort();
const at = (d: PcbDocument, p: { x: number; y: number }): number[] => [p.x - d.board.origin.x, p.y - d.board.origin.y].map((v) => Math.round(v / mil(1)));
const faults = (d: PcbDocument) => runDrc(d, new Set(['Clearance', 'ShortCircuit', 'UnRoutedNet'])).violations.map((v) => v.message);

describe('gEDA PCB boards (26.254)', () => {
  it('a board is known by how it begins; other programs\' .pcb files go to their own', () => {
    expect([takesGeda('a.pcb', clockBoard().slice(0, 4000)), takesGeda('a.pcb', oldBoard()), takesGeda('r.fp', smd('', '', { x: 0, y: 0, turn: 0 })), takesGeda('a.pcb', 'PCB FILE 6 VERSION 2.80'), takesGeda('a.pcb', 'ACCEL_ASCII "a.pcb"')]).toEqual([true, true, true, false, false]);
    expect(IMPORTERS.find((i) => i.takes('a.pcb', clockBoard().slice(0, 4000)))!.id).toBe('geda');
  });

  it('layers, places, pads, vias, the outline and its cutout', () => {
    const d = open(clockBoard());
    expect(at(d, d.components[0]!.at)).toEqual([300, 1100]);
    expect(d.components.map((c) => [c.designator, c.pattern, c.layer === L.BOTTOM, c.rotation])).toEqual([['U1', 'DIP14', false, 0], ['U2', 'DIP4', false, 0], ['R1', '0805', false, 0], ['R2', '0805', false, 270], ['C1', '0805', true, 90]]);
    const u1 = pad(d, 'U1', '1'), u8 = pad(d, 'U1', '8'), r1 = pad(d, 'R2', '1');
    expect([at(d, u1.at), u1.top.shape, u1.hole, u1.plated, at(d, u8.at), u8.top.shape]).toEqual([[300, 1100], 'rect', mil(28), true, [600, 500], 'round']);
    expect([at(d, r1.at), r1.top.w, r1.top.h, r1.rotation % 180, r1.layer]).toEqual([[1200, 737], mil(55), mil(35), 0, L.TOP]);
    const vias = d.prims.flatMap((p) => (p.kind === 'via' ? [[...at(d, p.at), p.layerStart, p.layerEnd, d.nets[p.net]!.name]] : []));
    expect(vias).toEqual([[1200, 400, L.TOP, L.BOTTOM, 'GND'], [1400, 900, L.TOP, L.MID1, 'Vcc']]);
    // A hole with no copper; the outline's circle is cut out of the board
    expect(d.prims.flatMap((p) => (p.kind === 'pad' && p.component === NO_NET ? [[...at(d, p.at), p.hole / mil(1), p.plated, p.net]] : []))).toEqual([[1850, 150, 125, false, NO_NET]]);
    expect(d.prims.filter((p) => p.kind === 'region' && p.boardCutout)).toHaveLength(1);
    expect(d.board.vertices.filter((v) => v.arc)).toHaveLength(1);
    expect(d.prims.filter((p) => 'layer' in p && p.layer === mechLayer(1))).toHaveLength(0);
    const words = d.prims.flatMap((p) => (p.kind === 'text' && p.component === NO_NET ? [[p.text, p.layer, p.mirrored, p.rotation, p.height / mil(1)]] : []));
    expect(words).toEqual([['LOWER', L.BOTTOM, true, 180, 40], ['Clock "A"', L.TOP_OVERLAY, false, 0, 60]]);
  });

  it('nets: from the netlist and by what the copper joins; with no netlist the same ones', () => {
    const d = open(clockBoard()), bare = open(clockBoard({ netlist: false }));
    expect(netsOf(d)).toEqual(['CLK: U1-8 U2-1', 'GND: C1-1 R2-2 U1-7 U2-4', 'Vcc: U1-14 U2-3', 'unnamed_net1: R1-1 U1-1', 'unnamed_net2: C1-2 U1-2', 'unnamed_net3: R1-2 U1-10 U1-3 U1-9', 'unnamed_net4: R2-1 U2-2']);
    expect(netsOf(bare).map((n) => n.replace(/^[^:]*/, '')).sort()).toEqual(netsOf(d).map((n) => n.replace(/^[^:]*/, '')).sort());
    expect(d.prims.filter((p) => (p.kind === 'track' || p.kind === 'arc') && p.layer !== L.TOP_OVERLAY && p.layer !== L.BOTTOM_OVERLAY && !('component' in p && p.component !== NO_NET) && p.net === NO_NET)).toHaveLength(0);
    expect([faults(d), faults(bare)]).toEqual([[], []]);
  });

  it('the ground polygon: joined where the file has a thermal, kept off everything else, its hole a cutout', () => {
    const d = open(clockBoard()), poly = d.polygons[0]!;
    expect([d.polygons.length, d.nets[poly.net]!.name, d.prims.filter((p) => p.kind === 'region' && p.polygon === 0)]).toEqual([1, 'GND', expect.objectContaining({ length: 1 })]);
    expect(d.prims.filter((p) => p.kind === 'region' && p.regionKind === 1)).toHaveLength(1);
    const rule = (name: RegExp) => d.rules.filter((r) => name.test(r.bag.get('NAME') ?? '')).map((r) => [r.bag.get('SCOPE1EXPRESSION'), r.bag.get('CONNECTSTYLE'), r.bag.get('POLYGONRELIEFANGLE')]);
    expect([rule(/PolygonConnect_Direct/), rule(/PolygonConnect_Pins/), rule(/PolygonConnect_Vias/), rule(/PolygonConnect_Pads/)]).toEqual([[["(InComponent('U2') and Name='4')", 'Direct', undefined]], [['IsThruPad', 'Relief', '45 Angle']], [['IsVia', 'Direct', undefined]], [['IsSMTPad', 'NoConnect', undefined]]]);
  });

  it('one footprint however its parts lie; footprints given with the board say which way is up', async () => {
    const r = convertGedaPcb(readGedaPcb(clockBoard()), 'Clock');
    expect(r.footprints.map((f) => f.name).sort()).toEqual(['0805', 'DIP14', 'DIP4']);
    const turned = await importGeda([file('clock.pcb', clockBoard()), file('0805.fp', smd('', '', { x: 0, y: 0, turn: 1 }))]);
    expect(boardOf(turned).components.map((c) => c.rotation)).toEqual([0, 0, 270, 180, 180]);
    expect(turned.projects[0]!.documents.map((d) => d.name)).toEqual(['clock.PcbDoc', 'clock.PcbLib']);
    // One that has been changed is a footprint of its own
    const changed = convertGedaPcb(readGedaPcb(clockBoard().replace(/(\tPad\[[^\n]*) 3500 2000 4100/, '$1 3600 2000 4100')), 'Clock');
    expect(changed.footprints.map((f) => f.name).sort()).toEqual(['0805', '0805_2', 'DIP14', 'DIP4']);
  });

  it('files of 2003: thousandths, flags as numbers, pins from the corner', () => {
    const b = readGedaPcb(oldBoard()), d = open(oldBoard());
    expect([b.elements[0]!.pins.map((p) => [p.x, p.y].map((v) => v / mil(1))), b.vias[0]!.mask / mil(1), b.shows]).toEqual([[[-100, 0], [0, 0], [100, 0]], 0, 1]);
    expect(d.components.map((c) => [c.designator, c.pattern, at(d, c.at)])).toEqual([['Q1', 'TO92', [400, 500]]]);
    expect([pad(d, 'Q1', '1').top.shape, pad(d, 'Q1', '2').top.shape, d.nets[pad(d, 'Q1', '3').net]!.name]).toEqual(['rect', 'round', 'E']);
    expect(d.prims.filter((p) => (p.kind === 'track' || p.kind === 'via') && p.net === pad(d, 'Q1', '3').net)).toHaveLength(3);
  });

  it('with its schematic: one project, the nets named as the sheets name them, what differs said', async () => {
    const files = [file('clock.sch', clock()), file('driver.sch', driver()), file('project', project), file('clock.pcb', clockBoard())];
    expect(listGeda(files).map((x) => [x.path, x.kind])).toEqual([['clock.sch', 'Schematic and board']]);
    const r = await importGeda(files), d = boardOf(r);
    expect(r.projects.map((p) => p.documents.map((x) => x.name))).toEqual([['clock.SchDoc', 'driver.SchDoc', 'clock.PcbDoc', 'clock.SchLib', 'clock.PcbLib']]);
    expect(r.messages.map((m) => `${m.level} ${m.message}`)).toEqual(['info From gEDA: 2 sheets, 7 parts, 6 symbols', 'info Its board: 3 copper layers, 5 parts, 25 pads, 2 vias, 24 tracks, 1 polygon, 7 nets', 'info 1 part on the sheets only: D1']);
    expect(netsOf(d)).toEqual(['CLK: U1-8 U2-1', 'GND: C1-1 R2-2 U1-7 U2-4', 'NetC1_2: C1-2 U1-2', 'NetR1_1: R1-1 U1-1', 'NetR1_2: R1-2 U1-10 U1-3 U1-9', 'NetR2_1: R2-1 U2-2', 'Vcc: U1-14 U2-3']);
  });

  it('footprints alone are a library; a pin with no copper is a hole', async () => {
    const r = await importGeda([file('0805.fp', smd('', '', { x: 0, y: 0, turn: 0 })), file('DIP8.fp', dip('', '', { x: 0, y: 0, turn: 0 }, 8))]);
    expect(r.libraries.map((l) => [l.name, readPcbLib(l.bytes, l.name).footprints.map((f) => f.name)])).toEqual([['gEDA Footprints.PcbLib', ['0805', 'DIP8']]]);
    const e = readGedaFootprint('Element["" "x" "" "" 0 0 0 0 0 100 ""]\n(\n\tPin[0 0 12500 2000 13000 12500 "" "1" "hole"]\n\tPin[1.27mm 0 1.5mm 0.5mm 1.65mm 0.8mm "K" "2" "square,thermal(0-1,3t)"]\n)');
    expect(e.pins.map((p) => [Math.round(p.x / mil(1)), [...p.flags.has].join(), [...p.flags.therm]])).toEqual([[0, 'hole', []], [50, 'square', [[0, 1], [1, 1], [3, 5]]]]);
  });
});
