/**
 * A length tuning as an object. On the board a tuning is a union of tracks and arcs (unions.ts): one
 * the desktop software wrote (a SmartUnions record of type 4) or one made here ("Interactive Length
 * Tunings"). Read back from its copper it is a straight track with bumps on it: where the track
 * runs, which stretch of it the bumps take and on which side, how high they are, how far apart
 * their legs, how their corners are made. That is enough to make it again with another height,
 * stretch, gap or style (lengthTune.ts: accordion), which is what its handles and its properties do.
 *
 * A tuning made again here is this program's from then on: the desktop software's own record of how
 * it made it is taken out, since it would no longer describe the copper (the fields of that record
 * are not known here [est]); the union and its name stay.
 */
import type { Vec2 } from '../core/geom';
import type { Change } from '../core/undo';
import type { LayerId } from './layers';
import { NO_NET, type PcbArc, type PcbDocument, type PcbPrim, type PcbTrack } from './pcb';
import { addPrimRecords, freshRecord, removePrims } from './pcbEdit';
import { accordion, arcAngles, netLength, piecesLength, ruleTarget, type AccordionResult, type Piece, type TunePattern, type TuneStyle } from './lengthTune';
import { metaWithout, setUnionMeta, smartOf, unionMembers, unionOf } from './unions';
import { smartInfo, withRecordUnion } from '../formats/altium/unions';
import { encodeArc, encodeTrack } from '../formats/altium/pcbdoc';
import type { PcbRawRecord } from '../formats/altium/framing';
import { RouteWorld, noPending } from './router';

const DEG = Math.PI / 180;
const mil = (n: number) => Math.round(n * 10_000);

/** Whether a union is a length tuning: the desktop software's record says so, or its name is a tuning's. */
export function isTuningUnion(doc: PcbDocument, u: number): boolean {
  if (!u) return false;
  if (smartOf(doc, u)?.type === 4) return true;
  return /^Interactive Length Tunings?\b/i.test((doc.unionNames ?? []).find((n) => n.index === u)?.name ?? '');
}

export interface Tuning {
  union: number;
  name: string;
  /** It carries the desktop software's own record. */
  smart: boolean;
  net: number;
  layer: LayerId;
  width: number;
  /** Its tracks and arcs, in the order the signal passes them. */
  prims: (PcbTrack | PcbArc)[];
  /** The ends of the straight track it stands on. */
  a: Vec2;
  b: Vec2;
  /** The side its bumps are on: 1 left of a→b, -1 right. */
  side: 1 | -1;
  /** The stretch along a→b its bumps take. */
  u0: number;
  u1: number;
  /** Style, height (to the track's middle line), gap between legs and corner size, measured from the copper. */
  pattern: TunePattern;
  bumps: number;
  /** The length of its copper, and of the straight track in its place. */
  length: number;
  straight: number;
  /** Bumps on both sides of the track (some of the desktop software's): made again here they are on one. */
  both: boolean;
}

/** Why a union that is a tuning cannot be worked on as one. */
export type TuningRefusal = 'not a tuning' | 'pair' | 'layers' | 'shape' | 'locked' | 'short';
export const TUNING_REFUSAL: Record<TuningRefusal, string> = {
  'not a tuning': 'That is not a length tuning',
  pair: 'A tuning of two nets (a differential pair\'s) is not edited as one object: remove it and tune the pair again',
  layers: 'The tuning\'s tracks are on more than one layer',
  shape: 'The tuning\'s tracks and arcs do not run as one line from end to end',
  locked: 'The tuning has locked tracks',
  short: 'The tuning\'s ends are at one place',
};

const arcEnds = (p: PcbArc): [Vec2, Vec2] => [
  { x: p.c.x + p.r * Math.cos(p.start * DEG), y: p.c.y + p.r * Math.sin(p.start * DEG) },
  { x: p.c.x + p.r * Math.cos(p.end * DEG), y: p.c.y + p.r * Math.sin(p.end * DEG) }];
const endsOf = (p: PcbTrack | PcbArc): [Vec2, Vec2] => (p.kind === 'track' ? [p.a, p.b] : arcEnds(p));
const arcSweep = (p: PcbArc) => (((p.end - p.start) % 360) + 360) % 360 || 360;
const primLength = (p: PcbTrack | PcbArc) => (p.kind === 'track' ? Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) : arcSweep(p) * DEG * p.r);

/**
 * The tuning a union is, read from its copper; or why it cannot be worked on as one. The chain is
 * followed from one free end to the other (ends meet within a quarter of the track's width: an arc's
 * ends are worked out from its angles and seldom land on a whole unit).
 */
export function readTuning(doc: PcbDocument, u: number): Tuning | TuningRefusal {
  if (!isTuningUnion(doc, u)) return 'not a tuning';
  const members = unionMembers(doc, u).prims.filter((p): p is PcbTrack | PcbArc => (p.kind === 'track' || p.kind === 'arc') && p.polygon === NO_NET && !p.keepout);
  if (members.length < 2) return 'shape';
  if (new Set(members.map((p) => p.net)).size > 1) return 'pair';
  if (new Set(members.map((p) => p.layer)).size > 1) return 'layers';
  const width = members.find((p) => p.kind === 'track')?.width ?? members[0]!.width;
  const tol = Math.max(width / 4, mil(0.2));
  const gap = (p: Vec2, q: Vec2) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
  // Each member's two ends. Ends that are one point are within a few units of each other (an arc's are worked out
  // from its angles); where the copper was drawn less exactly, within a quarter of the width. The tight measure is
  // tried first: a tuning has pieces shorter than the loose one, whose two ends would both pass for the same point.
  const ends = members.map(endsOf);
  const free = (within: number): [number, 0 | 1][] => {
    const out: [number, 0 | 1][] = [];
    ends.forEach((e, i) => { for (const k of [0, 1] as const) if (!ends.some((o, j) => j !== i && (gap(o[0], e[k]) <= within || gap(o[1], e[k]) <= within))) out.push([i, k]); });
    return out;
  };
  const TIGHT = 30;
  let starts = free(TIGHT), reach = TIGHT;
  if (starts.length !== 2) { starts = free(tol); reach = tol; }
  if (starts.length !== 2) return 'shape';
  let [at, from] = starts[0]!;
  const order: number[] = [], pts: Vec2[] = [ends[at]![from]];
  const used = new Set<number>();
  for (;;) {
    used.add(at); order.push(at);
    const p = members[at]!, out = ends[at]![from === 0 ? 1 : 0];
    // (an arc's middle, so that its height counts)
    if (p.kind === 'arc') { const m = (p.start + arcSweep(p) / 2) * DEG; pts.push({ x: p.c.x + p.r * Math.cos(m), y: p.c.y + p.r * Math.sin(m) }); }
    pts.push(out);
    // The piece that goes on from here: the nearest end within reach; two as near as each other is a branch
    let next = -1, nk: 0 | 1 = 0, best = Infinity, twice = false;
    for (let i = 0; i < members.length; i++) {
      if (used.has(i)) continue;
      for (const k of [0, 1] as const) {
        const g = gap(ends[i]![k], out);
        if (g > reach) continue;
        if (g < best) { twice = false; best = g; next = i; nk = k; } else if (g === best && i !== next) twice = true;
      }
    }
    if (twice) return 'shape';
    if (next < 0) break;
    at = next; from = nk;
  }
  if (used.size !== members.length) return 'shape';
  const a = { x: Math.round(pts[0]!.x), y: Math.round(pts[0]!.y) }, b = { x: Math.round(pts.at(-1)!.x), y: Math.round(pts.at(-1)!.y) };
  const straight = Math.hypot(b.x - a.x, b.y - a.y);
  if (straight < width) return 'short';
  const d = { x: (b.x - a.x) / straight, y: (b.y - a.y) / straight };
  const uv = (p: Vec2) => ({ u: (p.x - a.x) * d.x + (p.y - a.y) * d.y, v: -(p.x - a.x) * d.y + (p.y - a.y) * d.x });
  const local = pts.map(uv);
  const hi = Math.max(0, ...local.map((p) => p.v)), lo = Math.min(0, ...local.map((p) => p.v));
  const side: 1 | -1 = hi >= -lo ? 1 : -1;
  const amplitude = Math.round(Math.max(hi, -lo));
  const off = (p: { v: number }) => Math.abs(p.v) > tol;
  const first = local.findIndex(off), last = local.length - 1 - [...local].reverse().findIndex(off);
  if (first < 0) return 'shape';
  const u0 = Math.max(0, Math.round(local[Math.max(0, first - 1)]!.u)), u1 = Math.min(straight, Math.round(local[Math.min(local.length - 1, last + 1)]!.u));
  // Legs: the tracks that run across the base line; a bump's two are a pitch apart
  const chain = order.map((i) => members[i]!);
  const legs = chain.filter((p): p is PcbTrack => p.kind === 'track').map((p) => ({ a: uv(p.a), b: uv(p.b) }))
    .filter((s) => Math.abs(s.b.v - s.a.v) > 4 * Math.abs(s.b.u - s.a.u) && Math.abs(s.b.v - s.a.v) > tol).map((s) => (s.a.u + s.b.u) / 2).sort((x, y) => x - y);
  const arcs = chain.filter((p): p is PcbArc => p.kind === 'arc');
  const gaps = legs.slice(1).map((x, i) => x - legs[i]!).filter((g) => g > tol);
  const radius = arcs.length ? Math.min(...arcs.map((p) => p.r)) : 0;
  // (neither legs nor arcs: not bumps on a straight track, whatever else it is)
  if (!gaps.length && !radius) return 'shape';
  // (all arcs and no legs: a rounded tuning whose bumps are two quarter circles a side)
  const pitch = gaps.length ? Math.min(...gaps) : radius ? 2 * radius : amplitude;
  const diagonals = chain.filter((p): p is PcbTrack => p.kind === 'track').map((p) => ({ a: uv(p.a), b: uv(p.b) }))
    .filter((s) => { const du = Math.abs(s.b.u - s.a.u), dv = Math.abs(s.b.v - s.a.v); return du > tol && dv > tol && du < 2 * dv && dv < 2 * du; });
  const corner = radius || (diagonals.length ? Math.min(...diagonals.map((s) => Math.abs(s.b.u - s.a.u))) : 0);
  const style: TuneStyle = !arcs.length ? 'mitered' : radius >= (pitch / 2) * 0.97 ? 'rounded' : 'arcs';
  const pattern: TunePattern = { style, amplitude, space: Math.max(mil(1), Math.round(pitch - width)), miter: Math.max(0, Math.min(100, Math.round((corner / (pitch / 2)) * 100))) };
  // Bumps: the times the line leaves the base and comes back to it
  let bumps = 0, away = false;
  for (const p of local) { if (off(p) && !away) { bumps++; away = true; } else if (!off(p)) away = false; }
  return {
    union: u, name: (doc.unionNames ?? []).find((n) => n.index === u)?.name ?? '', smart: smartOf(doc, u)?.type === 4,
    net: chain[0]!.net, layer: chain[0]!.layer, width, prims: chain, a, b, side, u0, u1, pattern, bumps,
    length: chain.reduce((s, p) => s + primLength(p), 0), straight, both: Math.min(hi, -lo) > tol,
  };
}

/** The tuning a primitive belongs to, where it can be worked on as one. */
export function tuningOf(doc: PcbDocument, p: PcbPrim): Tuning | null {
  if (p.kind !== 'track' && p.kind !== 'arc') return null;
  const u = unionOf(doc, p);
  if (!u || !isTuningUnion(doc, u)) return null;
  const t = readTuning(doc, u);
  return typeof t === 'string' ? null : t;
}

/** What the net measures without the tuning's bumps: the straight track in its place. */
export const lengthWithout = (doc: PcbDocument, t: Tuning): number => netLength(doc, t.net) - t.length + t.straight;

export interface TuningShape {
  pattern: TunePattern;
  side: 1 | -1;
  u0: number;
  u1: number;
  /** The net's length to reach (the last bump is lowered to land on it); null: as many bumps as the stretch holds. */
  target: number | null;
  /** Where the stretch holds too few bumps for the target, take more of the track: first on towards its end, then back towards its start. */
  grow?: boolean;
}
/** The shape a tuning has now, with no target. */
export const shapeOf = (t: Tuning): TuningShape => ({ pattern: t.pattern, side: t.side, u0: t.u0, u1: t.u1, target: null });

/** The net's length the rules ask for (the longest of its matched nets, capped by a Length rule), where they give one in length. */
export function ruleLengthTarget(doc: PcbDocument, net: number): { target: number; why: string } | null {
  const r = ruleTarget(doc, net);
  return r && !r.ps ? { target: r.target, why: r.why } : null;
}

/**
 * The tuning made again in a shape: its pieces along a→b, with what they add and how many bumps.
 * Bumps keep their clearance from everything but the tuning's own copper, as when tuning by hand.
 */
export function tuningPieces(doc: PcbDocument, t: Tuning, s: TuningShape): AccordionResult {
  const removed = new Set(t.prims.map((p) => doc.prims.indexOf(p)).filter((i) => i >= 0));
  const world = new RouteWorld(doc, t.layer, { ...noPending(), removed });
  // (a twentieth of a mil under the target: the bumps' corners are rounded to whole units, and a tuning made again at
  // the length it has should keep the bumps it has, not get one more for a few units)
  const need = s.target === null ? Infinity : Math.max(0, s.target - lengthWithout(doc, t) - mil(0.05));
  if (need <= 0) return { pieces: [{ t: 'line', a: t.a, b: t.b }], added: 0, bumps: 0 };
  const pitch = s.pattern.space + t.width;
  const make = (u0: number, u1: number) => accordion(t.a, t.b, u0, u1, s.side, need, s.pattern, pitch, Math.max(t.width, mil(2)), (pts) => world.clear(t.net, t.width, pts));
  let r = make(s.u0, s.u1);
  if (s.grow && s.target !== null) {
    // (a bump's corners are rounded to whole units: within a mil is on the target)
    if (r.added < need - mil(1) && s.u1 < t.straight) r = make(s.u0, t.straight);
    if (r.added < need - mil(1) && s.u0 > 0) r = make(0, t.straight);
  }
  return r;
}

/** Records for pieces of a track's layer, width and net, in a union. */
export function pieceRecords(doc: PcbDocument, base: { layer: LayerId; width: number; net: number }, pieces: Piece[], u: number): { storage: string; rec: PcbRawRecord }[] {
  const recs: { storage: string; rec: PcbRawRecord }[] = [];
  const inUnion = (storage: string, r: PcbRawRecord) => withRecordUnion(storage, r, u) ?? r;
  const net = base.net === NO_NET ? undefined : base.net;
  for (const p of pieces) {
    if (p.t === 'line') {
      if (p.a.x !== p.b.x || p.a.y !== p.b.y) recs.push({ storage: 'Tracks6', rec: inUnion('Tracks6', freshRecord(doc, 'Tracks6', (tpl) => encodeTrack({ layer: base.layer, a: p.a, b: p.b, width: base.width, net }, tpl))) });
      continue;
    }
    const { start, end } = arcAngles(p);
    recs.push({ storage: 'Arcs6', rec: inUnion('Arcs6', freshRecord(doc, 'Arcs6', (tpl) => encodeArc({ layer: base.layer, c: p.c, r: p.r, start, end, width: base.width, net }, tpl))) });
  }
  return recs;
}

/**
 * The tuning's copper replaced by pieces, in the same union under the same name. The desktop
 * software's record of the tuning, if it has one, goes: it described the copper that was.
 * Each change is made once the one before is applied.
 */
export function rebuildTuning(doc: PcbDocument, t: Tuning, pieces: Piece[], add: (c: Change) => void): void {
  const recs = pieceRecords(doc, t, pieces, t.union);
  add(removePrims(doc, t.prims));
  if (recs.length) add(addPrimRecords(doc, recs));
  if (t.smart) {
    add(setUnionMeta(doc, [...(doc.unionNames ?? [])], (doc.smartUnions ?? []).filter((r) => smartInfo(r).index !== t.union)));
  }
}

/** A tuning taken away: the straight track back in its place, out of any union; the union's name and record go with it. */
export function straightenTuning(doc: PcbDocument, t: Tuning, add: (c: Change) => void): void {
  const recs = pieceRecords(doc, t, [{ t: 'line', a: t.a, b: t.b }], 0);
  add(removePrims(doc, t.prims));
  add(addPrimRecords(doc, recs));
  const m = metaWithout(doc, new Set([t.union]));
  add(setUnionMeta(doc, m.names, m.smart));
}

/** What a shape would make of the tuning, for a dialog or a handle to say: the net's length after, the bumps. */
export function tuningOutcome(doc: PcbDocument, t: Tuning, s: TuningShape): { result: AccordionResult; after: number; before: number } {
  const result = tuningPieces(doc, t, s);
  return { result, before: netLength(doc, t.net), after: lengthWithout(doc, t) + piecesLength(result.pieces) - t.straight };
}
