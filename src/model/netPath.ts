/**
 * The routed length between two pads: the shortest way along the copper from one to the other
 * (Reports › Measure Path Between Pads, and the length of an xSignal: model/xsignals).
 *
 * A net's length is the sum of its tracks and arcs. On a net with branches that is not the
 * length between two of its pads; this is. The net's tracks and arcs are a graph: they join
 * where an end of one lies on the copper of another, where they cross, at a via and at a pad.
 * The way through is found with Dijkstra's algorithm, so copper laid twice over the same
 * stretch counts once and a loop is taken by its shorter side.
 *
 * What counts:
 *  - the tracks and arcs passed, each by the stretch that is walked;
 *  - inside a pad or a via, the straight line from where the track meets it to its centre;
 *  - a via, or a through-hole pad a track leaves on another layer, by its height between the
 *    two layers (the dielectrics and copper layers between them in the layer stack).
 * Pours and planes are not walked: where the only way is through one, no path is found.
 *
 * Two pads on different nets are joined when a chain of series parts leads from one net to the
 * other. A series part has pads of two names on two nets (a resistor, a capacitor, a ferrite).
 * The part itself counts nothing: the path goes in at one pad's centre and out at the other's.
 */
import type { Vec2 } from '../core/geom';
import { L, isSignal, type LayerId } from './layers';
import { NO_NET, inPour, type PcbDocument, type PcbPad, type PcbVia } from './pcb';
import { padShapeOn } from './padStack';
import { viaHeight } from '../analysis/delay';

export interface NetPath {
  /** Everything: copper, the pieces inside pads and vias, and the vias' heights. */
  length: number;
  /** Along tracks and arcs. */
  copper: number;
  /** Inside pads and vias, to their centres. */
  inside: number;
  /** Layer changes (vias, and through-hole pads left on another layer) and their height. */
  vias: number; viaLength: number;
  /** The primitives on the way, first pad to last, each once. */
  prims: number[];
  /** The nets passed, in order. */
  nets: number[];
  /** The series parts crossed (components), in order. */
  parts: number[];
  /** The way as lines to draw. */
  lines: Vec2[][];
}

export type PathRefusal = 'pads' | 'same' | 'nonet' | 'unjoined' | 'open';
export const PATH_REFUSAL: Record<PathRefusal, string> = {
  pads: 'A path is measured between two pads',
  same: 'The same pad was picked twice',
  nonet: 'A pad with no net has no path',
  unjoined: 'The two pads are on different nets, and no series part (a part with two pads) leads from one net to the other',
  open: 'No track leads all the way from one pad to the other (pours and planes are not walked)',
};
export const isPath = (r: NetPath | string | null | undefined): r is NetPath => !!r && typeof r === 'object';

/** A path in words: its two pads, its length, what the length is made of where it is not copper alone, and the parts crossed. */
export function describePath(doc: PcbDocument, p: NetPath, label: (pad: PcbPad) => string, fmt: (n: number) => string): string {
  const from = label(doc.prims[p.prims[0]!] as PcbPad), to = label(doc.prims[p.prims.at(-1)!] as PcbPad);
  const bits: string[] = [];
  if (p.inside > 0.5 || p.vias) {
    bits.push(`tracks and arcs ${fmt(p.copper)}`);
    if (p.inside > 0.5) bits.push(`inside pads and vias ${fmt(p.inside)}`);
    if (p.vias) bits.push(`${p.vias} layer change${p.vias === 1 ? '' : 's'} ${fmt(p.viaLength)}`);
  }
  const parts = p.parts.map((c) => doc.components[c]?.designator ?? '?');
  return `${from} to ${to}: ${fmt(p.length)}${bits.length ? ` (${bits.join(', ')})` : ''}${parts.length ? `, through ${parts.join(' and ')}` : ''}`;
}

/** How far apart two cuts of a track are still one point (board units). */
const EPS = 50;
const DEG = Math.PI / 180;
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

type EdgeKind = 'copper' | 'inside' | 'via' | 'part';
interface Edge { to: number; len: number; kind: EdgeKind; prim: number; pts?: Vec2[] }

/** A track or an arc, with the points it is cut at. */
interface Run {
  i: number; layer: LayerId; half: number; len: number;
  box: [number, number, number, number];
  cuts: { t: number; n: number }[];
  at(t: number): Vec2;
  near(p: Vec2): { t: number; d: number };
  pts(t0: number, t1: number): Vec2[];
}

function trackRun(i: number, layer: LayerId, a: Vec2, b: Vec2, width: number): Run {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), half = width / 2;
  const at = (t: number): Vec2 => ({ x: a.x + dx * t, y: a.y + dy * t });
  return {
    i, layer, half, len, cuts: [], at,
    box: [Math.min(a.x, b.x) - half, Math.min(a.y, b.y) - half, Math.max(a.x, b.x) + half, Math.max(a.y, b.y) + half],
    near(p) { const t = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len))) : 0; return { t, d: dist(p, at(t)) }; },
    pts: (t0, t1) => [at(t0), at(t1)],
  };
}

function arcRun(i: number, layer: LayerId, c: Vec2, r: number, start: number, end: number, width: number): Run {
  const sweep = (((end - start) % 360) + 360) % 360 || 360, len = sweep * DEG * r, half = width / 2;
  const at = (t: number): Vec2 => { const a = (start + sweep * t) * DEG; return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }; };
  return {
    i, layer, half, len, cuts: [], at,
    box: [c.x - r - half, c.y - r - half, c.x + r + half, c.y + r + half],
    near(p) {
      const rel = (((Math.atan2(p.y - c.y, p.x - c.x) / DEG - start) % 360) + 360) % 360;
      if (rel <= sweep) return { t: rel / sweep, d: Math.abs(dist(p, c) - r) };
      const d0 = dist(p, at(0)), d1 = dist(p, at(1));
      return d0 <= d1 ? { t: 0, d: d0 } : { t: 1, d: d1 };
    },
    pts(t0, t1) {
      const n = Math.max(1, Math.ceil((Math.abs(t1 - t0) * sweep) / 10));
      return Array.from({ length: n + 1 }, (_, k) => at(t0 + ((t1 - t0) * k) / n));
    },
  };
}

/** Whether a point lies on a pad's copper on a layer, the copper grown by `grow`. */
export function onPad(p: PcbPad, l: LayerId, q: Vec2, grow: number): boolean {
  const s = p.layer === L.MULTI ? padShapeOn(p, l) : p.layer === l ? p.top : null;
  if (!s) return false;
  const a = -p.rotation * DEG, dx = q.x - p.at.x, dy = q.y - p.at.y;
  const x = Math.abs(dx * Math.cos(a) - dy * Math.sin(a)), y = Math.abs(dx * Math.sin(a) + dy * Math.cos(a));
  if (s.shape === 'round') {
    // A circle, or a stadium along the longer side
    const r = Math.min(s.w, s.h) / 2, along = Math.abs(s.w - s.h) / 2;
    const [u, v] = s.w >= s.h ? [x, y] : [y, x];
    return Math.hypot(Math.max(0, u - along), v) <= r + grow;
  }
  return x <= s.w / 2 + grow && y <= s.h / 2 + grow;
}

/** Whether a via has copper on a layer. */
function viaOn(doc: PcbDocument, v: PcbVia, l: LayerId): boolean {
  const stack = doc.board.copperStack;
  const a = stack.indexOf(v.layerStart), b = stack.indexOf(v.layerEnd), i = stack.indexOf(l);
  if (i < 0) return false;
  const lo = a < 0 ? 0 : Math.min(a, b < 0 ? stack.length - 1 : b), hi = b < 0 ? stack.length - 1 : Math.max(a < 0 ? 0 : a, b);
  return i >= lo && i <= hi;
}

/** A part that stands in series between two nets: its pads with a net have two names and are on two nets. */
export interface SeriesPart { component: number; pads: number[]; nets: [number, number] }

/** The board's series parts. */
export function seriesParts(doc: PcbDocument): SeriesPart[] {
  const by = new Map<number, number[]>();
  doc.prims.forEach((p, i) => { if (p.kind === 'pad' && p.component !== NO_NET && p.net !== NO_NET) { const a = by.get(p.component); if (a) a.push(i); else by.set(p.component, [i]); } });
  const out: SeriesPart[] = [];
  for (const [component, pads] of by) {
    const nets = [...new Set(pads.map((i) => (doc.prims[i] as PcbPad).net))], names = new Set(pads.map((i) => (doc.prims[i] as PcbPad).name));
    if (nets.length === 2 && names.size === 2) out.push({ component, pads, nets: [nets[0]!, nets[1]!] });
  }
  return out;
}

/** The series parts that lead from one net to another: the fewest, and no more than four. Null when none do. */
export function seriesChain(doc: PcbDocument, from: number, to: number, parts = seriesParts(doc)): SeriesPart[] | null {
  if (from === to) return [];
  const by = new Map<number, SeriesPart[]>();
  for (const s of parts) for (const n of s.nets) { const a = by.get(n); if (a) a.push(s); else by.set(n, [s]); }
  const came = new Map<number, { net: number; part: SeriesPart } | null>([[from, null]]);
  let edge = [from];
  for (let depth = 0; depth < 4 && edge.length && !came.has(to); depth++) {
    const next: number[] = [];
    for (const n of edge) for (const s of by.get(n) ?? []) {
      const o = s.nets[0] === n ? s.nets[1] : s.nets[0];
      if (!came.has(o)) { came.set(o, { net: n, part: s }); next.push(o); }
    }
    edge = next;
  }
  if (!came.has(to)) return null;
  const chain: SeriesPart[] = [];
  for (let n = to; ;) { const c = came.get(n); if (!c) break; chain.unshift(c.part); n = c.net; }
  return chain;
}

/** The shortest way along the copper from one pad to another (indices into doc.prims). */
export function padPath(doc: PcbDocument, from: number, to: number): NetPath | PathRefusal {
  const pa = doc.prims[from], pb = doc.prims[to];
  if (pa?.kind !== 'pad' || pb?.kind !== 'pad') return 'pads';
  if (from === to) return 'same';
  if (pa.net === NO_NET || pb.net === NO_NET) return 'nonet';
  const chain = seriesChain(doc, pa.net, pb.net);
  if (!chain) return 'unjoined';
  const nets = new Set<number>([pa.net, pb.net, ...chain.flatMap((s) => s.nets)]);

  const at: Vec2[] = [], adj: Edge[][] = [];
  const node = (p: Vec2): number => { at.push(p); adj.push([]); return at.length - 1; };
  const link = (a: number, b: number, len: number, kind: EdgeKind, prim: number, pts?: Vec2[]): void => {
    if (a === b) return;
    adj[a]!.push({ to: b, len, kind, prim, ...(pts ? { pts } : {}) });
    adj[b]!.push({ to: a, len, kind, prim, ...(pts ? { pts: [...pts].reverse() } : {}) });
  };

  const runs: Run[] = [], vias: { i: number; v: PcbVia }[] = [], pads: { i: number; p: PcbPad }[] = [];
  doc.prims.forEach((p, i) => {
    if (!('net' in p) || !nets.has(p.net)) return;
    if (p.kind === 'track' && isSignal(p.layer) && !inPour(p) && !p.keepout) runs.push(trackRun(i, p.layer, p.a, p.b, p.width));
    else if (p.kind === 'arc' && isSignal(p.layer) && !inPour(p) && !p.keepout && p.r > 0) runs.push(arcRun(i, p.layer, p.c, p.r, p.start, p.end, p.width));
    else if (p.kind === 'via') vias.push({ i, v: p });
    else if (p.kind === 'pad') pads.push({ i, p });
  });
  const cut = (r: Run, t: number): number => {
    for (const c of r.cuts) if (Math.abs(c.t - t) * r.len <= EPS) return c.n;
    const n = node(r.at(t));
    r.cuts.push({ t, n });
    return n;
  };
  for (const r of runs) { cut(r, 0); cut(r, 1); }
  const inBox = (r: Run, q: Vec2, grow: number) => q.x >= r.box[0] - grow && q.x <= r.box[2] + grow && q.y >= r.box[1] - grow && q.y <= r.box[3] + grow;

  // An end of one run on the copper of another: joined at the nearest point of its centre line
  for (const a of runs) for (const t of [0, 1]) {
    const q = a.at(t), n = cut(a, t);
    for (const b of runs) {
      if (b === a || b.layer !== a.layer || !inBox(b, q, a.half + 1)) continue;
      const m = b.near(q);
      if (m.d <= b.half + a.half + 1) link(n, cut(b, m.t), m.d, 'inside', b.i);
    }
  }
  // Two tracks that cross with no end at the crossing
  const tracks = runs.filter((r) => doc.prims[r.i]!.kind === 'track');
  for (let x = 0; x < tracks.length; x++) for (let y = x + 1; y < tracks.length; y++) {
    const a = tracks[x]!, b = tracks[y]!;
    if (a.layer !== b.layer || a.box[0] > b.box[2] || b.box[0] > a.box[2] || a.box[1] > b.box[3] || b.box[1] > a.box[3]) continue;
    const a0 = a.at(0), a1 = a.at(1), b0 = b.at(0), b1 = b.at(1);
    const den = (a1.x - a0.x) * (b1.y - b0.y) - (a1.y - a0.y) * (b1.x - b0.x);
    if (Math.abs(den) < 1e-9) continue;
    const s = ((b0.x - a0.x) * (b1.y - b0.y) - (b0.y - a0.y) * (b1.x - b0.x)) / den, u = ((b0.x - a0.x) * (a1.y - a0.y) - (b0.y - a0.y) * (a1.x - a0.x)) / den;
    if (s > 0 && s < 1 && u > 0 && u < 1) link(cut(a, s), cut(b, u), 0, 'inside', b.i);
  }

  // A via and a pad have a node on each layer something meets them on
  const spots = new Map<string, number>();
  const spot = (i: number, l: LayerId, p: Vec2): number => { const k = `${i}:${l}`; let n = spots.get(k); if (n === undefined) { n = node(p); spots.set(k, n); } return n; };
  const meet = (r: Run, i: number, centre: Vec2, on: (q: Vec2) => boolean): void => {
    for (const t of new Set([r.near(centre).t, 0, 1])) {
      const q = r.at(t);
      if (on(q)) link(cut(r, t), spot(i, r.layer, centre), dist(q, centre), 'inside', i);
    }
  };
  for (const r of runs) {
    for (const { i, v } of vias) if (inBox(r, v.at, v.diameter / 2) && viaOn(doc, v, r.layer)) meet(r, i, v.at, (q) => dist(q, v.at) <= v.diameter / 2 + r.half + 1);
    for (const { i, p } of pads) if (inBox(r, p.at, Math.max(p.top.w, p.top.h, p.bot.w, p.bot.h))) meet(r, i, p.at, (q) => onPad(p, r.layer, q, r.half + 1));
  }
  // A via in a pad, and a via on a via
  for (const { i, v } of vias) {
    for (const { i: j, p } of pads) {
      const l = p.layer === L.MULTI ? v.layerStart : p.layer;
      if (viaOn(doc, v, l) && onPad(p, l, v.at, v.diameter / 2)) link(spot(i, l, v.at), spot(j, l, p.at), dist(v.at, p.at), 'inside', i);
    }
    for (const { i: j, v: w } of vias) {
      if (j <= i || dist(v.at, w.at) > (v.diameter + w.diameter) / 2) continue;
      const l = doc.board.copperStack.find((x) => viaOn(doc, v, x) && viaOn(doc, w, x));
      if (l !== undefined) link(spot(i, l, v.at), spot(j, l, w.at), dist(v.at, w.at), 'inside', j);
    }
  }
  // From layer to layer through a via or a through-hole pad: its height between the two
  const height = viaHeight(doc);
  const levels = new Map<number, { l: LayerId; n: number }[]>();
  for (const [k, n] of spots) { const [i, l] = k.split(':').map(Number) as [number, number]; const a = levels.get(i); if (a) a.push({ l, n }); else levels.set(i, [{ l, n }]); }
  for (const [i, ls] of levels) for (let x = 0; x < ls.length; x++) for (let y = x + 1; y < ls.length; y++) link(ls[x]!.n, ls[y]!.n, height(ls[x]!.l, ls[y]!.l), 'via', i);
  // The runs themselves, cut to cut
  for (const r of runs) {
    r.cuts.sort((a, b) => a.t - b.t);
    for (let k = 1; k < r.cuts.length; k++) { const a = r.cuts[k - 1]!, b = r.cuts[k]!; link(a.n, b.n, (b.t - a.t) * r.len, 'copper', r.i, r.pts(a.t, b.t)); }
  }
  // Series parts: in at one pad, out at the other
  const nodesOf = (i: number) => (levels.get(i) ?? []).map((x) => x.n);
  for (const s of chain) {
    const [n0] = s.nets;
    const side0 = s.pads.filter((i) => (doc.prims[i] as PcbPad).net === n0), side1 = s.pads.filter((i) => (doc.prims[i] as PcbPad).net !== n0);
    for (const i of side0) for (const j of side1) for (const a of nodesOf(i)) for (const b of nodesOf(j)) link(a, b, 0, 'part', -1 - s.component, [(doc.prims[i] as PcbPad).at, (doc.prims[j] as PcbPad).at]);
  }

  // Dijkstra from the first pad (on whichever layer it is left) to the second
  const starts = nodesOf(from), ends = new Set(nodesOf(to));
  if (!starts.length || !ends.size) return 'open';
  const best = new Float64Array(at.length).fill(Infinity), came: ({ from: number; e: Edge } | null)[] = new Array(at.length).fill(null);
  const heap: [number, number][] = [];
  const push = (d: number, n: number): void => {
    heap.push([d, n]);
    for (let k = heap.length - 1; k > 0;) { const up = (k - 1) >> 1; if (heap[up]![0] <= heap[k]![0]) break; [heap[up], heap[k]] = [heap[k]!, heap[up]!]; k = up; }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!]; k = m;
      }
    }
    return top;
  };
  for (const s of starts) { best[s] = 0; push(0, s); }
  let goal = -1;
  while (heap.length) {
    const [d, n] = pop();
    if (d > best[n]!) continue;
    if (ends.has(n)) { goal = n; break; }
    for (const e of adj[n]!) { const nd = d + e.len; if (nd < best[e.to]!) { best[e.to] = nd; came[e.to] = { from: n, e }; push(nd, e.to); } }
  }
  if (goal < 0) return 'open';

  const way: Edge[] = [];
  for (let n = goal; came[n];) { way.unshift(came[n]!.e); n = came[n]!.from; }
  const out: NetPath = { length: best[goal]!, copper: 0, inside: 0, vias: 0, viaLength: 0, prims: [from], nets: [pa.net], parts: [], lines: [] };
  const seen = new Set<number>([from]);
  const pass = (i: number): void => {
    if (seen.has(i)) return;
    seen.add(i); out.prims.push(i);
    const p = doc.prims[i]!;
    if ('net' in p && p.net !== NO_NET && out.nets.at(-1) !== p.net) out.nets.push(p.net);
  };
  let cur = goal;
  while (came[cur]) cur = came[cur]!.from;
  for (const e of way) {
    if (e.kind === 'copper') out.copper += e.len;
    else if (e.kind === 'inside') out.inside += e.len;
    else if (e.kind === 'via') { out.vias++; out.viaLength += e.len; }
    if (e.kind === 'part') out.parts.push(-1 - e.prim);
    // (a join from one track onto another names the other track: it is on the way only if it is walked)
    else if (e.kind !== 'inside' || doc.prims[e.prim]!.kind === 'via' || doc.prims[e.prim]!.kind === 'pad') pass(e.prim);
    if (e.kind !== 'part' && e.len > 0) out.lines.push(e.pts ?? [at[cur]!, at[e.to]!]);
    cur = e.to;
  }
  pass(to);
  if (out.nets.at(-1) !== pb.net) out.nets.push(pb.net);
  return out;
}
