/**
 * A layer's content as features, each with what it belongs to (net, pin, component, aperture
 * function): drawLayer onto this sink is what IPC-2581 and ODB++ export from, so they show
 * exactly what the Gerber files plot.
 */
import type { Vec2 } from '../core/geom';
import type { LayerId } from '../model/layers';
import type { PadStackLayer, PcbDocument } from '../model/pcb';
import { drawLayer, specialStrings, type PlotMeta, type PlotSink } from './gerber/gerber';

export type Feature =
  | { t: 'line'; a: Vec2; b: Vec2; w: number }
  | { t: 'arc'; c: Vec2; r: number; start: number; end: number; w: number }
  | { t: 'pad'; at: Vec2; st: PadStackLayer; rot: number; grow: number }
  | { t: 'dot'; at: Vec2; d: number }
  | { t: 'surface'; outline: Vec2[]; holes: Vec2[][] };
export interface Tagged { f: Feature; m: PlotMeta | null }

export class FeatureSink implements PlotSink {
  items: Tagged[] = [];
  private m: PlotMeta | null = null;
  begin(m: PlotMeta | null): void { this.m = m; }
  private push(f: Feature): void { this.items.push({ f, m: this.m }); }
  line(a: Vec2, b: Vec2, w: number): void { this.push({ t: 'line', a, b, w }); }
  polyline(pts: Vec2[], w: number): void { for (let i = 1; i < pts.length; i++) this.line(pts[i - 1]!, pts[i]!, w); }
  arc(c: Vec2, r: number, start: number, end: number, w: number): void { this.push({ t: 'arc', c, r, start, end, w }); }
  dot(at: Vec2, d: number): void { this.push({ t: 'dot', at, d }); }
  pad(at: Vec2, st: PadStackLayer, rot: number, grow = 0): void { this.push({ t: 'pad', at, st, rot, grow }); }
  regionHoles(outline: Vec2[], holes: Vec2[][]): void { if (outline.length >= 3) this.push({ t: 'surface', outline, holes }); }
  /** A cleared region (a barcode's words in its inverted box) isn't copper or ink: left out [est]. */
  region(contours: Vec2[][], clear = false): void { if (clear) return; for (const c of contours) if (c.length >= 3) this.push({ t: 'surface', outline: c, holes: [] }); }
}

/** One layer's features, as its Gerber file would draw them. */
export function layerFeatures(doc: PcbDocument, layer: LayerId, notes = new Set<string>()): Tagged[] {
  const s = new FeatureSink();
  drawLayer(s, doc, layer, { outlineOnMech1: false, notes, special: specialStrings(doc, layer) });
  return s.items;
}

/** Closed polygon area sign: > 0 counter-clockwise. */
export function signedArea(p: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const u = p[i]!, v = p[(i + 1) % p.length]!; a += u.x * v.y - v.x * u.y; }
  return a / 2;
}

/* ── polygons with holes as one outline (holes joined to it by hairline bridges, as KiCad keeps them) ── */

/**
 * An outline and its holes as one ring: each hole joined by a slit to the edge to its right. The
 * edges are looked up by strips across the shape: a ground pour has thousands of holes.
 */
export function fracture(outline: Vec2[], holes: Vec2[][]): Vec2[] {
  const hs = holes.filter((h) => h.length >= 3).map((h) => (signedArea(h) < 0 ? h : [...h].reverse()));
  const maxX = new Map(hs.map((h) => [h, h.reduce((m, p) => Math.max(m, p.x), -Infinity)]));
  hs.sort((a, b) => maxX.get(b)! - maxX.get(a)!);
  // The ring as a list of points, each naming the next: point i and the one after it are an edge
  const at: Vec2[] = signedArea(outline) >= 0 ? [...outline] : [...outline].reverse(), next = at.map((_, i) => (i + 1) % at.length);
  let y0 = Infinity, y1 = -Infinity;
  for (const p of at) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const count = Math.max(1, Math.min(4096, Math.ceil(hs.length / 2))), size = (y1 - y0) / count || 1;
  const strips: number[][] = Array.from({ length: count }, () => []);
  const strip = (y: number) => Math.max(0, Math.min(count - 1, Math.floor((y - y0) / size)));
  const enter = (i: number) => { const a = at[i]!.y, b = at[next[i]!]!.y; if (a === b) return; for (let k = strip(Math.min(a, b)), n = strip(Math.max(a, b)); k <= n; k++) strips[k]!.push(i); };
  for (let i = 0; i < next.length; i++) enter(i);
  for (const h of hs) {
    let j = 0;
    for (let i = 1; i < h.length; i++) if (h[i]!.x > h[j]!.x) j = i;
    const hv = h[j]!;
    let best = -1, bx = Infinity;
    for (const i of strips[strip(hv.y)]!) {
      const a = at[i]!, b = at[next[i]!]!;
      if ((a.y > hv.y) === (b.y > hv.y)) continue;
      const x = a.x + ((hv.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x >= hv.x && x < bx) { bx = x; best = i; }
    }
    if (best < 0) continue;
    // Out along the slit, round the hole and back: the edge cut there runs on from its first half
    const I = { x: bx, y: hv.y }, after = next[best]!, first = at.length;
    at.push(I, ...h.slice(j), ...h.slice(0, j), hv, I);
    for (let i = first; i < at.length; i++) next.push(i + 1 < at.length ? i + 1 : after);
    next[best] = first;
    for (let i = first; i < at.length; i++) enter(i);
  }
  const ring: Vec2[] = [];
  for (let i = 0, n = 0; at.length && n < at.length; i = next[i]!, n++) ring.push(at[i]!);
  return ring;
}

/** A region's outline with its holes joined to it: a keep-out round something isn't one over it. */
export const oneRing = (p: { outline: Vec2[]; holes: Vec2[][] }): Vec2[] => (p.holes.length ? fracture(p.outline, p.holes) : p.outline);
