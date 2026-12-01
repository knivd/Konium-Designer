import type { Tool, ToolOverlay, ToolPointer } from '../../core/tools';
import { arcPoints, type Vec2 } from '../../core/geom';
import { formatCoord } from '../../core/units';
import { hexToRgb, settings } from '../../core/settings';
import { addPrimRecords, freshRecord, repour, replaceRecords, setPolygon } from '../../model/pcbEdit';
import { encodeArc, writeVertices } from '../../formats/altium/pcbdoc';
import { ARC, TRACK, put } from '../../formats/altium/pcbLayouts';
import { layerColour } from '../../model/layers';
import { cornerVertices, cutTrackCorner, polygonCornerAt, trackCornerAt, type CornerCut, type CornerSpec, type TrackCorner } from '../../model/corners';
import type { PcbEditor } from './PcbEditor';
import { tidyVertices } from './PcbGripTool';

/** The cut as it stands: the style and sizes last used; a size never set is 1 mm, or 50 mil on a board in mils. */
export function cornerSpec(units: 'mil' | 'mm'): CornerSpec {
  const unset = units === 'mm' ? 393_701 : 500_000;
  return { style: settings.pcbCornerStyle, radius: settings.pcbCornerRadius || unset, first: settings.pcbCornerFirst || unset, second: settings.pcbCornerSecond || settings.pcbCornerFirst || unset };
}

type Found = { polygon: number; k: number; swap: boolean } | { tracks: TrackCorner };

/**
 * Edit › Fillet Corners, Chamfer Corners (Konium's own): click a corner and it is rounded to the
 * radius, or cut straight across at the two distances. A corner is a vertex of a polygon's
 * outline between two straight edges, or the point where two tracks or lines of one layer end.
 * The corner under the pointer is shown as it would be cut before the click; Tab sets the style
 * and the sizes; the tool stays for the next corner until right-click or Esc. A chamfer's first
 * distance goes along the side the pointer is nearer.
 */
export class CornerTool implements Tool {
  readonly id = 'corner';
  readonly cursor = 'crosshair';
  private at: Vec2 | null = null;
  constructor(private ed: PcbEditor) {}

  private spec(): CornerSpec { return cornerSpec(this.ed.units()); }

  /** The corner under the pointer: a track corner before a polygon's, and of two the nearer. */
  private find(): Found | null {
    if (!this.at) return null;
    const ed = this.ed, tol = 10 / (ed.viewport?.cam.scale ?? 1);
    const t = trackCornerAt(ed.doc.prims, this.at, tol, (l) => ed.layerVisible(l));
    let best: { polygon: number; k: number; swap: boolean; d: number } | null = null;
    ed.doc.polygons.forEach((poly, i) => {
      if (!ed.layerVisible(poly.layer)) return;
      const c = polygonCornerAt(poly.vertices, this.at!, tol);
      if (c && (!best || c.d < best.d)) best = { polygon: i, ...c };
    });
    const b = best as { polygon: number; k: number; swap: boolean; d: number } | null;
    if (t && (!b || t.d <= b.d)) return { tracks: t };
    return b ? { polygon: b.polygon, k: b.k, swap: b.swap } : null;
  }

  private cutOf(f: Found): { cut: CornerCut; vertices?: ReturnType<typeof cornerVertices>['vertices'] } {
    if ('tracks' in f) return { cut: cutTrackCorner(f.tracks, this.spec()) };
    const r = cornerVertices(this.ed.doc.polygons[f.polygon]!.vertices, f.k, this.spec(), f.swap);
    return { cut: r.cut, vertices: r.vertices };
  }

  hint(): string {
    const u = this.ed.units(), s = this.spec(), len = (v: number) => formatCoord(v, u);
    const what = s.style === 'fillet' ? `Fillet Corners, radius ${len(s.radius)}` : `Chamfer Corners, ${len(s.first)}${s.second !== s.first ? ` and ${len(s.second)}` : ''}`;
    const f = this.find();
    const rest = 'Tab sets the style and the size, right-click or Esc ends';
    if (!f) return `${what}: click the corner of a polygon, or the corner where two tracks or lines meet. ${rest}`;
    const { cut } = this.cutOf(f);
    if (cut.ok) return `${what}: click to ${s.style === 'fillet' ? 'round' : 'cut'} this corner${s.style === 'chamfer' && s.second !== s.first ? ' (the first distance is along the side the pointer is nearer)' : ''}. ${rest}`;
    if (cut.why === 'short') return s.style === 'fillet'
      ? `${what}: this corner's sides are too short for it (the largest radius that fits is ${len(cut.most ?? 0)}). ${rest}`
      : `${what}: this corner's sides are ${len(cut.sides?.[0] ?? 0)} and ${len(cut.sides?.[1] ?? 0)} long, too short for it. ${rest}`;
    if (cut.why === 'arc') return `${what}: a corner beside an arc is left as it is. ${rest}`;
    return `${what}: no corner here to cut (the two sides run on in one line). ${rest}`;
  }

  pointerMove(p: ToolPointer): void { this.at = p.raw; }

  pointerDown(p: ToolPointer): void {
    if (p.button !== 0) return;
    this.at = p.raw;
    const f = this.find();
    if (!f) return;
    const ed = this.ed, doc = ed.doc, s = this.spec();
    const { cut, vertices } = this.cutOf(f);
    if (!cut.ok) { ed.invalidateOverlay(); return; }
    const label = s.style === 'fillet' ? 'Fillet corner' : 'Chamfer corner';
    if ('polygon' in f) {
      const poly = doc.polygons[f.polygon]!, tidy = tidyVertices(vertices!);
      if (tidy.length < 3) return;
      const bag = poly.bag.clone();
      writeVertices(bag, tidy);
      ed.undo.transact(label, (tx) => {
        tx.add(setPolygon(doc, f.polygon, bag));
        if (settings.pcbRepourAfterModification) tx.add(repour(doc, f.polygon));
      });
    } else {
      const c = f.tracks;
      const edits: Parameters<typeof replaceRecords>[1] = [];
      for (const [t, end, to] of [[c.t1, c.end1, cut.t1], [c.t2, c.end2, cut.t2]] as const) {
        const rec = doc.streams.get(t.src.storage)?.records[t.src.index];
        if (!rec) return;
        const sub = rec.subs[0]!.slice();
        if (end === 'a') { put(sub, TRACK.x1, to.x); put(sub, TRACK.y1, to.y); } else { put(sub, TRACK.x2, to.x); put(sub, TRACK.y2, to.y); }
        edits.push({ storage: t.src.storage, index: t.src.index, after: { tag: rec.tag, subs: [sub, ...rec.subs.slice(1)] } });
      }
      const width = Math.min(c.t1.width, c.t2.width);
      let piece: { storage: string; rec: NonNullable<ReturnType<typeof freshRecord>> };
      if (cut.arc) {
        const arc = cut.arc;
        const rec = freshRecord(doc, 'Arcs6', (tpl) => encodeArc({ layer: c.t1.layer, c: arc.c, r: arc.r, start: arc.start, end: arc.end, width, net: c.t1.net }, tpl));
        if (c.t1.keepout) put(rec.subs[0]!, ARC.flags2, 2);
        piece = { storage: 'Arcs6', rec };
      } else {
        // The chamfer's piece: the first track's own record between the two new ends (its layer, net, width and keep-out with it)
        const src = doc.streams.get(c.t1.src.storage)!.records[c.t1.src.index]!;
        const sub = src.subs[0]!.slice();
        put(sub, TRACK.x1, cut.t1.x); put(sub, TRACK.y1, cut.t1.y); put(sub, TRACK.x2, cut.t2.x); put(sub, TRACK.y2, cut.t2.y); put(sub, TRACK.width, width);
        piece = { storage: c.t1.src.storage, rec: { tag: src.tag, subs: [sub, ...src.subs.slice(1)] } };
      }
      ed.undo.transact(label, (tx) => { tx.add(replaceRecords(doc, edits)); tx.add(addPrimRecords(doc, [piece])); });
    }
    ed.invalidate();
  }

  cancel(): boolean { return false; }
  abort(): void { /* (nothing is held between clicks) */ }
  key(combo: string): boolean { if (combo === 'Escape') { this.ed.setTool(null); return true; } return false; }

  overlay(): ToolOverlay | null {
    const f = this.find();
    if (!f) return null;
    const { cut } = this.cutOf(f);
    if (!cut.ok) return null;
    const ed = this.ed, sel = hexToRgb(settings.selectionColour);
    const mid: Vec2[] = cut.arc ? (() => {
      let pts = arcPoints(cut.arc.c, cut.arc.r, cut.arc.r, cut.arc.start, cut.arc.end, 24);
      if (Math.hypot(pts[0]!.x - cut.t1.x, pts[0]!.y - cut.t1.y) > Math.hypot(pts[pts.length - 1]!.x - cut.t1.x, pts[pts.length - 1]!.y - cut.t1.y)) pts = pts.reverse();
      return pts;
    })() : [cut.t1, cut.t2];
    let far1: Vec2, far2: Vec2, width = 0, color = sel;
    if ('tracks' in f) {
      const c = f.tracks;
      far1 = c.t1[c.end1 === 'a' ? 'b' : 'a']; far2 = c.t2[c.end2 === 'a' ? 'b' : 'a'];
      width = Math.min(c.t1.width, c.t2.width); color = layerColour(c.t1.layer);
    } else {
      const vs = ed.doc.polygons[f.polygon]!.vertices, n = vs.length;
      far1 = vs[(f.k + n - 1) % n]!.p; far2 = vs[(f.k + 1) % n]!.p;
    }
    const path = [far1, ...mid, far2], segments: NonNullable<ToolOverlay['segments']> = [];
    for (let i = 0; i + 1 < path.length; i++) segments.push({ a: path[i]!, b: path[i + 1]!, width, color });
    // (over a track's own colour, the cut drawn once more as a thin line in the selection's)
    if (width) for (let i = 0; i + 1 < mid.length; i++) segments.push({ a: mid[i]!, b: mid[i + 1]!, width: 0, color: sel });
    return { segments };
  }
}
