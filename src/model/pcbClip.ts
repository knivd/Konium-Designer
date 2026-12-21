/**
 * A copy of board objects apart from any editor: what Copy takes of a set of objects, every
 * object of a board as such a copy, the copy as it lands on another board (nets found by name,
 * parts fresh), and where it lies. Copy, Paste and the snippets build on it.
 */
import { emptyBox, type BBox, type Vec2 } from '../core/geom';
import { formatAltiumLength, parseLength } from '../core/units';
import type { PcbClip } from '../editors/clipboard';
import { cfbStream } from '../formats/cfb/cfb';
import type { PcbRawRecord } from '../formats/altium/framing';
import { decodePrim, detachedText, parseWideStrings, readVertices, writeVertices } from '../formats/altium/pcbdoc';
import { altiumFloat, transformRecord, type PointMap } from '../formats/altium/pcbTransform';
import { modelsOf } from './modelCarry';
import { NO_NET, type PcbDocument, type PcbPrim } from './pcb';
import { ownerOf, retarget, type addObjects } from './pcbEdit';

type Rec = { storage: string; rec: PcbRawRecord };
/** Objects of a board to copy: components and pours by their indices, free primitives as they stand. */
export interface PcbClipSet { components: number[]; polygons: number[]; prims: PcbPrim[] }

/** What Copy takes of these objects, referenced to `ref`: free primitives, each component with what it owns, the pours' definitions. */
export function pcbClipOf(doc: PcbDocument, set: PcbClipSet, ref: Vec2): PcbClip {
  // A text's WideStrings6 entry stays with this board: the copy takes its words instead
  const rec = (p: PcbPrim): Rec => { const r = doc.streams.get(p.src.storage)!.records[p.src.index]!; return { storage: p.src.storage, rec: p.kind === 'text' ? detachedText(r, p.text) : r }; };
  const bodies = doc.streams.get('ComponentBodies6')?.records ?? [];
  const clip: PcbClip = {
    kind: 'pcb', ref,
    records: set.prims.filter((p) => !('component' in p) || p.component === NO_NET || !doc.components[p.component]).map(rec),
    components: set.components.map((c) => ({
      bag: doc.components[c]!.bag.clone(),
      records: [
        ...doc.prims.filter((p) => 'component' in p && p.component === c && p.kind !== 'body').map(rec),
        // Bodies straight from their records: one that didn't decode as a primitive still goes along
        ...bodies.filter((b) => ownerOf(b, 'component') === c).map((b) => ({ storage: 'ComponentBodies6', rec: b })),
      ],
    })),
    polygons: set.polygons.map((i) => doc.polygons[i]!.bag.clone()),
    nets: new Map(doc.nets.map((n) => [n.index, n.name])),
  };
  // The STEP models the copied bodies name: a paste into another board brings them along
  clip.models = modelsOf([...clip.records, ...clip.components.flatMap((c) => c.records)].map((r) => r.rec), doc.cfb.root);
  return clip;
}

/** Everything on a board that a copy takes: every component, every pour, and the free primitives that are no pour's copper. */
export function pcbEverything(doc: PcbDocument): PcbClipSet {
  const seen = new Set<string>();
  const prims = doc.prims.filter((p) => {
    if ('component' in p && p.component !== NO_NET && doc.components[p.component]) return false;
    if ('polygon' in p && p.polygon !== NO_NET && doc.polygons[p.polygon]) return false;
    const k = `${p.src.storage}:${p.src.index}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { components: doc.components.map((_, i) => i), polygons: doc.polygons.map((_, i) => i), prims };
}

const rnd = (v: Vec2): Vec2 => ({ x: Math.round(v.x), y: Math.round(v.y) });
const lengthOf = (s: string) => parseLength(s) ?? 0;
const fmtLen = (c: number) => formatAltiumLength(Math.round(c));

/**
 * A copy as it lands on `doc` under `map`, turned by `rot` degrees: nets found by their names
 * (one the board lacks: no net), components without their link to a schematic (as fresh parts)
 * unless the copy is `linked`.
 */
export function landedClip(doc: PcbDocument, clip: PcbClip, map: PointMap, rot: number): Parameters<typeof addObjects>[1] {
  const byName = new Map(doc.nets.map((n) => [n.name, n.index]));
  const net = (n: number) => (n === NO_NET ? NO_NET : byName.get(clip.nets.get(n) ?? '') ?? NO_NET);
  const moved = (r: Rec): Rec => ({ storage: r.storage, rec: retarget(transformRecord(r.rec, map, rot, { storage: r.storage }), { net }) });
  const components = clip.components.map((c) => {
    const bag = c.bag.clone();
    const x = bag.get('X'), y = bag.get('Y');
    if (x && y) {
      const q = map({ x: lengthOf(x), y: lengthOf(y) });
      bag.set('X', fmtLen(q.x)); bag.set('Y', fmtLen(q.y));
    }
    bag.set('ROTATION', altiumFloat((Number(bag.get('ROTATION') ?? 0) + rot) % 360));
    if (!clip.linked) bag.delete('SOURCEUNIQUEID');
    bag.delete('UNIQUEID');
    return { bag, records: c.records.map(moved) };
  });
  const polygons = clip.polygons.map((b0) => {
    const b = b0.clone();
    b.set('NET', String(net(Number(b.get('NET') ?? NO_NET))));
    writeVertices(b, readVertices(b0).map((v) => ({ p: rnd(map(v.p)), arc: v.arc ? { c: map(v.arc.c), r: v.arc.r, sa: (v.arc.sa + rot) % 360, ea: (v.arc.ea + rot) % 360 } : undefined })));
    return b;
  });
  return { records: clip.records.map(moved), components, polygons };
}

/** The nets a copy's objects are on, by their numbers in the board copied from. */
export function clipNets(clip: PcbClip): Set<number> {
  const used = new Set<number>();
  const note = (n: number) => { if (n !== NO_NET) used.add(n); return n; };
  for (const r of [...clip.records, ...clip.components.flatMap((c) => c.records)]) retarget(r.rec, { net: note });
  for (const b of clip.polygons) note(Number(b.get('NET') ?? NO_NET));
  return used;
}

/** A copy's primitives as drawn (texts with their words, which the copy carries itself). */
export function clipPrims(clip: PcbClip, doc?: PcbDocument): PcbPrim[] {
  const wide = doc?.cfb ? parseWideStrings(cfbStream(doc.cfb.root, 'WideStrings6/Data')) : new Map<number, string>();
  const all = [...clip.records, ...clip.components.flatMap((c) => c.records)];
  return all.map((r, i) => decodePrim(r.storage, r.rec, i, wide)).filter((p): p is PcbPrim => !!p);
}

/** The box around a copy: its primitives' copper and outlines, its pours' outlines. Null when nothing has a place. */
export function clipBounds(clip: PcbClip): BBox | null {
  const b = emptyBox();
  const grow = (p: Vec2, r = 0) => { b.minX = Math.min(b.minX, p.x - r); b.minY = Math.min(b.minY, p.y - r); b.maxX = Math.max(b.maxX, p.x + r); b.maxY = Math.max(b.maxY, p.y + r); };
  for (const p of clipPrims(clip)) {
    switch (p.kind) {
      case 'track': grow(p.a, p.width / 2); grow(p.b, p.width / 2); break;
      case 'arc': grow(p.c, p.r + p.width / 2); break;
      case 'via': grow(p.at, p.diameter / 2); break;
      case 'pad': grow(p.at, Math.hypot(p.top.w, p.top.h) / 2); break;
      case 'fill': grow(p.a); grow(p.b); break;
      case 'text': if (!p.hidden) grow(p.at, p.height); break;
      case 'region': case 'body': for (const v of p.outline) grow(v); break;
      default: if ('at' in p) grow((p as { at: Vec2 }).at);
    }
  }
  for (const pb of clip.polygons) for (const v of readVertices(pb)) grow(v.p);
  return b.minX <= b.maxX ? b : null;
}
