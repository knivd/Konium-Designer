/**
 * Boards of this program's own for the autorouter's return paths: two rows of pads to join across a
 * board whose ground, poured on the bottom, a supply track cuts in two for most of its height (26.263);
 * and pads on the top to join to pads on the bottom through two ground planes (26.264).
 */
import { encodePad, readPcbDoc, writeVertices } from '../../../src/formats/altium/pcbdoc';
import { newPcbDocBytes } from '../../../src/formats/altium/newBoard';
import { addNet, addPolygon, addPrimRecords, addTracks, repourMany } from '../../../src/model/pcbEdit';
import { presetStack, readStack, setStack } from '../../../src/model/pcbStack';
import { L, type LayerId } from '../../../src/model/layers';
import type { PcbDocument } from '../../../src/model/pcb';
import { mil, mm } from '../../../src/core/units';
import { newPolygonProps } from '../../../src/formats/altium/polygonProps';

const O = mm(25);
export const at = (x: number, y: number) => ({ x: O + mm(x), y: O + mm(y) });
export const SIZE = { w: 60, h: 40 }, CUT = { x: 30, from: 9, to: 31 }, ROWS = [12, 15, 18, 22, 25, 28];

export function cutBoard(): PcbDocument {
  const outline = [at(0, 0), at(SIZE.w, 0), at(SIZE.w, SIZE.h), at(0, SIZE.h)];
  const doc = readPcbDoc(newPcbDocBytes('Returns.PcbDoc', undefined, outline.map((p) => ({ p }))), 'Returns.PcbDoc');
  const net = (name: string) => { addNet(doc, name).apply(); return doc.nets.length - 1; };
  const gnd = net('GND'), v5 = net('+5V'), sig = ROWS.map((_, k) => net(`D${k}`));
  const pad = (name: string, x: number, y: number, n: number) => ({ storage: 'Pads6', rec: encodePad({ name, layer: L.MULTI, at: at(x, y), w: mm(1.6), h: mm(1.6), shape: 'round', hole: mm(0.9), net: n }) });
  addPrimRecords(doc, [...ROWS.flatMap((y, k) => [10, 50].map((x) => pad(String(k + 1), x, y, sig[k]!))),
    pad('7', 10, 31, gnd), pad('7', 50, 31, gnd), pad('8', CUT.x, CUT.from, v5), pad('8', CUT.x, CUT.to, v5)]).apply();
  addTracks(doc, [{ layer: L.BOTTOM, a: at(CUT.x, CUT.from), b: at(CUT.x, CUT.to), width: mil(10), net: v5 }]).apply();
  const bag = newPolygonProps('BOTTOM', gnd, 'GND_L2_P000', 0);
  writeVertices(bag, [at(1, 1), at(SIZE.w - 1, 1), at(SIZE.w - 1, SIZE.h - 1), at(1, SIZE.h - 1)].map((p) => ({ p })));
  addPolygon(doc, bag).apply();
  repourMany(doc, doc.polygons.map((p) => p.index)).apply();
  return doc;
}

/** Four layers, both planes ground: six signals that have to change from the top to the bottom. */
export function hopBoard(): PcbDocument {
  const outline = [at(0, 0), at(SIZE.w, 0), at(SIZE.w, SIZE.h), at(0, SIZE.h)];
  const doc = readPcbDoc(newPcbDocBytes('Layers.PcbDoc', undefined, outline.map((p) => ({ p }))), 'Layers.PcbDoc');
  const rows = presetStack(readStack(doc.board.bag!, doc.board.copperStack), 'PP'); if (typeof rows === 'string') throw new Error(rows);
  setStack(doc, rows).apply();
  for (const k of [1, 2]) doc.board.bag!.set(`PLANE${k}NETNAME`, 'GND');
  const net = (name: string) => { addNet(doc, name).apply(); return doc.nets.length - 1; };
  const gnd = net('GND'), sig = ROWS.map((_, k) => net(`D${k}`));
  addPrimRecords(doc, [...ROWS.flatMap((y, k) => [[10, L.TOP], [50, L.BOTTOM]].map(([x, l]) => ({ storage: 'Pads6', rec: encodePad({ name: String(k + 1), layer: l as LayerId, at: at(x!, y), w: mm(1.8), h: mm(1), shape: 'rect', net: sig[k]! }) }))),
    ...[10, 50].map((x) => ({ storage: 'Pads6', rec: encodePad({ name: '7', layer: L.MULTI, at: at(x, 32), w: mm(1.6), h: mm(1.6), shape: 'round', hole: mm(0.9), net: gnd }) }))]).apply();
  return doc;
}
