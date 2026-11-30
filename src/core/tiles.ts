/**
 * A polygon with many holes, triangulated in pieces. Ear clipping joins each hole to the outline
 * by a walk round everything joined so far, so its time grows with the holes times the corners: a
 * pour over a large board has thousands of holes, and one such pour took seconds to draw the first
 * time. Here the polygon is cut into strips first (and a strip across, if it still holds many
 * holes), each strip holding few; a hole on a cut becomes a notch in two strips' outlines and needs
 * no joining at all. The pieces do not overlap, and their cuts are straight lines along an axis, so
 * a see-through fill is no darker along them and no gap shows.
 */
import earcut from 'earcut';
import * as ClipperNS from 'clipper-lib';

interface P2 { x: number; y: number }
type CL = typeof ClipperNS;
const C: CL = (ClipperNS as unknown as { default?: CL }).default ?? ClipperNS;
type Path = ClipperNS.IntPoint[];

/** More holes than this, and a polygon is cut before it is triangulated. */
export const MANY_HOLES = 32;
/** The holes a piece may hold when the cutting stops, and the strips of one cut at most. */
const FEW = 12, STRIPS = 24;
/** Clipper's JavaScript port is in plain doubles only within this of the origin (BigInteger past it, many times slower). */
const RANGE = 47_453_132;

interface Out { xs: number[]; ys: number[]; idx: number[] }

/** One piece triangulated as it is, its corners and triangles added to what is gathered. */
function emit(outer: Path, holes: Path[], out: Out): void {
  if (outer.length < 3) return;
  const base = out.xs.length;
  const flat: number[] = [], starts: number[] = [];
  const add = (path: Path) => { for (const q of path) { flat.push(q.X, q.Y); out.xs.push(q.X); out.ys.push(q.Y); } };
  add(outer);
  for (const h of holes) { if (h.length < 3) continue; starts.push(flat.length / 2); add(h); }
  for (const i of earcut(flat, starts.length ? starts : undefined)) out.idx.push(base + i);
}

function cut(outer: Path, holes: Path[], out: Out, depth: number): void {
  if (holes.length <= FEW || depth >= 8) { emit(outer, holes, out); return; }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of outer) { if (q.X < minX) minX = q.X; if (q.X > maxX) maxX = q.X; if (q.Y < minY) minY = q.Y; if (q.Y > maxY) maxY = q.Y; }
  // Strips across the longer side, about FEW holes to a strip
  const alongX = maxX - minX >= maxY - minY, lo = alongX ? minX : minY, span = (alongX ? maxX : maxY) - lo;
  const k = Math.max(2, Math.min(STRIPS, Math.ceil(holes.length / FEW)));
  if (span < k * 4) { emit(outer, holes, out); return; }
  const edge = (i: number) => (i >= k ? lo + span : lo + Math.round((span * i) / k));
  const boxes = holes.map((h) => { let a = Infinity, b = -Infinity; for (const q of h) { const v = alongX ? q.X : q.Y; if (v < a) a = v; if (v > b) b = v; } return [a, b] as const; });
  let progress = false;
  const pieces: { outer: Path; holes: Path[] }[] = [];
  for (let i = 0; i < k; i++) {
    const a = edge(i), b = edge(i + 1);
    const rect: Path = alongX ? [{ X: a, Y: minY - 1 }, { X: b, Y: minY - 1 }, { X: b, Y: maxY + 1 }, { X: a, Y: maxY + 1 }] : [{ X: minX - 1, Y: a }, { X: maxX + 1, Y: a }, { X: maxX + 1, Y: b }, { X: minX - 1, Y: b }];
    const c = new C.Clipper();
    c.AddPath(outer, C.PolyType.ptSubject, true);
    for (let j = 0; j < holes.length; j++) if (boxes[j]![0] <= b && boxes[j]![1] >= a) c.AddPath(holes[j]!, C.PolyType.ptSubject, true);
    c.AddPath(rect, C.PolyType.ptClip, true);
    const tree = new C.PolyTree();
    c.Execute(C.ClipType.ctIntersection, tree, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftNonZero);
    // Every outline of the answer with the holes straight inside it (copper inside a hole is an outline of its own)
    const walk = (n: ClipperNS.PolyNode) => {
      for (const child of n.Childs()) {
        if (!child.IsHole()) { const hs = child.Childs().map((h) => h.Contour()); pieces.push({ outer: child.Contour(), holes: hs }); if (hs.length < holes.length) progress = true; }
        walk(child);
      }
    };
    walk(tree);
  }
  // (a cut that leaves a piece with every hole still in it has got nowhere: such a piece is taken as it is)
  for (const p of pieces) { if (progress) cut(p.outer, p.holes, out, depth + 1); else emit(p.outer, p.holes, out); }
}

/** The polygon's triangles, by pieces: its corners (the cuts add some) and indices into them, three to a triangle. */
export function triangulateTiled<T extends P2>(outline: T[], holes: T[][]): { pts: P2[]; idx: number[] } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of outline) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; }
  // About the polygon's middle, and coarser by a power of two where it is too large for Clipper's plain numbers
  const ox = Math.round((minX + maxX) / 2), oy = Math.round((minY + maxY) / 2);
  let s = 1;
  while (Math.max(maxX - ox, maxY - oy) / s > RANGE * 0.9) s *= 2;
  const path = (r: T[]): Path => r.map((p) => ({ X: Math.round((p.x - ox) / s), Y: Math.round((p.y - oy) / s) }));
  const out: Out = { xs: [], ys: [], idx: [] };
  cut(path(outline), holes.filter((h) => h.length >= 3).map(path), out, 0);
  const pts: P2[] = out.xs.map((x, i) => ({ x: x * s + ox, y: out.ys[i]! * s + oy }));
  return { pts, idx: out.idx };
}
