/**
 * Reuse blocks (R27): a piece of schematic with its placed and routed layout, kept and placed
 * again as one. A block is a schematic snippet and a board snippet of one name in one folder
 * (Name.SchDoc, Name.PcbDoc: src/model/snippets.ts), tied by designators: the part U1 of the
 * schematic half is the component U1 of the board half.
 *
 * Two steps put a block on another board.
 *  1. Its schematic half is placed on a sheet. Each part then carries three hidden parameters:
 *     which block it came from, which part of the block it is, and which placement (so that a
 *     block placed twice is two groups).
 *  2. Design › Update PCB Document finds those parts. Parts of one placement that are not on the
 *     board yet come from the block's board half: its components as laid out, with their own
 *     footprints, under the designators and nets they have in this design, and with them the
 *     block's free copper, each piece on the net its pads have here.
 *
 * This file is the model of both steps, apart from any screen or storage.
 */
import { distToSegment, emptyBox, type BBox, type Vec2 } from '../core/geom';
import { L } from './layers';
import type { PcbClip, SchClip } from '../editors/clipboard';
import { PropertyBag } from '../formats/altium/props';
import { detachedText, readVertices } from '../formats/altium/pcbdoc';
import type { CompiledComponent, CompiledProject } from './compile';
import { NO_NET, type PcbDocument, type PcbPrim } from './pcb';
import { clipBounds, pcbClipOf, pcbEverything, type PcbClipSet } from './pcbClip';
import { retarget } from './pcbEdit';
import { SR } from './sch';
import { uniqueId } from './schEdit';

/** The parameters a part placed from a block carries (hidden). */
export const BLOCK_PARAMS = { block: 'ReuseBlock', ref: 'ReuseBlockRef', instance: 'ReuseBlockInstance' } as const;
const MARKS = new Set<string>(Object.values(BLOCK_PARAMS).map((n) => n.toLowerCase()));

/* ── step 1: the schematic half ── */

type Item = SchClip['items'][number];
const recordOf = (it: Item) => it.bag.int('RECORD', -1);

/** A copy's parts without any block marks: a block is kept clean, and a part of one block made part of another forgets the first. */
export function unmarkedItems(items: Item[]): Item[] {
  const drop = new Set<number>();
  items.forEach((it, k) => {
    if (it.owner >= 0 && recordOf(it) === SR.PARAMETER && MARKS.has((it.bag.get('NAME') ?? '').toLowerCase()) && items[it.owner] && recordOf(items[it.owner]!) === SR.COMPONENT) drop.add(k);
  });
  if (!drop.size) return items;
  const pos = new Map<number, number>();
  let n = 0;
  items.forEach((_, k) => { if (!drop.has(k)) pos.set(k, n++); });
  return items.filter((_, k) => !drop.has(k)).map((it) => ({ bag: it.bag, owner: it.owner >= 0 ? pos.get(it.owner) ?? -1 : -1 }));
}

/** The designators of a copy's parts, by the part's position in the copy. */
export function itemDesignators(items: Item[]): Map<number, string> {
  const out = new Map<number, string>();
  items.forEach((it) => {
    if (it.owner >= 0 && recordOf(it) === SR.DESIGNATOR && items[it.owner] && recordOf(items[it.owner]!) === SR.COMPONENT && !out.has(it.owner)) out.set(it.owner, (it.bag.get('TEXT') ?? '').trim());
  });
  return out;
}

/** An id for one placement of a block: eight letters. */
export const newBlockInstance = (): string => uniqueId();

/**
 * A copy marked as one placement of a block: every part that has a designator gets the three
 * parameters. The parts are named here by the designators they have in the block, before a
 * paste resets or steps them.
 */
export function markedItems(items0: Item[], block: string, instance: string): Item[] {
  const items = unmarkedItems(items0);
  const names = itemDesignators(items);
  const out = [...items];
  items.forEach((it, k) => {
    if (it.owner >= 0 || recordOf(it) !== SR.COMPONENT) return;
    const ref = names.get(k) ?? '';
    if (!ref || ref.endsWith('?')) return;
    for (const [name, value] of [[BLOCK_PARAMS.block, block], [BLOCK_PARAMS.ref, ref], [BLOCK_PARAMS.instance, instance]] as const) {
      out.push({ bag: PropertyBag.from({ RECORD: SR.PARAMETER, OWNERPARTID: -1, ISHIDDEN: 'T', COLOR: 8388608, FONTID: 1, NAME: name, TEXT: value, UNIQUEID: uniqueId() }), owner: k });
    }
  });
  return out;
}

/* ── step 2: what the design says of its blocks ── */

/** One placement of a block in a design: which block, and its parts by their names in the block. */
export interface BlockInstance { block: string; instance: string; parts: { ref: string; comp: CompiledComponent }[] }

const param = (c: CompiledComponent, name: string): string => {
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(c.params ?? {})) if (k.toLowerCase() === want) return (v ?? '').trim();
  return '';
};

/**
 * The placements of blocks in a compiled design. Parts copied on the sheet after their block was
 * placed carry the same marks: where a part of the block is there twice, the later ones make a
 * placement of their own, so a copied block is laid out as a block too.
 */
export function blockInstances(project: CompiledProject): BlockInstance[] {
  const by = new Map<string, BlockInstance[]>();
  for (const c of project.components) {
    const block = param(c, BLOCK_PARAMS.block), ref = param(c, BLOCK_PARAMS.ref), instance = param(c, BLOCK_PARAMS.instance);
    if (!block || !ref || !instance || !c.designator || c.designator.endsWith('?') || c.kind === 2) continue;
    const key = `${block}\n${instance}`;
    const groups = by.get(key) ?? [];
    if (!by.has(key)) by.set(key, groups);
    // (the parts of one component, U1A and U1B, are one part here)
    if (groups.some((g) => g.parts.some((p) => p.ref === ref && p.comp.designator === c.designator))) continue;
    let g = groups.find((x) => !x.parts.some((p) => p.ref === ref));
    if (!g) { g = { block, instance: groups.length ? `${instance}#${groups.length + 1}` : instance, parts: [] }; groups.push(g); }
    g.parts.push({ ref, comp: c });
  }
  return [...by.values()].flat();
}

/* ── step 2: the board half as it lands in the design ── */

export interface BlockLayout {
  /** The block's board half as a copy: its components under this design's designators and linked to its parts, every net by the name it has here. */
  clip: PcbClip;
  /** The designators it brings, in the order of the copy's components. */
  designators: string[];
  /** The parts of the placement that the block's board half has no component for (they come as ordinary components). */
  without: string[];
  /** What is to be said of it: a net of the block that is two nets here, and the like. Whole sentences. */
  notes: string[];
}

/** A net named by the program from a pin (NetC1_1): its name says nothing outside the design it was made in. */
const autoNamed = (name: string) => /^Net[A-Za-z]+\d+[A-Za-z]?_\w+$/.test(name);

/**
 * The board half of a block for one placement. `pinNet` says which net a pad of a part is on in
 * this design (by designator and pad name; undefined: on none). Null when the board half has none
 * of the placement's parts.
 */
export function blockLayout(block: PcbDocument, inst: BlockInstance, pinNet: (designator: string, pad: string) => string | undefined): BlockLayout | null {
  const byRef = new Map(inst.parts.map((p) => [p.ref, p.comp]));
  const chosen = block.components.filter((c) => byRef.has(c.designator));
  if (!chosen.length) return null;
  const without = inst.parts.filter((p) => !chosen.some((c) => c.designator === p.ref)).map((p) => p.comp.designator);
  const all = pcbEverything(block);
  const set: PcbClipSet = { components: chosen.map((c) => c.index), polygons: all.polygons, prims: all.prims };
  const clip = pcbClipOf(block, set, { x: 0, y: 0 });
  const notes: string[] = [];

  // Which net of this design each net of the block is: what the pads on it say, the most of them winning
  const votes = new Map<number, Map<string, number>>();
  const ownPrims = (c: number) => block.prims.filter((p) => 'component' in p && p.component === c && p.kind !== 'body');
  for (const c of chosen) {
    const comp = byRef.get(c.designator)!;
    for (const p of ownPrims(c.index)) {
      if (p.kind !== 'pad' || p.net === NO_NET) continue;
      const here = pinNet(comp.designator, p.name);
      if (!here) continue;
      const v = votes.get(p.net) ?? new Map<string, number>();
      v.set(here, (v.get(here) ?? 0) + 1);
      votes.set(p.net, v);
    }
  }
  const names: string[] = [];
  const idx = (name: string | undefined): number => { if (!name) return NO_NET; let i = names.indexOf(name); if (i < 0) { i = names.length; names.push(name); } return i; };
  const netHere = new Map<number, number>();
  for (const n of block.nets) {
    const v = votes.get(n.index);
    if (v?.size) {
      const ranked = [...v].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      netHere.set(n.index, idx(ranked[0]![0]));
      if (ranked.length > 1) notes.push(`The block's net ${n.name} is ${ranked.length} nets in this design (${ranked.map((r) => r[0]).join(', ')}): its copper comes on ${ranked[0]![0]}.`);
    } else if (!autoNamed(n.name)) {
      // No pad of the placement is on it (stitching vias, a pour): found by its name, as a snippet's nets are
      netHere.set(n.index, idx(n.name));
    }
  }
  const mapped = (n: number) => (n === NO_NET ? NO_NET : netHere.get(n) ?? NO_NET);

  // The components: this design's designators, links and comments; each pad on the net its pin has here
  clip.components.forEach((cc, k) => {
    const c = chosen[k]!, comp = byRef.get(c.designator)!;
    cc.bag.set('SOURCEDESIGNATOR', comp.designator);
    cc.bag.set('SOURCEUNIQUEID', comp.uniqueId ? `\\${comp.uniqueId}` : '');
    cc.bag.set('SOURCELIBREFERENCE', comp.libRef ?? '');
    cc.bag.set('SOURCEDESCRIPTION', comp.description ?? '');
    cc.bag.set('COMPONENTKIND', String(comp.kind ?? 0));
    cc.bag.delete('UNIQUEID');
    const prims = ownPrims(c.index);
    cc.records = cc.records.map((r, i) => {
      const p = prims[i];
      if (!p) return r;
      if (p.kind === 'pad') return { storage: r.storage, rec: retarget(r.rec, { net: () => idx(pinNet(comp.designator, p.name)) }) };
      if (p.kind === 'text' && p.isDesignator) return { storage: r.storage, rec: detachedText(r.rec, comp.designator) };
      if (p.kind === 'text' && p.isComment) return { storage: r.storage, rec: detachedText(r.rec, comp.comment) };
      return { storage: r.storage, rec: retarget(r.rec, { net: mapped }) };
    });
  });
  // The free copper and the pours: on the net their net of the block is here
  clip.records = clip.records.map((r) => ({ storage: r.storage, rec: retarget(r.rec, { net: mapped }) }));
  for (const b of clip.polygons) b.set('NET', String(mapped(Number(b.get('NET') ?? NO_NET))));
  clip.nets = new Map(names.map((n, i) => [i, n]));
  clip.linked = true;

  // Hung from the component nearest its lower left corner
  const box = clipBounds(clip);
  if (box) {
    let best: Vec2 = { x: box.minX, y: box.minY }, far = Infinity;
    for (const c of chosen) { const d = Math.hypot(c.at.x - box.minX, c.at.y - box.minY); if (d < far) { far = d; best = c.at; } }
    clip.ref = best;
  }
  return { clip, designators: chosen.map((c) => byRef.get(c.designator)!.designator), without, notes };
}

/* ── making a block: which of a board goes with a piece of its schematic ── */

const inside = (b: BBox, p: Vec2, r = 0) => p.x - r >= b.minX && p.x + r <= b.maxX && p.y - r >= b.minY && p.y + r <= b.maxY;
/** Whether a primitive lies wholly within a box (its centre line; a via or pad by its centre). */
export function primInside(b: BBox, p: PcbPrim): boolean {
  switch (p.kind) {
    case 'track': return inside(b, p.a) && inside(b, p.b);
    case 'arc': return inside(b, p.c, p.r);
    case 'via': case 'pad': return inside(b, p.at);
    case 'fill': return inside(b, p.a) && inside(b, p.b);
    case 'region': return p.outline.length > 0 && p.outline.every((v) => inside(b, v));
    default: return false;
  }
}

export interface BlockBoardHalf {
  set: PcbClipSet;
  /** The designators asked for that the board has no component of. */
  missing: string[];
  /** How the copper was chosen: the selection on the board, or by its nets (what joins these parts, what lies among them). */
  how: 'selection' | 'nets';
}

/**
 * The part of a board that is the layout of these parts: their components, and their copper.
 * The copper is what is selected on the board (`picked`) when anything is. Otherwise: all the
 * free copper of the nets that only these components are on; and of the nets they share with
 * the rest of the board (ground, the input) the tracks that run from one of their pads to
 * another, to a via or to each other at both ends (a track whose far end is at a part outside
 * stays behind, and so does what hung on it), the vias those tracks end on, and whatever lies
 * within the box around the components, a margin out (a via beside a capacitor).
 */
export function blockBoardHalf(doc: PcbDocument, designators: string[], picked?: PcbClipSet, margin = 0): BlockBoardHalf {
  const want = new Set(designators);
  const comps = doc.components.filter((c) => want.has(c.designator));
  const have = new Set(comps.map((c) => c.designator));
  const missing = designators.filter((d, i) => !have.has(d) && designators.indexOf(d) === i);
  const own = new Set(comps.map((c) => c.index));
  const free = pcbEverything(doc);
  if (picked && (picked.prims.length || picked.polygons.length)) {
    const freeKeys = new Set(free.prims.map((p) => `${p.src.storage}:${p.src.index}`));
    return { set: { components: [...own], polygons: [...picked.polygons], prims: picked.prims.filter((p) => freeKeys.has(`${p.src.storage}:${p.src.index}`)) }, missing, how: 'selection' };
  }
  // Nets that only these components' pads are on
  const outside = new Set<number>(), touched = new Set<number>();
  for (const p of doc.prims) {
    if (p.kind !== 'pad' || p.net === NO_NET) continue;
    if (own.has(p.component)) touched.add(p.net); else outside.add(p.net);
  }
  const internal = new Set([...touched].filter((n) => !outside.has(n)));
  // The box around the components
  const box = emptyBox();
  for (const p of doc.prims) {
    if (!('component' in p) || !own.has(p.component)) continue;
    const pts: Vec2[] = p.kind === 'track' || p.kind === 'fill' ? [p.a, p.b] : p.kind === 'pad' || p.kind === 'via' ? [p.at] : p.kind === 'arc' ? [{ x: p.c.x - p.r, y: p.c.y - p.r }, { x: p.c.x + p.r, y: p.c.y + p.r }] : p.kind === 'region' || p.kind === 'body' ? p.outline : [];
    for (const v of pts) { box.minX = Math.min(box.minX, v.x); box.minY = Math.min(box.minY, v.y); box.maxX = Math.max(box.maxX, v.x); box.maxY = Math.max(box.maxY, v.y); }
  }
  const around: BBox | null = box.minX <= box.maxX ? { minX: box.minX - margin, minY: box.minY - margin, maxX: box.maxX + margin, maxY: box.maxY + margin } : null;
  const copper = (p: PcbPrim): p is Extract<PcbPrim, { net: number }> => 'net' in p && p.net !== NO_NET;
  // On a shared net: the tracks and arcs both of whose ends are held, by a pad of these components, by a via, or by
  // another such track. One with a loose end (it left for a pad outside) goes, and then what was held only by it.
  const shared = (n: number) => touched.has(n) && !internal.has(n);
  type Line = { p: Extract<PcbPrim, { kind: 'track' | 'arc' }>; ends: [Vec2, Vec2]; w: number };
  const rad = (d: number) => (d * Math.PI) / 180;
  const lines: Line[] = free.prims.flatMap((p): Line[] => {
    if (p.kind === 'track' && shared(p.net)) return [{ p, ends: [p.a, p.b], w: p.width }];
    if (p.kind === 'arc' && shared(p.net)) return [{ p, ends: [{ x: p.c.x + p.r * Math.cos(rad(p.start)), y: p.c.y + p.r * Math.sin(rad(p.start)) }, { x: p.c.x + p.r * Math.cos(rad(p.end)), y: p.c.y + p.r * Math.sin(rad(p.end)) }], w: p.width }];
    return [];
  });
  const pads = doc.prims.filter((p): p is Extract<PcbPrim, { kind: 'pad' }> => p.kind === 'pad' && own.has(p.component) && shared(p.net));
  const vias = free.prims.filter((p): p is Extract<PcbPrim, { kind: 'via' }> => p.kind === 'via' && shared(p.net));
  const near = (a: Vec2, b: Vec2, r: number) => Math.hypot(a.x - b.x, a.y - b.y) <= r;
  const onLine = (e: Vec2, l: Line, w: number) => (l.p.kind === 'track' ? distToSegment(e, l.p.a, l.p.b) <= (l.w + w) / 2 : near(e, l.ends[0], (l.w + w) / 2) || near(e, l.ends[1], (l.w + w) / 2));
  const kept = new Set(lines);
  for (let again = true; again;) {
    again = false;
    for (const l of [...kept]) {
      const held = (e: Vec2) => pads.some((q) => q.net === l.p.net && (q.layer === L.MULTI || q.layer === l.p.layer) && near(e, q.at, Math.max(q.top.w, q.top.h) / 2))
        || vias.some((v) => v.net === l.p.net && near(e, v.at, v.diameter / 2))
        || [...kept].some((o) => o !== l && o.p.net === l.p.net && o.p.layer === l.p.layer && onLine(e, o, l.w));
      if (!held(l.ends[0]) || !held(l.ends[1])) { kept.delete(l); again = true; }
    }
  }
  const joins = new Set<PcbPrim>([...kept].map((l) => l.p));
  for (const v of vias) if ([...kept].some((l) => l.p.net === v.net && (near(l.ends[0], v.at, v.diameter / 2) || near(l.ends[1], v.at, v.diameter / 2)))) joins.add(v);
  const prims = free.prims.filter((p) => copper(p) && (internal.has(p.net) || (touched.has(p.net) && (joins.has(p) || (!!around && primInside(around, p))))));
  const polygons = free.polygons.filter((i) => {
    const pg = doc.polygons[i]!, net = Number(pg.bag.get('NET') ?? NO_NET);
    if (net === NO_NET) return false;
    if (internal.has(net)) return true;
    return touched.has(net) && !!around && readVertices(pg.bag).every((v) => inside(around, v.p));
  });
  return { set: { components: [...own], polygons, prims }, missing, how: 'nets' };
}
