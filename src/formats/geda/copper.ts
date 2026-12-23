/**
 * What copper is joined, by what touches what: lines, arcs (as points along them), pads, pins, vias and
 * polygons, on the layers each is on. A pin or via runs through all of its layers; a polygon that is
 * cleared round things is joined only by what does not keep off it and by a pin's thermal in its layer.
 */
import type { Pt } from '../schWires';

export interface Copper {
  /** The copper layers it is on, from the top. */ layers: number[]; /** Its middle line, or a polygon's outline. */ pts: Pt[]; half: number; square?: boolean;
  /** How far polygons keep off it; 0: they run up to it. */ off: number; /** Layer (as the file counts them, from 0) → its thermal there. */ therm?: Map<number, number>; /** No copper of its own. */ hole?: boolean;
  /** A polygon: its holes, its layer as the file counts them, whether it is cleared round things. */ ring?: boolean; holes?: Pt[][]; index?: number; cleared?: boolean;
}

const CELL = 1_000_000;
const inside = (p: Pt, r: Pt[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i]!, d = r[j]!; if ((a.y > p.y) !== (d.y > p.y) && p.x < ((d.x - a.x) * (p.y - a.y)) / (d.y - a.y) + a.x) c = !c; } return c; };
/** How far a point is from a piece of line. */
function off(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function apart(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const o = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0) return 0;
  return Math.min(off(a, c, d), off(b, c, d), off(c, a, b), off(d, a, b));
}
/** A square pad's or pin's corners. */
function corners(c: Copper): Pt[] | null {
  if (!c.square) return null;
  const a = c.pts[0]!, b = c.pts.at(-1)!, l = Math.hypot(b.x - a.x, b.y - a.y), u = l ? { x: ((b.x - a.x) / l) * c.half, y: ((b.y - a.y) / l) * c.half } : { x: c.half, y: 0 };
  return [{ x: a.x - u.x + u.y, y: a.y - u.y - u.x }, { x: b.x + u.x + u.y, y: b.y + u.y - u.x }, { x: b.x + u.x - u.y, y: b.y + u.y + u.x }, { x: a.x - u.x - u.y, y: a.y - u.y + u.x }];
}
const round = (l: Pt[]): [Pt, Pt][] => l.map((p, i): [Pt, Pt] => [p, l[(i + 1) % l.length]!]);
const pieces = (c: Copper): [Pt, Pt][] => (c.square ? round(corners(c)!) : c.pts.length === 1 ? [[c.pts[0]!, c.pts[0]!]] : c.ring ? c.pts.map((p, i): [Pt, Pt] => [p, c.pts[(i + 1) % c.pts.length]!]) : c.pts.slice(1).map((p, i): [Pt, Pt] => [c.pts[i]!, p]));
/** How far a piece's copper reaches from its lines: a square's lines are its edges. */
const reach = (c: Copper): number => (c.square ? 0 : c.half);
function touch(c: Copper, d: Copper): boolean {
  const s = reach(c) + reach(d), p = pieces(c), q = pieces(d);
  return p.some(([a, b]) => q.some(([e, f]) => apart(a, b, e, f) <= s)) || (!!c.square && inside(d.pts[0]!, corners(c)!)) || (!!d.square && inside(c.pts[0]!, corners(d)!));
}
function inPoly(p: Pt, poly: Copper): boolean { return inside(p, poly.pts) && !(poly.holes ?? []).some((h) => inside(p, h)); }
function runsInto(c: Copper, poly: Copper): boolean {
  if (c.pts.some((p) => inPoly(p, poly))) return true;
  const rings = [poly.pts, ...(poly.holes ?? [])], h = reach(c);
  return pieces(c).some(([a, b]) => rings.some((r) => r.some((p, i) => apart(a, b, p, r[(i + 1) % r.length]!) <= h)));
}

/** Two polygons that overlap, or meet along an edge. */
const meetsPoly = (c: Copper, d: Copper): boolean => runsInto(c, d) || d.pts.some((q) => inPoly(q, c));

/**
 * For each piece of copper the number of the lot it is joined in, and the polygons that a line or solid copper
 * runs into. Two polygons that overlap are one, unless the netlist (`nets`: of the pieces that are pins) has the
 * two on different nets: those are counted, and left apart.
 */
export function joinCopper(list: Copper[], nets: Map<number, string>): { find: (i: number) => number; into: Set<number>; apart: number } {
  const into = new Set<number>();
  let kept = 0;
  const up = list.map((_, i) => i), find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]!; } return i; }, join = (a: number, b: number): void => { up[find(a)] = find(b); };
  const cells = new Map<string, number[]>(), box = (c: Copper): [number, number, number, number] => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const h = reach(c); for (const p of corners(c) ?? c.pts) { x0 = Math.min(x0, p.x - h); y0 = Math.min(y0, p.y - h); x1 = Math.max(x1, p.x + h); y1 = Math.max(y1, p.y + h); } return [x0, y0, x1, y1]; };
  const boxes = list.map(box), polys: number[] = [];
  const meet = (a: number, b: number): boolean => { const p = boxes[a]!, q = boxes[b]!; return p[0] <= q[2] && q[0] <= p[2] && p[1] <= q[3] && q[1] <= p[3]; };
  list.forEach((c, i) => {
    if (c.ring) { polys.push(i); return; }
    if (c.hole) return;
    const tried = new Set<number>(), own = c.square ? ([[c.pts[0]!, c.pts.at(-1)!]] as [Pt, Pt][]) : pieces(c), h = c.square ? c.half * 1.5 : c.half;
    // (a long line is in the cells along it, not in all of the box round it)
    for (const [a, b] of own) {
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / CELL)), marks = new Set<string>();
      for (let k = 0; k <= n; k++) { const x = a.x + ((b.x - a.x) * k) / n, y = a.y + ((b.y - a.y) * k) / n, w = h + CELL / 2; for (let gx = Math.floor((x - w) / CELL); gx <= Math.floor((x + w) / CELL); gx++) for (let gy = Math.floor((y - w) / CELL); gy <= Math.floor((y + w) / CELL); gy++) marks.add(`${gx},${gy}`); }
      for (const l of c.layers) for (const m of marks) {
        const key = `${l}:${m}`, had = cells.get(key);
        for (const j of had ?? []) if (j !== i && !tried.has(j)) { tried.add(j); if (find(i) !== find(j) && meet(i, j) && touch(c, list[j]!)) join(i, j); }
        if (had) { if (had.at(-1) !== i) had.push(i); } else cells.set(key, [i]);
      }
    }
  });
  /** Whether a thermal's fingers reach copper of the polygon: none does that ends where the polygon keeps off a track. */
  const fingers = (i: number, poly: Copper, style: number): boolean => {
    const c = list[i]!, at = c.pts[0]!, r = c.half + c.off + 10_000, turns = style === 3 ? [0, 45, 90, 135, 180, 225, 270, 315] : style === 2 || style === 5 ? [0, 90, 180, 270] : [45, 135, 225, 315];
    return turns.some((t) => {
      const q = { x: at.x + r * Math.cos((t * Math.PI) / 180), y: at.y + r * Math.sin((t * Math.PI) / 180) };
      return inPoly(q, poly) && !(cells.get(`${poly.layers[0]}:${Math.floor(q.x / CELL)},${Math.floor(q.y / CELL)}`) ?? []).some((j) => { const d = list[j]!; return j !== i && !d.ring && d.off > 0 && !d.therm?.has(poly.index!) && pieces(d).some(([a, b]) => off(q, a, b) < reach(d) + d.off); });
    });
  };
  for (const p of polys) {
    const poly = list[p]!, layer = poly.layers[0]!;
    list.forEach((c, i) => {
      if (i === p || c.hole || !c.layers.includes(layer) || !meet(i, p)) return;
      if (c.ring) return;
      if (poly.cleared && c.off > 0) { const t = c.therm?.get(poly.index!); if (t && inPoly(c.pts[0]!, poly) && fingers(i, poly, t)) join(i, p); return; }
      if (runsInto(c, poly)) { join(i, p); if (!c.therm) into.add(p); }
    });
  }
  const of = new Map<number, Set<string>>(), netsOf = (i: number): Set<string> => { const k = find(i), had = of.get(k) ?? new Set<string>(); of.set(k, had); return had; };
  for (const [i, n] of nets) netsOf(i).add(n);
  for (const p of polys) for (const q of polys) {
    if (q >= p || find(p) === find(q) || list[p]!.layers[0] !== list[q]!.layers[0] || !meet(p, q) || !meetsPoly(list[p]!, list[q]!)) continue;
    const a = netsOf(p), b = netsOf(q);
    if (a.size && b.size && ![...a].some((n) => b.has(n))) { kept++; continue; }
    join(p, q);
    of.set(find(p), new Set([...a, ...b]));
    if (!list[p]!.cleared) into.add(q);
    if (!list[q]!.cleared) into.add(p);
  }
  return { find, into, apart: kept };
}
