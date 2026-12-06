/**
 * Copper balance: how much copper each copper layer carries, set beside its partner about the
 * middle of the stack, and copper added to the layer that falls short.
 *
 * A board is pressed and plated layer by layer, and it stays flat when the copper is spread alike
 * on the layers that face each other across its middle (the top with the bottom, the second with
 * the last but one): a layer with much more copper than its partner pulls the board into a bow
 * as it cools, and a layer with large bare patches plates unevenly. The report gives each layer's
 * copper as a share of the board's area, each pair's difference against a limit, and a map of
 * where each layer is bare.
 *
 * The copper added is a polygon pour of the board itself: a hatched pour named Balance_L<n> over
 * the whole board, kept clear of the other copper by a Clearance rule of its own and of the
 * board's edge by its outline, its hatch as open as it takes to bring the layer up to its
 * partner. Being a pour, it is one object: selected, shelved, poured again, removed and undone as
 * one, written to Gerber as its tracks, and read by the desktop software as the hatched polygon
 * it is.
 *
 * The areas are counted on a grid of fine cells (analysis/raster.ts), the board's shape as the
 * whole: a share is good to about a part in a hundred.
 */
import type { Vec2 } from '../core/geom';
import type { Change } from '../core/undo';
import { formatAltiumLength } from '../core/units';
import { layerToName, writeVertices } from '../formats/altium/pcbdoc';
import { newPolygonProps } from '../formats/altium/polygonProps';
import type { PropertyBag } from '../formats/altium/props';
import { newRule, type PcbRule } from '../formats/altium/rules';
import { layerName, type LayerId } from '../model/layers';
import type { PcbDocument } from '../model/pcb';
import { addPolygon, removePolygons, replaceRules, repour } from '../model/pcbEdit';
import { computePour, insetOutline } from '../model/pour';
import { Raster, capsule, layerCopper } from './raster';

export interface LayerShare {
  layer: LayerId; name: string;
  /** Copper as a share of the board's area (0 to 1). */
  share: number;
  /** The layer it faces across the middle of the stack (null: the middle layer of an odd stack). */
  partner: LayerId | null;
  /** Of that share, what a balancing pour of this layer carries. */
  balancing: number;
  /** The map: the copper share of each tile, row by row from the north (−1: off the board). */
  tiles: number[];
}
export interface BalanceReport {
  layers: LayerShare[];
  /** The board's area in square board units, and the map's size in tiles. */
  boardArea: number; cols: number; rows: number;
}

/** The names of the balancing pours and of their Clearance rule. */
export const BALANCE_NAME = /^Balance_L\d+$/;
export const BALANCE_RULE = 'Balance_Clearance';
const nameFor = (doc: PcbDocument, layer: LayerId) => `Balance_L${doc.board.copperStack.indexOf(layer) + 1}`;

/** The balancing pours on the board, by polygon index. */
export const balancePolygons = (doc: PcbDocument): number[] => doc.polygons.map((p, i) => (BALANCE_NAME.test(p.name) ? i : -1)).filter((i) => i >= 0);

interface Grid { minX: number; minY: number; cell: number; w: number; h: number; board: Raster; boardCells: number }

function gridOf(doc: PcbDocument): Grid | null {
  const o = doc.board.outline;
  if (o.length < 3) return null;
  const xs = o.map((p) => p.x), ys = o.map((p) => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), wide = Math.max(...xs) - minX, high = Math.max(...ys) - minY;
  // About 500 cells along the longer side, and no finer than 2 mil
  const cell = Math.max(20_000, Math.ceil(Math.max(wide, high) / 500));
  const w = Math.max(1, Math.ceil(wide / cell)), h = Math.max(1, Math.ceil(high / cell));
  const board = new Raster(minX, minY, cell, w, h);
  board.fill([o]);
  let boardCells = 0;
  for (let i = 0; i < board.cells.length; i++) boardCells += board.cells[i]!;
  return boardCells ? { minX, minY, cell, w, h, board, boardCells } : null;
}

/** A layer's copper on the grid (every net's, tracks and pours and pads alike), with what one polygon's pour adds marked apart when asked. */
function layerRaster(doc: PcbDocument, g: Grid, layer: LayerId): Raster {
  const r = new Raster(g.minX, g.minY, g.cell, g.w, g.h);
  layerCopper(doc, layer, { tracks: 'all' }, (rings) => r.fill(rings));
  return r;
}
const shareOf = (g: Grid, r: Raster): number => { let n = 0; for (let i = 0; i < r.cells.length; i++) n += r.cells[i]! & g.board.cells[i]!; return n / g.boardCells; };

/** The copper of every copper layer, each beside its partner. Null: the board has no shape. */
export function copperBalance(doc: PcbDocument): BalanceReport | null {
  const g = gridOf(doc);
  if (!g) return null;
  const stack = doc.board.copperStack, n = stack.length;
  // The map: tiles of about a thirtieth of the longer side
  const per = Math.max(1, Math.ceil(Math.max(g.w, g.h) / 30)), cols = Math.ceil(g.w / per), rows = Math.ceil(g.h / per);
  const balance = new Map(balancePolygons(doc).map((i) => [doc.polygons[i]!.layer, i]));
  const layers = stack.map((layer, k): LayerShare => {
    const r = layerRaster(doc, g, layer);
    const tiles: number[] = [];
    for (let ty = rows - 1; ty >= 0; ty--) for (let tx = 0; tx < cols; tx++) {
      let on = 0, cu = 0;
      for (let y = ty * per; y < Math.min(g.h, (ty + 1) * per); y++) for (let x = tx * per; x < Math.min(g.w, (tx + 1) * per); x++) {
        const i = y * g.w + x;
        if (!g.board.cells[i]) continue;
        on++; cu += r.cells[i]!;
      }
      tiles.push(on ? cu / on : -1);
    }
    // What its balancing pour carries: the share with it less the share without
    let balancing = 0;
    const pi = balance.get(layer);
    if (pi !== undefined) {
      const without = new Raster(g.minX, g.minY, g.cell, g.w, g.h);
      layerCopper({ ...doc, prims: doc.prims.filter((p) => !('polygon' in p) || p.polygon !== pi) } as PcbDocument, layer, { tracks: 'all' }, (rings) => without.fill(rings));
      balancing = Math.max(0, shareOf(g, r) - shareOf(g, without));
    }
    const partner = n - 1 - k !== k ? stack[n - 1 - k]! : null;
    return { layer, name: doc.board.layerNames.get(layer) ?? layerName(layer), share: shareOf(g, r), partner, balancing, tiles };
  });
  // (the board's area from its shape itself: the cells are for the shares)
  const o = doc.board.outline;
  const boardArea = Math.abs(o.reduce((sum, p, i) => { const q = o[(i + 1) % o.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) / 2);
  return { layers, boardArea, cols, rows };
}

/** The pairs of a report whose two layers differ by more than a limit (shares, 0 to 1): the one that falls short, and the share to bring it to. */
export function shortLayers(report: BalanceReport, limit: number): { layer: LayerId; name: string; share: number; target: number }[] {
  const out: { layer: LayerId; name: string; share: number; target: number }[] = [];
  for (const l of report.layers) {
    const p = l.partner === null ? null : report.layers.find((x) => x.layer === l.partner);
    if (p && p.share - l.share > limit) out.push({ layer: l.layer, name: l.name, share: l.share, target: p.share });
  }
  return out;
}

export interface BalanceOptions {
  /** How far two partners may differ (a share: 0.1 is ten points of a hundred). */
  limit: number;
  /** The hatch: its track's width; the least pitch it may have. */
  width: number;
  /** The balancing copper's clearance to other copper, and to the board's edge. */
  clearance: number; edge: number;
  /** The net it is joined to (NO_NET: left floating). */
  net: number;
}

export interface Balanced {
  layers: { layer: LayerId; name: string; before: number; after: number; target: number; grid: number; solid: boolean }[];
  /** Balancing pours that were on the board before and were taken off first. */
  replaced: number;
}

/** The pitch of a hatch (two sets of lines at right angles, of a track width) that covers a share of the area it is poured in. */
const gridFor = (width: number, share: number) => width / (1 - Math.sqrt(Math.max(0, 1 - Math.min(0.999, share))));

/** A balancing pour's record: over the board less its edge clearance, hatched at 90 degrees (or solid), dead copper kept. */
export function balanceBag(doc: PcbDocument, layer: LayerId, index: number, o: BalanceOptions, grid: number, solid: boolean): PropertyBag | null {
  const outline = insetOutline(doc.board.outline, Math.max(0, o.edge));
  if (outline.length < 3) return null;
  const bag = newPolygonProps(layerToName(layer), o.net, nameFor(doc, layer), index);
  bag.set('HATCHSTYLE', solid ? 'Solid' : '90Degree');
  bag.set('TRACKWIDTH', formatAltiumLength(Math.round(o.width)));
  bag.set('GRIDSIZE', formatAltiumLength(Math.round(grid)));
  // (floating copper is all "dead": it is what is wanted here)
  bag.set('REMOVEDEAD', 'FALSE');
  writeVertices(bag, outline.map((p) => ({ p: { x: Math.round(p.x), y: Math.round(p.y) } })));
  return bag;
}

/** The rules with the balancing pours' own Clearance rule in them (first in priority), for the pours named. */
function withBalanceRule(doc: PcbDocument, names: string[], clearance: number): PcbRule[] {
  const had = doc.rules.some((r) => r.bag.get('NAME') === BALANCE_RULE);
  // The other Clearance rules make room for it at the head of their order, and close up again when it goes
  const shift = names.length && !had ? 1 : !names.length && had ? -1 : 0;
  const others = doc.rules.filter((r) => r.bag.get('NAME') !== BALANCE_RULE).map((r) => {
    if (!shift || r.bag.get('RULEKIND') !== 'Clearance') return r;
    const bag = r.bag.clone();
    bag.set('PRIORITY', String(Math.max(1, bag.int('PRIORITY', 1) + shift)));
    return { ...r, bag };
  });
  if (!names.length) return others;
  const rule = newRule('Clearance', BALANCE_RULE, 1);
  rule.bag.set('SCOPE1EXPRESSION', names.map((n) => `InNamedPolygon('${n}')`).join(' Or '));
  rule.bag.set('SCOPE2EXPRESSION', 'All');
  rule.bag.set('GAP', formatAltiumLength(Math.round(clearance)));
  rule.bag.set('GENERICCLEARANCE', formatAltiumLength(Math.round(clearance)));
  rule.bag.delete('OBJECTCLEARANCES');
  return [rule, ...others];
}

/**
 * Bring each layer that falls short of its partner up to it: the balancing pours that were there
 * are taken off, the layers measured without them, and each short layer gets a hatched pour whose
 * pitch is found by pouring it on trial. A hatch's gaps are never narrower than its tracks (it has
 * to be made); where the densest such hatch falls short of the partner, the pour is that hatch or
 * a solid one, whichever comes nearer, and what it reaches is said. Every change is handed to `add`.
 */
export function balanceCopper(doc: PcbDocument, o: BalanceOptions, add: (c: Change) => void): Balanced {
  const out: Balanced = { layers: [], replaced: 0 };
  const old = balancePolygons(doc);
  if (old.length) { add(removePolygons(doc, old)); out.replaced = old.length; }
  const report = copperBalance(doc), g = gridOf(doc);
  if (!report || !g) return out;
  const short = shortLayers(report, o.limit);
  const hadRule = doc.rules.some((r) => r.bag.get('NAME') === BALANCE_RULE);
  if (short.length || hadRule) add(replaceRules(doc, withBalanceRule(doc, short.map((s) => nameFor(doc, s.layer)), o.clearance)));
  for (const s of short) {
    const index = doc.polygons.length;
    const base = layerRaster(doc, g, s.layer);
    /** The layer's share with a balancing pour of a pitch (or solid) on it, poured on trial. */
    const trial = (grid: number, solid: boolean): number => {
      const bag = balanceBag(doc, s.layer, index, o, grid, solid);
      if (!bag) return s.share;
      // (poured with the polygon on the board for the moment, so that the rules that name it apply)
      const there = addPolygon(doc, bag);
      there.apply();
      let res: ReturnType<typeof computePour>;
      try { res = computePour(doc, doc.polygons[index]!); } finally { there.revert(); }
      const r = new Raster(g.minX, g.minY, g.cell, g.w, g.h);
      r.cells.set(base.cells);
      for (const t of res.tracks) r.fill([capsule(t.a, t.b, t.width / 2)]);
      for (const reg of res.regions) r.fill([reg.outline, ...reg.holes] as Vec2[][]);
      return shareOf(g, r);
    };
    // The room there is: a solid pour's share. And the densest hatch that can be made: its gaps as wide as its tracks
    const full = trial(o.width, true), least = o.width * 2, densest = trial(least, false);
    let grid = least, solid = false, after = densest;
    if (densest > s.target + 0.004) {
      // A hatch: its pitch from the share wanted of the room, then put right by what a trial gives (the outline tracks and the cut edges make it differ a little)
      const room = Math.max(1e-6, full - s.share);
      let want = (s.target - s.share) / room;
      for (let k = 0; k < 5; k++) {
        grid = Math.max(least, Math.round(gridFor(o.width, want) / 1000) * 1000);
        after = trial(grid, false);
        if (Math.abs(after - s.target) < 0.004 || (grid === least && after < s.target)) break;
        want = Math.min(0.999, Math.max(0.001, (want * (s.target - s.share)) / Math.max(after - s.share, 1e-6)));
      }
    } else if (Math.abs(full - s.target) < Math.abs(densest - s.target)) {
      // The densest hatch falls short: a solid pour, where that comes nearer the partner than the hatch does
      solid = true; grid = o.width; after = full;
    }
    const bag = balanceBag(doc, s.layer, index, o, grid, solid);
    if (!bag) continue;
    add(addPolygon(doc, bag));
    add(repour(doc, index));
    out.layers.push({ layer: s.layer, name: s.name, before: s.share, after, target: s.target, grid, solid });
  }
  return out;
}

/** Take the balancing copper off: its pours and their Clearance rule. How many pours there were. */
export function removeBalance(doc: PcbDocument, add: (c: Change) => void): number {
  const old = balancePolygons(doc);
  if (old.length) add(removePolygons(doc, old));
  if (doc.rules.some((r) => r.bag.get('NAME') === BALANCE_RULE)) add(replaceRules(doc, withBalanceRule(doc, [], 0)));
  return old.length;
}

/** The report as text. */
export function balanceText(report: BalanceReport, limit: number, areaText: (units2: number) => string): string {
  const pct = (v: number) => `${(v * 100).toFixed(1)} %`;
  const lines = [`Copper Balance`, '', `Board area: ${areaText(report.boardArea)}`, `Limit between partner layers: ${(limit * 100).toFixed(0)} points`, '',
    `${'Layer'.padEnd(24)} ${'Copper'.padStart(9)}  ${'Partner'.padEnd(24)} ${'Difference'.padStart(11)}  `];
  for (const l of report.layers) {
    const p = l.partner === null ? null : report.layers.find((x) => x.layer === l.partner);
    const d = p ? l.share - p.share : 0;
    lines.push(`${l.name.padEnd(24)} ${pct(l.share).padStart(9)}  ${(p ? p.name : '(the middle layer)').padEnd(24)} ${(p ? `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}` : '').padStart(11)}  ${p && Math.abs(d) > limit ? (d < 0 ? 'short of its partner' : 'its partner is short') : ''}${l.balancing > 0 ? `${p && Math.abs(d) > limit ? '; ' : ''}${pct(l.balancing)} of it balancing copper` : ''}`);
  }
  return lines.join('\r\n');
}
