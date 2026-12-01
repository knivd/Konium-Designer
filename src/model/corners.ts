/**
 * A corner cut: rounded to a radius (a fillet) or cut straight across (a chamfer), where two
 * straight sides meet. The corner of a polygon's outline, or the corner where two tracks or
 * lines end on one point. (Konium's own: the desktop software has no such command, and a rounded
 * corner there is drawn by hand as an arc.)
 *
 * A fillet's arc touches both sides: it starts and ends at the same distance from the corner,
 * radius / tan(half the corner's angle). A chamfer leaves each side at a distance of its own.
 * A cut that asks for more of a side than the side has is not made, and says how much would fit.
 */
import type { Vec2 } from '../core/geom';
import { NO_NET, type PcbPrim, type PcbTrack, type PolyVertex } from './pcb';

export type CornerStyle = 'fillet' | 'chamfer';
/** How a corner is cut: a fillet's radius, or a chamfer's distance along the first side and along the second. */
export interface CornerSpec { style: CornerStyle; radius: number; first: number; second: number }

export type CornerCut =
  /** Where the cut leaves the first side and the second, and a fillet's arc between them (degrees, counter-clockwise from start to end). */
  | { ok: true; t1: Vec2; t2: Vec2; arc?: { c: Vec2; r: number; start: number; end: number } }
  /** Not made: the sides run on in one line (or fold back), a side is an arc, a size is nothing, or a side is too short (most: the largest radius, or the two sides' lengths). */
  | { ok: false; why: 'straight' | 'arc' | 'size' | 'short'; most?: number; sides?: [number, number] };

const deg = (v: Vec2) => (((Math.atan2(v.y, v.x) * 180) / Math.PI) + 360) % 360;

/** The corner at p between the side that runs to a and the side that runs to b, cut as the spec says. */
export function cutCorner(a: Vec2, p: Vec2, b: Vec2, spec: CornerSpec): CornerCut {
  const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
  if (la < 1 || lb < 1) return { ok: false, why: 'straight' };
  const u1 = { x: (a.x - p.x) / la, y: (a.y - p.y) / la }, u2 = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
  const dot = Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)), cross = u1.x * u2.y - u1.y * u2.x;
  // (half a degree from one line: no corner to speak of)
  if (Math.abs(cross) < 0.0087) return { ok: false, why: 'straight' };
  const half = Math.acos(dot) / 2;
  const on = (u: Vec2, d: number): Vec2 => ({ x: Math.round(p.x + u.x * d), y: Math.round(p.y + u.y * d) });
  if (spec.style === 'chamfer') {
    if (!(spec.first > 0) || !(spec.second > 0)) return { ok: false, why: 'size' };
    if (spec.first > la + 0.5 || spec.second > lb + 0.5) return { ok: false, why: 'short', sides: [Math.floor(la), Math.floor(lb)] };
    return { ok: true, t1: on(u1, Math.min(spec.first, la)), t2: on(u2, Math.min(spec.second, lb)) };
  }
  const r = Math.round(spec.radius);
  if (!(r > 0)) return { ok: false, why: 'size' };
  const t = r / Math.tan(half);
  if (t > Math.min(la, lb) + 0.5) return { ok: false, why: 'short', most: Math.floor(Math.min(la, lb) * Math.tan(half) + 1e-6) };
  const bl = Math.hypot(u1.x + u2.x, u1.y + u2.y), d = r / Math.sin(half);
  const cx = p.x + ((u1.x + u2.x) / bl) * d, cy = p.y + ((u1.y + u2.y) / bl) * d;
  const e1 = Math.min(t, la), e2 = Math.min(t, lb);
  const a1 = deg({ x: p.x + u1.x * e1 - cx, y: p.y + u1.y * e1 - cy }), a2 = deg({ x: p.x + u2.x * e2 - cx, y: p.y + u2.y * e2 - cy });
  // The short way round from the first side to the second: counter-clockwise or not
  const ccw = (((a2 - a1) % 360) + 360) % 360 < 180;
  return { ok: true, t1: on(u1, e1), t2: on(u2, e2), arc: { c: { x: Math.round(cx), y: Math.round(cy) }, r, start: ccw ? a1 : a2, end: ccw ? a2 : a1 } };
}

const at = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;

/**
 * A polygon's vertices with corner k cut: the vertex gives way to two, joined by the fillet's arc
 * or by the chamfer's straight edge. `swap` gives the chamfer's first distance to the side that
 * runs on from the corner, not the one that runs up to it. A side that is itself an arc is left
 * as it is. Where the cut takes a whole side, the vertex at its far end is the cut's own.
 */
export function cornerVertices(vs: PolyVertex[], k: number, spec: CornerSpec, swap = false): { vertices: PolyVertex[]; cut: CornerCut } {
  const n = vs.length, prev = (k + n - 1) % n, next = (k + 1) % n;
  if (n < 3 || !vs[k]) return { vertices: vs, cut: { ok: false, why: 'straight' } };
  if (vs[prev]!.arc || vs[k]!.arc) return { vertices: vs, cut: { ok: false, why: 'arc' } };
  const cut = cutCorner(vs[prev]!.p, vs[k]!.p, vs[next]!.p, swap ? { ...spec, first: spec.second, second: spec.first } : spec);
  if (!cut.ok) return { vertices: vs, cut };
  const two: PolyVertex[] = [cut.arc ? { p: cut.t1, arc: { c: cut.arc.c, r: cut.arc.r, sa: cut.arc.start, ea: cut.arc.end } } : { p: cut.t1 }, { p: cut.t2 }];
  const out = [...vs.slice(0, k), ...two, ...vs.slice(k + 1)];
  // A plain vertex on the very point of the one after it is that one twice over
  const vertices = out.filter((v, i) => v.arc || !at(v.p, out[(i + 1) % out.length]!.p));
  return { vertices: vertices.length >= 3 ? vertices : vs, cut: vertices.length >= 3 ? cut : { ok: false, why: 'short' } };
}

/** A polygon's corner nearest a place, within a distance: its vertex, and which of its two sides the place is nearer (for a chamfer's first distance). */
export function polygonCornerAt(vs: PolyVertex[], where: Vec2, tol: number): { k: number; d: number; swap: boolean } | null {
  let best: { k: number; d: number; swap: boolean } | null = null;
  const n = vs.length;
  for (let k = 0; k < n; k++) {
    const p = vs[k]!.p, d = Math.hypot(p.x - where.x, p.y - where.y);
    if (d > tol || (best && d >= best.d) || vs[k]!.arc || vs[(k + n - 1) % n]!.arc) continue;
    const a = vs[(k + n - 1) % n]!.p, b = vs[(k + 1) % n]!.p;
    best = { k, d, swap: nearerSecond(a, p, b, where) };
  }
  return best;
}

/** Whether a place by the corner at p lies nearer the side to b than the side to a. */
function nearerSecond(a: Vec2, p: Vec2, b: Vec2, where: Vec2): boolean {
  const along = (q: Vec2) => { const l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return ((where.x - p.x) * (q.x - p.x) + (where.y - p.y) * (q.y - p.y)) / l; };
  return along(b) > along(a);
}

/** Two tracks that end on one point, and make a corner there. */
export interface TrackCorner { p: Vec2; t1: PcbTrack; end1: 'a' | 'b'; t2: PcbTrack; end2: 'a' | 'b'; d: number }

/**
 * The corner of two tracks nearest a place, within a distance: two free tracks or lines of one
 * layer that end on one point, with nothing else of theirs there. A point where three tracks
 * meet, or where a pad or a via sits, is no corner to cut: the cut would leave that one off.
 * The first track is the one the place is nearer.
 */
export function trackCornerAt(prims: readonly PcbPrim[], where: Vec2, tol: number, shown: (layer: number) => boolean = () => true): TrackCorner | null {
  const free = (t: PcbPrim): t is PcbTrack => t.kind === 'track' && !t.locked && t.component === NO_NET && t.polygon === NO_NET && shown(t.layer);
  const near = (q: Vec2) => Math.hypot(q.x - where.x, q.y - where.y);
  // The track ends within reach, nearest first
  const ends: { t: PcbTrack; end: 'a' | 'b'; d: number }[] = [];
  for (const t of prims) {
    if (!free(t)) continue;
    for (const end of ['a', 'b'] as const) { const d = near(t[end]); if (d <= tol) ends.push({ t, end, d }); }
  }
  ends.sort((x, y) => x.d - y.d);
  for (const e of ends) {
    const p = e.t[e.end];
    const here = (q: Vec2) => Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2;
    const others: { t: PcbTrack; end: 'a' | 'b' }[] = [];
    let blocked = false;
    for (const q of prims) {
      if (q === e.t) continue;
      if ((q.kind === 'pad' || q.kind === 'via') && here(q.at)) { blocked = true; break; }
      if (q.kind === 'arc' && q.layer === e.t.layer && q.component === NO_NET && Math.abs(Math.hypot(p.x - q.c.x, p.y - q.c.y) - q.r) < 2 && arcEndsOn(q, p)) { blocked = true; break; }
      if (q.kind !== 'track' || q.layer !== e.t.layer || q.component !== NO_NET || q.polygon !== NO_NET) continue;
      for (const end of ['a', 'b'] as const) if (here(q[end])) others.push({ t: q, end });
    }
    if (blocked || others.length !== 1 || others[0]!.t.locked || others[0]!.t.keepout !== e.t.keepout) continue;
    const o = others[0]!;
    // (the first track: the one the place is nearer, along its length)
    const far1 = e.t[e.end === 'a' ? 'b' : 'a'], far2 = o.t[o.end === 'a' ? 'b' : 'a'];
    const second = nearerSecond(far1, p, far2, where);
    return second ? { p, t1: o.t, end1: o.end, t2: e.t, end2: e.end, d: e.d } : { p, t1: e.t, end1: e.end, t2: o.t, end2: o.end, d: e.d };
  }
  return null;
}

function arcEndsOn(q: Extract<PcbPrim, { kind: 'arc' }>, p: Vec2): boolean {
  return [q.start, q.end].some((a) => { const r = (a * Math.PI) / 180; return Math.abs(q.c.x + q.r * Math.cos(r) - p.x) < 3 && Math.abs(q.c.y + q.r * Math.sin(r) - p.y) < 3; });
}

/** A track corner cut: where each of the two tracks now ends, and the arc or the straight piece that joins them. */
export function cutTrackCorner(c: TrackCorner, spec: CornerSpec): CornerCut {
  return cutCorner(c.t1[c.end1 === 'a' ? 'b' : 'a'], c.p, c.t2[c.end2 === 'a' ? 'b' : 'a'], spec);
}
