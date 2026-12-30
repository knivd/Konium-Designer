/**
 * Where a part that is being moved, dragged, copied or placed meets what stays on the sheet. The electrical grid holds for it as
 * it does for a wire's end: within its range the part goes to where one of its pins (a port, a power port, a net label, a sheet
 * entry, a wire's end) touches a pin, a wire's end or a wire, on the snap grid or off it; and what touches is told, to be marked.
 */
import type { Vec2 } from '../core/geom';
import { DIR_VECTORS, isShown, type SchDocument, type SchObject } from './sch';
import { entryPoint } from './schHierarchy';

/** A point that connects: to wires (and what sits on them), to buses, or to either. */
export interface Spot { at: Vec2; wire: boolean; bus: boolean }

const key = (p: Vec2) => `${p.x},${p.y}`;

/** An object's connecting points. */
function spotsOf(doc: SchDocument, o: SchObject): Spot[] {
  const on = (wire: boolean, bus: boolean, ...at: (Vec2 | null)[]): Spot[] => at.flatMap((p) => (p ? [{ at: p, wire, bus }] : []));
  switch (o.kind) {
    case 'pin': { const d = DIR_VECTORS[o.orient]!; return on(true, false, { x: o.at.x + d.x * o.length, y: o.at.y + d.y * o.length }); }
    case 'power': return on(true, false, o.at);
    case 'port': return on(true, true, o.at, o.style >= 4 ? { x: o.at.x, y: o.at.y + o.width } : { x: o.at.x + o.width, y: o.at.y });
    case 'text': return o.role === 'netlabel' ? on(true, true, o.at) : [];
    case 'sheetentry': return on(true, true, entryPoint(doc, o));
    case 'busentry': return on(true, true, o.a, o.b);
    case 'wire': case 'bus': return o.pts.length > 1 ? on(o.kind === 'wire', o.kind === 'bus', o.pts[0]!, o.pts.at(-1)!) : [];
    default: return [];
  }
}

/** The connecting points of these objects, each once. */
export function ownSpots(doc: SchDocument, indices: Iterable<number>): Spot[] {
  const out = new Map<string, Spot>();
  for (const i of indices) {
    const o = doc.objects[i]; if (!o || !isShown(doc, o)) continue;
    for (const s of spotsOf(doc, o)) { const had = out.get(key(s.at)); out.set(key(s.at), had ? { at: s.at, wire: had.wire || s.wire, bus: had.bus || s.bus } : s); }
  }
  return [...out.values()];
}

interface Seg { a: Vec2; b: Vec2; bus: boolean; quiet: boolean }
interface Point extends Spot { quiet: boolean }

/** The nearest point of a segment. */
function nearest(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return { x: Math.round(a.x + t * dx), y: Math.round(a.y + t * dy) };
}
/** On a segment (one at a slant: within 0.005 mil of it). */
function touches(p: Vec2, s: Seg): boolean {
  const { a, b } = s; if (p.x < Math.min(a.x, b.x) || p.x > Math.max(a.x, b.x) || p.y < Math.min(a.y, b.y) || p.y > Math.max(a.y, b.y)) return false;
  return a.x === b.x || a.y === b.y || Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) <= Math.hypot(b.x - a.x, b.y - a.y) * 50;
}

const CELL = 4_000_000;   // 400 mil

/** What stays on a sheet while something moves over it, looked up by place. */
export class Standing {
  private points = new Map<string, Point[]>();
  private segs = new Map<string, Seg[]>();

  /** `moving`: what moves; `gone`: what goes along with it (a dragged part's wires); `from`: where the moving points start; what they touch there doesn't hold them back (it is quiet) until they have been away. */
  constructor(doc: SchDocument, moving: Set<number>, gone: Set<number> = new Set(), from: Spot[] = []) {
    const held = new Set(from.map((s) => key(s.at))), cell = (v: number) => Math.floor(v / CELL);
    const put = <T>(m: Map<string, T[]>, k: string, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    for (const o of doc.objects) {
      if (moving.has(o.index) || gone.has(o.index) || !isShown(doc, o) || (o.kind === 'text')) continue;
      for (const s of spotsOf(doc, o)) put(this.points, `${cell(s.at.x)},${cell(s.at.y)}`, { ...s, quiet: held.has(key(s.at)) });
      if (o.kind !== 'wire' && o.kind !== 'bus') continue;
      const of: Seg[] = o.pts.slice(1).map((b, k) => ({ a: o.pts[k]!, b, bus: o.kind === 'bus', quiet: false }));
      if (from.some((s) => of.some((g) => touches(s.at, g)))) for (const g of of) g.quiet = true;
      // (a bend is a point to meet as well as an end)
      for (const p of o.pts.slice(1, -1)) put(this.points, `${cell(p.x)},${cell(p.y)}`, { at: p, wire: o.kind === 'wire', bus: o.kind === 'bus', quiet: of[0]!.quiet });
      for (const g of of) for (let x = cell(Math.min(g.a.x, g.b.x)); x <= cell(Math.max(g.a.x, g.b.x)); x++) for (let y = cell(Math.min(g.a.y, g.b.y)); y <= cell(Math.max(g.a.y, g.b.y)); y++) put(this.segs, `${x},${y}`, g);
    }
  }

  private *around<T>(m: Map<string, T[]>, p: Vec2, r: number): Generator<T> {
    for (let x = Math.floor((p.x - r) / CELL); x <= Math.floor((p.x + r) / CELL); x++) for (let y = Math.floor((p.y - r) / CELL); y <= Math.floor((p.y + r) / CELL); y++) yield* m.get(`${x},${y}`) ?? [];
  }

  /** Whether something connects to a point here. */
  meets(s: Spot): boolean {
    for (const p of this.around(this.points, s.at, 0)) if (p.at.x === s.at.x && p.at.y === s.at.y && ((p.wire && s.wire) || (p.bus && s.bus))) return true;
    for (const g of this.around(this.segs, s.at, 0)) if ((g.bus ? s.bus : s.wire) && touches(s.at, g)) return true;
    return false;
  }

  /** Which of these points, moved by `d`, touch something. */
  landed(spots: Spot[], d: Vec2): Vec2[] {
    return spots.map((s) => ({ ...s, at: { x: s.at.x + d.x, y: s.at.y + d.y } })).filter((s) => this.meets(s)).map((s) => s.at);
  }

  /**
   * Where the points go when the cursor asks for `raw` and the snap grid for `grid`: the nearest move within `range` of `raw`
   * that puts one of them on a point; else on a wire, along which it keeps to the grid. Null: nothing within range.
   * `away`: they have been further off than that, and may come back to what they started on.
   */
  snap(spots: Spot[], raw: Vec2, grid: Vec2, range: number, away = true): Vec2 | null {
    if (!(range > 0)) return null;
    let best: Vec2 | null = null, bd = range;
    for (const s of spots) {
      const at = { x: s.at.x + raw.x, y: s.at.y + raw.y };
      for (const p of this.around(this.points, at, range)) {
        if ((p.quiet && !away) || !((p.wire && s.wire) || (p.bus && s.bus))) continue;
        const d = Math.hypot(p.at.x - at.x, p.at.y - at.y); if (d < bd || (!best && d <= bd)) { bd = d; best = { x: p.at.x - s.at.x, y: p.at.y - s.at.y }; }
      }
    }
    if (best) return best;
    for (const s of spots) {
      const at = { x: s.at.x + raw.x, y: s.at.y + raw.y }, on = { x: s.at.x + grid.x, y: s.at.y + grid.y };
      for (const g of this.around(this.segs, at, range)) {
        if ((g.quiet && !away) || !(g.bus ? s.bus : s.wire)) continue;
        // Along the wire where the grid has it, across it onto the wire
        const q = g.a.y === g.b.y ? { x: on.x, y: g.a.y } : g.a.x === g.b.x ? { x: g.a.x, y: on.y } : nearest(at, g.a, g.b); if (!touches(q, g)) continue;
        const n = nearest(at, g.a, g.b), d = Math.hypot(n.x - at.x, n.y - at.y); if (d < bd || (!best && d <= bd)) { bd = d; best = { x: q.x - s.at.x, y: q.y - s.at.y }; }
      }
    }
    return best;
  }
}
