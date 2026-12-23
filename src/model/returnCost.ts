/**
 * What the copper under a track costs the router (26.263). A signal's return current runs in the
 * nearest copper under its track: where a track crosses a gap in that copper, passes from over one net's
 * copper to over another's, or changes to a layer over other copper, the current has to go round, and the
 * loop it makes radiates and picks up. The search (router.ts) pays for each as if it were track:
 *
 * - over a gap, once the length of the gap (what the current goes round), up to a limit, and each step
 *   there twice; a hole in the copper shorter than the EMC check counts is no gap;
 * - from one net's copper to another's, a fixed length;
 * - a layer change, nothing where both layers run beside the same copper, a little where the copper is of
 *   one net on two layers (a via joins them), more where it is of two nets;
 * - a step in the copper that another layer runs over, half as much again, and more where a signal's track
 *   runs over it there: a track in that copper cuts it;
 *
 * - and a via whose clearances join the holes beside it into a longer gap in a plane or a pour, by how much
 *   longer the gap gets: a row of vias too close together is a slot.
 *
 * What the run lays is cut out of the copper as it goes (tracks out of the pours of their layer, vias out of
 * every plane and pour), so that what comes after sees the gaps that are being made.
 */
import type { Vec2 } from '../core/geom';
import { mil } from '../core/units';
import { referenceOf, type Reference } from '../analysis/reference';
import { NO_NET, type PcbDocument, type PcbTrack } from './pcb';
import { groundName } from '../analysis/rail';
import { DEFAULT_EMC, emcCheck, supplyName } from '../analysis/emc';
import type { LayerId } from './layers';
import { isSignal } from './layers';
import { ruleEnabled, ruleKind, ruleLength } from '../formats/altium/rules';

/** A gap counts from this length, as in the EMC check, and is paid for up to that one. */
const GAP_FROM = mil(100), GAP_TO = mil(700);
/** What a step over a gap costs beside its length; on a layer with nothing under it (when others have). */
const BARE = 1, NOTHING = 0.6;
/** From over one net's copper to over another's; a layer change between two layers' copper of one net, and of two. */
const SPLIT = mil(300), CHANGE = mil(40), CHANGE_NET = mil(250);
/** A step in copper that another layer runs over. */
const CUT = 0.5;
/** …and once more for each signal's track it passes under or over there: that one gets a gap. */
const UNDER = mil(150);
/** A layer has copper beside it when so much of the board has. */
const COVERED = 0.3;

/** What a net's route costs by the copper it runs over (cells and layers as the map has them: `cell`, `index`). */
export interface NetCost {
  index(layer: LayerId): number; cell(x: number, y: number): number;
  step(li: number, from: number, to: number, len: number): number; change(la: number, lb: number, cell: number): number;
  hole(at: Vec2, via: { diameter: number; hole?: number }): number; path(layer: LayerId, pts: Vec2[]): number;
}

/** The gaps of one layer's copper: which each cell is in, joined as cuts join them, each with its box. */
class Gaps {
  private parent: number[] = [];
  private box: [number, number, number, number][] = [];
  private edge: boolean[] = [];
  private readonly was: { cell: number; net: number }[] = [];
  constructor(private readonly ref: Reference, private readonly li: number, readonly area: Int32Array, private readonly label: Int32Array) { this.reset(); }
  private reset(): void {
    this.parent = this.ref.voidSize[this.li]!.map((_, k) => k);
    this.box = this.ref.voidBox[this.li]!.map((b) => [...b]);
    this.edge = this.ref.voidSize[this.li]!.map((s) => s === Infinity);
  }
  find(k: number): number { let r = k; while (this.parent[r] !== r) r = this.parent[r]!; while (this.parent[k] !== r) { const n = this.parent[k]!; this.parent[k] = r; k = n; } return r; }
  /** The gap a cell is in (-1: none). */
  at(c: number): number { const l = this.label[c]!; return l < 0 ? -1 : this.find(l); }
  size(root: number): number { if (this.edge[root]) return Infinity; const b = this.box[root]!; return (Math.max(b[1] - b[0], b[3] - b[2]) + 1) * this.ref.g; }
  private join(a: number, b: number): number {
    a = this.find(a); b = this.find(b); if (a === b) return a;
    const p = this.box[a]!, q = this.box[b]!;
    p[0] = Math.min(p[0], q[0]); p[1] = Math.max(p[1], q[1]); p[2] = Math.min(p[2], q[2]); p[3] = Math.max(p[3], q[3]);
    this.edge[a] ||= this.edge[b]!; this.parent[b] = a;
    return a;
  }
  /** Take a round-ended strip out of the copper (but for copper of the net that is laid). */
  cut(a: Vec2, b: Vec2, r: number, net: number): void {
    const { W, H } = this.ref; let id = -1;
    this.over(a, b, r, (c) => {
      const n = this.area[c]!; if (!n || n === net + 1) return;
      if (id < 0) { id = this.parent.length; this.parent.push(id); this.box.push([c % W, c % W, (c / W) | 0, (c / W) | 0]); this.edge.push(false); }
      this.was.push({ cell: c, net: n }); this.area[c] = 0; this.label[c] = id;
      const x = c % W, y = (c / W) | 0; let k = this.find(id); const q = this.box[k]!;
      q[0] = Math.min(q[0], x); q[1] = Math.max(q[1], x); q[2] = Math.min(q[2], y); q[3] = Math.max(q[3], y);
      for (const m of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y > 0 ? c - W : -1, y < H - 1 ? c + W : -1]) if (m >= 0 && this.label[m]! >= 0) k = this.join(k, this.label[m]!);
    });
  }
  private over(a: Vec2, b: Vec2, r: number, f: (c: number) => void): void {
    const { g, W, H, minX, minY } = this.ref, dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - r - minX) / g)), x1 = Math.min(W - 1, Math.floor((Math.max(a.x, b.x) + r - minX) / g)), y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - r - minY) / g)), y1 = Math.min(H - 1, Math.floor((Math.max(a.y, b.y) + r - minY) / g));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = minX + (x + 0.5) * g - a.x, py = minY + (y + 0.5) * g - a.y, k = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
      if (Math.hypot(px - k * dx, py - k * dy) <= r) f(y * W + x);
    }
  }
  /** How much longer a round hole of this radius here makes the gaps it joins. */
  grows(x: number, y: number, r: number): number {
    const { g, minX, minY } = this.ref, own = this.ref.cell(x, y); if (own < 0) return 0;
    if (!this.area[own]) return 0;
    const cx = Math.floor((x - minX) / g), cy = Math.floor((y - minY) / g), k = Math.round(r / g);
    let x0 = cx - k, x1 = cx + k, y0 = cy - k, y1 = cy + k, most = 0; const seen: number[] = [];
    for (let i = 0; i < 16; i++) {
      const c = this.ref.cell(x + (r + 0.8 * g) * Math.cos((i * Math.PI) / 8), y + (r + 0.8 * g) * Math.sin((i * Math.PI) / 8)); if (c < 0) continue;
      const v = this.at(c); if (v < 0 || seen.includes(v)) continue;
      seen.push(v); if (this.edge[v]) return mil(50);
      const b = this.box[v]!; most = Math.max(most, this.size(v)); x0 = Math.min(x0, b[0]); x1 = Math.max(x1, b[1]); y0 = Math.min(y0, b[2]); y1 = Math.max(y1, b[3]);
    }
    if (!seen.length) return 0;
    const now = (Math.max(x1 - x0, y1 - y0) + 1) * g;
    return now < GAP_FROM ? 0 : Math.min(now, GAP_TO) - (most < GAP_FROM ? 0 : Math.min(most, GAP_TO));
  }
  /** As the board had it. */
  undo(): void {
    if (!this.was.length) return;
    for (const w of this.was) { this.area[w.cell] = w.net; this.label[w.cell] = -1; }
    this.was.length = 0; this.reset();
  }
}

export class ReturnCost {
  private readonly gaps: Gaps[] = [];
  readonly covered: boolean[] = [];
  /** Cells whose copper on this layer is what a neighbour runs over. */
  private readonly relied: Uint8Array[] = [];
  /** Cells of a layer's copper that a signal's track on the layer beside it runs over: as the board has them, and with what was laid. */
  private readonly ran: Uint8Array[] = [];
  private run: Uint8Array[] = [];
  private readonly layers: LayerId[];
  /** How far a plane's copper keeps from a hole's edge, and a pour's from a track or a via. */
  private readonly planeGap: number; private readonly pourGap: number;

  private constructor(private readonly doc: PcbDocument, private readonly ref: Reference) {
    this.layers = doc.board.copperStack;
    const { W, H, area, voidOf } = ref, n = W * H, nL = this.layers.length;
    const pc = doc.rules.find((r) => ruleKind(r) === 'PlaneClearance' && ruleEnabled(r));
    this.planeGap = pc ? ruleLength(pc, 'CLEARANCE', '20mil') : mil(20);
    this.pourGap = Math.max(mil(4), ...doc.rules.filter((r) => ruleKind(r) === 'Clearance' && ruleEnabled(r)).map((r) => ruleLength(r, 'GAP', '10mil')));
    const cells = this.boardCells();
    for (let li = 0; li < nL; li++) {
      this.gaps.push(new Gaps(ref, li, area[li]!, voidOf[li]!));
      let have = 0;
      if (isSignal(this.layers[li]!)) for (let c = 0; c < n; c++) if (area[li - 1]?.[c] || area[li + 1]?.[c]) have++;
      this.covered.push(have > COVERED * cells);
      const r = new Uint8Array(n), own = area[li]!;
      for (const [lj, lk] of [[li - 1, li - 2], [li + 1, li + 2]] as const) if (this.layers[lj] !== undefined && isSignal(this.layers[lj]!)) for (let c = 0; c < n; c++) if (own[c] && !area[lk]?.[c]) r[c] = 1;
      this.relied.push(r); this.ran.push(new Uint8Array(n));
    }
    this.run = this.ran;
    this.over(doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.polygon === NO_NET && !p.keepout));
    this.run = this.ran.map((x) => x.slice());
  }

  /** Mark what signals' tracks run over on the layers beside theirs. */
  private over(tracks: { layer: LayerId; a: Vec2; b: Vec2; net?: number }[]): void {
    for (const t of tracks) {
      const lt = this.index(t.layer); if (lt < 0 || t.net === undefined || !this.pays(t.net)) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y) / (this.ref.g * 0.7)));
      for (let k = 0; k <= n; k++) { const c = this.cell(t.a.x + ((t.b.x - t.a.x) * k) / n, t.a.y + ((t.b.y - t.a.y) * k) / n); if (c >= 0) for (const li of [lt - 1, lt + 1]) if (this.relied[li]?.[c]) this.run[li]![c] = 1; }
    }
  }
  /** What a step costs for what it cuts out of the copper another layer runs over. */
  private cuts(li: number, c: number, n: number, len: number): number {
    if (n < 0 || !this.relied[li]![n]) return 0;
    return CUT * len + (this.run[li]![n] && !(c >= 0 && this.run[li]![c]) ? UNDER : 0);
  }

  /** The board's area in cells. */
  private boardCells(): number {
    const o = this.doc.board.outline; let a = 0;
    for (let i = 0; i < o.length; i++) { const p = o[i]!, q = o[(i + 1) % o.length]!; a += p.x * q.y - q.x * p.y; }
    return Math.abs(a) / 2 / (this.ref.g * this.ref.g);
  }

  /** What the board's copper is worth to a router, or null where no signal layer has copper beside it. */
  static of(doc: PcbDocument): ReturnCost | null {
    const ref = doc.board.copperStack.length < 2 ? null : referenceOf(doc, { unpoured: true }); if (!ref) return null;
    const r = new ReturnCost(doc, ref);
    return r.covered.some(Boolean) ? r : null;
  }

  /** Whether a net's return path is looked after: not a supply's, a ground's, or that of a net with copper of its own to run in. */
  pays(net: number): boolean {
    const name = this.doc.nets[net]?.name;
    return name !== undefined && !this.ref.nets.has(net) && !groundName(name) && !supplyName(name);
  }

  /** What the search asks, for one net: a signal pays for its own return path; any other net only for what it cuts out of the signals'. `k`: how much of it is asked for. */
  for(net: number, k = 1): NetCost {
    const all = this.pays(net);
    return { index: (l) => this.index(l), cell: (x, y) => this.cell(x, y), hole: (at, via) => k * this.hole(at, via), change: (a, b, c) => (all ? k * this.change(a, b, c) : 0),
      step: (li, c, n, len) => k * (all ? this.step(li, c, n, len) : this.cuts(li, c, n, len)), path: (l, pts) => k * this.path(l, pts, !all) };
  }

  index(layer: LayerId): number { return this.layers.indexOf(layer); }
  cell(x: number, y: number): number { return this.ref.cell(x, y); }

  /** The gap beside a layer at a cell: its length, up to what is paid for (0: none that counts). */
  private gap(li: number, c: number): number {
    if (c < 0) return 0;
    const kept = this.gapNow[li] ??= new Float32Array(this.ref.W * this.ref.H).fill(-1);
    return kept[c]! >= 0 ? kept[c]! : (kept[c] = this.gapOf(li, c));
  }
  /** What has been worked out since something was last laid. */
  private gapNow: Float32Array[] = [];
  private holeNow = new Map<string, Float32Array>();
  private gapOf(li: number, c: number): number {
    const up = this.gaps[li - 1], down = this.gaps[li + 1];
    if (up?.area[c] || down?.area[c]) return 0;
    let size = Infinity;
    for (const l of [up, down]) if (l) { const v = l.at(c); if (v >= 0) size = Math.min(size, l.size(v)); }
    return size < GAP_FROM ? 0 : Math.min(size, GAP_TO);
  }
  /** Whether two cells' copper beside a layer has nothing in common. */
  private parts(li: number, c: number, n: number): boolean {
    if (c === n || c < 0 || n < 0) return false;
    const up = this.gaps[li - 1]?.area, down = this.gaps[li + 1]?.area, a = up?.[c] ?? 0, b = down?.[c] ?? 0, p = up?.[n] ?? 0, q = down?.[n] ?? 0;
    if (!(a || b) || !(p || q)) return false;
    return !((a && a === p) || (b && b === q));
  }

  /** What a step from one cell to another of a layer costs beside its length (`len`). */
  step(li: number, c: number, n: number, len: number): number {
    if (!this.covered[li]) return NOTHING * len;
    let cost = this.cuts(li, c, n, len);
    if (c === n) return cost;
    const g = this.gap(li, n);
    if (g) cost += BARE * len + (this.gap(li, c) ? 0 : g);
    else if (this.parts(li, c, n)) cost += SPLIT;
    return cost;
  }

  /** What changing from one layer to another costs at a cell, beside the via. */
  change(la: number, lb: number, c: number): number {
    if (c < 0) return 0;
    // The copper above and below each of the two layers (0: none)
    const g = this.gaps, a = g[la - 1]?.area[c] ?? 0, b = g[la + 1]?.area[c] ?? 0, p = g[lb - 1]?.area[c] ?? 0, q = g[lb + 1]?.area[c] ?? 0;
    if (!(a || b) || !(p || q)) return CHANGE;
    // (one layer between them beside both)
    if (lb === la + 2 ? b : lb === la - 2 ? a : 0) return 0;
    return (a && (a === p || a === q)) || (b && (b === p || b === q)) ? CHANGE : CHANGE_NET;
  }

  /** What a via here costs by the gaps its clearances join in the planes and pours. */
  hole(at: Vec2, via: { diameter: number; hole?: number }): number {
    const c = this.cell(at.x, at.y); if (c < 0) return 0;
    const key = `${via.diameter},${via.hole}`; let kept = this.holeNow.get(key);
    if (!kept) this.holeNow.set(key, kept = new Float32Array(this.ref.W * this.ref.H).fill(-1));
    if (kept[c]! < 0) { let cost = 0; this.gaps.forEach((l, li) => { cost += l.grows(at.x, at.y, this.reach(li, via)); }); kept[c] = cost; }
    return kept[c]!;
  }
  /**
   * Whose via a signal's layer change needs beside it: where the copper beside the one layer and the copper beside
   * the other are of one net on two layers. The net, and the two layers a via would join (null: none is needed, or
   * the two are of different nets, which a capacitor joins and no via can).
   */
  wayBack(from: LayerId, to: LayerId, at: Vec2, r: number): { net: number; layers: [number, number] } | null {
    const about = (li: number): number => {
      const g = this.gaps[li]; if (!g) return 0;
      const count = new Map<number, number>();
      for (let k = 0; k < 12; k++) { const c = this.cell(at.x + r * Math.cos((k * Math.PI) / 6), at.y + r * Math.sin((k * Math.PI) / 6)), v = c < 0 ? 0 : g.area[c]!; if (v) count.set(v, (count.get(v) ?? 0) + 1); }
      let best = 0, n = 0; for (const [v, k] of count) if (k > n) { best = v; n = k; }
      return n >= 4 ? best : 0;
    };
    const beside = (l: LayerId) => { const li = this.index(l); return [li - 1, li + 1].map((lj) => ({ lj, net: about(lj) })).filter((q) => q.net > 0); };
    const a = beside(from), b = beside(to);
    if (a.some((x) => b.some((y) => x.lj === y.lj))) return null;
    for (const x of a) for (const y of b) if (x.net === y.net && x.net !== NO_NET + 1) return { net: x.net - 1, layers: [x.lj, y.lj] };
    return null;
  }
  /** Whether a place is on a net's copper on these layers. */
  on(net: number, layers: number[], at: Vec2): boolean { const c = this.cell(at.x, at.y); return c >= 0 && layers.every((l) => this.gaps[l]!.area[c] === net + 1); }

  private reach(li: number, via: { diameter: number; hole?: number }): number { return isSignal(this.layers[li]!) ? via.diameter / 2 + this.pourGap : (via.hole ?? via.diameter / 2) / 2 + this.planeGap; }

  /** What a path on a layer costs beside its length. */
  path(layer: LayerId, pts: Vec2[], cuts = false): number {
    const li = this.index(layer); let cost = 0, last = -1;
    if (li < 0 || (!this.covered[li] && !cuts)) return 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(len / (this.ref.g * 0.7)));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const c = this.cell(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n); if (last >= 0) cost += cuts ? this.cuts(li, last, c, len / n) : this.step(li, last, c, len / n); last = c; }
    }
    return cost;
  }

  /** Cut what was laid out of the copper it goes through. */
  lay(tracks: { layer: LayerId; a: Vec2; b: Vec2; width: number; net?: number }[], vias: { at: Vec2; diameter: number; hole?: number; net?: number }[]): void {
    this.gapNow = []; this.holeNow.clear();
    for (const t of tracks) this.gaps[this.index(t.layer)]?.cut(t.a, t.b, t.width / 2 + this.pourGap, t.net ?? NO_NET);
    for (const v of vias) this.gaps.forEach((l, li) => l.cut(v.at, v.at, this.reach(li, v), v.net ?? NO_NET));
    this.over(tracks);
  }
  /** Everything laid is taken back (a route was ripped up: what is still there is laid again). */
  clear(): void { this.gapNow = []; this.holeNow.clear(); this.run = this.ran.map((x) => x.slice()); for (const l of this.gaps) l.undo(); }
}

/** What the EMC check still finds in the return paths of these nets (every signal when none are given): nets over gaps, crossings from one net's copper to another's, layer changes with no way back close by. */
export interface ReturnFaults { gaps: number; splits: number; changes: number; /** The findings in words, the worst first. */ said: string[] }
export function returnFaults(doc: PcbDocument, nets?: Set<number>, layerName?: (l: LayerId) => string): ReturnFaults {
  const out: ReturnFaults = { gaps: 0, splits: 0, changes: 0, said: [] }, over = new Set<number>();
  for (const f of emcCheck(doc, { ...DEFAULT_EMC, edge: false, decoupling: false, stitching: false }, layerName).findings) {
    const of = [...new Set((f.prims ?? []).map((i) => { const p = doc.prims[i]; return p && 'net' in p ? p.net : NO_NET; }))].filter((n) => !nets || nets.has(n));
    if (!of.length) continue;
    if (f.kind === 'gap') for (const n of of) over.add(n); else if (f.kind === 'split') out.splits++; else if (f.kind === 'layerChange') out.changes++; else continue;
    out.said.push(f.message);
  }
  out.gaps = over.size;
  return out;
}
const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The same in one line ('' when there is nothing to say). */
export function returnText(f: ReturnFaults): string {
  const parts = [f.gaps ? some(f.gaps, 'net runs over a gap in the copper under it', 'nets run over gaps in the copper under them') : '', f.splits ? some(f.splits, 'track passes from over one net\'s copper to over another\'s', 'tracks pass from over one net\'s copper to over another\'s') : '',
    f.changes ? some(f.changes, 'layer change has no way back for its return current close by', 'layer changes have no way back for their return current close by') : ''].filter(Boolean);
  return parts.length ? `Return paths: ${parts.join('; ')}` : '';
}
