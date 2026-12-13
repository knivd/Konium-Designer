/**
 * A corner cut: rounded to a radius (a fillet) or cut straight across (a chamfer), where two
 * sides meet. The corner of a polygon's outline or of the board's shape, or the corner where two
 * tracks, lines or arcs end on one point. (A command of Konium's own.)
 *
 * A fillet's arc touches both sides: it starts and ends at the same distance from the corner,
 * radius / tan(half the corner's angle). A chamfer leaves each side at a distance of its own.
 * A cut that asks for more of a side than the side has is not made, and says how much would fit.
 */
import type { Vec2 } from '../core/geom';
import { NO_NET, type PcbArc, type PcbPrim, type PcbTrack, type PolyVertex } from './pcb';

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

/* ─── Corners with an arc for a side ─────────────────────────────────────────────────── */

/**
 * One side of a corner as it leaves the corner: straight to a far end, or an arc about a centre
 * (turning counter-clockwise or clockwise as it leaves, with so many degrees of it there are).
 */
export type SideGeom = { far: Vec2 } | { c: Vec2; r: number; ccw: boolean; sweep: number };

const RAD = Math.PI / 180;
const isArc = (g: SideGeom): g is Extract<SideGeom, { c: Vec2 }> => 'c' in g;
/** The way a side leaves the corner (a unit vector), and how much of it there is. */
function leaving(p: Vec2, g: SideGeom): { u: Vec2; len: number } {
  if (!isArc(g)) { const l = Math.hypot(g.far.x - p.x, g.far.y - p.y); return { u: l ? { x: (g.far.x - p.x) / l, y: (g.far.y - p.y) / l } : { x: 0, y: 0 }, len: l }; }
  const rx = (p.x - g.c.x) / g.r, ry = (p.y - g.c.y) / g.r;
  return { u: g.ccw ? { x: -ry, y: rx } : { x: ry, y: -rx }, len: g.sweep * RAD * g.r };
}
/** The point a distance along a side from the corner. */
function along(p: Vec2, g: SideGeom, u: Vec2, d: number): Vec2 {
  if (!isArc(g)) return { x: p.x + u.x * d, y: p.y + u.y * d };
  const a = Math.atan2(p.y - g.c.y, p.x - g.c.x) + (g.ccw ? 1 : -1) * (d / g.r);
  return { x: g.c.x + g.r * Math.cos(a), y: g.c.y + g.r * Math.sin(a) };
}
/** How far along a side a point of it is from the corner (an arc's: by its angle, the way the arc leaves). */
function travelled(p: Vec2, g: SideGeom, u: Vec2, t: Vec2): number {
  if (!isArc(g)) return (t.x - p.x) * u.x + (t.y - p.y) * u.y;
  const a0 = Math.atan2(p.y - g.c.y, p.x - g.c.x), a1 = Math.atan2(t.y - g.c.y, t.x - g.c.x);
  let d = (g.ccw ? a1 - a0 : a0 - a1) % (2 * Math.PI);
  if (d < -1e-9) d += 2 * Math.PI;
  // (a hair behind the corner reads as nearly a whole turn: it is nought)
  if (d > 2 * Math.PI - 1e-6) d = 0;
  return d * g.r;
}

/**
 * A corner between two sides of which one or both are arcs, cut as the spec says. A fillet's arc
 * touches both: its centre is a radius away from each, inside the corner (on an arc's inner side
 * when the corner opens towards that arc's centre, on its outer side otherwise). A chamfer's
 * distances are measured along each side, an arc's along the arc. Two straight sides go to
 * `cutCorner`.
 */
export function cutSides(p: Vec2, a: SideGeom, b: SideGeom, spec: CornerSpec): CornerCut {
  if (!isArc(a) && !isArc(b)) return cutCorner(a.far, p, b.far, spec);
  const A = leaving(p, a), B = leaving(p, b);
  if (A.len < 1 || B.len < 1) return { ok: false, why: 'straight' };
  const cross = A.u.x * B.u.y - A.u.y * B.u.x;
  if (Math.abs(cross) < 0.0087) return { ok: false, why: 'straight' };
  const round = (v: Vec2): Vec2 => ({ x: Math.round(v.x), y: Math.round(v.y) });
  if (spec.style === 'chamfer') {
    if (!(spec.first > 0) || !(spec.second > 0)) return { ok: false, why: 'size' };
    if (spec.first > A.len + 0.5 || spec.second > B.len + 0.5) return { ok: false, why: 'short', sides: [Math.floor(A.len), Math.floor(B.len)] };
    return { ok: true, t1: round(along(p, a, A.u, Math.min(spec.first, A.len))), t2: round(along(p, b, B.u, Math.min(spec.second, B.len))) };
  }
  const fit = (r: number): { t1: Vec2; t2: Vec2; o: Vec2 } | null => {
    // Each side's inner normal: towards the other side
    const nA = cross > 0 ? { x: -A.u.y, y: A.u.x } : { x: A.u.y, y: -A.u.x }, nB = cross > 0 ? { x: B.u.y, y: -B.u.x } : { x: -B.u.y, y: B.u.x };
    // Where the fillet's centre may be for a side: a line beside a straight side, a circle about an arc's centre
    const locus = (g: SideGeom, u: Vec2, n: Vec2): { q: Vec2; u: Vec2 } | { c: Vec2; r: number } | null => {
      if (!isArc(g)) return { q: { x: p.x + n.x * r, y: p.y + n.y * r }, u };
      const inside = n.x * (g.c.x - p.x) + n.y * (g.c.y - p.y) > 0;
      const rr = inside ? g.r - r : g.r + r;
      return rr > 0 ? { c: g.c, r: rr } : null;
    };
    const la = locus(a, A.u, nA), lb = locus(b, B.u, nB);
    if (!la || !lb) return null;
    const cands: Vec2[] = [];
    const lineCircle = (l: { q: Vec2; u: Vec2 }, c: { c: Vec2; r: number }) => {
      const dx = l.q.x - c.c.x, dy = l.q.y - c.c.y, bq = l.u.x * dx + l.u.y * dy, disc = bq * bq - (dx * dx + dy * dy - c.r * c.r);
      if (disc < 0) return;
      for (const s of [-bq - Math.sqrt(disc), -bq + Math.sqrt(disc)]) cands.push({ x: l.q.x + l.u.x * s, y: l.q.y + l.u.y * s });
    };
    if ('q' in la && 'c' in lb) lineCircle(la, lb);
    else if ('c' in la && 'q' in lb) lineCircle(lb, la);
    else if ('c' in la && 'c' in lb) {
      const dx = lb.c.x - la.c.x, dy = lb.c.y - la.c.y, d = Math.hypot(dx, dy);
      if (d < 1e-9 || d > la.r + lb.r || d < Math.abs(la.r - lb.r)) return null;
      const x = (d * d + la.r * la.r - lb.r * lb.r) / (2 * d), h = Math.sqrt(Math.max(0, la.r * la.r - x * x));
      const mx = la.c.x + (dx / d) * x, my = la.c.y + (dy / d) * x;
      cands.push({ x: mx - (dy / d) * h, y: my + (dx / d) * h }, { x: mx + (dy / d) * h, y: my - (dx / d) * h });
    }
    // The centre that touches both sides ahead of the corner, the nearest such
    let best: { t1: Vec2; t2: Vec2; o: Vec2; d: number } | null = null;
    const foot = (g: SideGeom, n: Vec2, o: Vec2): Vec2 => {
      if (!isArc(g)) return { x: o.x - n.x * r, y: o.y - n.y * r };
      const l = Math.hypot(o.x - g.c.x, o.y - g.c.y) || 1;
      return { x: g.c.x + ((o.x - g.c.x) / l) * g.r, y: g.c.y + ((o.y - g.c.y) / l) * g.r };
    };
    for (const o of cands) {
      const t1 = foot(a, nA, o), t2 = foot(b, nB, o);
      const s1 = travelled(p, a, A.u, t1), s2 = travelled(p, b, B.u, t2);
      if (s1 < -0.5 || s2 < -0.5 || s1 > A.len + 0.5 || s2 > B.len + 0.5) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (!best || d < best.d) best = { t1, t2, o, d };
    }
    return best;
  };
  const r = Math.round(spec.radius);
  if (!(r > 0)) return { ok: false, why: 'size' };
  const f = fit(r);
  if (!f) {
    // The largest radius that does fit, to say (halving between one that fits and one that does not)
    let lo = 0, hi = r;
    for (let i = 0; i < 40 && hi - lo > 1; i++) { const m = (lo + hi) / 2; if (fit(m)) lo = m; else hi = m; }
    return { ok: false, why: 'short', most: Math.floor(lo) };
  }
  const a1 = deg({ x: f.t1.x - f.o.x, y: f.t1.y - f.o.y }), a2 = deg({ x: f.t2.x - f.o.x, y: f.t2.y - f.o.y });
  const ccw = (((a2 - a1) % 360) + 360) % 360 < 180;
  return { ok: true, t1: round(f.t1), t2: round(f.t2), arc: { c: round(f.o), r, start: ccw ? a1 : a2, end: ccw ? a2 : a1 } };
}

/** One side of a corner of copper or lines on the board: a track by one of its ends, or an arc by one of its. */
export type CornerSide = { kind: 'track'; t: PcbTrack; end: 'a' | 'b' } | { kind: 'arc'; arc: PcbArc; end: 'start' | 'end' };
/** Two tracks, lines or arcs that end on one point and make a corner there. */
export interface CopperCorner { p: Vec2; s1: CornerSide; s2: CornerSide; d: number; /** One of its sides is locked (given only when asked for with `locked`). */ locked?: boolean }

const arcPoint = (q: PcbArc, end: 'start' | 'end'): Vec2 => { const a = q[end] * RAD; return { x: q.c.x + q.r * Math.cos(a), y: q.c.y + q.r * Math.sin(a) }; };
const arcSweep = (q: PcbArc): number => ((((q.end - q.start) % 360) + 360) % 360) || 360;

/** A side as geometry, leaving the corner. */
export function sideGeom(s: CornerSide): SideGeom {
  if (s.kind === 'track') return { far: s.t[s.end === 'a' ? 'b' : 'a'] };
  // (an arc runs counter-clockwise from its start to its end: from its start it leaves that way, from its end the other)
  return { c: s.arc.c, r: s.arc.r, ccw: s.end === 'start', sweep: arcSweep(s.arc) };
}

/**
 * The corner of tracks, lines and arcs nearest a place, within a distance: two free ones of one
 * layer that end on one point, with nothing else of theirs there and no pad or via on it. Two
 * tracks, a track and an arc, or two arcs. The first side is the one the place is nearer.
 */
export function copperCornerAt(prims: readonly PcbPrim[], where: Vec2, tol: number, shown: (layer: number) => boolean = () => true, locked = false): CopperCorner | null {
  const freeT = (t: PcbPrim): t is PcbTrack => t.kind === 'track' && t.component === NO_NET && t.polygon === NO_NET;
  const freeA = (t: PcbPrim): t is PcbArc => t.kind === 'arc' && t.component === NO_NET && t.polygon === NO_NET && arcSweep(t) < 360;
  const ends: { s: CornerSide; p: Vec2; d: number }[] = [];
  for (const t of prims) {
    if (freeT(t) && shown(t.layer)) for (const end of ['a', 'b'] as const) { const d = Math.hypot(t[end].x - where.x, t[end].y - where.y); if (d <= tol) ends.push({ s: { kind: 'track', t, end }, p: t[end], d }); }
    else if (freeA(t) && shown(t.layer)) for (const end of ['start', 'end'] as const) { const q = arcPoint(t, end), d = Math.hypot(q.x - where.x, q.y - where.y); if (d <= tol) ends.push({ s: { kind: 'arc', arc: t, end }, p: q, d }); }
  }
  ends.sort((x, y) => x.d - y.d);
  const prim = (s: CornerSide): PcbTrack | PcbArc => (s.kind === 'track' ? s.t : s.arc);
  for (const e of ends) {
    const me = prim(e.s), p = e.s.kind === 'track' ? e.p : { x: Math.round(e.p.x), y: Math.round(e.p.y) };
    // (an arc's end is worked out from its angle: within three units is on the point)
    const here = (q: Vec2) => Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 3;
    const others: CornerSide[] = [];
    let blocked = false;
    for (const q of prims) {
      if (q === me) {
        // (a track or arc whose other end is on the same point is no corner)
        continue;
      }
      if ((q.kind === 'pad' || q.kind === 'via') && here(q.at)) { blocked = true; break; }
      if (freeT(q) && q.layer === me.layer) { for (const end of ['a', 'b'] as const) if (here(q[end])) others.push({ kind: 'track', t: q, end }); }
      else if (freeA(q) && q.layer === me.layer) for (const end of ['start', 'end'] as const) if (here(arcPoint(q, end))) others.push({ kind: 'arc', arc: q, end });
    }
    if (blocked || others.length !== 1) continue;
    const o = others[0]!, other = prim(o);
    // (a locked side: no corner to cut, unless the caller takes locked ones too)
    const isLocked = me.locked || other.locked;
    if ((isLocked && !locked) || other.keepout !== me.keepout) continue;
    // The corner's point: a track's own end where there is one (exact), else the arc's
    const corner = e.s.kind === 'track' ? e.s.t[e.s.end] : o.kind === 'track' ? o.t[o.end] : p;
    // (the first side: the one the place is nearer, by the way each leaves the corner)
    const u1 = leaving(corner, sideGeom(e.s)).u, u2 = leaving(corner, sideGeom(o)).u;
    const second = (where.x - corner.x) * u2.x + (where.y - corner.y) * u2.y > (where.x - corner.x) * u1.x + (where.y - corner.y) * u1.y;
    return { ...(second ? { p: corner, s1: o, s2: e.s, d: e.d } : { p: corner, s1: e.s, s2: o, d: e.d }), ...(isLocked ? { locked: true } : {}) };
  }
  return null;
}

/** A corner of tracks, lines and arcs cut: where each side now ends, and the arc or the straight piece that joins them. */
export function cutCopperCorner(c: CopperCorner, spec: CornerSpec): CornerCut {
  return cutSides(c.p, sideGeom(c.s1), sideGeom(c.s2), spec);
}

/**
 * Every corner of an outline cut at once: each plain vertex between two straight edges, in turn.
 * A corner whose sides are too short for the cut (often because its neighbour's cut has taken
 * its share of the side between them) is left as it is and counted.
 */
export function allCornerVertices(vs: PolyVertex[], spec: CornerSpec): { vertices: PolyVertex[]; cut: number; left: number } {
  const corners = vs.filter((v, i) => !v.arc && !vs[(i + vs.length - 1) % vs.length]!.arc).map((v) => v.p);
  let cur = vs, cut = 0, left = 0;
  for (const p of corners) {
    const k = cur.findIndex((v, i) => at(v.p, p) && !v.arc && !cur[(i + cur.length - 1) % cur.length]!.arc);
    if (k < 0) { left++; continue; }
    const r = cornerVertices(cur, k, spec);
    if (r.cut.ok) { cur = r.vertices; cut++; } else if (r.cut.why !== 'straight') left++;
  }
  return { vertices: cur, cut, left };
}

