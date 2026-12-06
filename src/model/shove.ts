/**
 * Push: copper moved out of a route's way (Push Obstacles and Hug And Push Obstacles of
 * Route › Interactive Routing; Interactive Multi-Routing and Differential Pair Routing push with
 * it too).
 *
 * What may move is a line (a chain of free tracks of one net and width between pads, vias,
 * branches or a free end: router.ts `lineOf`) and, with Allow Via Pushing, a free via with the
 * tracks that end on it. What pushes is the route, and then every line and via already moved.
 *
 * A line in the way is led round what is in its way (model/hull.ts): every piece of copper it
 * has to keep off is grown by its gap and half the line's width into a hull, the hulls are
 * merged, and the stretch of the line that lies too near goes round the merged outline instead,
 * by the shorter way that crosses no other track. The ends of a line stay where they are, and
 * so does every part of it that was not in the way. The way round keeps to what pushes: a line
 * is not sent round the far side of a pad or a fixed track that stands behind it (it may leave
 * the pushing copper's side by one track's pitch, no more), so where there is no room the push
 * fails and nothing is woven through the fixed copper. A line moved this way may now lie on
 * another: that one is moved in turn, off the first, and so on through a whole bundle.
 *
 * Who gives way to whom is kept as it comes about: a line keeps off the fixed copper, the route,
 * whatever pushed it, and whatever pushed that. Any other line it comes to lie on gives way to
 * it in turn (and to all it keeps off), and is led round again. So of two lines in each other's
 * way the one nearer the route stays and the other goes, however the two were first met.
 *
 * A via in the way moves the least distance that clears it, on every layer it has copper on;
 * its tracks keep their directions where they can and are led clear on their own layers, so a
 * push on one layer may go on on another.
 *
 * Two tracks of a differential pair that run together are pushed together: the one pushed keeps
 * from its partner the gap they had, so the partner moves with it by as much.
 *
 * Copper that cannot move (an end of a line that is itself in the way, a via held by a pad or a
 * locked track, no room) is taken as fixed and the push worked out again with that known; when
 * the route itself then meets fixed copper the push fails, and says why.
 *
 * Distances: copper lying at exactly its gap is not in the way, nor is copper nearer by less than
 * `TOL` (half of what the rule check itself lets pass); moved copper is put at its gap.
 */
import type { BBox, Vec2 } from '../core/geom';
import { distance, type Geom } from './drc';
import { isSignal, type LayerId } from './layers';
import { NO_NET } from './pcb';
import { pairOfNet, pairRule } from './diffPairs';
import { RouteWorld, lineOf, type Dirs, type Line, type PushedVia, type RItem, type ShoveResult } from './router';
import { advance, crosses, hullRings, insideRuns, meets, nearest, pointAt, tidy, unite, walk, type Region, type Ring } from './hull';

/** Copper nearer than its gap by less than this is not in the way. */
export const TOL = 50;
const mil = (n: number) => Math.round(n * 10_000);
const same = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
const grow = (b: BBox, d: number): BBox => ({ minX: b.minX - d, minY: b.minY - d, maxX: b.maxX + d, maxY: b.maxY + d });
const overlap = (a: BBox, b: BBox) => a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
const boxPts = (pts: Vec2[]): BBox => ({ minX: Math.min(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxX: Math.max(...pts.map((p) => p.x)), maxY: Math.max(...pts.map((p) => p.y)) });
const join = (a: BBox | null, b: BBox): BBox => (a ? { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) } : b);
const meetBox = (a: BBox, b: BBox): BBox => ({ minX: Math.max(a.minX, b.minX), minY: Math.max(a.minY, b.minY), maxX: Math.min(a.maxX, b.maxX), maxY: Math.min(a.maxY, b.maxY) });
const pathLength = (pts: Vec2[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y), 0);

export interface ShoveOptions {
  dirs: Dirs;
  /** Allow Via Pushing. */
  vias?: boolean;
  budgetMs?: number;
  skip?: (it: RItem) => boolean;
  /** Another layer's obstacles (a pushed via takes its tracks there with it). Made here when not given. */
  worldOf?: (layer: LayerId) => RouteWorld | null;
  /** What pushes on other layers than the first world's (a via of the route's stands on every layer). */
  also?: { layer: LayerId; items: RItem[] }[];
  /** Told what could not be moved and why (for looking into a push that fails). */
  trace?: (what: string) => void;
}

interface LayerState {
  w: RouteWorld;
  lines: Map<string, Line>;
  /** A world item's line. */
  owner: Map<number, string>;
  /** The lines moved, as they now run, and the same as items. */
  moved: Map<string, Vec2[]>;
  shapes: Map<string, RItem[]>;
  tries: Map<string, number>;
  /** What pushes on this layer from the start. */
  given: RItem[];
}
interface MovedVia { prim: number; at: Vec2; to: Vec2; net: number; diameter: number; items: Map<LayerId, { it: RItem; orig: RItem | null }> }
interface Fail { why: string; fatal?: boolean; freeze?: string }
/** Copper newly put down, to be looked at for what it now lies on: the route's or a via's (`items`), or a line as it runs when its turn comes (`key`). */
interface Job { layer: LayerId; items: RItem[] | null; key: string | null; node: string | null }

/** The nearest point of a shape's outline (or of a segment's centre line, a circle's centre) to a point. */
function nearestOn(g: Geom, p: Vec2): Vec2 {
  if (g.t === 'circle') return g.c;
  const onSeg = (a: Vec2, b: Vec2): Vec2 => {
    const ex = b.x - a.x, ey = b.y - a.y, l2 = ex * ex + ey * ey;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2)) : 0;
    return { x: a.x + ex * t, y: a.y + ey * t };
  };
  if (g.t === 'seg') return onSeg(g.a, g.b);
  let best = g.pts[0]!, bd = Infinity;
  for (let i = 0; i < g.pts.length; i++) { const q = onSeg(g.pts[i]!, g.pts[(i + 1) % g.pts.length]!), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = q; } }
  return best;
}

/** Where two lines meet: through p along u, through q along v. */
function meet(p: Vec2, u: Vec2, q: Vec2, v: Vec2): Vec2 | null {
  const den = u.x * v.y - u.y * v.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / den;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
}
const unit = (a: Vec2, b: Vec2): Vec2 => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };

/**
 * A line with one of its ends moved (its via was pushed): the last stretch keeps its direction and
 * the corner before it slides along the stretch before that, where that leaves both going the way
 * they went; otherwise a corner is put in (straight then 45°, or the other way about, whichever
 * starts nearer the way the track ran).
 */
export function dragEnd(pts0: Vec2[], first: boolean, to: Vec2, dirs: Dirs): Vec2[] {
  const pts = first ? [...pts0].reverse() : [...pts0];
  const e = pts.at(-1)!, p = pts.at(-2)!;
  if (same(e, to)) return pts0;
  const d1 = unit(p, e);
  let out: Vec2[] | null = null;
  if (pts.length >= 3) {
    const q = pts.at(-3)!, d0 = unit(q, p);
    const x = meet(q, d0, to, d1);
    if (x && (x.x - q.x) * d0.x + (x.y - q.y) * d0.y > 1 && (to.x - x.x) * d1.x + (to.y - x.y) * d1.y > 1) out = [...pts.slice(0, -2), x, to];
  }
  if (!out) {
    const dx = to.x - p.x, dy = to.y - p.y, adx = Math.abs(dx), ady = Math.abs(dy), d = Math.min(adx, ady);
    if (dirs === 0 || dx === 0 || dy === 0 || adx === ady) out = [...pts.slice(0, -1), to];
    else {
      const sx = Math.sign(dx), sy = Math.sign(dy);
      const diagFirst = { x: p.x + sx * d, y: p.y + sy * d };
      const straightFirst = dirs === 4 ? { x: to.x, y: p.y } : adx > ady ? { x: p.x + sx * (adx - d), y: p.y } : { x: p.x, y: p.y + sy * (ady - d) };
      const other = dirs === 4 ? { x: p.x, y: to.y } : diagFirst;
      const like = (m: Vec2) => { const u = unit(p, m); return u.x * d1.x + u.y * d1.y; };
      out = [...pts.slice(0, -1), like(straightFirst) >= like(other) ? straightFirst : other, to];
    }
  }
  out = tidy(out);
  return first ? out.reverse() : out;
}

class Shover {
  private states = new Map<LayerId, LayerState>();
  private frozen = new Set<string>();
  private movedVias = new Map<number, MovedVia>();
  private readonly t0 = Date.now();
  private readonly budget: number;
  private partners = new Map<number, number>();
  private pairMax = 0;
  private spacings = new Map<string, number>();
  /** What each moved thing keeps off besides the route and the fixed copper: what pushed it, and what pushed that (a line as `fk`, a via as v and its number). */
  private above = new Map<string, Set<string>>();
  private nears = new Map<string, number>();
  private doc;

  constructor(private readonly w0: RouteWorld, private readonly pushers0: RItem[], private readonly o: ShoveOptions) {
    this.budget = o.budgetMs ?? 150;
    this.doc = w0.doc;
  }

  /* ── the layers ── */
  private state(layer: LayerId): LayerState | null {
    let s = this.states.get(layer);
    if (s) return s;
    const w = layer === this.w0.layer ? this.w0 : this.o.worldOf ? this.o.worldOf(layer) : new RouteWorld(this.doc, layer, this.w0.pending);
    if (!w) return null;
    s = { w, lines: new Map(), owner: new Map(), moved: new Map(), shapes: new Map(), tries: new Map(), given: [] };
    this.states.set(layer, s);
    return s;
  }
  private reset(): void {
    for (const s of this.states.values()) { s.moved.clear(); s.shapes.clear(); s.tries.clear(); s.given = []; }
    this.movedVias.clear();
    this.above.clear();
    const s0 = this.state(this.w0.layer)!;
    s0.given = [...this.pushers0];
    for (const a of this.o.also ?? []) { const s = this.state(a.layer); if (s) s.given = [...a.items]; }
  }

  /* ── what things are ── */
  private lineFor(S: LayerState, it: RItem): string {
    const k0 = S.owner.get(it.id);
    if (k0) return k0;
    const l = lineOf(S.w, it, this.o.skip);
    const k = l.items.map((x) => x.id).sort((a, b) => a - b).join(',');
    S.lines.set(k, l);
    for (const x of l.items) S.owner.set(x.id, k);
    return k;
  }
  private fk(S: LayerState, k: string): string { return `l${S.w.layer}:${k}`; }
  private keepsOff(node: string, other: string): boolean { return this.above.get(node)?.has(other) ?? false; }
  /** `node` now gives way to `pusher` (null: the route) and to all that one keeps off; so does everything that gives way to `node`. */
  private under(node: string, pusher: string | null): void {
    let mine = this.above.get(node);
    if (!mine) { mine = new Set(); this.above.set(node, mine); }
    if (pusher === null) return;
    const add = [pusher, ...(this.above.get(pusher) ?? [])].filter((x) => x !== node && !mine!.has(x));
    if (!add.length) return;
    for (const x of add) mine.add(x);
    for (const [n, set] of this.above) if (set.has(node)) for (const x of add) if (x !== n) set.add(x);
  }
  /** The via an item is (its copper or its hole), or -1. */
  private viaOf(it: RItem): number {
    if (it.prim < 0 || (it.kind !== 'via' && it.kind !== 'hole')) return -1;
    return this.doc.prims[it.prim]?.kind === 'via' ? it.prim : -1;
  }
  private pushable(prim: number): boolean {
    const v = this.doc.prims[prim];
    if (!this.o.vias || !v || v.kind !== 'via' || v.locked || this.frozen.has(`v${prim}`) || this.movedVias.has(prim)) return false;
    return !('component' in v && (v as { component?: number }).component !== undefined && (v as { component?: number }).component !== NO_NET);
  }
  /** An item no longer where the world has it: a track of a line moved, a via moved. */
  private gone(S: LayerState, it: RItem): boolean {
    const k = S.owner.get(it.id);
    if (k !== undefined && S.moved.has(k)) return true;
    const v = this.viaOf(it);
    return v >= 0 && this.movedVias.has(v);
  }
  /** An item that gives way (it is pushed in its turn) and so is not gone round. */
  private yields(S: LayerState, it: RItem): boolean {
    if (it.movable) return !this.frozen.has(this.fk(S, this.lineFor(S, it)));
    const v = this.viaOf(it);
    return v >= 0 && this.pushable(v);
  }
  private partnerOf(net: number): number {
    if (net === NO_NET) return NO_NET;
    let p = this.partners.get(net);
    if (p === undefined) {
      const pr = pairOfNet(this.doc, net);
      p = pr ? pr.partner : NO_NET;
      this.partners.set(net, p);
      if (pr) this.pairMax = Math.max(this.pairMax, pairRule(this.doc, this.w0.layer, pr.pair).maxGap);
    }
    return p;
  }
  /** The gap two lines of a differential pair run at where they run together (nothing when they do not). */
  private spacing(S: LayerState, ka: string, kb: string): number {
    const key = `${S.w.layer}:${ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`}`;
    let s = this.spacings.get(key);
    if (s !== undefined) return s;
    const la = S.lines.get(ka)!, lb = S.lines.get(kb)!;
    s = Infinity;
    for (let i = 1; i < la.pts.length; i++) for (let j = 1; j < lb.pts.length; j++) {
      s = Math.min(s, distance({ t: 'seg', a: la.pts[i - 1]!, b: la.pts[i]!, r: la.width / 2 }, { t: 'seg', a: lb.pts[j - 1]!, b: lb.pts[j]!, r: lb.width / 2 }));
    }
    if (!(s <= this.pairMax + 1)) s = 0;
    this.spacings.set(key, s);
    return s;
  }
  /** The gap a line keeps from another line: the rule's, or their own where they are a pair running together. */
  private gapLines(S: LayerState, ka: string, kb: string, probe: RItem): number {
    const la = S.lines.get(ka)!, lb = S.lines.get(kb)!;
    const base = S.w.gap(la.net, probe);
    return this.partnerOf(la.net) === lb.net && lb.net !== NO_NET ? Math.max(base, this.spacing(S, ka, kb) - 1) : base;
  }
  private itemsOf(S: LayerState, k: string, pts: Vec2[]): RItem[] {
    const l = S.lines.get(k)!;
    return pts.slice(1).map((b, i) => S.w.virtual({ layer: S.w.layer, a: pts[i]!, b, width: l.width, net: l.net }, 'track', false));
  }
  /** How near the route a line lay before anything moved. */
  private nearRoute(S: LayerState, k: string): number {
    const key = this.fk(S, k);
    let d = this.nears.get(key);
    if (d === undefined) {
      const l = S.lines.get(k)!;
      d = Infinity;
      for (const p of S.given) for (let i = 1; i < l.pts.length; i++) d = Math.min(d, distance(p.g, { t: 'seg', a: l.pts[i - 1]!, b: l.pts[i]!, r: l.width / 2 }));
      if (d === Infinity) d = 0;
      this.nears.set(key, d);
    }
    return d;
  }
  /** Whether two lines, as they now run, lie nearer each other than they may. */
  private tooNear(S: LayerState, ka: string, kb: string): boolean {
    const a = S.shapes.get(ka) ?? this.itemsOf(S, ka, S.lines.get(ka)!.pts), b = S.shapes.get(kb) ?? this.itemsOf(S, kb, S.lines.get(kb)!.pts);
    if (!a.length || !b.length || !S.w.blocks(a[0]!.net, b[0]!)) return false;
    const need = this.gapLines(S, ka, kb, b[0]!) - TOL;
    return a.some((p) => b.some((q) => overlap(grow(p, need + TOL), q) && distance(p.g, q.g) < need));
  }
  private setLine(S: LayerState, k: string, pts: Vec2[]): void { S.moved.set(k, pts); S.shapes.set(k, this.itemsOf(S, k, pts)); }

  /* ── the run ── */
  run(): ShoveResult {
    const fail = (why: string): ShoveResult => ({ ok: false, shoved: [], vias: [], why });
    // (the reason given is the first thing that would not move: what the route meets after that is only its consequence)
    let why = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      this.reset();
      const r = this.once();
      if (r === true) return this.result();
      why ||= r.why;
      if (r.fatal || !r.freeze || this.frozen.has(r.freeze)) return fail(why);
      this.frozen.add(r.freeze);
      if (Date.now() - this.t0 > this.budget) return fail('too much to push');
    }
    return fail(why || 'no room to push');
  }

  private result(): ShoveResult {
    const shoved: ShoveResult['shoved'] = [];
    for (const S of this.states.values()) for (const [k, pts] of S.moved) {
      const l = S.lines.get(k)!;
      if (pts.length === l.pts.length && pts.every((p, i) => same(p, l.pts[i]!))) continue;
      shoved.push({ line: l, pts, layer: S.w.layer });
    }
    const vias: PushedVia[] = [...this.movedVias.values()].map((v) => ({ prim: v.prim, at: v.at, to: v.to, diameter: v.diameter, net: v.net, dragged: [] }));
    return { ok: true, shoved, vias };
  }

  /** Fixed copper a shape of `net` lies too near on a layer (what stands, what was held, the vias that may not move). */
  private fixedHit(S: LayerState, net: number, g: Geom, box: BBox): RItem | null {
    for (const it of S.w.tree.search(grow(box, S.w.maxGap + 1))) {
      if (!S.w.blocks(net, it) || this.o.skip?.(it) || this.gone(S, it) || this.yields(S, it)) continue;
      if (distance(g, it.g) < S.w.gap(net, it) - TOL) return it;
    }
    return null;
  }

  private once(): true | Fail {
    const queue: Job[] = [];
    for (const S of this.states.values()) {
      for (const p of S.given) if (this.fixedHit(S, p.net, p.g, p)) return { why: 'a fixed object is in the way', fatal: true };
      if (S.given.length) queue.push({ layer: S.w.layer, items: S.given, key: null, node: null });
    }
    const later = (S: LayerState, k: string) => {
      const at = queue.findIndex((j) => j.layer === S.w.layer && j.key === k);
      if (at >= 0) queue.splice(at, 1);
      queue.push({ layer: S.w.layer, items: null, key: k, node: this.fk(S, k) });
    };
    let n = 0;
    while (queue.length) {
      if (++n > 600 || Date.now() - this.t0 > this.budget) return { why: 'too much to push', fatal: true };
      const job = queue.shift()!;
      const S = this.state(job.layer);
      if (!S) continue;
      const items = job.key !== null ? S.shapes.get(job.key) ?? [] : job.items!;
      const { lines, vias } = this.hits(S, items, job.key, job.node);
      for (const prim of vias) {
        if (this.movedVias.has(prim)) continue;
        const r = this.pushVia(prim, job.node, queue, later);
        if (r !== true) return r;
      }
      const done: string[] = [];
      for (const k of lines) {
        // Two moved lines that meet with nothing yet settled between them: the one that lay nearer the route stays
        if (job.key !== null && S.moved.has(k) && !this.keepsOff(this.fk(S, k), job.node!) && this.nearRoute(S, k) < this.nearRoute(S, job.key)) {
          this.under(job.node!, this.fk(S, k));
          const before = S.moved.get(job.key);
          const r = this.pushLine(S, job.key);
          if (r !== true) return r;
          if (S.moved.get(job.key) !== before) later(S, job.key);
          break;
        }
        this.under(this.fk(S, k), job.node);
        // (a line moved a moment ago for the same reason, nearer the pusher, that now lies on this one: this one gives way to it at once)
        for (const m of done) if (!this.keepsOff(this.fk(S, m), this.fk(S, k)) && this.tooNear(S, m, k)) this.under(this.fk(S, k), this.fk(S, m));
        const before = S.moved.get(k);
        const r = this.pushLine(S, k);
        if (r !== true) return r;
        if (S.moved.get(k) !== before) { later(S, k); done.push(k); }
      }
    }
    // The route itself clear of everything as it now stands
    for (const S of this.states.values()) for (const p of S.given) {
      for (const it of S.w.tree.search(grow(p, S.w.maxGap + 1))) {
        if (!S.w.blocks(p.net, it) || this.o.skip?.(it) || this.gone(S, it)) continue;
        if (distance(p.g, it.g) < S.w.gap(p.net, it) - TOL) return { why: 'pushed copper still in the way', fatal: true };
      }
      for (const shape of S.shapes.values()) for (const q of shape) {
        if (S.w.blocks(p.net, q) && overlap(grow(p, S.w.maxGap + 1), q) && distance(p.g, q.g) < S.w.gap(p.net, q) - TOL) return { why: 'pushed copper still in the way', fatal: true };
      }
    }
    return true;
  }

  /**
   * The lines and vias that copper newly put down lies too near: those that have not moved, and those moved, but for
   * the ones this copper itself keeps off (those are not its to move).
   * The lines come in the order they are to be moved: those already moved before those not (they stand between), of
   * those the ones that keep off least first (they are nearest the route), then nearest first from where the copper
   * starts: a line the route's tip pokes through goes round the tip before the lines beyond it are looked at.
   */
  private hits(S: LayerState, items: RItem[], from: string | null, node: string | null): { lines: string[]; vias: Set<number> } {
    const found = new Map<string, number>(), vias = new Set<number>();
    if (from !== null) this.partnerOf(S.lines.get(from)!.net);
    const base = items.find((p) => p.seg)?.seg!.a ?? null;
    const far = (g: Geom) => (base ? distance({ t: 'circle', c: base, r: 0 }, g) : 0);
    const note = (k: string, d: number) => { const was = found.get(k); if (was === undefined || d < was) found.set(k, d); };
    for (const p of items) {
      const box = grow(p, S.w.maxGap + this.pairMax + 1);
      for (const it of S.w.tree.search(box)) {
        if (!S.w.blocks(p.net, it) || this.o.skip?.(it) || this.gone(S, it)) continue;
        const v = this.viaOf(it);
        if (v >= 0) { if (this.pushable(v) && distance(p.g, it.g) < S.w.gap(p.net, it) - TOL) vias.add(v); continue; }
        if (!it.movable) continue;
        const k = this.lineFor(S, it);
        if (k === from || this.frozen.has(this.fk(S, k))) continue;
        const need = from !== null ? this.gapLines(S, from, k, it) : S.w.gap(p.net, it);
        if (distance(p.g, it.g) < need - TOL) note(k, far(it.g));
      }
      for (const [k, shape] of S.shapes) {
        if (k === from || (node !== null && this.keepsOff(node, this.fk(S, k)))) continue;
        for (const q of shape) {
          if (!S.w.blocks(p.net, q) || !overlap(box, q)) continue;
          const need = from !== null ? this.gapLines(S, from, k, q) : S.w.gap(p.net, q);
          if (distance(p.g, q.g) < need - TOL) note(k, far(q.g));
        }
      }
    }
    const order = (k: string) => (S.moved.has(k) ? this.above.get(this.fk(S, k))?.size ?? 0 : 1e6);
    return { lines: [...found].sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).map(([k]) => k), vias };
  }

  /* ── a line ── */
  /** Everything a line has to keep off that does not come from the board as it stands: what pushes, and what was moved. */
  private extras(S: LayerState, k: string): { it: RItem; gap: number }[] {
    const l = S.lines.get(k)!, out: { it: RItem; gap: number }[] = [];
    this.partnerOf(l.net);
    for (const p of S.given) if (S.w.blocks(l.net, p)) out.push({ it: p, gap: S.w.gap(l.net, p) });
    const node = this.fk(S, k);
    for (const [k2, shape] of S.shapes) {
      if (k2 === k || !shape.length || !this.keepsOff(node, this.fk(S, k2)) || !S.w.blocks(l.net, shape[0]!)) continue;
      const g = this.gapLines(S, k, k2, shape[0]!);
      for (const q of shape) out.push({ it: q, gap: g });
    }
    for (const mv of this.movedVias.values()) {
      const m = mv.items.get(S.w.layer);
      if (m && this.keepsOff(node, `v${mv.prim}`) && S.w.blocks(l.net, m.it)) out.push({ it: m.it, gap: m.orig ? S.w.gap(l.net, m.orig) : S.w.gap(l.net, m.it) });
    }
    return out;
  }

  private pushLine(S: LayerState, k: string): true | Fail {
    const l = S.lines.get(k)!, cur = S.moved.get(k) ?? l.pts;
    const hold: Fail = { why: 'no room to push', freeze: this.fk(S, k) };
    const say = (why: string) => { this.o.trace?.(`line ${this.fk(S, k)} net ${l.net} [${cur.map((p) => `${p.x / 1e4},${p.y / 1e4}`).join(' ')}]: ${why}`); return hold; };
    const tries = (S.tries.get(k) ?? 0) + 1;
    S.tries.set(k, tries);
    if (tries > 12) return { ...say('led round too many times'), why: 'too much to push' };
    const own = new Set(l.items.map((x) => x.id));
    const stands = (it: RItem) => S.w.blocks(l.net, it) && !own.has(it.id) && !this.o.skip?.(it) && !this.gone(S, it) && !this.yields(S, it);
    const extras = this.extras(S, k);
    const reach = l.width + S.w.maxGap + this.pairMax;
    // Where it lies too near something
    let vbox = null as BBox | null;
    for (let i = 1; i < cur.length; i++) {
      const g: Geom = { t: 'seg', a: cur[i - 1]!, b: cur[i]!, r: l.width / 2 };
      const sb = grow(boxPts([cur[i - 1]!, cur[i]!]), reach);
      const near = (it: RItem, gap: number) => { if (overlap(sb, it) && distance(g, it.g) < gap - TOL) vbox = join(vbox, meetBox(grow(it, reach), sb)); };
      for (const e of extras) near(e.it, e.gap);
      if (S.moved.has(k)) for (const it of S.w.tree.search(sb)) if (stands(it)) near(it, S.w.gap(l.net, it));
    }
    if (!vbox) return true;
    for (const wide of [1, 2.5, 6]) {
      const win = grow(vbox, wide * (4 * reach + mil(20)));
      const far = grow(win, reach);
      const obst: { g: Geom; gap: number }[] = [];
      for (const it of S.w.tree.search(far)) if (stands(it)) obst.push({ g: it.g, gap: S.w.gap(l.net, it) });
      for (const e of extras) if (overlap(far, e.it)) obst.push({ g: e.it.g, gap: e.gap });
      // The hulls the line is led round, at its gap; and the same less the tolerance: inside those it is in the way
      const round: Ring[] = [], hard: Ring[] = [];
      for (const ob of obst) { const R = l.width / 2 + ob.gap; round.push(...hullRings(ob.g, R)); hard.push(...hullRings(ob.g, R - TOL)); }
      const origin = { x: win.minX, y: win.minY };
      const viol = insideRuns(cur, unite(hard, origin));
      if (!viol.length) return true;
      const last = cur.length - 1;
      if (viol.some(([a, b]) => a <= 1e-6 || b >= last - 1e-6)) return say('an end of it is in the way');
      // Stretches in the way that lie close together are one stretch; and, as a second way, all of them are one:
      // a line that goes round the route's old tip and back has to be lifted over the route's new stretch as a whole
      const pad = 2 * (l.width + S.w.maxGap), apart: [number, number][] = [];
      for (const v of viol) { const t = apart.at(-1); if (t && advance(cur, t[1], 2 * pad) >= v[0]) t[1] = v[1]; else apart.push([v[0], v[1]]); }
      const ways = apart.length > 1 ? [apart, [[apart[0]![0], apart.at(-1)![1]] as [number, number]]] : [apart];
      const F = unite(round, origin);
      const pushing = extras.filter((e) => overlap(far, e.it)).map((e) => ({ g: e.it.g, reach: e.gap + l.width / 2 }));
      let best: Vec2[] | null = null, cost = Infinity;
      for (const todo of ways) {
        const r = this.lead(S, k, cur, F, todo, win, own, pushing);
        if (!r || r.cost >= cost) continue;
        const pts = r.pts;
        if (obst.some((ob) => pts.slice(1).some((b, i) => distance({ t: 'seg', a: pts[i]!, b, r: l.width / 2 }, ob.g) < ob.gap - TOL))) { this.why = 'the way round is not clear'; continue; }
        best = pts; cost = r.cost;
      }
      if (best) { this.setLine(S, k, best); return true; }
      this.o.trace?.(`  window x${wide}: ${this.why}; in the way at ${JSON.stringify(viol.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]))}`);
    }
    return say('no way round');
  }

  /** The line with each of the stretches `todo` led round the hulls, and what that way costs (its length; a way that cuts another line in two costs beyond any length). Null: no way in this window. */
  private why = '';
  private lead(S: LayerState, k: string, cur: Vec2[], F: Region, todo: [number, number][], win: BBox, own: Set<number>, pushing: { g: Geom; reach: number }[]): { pts: Vec2[]; cost: number } | null {
    const l = S.lines.get(k)!, node = this.fk(S, k);
    const last = cur.length - 1, pad = 2 * (l.width + S.w.maxGap);
    const inWin = (p: Vec2) => p.x >= win.minX && p.x <= win.maxX && p.y >= win.minY && p.y <= win.maxY;
    // The way round keeps to the side of what pushes (see the head of this file)
    const stray = l.width + S.w.maxGap;
    const keeps = (p: Vec2) => pushing.some((ob) => distance({ t: 'circle', c: p, r: 0 }, ob.g) <= ob.reach + stray);
    // The other lines that give way. A way round that crosses one of them twice only pushes it on; one that crosses it
    // once cuts it in two, and it could only follow by going round an end of this line: such a way is the last choice.
    const others = new Map<string, { a: Vec2; b: Vec2 }[]>();
    const other = (k2: string, seg: { a: Vec2; b: Vec2 }) => { const list = others.get(k2); if (list) list.push(seg); else others.set(k2, [seg]); };
    for (const it of S.w.tree.search(win)) if (it.movable && it.seg && !own.has(it.id) && S.w.blocks(l.net, it) && !this.gone(S, it)) other(this.lineFor(S, it), it.seg);
    for (const [k2, shape] of S.shapes) if (k2 !== k && !this.keepsOff(node, this.fk(S, k2))) for (const q of shape) if (q.seg && S.w.blocks(l.net, q)) other(k2, q.seg);
    const cuts = (path: Vec2[]) => {
      let n = 0;
      for (const segs of others.values()) { let c = 0; for (let i = 1; i < path.length; i++) for (const o of segs) if (crosses(path[i - 1]!, path[i]!, o.a, o.b)) c++; if (c % 2) n++; }
      return n;
    };
    const on = meets(cur, F);
    let pts = cur, cost = 0;
    for (let j = todo.length - 1; j >= 0; j--) {
      const [v0, v1] = todo[j]!;
      // Off the line where it goes into the hulls and back on where it comes out (where it runs along them: where it leaves their edge)
      const lo = j > 0 ? todo[j - 1]![1] : 0, hi = j + 1 < todo.length ? todo[j + 1]![0] : last;
      let u0 = Math.max(...on.filter((u) => u <= v0 + 1e-9 && u >= lo), -1), u1 = Math.min(...on.filter((u) => u >= v1 - 1e-9 && u <= hi), Infinity);
      if (u0 < 0) u0 = Math.max(lo, advance(cur, v0, -pad));
      if (u1 === Infinity) u1 = Math.min(hi, advance(cur, v1, pad));
      const A = pointAt(cur, u0), B = pointAt(cur, u1);
      const from = nearest(F, A), to = nearest(F, B);
      if (!from || !to || from.ring !== to.ring || from.d > TOL + 4 || to.d > TOL + 4) { this.why = !from || !to ? 'no outline' : from.ring !== to.ring ? 'it goes in by one outline and out by another' : `it does not start on the outline (${Math.round(from.d)}, ${Math.round(to.d)} off, at ${u0.toFixed(3)} and ${u1.toFixed(3)})`; return null; }
      let best: Vec2[] | null = null, score = Infinity;
      for (const dir of [1, -1] as const) {
        const round = walk(F, from, to, dir).slice(1, -1);
        const path = [A, ...round, B];
        if (!path.every(inWin) || !round.every(keeps)) continue;
        const s = cuts(path) * 1e12 + pathLength(path);
        if (s < score) { score = s; best = path; }
      }
      if (!best) { this.why = 'both ways round leave the window or the side of what pushes'; return null; }
      cost += score;
      pts = [...pts.slice(0, Math.floor(u0) + 1), ...best, ...pts.slice(Math.ceil(u1))];
    }
    pts = tidy(pts);
    if (pts.length < 2 || !same(pts[0]!, cur[0]!) || !same(pts.at(-1)!, cur[last]!)) { this.why = 'its ends would move'; return null; }
    for (let i = 1; i < pts.length; i++) for (let j = i + 2; j < pts.length; j++) if (crosses(pts[i - 1]!, pts[i]!, pts[j - 1]!, pts[j]!)) { this.why = 'it would cross itself'; return null; }
    return { pts, cost };
  }

  /* ── a via ── */
  /** The signal layers a via has copper on, the first world's own first. */
  private span(v: { layerStart: LayerId; layerEnd: LayerId }): LayerId[] {
    const stack = this.doc.board.copperStack;
    let i0 = stack.indexOf(v.layerStart), i1 = stack.indexOf(v.layerEnd);
    if (i0 < 0) i0 = 0;
    if (i1 < 0) i1 = stack.length - 1;
    const out = stack.slice(Math.min(i0, i1), Math.max(i0, i1) + 1).filter(isSignal);
    return out.includes(this.w0.layer) ? [this.w0.layer, ...out.filter((l) => l !== this.w0.layer)] : out;
  }

  private pushVia(prim: number, pusher: string | null, queue: Job[], later: (S: LayerState, k: string) => void): true | Fail {
    const v = this.doc.prims[prim]!;
    const hold: Fail = { why: 'a via in the way cannot move', freeze: `v${prim}` };
    if (v.kind !== 'via') return hold;
    const at = this.w0.pending.vias.get(prim) ?? v.at, node = `v${prim}`;
    this.under(node, pusher);
    const layers = this.span(v).map((l) => this.state(l)).filter((s): s is LayerState => !!s);
    // What comes with it, and what holds it
    const attached: { S: LayerState; k: string; first: boolean }[] = [];
    const origs = new Map<LayerId, RItem>();
    for (const S of layers) {
      for (const it of S.w.tree.search({ minX: at.x - 2, minY: at.y - 2, maxX: at.x + 2, maxY: at.y + 2 })) {
        if (it.prim === prim) { if (it.kind === 'via') origs.set(S.w.layer, it); continue; }
        if (it.net !== v.net || it.kind === 'hole' || it.kind === 'edge' || it.kind === 'keepout') continue;
        const ends = it.seg && (same(it.seg.a, at) || same(it.seg.b, at));
        if (it.kind === 'track' && it.movable && ends) {
          const k = this.lineFor(S, it);
          if (this.frozen.has(this.fk(S, k))) return hold;
          const pts = S.moved.get(k) ?? S.lines.get(k)!.pts;
          const first = same(pts[0]!, at);
          if (!first && !same(pts.at(-1)!, at)) return hold;
          if (!attached.some((a) => a.S === S && a.k === k)) attached.push({ S, k, first });
        } else if (it.kind === 'route' ? false : distance({ t: 'circle', c: at, r: 0 }, it.g) <= 1) return hold;
      }
    }
    // Out of the way of everything on every layer, by the least move: the worst of what it lies too near, put right, and again
    const radius = (S: LayerState) => { const o = origs.get(S.w.layer); return o && o.g.t === 'circle' ? o.g.r : v.diameter / 2; };
    const ownIds = new Set<number>();
    for (const a of attached) for (const x of a.S.lines.get(a.k)!.items) ownIds.add(x.id);
    let pos = at;
    const limit = 6 * v.diameter + 4 * this.w0.maxGap;
    let settled = false;
    for (let round = 0; round < 24 && !settled; round++) {
      let worst = 0, mx = 0, my = 0;
      for (const S of layers) {
        const r = radius(S), circle: Geom = { t: 'circle', c: pos, r };
        const box = grow({ minX: pos.x - r, minY: pos.y - r, maxX: pos.x + r, maxY: pos.y + r }, S.w.maxGap + S.w.holeGap + 1);
        const see = (g: Geom, need: number, from: Geom = circle) => {
          const d = distance(from, g);
          if (d >= need - 1) return;
          const by = need + 2 - d;
          if (by <= worst) return;
          const q = nearestOn(g, pos);
          let nx = pos.x - q.x, ny = pos.y - q.y, len = Math.hypot(nx, ny);
          if (len < 1) { if (g.t === 'seg') { nx = -(g.b.y - g.a.y); ny = g.b.x - g.a.x; } else { nx = 1; ny = 0; } len = Math.hypot(nx, ny) || 1; }
          worst = by; mx = (nx / len) * by; my = (ny / len) * by;
        };
        for (const p of S.given) if (S.w.blocks(v.net, p)) see(p.g, origs.has(S.w.layer) ? S.w.gap(p.net, origs.get(S.w.layer)!) : S.w.gap(v.net, p));
        for (const [k2, shape] of S.shapes) if (this.keepsOff(node, this.fk(S, k2))) for (const q of shape) if (S.w.blocks(v.net, q) && overlap(box, q)) see(q.g, S.w.gap(v.net, q));
        for (const mv of this.movedVias.values()) { const m = mv.items.get(S.w.layer); if (m && S.w.blocks(v.net, m.it)) see(m.it.g, S.w.gap(v.net, m.it)); }
        for (const it of S.w.tree.search(box)) {
          if (it.prim === prim || ownIds.has(it.id) || this.o.skip?.(it) || this.gone(S, it)) continue;
          // (any two holes keep the Hole To Hole Clearance, whatever their nets)
          if (it.kind === 'hole' && v.hole > 0 && S.w.holeGap > 0 && !(this.viaOf(it) >= 0 && this.pushable(this.viaOf(it)))) see(it.g, S.w.holeGap, { t: 'circle', c: pos, r: v.hole / 2 });
          if (!S.w.blocks(v.net, it) || this.yields(S, it)) continue;
          see(it.g, S.w.gap(v.net, it));
        }
      }
      if (worst <= 0) { settled = true; break; }
      pos = { x: Math.round(pos.x + mx), y: Math.round(pos.y + my) };
      if (Math.hypot(pos.x - at.x, pos.y - at.y) > limit) return hold;
    }
    if (!settled || same(pos, at)) return hold;
    const mv: MovedVia = { prim, at, to: pos, net: v.net, diameter: v.diameter, items: new Map() };
    this.movedVias.set(prim, mv);
    for (const S of layers) {
      const r = radius(S);
      const it: RItem = { ...S.w.virtual({ layer: S.w.layer, a: pos, b: pos, width: 2 * r, net: v.net }), kind: 'via' };
      mv.items.set(S.w.layer, { it, orig: origs.get(S.w.layer) ?? null });
      queue.push({ layer: S.w.layer, items: [it], key: null, node });
    }
    // Its tracks come with it, and are led clear of what they now lie on
    for (const a of attached) {
      const cur = a.S.moved.get(a.k) ?? a.S.lines.get(a.k)!.pts;
      this.under(this.fk(a.S, a.k), node);
      this.setLine(a.S, a.k, dragEnd(cur, a.first, pos, this.o.dirs));
      const r = this.pushLine(a.S, a.k);
      if (r !== true) return hold;
      later(a.S, a.k);
    }
    return true;
  }
}

/**
 * Push what `pushers` lie on out of their way: the free tracks, and with `vias` the free vias.
 * The pushers are the route's copper on the first world's layer (`also`: its copper on others).
 */
export function shove(w: RouteWorld, pushers: RItem[], o: ShoveOptions = { dirs: 8 }): ShoveResult {
  return new Shover(w, pushers, o).run();
}
