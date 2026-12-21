/**
 * Putting length tuning on the board: the pattern and target from the settings (the Interactive
 * Length Tuning dialog), the changes that replace tracks by their tuned pieces, and Tools ›
 * Equalise Net Lengths (every net of each Matched Lengths rule tuned up to its longest, every net
 * under a Length rule's minimum tuned up to that).
 *
 * A target is a length or a time. A time (a rule in delay units, or a Manual target typed in
 * picoseconds) is tuned to by the delays of analysis/delay.ts: what a track still has to gain in
 * picoseconds is turned into length by its own layer's and width's delay, so the same shortfall
 * makes a longer accordion on a fast outer layer than on a slow inner one.
 */
import { addPrimRecords, freshRecord, removePrims } from './pcbEdit';
import { freshUnionName, nextUnion, setUnionMeta } from './unions';
import { withRecordUnion } from '../formats/altium/unions';
import type { PcbRawRecord } from '../formats/altium/framing';
import { encodeArc, encodeTrack } from '../formats/altium/pcbdoc';
import { NO_NET, type PcbDocument, type PcbTrack } from './pcb';
import { settings } from '../core/settings';
import { RouteWorld, noPending } from './router';
import { accordion, arcAngles, matchedGroups, matchedRules, netLength, ruleTarget, type Piece, type TunePattern, type TuneTarget } from './lengthTune';
import { isPath } from './netPath';
import { xsignalInfo } from './xsignals';
import { delayPerUnit, netTiming, netTimings } from '../analysis/delay';
import { ruleFor } from './drc';
import { ruleEnabled, ruleKind, type PcbRule } from '../formats/altium/rules';
import type { LayerId } from './layers';
import { ruleLength } from '../formats/altium/rules';
import type { Change } from '../core/undo';

const mil = (n: number) => Math.round(n * 10_000);

/** The tuning pattern from the settings (Tab dialog), in board units: a layer's own where one is kept for it, else the common one. */
export function tunePattern(layer?: LayerId): TunePattern {
  const own = layer !== undefined ? settings.pcbTuneLayers[String(layer)] : undefined;
  if (own) return { style: own.style, amplitude: mil(own.amplitude), space: mil(own.space), miter: own.miter };
  return { style: settings.pcbTuneStyle, amplitude: mil(settings.pcbTuneAmplitude), space: mil(settings.pcbTuneSpace), miter: settings.pcbTuneMiter };
}

/** A net's measure in a target's units: its routed length, or its delay in picoseconds. */
export const netMeasure = (doc: PcbDocument, net: number, ps?: boolean): number => (ps ? netTiming(doc, net).delay : netLength(doc, net));

/** The target for a net (or pair): typed (a length, or a time in picoseconds), another net's, or from the rules. */
export function tuneTarget(doc: PcbDocument, net: number): TuneTarget | null {
  const ps = settings.pcbTuneUnits === 'delay';
  const manual = (why: string): TuneTarget => (ps ? { target: settings.pcbTuneManualPs, why, ps: true } : { target: mil(settings.pcbTuneManual), why });
  if (settings.pcbTuneTarget === 'manual') return manual('Manual');
  if (settings.pcbTuneTarget === 'net') {
    const n = doc.nets.findIndex((x) => x.name === settings.pcbTuneFromNet);
    return n >= 0 ? { target: netMeasure(doc, n, ps), why: `net ${settings.pcbTuneFromNet}`, ...(ps ? { ps: true } : {}) } : null;
  }
  if (settings.pcbTuneTarget === 'xsignal') {
    // An xSignal through this net, to a length: the net is to gain what the xSignal lacks (by length, whatever the units)
    const info = xsignalInfo(doc), k = info.list.findIndex((x) => x.name === settings.pcbTuneXSignal), path = info.paths[k];
    if (k < 0 || !isPath(path) || !path.nets.includes(net)) return null;
    return { target: netLength(doc, net) + (mil(settings.pcbTuneXSignalLength) - path.length), why: `xSignal ${settings.pcbTuneXSignal}` };
  }
  return ruleTarget(doc, net) ?? manual('Manual (no Length or Matched Lengths rule)');
}

/** A lane of the tuning: the track it replaces and its pieces. */
export interface Lane { track: PcbTrack; pieces: Piece[] }

/**
 * Put tuned pieces on the board in place of their tracks, as one union named "Interactive Length
 * Tunings" as AD17 names them (a plain union: AD's own tunings also carry a SmartUnions record
 * that rebuilds them, which Konium doesn't write [est]). Each change is made once the one
 * before is applied (stream lists are replaced as they go).
 */
export function tuneChanges(doc: PcbDocument, lanes: Lane[], add: (c: Change) => void): void {
  const u = nextUnion(doc), name = freshUnionName(doc, 'Interactive Length Tunings');
  const recs: { storage: string; rec: PcbRawRecord }[] = [];
  const inUnion = (storage: string, r: PcbRawRecord) => withRecordUnion(storage, r, u) ?? r;
  for (const { track: t, pieces } of lanes) {
    const net = t.net === NO_NET ? undefined : t.net;
    for (const p of pieces) {
      if (p.t === 'line') {
        if (p.a.x !== p.b.x || p.a.y !== p.b.y) recs.push({ storage: 'Tracks6', rec: inUnion('Tracks6', freshRecord(doc, 'Tracks6', (tpl) => encodeTrack({ layer: t.layer, a: p.a, b: p.b, width: t.width, net }, tpl))) });
        continue;
      }
      const { start, end } = arcAngles(p);
      recs.push({ storage: 'Arcs6', rec: inUnion('Arcs6', freshRecord(doc, 'Arcs6', (tpl) => encodeArc({ layer: t.layer, c: p.c, r: p.r, start, end, width: t.width, net }, tpl))) });
    }
  }
  add(removePrims(doc, lanes.map((l) => l.track)));
  if (recs.length) add(addPrimRecords(doc, recs));
  add(setUnionMeta(doc, [...(doc.unionNames ?? []), { index: u, name }], [...(doc.smartUnions ?? [])]));
}

export interface EqualiseReport { nets: { name: string; before: number; after: number; target: number; /** Measured in picoseconds (a rule in delay units). */ ps?: boolean }[]; short: number }

const probeOf = (net: number): PcbTrack => ({ kind: 'track', src: { storage: 'Tracks6', index: -1 }, layer: 1, a: { x: 0, y: 0 }, b: { x: 0, y: 0 }, width: 0, net, component: NO_NET, polygon: NO_NET, locked: false, keepout: false });

/**
 * Tools › Equalise Net Lengths: in each Matched Lengths rule, nets shorter than the longest by
 * more than the tolerance get accordions on their longest tracks (either side, the pattern of
 * the tuning dialog, each layer's own where it has one) until they reach it or run out of room;
 * then every net that a Length rule gives a minimum, and that is under it, is tuned up to that
 * minimum. A rule in delay units is worked in picoseconds. `apply` puts each change on the board
 * at once, so the next track sees the bumps already placed. `only`: just these nets (the longest
 * of each rule's nets is still the target). `pat`: one pattern for every layer.
 */
export function equaliseNetLengths(doc: PcbDocument, apply: (c: Change) => void, pat?: TunePattern, only?: Set<number>): EqualiseReport {
  const report: EqualiseReport = { nets: [], short: 0 };
  /** One net tuned up to a target in the rule's units; what is left short of it. */
  const tune = (net: number, target: number, ps: boolean, tol: number, said = target): void => {
    const per = ps ? delayPerUnit(doc) : null;
    const before = netMeasure(doc, net, ps);
    if (target - before <= tol) return;
    let now = before;
    const tracks = doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.net === net && p.polygon === NO_NET && !p.keepout && p.component === NO_NET)
      .sort((a, b) => Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y) - Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y));
    for (const t0 of tracks) {
      // (to within a unit of length, or a hundredth of a picosecond)
      if (target - now <= (ps ? 0.01 : 1)) break;
      // The track as it is on the board now (earlier changes rebuilt the list)
      const t = doc.prims.find((p): p is PcbTrack => p.kind === 'track' && p.net === net && p.layer === t0.layer && p.a.x === t0.a.x && p.a.y === t0.a.y && p.b.x === t0.b.x && p.b.y === t0.b.y);
      if (!t) continue;
      const len = Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y);
      const p = pat ?? tunePattern(t.layer), pitch = p.space + t.width;
      if (len < pitch * 3) continue;
      // What this track has to add, as length: a time by its own layer's delay
      const each = per ? per(t.layer, t.width) : 1;
      const world = new RouteWorld(doc, t.layer, { ...noPending(), removed: new Set([doc.prims.indexOf(t)]) });
      const clear = (pts: { x: number; y: number }[]) => world.clear(net, t.width, pts);
      let best: ReturnType<typeof accordion> | null = null;
      for (const side of [1, -1] as const) {
        const r = accordion(t.a, t.b, pitch, len - pitch, side, (target - now) / each, p, pitch, Math.max(t.width, mil(2)), clear);
        if (!best || r.added > best.added) best = r;
      }
      if (!best?.bumps) continue;
      tuneChanges(doc, [{ track: t, pieces: best.pieces }], apply);
      now += best.added * each;
    }
    const after = netMeasure(doc, net, ps);
    report.nets.push({ name: doc.nets[net]?.name ?? '', before, after, target: said, ...(ps ? { ps: true } : {}) });
    if (target - after > tol) report.short++;
  };
  for (const rule of matchedRules(doc)) for (const nets of matchedGroups(doc, rule)) {
    if (nets.length < 2) continue;
    const ps = rule.bag.bool('USEDELAYUNITS');
    const tol = ps ? Number(rule.bag.get('DELAYTOLERANCE') ?? '0') || 0 : ruleLength(rule, 'TOLERANCE', '1000mil');
    const timings = ps ? netTimings(doc, new Set(nets)) : null;
    const target = Math.max(...nets.map((n) => (timings ? timings.get(n)?.delay ?? 0 : netLength(doc, n))));
    // (ActiveRoute's meander: only the nets it has just routed)
    for (const net of nets) if (!only || only.has(net)) tune(net, target, ps, tol);
  }
  // A Length rule's minimum: every routed net under it is brought up to it
  const lengthRules = doc.rules.filter((r: PcbRule) => ruleKind(r) === 'Length' && ruleEnabled(r));
  if (lengthRules.length) {
    const routed = new Set(doc.prims.filter((p): p is PcbTrack => p.kind === 'track' && p.net !== NO_NET && p.polygon === NO_NET && !p.keepout).map((p) => p.net));
    for (const net of routed) {
      if (only && !only.has(net)) continue;
      const rule = ruleFor(doc, 'Length', probeOf(net));
      if (!rule) continue;
      const ps = rule.bag.bool('USEDELAYUNITS');
      const min = ps ? Number(rule.bag.get('MINDELAY') ?? '0') || 0 : ruleLength(rule, 'MINLIMIT', '0mil');
      // (a hair over the minimum, so that the rounding of a bump's corners cannot leave the net a hair under it)
      const over = ps ? 0.05 : 200;
      // (the report names the rule's own minimum)
      if (min > 0) tune(net, min + over, ps, over, min);
    }
  }
  return report;
}
