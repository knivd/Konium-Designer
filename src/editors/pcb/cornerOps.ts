/**
 * Corners on the board, found and cut: what the corner tool, the right-click entries and the
 * commands on a selection share (model/corners.ts has the geometry).
 *
 * A corner is one of three things: a vertex of a polygon's outline between two straight edges;
 * a vertex of the board's own shape (Design › Board Shape), the same way; or the point where two
 * free tracks, lines or arcs of one layer end.
 */
import type { Vec2 } from '../../core/geom';
import { settings } from '../../core/settings';
import type { Change } from '../../core/undo';
import { addPrimRecords, freshRecord, repour, replaceRecords, setPolygon } from '../../model/pcbEdit';
import { setBoardShape } from '../../model/pcbBoard';
import { encodeArc, encodeTrack, writeVertices } from '../../formats/altium/pcbdoc';
import { ARC, TRACK, put } from '../../formats/altium/pcbLayouts';
import type { PcbRawRecord } from '../../formats/altium/framing';
import type { PolyVertex } from '../../model/pcb';
import { allCornerVertices, copperCornerAt, cornerVertices, cutCopperCorner, polygonCornerAt, type CopperCorner, type CornerCut, type CornerSide, type CornerSpec } from '../../model/corners';
import type { PcbEditor } from './PcbEditor';
import { tidyVertices } from './PcbGripTool';

/** The cut as it stands: the style and sizes last used; a size never set is 1 mm, or 50 mil on a board in mils. */
export function cornerSpec(units: 'mil' | 'mm'): CornerSpec {
  const unset = units === 'mm' ? 393_701 : 500_000;
  return { style: settings.pcbCornerStyle, radius: settings.pcbCornerRadius || unset, first: settings.pcbCornerFirst || unset, second: settings.pcbCornerSecond || settings.pcbCornerFirst || unset };
}

export type FoundCorner = { polygon: number; k: number; swap: boolean } | { board: true; k: number; swap: boolean } | { copper: CopperCorner };

/** The corner at a place, within a distance: a corner of tracks before a polygon's or the board's, and of those the nearer. */
export function findCorner(ed: PcbEditor, where: Vec2, tol: number, locked = false): FoundCorner | null {
  const t = copperCornerAt(ed.doc.prims, where, tol, (l) => ed.layerVisible(l), locked);
  let best: { f: FoundCorner; d: number } | null = null;
  ed.doc.polygons.forEach((poly, i) => {
    if (!ed.layerVisible(poly.layer)) return;
    const c = polygonCornerAt(poly.vertices, where, tol);
    if (c && (!best || c.d < best.d)) best = { f: { polygon: i, k: c.k, swap: c.swap }, d: c.d };
  });
  const board = ed.doc.board.vertices.length >= 3 ? polygonCornerAt(ed.doc.board.vertices, where, tol) : null;
  const b = best as { f: FoundCorner; d: number } | null;
  if (t && (!b || t.d <= b.d) && (!board || t.d <= board.d)) return { copper: t };
  if (board && (!b || board.d < b.d)) return { board: true, k: board.k, swap: board.swap };
  return b ? b.f : null;
}

/** The corner of tracks at a place that is left alone because one of its tracks is locked (nothing that can be cut is nearer). */
export function lockedCornerAt(ed: PcbEditor, where: Vec2, tol: number): { copper: CopperCorner } | null {
  if (findCorner(ed, where, tol)) return null;
  const f = findCorner(ed, where, tol, true);
  return f && 'copper' in f && f.copper.locked ? f : null;
}

/** The corner as it would be cut (a polygon's or the board's: with the outline's new vertices). */
export function cutOf(ed: PcbEditor, f: FoundCorner, spec: CornerSpec): { cut: CornerCut; vertices?: PolyVertex[] } {
  if ('copper' in f) return { cut: cutCopperCorner(f.copper, spec) };
  const r = cornerVertices('board' in f ? ed.doc.board.vertices : ed.doc.polygons[f.polygon]!.vertices, f.k, spec, f.swap);
  return { cut: r.cut, vertices: r.vertices };
}

const angle = (c: Vec2, p: Vec2) => (((Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI) + 360) % 360;

/** The changes that cut a corner of tracks, lines and arcs: each side ended where the cut leaves it, and the piece between. */
function copperChanges(ed: PcbEditor, c: CopperCorner, cut: Extract<CornerCut, { ok: true }>): Change[] | null {
  const doc = ed.doc;
  const edits: Parameters<typeof replaceRecords>[1] = [];
  const recOf = (s: CornerSide): { rec: PcbRawRecord; storage: string; index: number } | null => {
    const src = s.kind === 'track' ? s.t.src : s.arc.src, rec = doc.streams.get(src.storage)?.records[src.index];
    return rec ? { rec, storage: src.storage, index: src.index } : null;
  };
  for (const [s, to] of [[c.s1, cut.t1], [c.s2, cut.t2]] as const) {
    const r = recOf(s);
    if (!r) return null;
    const sub = r.rec.subs[0]!.slice();
    if (s.kind === 'track') { if (s.end === 'a') { put(sub, TRACK.x1, to.x); put(sub, TRACK.y1, to.y); } else { put(sub, TRACK.x2, to.x); put(sub, TRACK.y2, to.y); } }
    // (an arc keeps its centre and radius: the end that was on the corner is turned to where the cut touches it)
    else put(sub, s.end === 'start' ? ARC.start : ARC.end, angle(s.arc.c, to));
    edits.push({ storage: r.storage, index: r.index, after: { tag: r.rec.tag, subs: [sub, ...r.rec.subs.slice(1)] } });
  }
  const of = (s: CornerSide) => (s.kind === 'track' ? s.t : s.arc);
  const first = of(c.s1), width = Math.min(first.width, of(c.s2).width);
  let piece: { storage: string; rec: PcbRawRecord };
  if (cut.arc) {
    const arc = cut.arc;
    const rec = freshRecord(doc, 'Arcs6', (tpl) => encodeArc({ layer: first.layer, c: arc.c, r: arc.r, start: arc.start, end: arc.end, width, net: first.net }, tpl));
    if (first.keepout) put(rec.subs[0]!, ARC.flags2, 2);
    piece = { storage: 'Arcs6', rec };
  } else {
    const track = c.s1.kind === 'track' ? c.s1.t : c.s2.kind === 'track' ? c.s2.t : null;
    if (track) {
      // The chamfer's piece: a track's own record between the two new ends (its layer, net and keep-out with it)
      const src = doc.streams.get(track.src.storage)!.records[track.src.index]!;
      const sub = src.subs[0]!.slice();
      put(sub, TRACK.x1, cut.t1.x); put(sub, TRACK.y1, cut.t1.y); put(sub, TRACK.x2, cut.t2.x); put(sub, TRACK.y2, cut.t2.y); put(sub, TRACK.width, width);
      piece = { storage: track.src.storage, rec: { tag: src.tag, subs: [sub, ...src.subs.slice(1)] } };
    } else {
      // (between two arcs: a track made new)
      piece = { storage: 'Tracks6', rec: freshRecord(doc, 'Tracks6', (tpl) => encodeTrack({ layer: first.layer, a: cut.t1, b: cut.t2, width, net: first.net, keepout: first.keepout }, tpl)) };
    }
  }
  return [replaceRecords(doc, edits), addPrimRecords(doc, [piece])];
}

/** The changes that cut a corner (null: it cannot be cut as the spec says). */
function changesFor(ed: PcbEditor, f: FoundCorner, spec: CornerSpec): Change[] | null {
  const doc = ed.doc, { cut, vertices } = cutOf(ed, f, spec);
  if (!cut.ok) return null;
  if ('copper' in f) return copperChanges(ed, f.copper, cut);
  const tidy = tidyVertices(vertices!);
  if (tidy.length < 3) return null;
  if ('board' in f) return [setBoardShape(doc, tidy)];
  const bag = doc.polygons[f.polygon]!.bag.clone();
  writeVertices(bag, tidy);
  return [setPolygon(doc, f.polygon, bag), ...(settings.pcbRepourAfterModification ? [repour(doc, f.polygon)] : [])];
}

/** Cut one corner as one step of undo. False: it cannot be cut as the spec says. */
export function cutFound(ed: PcbEditor, f: FoundCorner, spec: CornerSpec): boolean {
  const changes = changesFor(ed, f, spec);
  if (!changes) return false;
  ed.undo.transact(spec.style === 'fillet' ? 'Fillet corner' : 'Chamfer corner', (tx) => { for (const c of changes) tx.add(c); });
  ed.invalidate();
  return true;
}

export interface AllCorners { cut: number; left: number; objects: number; /** Corners of tracks left as they are because a track there is locked. */ locked: number }

/**
 * Every corner of an outline at once (a polygon's, or the board's shape), as one step of undo.
 * A corner whose sides are too short is left as it is and counted.
 */
export function cutOutline(ed: PcbEditor, which: { polygon: number } | { board: true }, spec: CornerSpec): AllCorners {
  const doc = ed.doc, r = allCornerVertices('board' in which ? doc.board.vertices : doc.polygons[which.polygon]!.vertices, spec);
  if (!r.cut) return { cut: 0, left: r.left, objects: 0, locked: 0 };
  const tidy = tidyVertices(r.vertices);
  ed.undo.transact(spec.style === 'fillet' ? 'Fillet corners' : 'Chamfer corners', (tx) => {
    if ('board' in which) { tx.add(setBoardShape(doc, tidy)); return; }
    const bag = doc.polygons[which.polygon]!.bag.clone();
    writeVertices(bag, tidy);
    tx.add(setPolygon(doc, which.polygon, bag));
    if (settings.pcbRepourAfterModification) tx.add(repour(doc, which.polygon));
  });
  ed.invalidate();
  return { cut: r.cut, left: r.left, objects: 1, locked: 0 };
}

/** The corners of the selected tracks, lines and arcs, by their points: those that can be cut, and those with a locked track. */
function selectedCorners(ed: PcbEditor): { free: Vec2[]; locked: Vec2[] } {
  const doc = ed.doc, picked = new Set(ed.moveSet().prims.filter((q) => q.kind === 'track' || q.kind === 'arc'));
  const free: Vec2[] = [], locked: Vec2[] = [];
  const seen = (p: Vec2) => [...free, ...locked].some((o) => Math.abs(o.x - p.x) < 4 && Math.abs(o.y - p.y) < 4);
  for (const q of picked) {
    const ends: Vec2[] = q.kind === 'track' ? [q.a, q.b]
      : q.kind === 'arc' ? [q.start, q.end].map((a) => ({ x: q.c.x + q.r * Math.cos((a * Math.PI) / 180), y: q.c.y + q.r * Math.sin((a * Math.PI) / 180) })) : [];
    for (const p of ends) {
      if (seen(p)) continue;
      const c = copperCornerAt(doc.prims, p, 3, undefined, true);
      // (a corner of the selection: both of its sides are selected)
      if (c && [c.s1, c.s2].every((s) => picked.has(s.kind === 'track' ? s.t : s.arc))) (c.locked ? locked : free).push(c.p);
    }
  }
  return { free, locked };
}
/** How many corners of the selection have a locked track: Fillet and Chamfer Selected Corners leave them unless told otherwise. */
export const lockedSelectedCorners = (ed: PcbEditor): number => selectedCorners(ed).locked.length;

/**
 * Every corner of what is selected, as one step of undo: each selected polygon's corners, and
 * each corner where two of the selected tracks, lines and arcs meet. A corner with a locked track
 * is left and counted, unless `locked` says to cut those too.
 */
export function cutSelected(ed: PcbEditor, spec: CornerSpec, locked = false): AllCorners {
  const doc = ed.doc, set = ed.moveSet();
  const out: AllCorners = { cut: 0, left: 0, objects: 0, locked: 0 };
  // The corners of the selected tracks and arcs, by their points (the objects are made anew by every cut)
  const found = selectedCorners(ed);
  const points = locked ? [...found.free, ...found.locked] : found.free;
  if (!locked) out.locked = found.locked.length;
  if (!set.polygons.length && !points.length) return out;
  ed.undo.transact(spec.style === 'fillet' ? 'Fillet corners' : 'Chamfer corners', (tx) => {
    for (const pi of set.polygons) {
      const poly = doc.polygons[pi];
      if (!poly) continue;
      const r = allCornerVertices(poly.vertices, spec);
      out.left += r.left;
      if (!r.cut) continue;
      const bag = poly.bag.clone();
      writeVertices(bag, tidyVertices(r.vertices));
      tx.add(setPolygon(doc, pi, bag));
      if (settings.pcbRepourAfterModification) tx.add(repour(doc, pi));
      out.cut += r.cut; out.objects++;
    }
    for (const p of points) {
      const c = copperCornerAt(doc.prims, p, 3, undefined, locked);
      const cut = c ? cutCopperCorner(c, spec) : null;
      const changes = c && cut?.ok ? copperChanges(ed, c, cut) : null;
      if (!changes) { if (!cut || cut.ok || cut.why !== 'straight') out.left++; continue; }
      for (const ch of changes) tx.add(ch);
      out.cut++;
    }
  });
  if (points.length) out.objects++;
  ed.invalidate();
  return out;
}
