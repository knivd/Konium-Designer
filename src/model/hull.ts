/**
 * Hulls: where the centre line of a track may not go near a piece of copper, as a polygon, and a
 * line led round such polygons. The push engine (model/shove.ts) moves a track out of the way of
 * what pushes it by these: every obstacle near the track is grown by its gap and half the track's
 * width into a hull, the hulls are merged, and the stretch of the track that lies too near is
 * replaced by the way round the merged outline.
 *
 * The hull of a circle is an octagon about it, its sides along the axes and at 45°; the hull of
 * a segment is what two such octagons at its ends span. So every side of a hull about a track
 * that runs along an axis or at 45° does too, a track led round it keeps to 45° corners, and the
 * hulls of two tracks that meet at a corner share one octagon there and fit without a step. All
 * corners are whole units, at the distance asked or a fraction of a unit more, never less.
 */
import * as ClipperNS from 'clipper-lib';
import type { BBox, Vec2 } from '../core/geom';
import type { Geom } from './drc';

type CL = typeof ClipperNS;
const C: CL = (ClipperNS as unknown as { default?: CL }).default ?? ClipperNS;

/** A closed outline, its last point joined to its first. */
export type Ring = Vec2[];
const TAN = Math.tan(Math.PI / 8);

/** The octagon about a circle: counter-clockwise from its lowest side's right end. */
function octagon(c: Vec2, rho: number): Ring {
  const r = Math.ceil(rho - 1e-6), k = Math.ceil(r * TAN - 1e-6);
  return [[k, -r], [r, -k], [r, k], [k, r], [-k, r], [-r, k], [-r, -k], [-k, -r]].map(([x, y]) => ({ x: c.x + x!, y: c.y + y! }));
}

/** The convex outline about a set of points (counter-clockwise; points on a side left out). */
function convex(pts: Vec2[]): Ring {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]!; while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop(); upper.push(q); }
  lower.pop(); upper.pop();
  return [...lower, ...upper];
}

/**
 * The hull of a shape grown by a distance: nothing on or outside it is nearer the shape than the
 * distance. About a circle or a segment as above; a polygon's own outline grown with its corners
 * cut square.
 */
export function hullRings(g: Geom, grow: number): Ring[] {
  if (g.t === 'poly') {
    if (grow <= 0) return [g.pts];
    const path = g.pts.map((p) => ({ X: Math.round(p.x), Y: Math.round(p.y) }));
    if (!C.Clipper.Orientation(path)) path.reverse();
    const co = new C.ClipperOffset(2, 2_500);
    co.AddPath(path, C.JoinType.jtSquare, C.EndType.etClosedPolygon);
    const out: ClipperNS.IntPoint[][] = [];
    co.Execute(out, Math.ceil(grow));
    return out.filter((r) => r.length >= 3).map((r) => r.map((q) => ({ x: q.X, y: q.Y })));
  }
  const round = (p: Vec2): Vec2 => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const a = round(g.t === 'circle' ? g.c : g.a), b = round(g.t === 'circle' ? g.c : g.b);
  const rho = g.r + grow;
  if (rho <= 0) return [];
  if (a.x === b.x && a.y === b.y) return [octagon(a, rho)];
  return [convex([...octagon(a, rho), ...octagon(b, rho)])];
}

/** Outlines merged into one region. */
export interface Region { rings: Ring[]; boxes: BBox[] }

const boxOf = (r: Ring): BBox => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of r) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; }
  return { minX, minY, maxX, maxY };
};

/** The union of a set of hulls (worked out about `origin`, so the numbers stay small). */
export function unite(rings: Ring[], origin: Vec2): Region {
  const paths = rings.filter((r) => r.length >= 3).map((r) => {
    const p = r.map((q) => ({ X: Math.round(q.x - origin.x), Y: Math.round(q.y - origin.y) }));
    if (!C.Clipper.Orientation(p)) p.reverse();
    return p;
  });
  if (!paths.length) return { rings: [], boxes: [] };
  const c = new C.Clipper();
  c.AddPaths(paths, C.PolyType.ptSubject, true);
  const out: ClipperNS.IntPoint[][] = [];
  c.Execute(C.ClipType.ctUnion, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  const merged = out.filter((r) => r.length >= 3).map((r) => r.map((q) => ({ x: q.X + origin.x, y: q.Y + origin.y })));
  return { rings: merged, boxes: merged.map(boxOf) };
}

/** Whether a point lies inside a region (its holes are outside). */
export function pointInside(r: Region, p: Vec2): boolean {
  let inside = false;
  for (let k = 0; k < r.rings.length; k++) {
    const b = r.boxes[k]!;
    if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) continue;
    const ring = r.rings[k]!;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, c = ring[j]!;
      if ((a.y > p.y) !== (c.y > p.y) && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}

/** A place on a region's outline: on which ring, on which of its edges (from vertex `edge` to the next), how far along. */
export interface Loc { ring: number; edge: number; t: number; at: Vec2; d: number }

/** The place on a region's outline nearest a point. */
export function nearest(r: Region, p: Vec2, within = Infinity): Loc | null {
  let best: Loc | null = null;
  for (let k = 0; k < r.rings.length; k++) {
    const b = r.boxes[k]!, lim = best ? best.d : within;
    if (p.x < b.minX - lim || p.x > b.maxX + lim || p.y < b.minY - lim || p.y > b.maxY + lim) continue;
    const ring = r.rings[k]!;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, c = ring[(i + 1) % ring.length]!;
      const ex = c.x - a.x, ey = c.y - a.y, l2 = ex * ex + ey * ey;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2)) : 0;
      const qx = a.x + ex * t, qy = a.y + ey * t, d = Math.hypot(p.x - qx, p.y - qy);
      if (d < (best ? best.d : within)) best = { ring: k, edge: i, t, at: { x: qx, y: qy }, d };
    }
  }
  return best;
}

/** Two segments that come within this many units of each other meet. */
const MEET = 2;

/** Where along a–b (0 at a, 1 at b) it meets c–d: nowhere, at one place, or over a stretch (its two ends) when they run along each other. */
export function segCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number[] {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const lr = Math.hypot(rx, ry), ls = Math.hypot(sx, sy);
  if (lr < 1e-9) return [];
  const qx = c.x - a.x, qy = c.y - a.y;
  if (ls < 1e-9) {
    const t = (qx * rx + qy * ry) / (lr * lr);
    return t >= -MEET / lr && t <= 1 + MEET / lr && Math.abs(qx * ry - qy * rx) / lr <= MEET ? [Math.max(0, Math.min(1, t))] : [];
  }
  const rxs = rx * sy - ry * sx;
  if (Math.abs(rxs) > 1e-7 * lr * ls) {
    const t = (qx * sy - qy * sx) / rxs, u = (qx * ry - qy * rx) / rxs;
    const et = MEET / lr, eu = MEET / ls;
    return t >= -et && t <= 1 + et && u >= -eu && u <= 1 + eu ? [Math.max(0, Math.min(1, t))] : [];
  }
  // Along each other: the stretch they share, when they lie on one line
  if (Math.abs(qx * ry - qy * rx) / lr > MEET) return [];
  const t0 = (qx * rx + qy * ry) / (lr * lr), t1 = ((d.x - a.x) * rx + (d.y - a.y) * ry) / (lr * lr);
  const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(1, Math.max(t0, t1));
  return hi < lo - MEET / lr ? [] : hi - lo < 1e-12 ? [Math.max(0, Math.min(1, lo))] : [lo, hi];
}

/** A place on a polyline: segment `i` (from point i to the next) and how far along it, as i + t. */
export function pointAt(pts: Vec2[], u: number): Vec2 {
  const i = Math.max(0, Math.min(pts.length - 2, Math.floor(u))), t = u - i;
  const a = pts[i]!, b = pts[i + 1]!;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
/** The place a distance further along a polyline (back, when below nothing), held at its ends. */
export function advance(pts: Vec2[], u: number, by: number): number {
  let i = Math.max(0, Math.min(pts.length - 2, Math.floor(u))), t = u - i, left = Math.abs(by);
  const fwd = by >= 0;
  for (;;) {
    const a = pts[i]!, b = pts[i + 1]!, len = Math.hypot(b.x - a.x, b.y - a.y);
    const room = fwd ? (1 - t) * len : t * len;
    if (left <= room && len > 0) return i + (fwd ? t + left / len : t - left / len);
    left -= room;
    if (fwd) { if (i >= pts.length - 2) return pts.length - 1; i++; t = 0; } else { if (i <= 0) return 0; i--; t = 1; }
  }
}

/** Where one segment of a polyline meets a region's outline (crossing it, touching it, or at the two ends of a stretch along it), in order with 0 and 1. */
function meetsOf(a: Vec2, b: Vec2, r: Region): number[] {
  const ts = [0, 1];
  const minX = Math.min(a.x, b.x) - MEET, maxX = Math.max(a.x, b.x) + MEET, minY = Math.min(a.y, b.y) - MEET, maxY = Math.max(a.y, b.y) + MEET;
  for (let k = 0; k < r.rings.length; k++) {
    const bx = r.boxes[k]!;
    if (bx.maxX < minX || bx.minX > maxX || bx.maxY < minY || bx.minY > maxY) continue;
    const ring = r.rings[k]!;
    for (let e = 0; e < ring.length; e++) {
      const c = ring[e]!, d = ring[(e + 1) % ring.length]!;
      if (Math.max(c.x, d.x) < minX || Math.min(c.x, d.x) > maxX || Math.max(c.y, d.y) < minY || Math.min(c.y, d.y) > maxY) continue;
      for (const t of segCross(a, b, c, d)) ts.push(t);
    }
  }
  return ts.sort((x, y) => x - y);
}

/** The places where a polyline meets a region's outline, in order. */
export function meets(pts: Vec2[], r: Region): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const ts = meetsOf(pts[i]!, pts[i + 1]!, r);
    for (const t of ts.slice(1, -1)) out.push(i + t);
  }
  return out;
}

/** The stretches of a polyline that lie inside a region, as pairs of places. */
export function insideRuns(pts: Vec2[], r: Region): [number, number][] {
  const runs: [number, number][] = [];
  let open: number | null = null, last = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!, len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    const ts = meetsOf(a, b, r);
    for (let k = 1; k < ts.length; k++) {
      const t0 = ts[k - 1]!, t1 = ts[k]!;
      if ((t1 - t0) * len < 1) continue;
      const m = { x: a.x + (b.x - a.x) * ((t0 + t1) / 2), y: a.y + (b.y - a.y) * ((t0 + t1) / 2) };
      if (pointInside(r, m)) { if (open === null) open = i + t0; last = i + t1; } else if (open !== null) { runs.push([open, last]); open = null; }
    }
  }
  if (open !== null) runs.push([open, last]);
  return runs;
}

/** The way along a ring from one place on it to another: with the ring's own order (1) or against it (-1). */
export function walk(r: Region, from: Loc, to: Loc, dir: 1 | -1): Vec2[] {
  const v = r.rings[from.ring]!, n = v.length, pts: Vec2[] = [from.at];
  if (from.edge === to.edge && (dir > 0 ? to.t >= from.t : to.t <= from.t)) return [from.at, to.at];
  let k = from.edge;
  if (dir > 0) { do { k = (k + 1) % n; pts.push(v[k]!); } while (k !== to.edge); }
  else { pts.push(v[k]!); while ((k - 1 + n) % n !== to.edge) { k = (k - 1 + n) % n; pts.push(v[k]!); } }
  pts.push(to.at);
  return pts;
}

/** Whether two segments cross (a touch at an end is no crossing). */
export function crosses(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, s: Vec2) => (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** A polyline with points on top of each other, and points on a straight run, taken out (nothing else is moved). */
export function tidy(pts: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p0 of pts) {
    const p = { x: Math.round(p0.x), y: Math.round(p0.y) }, l = out.at(-1);
    if (l && Math.abs(l.x - p.x) < 2 && Math.abs(l.y - p.y) < 2) continue;
    while (out.length >= 2) {
      const a = out.at(-2)!, b = out.at(-1)!;
      const cr = (b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x), dot = (b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y);
      // (in one line to within half a unit across, going on the same way; or doubling straight back on itself)
      if (Math.abs(cr) <= 0.5 * Math.hypot(p.x - a.x, p.y - a.y) && dot > 0) out.pop();
      else if (Math.abs(cr) <= 0.5 * Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(p.x - b.x, p.y - b.y)) && dot < 0) out.pop();
      else break;
    }
    const l2 = out.at(-1);
    if (l2 && Math.abs(l2.x - p.x) < 2 && Math.abs(l2.y - p.y) < 2) continue;
    out.push(p);
  }
  return out;
}
