/**
 * Route › Auto Route and Route › Fanout. The autorouter takes the connections asked for,
 * shortest first, and routes each over every signal layer at once (AutoRoute On Multiple Layers:
 * a grid search that changes layer by a via where one clears every layer), at the net's Width
 * rule and Routing Via Style; what it has routed blocks what comes after, until a connection
 * can't get through: then the routes in its way are ripped up and routed again after it (rip-up
 * and retry). Copper already on the board is never ripped up. Connections it can't complete are
 * reported. It yields between connections, so it can be paused and stopped.
 *
 * Fanout: each surface-mount pad that has a net and nothing on it gets a short track out to a
 * via, diagonally away from its component's centre (the other diagonals, then straight out, then
 * further, when that is blocked).
 */
import { pointInPoly, type Vec2 } from '../core/geom';
import { L, isSignal, type LayerId } from './layers';
import { NO_NET, type PcbDocument, type PcbPad, type PcbPrim, type PcbTrack, type PcbVia } from './pcb';
import { checkCopper, clearanceGap, connections, ruleFor, widthOnLayer, type Connection } from './drc';
import { diffPairsOf, pairRule } from './diffPairs';
import { ruleEnabled, ruleKind, ruleLength } from '../formats/altium/rules';
import { RouteWorld, multiLayerRoute, noPending, type Dirs, type RouteGuide, type VTrack, type VVia } from './router';
import type { TrackFields } from '../formats/altium/pcbdoc';
import type { ViaFields } from './pcbEdit';
import { breathe } from '../core/breathe';
import { mil } from '../core/units';
import { narrowed, routePair } from './pairRoute';
import { ReturnCost, type NetCost } from './returnCost';
import { Contest } from './contest';
import { boxPts } from './router';
import { atBoardEdge } from './boardEdge';

export const probeTrack = (net: number, layer: LayerId = L.TOP): PcbTrack => ({ kind: 'track', src: { storage: 'Tracks6', index: -1 }, layer, a: { x: 0, y: 0 }, b: { x: 0, y: 0 }, width: 0, net, component: NO_NET, polygon: NO_NET, locked: false, keepout: false });
const probeVia = (net: number, at: Vec2 = { x: 0, y: 0 }, diameter = 0, hole = 0): PcbVia => ({ kind: 'via', src: { storage: 'Vias6', index: -1 }, at, diameter, hole, layerStart: L.TOP, layerEnd: L.BOTTOM, net, locked: false });

/** The width and via a net routes with (the rules' preferred). */
export function netRouting(doc: PcbDocument, net: number): { width: number; via: { diameter: number; hole: number } } {
  const w = ruleFor(doc, 'Width', probeTrack(net)), v = ruleFor(doc, 'RoutingVias', probeVia(net));
  return { width: w ? ruleLength(w, 'PREFEREDWIDTH', '10mil') : 100_000, via: { diameter: v ? ruleLength(v, 'WIDTH', '50mil') : 500_000, hole: v ? ruleLength(v, 'HOLEWIDTH', '28mil') : 280_000 } };
}

/** A net's preferred width on each of these layers: a Width rule may keep one of its own for a layer (an impedance's), or be for one layer alone. */
export function netWidths(doc: PcbDocument, net: number, layers: LayerId[]): number[] {
  return layers.map((l) => { const w = ruleFor(doc, 'Width', probeTrack(net, l)); return w ? widthOnLayer(w, l).pref : 100_000; });
}
/** The narrowest a net's Width rule lets it be on a layer. */
const leastWidth = (doc: PcbDocument, net: number, layer: LayerId, width: number) => { const w = ruleFor(doc, 'Width', probeTrack(net, layer)); return w ? Math.min(width, widthOnLayer(w, layer).min) : width; };

/** A pair for the autorouter: its nets, and the width of its tracks and the space between them on a layer. */
export interface PairJob { p: number; n: number; at: (layer: LayerId) => { width: number; gap: number } }
/** The board's differential pairs as their rules have them routed: the pair rule's widths and gaps layer by layer, the widths within what the nets' Width rule allows there. */
export function boardPairs(doc: PcbDocument): PairJob[] {
  const index = (name: string) => doc.nets.findIndex((n) => n.name.toLowerCase() === name.toLowerCase());
  return diffPairsOf(doc).map((d): PairJob => {
    const p = index(d.pos), n = index(d.neg);
    return { p, n, at: (l) => { const r = pairRule(doc, l, d), w = ruleFor(doc, 'Width', probeTrack(p, l)), lim = w ? widthOnLayer(w, l) : null; return { width: lim ? Math.min(lim.max, Math.max(lim.min, r.width)) : r.width, gap: r.gap }; } };
  }).filter((x) => x.p >= 0 && x.n >= 0);
}

export interface RouteJob { cancelled: boolean; paused: boolean }
export interface AutorouteResult {
  tracks: TrackFields[]; vias: ViaFields[]; routed: number; failed: Connection[]; ms: number; ripped: number; passes: number;
  /** Connections necked down at a pad (with `verify`). */
  necked: number;
  /** Differential pairs routed as one, their two tracks side by side at the pair's gap (with `pairs`). */
  coupled: number;
  /** Routes given a better way for their return current once everything was there (with `returns`). */
  bettered: number;
  /** Vias of a plane's or a pour's net set beside layer changes for the return current (with `returns`), and layer changes that had no room for one. */
  wayBack: number; noWayBack: number;
}

const padAt = (doc: PcbDocument, at: Vec2, net: number): PcbPad | undefined =>
  doc.prims.find((p): p is PcbPad => p.kind === 'pad' && p.net === net && Math.abs(p.at.x - at.x) < 2 && Math.abs(p.at.y - at.y) < 2);

interface Routed { tracks: VTrack[]; vias: VVia[]; via: { diameter: number; hole: number }; layerSpan: [LayerId, LayerId]; /** Where it changes layer, from which to which. */ hops?: { at: Vec2; from: LayerId; to: LayerId }[]; necked?: boolean; /** Routed with its pair's other net: the two go and are ripped up together. */ mate?: number }

/** A pad as copper of no net, for a connection that is to keep off it. */
function shadowOf(p: PcbPad, layers: LayerId[]): VTrack[] {
  const w = Math.min(p.top.w, p.top.h), run = (Math.max(p.top.w, p.top.h) - w) / 2, turn = ((p.rotation ?? 0) * Math.PI) / 180 + (p.top.h > p.top.w ? Math.PI / 2 : 0), d = { x: run * Math.cos(turn), y: run * Math.sin(turn) };
  return layers.filter((l) => p.layer === L.MULTI || p.layer === l).map((layer) => ({ layer, a: { x: Math.round(p.at.x - d.x), y: Math.round(p.at.y - d.y) }, b: { x: Math.round(p.at.x + d.x), y: Math.round(p.at.y + d.y) }, width: w, net: NO_NET }));
}

/** Each connection is ripped up at most this often (so the router can't go round in circles). */
const MAX_RIPS = 3;
/** A route whose return path costs more than this is looked at again at the end. */
const AGAIN = mil(100);
/** A layer change's return via stands within this of it, as the EMC check asks. */
const BESIDE = mil(118);
/** Passes over what is still unrouted. */
const MAX_PASSES = 4;
/** A run that negotiates ends when it has got no further in so many passes. */
const STUCK = 20;

/** Where a via of a net fits beside a layer change: as near as it clears everything on every layer, on the net's copper (`on`), its hole clear of every other. */
function besideVia(doc: PcbDocument, all: LayerId[], net: number, beside: Vec2, diameter: number, fixed: { tracks: VTrack[]; vias: VVia[] }, on: (at: Vec2) => boolean): { at: Vec2; diameter: number; hole: number } | null {
  const via = netRouting(doc, net).via, worlds = all.map((l) => new RouteWorld(doc, l, noPending(), fixed)), w0 = worlds[0]; if (!w0) return null;
  const outline = doc.board.outline, holes = w0.items.flatMap((it) => (it.g.t !== 'circle' ? [] : it.kind === 'hole' ? [{ c: it.g.c, r: it.g.r }] : it.kind === 'route' ? [{ c: it.g.c, r: (it.g.r * via.hole) / via.diameter }] : [])), pads = doc.prims.filter((p): p is PcbPad => p.kind === 'pad' && p.net === net);
  // First so far that the holes the two make in a plane or pour stay two (one long one would be a gap for the tracks beside
  // it), then with room for solder mask between them, then as near as the clearances let it
  for (const [apart, more] of [[mil(52), mil(8)], [0, mil(8)], [0, 0]] as const) for (let d = (diameter + via.diameter) / 2 + 2 * more; d <= BESIDE; d += mil(5)) for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12, at = { x: Math.round(beside.x + d * Math.cos(a)), y: Math.round(beside.y + d * Math.sin(a)) };
    if (!on(at) || (outline.length > 2 && !pointInPoly(at, outline))) continue;
    if (holes.some((h) => Math.hypot(h.c.x - at.x, h.c.y - at.y) < h.r + via.hole / 2 + Math.max(w0.holeGap, mil(5), apart))) continue;
    // (not in a pad of its own net)
    if (pads.some((p) => Math.hypot(p.at.x - at.x, p.at.y - at.y) < Math.max(p.top.w, p.top.h) / 2 + via.diameter / 2)) continue;
    if (worlds.some((w) => w.viaHit(net, at, via.diameter + 2 * more))) continue;
    return { at, ...via };
  }
  return null;
}

/**
 * Route these connections (all the board's when none are given), shortest first. A connection
 * that can't get through is tried again ignoring what this run has routed: the routes in its way
 * are ripped up, it takes its way, and they go back in the queue to be routed again (each at most
 * a few times, over a few passes) — rip-up and retry [est: AD17's Situs router does it its own way].
 * Copper that was on the board stays where it is.
 */
export async function autoroute(doc: PcbDocument, conns: Connection[] = connections(doc), o: {
  dirs?: Dirs; job?: RouteJob; progress?: (done: number, of: number) => void; ripUp?: boolean; layers?: LayerId[]; guide?: RouteGuide;
  /** ActiveRoute's: each connection on one layer, no vias; its guide (lane and escapes) and the layers it tries first. */
  noVias?: boolean; guideFor?: (c: Connection) => RouteGuide | undefined; layersFor?: (c: Connection) => LayerId[];
  /**
   * A routing plan's (model/planRoute): the order the connections go in (lower first, the shorter first among equals),
   * and how each is to be routed: the layers its net should keep to (the others cost more), its vias free, few (dear) or none,
   * and a width other than its rule's preferred one (a second try at the narrowest the rule allows).
   */
  rank?: (c: Connection) => number; how?: (c: Connection) => { layers?: LayerId[]; vias?: 'free' | 'few' | 'none'; width?: number } | undefined;
  /**
   * A route is taken only when it keeps its clearances as it is drawn. The search lets a track leave the pad it starts on
   * and reach the one it ends on whatever stands beside them, so a track wider than its pad can come too near the pad's
   * neighbours: such a route is tried necked down at that pad (as wide as the pad is narrow, not below the Width rule's
   * minimum, for the pad's length and a little more), and failing that counts as not routed.
   */
  verify?: boolean;
  /**
   * Differential pairs to route as one (pairRoute.ts): the two nets, and their width and gap on a layer (`boardPairs`).
   * A pair whose nets each have one connection to make is laid side by side on one layer; where that cannot be done
   * its nets are routed like any other.
   */
  pairs?: PairJob[];
  /** Look after the signals' return paths: tracks kept over unbroken copper of one net where there is a way (returnCost.ts). */
  returns?: boolean;
  /** Pads of a connection's own net that it keeps off where it can (supplyPins.ts: a supply pin is fed by its capacitor, not passed over on the way there). */
  keepOff?: (c: Connection) => PcbPad[];
  /** This run's own routes are no walls but dear to go through, the dearer the oftener they were ripped up (contest.ts): slower to begin with, and dense boards come out whole. */
  negotiate?: boolean;
} = {}): Promise<AutorouteResult> {
  const t0 = Date.now();
  // Only the layers asked for (ActiveRoute's), in stack order
  const allLayers = doc.board.copperStack.filter(isSignal);
  const layers = allLayers.filter((l) => !o.layers?.length || o.layers.includes(l));
  const order = [...conns].sort((a, b) => (o.rank ? o.rank(a) - o.rank(b) : 0) || Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y) - Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y));
  const out: AutorouteResult = { tracks: [], vias: [], routed: 0, failed: [], ms: 0, ripped: 0, passes: 0, necked: 0, coupled: 0, bettered: 0, wayBack: 0, noWayBack: 0 };
  const routed = new Map<number, Routed>();
  const rips = new Map<number, number>();
  const returns = o.returns ? ReturnCost.of(doc) : null;
  const fixedNow = () => ({ tracks: [...routed.values()].flatMap((r) => r.tracks), vias: [...routed.values()].flatMap((r) => r.vias) });
  /** The way for connection k, round the board's copper and (unless ignored) what this run has routed. */
  const maxRips = o.negotiate ? 60 : MAX_RIPS, maxPasses = o.negotiate ? 100 : MAX_PASSES;
  const field = o.negotiate ? boxPts(doc.board.outline.length > 2 ? doc.board.outline : conns.flatMap((c) => [c.a, c.b])) : null;
  const contestFor = (k: number): NetCost => {
    const net = order[k]!.net, w = Math.max(...netWidths(doc, net, layers)), gap = clearanceGap(doc, probeTrack(net), probeTrack(NO_NET)) || 100_000, c = new Contest(field!, layers);
    for (const [q, r] of routed) if (order[q]!.net !== net) c.lay(r.tracks, r.vias, w, gap, Math.min(400, 4 * 1.4 ** (rips.get(q) ?? 0)));
    return c;
  };
  const routeOne = (k: number, ignoreOwn: boolean, ask = 1): Routed | null => {
    const off = o.keepOff?.(order[k]!).filter((p) => ![order[k]!.a, order[k]!.b].some((q) => Math.abs(q.x - p.at.x) < 2 && Math.abs(q.y - p.at.y) < 2)) ?? [];
    return (off.length ? routeWith(k, ignoreOwn, ask, off) : null) ?? routeWith(k, ignoreOwn, ask, []);
  };
  const routeWith = (k: number, ignoreOwn: boolean, ask: number, off: PcbPad[]): Routed | null => {
    const c = order[k]!, ret = o.negotiate && ignoreOwn ? contestFor(k) : returns && ask > 0 ? returns.for(c.net, ask) : undefined;
    const how = o.how?.(c);
    const nr = netRouting(doc, c.net), via = nr.via, widths = how?.width ? layers.map(() => how.width!) : netWidths(doc, c.net, layers), widthOn = (l: LayerId) => widths[layers.indexOf(l)] ?? nr.width;
    const own = ignoreOwn ? (o.negotiate ? { tracks: [], vias: [...routed.values()].flatMap((r) => r.vias).filter((v) => v.net === c.net) } : { tracks: [], vias: [] }) : fixedNow(), shut = off.flatMap((p) => shadowOf(p, layers));
    const worlds = layers.map((l) => new RouteWorld(doc, l, noPending(), { tracks: [...own.tracks, ...shut], vias: own.vias }));
    const pa = padAt(doc, c.a, c.net), pb = padAt(doc, c.b, c.net);
    const guide = o.guideFor?.(c) ?? o.guide;
    let m: ReturnType<typeof multiLayerRoute> = null;
    // The layers its net should keep to: a step on another costs two and a half times as much
    const layerCost = how?.layers?.length ? layers.map((l) => (how.layers!.includes(l) ? 1 : 2.5)) : undefined;
    if (o.noVias || how?.vias === 'none') {
      // One layer both its pads are on, those preferred first
      const on = (p: PcbPad | undefined, l: LayerId) => !p || p.layer === L.MULTI || p.layer === l;
      const tries = [...(o.layersFor?.(c) ?? how?.layers ?? []), ...layers].filter((l, i, a) => layers.includes(l) && a.indexOf(l) === i && on(pa, l) && on(pb, l));
      for (const l of tries) {
        const li = layers.indexOf(l);
        m = multiLayerRoute(worlds, li, c.net, widths, via, c.a, c.b, { dirs: o.dirs ?? 8, endLayers: [li], guide, noVias: true, returns: ret });
        if (m?.reached && m.complete) break;
        m = null;
      }
    } else {
      const startLayer = pa && pa.layer !== L.MULTI ? pa.layer : layers[0]!;
      const start = Math.max(0, layers.indexOf(startLayer));
      const endLayers = pb && pb.layer !== L.MULTI ? [layers.indexOf(pb.layer)].filter((x) => x >= 0) : undefined;
      m = multiLayerRoute(worlds, start, c.net, widths, via, c.a, c.b, { dirs: o.dirs ?? 8, endLayers, guide, layerCost, viaFactor: how?.vias === 'few' ? 4 : 1, returns: ret });
    }
    if (!m || !m.reached || !m.complete) return null;
    // Through vias (the whole stack), whatever layers it routes on
    const r: Routed = { tracks: [], vias: [], via, layerSpan: [allLayers[0]!, allLayers.at(-1)!] };
    const runs = m.runs;
    r.hops = runs.slice(1).map((run, i) => ({ at: run.pts[0]!, from: runs[i]!.layer, to: run.layer }));
    const build = (neckA: { w: number; len: number } | null, neckB: { w: number; len: number } | null): VTrack[] => {
      const ts: VTrack[] = [];
      runs.forEach((run, ri) => {
        const width = widthOn(run.layer);
        let segs: { a: Vec2; b: Vec2; w: number }[] = [];
        for (let i = 1; i < run.pts.length; i++) { const a = run.pts[i - 1]!, b = run.pts[i]!; if (a.x !== b.x || a.y !== b.y) segs.push({ a, b, w: width }); }
        if (ri === 0 && neckA) segs = narrowed(segs, neckA, false);
        if (ri === runs.length - 1 && neckB) segs = narrowed(segs, neckB, true);
        for (const s of segs) ts.push({ layer: run.layer, a: s.a, b: s.b, width: s.w, net: c.net });
      });
      return ts;
    };
    r.tracks = build(null, null);
    if (o.verify) {
      const bad = (ts: VTrack[]) => ts.some((t) => !!worlds[layers.indexOf(t.layer)]?.segHit(c.net, t.width, t.a, t.b));
      if (bad(r.tracks)) {
        // Necked down at the pads it is wider than
        const gap = clearanceGap(doc, probeTrack(c.net), probeTrack(NO_NET)) || 100_000;
        const neck = (p: PcbPad | undefined, l: LayerId) => {
          if (!p) return null;
          const width = widthOn(l), min = leastWidth(doc, c.net, l, width);
          const narrow = Math.min(p.top.w, p.top.h);
          return narrow < width - 1 ? { w: Math.max(min, Math.min(narrow, width)), len: Math.max(p.top.w, p.top.h) / 2 + width / 2 + gap } : null;
        };
        const na = neck(pa, runs[0]!.layer), nb = neck(pb, runs.at(-1)!.layer);
        if (!na && !nb) return null;
        const ts = build(na, nb);
        if (bad(ts)) return null;
        r.tracks = ts; r.necked = true;
      }
    }
    // A layer change through a via of the net already there (on the board, or routed this run) adds none
    const there = [...doc.prims.filter((p): p is PcbVia => p.kind === 'via' && p.net === c.net), ...(ignoreOwn && !o.negotiate ? [] : fixedNow().vias.filter((x) => x.net === c.net))];
    for (const v of m.vias) if (!there.some((x) => Math.hypot(x.at.x - v.x, x.at.y - v.y) < x.diameter / 2)) r.vias.push({ at: v, diameter: via.diameter, hole: via.hole, net: c.net });
    return r;
  };
  /** This run's routes a new one runs into (by clearance, layer by layer; vias on every layer). */
  const victims = (r: Routed, net: number): number[] => {
    const hit: number[] = [];
    const worlds = new Map(layers.map((l) => [l, new RouteWorld(doc, l, noPending(), {})]));
    for (const [k, q] of routed) {
      if (order[k]!.net === net) continue;
      const clash = layers.some((l) => {
        const w = worlds.get(l)!;
        const mine = [...r.tracks.filter((t) => t.layer === l).map((t) => w.virtual(t)), ...r.vias.map((v) => w.virtual({ layer: l, a: v.at, b: v.at, width: v.diameter, net }))];
        if (!mine.length) return false;
        const look = { skip: () => true, extra: mine };
        return q.tracks.some((t) => t.layer === l && w.segHit(t.net, t.width, t.a, t.b, look)) || q.vias.some((v) => w.viaHit(v.net, v.at, v.diameter, look));
      });
      if (clash) hit.push(k);
    }
    return hit;
  };

  // Pairs: each net's one connection, by net; a pair is tried as one when its first connection comes up
  const pairOf = new Map<number, { other: number; at: PairJob['at'] }>();
  for (const p of o.pairs ?? []) { pairOf.set(p.p, { other: p.n, at: p.at }); pairOf.set(p.n, { other: p.p, at: p.at }); }
  const only = (net: number) => { const ks = order.map((c, k) => (c.net === net ? k : -1)).filter((k) => k >= 0); return ks.length === 1 ? ks[0]! : -1; };
  const tried = new Set<number>();
  /** Connection k and its pair's other one, side by side on one layer both their ends are on (the layers their class keeps to first). */
  const routeBoth = (k: number, kn: number, at: PairJob['at']): [Routed, Routed] | null => {
    const cp = order[k]!, cn = order[kn]!;
    const { via } = netRouting(doc, cp.net);
    const far = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y);
    const swap = far(cp.a, cn.b) + far(cp.b, cn.a) < far(cp.a, cn.a) + far(cp.b, cn.b);
    const na = swap ? cn.b : cn.a, nb = swap ? cn.a : cn.b;
    const ends = [padAt(doc, cp.a, cp.net), padAt(doc, na, cn.net), padAt(doc, cp.b, cp.net), padAt(doc, nb, cn.net)];
    const reachOf = (ps: (PcbPad | undefined)[]) => Math.max(0, ...ps.map((p) => (p ? Math.max(p.top.w, p.top.h) / 2 : 0)));
    const on = (l: LayerId) => ends.every((p) => !p || p.layer === L.MULTI || p.layer === l);
    const tries = [...(o.how?.(cp)?.layers ?? []), ...layers].filter((l, i, a) => layers.includes(l) && a.indexOf(l) === i && on(l));
    for (const l of tries) {
      const w = new RouteWorld(doc, l, noPending(), fixedNow());
      const { width, gap } = at(l), a = reachOf(ends.slice(0, 2)), b = reachOf(ends.slice(2));
      // Where the pads of an end are narrower than the tracks, or stand too close for them, the tracks may narrow there
      const least = Math.max(leastWidth(doc, cp.net, l, width), leastWidth(doc, cn.net, l, width));
      const narrow = (ps: (PcbPad | undefined)[]) => { const w1 = Math.max(least, Math.min(width, ...ps.map((p) => (p ? Math.min(p.top.w, p.top.h) : width)))); return w1 < width - 1 ? w1 : 0; };
      const f = routePair(w, cp.net, cn.net, width, gap, { pa: cp.a, na, pb: cp.b, nb }, { a, b }, returns?.for(cp.net), { a: narrow(ends.slice(0, 2)), b: narrow(ends.slice(2)) });
      if (!f) continue;
      const made = (segs: { a: Vec2; b: Vec2; w: number }[], net: number, mate: number): Routed => ({ tracks: segs.map((t) => ({ layer: l, a: t.a, b: t.b, width: t.w, net })), vias: [], via, layerSpan: [allLayers[0]!, allLayers.at(-1)!], mate, ...(f.necked ? { necked: true } : {}) });
      return [made(f.pSegs, cp.net, kn), made(f.nSegs, cn.net, k)];
    }
    return null;
  };
  let failed = new Set<number>();
  // Connections that have no way even with nothing of this run in it
  const never = new Set<number>();
  /** Passes over these connections: each routed, or what is in its way ripped up and queued again. `asks`: how much of its return path each pass looks after. */
  const passes = async (from: number[], asks: number[]): Promise<void> => {
    let queue = from, least = Infinity, stuck = 0;
    for (let pass = 0; pass < maxPasses && queue.length; pass++) {
      // (two that want the same place hand it back and forth: when prices have long been at their highest, whoever has it keeps it)
      const ask = asks[pass] ?? 0, final = pass === maxPasses - 1 || stuck >= STUCK;
      out.passes++;
      const next: number[] = [];
      for (let qi = 0; qi < queue.length; qi++) {
        o.progress?.(routed.size, order.length);
        await breathe();
        while (o.job?.paused && !o.job.cancelled) await new Promise((r) => setTimeout(r, 120));
        if (o.job?.cancelled) break;
        const k = queue[qi]!;
        if (routed.has(k)) continue;
        // A pair, once: both its connections as one
        const pr = pairOf.get(order[k]!.net);
        if (pr && !tried.has(k)) {
          const kn = only(pr.other);
          if (kn >= 0 && only(order[k]!.net) === k && !routed.has(kn)) {
            tried.add(k); tried.add(kn);
            const both = routeBoth(k, kn, pr.at);
            if (both) { returns?.lay([...both[0].tracks, ...both[1].tracks], []); routed.set(k, both[0]); routed.set(kn, both[1]); failed.delete(k); failed.delete(kn); continue; }
          }
        }
        const r = o.negotiate && (rips.get(k) ?? 0) < 3 ? null : routeOne(k, false, ask);
        if (r) { routed.set(k, r); failed.delete(k); returns?.lay(r.tracks, r.vias); continue; }
        // Rip-up and retry: its way ignoring this run's routes, those in it ripped up and queued again
        if (o.ripUp === false || final) { const last = o.negotiate ? routeOne(k, false, 0) : null; if (last) { routed.set(k, last); failed.delete(k); } else failed.add(k); continue; }
        const free = routeOne(k, true, ask) ?? (ask ? routeOne(k, true, 0) : undefined);
        if (!free) { failed.add(k); never.add(k); continue; }
        const vs = victims(free, order[k]!.net);
        if (!vs.length) { routed.set(k, free); failed.delete(k); returns?.lay(free.tracks, free.vias); continue; }
        if (vs.some((v) => (rips.get(v) ?? 0) >= maxRips)) { failed.add(k); next.push(k); continue; }
        // One of a pair ripped up takes the other with it: they are routed again one by one
        for (const v of [...vs]) { const m = routed.get(v)?.mate; if (m !== undefined && routed.has(m) && !vs.includes(m)) vs.push(m); }
        for (const v of vs) { routed.delete(v); rips.set(v, (rips.get(v) ?? 0) + 1); out.ripped++; next.push(v); }
        routed.set(k, free);
        failed.delete(k);
        if (returns) { returns.clear(); for (const q of routed.values()) returns.lay(q.tracks, q.vias); }
      }
      if (o.job?.cancelled) break;
      queue = [...new Set(next.filter((k) => !routed.has(k)))];
      if (final) break;
      if (queue.length < least) { least = queue.length; stuck = 0; } else if (o.negotiate) stuck++;
    }
    for (const k of queue) if (!routed.has(k)) failed.add(k);
  };
  // A connection that has been in the way, or had no way, asks for less from pass to pass: that it is made comes first
  await passes(order.map((_, k) => k), [1, 0.4, 0, 0]);
  if (returns && [...failed].some((k) => !never.has(k)) && o.ripUp !== false && !o.job?.cancelled) {
    // Some left all the same: they are tried afresh with nothing asked, and what comes of it stands if more is routed
    const had = new Map(routed), left = new Set(failed), n = [out.ripped, out.passes] as const;
    rips.clear(); await passes([...failed].filter((k) => !never.has(k)), [0, 0, 0, 0]);
    if (routed.size <= had.size) { routed.clear(); for (const [k, q] of had) routed.set(k, q); failed = left; [out.ripped, out.passes] = n; }
  }
  // What was laid later may have cut the copper under what was laid before, and some asked for less on the way: the routes
  // that pay most are tried again, one by one, now that everything is there, and take their new way where it is worth more
  if (returns) {
    const worth = (q: Routed, net: number) => { const by = new Map<LayerId, number>(); for (const t of q.tracks) by.set(t.layer, (by.get(t.layer) ?? 0) + Math.hypot(t.a.x - t.b.x, t.a.y - t.b.y)); const c = returns.for(net); return { length: [...by.values()].reduce((a, v) => a + v, 0) + q.vias.length * 3 * q.via.diameter, cost: q.tracks.reduce((a, t) => a + c.path(t.layer, [t.a, t.b]), 0) + (q.hops ?? []).reduce((a, h) => a + c.change(c.index(h.from), c.index(h.to), c.cell(h.at.x, h.at.y)), 0) }; };
    const relay = () => { returns.clear(); for (const q of routed.values()) returns.lay(q.tracks, q.vias); };
    const dear = [...routed].filter(([k, q]) => q.mate === undefined && returns.pays(order[k]!.net)).map(([k, q]) => ({ k, cost: worth(q, order[k]!.net).cost })).filter((x) => x.cost > AGAIN).sort((a, b) => b.cost - a.cost).slice(0, 200);
    let done = 0;
    for (const { k } of dear) {
      o.progress?.(routed.size, order.length);
      await breathe();
      while (o.job?.paused && !o.job.cancelled) await new Promise((r) => setTimeout(r, 120));
      if (o.job?.cancelled) break;
      const old = routed.get(k)!, net = order[k]!.net;
      routed.delete(k); relay();
      const was = worth(old, net), now = routeOne(k, false), is = now && worth(now, net);
      if (now && is && is.length + is.cost < was.length + was.cost - AGAIN / 2) { routed.set(k, now); done++; } else routed.set(k, old);
    }
    relay(); out.bettered = done;
    // A via of the copper's own net beside each layer change that needs one, where there is room for it
    for (const [k, q] of routed) if (returns.pays(order[k]!.net)) for (const h of q.hops ?? []) {
      const v = q.vias.find((x) => Math.hypot(x.at.x - h.at.x, x.at.y - h.at.y) < x.diameter / 2) ?? { at: h.at, ...q.via };
      const need = returns.wayBack(h.from, h.to, h.at, v.diameter / 2 + mil(35)); if (!need) continue;
      const there = (at: Vec2) => Math.hypot(at.x - h.at.x, at.y - h.at.y) <= BESIDE;
      if (doc.prims.some((p) => (p.kind === 'via' || (p.kind === 'pad' && p.layer === L.MULTI && p.hole > 0)) && p.net === need.net && there(p.at)) || [...routed.values()].some((x) => x.vias.some((y) => y.net === need.net && there(y.at)))) continue;
      const put = besideVia(doc, allLayers, need.net, h.at, v.diameter, fixedNow(), (at) => returns.on(need.net, need.layers, at));
      if (put) { q.vias.push({ ...put, net: need.net }); returns.lay([], [{ ...put, net: need.net }]); out.wayBack++; } else out.noWayBack++;
    }
  }
  for (const [k, r] of [...routed].sort((a, b) => a[0] - b[0])) {
    const c = order[k]!;
    for (const t of r.tracks) out.tracks.push({ layer: t.layer, a: t.a, b: t.b, width: t.width, net: c.net });
    for (const v of r.vias) out.vias.push({ at: v.at, diameter: v.diameter, hole: v.hole, net: v.net, layerStart: r.layerSpan[0], layerEnd: r.layerSpan[1] });
  }
  out.routed = routed.size;
  out.necked = [...routed.values()].filter((r) => r.necked).length;
  out.coupled = [...routed].filter(([k, r]) => r.mate !== undefined && r.mate > k && routed.get(r.mate)?.mate === k).length;
  out.failed = [...failed].filter((k) => !routed.has(k)).sort((a, b) => a - b).map((k) => order[k]!);
  out.ms = Date.now() - t0;
  return out;
}

export interface FanoutResult { tracks: TrackFields[]; vias: ViaFields[]; done: number; failed: PcbPad[]; /** Fanouts given an escape route. */ escaped: number }

/** Whether something of the pad's net already ends on it. */
function hasCopperOn(doc: PcbDocument, p: PcbPad): boolean {
  const on = (q: Vec2) => Math.abs(q.x - p.at.x) < 2 && Math.abs(q.y - p.at.y) < 2;
  return doc.prims.some((q) => 'net' in q && q.net === p.net && ((q.kind === 'track' && (on(q.a) || on(q.b))) || (q.kind === 'via' && on(q.at))));
}

/**
 * Fan out these pads (SMD pads with a net, or any when withoutNets, and nothing on them). With
 * escape, each fanout's via is then routed out from under its component: a straight track on
 * another signal layer (inner ones first) to just past the component's pads, on the side nearest
 * the via, where it keeps its clearances [est: AD's escape routing].
 */
export function fanout(doc: PcbDocument, pads: PcbPad[], o: { withoutNets?: boolean; escape?: boolean; /** Not the last ways out: a track as wide as the pad, a via under the part. */ plain?: boolean } = {}): FanoutResult {
  const out: FanoutResult = { tracks: [], vias: [], done: 0, failed: [], escaped: 0 };
  // Each component's pads' extent (escapes end past it)
  const boxes = new Map<number, { minX: number; minY: number; maxX: number; maxY: number }>();
  if (o.escape) for (const q of doc.prims) {
    if (q.kind !== 'pad' || q.component === NO_NET) continue;
    const r = Math.max(q.top.w, q.top.h) / 2, b = boxes.get(q.component) ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    boxes.set(q.component, { minX: Math.min(b.minX, q.at.x - r), minY: Math.min(b.minY, q.at.y - r), maxX: Math.max(b.maxX, q.at.x + r), maxY: Math.max(b.maxY, q.at.y + r) });
  }
  const layers = doc.board.copperStack.filter(isSignal), atEdge = atBoardEdge(doc);
  const added: PcbPrim[] = [];
  // A via's hole keeps the Hole To Hole Clearance rule's distance from every other hole, whatever their nets (and never overlaps one)
  const h2h = doc.rules.filter((r) => ruleEnabled(r) && ruleKind(r) === 'HoleToHoleClearance').map((r) => ruleLength(r, 'GAP', '10mil'));
  const holeGap = h2h.length ? Math.max(...h2h) : 0;
  const holes = doc.prims.filter((q): q is PcbPad | PcbVia => (q.kind === 'pad' || q.kind === 'via') && q.hole > 0).map((q) => ({ at: q.at, r: q.hole / 2 }));
  for (const p of pads) {
    if (p.layer === L.MULTI || (p.net === NO_NET && !o.withoutNets) || hasCopperOn(doc, p)) continue;
    const comp = p.component !== NO_NET ? doc.components[p.component] : undefined;
    const c = comp?.at ?? p.at;
    const { width: wide, via } = netRouting(doc, p.net);
    // Where a track of the net's own width finds no room beside a pad narrower than it, one as wide as the pad (not under what the rule allows)
    const rule = ruleFor(doc, 'Width', probeTrack(p.net, p.layer)), neck = Math.max(Math.min(p.top.w, p.top.h), rule ? ruleLength(rule, 'MINLIMIT', '10mil') : wide), widths = neck < wide - 1 && !o.plain ? [wide, neck] : [wide];
    const gap = clearanceGap(doc, probeTrack(p.net, p.layer), probeTrack(NO_NET, p.layer)) || 100_000;
    // Out from the centre: the diagonal first; under the part last
    const ox = Math.sign(p.at.x - c.x) || 1, oy = Math.sign(p.at.y - c.y) || 1;
    const dirs: Vec2[] = [{ x: ox, y: oy }, { x: ox, y: -oy }, { x: -ox, y: oy }, { x: ox, y: 0 }, { x: 0, y: oy }, ...(o.plain ? [] : [{ x: -ox, y: 0 }, { x: 0, y: -oy }, { x: -ox, y: -oy }])];
    const half = Math.hypot(p.top.w, p.top.h) / 2;
    let placed = false;
    for (const [k, width] of widths.flatMap((w) => [1, 1.5, 2.2].map((k) => [k, w] as const))) {
      for (const d0 of dirs) {
        const n = Math.hypot(d0.x, d0.y), d = { x: d0.x / n, y: d0.y / n };
        const dist = (half + gap + via.diameter / 2) * k;
        const at = { x: Math.round(p.at.x + d.x * dist), y: Math.round(p.at.y + d.y * dist) };
        const t: PcbTrack = { ...probeTrack(p.net, p.layer), a: p.at, b: at, width };
        const v: PcbVia = probeVia(p.net, at, via.diameter, via.hole);
        if (holes.some((h) => Math.hypot(h.at.x - at.x, h.at.y - at.y) < h.r + via.hole / 2 + holeGap) || atEdge(v)) continue;
        const view = added.length ? { ...doc, prims: [...doc.prims, ...added] } : doc;
        if (checkCopper(view, [t, v], { ignorePours: true, clearanceOnly: true }).length) continue;
        added.push(t, v);
        holes.push({ at, r: via.hole / 2 });
        const net = p.net === NO_NET ? undefined : p.net;
        out.tracks.push({ layer: p.layer, a: p.at, b: at, width, net });
        out.vias.push({ at, diameter: via.diameter, hole: via.hole, net, layerStart: layers[0], layerEnd: layers.at(-1) });
        placed = true;
        const box = o.escape ? boxes.get(p.component) : undefined;
        if (box) {
          // Out the nearest side, then the others; inner layers first, then the far outer one
          const sides = [{ d: at.x - box.minX, e: { x: box.minX - gap - width, y: at.y } }, { d: box.maxX - at.x, e: { x: box.maxX + gap + width, y: at.y } },
            { d: at.y - box.minY, e: { x: at.x, y: box.minY - gap - width } }, { d: box.maxY - at.y, e: { x: at.x, y: box.maxY + gap + width } }].sort((s1, s2) => s1.d - s2.d);
          const order = [...layers.filter((l) => l !== L.TOP && l !== L.BOTTOM), ...layers.filter((l) => (l === L.TOP || l === L.BOTTOM) && l !== p.layer)];
          escape: for (const side of sides) for (const l of order) {
            const e = { x: Math.round(side.e.x), y: Math.round(side.e.y) };
            const et: PcbTrack = { ...probeTrack(p.net, l), a: at, b: e, width };
            if (checkCopper({ ...doc, prims: [...doc.prims, ...added] }, [et], { ignorePours: true, clearanceOnly: true }).length) continue;
            added.push(et);
            out.tracks.push({ layer: l, a: at, b: e, width, net });
            out.escaped++;
            break escape;
          }
        }
        break;
      }
      if (placed) break;
    }
    if (placed) out.done++; else out.failed.push(p);
  }
  return out;
}

export const smdPads = (doc: PcbDocument, keep: (p: PcbPad) => boolean = () => true, withoutNets = false) => doc.prims.filter((p): p is PcbPad => p.kind === 'pad' && p.layer !== L.MULTI && (withoutNets || p.net !== NO_NET) && keep(p));

/** Fanout Outer 2 Rows of Pads: of each component's pads, those in its two outermost rows or columns. */
export function outerRows(pads: PcbPad[], rows = 2): PcbPad[] {
  const by = new Map<number, PcbPad[]>();
  for (const p of pads) by.set(p.component, [...(by.get(p.component) ?? []), p]);
  const out: PcbPad[] = [];
  for (const [c, ps] of by) {
    if (c === NO_NET) { out.push(...ps); continue; }
    const xs = [...new Set(ps.map((p) => Math.round(p.at.x / 100)))].sort((a, b) => a - b), ys = [...new Set(ps.map((p) => Math.round(p.at.y / 100)))].sort((a, b) => a - b);
    const edge = (v: number, all: number[]) => all.indexOf(v) < rows || all.indexOf(v) >= all.length - rows;
    out.push(...ps.filter((p) => edge(Math.round(p.at.x / 100), xs) || edge(Math.round(p.at.y / 100), ys)));
  }
  return out;
}

/** Pours to repour after automatic copper (they were left out of the search and pour round it). */
export function poursAround(doc: PcbDocument, r: { tracks: TrackFields[]; vias: ViaFields[]; arcs?: { c: Vec2 }[] }): number[] {
  const pts: Vec2[] = [...r.tracks.flatMap((t) => [t.a, t.b]), ...r.vias.map((v) => v.at), ...(r.arcs ?? []).map((a) => a.c)];
  return doc.polygons.filter((pg) => !pg.bag.bool('SHELVED') && pts.some((q) => pointInPoly(q, pg.outline))).map((pg) => pg.index);
}
