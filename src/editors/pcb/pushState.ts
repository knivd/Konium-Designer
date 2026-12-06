/**
 * What a route has pushed while it is being made (Push Obstacles, Hug And Push Obstacles), for
 * the routing tools that push: Interactive Routing, Interactive Multi-Routing and Interactive
 * Differential Pair Routing. The board is not touched until the route is finished: the pushes of
 * the stretches placed so far are held (`Pending`, model/router.ts), the board's own copper that
 * was moved is hidden and drawn by the tool where it now lies, and when the route is finished
 * the lot goes into the board in the route's own undo step. A route stepped back or left
 * unfinished leaves everything where it was.
 */
import type { Vec2 } from '../../core/geom';
import type { ToolOverlay } from '../../core/tools';
import { hexToRgb, settings } from '../../core/settings';
import type { PcbRawRecord } from '../../formats/altium/framing';
import type { TrackFields } from '../../formats/altium/pcbdoc';
import { TRACK, VIA, put } from '../../formats/altium/pcbLayouts';
import { carryPrimInfo } from '../../formats/altium/primInfo';
import { layerColour, type LayerId } from '../../model/layers';
import { NO_NET, type PcbDocument, type PcbPrim } from '../../model/pcb';
import { clonePending, type Pending, type PushedVia, type RItem, type Shoved } from '../../model/router';
import { primKey } from './PcbEditor';

/** What one stretch of a route pushes. */
export interface Pushed { shoved: Shoved[]; vias: PushedVia[] }
export const NO_PUSH: Pushed = { shoved: [], vias: [] };

/** What gives way to a route in Push and Hug And Push: the free tracks, and with Allow Via Pushing the free vias (and their holes). */
export function givesWay(doc: PcbDocument): (it: RItem) => boolean {
  return (it) => {
    if (it.movable) return true;
    if (!settings.pcbAllowViaPushing || it.prim < 0 || (it.kind !== 'via' && it.kind !== 'hole')) return false;
    const v = doc.prims[it.prim];
    return !!v && v.kind === 'via' && !v.locked && !('component' in v && v.component !== NO_NET);
  };
}

/** The pushes of a stretch just placed join those held: the board's tracks go, their new runs come; a via stands where it was pushed to. */
export function takePushes(pending: Pending, pushed: Pushed, layer: LayerId): Pending {
  if (!pushed.shoved.length && !pushed.vias.length) return pending;
  const p = clonePending(pending);
  for (const v of pushed.vias) {
    p.vias.set(v.prim, v.to);
    for (const d of v.dragged) p.ends.set(d.prim, { a: d.a, b: d.b });
  }
  const dropV = new Set<number>();
  for (const s of pushed.shoved) for (const it of s.line.items) { if (it.prim >= 0) p.removed.add(it.prim); else if (it.vid !== undefined) dropV.add(it.vid); }
  p.tracks = p.tracks.filter((_, i) => !dropV.has(i));
  for (const s of pushed.shoved) for (let i = 1; i < s.pts.length; i++) p.tracks.push({ layer: s.layer ?? layer, a: s.pts[i - 1]!, b: s.pts[i]!, width: s.line.width, net: s.line.net });
  return p;
}

/** The board objects the tool draws itself, at their pushed places (hidden on the board meanwhile). */
export function pushedKeys(doc: PcbDocument, pending: Pending, pushed: Pushed): Set<string> {
  const keys = new Set<string>(), prims = doc.prims;
  const add = (i: number) => { const p = prims[i]; if (p) keys.add(primKey(p)); };
  for (const i of pending.removed) add(i);
  for (const s of pushed.shoved) for (const it of s.line.items) if (it.prim >= 0) add(it.prim);
  for (const i of [...pending.vias.keys(), ...pending.ends.keys(), ...pushed.vias.flatMap((v) => [v.prim, ...v.dragged.map((d) => d.prim)])]) add(i);
  return keys;
}

/** Pushed copper drawn: what the route has moved so far, and over it what the stretch being shown moves. */
export function pushedOverlay(doc: PcbDocument, pending: Pending, pushed: Pushed, layer: LayerId): { segments: NonNullable<ToolOverlay['segments']>; circles: NonNullable<ToolOverlay['circles']> } {
  const segments: NonNullable<ToolOverlay['segments']> = [], circles: NonNullable<ToolOverlay['circles']> = [];
  const movedNow = new Set<number>();
  for (const s of pushed.shoved) for (const it of s.line.items) if (it.vid !== undefined) movedNow.add(it.vid);
  pending.tracks.forEach((t, i) => { if (!movedNow.has(i)) segments.push({ a: t.a, b: t.b, width: t.width, color: layerColour(t.layer) }); });
  for (const s of pushed.shoved) for (let i = 1; i < s.pts.length; i++) segments.push({ a: s.pts[i - 1]!, b: s.pts[i]!, width: s.line.width, color: layerColour(s.layer ?? layer) });
  const lookVias = new Map(pushed.vias.map((v) => [v.prim, v.to] as const));
  const lookEnds = new Map(pushed.vias.flatMap((v) => v.dragged.map((d) => [d.prim, d] as const)));
  const prims = doc.prims;
  for (const [i, e] of new Map<number, { a: Vec2; b: Vec2 }>([...pending.ends, ...lookEnds])) { const t = prims[i]; if (t?.kind === 'track') segments.push({ a: e.a, b: e.b, width: t.width, color: layerColour(t.layer) }); }
  for (const [i, at] of new Map([...pending.vias, ...lookVias])) {
    const v = prims[i];
    if (v?.kind === 'via') circles.push({ c: at, r: v.diameter / 2, color: hexToRgb(settings.pcbViaColour) }, { c: at, r: v.hole / 2, color: hexToRgb(settings.pcbHoleColour) });
  }
  return { segments, circles };
}

/**
 * What a finished route's pushes come to on the board: the records of the vias (and of tracks
 * whose ends alone moved) changed in place, the tracks that were led elsewhere removed, and
 * their new runs to be added (with the route's own tracks, in one go).
 */
export function pendingToBoard(doc: PcbDocument, pending: Pending): { records: { storage: string; index: number; after: PcbRawRecord }[]; removed: PcbPrim[]; tracks: TrackFields[] } {
  const removed = [...pending.removed].map((i) => doc.prims[i]!).filter(Boolean);
  const records = [
    ...[...pending.vias].map(([i, at]) => ({ p: doc.prims[i], fn: (s: Uint8Array) => { put(s, VIA.x, Math.round(at.x)); put(s, VIA.y, Math.round(at.y)); } })),
    ...[...pending.ends].map(([i, e]) => ({ p: doc.prims[i], fn: (s: Uint8Array) => { put(s, TRACK.x1, Math.round(e.a.x)); put(s, TRACK.y1, Math.round(e.a.y)); put(s, TRACK.x2, Math.round(e.b.x)); put(s, TRACK.y2, Math.round(e.b.y)); } })),
  ].filter((m) => m.p && !pending.removed.has(doc.prims.indexOf(m.p))).map(({ p, fn }) => {
    const rec = doc.streams.get(p!.src.storage)!.records[p!.src.index]!;
    const subs = rec.subs.map((x) => x.slice());
    fn(subs[0]!);
    const after: PcbRawRecord = { tag: rec.tag, subs };
    carryPrimInfo(rec, after);
    return { storage: p!.src.storage, index: p!.src.index, after };
  });
  const tracks: TrackFields[] = pending.tracks.map((t) => ({ layer: t.layer, a: t.a, b: t.b, width: t.width, net: t.net === NO_NET ? undefined : t.net }));
  return { records, removed, tracks };
}
