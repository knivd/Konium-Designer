/** Fabmaster files of Allegro (26.258): formats/fabmaster. */
import { describe, expect, it } from 'vitest';
import { fab } from './tools/fabmaster/samples';
import { isFabmaster, listsOf, readFabmaster } from '../src/formats/fabmaster/read';
import { importFabmaster, takesFabmaster } from '../src/formats/fabmaster/import';
import { importerFor } from '../src/formats/importers';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { FLAG, PAD, VIA, get } from '../src/formats/altium/pcbLayouts';
import { L, layerName } from '../src/model/layers';
import { runDrc } from '../src/model/drc';
import type { PcbDocument, PcbPad, PcbPrim, Src } from '../src/model/pcb';

const bytes = (t: string): Uint8Array => new TextEncoder().encode(t), MM = 1e4 / 0.0254;
const boardOf = async (t: string): Promise<{ d: PcbDocument; said: string[]; names: string[] }> => {
  const r = await importFabmaster([{ path: 'Lamp.txt', bytes: bytes(t) }]), docs = r.projects[0]!.documents;
  return { d: readPcbDoc(docs.find((x) => x.name === 'Lamp.PcbDoc')!.bytes, 'Lamp.PcbDoc'), said: r.messages.map((m) => `${m.level} ${m.message}`), names: docs.map((x) => x.name) };
};
/** Millimetres from the board's lower left corner. */
const at = (d: PcbDocument, p: { x: number; y: number }): [number, number] => [Math.round(((p.x - d.board.origin.x) / MM) * 100) / 100, Math.round(((p.y - d.board.origin.y) / MM) * 100) / 100];
const of = <K extends PcbPrim['kind']>(d: PcbDocument, k: K) => d.prims.filter((p): p is Extract<PcbPrim, { kind: K }> => p.kind === k);
/** A record's own bytes, where the document has no field for what they say. */
const raw = (d: PcbDocument, p: { src: Src }, sub = 0): Uint8Array => d.streams.get(p.src.storage)!.records[p.src.index]!.subs[sub]!;
const net = (d: PcbDocument, n: number): string => d.nets[n]?.name ?? '';

describe("Allegro's Fabmaster files (26.258)", () => {
  it('are told by their first line, and hold lists by the names of their fields', () => {
    const t = fab();
    expect([isFabmaster(t), isFabmaster('A!B!C!\n'), isFabmaster('!PADS-POWERPCB-V9.0-MILS!'), takesFabmaster('x.txt', t.slice(0, 4096))]).toEqual([true, false, false, true]);
    expect(importerFor('cds2f_lamp.txt', bytes(t))?.id).toBe('fabmaster');
    const l = listsOf(t);
    expect(l.map((x) => x.rows.length > 0)).toEqual(l.map(() => true));
    expect([l[0]!.unit, listsOf(fab({ unit: 'mils' }))[0]!.unit, l[0]!.rows[0]!.get('COMP_VALUE')]).toEqual([100_000, 2540, '10k']);
  });

  it('a board and the library of its parts', async () => {
    const { d, said, names } = await boardOf(fab());
    expect(names).toEqual(['Lamp.PcbDoc', 'Lamp.PcbLib']);
    expect(said).toEqual(['info Board from Fabmaster: 3 copper layers, 3 parts, 8 pads, 2 vias, 6 tracks, 1 polygon, 3 nets']);
    expect(d.board.copperStack.map((l) => d.board.layerNames.get(l) ?? layerName(l))).toEqual(['Top Layer', 'GND_IN1', 'Bottom Layer']);
    expect(d.components.map((c) => [c.designator, c.pattern, c.layer === L.BOTTOM, at(d, c.at)])).toEqual([['R1', 'RES0805', false, [10, 10]], ['U1', 'SO4', true, [24, 12]], ['J1', 'JACK2', false, [4, 18]]]);
    expect(d.nets.map((n) => n.name).sort()).toEqual(['GND', 'OUT', 'VCC']);
  });

  it('pads: their shape by layer, turned with their part, slots, holes, shapes of their own', async () => {
    const { d } = await boardOf(fab()), pads = of(d, 'pad'), pad = (ref: string, des: string): PcbPad => pads.find((p) => p.name === des && d.components[p.component]?.designator === ref)!, mm = (v: number) => Math.round((v / MM) * 100) / 100;
    const r1 = pad('R1', '1'), u1 = pad('U1', '1'), j1 = pad('J1', '1'), j2 = pad('J1', '2'), hole = pads.find((p) => p.component === 0xffff)!;
    expect([at(d, r1.at), mm(r1.top.w), mm(r1.top.h), r1.rotation, net(d, r1.net), r1.layer]).toEqual([[10, 9], 1, 1.2, 90, 'VCC', L.TOP]);
    expect([mm(get(raw(d, r1, 4), PAD.solderManual) ?? 0), mm(get(raw(d, r1, 4), PAD.pasteManual) ?? 0)]).toEqual([0.05, -0.05]);
    // (turned over and then by 30°: a rectangle along 150°)
    expect([mm(u1.top.w), mm(u1.top.h), u1.top.shape, u1.top.cornerPct, u1.rotation % 180, u1.layer, net(d, u1.net)]).toEqual([2, 0.6, 'roundrect', 67, 30, L.BOTTOM, 'OUT']);
    expect([mm(j1.hole), mm(j1.slot!.length), (j1.rotation + j1.slot!.rotation) % 180, j1.layer]).toEqual([1, 2.5, 90, L.MULTI]);
    expect((j2.rotation + j2.slot!.rotation) % 180).toBe(0);
    expect([hole.name, mm(hole.hole), hole.plated, at(d, hole.at)]).toEqual(['', 3, false, [36, 21]]);
    // The tab: its corners on the board, copper, mask and paste
    const tab = of(d, 'region').filter((p) => p.padShape === '3');
    expect(tab.map((p) => p.layer).sort((a, b) => a - b)).toEqual([L.BOTTOM, L.BOTTOM_SOLDER, L.BOTTOM_PASTE].sort((a, b) => a - b));
    const g = Math.PI / 6, back = (x: number, y: number): [number, number] => [24 - x * Math.cos(g) - y * Math.sin(g), 12 - x * Math.sin(g) + y * Math.cos(g)], want = [[-1.5, -1], [1.5, -1], [1.5, 0.4], [0.9, 1], [-1.5, 1]].map(([x, y]) => back(2.7 - y!, x!));
    const copper = tab.find((p) => p.layer === L.BOTTOM)!;
    for (const w of want) expect(Math.min(...copper.outline.map((q) => Math.hypot(at(d, q)[0] - w[0], at(d, q)[1] - w[1])))).toBeLessThan(0.02);
  });

  it('tracks and arcs, vias with no opening, a dynamic shape with its copper and the cut-out made in it', async () => {
    const { d } = await boardOf(fab()), arc = of(d, 'arc').find((p) => p.layer === L.TOP)!, via = of(d, 'via')[0]!;
    expect([at(d, arc.c), Math.round(arc.start), Math.round(arc.end), net(d, arc.net)]).toEqual([[13, 11.5], 270, 0, 'OUT']);
    expect([(get(raw(d, via), VIA.flags1) ?? 0) & (FLAG.tentTop | FLAG.tentBottom), net(d, via.net)]).toEqual([FLAG.tentTop | FLAG.tentBottom, 'OUT']);
    expect(d.polygons.map((p) => [net(d, p.net), p.outline.length])).toEqual([['GND', 4]]);
    const own = of(d, 'region').filter((p) => p.polygon === 0), cut = of(d, 'region').filter((p) => p.regionKind === 1);
    expect([own.length, own[0]!.holes.length, cut.length]).toEqual([1, 3, 1]);
    expect(of(d, 'region').filter((p) => p.layer === L.TOP && p.polygon === 0xffff && !p.keepout).map((p) => net(d, p.net))).toEqual(['GND']);
  });

  it("the edge with its arc and its hole, keep-outs by what they bar, drawings by their class, a part's words with it", async () => {
    const { d } = await boardOf(fab()), keep = of(d, 'region').filter((p) => p.keepout), names = [...d.board.layerNames.values()];
    expect([Math.max(...d.board.outline.map((p) => at(d, p)[0])), Math.max(...d.board.outline.map((p) => at(d, p)[1]))]).toEqual([40, 25]);
    expect(d.board.outline.length).toBeGreaterThan(8);
    expect(of(d, 'region').filter((p) => p.boardCutout).length).toBe(1);
    expect(keep.map((p) => [p.layer, p.keepoutRestrictions]).sort()).toEqual([[L.TOP, 7], [L.BOTTOM, 7], [L.KEEPOUT, 1]].sort());
    for (const n of ['Assembly Top', 'Place Bound Top', 'Package Keepout', 'Manufacturing', 'Board Geometry/Outline']) expect(names, n).toContain(n);
    const texts = of(d, 'text'), des = texts.filter((t) => t.isDesignator);
    expect(des.map((t) => [t.text, t.layer, t.mirrored])).toEqual([['R1', L.TOP_OVERLAY, false], ['U1', L.BOTTOM_OVERLAY, true], ['J1', L.TOP_OVERLAY, false]]);
    expect(texts.some((t) => t.text === 'LAMP 1' && t.layer === L.TOP_OVERLAY)).toBe(true);
    expect(texts.some((t) => t.text === '1' && t.layer !== L.TOP_OVERLAY)).toBe(false);
  });

  it('the same in any unit, and in lines of any kind', async () => {
    const shape = (d: PcbDocument) => d.prims.map((p) => `${p.kind} ${'layer' in p ? p.layer : ''} ${'at' in p ? at(d, p.at).map((v) => v.toFixed(1)).join() : ''}`).sort();
    const { d } = await boardOf(fab());
    for (const unit of ['mils', 'inches'] as const) expect(shape((await boardOf(fab({ unit, crlf: true }))).d)).toEqual(shape(d));
  });

  it('nothing is short, and what is broken is said', async () => {
    const { d } = await boardOf(fab());
    expect(runDrc(d).violations.filter((v) => /Short/.test(v.kind)).map((v) => v.message)).toEqual([]);
    const r = await importFabmaster([{ path: 'x.txt', bytes: bytes(fab().split('\n').slice(0, 2).join('\n')) }]);
    expect(r.projects).toEqual([]);
    expect(r.messages.map((m) => m.message)).toEqual(['Board not imported: no records in it']);
    expect(() => readFabmaster('A!CLASS!SUBCLASS!\nS!ETCH!TOP!\n')).toThrow(/no parts and no drawing/);
  });
});
