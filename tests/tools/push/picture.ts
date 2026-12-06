/**
 * A board's copper drawn as an SVG picture, for the routing situations kept as tests
 * (tests/tools/push/situations.ts) and for looking at a board while working on the router.
 * Drawn from the same shapes the rule check measures, so the picture shows what is checked.
 */
import type { BBox, Vec2 } from '../../../src/core/geom';
import { copperShapes, type Geom } from '../../../src/model/drc';
import { L, type LayerId } from '../../../src/model/layers';
import type { PcbDocument } from '../../../src/model/pcb';

export interface Mark { at: Vec2; r?: number; colour?: string; label?: string }
export interface PictureOptions {
  /** The part of the board drawn (the whole outline when left out). */
  window?: BBox;
  /** Pixels across. */
  width?: number;
  /** Layers drawn, the last on top (Bottom then Top when left out). */
  layers?: LayerId[];
  /** Copper drawn in a colour of its own: by the index of its primitive. */
  tint?: (prim: number) => string | undefined;
  /** Lines drawn over the copper (the way the cursor went). */
  paths?: { pts: Vec2[]; colour?: string; width?: number; dashed?: boolean }[];
  marks?: Mark[];
  title?: string;
}

const COLOUR: Record<number, string> = { [L.TOP]: '#c8382e', [L.BOTTOM]: '#2f5fd0', [L.MULTI]: '#8a8f98' };
const colourOf = (l: LayerId) => COLOUR[l] ?? '#b08a2e';

/** The bounding box of a board's outline (or of its copper when it has none). */
export function boardBox(doc: PcbDocument): BBox {
  const pts = doc.board.outline?.length ? doc.board.outline : copperShapes(doc).flatMap((s) => [{ x: s.minX, y: s.minY }, { x: s.maxX, y: s.maxY }]);
  return { minX: Math.min(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxX: Math.max(...pts.map((p) => p.x)), maxY: Math.max(...pts.map((p) => p.y)) };
}

export function boardSvg(doc: PcbDocument, o: PictureOptions = {}): string {
  const win = o.window ?? boardBox(doc), W = o.width ?? 900;
  const k = W / (win.maxX - win.minX), H = Math.round((win.maxY - win.minY) * k);
  const n = (v: number) => Math.round(v * 100) / 100;
  const X = (x: number) => n((x - win.minX) * k), Y = (y: number) => n((win.maxY - y) * k);
  const layers = o.layers ?? [L.BOTTOM, L.TOP];
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="sans-serif" font-size="11">`);
  out.push(`<rect width="${W}" height="${H}" fill="#101418"/>`);
  if (doc.board.outline?.length) out.push(`<polygon points="${doc.board.outline.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')}" fill="#161c22" stroke="#4a5562" stroke-width="1"/>`);
  const draw = (g: Geom, fill: string, opacity: number): string => {
    if (g.t === 'circle') return `<circle cx="${X(g.c.x)}" cy="${Y(g.c.y)}" r="${n(Math.max(g.r * k, 0.5))}" fill="${fill}" fill-opacity="${opacity}"/>`;
    if (g.t === 'seg') return `<line x1="${X(g.a.x)}" y1="${Y(g.a.y)}" x2="${X(g.b.x)}" y2="${Y(g.b.y)}" stroke="${fill}" stroke-opacity="${opacity}" stroke-width="${n(Math.max(2 * g.r * k, 0.6))}" stroke-linecap="round"/>`;
    const ring = (pts: Vec2[]) => `M${pts.map((p) => `${X(p.x)} ${Y(p.y)}`).join('L')}Z`;
    return `<path d="${[g.pts, ...g.holes].map(ring).join('')}" fill="${fill}" fill-opacity="${opacity}" fill-rule="evenodd"/>`;
  };
  const shapes = copperShapes(doc).filter((s) => !s.role && s.maxX >= win.minX && s.minX <= win.maxX && s.maxY >= win.minY && s.minY <= win.maxY);
  for (const layer of layers) {
    for (const s of shapes) {
      if (s.layer !== layer) continue;
      const p = doc.prims[s.prim];
      const through = p && (p.kind === 'via' || (p.kind === 'pad' && p.layer === L.MULTI));
      out.push(draw(s.g, o.tint?.(s.prim) ?? (through ? COLOUR[L.MULTI]! : colourOf(layer)), layer === layers.at(-1) ? 0.95 : 0.7));
    }
  }
  for (const p of o.paths ?? []) out.push(`<polyline points="${p.pts.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}" fill="none" stroke="${p.colour ?? '#ffe066'}" stroke-width="${p.width ?? 1.2}"${p.dashed ? ' stroke-dasharray="5 4"' : ''}/>`);
  for (const m of o.marks ?? []) {
    out.push(`<circle cx="${X(m.at.x)}" cy="${Y(m.at.y)}" r="${n(Math.max((m.r ?? 0) * k, 4))}" fill="none" stroke="${m.colour ?? '#ffe066'}" stroke-width="1.5"/>`);
    if (m.label) out.push(`<text x="${X(m.at.x) + 7}" y="${Y(m.at.y) - 7}" fill="${m.colour ?? '#ffe066'}">${m.label.replace(/[<&]/g, '')}</text>`);
  }
  if (o.title) out.push(`<text x="8" y="16" fill="#d7dde4" font-size="13">${o.title.replace(/[<&]/g, '')}</text>`);
  out.push('</svg>');
  return out.join('\n');
}
