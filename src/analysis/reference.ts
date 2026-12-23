/**
 * The copper a track's return current runs in: what lies on the layers next to each layer (planes,
 * pours, regions and fills), as a picture by net, and the gaps in it, each with how long it is. The
 * EMC check reads its findings off it (emc.ts), and the autorouter what a step costs (returnCost.ts).
 */

import type { Vec2 } from '../core/geom';
import { mil } from '../core/units';
import { NO_NET, copperNet, inPour, type PcbDocument } from '../model/pcb';
import { isSignal } from '../model/layers';
import { planeCopper } from '../model/planes';
import { Raster } from './raster';

export interface Reference {
  /** A cell's size and the picture's corner and extent in cells. */
  g: number; minX: number; minY: number; W: number; H: number;
  /** By layer (its place in the stack): each cell's copper, 0 none, else its net + 1. */
  area: Int32Array[];
  /** By layer: which gap a cell without copper is in (-1: it has copper), and how long each gap is (Infinity: the open space off the copper's edge). */
  voidOf: Int32Array[]; voidSize: number[][];
  /** By layer: each gap's box, in cells (first and last column, first and last row). */
  voidBox: [number, number, number, number][][];
  /** The nets that have such copper, and on which layers. */
  nets: Set<number>; layersOf: Map<number, Set<number>>;
  /** The cell a place is in, or -1. */
  cell(x: number, y: number): number;
  /** What lies under a place on a layer: the copper of the layer above and of the layer below (0 none). */
  under(li: number, x: number, y: number): [number, number];
  /** The gap under an unreferenced place: the shorter of the gaps in the layers either side (its length, and which gap it is). */
  gapAt(li: number, x: number, y: number): { size: number; gap: string };
}

/** `unpoured`: a pour that has not been poured counts as copper over its whole outline. */
export function referenceOf(doc: PcbDocument, o: { unpoured?: boolean } = {}): Reference | null {
  const layers = doc.board.copperStack, nL = layers.length;
  // The board's box
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const see = (p: Vec2) => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); };
  for (const p of doc.board.outline) see(p);
  for (const p of doc.prims) { if (p.kind === 'track') { see(p.a); see(p.b); } else if (p.kind === 'pad' || p.kind === 'via') see(p.at); }
  if (!(maxX > minX) || !(maxY > minY) || !nL) return null;
  const g = Math.min(mil(20), Math.max(mil(4), Math.sqrt(((maxX - minX) * (maxY - minY)) / 250_000)));
  minX -= 2 * g; minY -= 2 * g;
  const W = Math.ceil((maxX + 2 * g - minX) / g), H = Math.ceil((maxY + 2 * g - minY) / g);
  const cx = (x: number) => Math.floor((x - minX) / g), cy = (y: number) => Math.floor((y - minY) / g);
  // Each layer's copper areas (planes; pours, regions and fills), by net: 0 none, else the net + 1
  const ras = new Raster(minX, minY, g, W, H), area: Int32Array[] = [];
  const shelved = new Set(doc.polygons.filter((q) => q.bag.bool('SHELVED')).map((q) => q.index));
  const poured = new Set<number>();
  if (o.unpoured) for (const p of doc.prims) if (inPour(p) && 'polygon' in p) poured.add(p.polygon);
  const nets = new Set<number>(), layersOf = new Map<number, Set<number>>();
  for (let li = 0; li < nL; li++) {
    const layer = layers[li]!, a = new Int32Array(W * H), paint = (rings: Vec2[][], net: number) => { ras.spans(rings, (r, from, to) => a.fill(net + 1, r * W + from, r * W + to + 1)); if (net !== NO_NET) { nets.add(net); (layersOf.get(net) ?? layersOf.set(net, new Set()).get(net)!).add(li); } };
    if (!isSignal(layer)) { for (const pl of planeCopper(doc, layer)) for (const r of pl.regions) paint([r.outline, ...r.holes], pl.net < 0 ? NO_NET : pl.net); }
    else for (const p of doc.prims) {
      if (p.kind === 'region') { if (p.layer === layer && !p.keepout && !p.boardCutout && p.regionKind === 0 && p.outline.length >= 3 && !(inPour(p) && shelved.has(p.polygon))) paint([p.outline, ...p.holes], copperNet(doc, p)); }
      else if (p.kind === 'fill' && p.layer === layer && !p.keepout && p.rotation % 180 === 0) paint([[{ x: p.a.x, y: p.a.y }, { x: p.b.x, y: p.a.y }, { x: p.b.x, y: p.b.y }, { x: p.a.x, y: p.b.y }]], p.net);
    }
    // A pour that is not poured yet: where it is going to be
    if (o.unpoured && isSignal(layer)) for (const q of doc.polygons) if (q.layer === layer && !shelved.has(q.index) && q.vertices.length > 2 && !poured.has(q.index)) paint([q.vertices.map((v) => v.p)], q.net);
    area.push(a);
  }
  // The gaps in each layer's copper, each with how long it is (the longer side of its box; the open space off the copper's edge is one gap, the longest)
  const voidOf: Int32Array[] = [], voidSize: number[][] = [], voidBox: [number, number, number, number][][] = [];
  for (let li = 0; li < nL; li++) {
    const a = area[li]!, lab = new Int32Array(W * H).fill(-1), sizes: number[] = [], boxes: [number, number, number, number][] = [], todo: number[] = [];
    for (let c = 0; c < W * H; c++) {
      if (a[c] || lab[c]! >= 0) continue;
      const id = sizes.length;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, edge = false;
      lab[c] = id; todo.push(c);
      while (todo.length) {
        const q = todo.pop()!, x = q % W, y = (q / W) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        if (x > 0 && !a[q - 1] && lab[q - 1]! < 0) { lab[q - 1] = id; todo.push(q - 1); }
        if (x < W - 1 && !a[q + 1] && lab[q + 1]! < 0) { lab[q + 1] = id; todo.push(q + 1); }
        if (y > 0 && !a[q - W] && lab[q - W]! < 0) { lab[q - W] = id; todo.push(q - W); }
        if (y < H - 1 && !a[q + W] && lab[q + W]! < 0) { lab[q + W] = id; todo.push(q + W); }
      }
      boxes.push([x0, x1, y0, y1]);
      sizes.push(edge ? Infinity : Math.max(x1 - x0 + 1, y1 - y0 + 1) * g);
    }
    voidOf.push(lab); voidSize.push(sizes); voidBox.push(boxes);
  }
  const cell = (x: number, y: number): number => { const X = cx(x), Y = cy(y); return X < 0 || Y < 0 || X >= W || Y >= H ? -1 : Y * W + X; };
  const under = (li: number, x: number, y: number): [number, number] => {
    const X = cx(x), Y = cy(y);
    if (X < 0 || Y < 0 || X >= W || Y >= H) return [0, 0];
    return [li > 0 ? area[li - 1]![Y * W + X]! : 0, li < nL - 1 ? area[li + 1]![Y * W + X]! : 0];
  };
  const gapAt = (li: number, x: number, y: number): { size: number; gap: string } => {
    const X = cx(x), Y = cy(y);
    let size = Infinity, gap = '';
    if (X < 0 || Y < 0 || X >= W || Y >= H) return { size, gap };
    for (const lj of [li - 1, li + 1]) if (lj >= 0 && lj < nL) { const id = voidOf[lj]![Y * W + X]!; if (id >= 0 && voidSize[lj]![id]! < size) { size = voidSize[lj]![id]!; gap = `${lj}:${id}`; } }
    return { size, gap };
  };
  return { g, minX, minY, W, H, area, voidOf, voidSize, voidBox, nets, layersOf, cell, under, gapAt };
}
