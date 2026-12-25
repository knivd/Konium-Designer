/**
 * A differential pair routed as one by the autorouter (26.194). The two tracks are found as one
 * wide track down the middle (as wide as both with their gap), from a place clear of the pads at
 * one end to such a place at the other; each net's track then runs beside that centre line at its
 * offset, so the two keep the pair's gap all the way, and joins its pads at 45° at the ends
 * (busRoute.ts, as Route › Interactive Differential Pair Routing lays them). The pair stays on
 * one layer. A pair that cannot be laid so (its ends are not on one layer, the two would have to
 * cross, or there is no room for both side by side) is not routed here: its nets are then routed
 * one by one, and the pair's rule reports what is uncoupled.
 */
import type { NetCost } from './returnCost';
import type { Vec2 } from '../core/geom';
import { lanePath, lateral } from './busRoute';
import { gridSearch, pull, simplify, tighten, type Look, type RouteWorld } from './router';

/** The pair's ends: pa and na at one end, pb and nb at the other. */
export interface PairEnds { pa: Vec2; na: Vec2; pb: Vec2; nb: Vec2 }

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const unit = (a: Vec2): Vec2 => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
const rnd = (p: Vec2): Vec2 => ({ x: Math.round(p.x), y: Math.round(p.y) });
const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The first (or, from the end, the last) stretch of a run made narrower: so far along it, split where that falls within a segment. */
export function narrowed(segs: { a: Vec2; b: Vec2; w: number }[], neck: { w: number; len: number }, fromEnd: boolean): { a: Vec2; b: Vec2; w: number }[] {
  const list = fromEnd ? [...segs].reverse().map((s) => ({ a: s.b, b: s.a, w: s.w })) : segs.map((s) => ({ ...s }));
  const out: { a: Vec2; b: Vec2; w: number }[] = [];
  let left = neck.len;
  for (const s of list) {
    const d = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    if (left <= 0) { out.push(s); continue; }
    if (d <= left + 1) { out.push({ ...s, w: Math.min(s.w, neck.w) }); left -= d; continue; }
    const m = { x: Math.round(s.a.x + ((s.b.x - s.a.x) * left) / d), y: Math.round(s.a.y + ((s.b.y - s.a.y) * left) / d) };
    out.push({ a: s.a, b: m, w: Math.min(s.w, neck.w) }, { a: m, b: s.b, w: s.w });
    left = 0;
  }
  return fromEnd ? out.reverse().map((s) => ({ a: s.b, b: s.a, w: s.w })) : out;
}

type Seg = { a: Vec2; b: Vec2; w: number };
const segsOf = (pts: Vec2[], w: number): Seg[] => pts.slice(1).map((b, i) => ({ a: pts[i]!, b, w })).filter((s) => s.a.x !== s.b.x || s.a.y !== s.b.y);

/**
 * The two nets' paths on the world's layer, or null. `reach`: how far the pads at each end
 * extend from their centres (the pair gathers beyond them). `neck`: how narrow the tracks may be
 * at an end, up to where the pair has gathered, where they do not clear the pads' neighbours at
 * their own width (0: no narrower).
 */
export function routePair(w: RouteWorld, netP: number, netN: number, width: number, gap: number, e: PairEnds, reach: { a: number; b: number }, returns?: NetCost,
  neck: { a: number; b: number } = { a: 0, b: 0 }): { p: Vec2[]; n: Vec2[]; pSegs: Seg[]; nSegs: Seg[]; necked: boolean; centre: Vec2[] } | null {
  const fat = 2 * width + gap, off = (width + gap) / 2;
  // The centre line is neither net's: both nets' copper lets it by
  const both: Look & { returns?: NetCost } = { skip: (it) => it.net === netP || it.net === netN, ...(returns ? { returns, cost: (q: Vec2[]) => returns.path(w.layer, q) } : {}) };
  const MA = mid(e.pa, e.na), MB = mid(e.pb, e.nb);
  /** Where the pair can first run side by side at an end: out from between its pads, across their line first, with where it leaves them. */
  const gather = (M: Vec2, p: Vec2, n: Vec2, toward: Vec2, r: number): { g: Vec2; from: Vec2 }[] => {
    const ax = unit(sub(n, p)), v = { x: -ax.y, y: ax.x }, t = unit(sub(toward, M));
    const s = v.x * t.x + v.y * t.y >= 0 ? 1 : -1;
    const dirs = [{ x: v.x * s, y: v.y * s }, { x: -v.x * s, y: -v.y * s }];
    const d0 = r + fat / 2 + w.maxGap;
    const out: { g: Vec2; from: Vec2 }[] = [];
    for (const d of dirs) for (const k of [1, 1.5, 2.2, 3.2]) {
      const g = rnd({ x: M.x + d.x * d0 * k, y: M.y + d.y * d0 * k });
      if (!w.segHit(netP, fat, g, { x: g.x + 1, y: g.y }, both)) { out.push({ g, from: rnd({ x: M.x + d.x * r, y: M.y + d.y * r }) }); break; }
    }
    return out;
  };
  for (const A of gather(MA, e.pa, e.na, MB, reach.a)) for (const B of gather(MB, e.pb, e.nb, MA, reach.b)) {
    const f = gridSearch(w, netP, fat, A.g, B.g, { dirs: 8, ...both });
    if (!f || !f.reached || f.complete === false) continue;
    let c = pull(w, netP, fat, f.pts, 8, both);
    c = tighten(w, netP, fat, c, both);
    c = simplify([A.from, ...pull(w, netP, fat, c, 8, both), B.from]);
    if (c.length < 2) continue;
    // The side each net runs on (P left of the way the line goes, or right): the same at both ends, or the two would have to cross
    const d0 = unit(sub(c[1]!, c[0]!)), dn = unit(sub(c.at(-1)!, c.at(-2)!));
    const sA = Math.sign(lateral(c[0]!, d0, e.pa) - lateral(c[0]!, d0, e.na)), sB = Math.sign(lateral(c.at(-1)!, dn, e.pb) - lateral(c.at(-1)!, dn, e.nb));
    if (!sA || sA !== sB) continue;
    const P = lanePath(e.pa, c, sA * off, e.pb), N = lanePath(e.na, c, -sA * off, e.nb);
    if (P.length < 2 || N.length < 2) continue;
    const clears = (ps: Seg[], ns: Seg[]) => {
      if (ps.some((s) => w.segHit(netP, s.w, s.a, s.b))) return false;
      const laid = ps.map((s) => w.virtual({ layer: w.layer, a: s.a, b: s.b, width: s.w, net: netP }));
      return !ns.some((s) => w.segHit(netN, s.w, s.a, s.b, { extra: laid }));
    };
    let ps = segsOf(P, width), ns = segsOf(N, width), necked = false;
    if (!clears(ps, ns)) {
      if (!neck.a && !neck.b) continue;
      const far = (g: Vec2, p: Vec2) => Math.hypot(g.x - p.x, g.y - p.y) + width / 2;
      const cut = (s: Seg[], pa: Vec2, pb: Vec2) => { const at = neck.a ? narrowed(s, { w: neck.a, len: far(A.g, pa) }, false) : s; return neck.b ? narrowed(at, { w: neck.b, len: far(B.g, pb) }, true) : at; };
      // Straight out from between the pads first, and to its lane only past their ends
      const past = (p: Vec2, d: Vec2, by: number): Vec2 => rnd({ x: p.x + d.x * by, y: p.y + d.y * by }), outA = reach.a + w.maxGap + width / 2, outB = -(reach.b + w.maxGap + width / 2);
      const lane = (pa: Vec2, pb: Vec2, o: number) => simplify([pa, ...lanePath(neck.a ? past(pa, d0, outA) : pa, c, o, neck.b ? past(pb, dn, outB) : pb), pb]);
      ps = cut(segsOf(lane(e.pa, e.pb, sA * off), width), e.pa, e.pb); ns = cut(segsOf(lane(e.na, e.nb, -sA * off), width), e.na, e.nb); necked = true;
      if (!clears(ps, ns)) continue;
    }
    return { p: P, n: N, pSegs: ps, nSegs: ns, necked, centre: c };
  }
  return null;
}
