/**
 * Editing handles of a selected board object that is neither a pour nor a track (those join on to
 * others: PcbGripTool): a fill's corners and the middles of its sides, turned with it; an arc's
 * ends and its radius; the vertices of a region and of an extruded 3D body, and the middles of
 * their edges, which add a vertex. Each comes back as a record with one handle moved.
 */
import type { Vec2 } from '../core/geom';
import type { PcbRawRecord } from '../formats/altium/framing';
import { ARC, FILL, put } from '../formats/altium/pcbLayouts';
import { placement } from '../formats/altium/pcbTransform';
import { readRegionParts, writeRegionParts, type RegionVertex } from '../formats/altium/regionRecord';
import type { PcbArc, PcbBody, PcbFill, PcbPrim, PcbRegion } from './pcb';
import { boxGrips, midAngle, moveBoxGrip } from './schGrips';

/** Index offset of an edge's middle (dragging it adds a vertex there), as PcbGripTool has it. */
export const EDGE = 10_000;
export type Shaped = PcbFill | PcbArc | PcbRegion | PcbBody;
export const isShaped = (p: PcbPrim | undefined): p is Shaped =>
  p?.kind === 'fill' || p?.kind === 'arc' || p?.kind === 'region' || (p?.kind === 'body' && p.modelType === 0);

const RAD = Math.PI / 180, ZERO = { x: 0, y: 0 };
const on = (c: Vec2, r: number, deg: number): Vec2 => ({ x: Math.round(c.x + r * Math.cos(deg * RAD)), y: Math.round(c.y + r * Math.sin(deg * RAD)) });
const middle = (p: PcbFill): Vec2 => ({ x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 });
const round = (p: Vec2): Vec2 => ({ x: Math.round(p.x), y: Math.round(p.y) });

const partsOf = (p: PcbRegion | PcbBody, rec: PcbRawRecord) => readRegionParts(p.src.storage, rec.subs[0]!);

/** The handles: where each is, its index, and whether it adds a vertex. */
export function shapeGrips(p: Shaped, rec: PcbRawRecord): { at: Vec2; index: number; hollow?: boolean }[] {
  if (p.kind === 'fill') { const turn = placement(middle(p), p.rotation, ZERO); return boxGrips(p.a, p.b).map((q, index) => ({ at: round(turn(q)), index })); }
  if (p.kind === 'arc') return [on(p.c, p.r, p.start), on(p.c, p.r, p.end), on(p.c, p.r, midAngle(p.start, p.end))].map((at, index) => ({ at, index }));
  const vs = partsOf(p, rec).verts;
  return [
    ...vs.map((v, index) => ({ at: round(v), index })),
    ...vs.flatMap((v, i) => { const n = vs[(i + 1) % vs.length]!; return v.arc ? [] : [{ at: round({ x: (v.x + n.x) / 2, y: (v.y + n.y) / 2 }), index: EDGE + i, hollow: true }]; }),
  ];
}

/** The record with handle k at `at`; null when nothing is left of the shape. */
export function moveShapeGrip(p: Shaped, rec: PcbRawRecord, k: number, at: Vec2): PcbRawRecord | null {
  const s = rec.subs[0]!.slice(), done = (first: Uint8Array): PcbRawRecord => ({ tag: rec.tag, subs: [first, ...rec.subs.slice(1)] });
  if (p.kind === 'fill') {
    // In the fill's own directions, about the middle it had; then its new middle put back where that is on the board
    const c = middle(p), local = placement(c, -p.rotation, ZERO)(at), m = moveBoxGrip(p.a, p.b, k, local, 1000);
    const mid = placement(c, p.rotation, ZERO)({ x: (m.x0 + m.x1) / 2, y: (m.y0 + m.y1) / 2 }), w = (m.x1 - m.x0) / 2, h = (m.y1 - m.y0) / 2;
    put(s, FILL.x1, Math.round(mid.x - w)); put(s, FILL.y1, Math.round(mid.y - h)); put(s, FILL.x2, Math.round(mid.x + w)); put(s, FILL.y2, Math.round(mid.y + h));
    return done(s);
  }
  if (p.kind === 'arc') {
    if (k === 2) put(s, ARC.radius, Math.max(1, Math.round(Math.hypot(at.x - p.c.x, at.y - p.c.y))));
    else put(s, k === 0 ? ARC.start : ARC.end, Math.round(((Math.atan2(at.y - p.c.y, at.x - p.c.x) / RAD + 360) % 360) * 1000) / 1000);
    return done(s);
  }
  const parts = partsOf(p, rec), n = parts.verts.length;
  const flat = (v: RegionVertex): RegionVertex => ({ x: v.x, y: v.y, ...(parts.shapeBased ? { rest: { cx: 0, cy: 0, r: 0, a1: 0, a2: 0 } } : {}) });
  if (k >= EDGE) parts.verts.splice(k - EDGE + 1, 0, flat(at));
  else {
    // (the edges either side of a moved vertex become straight, as a pour's do)
    parts.verts = parts.verts.map((v, i) => (i === k ? flat(at) : i === (k + n - 1) % n ? flat(v) : v));
  }
  // A vertex dropped on its neighbour is taken out
  const vs = parts.verts, kept = vs.filter((v, i) => { const q = vs[(i + 1) % vs.length]!; return v.x !== q.x || v.y !== q.y; });
  if (kept.length < 3) return null;
  parts.verts = kept;
  if (parts.shapeBased) delete parts.closing;
  return done(writeRegionParts(parts));
}
