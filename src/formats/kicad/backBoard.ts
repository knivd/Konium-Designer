/**
 * A board that went to KiCad and came back (back.ts): what was changed there done to the board as
 * Konium had it. KiCad's file as Konium wrote it and as it is now are read alike and compared
 * object by object, each by the uuid it was written with: what is the same in both stays the
 * board's own, untouched; a part moved is moved with all it has here (its 3D bodies, its fonts);
 * what was drawn again, added or deleted there is so here.
 */
import type { Vec2 } from '../../core/geom';
import { count as countOf } from '../../core/words';
import { L as LY, isCopper, type LayerId } from '../../model/layers';
import { NO_NET, type PcbArc, type PcbBody, type PcbDocument, type PcbFill, type PcbPolygon, type PcbPrim, type PolyVertex } from '../../model/pcb';
import { addNet, addObjects, addPolygon, addPrimRecords, moveComponentsEach, removeComponents, removeNet, removePolygons, removePrims, replaceRecords, replaceRules, retarget, setPolygon } from '../../model/pcbEdit';
import { setBoardShape } from '../../model/pcbBoard';
import { setClasses } from '../../model/pcbClasses';
import { readStack, setStack } from '../../model/pcbStack';
import { addDimension, dimensionFromBag, removeDimensions } from '../../model/dimensions';
import { bodyBag, editBodyRecord, placementOf } from '../../model/body3d';
import { UNITS_PER_MM } from '../../core/units';
import { onLayer } from '../../model/pcbTrackEdit';
import type { PropertyBag } from '../altium/props';
import { formatAltiumLength, parseLength } from '../../core/units';
import type { Change } from '../../core/undo';
import type { PcbRawRecord } from '../altium/framing';
import { detachedText, encodeArc, encodeFill, encodeText, encodeTrack, encodeVia, layerToName, writeVertices } from '../altium/pcbdoc';
import { ruleKind, ruleScope1, ruleScope2, type PcbRule } from '../altium/rules';
import type { BoardFrom } from './board';
import type { Link } from './exportPcb';

/** What the export says of a board for its way back. */
export interface BoardNotes { links: Link[]; layers: Record<string, LayerId> }
/** What was done to a document, in numbers and in sentences for Messages. */
export interface BackReport { changed: number; added: number; removed: number; notes: string[] }

/** Lengths that are the same (0.15 µm: KiCad's millimetres are written to a nanometre, a turned part's more roughly). */
const NEAR = 60;
const ANGLES = new Set(['rotation', 'start', 'end']);
/** What a primitive is known by here only, or told by other means. */
const APART = new Set(['src', 'component', 'polygon', 'net', 'kicadZone', 'kicadAperture', 'kicadPrim', 'kicadTeardrop', 'shapeOf', 'locked', 'uid', 'index', 'bag', 'prefix']);
/** Whether two values of a primitive are the same, lengths and angles nearly. */
function alike(a: unknown, b: unknown, key = ''): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    if (ANGLES.has(key)) { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d < 0.02; }
    return Math.abs(a - b) <= NEAR;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return (a ?? undefined) === (b ?? undefined);
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => alike(x, b[i], key));
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!APART.has(k) && !alike(x[k], y[k], k)) return false;
  return true;
}
/** Whether two outlines are the same line, wherever each starts and whichever way it goes (KiCad keeps the pieces of a board's edge in an order of its own). */
function sameShape(a: readonly PolyVertex[], b: readonly PolyVertex[]): boolean {
  if (a.length !== b.length) return false;
  const sides = (l: readonly PolyVertex[]) => l.map((v, i) => ({ p: v.p, q: l[(i + 1) % l.length]!.p, arc: v.arc }));
  const left = sides(b);
  return sides(a).every((s) => {
    const i = left.findIndex((t) => ((alike(s.p, t.p) && alike(s.q, t.q)) || (alike(s.p, t.q) && alike(s.q, t.p))) && !s.arc === !t.arc
      && (!s.arc || (alike(s.arc.c, t.arc!.c) && alike(s.arc.r, t.arc!.r) && alike(s.arc.sa, t.arc!.sa, 'start') && alike(s.arc.ea, t.arc!.ea, 'end'))));
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}
const corners = (f: PcbFill): PolyVertex[] => {
  const c = { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 }, w = Math.abs(f.b.x - f.a.x) / 2, h = Math.abs(f.b.y - f.a.y) / 2, r = (f.rotation * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({ p: { x: c.x + x! * cs - y! * sn, y: c.y + x! * sn + y! * cs } }));
};
/** Whether two primitives are drawn the same: a shape that is its own likeness when turned by half, a circle from any angle, an outline from any corner. */
function samePrim(da: PcbDocument, a: PcbPrim, db: PcbDocument, b: PcbPrim): boolean {
  if (a.kind === 'pad' && b.kind === 'pad') return alike({ ...a, rotation: (a.rotation % 180) * 2 }, { ...b, rotation: (b.rotation % 180) * 2 });
  if (a.kind === 'fill' && b.kind === 'fill') return a.layer === b.layer && a.keepout === b.keepout && sameShape(corners(a), corners(b));
  if (a.kind === 'arc' && b.kind === 'arc') { const whole = (p: PcbArc) => { const s = ((p.end - p.start) % 360 + 360) % 360; return s < 0.01 || s > 359.99; }; if (whole(a) && whole(b)) return alike({ ...a, start: 0, end: 0 }, { ...b, start: 0, end: 0 }); }
  if (a.kind === 'body' && b.kind === 'body') return a.modelName === b.modelName && a.modelType === b.modelType && a.bottom === b.bottom && alike(where(da, a), where(db, b));
  return alike(a, b);
}
/** Where a 3D model is and how it is turned (degrees as `alike` knows them by name). */
const where = (doc: PcbDocument, b: PcbBody) => { const bag = bodyBag(doc, b), p = bag && placementOf(bag); return p ? { at: p.at, dz: p.dz * UNITS_PER_MM, x: { rotation: p.rot[0] }, y: { rotation: p.rot[1] }, z: { rotation: p.rot[2] } } : null; };
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const keyOf = (p: PcbPrim) => `${p.src.storage}:${p.src.index}`;
const recOf = (doc: PcbDocument, p: PcbPrim): PcbRawRecord => doc.streams.get(p.src.storage)!.records[p.src.index]!;
const sameBytes = (a: PcbRawRecord, b: PcbRawRecord) => a.subs.length === b.subs.length && a.subs.every((x, i) => x.length === b.subs[i]!.length && x.every((v, j) => v === b.subs[i]![j]));
/** A record to be put into another board (a text with its words, which its own board keeps in a list). */
const taking = (doc: PcbDocument, p: PcbPrim): PcbRawRecord => (p.kind === 'text' ? detachedText(recOf(doc, p), p.text) : recOf(doc, p));

/** A converted board's objects by the KiCad uuid each came from. */
function sorted(b: BoardFrom) {
  const prims = new Map<string, PcbPrim[]>(), copper = new Map<number, PcbPrim[]>(), cutouts: PcbPrim[] = [];
  for (const p of b.doc.prims) {
    if ('polygon' in p && p.polygon !== NO_NET && p.polygon >= 0 && b.doc.polygons[p.polygon]) { push(copper, p.polygon, p); continue; }
    if (p.kind === 'region' && p.boardCutout) { cutouts.push(p); continue; }
    const id = b.prims.get(keyOf(p));
    if (id) push(prims, id, p);
  }
  const comps = new Map<string, number>(), polygons = new Map<string, PcbPolygon[]>();
  b.doc.components.forEach((c, i) => { const id = c.bag.get('KICADUUID'); if (id) comps.set(id, i); });
  for (const g of b.doc.polygons) { const id = g.bag.get('KICADUUID'); if (id) push(polygons, id, g); }
  return { doc: b.doc, prims, copper, cutouts, comps, polygons, dims: new Map(b.dims.flatMap((id, i) => (id ? [[id, i] as [string, number]] : []))) };
}

const ring = (p: PcbPrim): PolyVertex[] => (p.kind === 'region' ? p.outline.map((v) => ({ p: v })) : []);

/** `now` (KiCad's board as it is) against `then` (as Konium wrote it), and what differs done to `doc` (the board as Konium had it). */
export function boardBack(doc: PcbDocument, notes: BoardNotes, then: BoardFrom, now: BoardFrom): BackReport {
  const r: BackReport = { changed: 0, added: 0, removed: 0, notes: [] };
  const edge = now.layerOf('Edge.Cuts');
  // The layers of KiCad's names as the import has them, as this board had them
  const layers = new Map<LayerId, LayerId>();
  for (const [name, l] of Object.entries(notes.layers)) { const k = now.layerOf(name); if (k !== null) layers.set(k, l); }
  const layerHere = (l: LayerId): LayerId => layers.get(l) ?? l;
  const isPlane = (l: LayerId) => l >= LY.PLANE1 && l <= LY.PLANE16;

  /* ── which is which ── */
  const compHere = new Map<string, number>();   // a KiCad footprint → the board's component
  const groups: { ids: Set<string>; keys: Set<string> }[] = [];
  const groupOf = new Map<string, { ids: Set<string>; keys: Set<string> }>();
  for (const l of notes.links) {
    if (l.keys.length === 1 && l.keys[0]!.startsWith('C:')) { compHere.set(l.ids[0]!, Number(l.keys[0]!.slice(2))); continue; }
    let g: { ids: Set<string>; keys: Set<string> } | undefined;
    for (const k of [...l.ids, ...l.keys.map((x) => `=${x}`)]) {
      const o = groupOf.get(k);
      if (!o || o === g) continue;
      if (!g) { g = o; continue; }
      // (two of them joined by this one: the first takes the second's)
      for (const x of o.ids) { g.ids.add(x); groupOf.set(x, g); }
      for (const x of o.keys) { g.keys.add(x); groupOf.set(`=${x}`, g); }
      o.ids.clear(); o.keys.clear();
    }
    if (!g) { g = { ids: new Set(), keys: new Set() }; groups.push(g); }
    for (const x of l.ids) { g.ids.add(x); groupOf.set(x, g); }
    for (const x of l.keys) { g.keys.add(x); groupOf.set(`=${x}`, g); }
  }

  /* ── parts moved, turned, taken to the other side ── */
  {
    const w = sorted(then), k = sorted(now);
    const here: Parameters<typeof moveComponentsEach>[1] = [], there: typeof here = [];
    for (const [id, i] of k.comps) {
      const j = w.comps.get(id), a = compHere.get(id);
      if (j === undefined || a === undefined || !doc.components[a]) continue;
      const p = w.doc.components[j]!, q = k.doc.components[i]!;
      const d = { x: q.at.x - p.at.x, y: q.at.y - p.at.y }, over = p.layer !== q.layer;
      const turn = ((q.rotation - p.rotation) % 360 + 360) % 360;
      if (!over && Math.abs(d.x) <= 2 && Math.abs(d.y) <= 2 && Math.min(turn, 360 - turn) < 0.001) continue;
      // (a part turned over is mirrored left to right: moveComponent's turn is told for that)
      const m = over ? { d, rot: q.rotation - 180 + p.rotation, mirror: true, flip: true } : { d, rot: q.rotation - p.rotation };
      here.push({ index: a, ...m }); there.push({ index: j, ...m });
      r.changed++;
    }
    if (here.length) {
      moveComponentsEach(doc, here).apply();
      moveComponentsEach(then.doc, there).apply();
      r.notes.push(`${countOf(here.length, 'part')} moved, turned or taken to the other side in KiCad`);
    }
  }
  const w = sorted(then), k = sorted(now);
  const prims = new Map(doc.prims.map((p) => [keyOf(p), p]));

  /* ── nets, by their names: KiCad's as the import reads them, as this board has them ── */
  const nameHere = new Map<string, string>();
  {
    const votes = new Map<string, Map<string, number>>();
    for (const g of groups) for (const key of g.keys) {
      const p = prims.get(key);
      if (!p || !('net' in p) || p.net === NO_NET || !doc.nets[p.net]) continue;
      for (const id of g.ids) for (const q of w.prims.get(id) ?? []) {
        if (!('net' in q) || q.net === NO_NET || !w.doc.nets[q.net]) continue;
        const n = w.doc.nets[q.net]!.name;
        if (!votes.has(n)) votes.set(n, new Map());
        const v = votes.get(n)!, mine = doc.nets[p.net]!.name;
        v.set(mine, (v.get(mine) ?? 0) + 1);
      }
    }
    for (const [n, v] of votes) nameHere.set(n, [...v].sort((a, b) => b[1] - a[1])[0]![0]);
  }
  const netIndex = new Map(doc.nets.map((n, i) => [n.name, i]));
  const netHere = (from: PcbDocument, n: number): number => {
    const name = n !== NO_NET && n >= 0 ? from.nets[n]?.name : undefined;
    if (!name) return NO_NET;
    const mine = nameHere.get(name) ?? name;
    let i = netIndex.get(mine);
    if (i === undefined) { addNet(doc, mine).apply(); i = doc.nets.length - 1; netIndex.set(mine, i); }
    return i;
  };
  const netName = (b: PcbDocument, p: PcbPrim): string => ('net' in p && p.net !== NO_NET && p.net >= 0 ? b.nets[p.net]?.name ?? '' : '');

  /* ── each object ── */
  const gone = new Set<PcbPrim>();
  const edits: { storage: string; index: number; after: PcbRawRecord }[] = [];
  const add: { storage: string; rec: PcbRawRecord }[] = [];
  const fresh = new Map<number, { storage: string; rec: PcbRawRecord }[]>();   // the parts added there, with what they have
  let onPlanes = 0, bodies = 0;
  const later: Change[] = [];
  /** One of KiCad's as a record of this board's: its net, its layer, its part. */
  const taken = (p: PcbPrim) => {
    if ('layer' in p && p.layer === edge && !('component' in p && p.component !== NO_NET)) return;   // (the board shape's)
    const layer = 'layer' in p ? layerHere(p.layer) : null;
    if (layer !== null && isPlane(layer) && p.kind !== 'pad') { onPlanes++; return; }
    let rec = retarget(taking(k.doc, p), { net: () => netHere(k.doc, 'net' in p ? p.net : NO_NET) });
    if (layer !== null && layer !== (p as { layer: LayerId }).layer) rec = onLayer(rec, layer);
    const part = 'component' in p ? p.component : NO_NET, c = part === NO_NET ? undefined : k.doc.components[part];
    if (!c) { add.push({ storage: p.src.storage, rec }); return; }
    const id = c.bag.get('KICADUUID') ?? '', mine = compHere.get(id);
    if (mine !== undefined) add.push({ storage: p.src.storage, rec: retarget(rec, { component: mine }) });
    // (a free pad there is in a footprint of its own; else a part added)
    else if (w.comps.has(id)) add.push({ storage: p.src.storage, rec: retarget(rec, { component: NO_NET }) });
    else push(fresh, part, { storage: p.src.storage, rec });
  };
  /** The change made to one object, `a` as it was written and `b` as it is, done to `p`: what was not touched stays as it is here. Null when it has to be KiCad's object whole. */
  const patched = (p: PcbPrim, a: PcbPrim, b: PcbPrim): PcbRawRecord | null => {
    const rec = recOf(doc, p), net = netName(w.doc, a) === netName(k.doc, b) ? undefined : netHere(k.doc, 'net' in b ? b.net : NO_NET);
    const withNet = (x: PcbRawRecord) => (net === undefined ? x : retarget(x, { net: () => net }));
    if (samePrim(w.doc, a, k.doc, b)) return withNet(rec);
    if (p.kind === 'body' && a.kind === 'body' && b.kind === 'body') {
      // The model moved or turned in its part there: this board's own body by as much (one drawn here has no turn of its own)
      const x = where(w.doc, a), y = where(k.doc, b);
      if (a.modelName !== b.modelName || !x || !y) return null;
      const d = { x: y.at.x - x.at.x, y: y.at.y - x.at.y }, dz = Math.round(y.dz - x.dz), turned = !(alike(x.x, y.x) && alike(x.y, y.y) && alike(x.z, y.z));
      if (turned && p.modelType !== 1) { bodies++; return rec; }
      const num = (bag: PropertyBag, key: string, by: number) => bag.set(key, formatAltiumLength((parseLength(bag.getRaw(key)) ?? 0) + by)), ang = (bag: PropertyBag, key: string, by: number) => bag.set(key, ((((bag.float(key, 0) + by) % 360) + 360) % 360).toFixed(3));
      const c = editBodyRecord(doc, p, (bag) => {
        num(bag, 'MODEL.2D.X', d.x); num(bag, 'MODEL.2D.Y', d.y);
        if (p.modelType === 1) { num(bag, 'MODEL.3D.DZ', dz); ang(bag, 'MODEL.3D.ROTX', y.x.rotation - x.x.rotation); ang(bag, 'MODEL.3D.ROTY', y.y.rotation - x.y.rotation); ang(bag, 'MODEL.3D.ROTZ', y.z.rotation - x.z.rotation); }
        else for (const key of ['STANDOFFHEIGHT', 'OVERALLHEIGHT', 'MODEL.EXTRUDED.MINZ', 'MODEL.EXTRUDED.MAXZ']) if (bag.has(key)) num(bag, key, dz);
      }, p.outline.map((v) => ({ x: v.x + d.x, y: v.y + d.y })));
      if (c) later.push(c);
      return rec;
    }
    if (p.kind !== a.kind || a.kind !== b.kind) return null;
    // Each setting KiCad changed, else this board's own
    const of = <T,>(mine: T, x: T, y: T, key = ''): T => (alike(x, y, key) ? mine : y);
    const layer = (m: LayerId, x: LayerId, y: LayerId) => (x === y ? m : layerHere(y));
    if (p.kind === 'track' && a.kind === 'track' && b.kind === 'track') return withNet(encodeTrack({ layer: layer(p.layer, a.layer, b.layer), a: of(p.a, a.a, b.a), b: of(p.b, a.b, b.b), width: of(p.width, a.width, b.width), net: p.net, component: p.component }, rec));
    if (p.kind === 'arc' && a.kind === 'arc' && b.kind === 'arc') return withNet(encodeArc({ layer: layer(p.layer, a.layer, b.layer), c: of(p.c, a.c, b.c), r: of(p.r, a.r, b.r), start: of(p.start, a.start, b.start, 'start'), end: of(p.end, a.end, b.end, 'end'), width: of(p.width, a.width, b.width), net: p.net, component: p.component }, rec));
    if (p.kind === 'fill' && a.kind === 'fill' && b.kind === 'fill') return withNet(encodeFill({ layer: layer(p.layer, a.layer, b.layer), a: of(p.a, a.a, b.a), b: of(p.b, a.b, b.b), rotation: of(p.rotation, a.rotation, b.rotation, 'rotation'), net: p.net, component: p.component }, rec));
    if (p.kind === 'via' && a.kind === 'via' && b.kind === 'via' && a.layerStart === b.layerStart && a.layerEnd === b.layerEnd) return withNet(encodeVia({ at: of(p.at, a.at, b.at), diameter: of(p.diameter, a.diameter, b.diameter), hole: of(p.hole, a.hole, b.hole), net: p.net, layerStart: p.layerStart, layerEnd: p.layerEnd }, rec));
    if (p.kind === 'text' && a.kind === 'text' && b.kind === 'text' && !p.barcode && a.fontType === b.fontType) {
      const t = encodeText({ layer: layer(p.layer, a.layer, b.layer), at: of(p.at, a.at, b.at), height: of(p.height, a.height, b.height), text: of(p.text, a.text, b.text), rotation: of(p.rotation, a.rotation, b.rotation, 'rotation'),
        strokeWidth: of(p.strokeWidth, a.strokeWidth, b.strokeWidth), component: p.component, mirrored: of(p.mirrored, a.mirrored, b.mirrored), isDesignator: p.isDesignator, isComment: p.isComment }, rec);
      return t;
    }
    return null;
  };
  /** Whether what came from a KiCad object is as it was written. */
  const untouched = (id: string): boolean => {
    const a = w.prims.get(id) ?? [], b = k.prims.get(id) ?? [];
    return a.length === b.length && a.every((p, i) => samePrim(w.doc, p, k.doc, b[i]!) && netName(w.doc, p) === netName(k.doc, b[i]!));
  };
  const seen = new Set<string>();
  const partsGone = new Set([...w.comps.keys()].filter((id) => !k.comps.has(id)).map((id) => compHere.get(id)));
  for (const g of groups) {
    if (!g.keys.size) continue;
    g.ids.forEach((id) => seen.add(id));
    if ([...g.keys].some((x) => /^[DP]:/.test(x))) continue;   // polygons and dimensions: below
    if ([...g.ids].every(untouched)) continue;
    const mine = [...g.keys].map((x) => prims.get(x)).filter((p): p is PcbPrim => !!p);
    const live = [...g.ids].filter((id) => k.prims.has(id));
    // (gone with its part, or a part's own that is told of with the part)
    if (!live.length) { mine.forEach((p) => gone.add(p)); if (!mine.some((p) => 'component' in p && partsGone.has(p.component))) r.removed++; continue; }
    r.changed++;
    // (or the several 3D bodies one model file has there)
    if ((mine.length === 1 || mine.every((p) => p.kind === 'body')) && live.length === 1 && w.prims.get(live[0]!)?.length === 1 && k.prims.get(live[0]!)!.length === 1) {
      const n = later.length, recs = mine.map((p) => patched(p, w.prims.get(live[0]!)![0]!, k.prims.get(live[0]!)![0]!));
      if (recs.every((x) => x)) {
        // (KiCad's change one that is so here already: a net an older KiCad's file has no word for)
        const real = mine.map((p, i) => ({ p, rec: recs[i]! })).filter(({ p, rec }) => !sameBytes(rec, recOf(doc, p)));
        if (!real.length && later.length === n) { r.changed--; continue; }
        real.forEach(({ p, rec }) => edits.push({ storage: p.src.storage, index: p.src.index, after: rec })); continue;
      }
    }
    // A pad of several shapes and the like, its net alone changed
    if (live.length === 1 && g.ids.size === 1) {
      const a = w.prims.get(live[0]!) ?? [], b = k.prims.get(live[0]!)!;
      const nets = new Set(b.map((q) => netName(k.doc, q)));
      if (a.length === b.length && a.every((p, i) => samePrim(w.doc, p, k.doc, b[i]!)) && nets.size === 1) {
        const net = netHere(k.doc, 'net' in b[0]! ? b[0]!.net : NO_NET);
        for (const p of mine) edits.push({ storage: p.src.storage, index: p.src.index, after: retarget(recOf(doc, p), { net: () => net }) });
        continue;
      }
    }
    mine.forEach((p) => gone.add(p));
    for (const id of live) k.prims.get(id)!.forEach(taken);
  }
  // What KiCad has that this board had no part in, new there (or no more as it was)
  const newParts = new Set([...k.comps].filter(([id]) => !w.comps.has(id)).map(([, i]) => i));
  for (const [id, list] of k.prims) {
    if (seen.has(id) || (w.prims.has(id) && untouched(id)) || k.polygons.has(id)) continue;
    const part = 'component' in list[0]! ? list[0]!.component : NO_NET;
    if (!newParts.has(part) && !(('layer' in list[0]!) && list[0]!.layer === edge)) r.added++;
    list.forEach(taken);
  }

  /* ── polygon pours ── */
  const copperOff: PcbPrim[] = [], copperOn: { storage: string; rec: PcbRawRecord }[] = [], poursOff: number[] = [];
  const LOOK = ['HATCHSTYLE', 'TRACKWIDTH', 'GRIDSIZE', 'NAME'];
  const samePour = (a: PcbPolygon, b: PcbPolygon) => a.layer === b.layer && (w.doc.nets[a.net]?.name ?? '') === (k.doc.nets[b.net]?.name ?? '') && alike(a.vertices, b.vertices)
    && LOOK.every((x) => (x === 'NAME' ? a.name.replace(/_P\d+$/, '') === b.name.replace(/_P\d+$/, '') : (a.bag.get(x) ?? '') === (b.bag.get(x) ?? '')));
  const sameCopper = (a: number, b: number) => { const p = w.copper.get(a) ?? [], q = k.copper.get(b) ?? []; return p.length === q.length && p.every((x, i) => alike(x, q[i])); };
  /** KiCad's fill of a pour as this board's copper of it. */
  const pourCopper = (b: PcbPolygon, index: number) => {
    const net = netHere(k.doc, b.net), layer = layerHere(b.layer);
    for (const p of k.copper.get(b.index) ?? []) copperOn.push({ storage: p.src.storage, rec: retarget(onLayer(recOf(k.doc, p), layer), { net: () => net, polygon: index }) });
  };
  const copperHere = (i: number) => doc.prims.filter((p) => 'polygon' in p && p.polygon === i);
  /** A pour's definition with KiCad's changes in it. */
  const pourBag = (bag: PropertyBag, a: PcbPolygon | null, b: PcbPolygon): PropertyBag => {
    if (!a || a.layer !== b.layer) bag.set('LAYER', layerToName(layerHere(b.layer)));
    if (!a || (w.doc.nets[a.net]?.name ?? '') !== (k.doc.nets[b.net]?.name ?? '')) { const n = netHere(k.doc, b.net); if (n === NO_NET) bag.delete('NET'); else bag.set('NET', String(n)); }
    if (a && !alike(a.vertices, b.vertices)) { for (const x of [...bag.keys()]) if (/^(KIND|VX|VY|CX|CY|SA|EA|R)\d+$/i.test(x)) bag.delete(x); writeVertices(bag, b.vertices); }
    if (a) for (const x of LOOK) if (x !== 'NAME' && (a.bag.get(x) ?? '') !== (b.bag.get(x) ?? '')) { const v = b.bag.get(x); if (v === undefined) bag.delete(x); else bag.set(x, v); }
    if (a && a.name.replace(/_P\d+$/, '') !== b.name.replace(/_P\d+$/, '')) bag.set('NAME', b.name);
    return bag;
  };
  let planes = 0;
  for (const [id, list] of k.polygons) {
    const was = w.polygons.get(id) ?? [], keys = [...(groupOf.get(id)?.keys ?? [])].filter((x) => x.startsWith('P:')).map((x) => Number(x.slice(2)));
    for (const b of list) {
      const a = was.find((x) => x.layer === b.layer) ?? (was.length === 1 && list.length === 1 ? was[0]! : undefined);
      const mine = a ? keys.find((i) => doc.polygons[i]?.layer === layerHere(a.layer)) : undefined;
      if (a && mine === undefined) { if (!samePour(a, b)) planes++; continue; }   // (a plane's own zone)
      if (a && mine !== undefined) {
        const same = samePour(a, b);
        if (!same) { setPolygon(doc, mine, pourBag(doc.polygons[mine]!.bag.clone(), a, b)).apply(); r.changed++; }
        if ((!same || !sameCopper(a.index, b.index)) && !isPlane(doc.polygons[mine]!.layer)) { copperOff.push(...copperHere(mine)); pourCopper(b, mine); }
        continue;
      }
      if (isPlane(layerHere(b.layer))) { onPlanes++; continue; }
      const index = doc.polygons.length, bag = pourBag(b.bag.clone(), null, b);
      bag.set('POURINDEX', String(index));
      addPolygon(doc, bag).apply();
      pourCopper(b, index);
      r.added++;
    }
    for (const a of was) if (!list.some((b) => b.layer === a.layer) && !(was.length === 1 && list.length === 1)) { const i = keys.find((x) => doc.polygons[x]?.layer === layerHere(a.layer)); if (i !== undefined) { poursOff.push(i); r.removed++; } }
  }
  for (const [id, was] of w.polygons) {
    if (k.polygons.has(id)) continue;
    const keys = [...(groupOf.get(id)?.keys ?? [])].filter((x) => x.startsWith('P:'));
    if (!keys.length) { planes += was.length; continue; }
    for (const x of keys) { poursOff.push(Number(x.slice(2))); r.removed++; }
  }
  // Cut-outs drawn in a zone there (a second outline within it)
  for (const [id, list] of k.prims) if (k.polygons.has(id)) {
    const was = w.prims.get(id) ?? [];
    for (const p of list) if (!was.some((q) => alike(q, p))) { taken(p); r.added++; }
  }

  /* ── dimensions ── */
  const dimsOff: number[] = [], dimsOn: ReturnType<typeof dimensionFromBag>[] = [];
  const dimHere = (i: number) => {
    const d = k.doc.dimensions[i]!, bag = d.bag.clone();
    const l = layerHere(d.layer);
    if (l !== d.layer) bag.set('LAYER', layerToName(l));
    return dimensionFromBag(bag, 0, d.prefix);
  };
  for (const g of groups) {
    const mine = [...g.keys].filter((x) => x.startsWith('D:')).map((x) => Number(x.slice(2)));
    if (!mine.length) continue;
    const now_ = [...g.ids].filter((id) => k.dims.has(id)), was = [...g.ids].filter((id) => w.dims.has(id));
    // (one drawn as lines: as its lines are)
    if (!was.length) {
      if ([...g.ids].every(untouched)) continue;
      dimsOff.push(...mine); r.changed++;
      for (const id of g.ids) k.prims.get(id)?.forEach(taken);
      continue;
    }
    if (now_.length === was.length && now_.every((id) => w.dims.has(id) && alike(w.doc.dimensions[w.dims.get(id)!], k.doc.dimensions[k.dims.get(id)!]))) continue;
    dimsOff.push(...mine);
    if (now_.length) { r.changed++; for (const id of now_) dimsOn.push(dimHere(k.dims.get(id)!)); } else r.removed++;
  }
  for (const [id, i] of k.dims) if (!w.dims.has(id) && !groupOf.has(id)) { dimsOn.push(dimHere(i)); r.added++; }

  /* ── parts: their settings, those added, those gone ── */
  const PLACED = new Set(['X', 'Y', 'ROTATION', 'LAYER', 'SOURCELIBREFERENCE']);
  const partsOff: number[] = [];
  for (const [id, j] of w.comps) {
    const mine = compHere.get(id);
    if (mine === undefined) continue;
    const i = k.comps.get(id);
    if (i === undefined) { partsOff.push(mine); r.removed++; continue; }
    const a = w.doc.components[j]!.bag, b = k.doc.components[i]!.bag, c = doc.components[mine]!;
    let any = false;
    const bag = c.bag;
    for (const x of new Set([...a.keys(), ...b.keys()])) {
      if (PLACED.has(x) || x.startsWith('KICAD') || (a.get(x) ?? '') === (b.get(x) ?? '')) continue;
      const v = b.get(x);
      if (v === undefined) bag.delete(x); else bag.set(x, v);
      any = true;
    }
    if (!any) continue;
    r.changed++;
    c.designator = bag.get('SOURCEDESIGNATOR') ?? c.designator; c.pattern = bag.get('PATTERN') ?? c.pattern;
    c.nameOn = bag.bool('NAMEON'); c.commentOn = bag.bool('COMMENTON');
    doc.dirty.add('Components6');
  }
  // (a part added on a sheet both have: known to its symbol by the way to the sheet this board has)
  const ways = new Map<string, string>();
  const split = (v: string | undefined) => { const at = (v ?? '').lastIndexOf('\\'); return at < 0 ? null : [(v ?? '').slice(0, at), (v ?? '').slice(at + 1)] as const; };
  for (const [id, j] of w.comps) {
    const mine = compHere.get(id), a = split(w.doc.components[j]!.bag.get('SOURCEUNIQUEID')), b = mine === undefined ? null : split(doc.components[mine]!.bag.get('SOURCEUNIQUEID'));
    if (a && b) ways.set(a[0], b[0]);
  }
  const partsOn = [...newParts].filter((i) => k.doc.components[i]).map((i) => {
    const bag = k.doc.components[i]!.bag.clone(), u = split(bag.get('SOURCEUNIQUEID'));
    if (u && ways.has(u[0])) bag.set('SOURCEUNIQUEID', `${ways.get(u[0])}\\${u[1]}`);
    r.added++;
    return { bag, records: fresh.get(i) ?? [] };
  });

  /* ── done to the board: in place first, then what goes, then what comes ── */
  if (edits.length) replaceRecords(doc, edits).apply();
  for (const c of later) c.apply();
  // (a pour's copper goes by its records: removePrims leaves it to its pour)
  const off = new Map<string, Set<number>>();
  for (const p of [...gone, ...copperOff]) { const s = off.get(p.src.storage); if (s) s.add(p.src.index); else off.set(p.src.storage, new Set([p.src.index])); }
  for (const [storage, s] of off) { const st = doc.streams.get(storage)!; st.records = st.records.filter((_, i) => !s.has(i)); doc.dirty.add(storage); }
  addPrimRecords(doc, [...add, ...copperOn]).apply();
  if (dimsOff.length) removeDimensions(doc, dimsOff).apply();
  for (const d of dimsOn) addDimension(doc, { ...d, index: doc.dimensions.length }).apply();
  if (partsOn.length) addObjects(doc, { records: [], components: partsOn, polygons: [] }).apply();
  if (partsOff.length) removeComponents(doc, partsOff).apply();
  if (poursOff.length) removePolygons(doc, [...new Set(poursOff)]).apply();

  /* ── the board shape, the stack, the rules and classes ── */
  if (!sameShape(w.doc.board.vertices, k.doc.board.vertices)) { setBoardShape(doc, k.doc.board.vertices).apply(); r.changed++; r.notes.push('The board shape is as it was drawn in KiCad'); }
  if (w.cutouts.length !== k.cutouts.length || !w.cutouts.every((p) => k.cutouts.some((q) => sameShape(ring(p), ring(q))))) {
    removePrims(doc, doc.prims.filter((p) => p.kind === 'region' && p.boardCutout)).apply();
    addPrimRecords(doc, k.cutouts.map((p) => ({ storage: p.src.storage, rec: recOf(k.doc, p) }))).apply();
    r.changed++;
  }
  stackBack(doc, w.doc, k.doc, r);
  rulesBack(doc, w.doc, k.doc, (n) => nameHere.get(n) ?? n, r);

  // Nets KiCad has no more, which nothing here is on
  const names = new Set(k.doc.nets.map((n) => n.name));
  const unused = w.doc.nets.filter((n) => !names.has(n.name)).map((n) => nameHere.get(n.name) ?? n.name).filter((n) => ![...names].some((x) => (nameHere.get(x) ?? x) === n));
  for (const n of unused) {
    const i = doc.nets.findIndex((x) => x.name === n);
    if (i >= 0 && !doc.prims.some((p) => 'net' in p && p.net === i) && !doc.polygons.some((p) => p.net === i)) removeNet(doc, i).apply();
  }
  if (onPlanes) r.notes.push(`${countOf(onPlanes, 'object')} drawn in KiCad on a layer that is a plane here left out: a plane has no tracks or pours of its own`);
  if (bodies) r.notes.push(`${countOf(bodies, '3D body', '3D bodies')} turned in KiCad: drawn here, not from a model file, so as it was`);
  if (planes) r.notes.push(`${countOf(planes, 'zone')} that is a plane here changed in KiCad: the plane stays as it was (its net and pullback are set in the Layer Stack Manager)`);
  return r;
}

/** Thicknesses and materials changed in KiCad's board set-up, where the layers are the same. */
function stackBack(doc: PcbDocument, w: PcbDocument, k: PcbDocument, r: BackReport): void {
  if (!doc.board.bag || !w.board.bag || !k.board.bag) return;
  const a = readStack(w.board.bag, w.board.copperStack), b = readStack(k.board.bag, k.board.copperStack), mine = readStack(doc.board.bag, doc.board.copperStack);
  const sizes = (rows: typeof a) => rows.filter((x) => x.kind === 'dielectric' || (x.layer !== null && isCopper(x.layer)));
  const x = sizes(a), y = sizes(b), z = sizes(mine);
  if (x.length !== y.length) { r.notes.push('The copper layers were changed in KiCad: set them here in the Layer Stack Manager, then open KiCad\'s board again for what is on them'); return; }
  if (x.length !== z.length) return;
  let any = false;
  const rows = mine.map((m) => {
    const i = z.indexOf(m);
    if (i < 0) return m;
    const p = x[i]!, q = y[i]!, n = { ...m };
    for (const f of ['copper', 'height', 'dielConst', 'dielMaterial', 'lossTangent'] as const) {
      const u = (p as unknown as Record<string, unknown>)[f], v = (q as unknown as Record<string, unknown>)[f];
      if (v !== undefined && !(typeof u === 'number' && typeof v === 'number' ? Math.abs(u - v) <= (f === 'copper' || f === 'height' ? NEAR : 1e-4) : u === v)) { (n as unknown as Record<string, unknown>)[f] = v; any = true; }
    }
    return n;
  });
  if (any) { setStack(doc, rows).apply(); r.changed++; r.notes.push('Thicknesses or materials in the layer stack are as they were set in KiCad'); }
}

/** Design rules and net classes changed in KiCad's project. */
function rulesBack(doc: PcbDocument, w: PcbDocument, k: PcbDocument, net: (n: string) => string, r: BackReport): void {
  const text = (x: PcbRule | undefined) => (x ? [...x.bag.keys()].filter((n) => n !== 'UNIQUEID' && n !== 'PRIORITY').sort().map((n) => `${n}=${x.bag.get(n)}`).join('|') : '');
  const byName = (l: readonly PcbRule[]) => new Map(l.map((x) => [x.bag.get('NAME') ?? '', x]));
  const a = byName(w.rules), b = byName(k.rules);
  let rules = [...doc.rules], any = 0;
  for (const [name, now] of b) {
    const was = a.get(name);
    if (text(was) === text(now)) continue;
    any++;
    // The rule of its name, else the one for the whole board of its kind
    const kind = ruleKind(now), all = (x: PcbRule) => /^all$/i.test(ruleScope1(x)) && /^(all)?$/i.test(ruleScope2(x));
    const at = rules.findIndex((x) => (x.bag.get('NAME') ?? '') === name && ruleKind(x) === kind);
    const i = at >= 0 ? at : was && all(now) ? rules.findIndex((x) => ruleKind(x) === kind && all(x)) : -1;
    if (i < 0) { rules.push(now); continue; }
    const bag = rules[i]!.bag.clone();
    for (const x of new Set([...(was?.bag.keys() ?? []), ...now.bag.keys()])) {
      if (x === 'UNIQUEID' || x === 'PRIORITY' || x === 'NAME' || (was?.bag.get(x) ?? '') === (now.bag.get(x) ?? '')) continue;
      const v = now.bag.get(x);
      if (v === undefined) bag.delete(x); else bag.set(x, v);
    }
    rules[i] = { ...rules[i]!, bag };
  }
  for (const [name, was] of a) if (!b.has(name)) { const n = rules.length; rules = rules.filter((x) => !((x.bag.get('NAME') ?? '') === name && ruleKind(x) === ruleKind(was))); if (rules.length < n) any++; }
  if (any) { replaceRules(doc, rules).apply(); r.changed += any; r.notes.push(`${countOf(any, 'design rule')} changed in KiCad's project settings`); }

  const members = (x: PropertyBag) => { const l: string[] = []; for (let i = 0; x.has(`M${i}`); i++) l.push(net(x.get(`M${i}`)!)); return l; };
  const classes = (d: PcbDocument) => new Map(d.classes.filter((c) => c.kind === 0 && !c.bag.bool('SUPERCLASS')).map((c) => [c.name, c.bag]));
  const p = classes(w), q = classes(k);
  let bags = doc.classes.map((c) => c.bag), moved = 0;
  for (const [name, bag] of q) {
    const was = p.get(name), list = members(bag);
    if (was && members(was).sort().join('\n') === [...list].sort().join('\n')) continue;
    moved++;
    const i = bags.findIndex((x) => x.get('NAME') === name && x.int('KIND') === 0);
    const c = (i >= 0 ? bags[i]! : bag).clone();
    for (const x of [...c.keys()]) if (/^M\d+$/.test(x)) c.delete(x);
    list.forEach((n, j) => c.set(`M${j}`, n));
    if (i >= 0) bags[i] = c; else bags.push(c);
  }
  for (const name of p.keys()) if (!q.has(name)) { const n = bags.length; bags = bags.filter((x) => !(x.get('NAME') === name && x.int('KIND') === 0)); if (bags.length < n) moved++; }
  if (moved) { setClasses(doc, bags).apply(); r.changed += moved; r.notes.push(`${countOf(moved, 'net class', 'net classes')} changed in KiCad's project settings`); }
}
export type { Vec2 };
