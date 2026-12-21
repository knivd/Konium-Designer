/**
 * A length tuning as an object. On the board a tuning is a union of tracks and arcs (unions.ts): one
 * the desktop software wrote (a SmartUnions record of type 4) or one made here ("Interactive Length
 * Tunings"). Read back from its copper it is a straight track with bumps on it: where the track
 * runs, which stretch of it the bumps take and on which side, how high they are, how far apart
 * their legs, how their corners are made. That is enough to make it again with another height,
 * stretch, gap or style (lengthTune.ts: accordion), which is what its handles and its properties do.
 *
 * A tuning the desktop software made in its Rounded style is read as what it is, a wave about the
 * track's own line (tuningWave.ts), with the settings its record holds; made again it stays that,
 * and its record is written again with it. One it made in another style is read from its copper as
 * bumps: made again here it is this program's from then on, and the record, which would no longer
 * describe the copper, is taken out; the union and its name stay.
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
import { readSmartTuning, waveGain, wavePieces, writeSmartTuning, type SmartTuning, type WaveShape } from './tuningWave';
import { inPour } from './pcb';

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
  /** The desktop software's Rounded tuning: a wave about the track's line, with what its record says. */
  wave?: TuningWave;
}

export interface TuningWave {
  /** The gap between the arcs and the maximum amplitude, as its record has them (the amplitude sets its box alone). */
  gap: number; maxAmplitude: number;
  /** Clip To Target Length. */
  clip: boolean;
  shape: WaveShape;
  /** The straight tracks that go on from its two ends along the same line, and how far its box can grow into each. */
  before: PcbTrack | null; after: PcbTrack | null; room0: number; room1: number;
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
  // (a tuning with the desktop software's record is read from the end its record starts at, so that the two agree)
  const smart = smartOf(doc, u), rec = smart?.type === 4 ? readSmartTuning(smart.rec) : null;
  if (rec && gap(ends[starts[1]![0]]![starts[1]![1]], rec.s) < gap(ends[starts[0]![0]]![starts[0]![1]], rec.s)) starts.reverse();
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
  // (off the base line: by a quarter of the width, or by a tenth of the height where the bumps are lower than that says)
  const offAt = Math.min(tol, Math.max(amplitude / 10, 30));
  const off = (p: { v: number }) => Math.abs(p.v) > offAt;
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
  const diagonals = chain.filter((p): p is PcbTrack => p.kind === 'track').map((p) => ({ a: uv(p.a), b: uv(p.b) }))
    .filter((s) => { const du = Math.abs(s.b.u - s.a.u), dv = Math.abs(s.b.v - s.a.v); return du > tol && dv > tol && du < 2 * dv && dv < 2 * du; });
  const corner = radius || (diagonals.length ? Math.min(...diagonals.map((s) => Math.abs(s.b.u - s.a.u))) : 0);
  // (neither legs nor corners: not bumps on a straight track, whatever else it is)
  if (!gaps.length && !corner) return 'shape';
  // A bump's two legs are a pitch apart. A bump lower than its pitch has no legs: its corners meet at half its
  // height and a straight top is left between them, so the pitch is the two corners and that top (nothing, where
  // the bump is two quarter circles a side).
  const tops = chain.filter((p): p is PcbTrack => p.kind === 'track').map((p) => ({ a: uv(p.a), b: uv(p.b) }))
    .filter((s) => Math.abs(Math.abs(s.a.v) - amplitude) <= tol && Math.abs(Math.abs(s.b.v) - amplitude) <= tol).map((s) => Math.abs(s.b.u - s.a.u));
  const pitch = gaps.length ? Math.min(...gaps) : 2 * corner + (tops.length ? Math.min(...tops) : 0);
  // (arcs as large as the pitch or the height lets them be: rounded; smaller: mitred with arcs)
  const style: TuneStyle = !arcs.length ? 'mitered' : radius >= (pitch / 2) * 0.97 || radius >= (amplitude / 2) * 0.97 ? 'rounded' : 'arcs';
  const pattern: TunePattern = { style, amplitude, space: Math.max(mil(1), Math.round(pitch - width)), miter: Math.max(0, Math.min(100, Math.round((corner / (pitch / 2)) * 100))) };
  // Bumps: the times the line leaves the base and comes back to it
  let bumps = 0, away = false;
  for (const p of local) { if (off(p) && !away) { bumps++; away = true; } else if (!off(p)) away = false; }
  const base = {
    union: u, name: (doc.unionNames ?? []).find((n) => n.index === u)?.name ?? '', smart: smartOf(doc, u)?.type === 4,
    net: chain[0]!.net, layer: chain[0]!.layer, width, prims: chain, a, b, length: chain.reduce((s, p) => s + primLength(p), 0), straight,
  };
  const wave = rec?.style === 2 ? waveOf(doc, rec, chain, a, d, straight, width, tol) : null;
  if (wave) {
    return { ...base, side: wave.shape.first, u0: Math.round(wave.shape.lead), u1: Math.round(straight - wave.shape.tail),
      pattern: { style: 'rounded', amplitude: Math.round((wave.gap + width) / 2), space: wave.gap, miter: 100 }, bumps: wave.shape.arcs, both: false, wave };
  }
  return { ...base, side, u0, u1, pattern, bumps, both: Math.min(hi, -lo) > tol };
}

/**
 * The desktop software's Rounded tuning in a chain, where its record says Rounded and the copper is
 * that wave: a straight lead or none, half circles of one radius with their centres on the line and
 * by turns on either side, a straight tail or none.
 */
function waveOf(doc: PcbDocument, rec: SmartTuning, chain: (PcbTrack | PcbArc)[], a: Vec2, d: Vec2, straight: number, width: number, tol: number): TuningWave | null {
  const arcs = chain.filter((p): p is PcbArc => p.kind === 'arc');
  const inner = chain.slice(chain[0]!.kind === 'track' ? 1 : 0, chain.at(-1)!.kind === 'track' ? chain.length - 1 : chain.length);
  if (!arcs.length || inner.length !== arcs.length) return null;
  const r = arcs[0]!.r, pitch = 2 * r;
  const v = (p: Vec2) => -(p.x - a.x) * d.y + (p.y - a.y) * d.x;
  const sideOf = (p: PcbArc): 1 | -1 => { const m = (p.start + arcSweep(p) / 2) * DEG; return v({ x: p.c.x + p.r * Math.cos(m), y: p.c.y + p.r * Math.sin(m) }) >= 0 ? 1 : -1; };
  for (const [i, p] of arcs.entries()) {
    if (Math.abs(p.r - r) > tol || Math.abs(v(p.c)) > tol || Math.abs(arcSweep(p) - 180) > 2) return null;
    if (i && sideOf(p) === sideOf(arcs[i - 1]!)) return null;
  }
  // (the record's gap where the copper agrees with it; else the copper's)
  const gap = Math.abs(rec.gap + width - pitch) <= 2 * tol ? rec.gap : Math.max(1, Math.round(pitch - width));
  const lead = chain[0]!.kind === 'track' ? primLength(chain[0]!) : 0, tail = chain.at(-1)!.kind === 'track' ? primLength(chain.at(-1)!) : 0;
  // The straight track that goes on from an end along the line: free, unlocked, of the net and layer
  const b = { x: a.x + d.x * straight, y: a.y + d.y * straight };
  const mine = new Set<PcbPrim>(chain);
  const onward = (end: Vec2, dir: 1 | -1): { track: PcbTrack | null; room: number } => {
    for (const p of doc.prims) {
      if (p.kind !== 'track' || mine.has(p) || p.net !== chain[0]!.net || p.layer !== chain[0]!.layer || p.locked || p.keepout || inPour(p) || unionOf(doc, p)) continue;
      for (const [near, far] of [[p.a, p.b], [p.b, p.a]] as const) {
        if (Math.max(Math.abs(near.x - end.x), Math.abs(near.y - end.y)) > tol) continue;
        const along = ((far.x - end.x) * d.x + (far.y - end.y) * d.y) * dir, across = Math.abs(-(far.x - end.x) * d.y + (far.y - end.y) * d.x);
        if (along > tol && across <= Math.max(tol, along / 1000)) return { track: p, room: along };
      }
    }
    return { track: null, room: 0 };
  };
  const before = onward(a, -1), after = onward(b, 1);
  return { gap, maxAmplitude: rec.amplitude, clip: rec.clip, shape: { lead, tail, first: sideOf(arcs[0]!), arcs: arcs.length },
    before: before.track, after: after.track, room0: before.room, room1: after.room };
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
  /** The end of the stretch that is held still (the other is the one being moved): the bumps are laid from it. 'start' where not said. */
  anchor?: 'start' | 'end';
}
/** What a shape makes of a tuning: its pieces; for a wave, also the ends of its box, which may have moved along the line. */
export type TuningResult = AccordionResult & { box?: { s: Vec2; e: Vec2 } };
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
export function tuningPieces(doc: PcbDocument, t: Tuning, s: TuningShape): TuningResult {
  // (a twentieth of a mil under the target: the bumps' corners are rounded to whole units, and a tuning made again at
  // the length it has should keep the bumps it has, not get one more for a few units)
  const need = s.target === null ? Infinity : Math.max(0, s.target - lengthWithout(doc, t) - mil(0.05));
  const pitch = s.pattern.space + t.width;
  if (t.wave) {
    // A wave: its box runs from u0 to u1 along the line (past the tuning's own ends where a straight track goes on
    // there), and the arcs are laid from the end that is held, keeping the lead and the side they have there
    const w = t.wave, d = { x: (t.b.x - t.a.x) / t.straight, y: (t.b.y - t.a.y) / t.straight };
    const u0 = Math.max(-w.room0, Math.min(s.u0, s.u1 - pitch)), u1 = Math.min(t.straight + w.room1, Math.max(s.u1, u0 + pitch));
    const at = (u: number): Vec2 => (u === 0 ? t.a : u === t.straight ? t.b : { x: Math.round(t.a.x + d.x * u), y: Math.round(t.a.y + d.y * u) });
    const anchor = s.anchor ?? 'start', was = w.gap + t.width;
    // (a lead of one pitch, as the desktop software leaves before the first arc, stays one pitch where the gap changes,
    // and is left again at the start when it is the start that moves)
    const pitchLead = (x: number) => Math.abs(x - was) <= 4;
    const kept = anchor === 'start' ? w.shape.lead : w.shape.tail;
    const last: 1 | -1 = w.shape.arcs % 2 === 1 ? w.shape.first : w.shape.first === 1 ? -1 : 1;
    const r = wavePieces(at(u0), at(u1), pitch, {
      anchor, keep: pitchLead(kept) ? pitch : kept, side: anchor === 'start' ? w.shape.first : last,
      least: anchor === 'end' && pitchLead(w.shape.lead) ? pitch : 0,
      ...(Number.isFinite(need) ? { most: need / waveGain(pitch) } : {}),
    });
    return { pieces: r.pieces, added: r.shape.arcs * waveGain(pitch), bumps: r.shape.arcs, box: { s: at(u0), e: at(u1) } };
  }
  const removed = new Set(t.prims.map((p) => doc.prims.indexOf(p)).filter((i) => i >= 0));
  const world = new RouteWorld(doc, t.layer, { ...noPending(), removed });
  if (need <= 0) return { pieces: [{ t: 'line', a: t.a, b: t.b }], added: 0, bumps: 0 };
  const clear = (pts: Vec2[]) => world.clear(t.net, t.width, pts);
  const low = Math.max(t.width, mil(2));
  // Laid from the start of the stretch on; or, with its end held, from the end back (the same bumps made on the
  // track read the other way, and the pieces turned round)
  const make = (u0: number, u1: number): AccordionResult => {
    if (s.anchor !== 'end') return accordion(t.a, t.b, u0, u1, s.side, need, s.pattern, pitch, low, clear);
    const back = accordion(t.b, t.a, t.straight - u1, t.straight - u0, s.side === 1 ? -1 : 1, need, s.pattern, pitch, low, clear);
    return { ...back, pieces: back.pieces.reverse().map((p): Piece => (p.t === 'line' ? { t: 'line', a: p.b, b: p.a } : { ...p, from: p.from + p.sweep, sweep: -p.sweep })) };
  };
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
export function rebuildTuning(doc: PcbDocument, t: Tuning, pieces: Piece[], add: (c: Change) => void, wave?: { box: { s: Vec2; e: Vec2 }; gap: number; maxAmplitude: number }): void {
  const recs = pieceRecords(doc, t, pieces, t.union);
  if (t.wave && wave) {
    // A wave: its box may have moved along the line. The straight track that goes on from an end is made shorter
    // or longer to meet it (a new one where there was none), outside the union; and the record is written again.
    const { s, e } = wave.box, w = t.wave;
    const gone: PcbPrim[] = [...t.prims], outer: { storage: string; rec: PcbRawRecord }[] = [];
    const same = (p: Vec2, q: Vec2) => p.x === q.x && p.y === q.y;
    const far = (n: PcbTrack, end: Vec2) => (Math.hypot(n.a.x - end.x, n.a.y - end.y) > Math.hypot(n.b.x - end.x, n.b.y - end.y) ? n.a : n.b);
    const line = (from: Vec2, to: Vec2, width: number) => { if (!same(from, to)) outer.push(...pieceRecords(doc, { layer: t.layer, width, net: t.net }, [{ t: 'line', a: from, b: to }], 0)); };
    if (!same(s, t.a)) { if (w.before) { gone.push(w.before); line(far(w.before, t.a), s, w.before.width); } else line(t.a, s, t.width); }
    if (!same(e, t.b)) { if (w.after) { gone.push(w.after); line(e, far(w.after, t.b), w.after.width); } else line(e, t.b, t.width); }
    const was = netLength(doc, t.net);
    add(removePrims(doc, gone));
    add(addPrimRecords(doc, [...outer, ...recs]));
    const length = was - t.length + t.straight + (piecesLength(pieces) - Math.hypot(e.x - s.x, e.y - s.y));
    add(setUnionMeta(doc, [...(doc.unionNames ?? [])], (doc.smartUnions ?? []).map((r) => (smartInfo(r).index === t.union ? writeSmartTuning(r, { s, e, width: t.width, pieces, gap: wave.gap, amplitude: wave.maxAmplitude, netLength: length }) : r))));
    return;
  }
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
export function tuningOutcome(doc: PcbDocument, t: Tuning, s: TuningShape): { result: TuningResult; after: number; before: number } {
  const result = tuningPieces(doc, t, s);
  // (a wave's box may have moved along the line: what its pieces add is over the straight way from end to end of it)
  const under = result.box ? Math.hypot(result.box.e.x - result.box.s.x, result.box.e.y - result.box.s.y) : t.straight;
  return { result, before: netLength(doc, t.net), after: lengthWithout(doc, t) + piecesLength(result.pieces) - under };
}
