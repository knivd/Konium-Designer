/**
 * The parts of one component (U1A, U1B …) share what belongs to the component and not to a part:
 * its comment and description, its parameters and its footprints. Each part is a component record
 * of its own in the file, as the desktop software keeps them, and the desktop software leaves it
 * to the user to set each of them alike. Here an edit of one part is carried to the others, and a
 * part that joins a component takes what its parts hold. A part marked as having its own
 * (`OWN_KEY` in its record, Konium Designer's own key) neither gives nor takes.
 *
 * Parts are of one component when they are annotated alike (the same designator, with no '?'),
 * come from the same library symbol, the symbol has more than one part, and each is a different
 * part of it. Two records that are the same part of the same designator are a fault of the
 * sheet (a duplicate), and neither takes part.
 */
import type { Change } from '../core/undo';
import { PropertyBag } from '../formats/altium/props';
import { SR, bagOf, schCoord, setSchCoord, type SchDocument, type SchObject } from './sch';
import { addRecords, removeObjects, replaceBags, setProps, uniqueId } from './schEdit';
import { footprintModelBag, withModelLibrary } from './libModels';

/** Konium Designer's own key in a component's record: this part keeps a footprint and parameters of its own. */
export const OWN_KEY = 'KONIUMOWNPART';

export interface SharedParam { name: string; value: string }
export interface SharedFootprint { name: string; description: string; current: boolean; useLib: boolean; library: string }
/** What a part holds that belongs to its component. */
export interface PartShared { comment: string | null; description: string; params: SharedParam[]; footprints: SharedFootprint[] }
export interface PartInfo {
  index: number;
  /** The record's unique id ('' when it has none, or shares it with another record: such a part takes no part). */
  unique: string;
  /** The component it is a part of: designator and library symbol ('' when it is not annotated). */
  group: string;
  designator: string;
  libRef: string;
  partId: number;
  own: boolean;
  shared: PartShared;
  /** `shared` as one text, for telling a change. */
  sig: string;
}

const key = (s: string) => s.trim().toUpperCase();
const kids = (doc: SchDocument, comp: number) => doc.objects.filter((o) => o.owner === comp);
const nameOf = (doc: SchDocument, o: SchObject) => bagOf(doc, o)?.get('NAME') ?? '';
function footprintObjects(doc: SchDocument, comp: number): SchObject[] {
  const lists = new Set(doc.objects.filter((o) => o.owner === comp && o.record === SR.IMPLEMENTATION_LIST).map((o) => o.index));
  return doc.objects.filter((o) => o.record === SR.IMPLEMENTATION && lists.has(o.owner) && key(bagOf(doc, o)?.get('MODELTYPE') ?? '') === 'PCBLIB');
}

/** What the part at `comp` holds for its component. */
export function sharedOf(doc: SchDocument, comp: number): PartShared {
  const cb = bagOf(doc, doc.objects[comp]!)!;
  const ps = kids(doc, comp).filter((o) => o.record === SR.PARAMETER);
  const com = ps.find((o) => key(nameOf(doc, o)) === 'COMMENT');
  return {
    comment: com ? bagOf(doc, com)!.get('TEXT') ?? '' : null,
    description: cb.get('COMPONENTDESCRIPTION') ?? '',
    params: ps.filter((o) => o !== com).map((o) => ({ name: nameOf(doc, o), value: bagOf(doc, o)!.get('TEXT') ?? '' })).filter((p) => p.name.trim()),
    footprints: footprintObjects(doc, comp).map((o) => { const b = bagOf(doc, o)!; return { name: b.get('MODELNAME') ?? '', description: b.get('DESCRIPTION') ?? '', current: b.bool('ISCURRENT'), useLib: b.bool('USECOMPONENTLIBRARY'), library: b.get('MODELDATAFILE0') ?? '' }; }),
  };
}
const sigOf = (s: PartShared): string => JSON.stringify([s.comment, s.description,
  [...s.params].sort((a, b) => key(a.name).localeCompare(key(b.name))).map((p) => [key(p.name), p.value]),
  [...s.footprints].sort((a, b) => key(a.name).localeCompare(key(b.name))).map((f) => [key(f.name), f.description, f.current, f.useLib, f.library])]);

/** The parts on a sheet that are of symbols with more than one part. */
export function partsOf(doc: SchDocument): PartInfo[] {
  const out: PartInfo[] = [];
  const seen = new Map<string, number>();
  for (const o of doc.objects) {
    if (o.kind !== 'component') continue;
    const cb = bagOf(doc, o);
    // (PARTCOUNT counts one more than the symbol's parts)
    if (!cb || cb.int('PARTCOUNT', 1) <= 2) continue;
    const des = key(o.designator), unique = cb.get('UNIQUEID') ?? '';
    seen.set(unique, (seen.get(unique) ?? 0) + 1);
    const shared = sharedOf(doc, o.index);
    out.push({ index: o.index, unique, group: des && !des.includes('?') ? `${des}|${key(o.libRef)}` : '', designator: o.designator.trim(), libRef: o.libRef, partId: o.partId, own: cb.bool(OWN_KEY), shared, sig: sigOf(shared) });
  }
  for (const p of out) if (!p.unique || seen.get(p.unique)! > 1) p.unique = '';
  return out;
}

/** The parts that share, by component: annotated, not marked as having their own, each a different part. */
export function groupsOf(parts: PartInfo[]): Map<string, PartInfo[]> {
  const all = new Map<string, PartInfo[]>();
  for (const p of parts) if (p.group) all.set(p.group, [...(all.get(p.group) ?? []), p]);
  const out = new Map<string, PartInfo[]>();
  for (const [g, ms] of all) {
    const count = new Map<number, number>();
    for (const m of ms) count.set(m.partId, (count.get(m.partId) ?? 0) + 1);
    const sharing = ms.filter((m) => !m.own && m.unique && count.get(m.partId) === 1);
    if (sharing.length) out.set(g, sharing);
  }
  return out;
}

/** What changed in what a part holds for its component: carried to the component's other parts. */
export interface PartDelta {
  comment?: string;
  description?: string;
  /** Parameters added or given another value. */
  params: SharedParam[];
  paramsRemoved: string[];
  paramsRenamed: [string, string][];
  /** The footprints as they stand now, when anything about them changed. */
  footprints?: SharedFootprint[];
  footprintsRemoved: string[];
  footprintsRenamed: [string, string][];
}

/** One removed and one added with the same content is a rename: the other parts keep where theirs stands. */
function renames<T extends { name: string }>(before: T[], after: T[], same: (a: T, b: T) => boolean): { removed: string[]; renamed: [string, string][] } {
  const gone = before.filter((b) => !after.some((a) => key(a.name) === key(b.name)));
  const come = after.filter((a) => !before.some((b) => key(a.name) === key(b.name)));
  if (gone.length === 1 && come.length === 1 && same(gone[0]!, come[0]!)) return { removed: [], renamed: [[gone[0]!.name, come[0]!.name]] };
  return { removed: gone.map((g) => g.name), renamed: [] };
}

/** What to do to a part that holds `from` so that it holds `to` (null: nothing). */
export function diffShared(from: PartShared, to: PartShared): PartDelta | null {
  const d: PartDelta = { params: [], paramsRemoved: [], paramsRenamed: [], footprintsRemoved: [], footprintsRenamed: [] };
  if (to.comment !== null && to.comment !== from.comment) d.comment = to.comment;
  if (to.description !== from.description) d.description = to.description;
  const pr = renames(from.params, to.params, (a, b) => a.value === b.value);
  d.paramsRemoved = pr.removed; d.paramsRenamed = pr.renamed;
  const renamedTo = new Set(pr.renamed.map(([, n]) => key(n)));
  for (const p of to.params) {
    const was = from.params.find((q) => key(q.name) === key(p.name));
    if (!was ? !renamedTo.has(key(p.name)) : was.value !== p.value) d.params.push(p);
  }
  const fp = (f: SharedFootprint) => JSON.stringify([f.description, f.current, f.useLib, f.library]);
  const fr = renames(from.footprints, to.footprints, (a, b) => fp(a) === fp(b));
  d.footprintsRemoved = fr.removed; d.footprintsRenamed = fr.renamed;
  const fpChanged = fr.removed.length || fr.renamed.length || to.footprints.some((f) => { const was = from.footprints.find((q) => key(q.name) === key(f.name)); return !was || fp(was) !== fp(f); });
  if (fpChanged) d.footprints = to.footprints;
  const any = d.comment !== undefined || d.description !== undefined || d.params.length || d.paramsRemoved.length || d.paramsRenamed.length || d.footprints;
  return any ? d : null;
}

/**
 * A delta made on the part at `comp`, each change handed to `add` as it is made (a removal renumbers
 * the records after it, so it comes last, and whoever calls finds the next part afresh).
 * Returns whether anything changed.
 */
export function applyDelta(doc: SchDocument, comp: number, d: PartDelta, add: (c: Change) => void): boolean {
  let did = false;
  const put = (c: Change) => { add(c); did = true; };
  const cb = () => bagOf(doc, doc.objects[comp]!)!;
  const params = () => kids(doc, comp).filter((o) => o.record === SR.PARAMETER);
  const param = (name: string) => params().find((o) => key(nameOf(doc, o)) === key(name));
  if (d.description !== undefined && d.description !== (cb().get('COMPONENTDESCRIPTION') ?? '')) put(setProps(doc, comp, { COMPONENTDESCRIPTION: d.description || null }));
  const newParam = (name: string, value: string): Change => {
    const b = PropertyBag.from({ RECORD: SR.PARAMETER, OWNERINDEX: comp, OWNERPARTID: -1, COLOR: 8388608, FONTID: 1, ISHIDDEN: 'T', TEXT: value, NAME: name.trim(), UNIQUEID: uniqueId() });
    setSchCoord(b, 'LOCATION.X', schCoord(cb(), 'LOCATION.X')); setSchCoord(b, 'LOCATION.Y', schCoord(cb(), 'LOCATION.Y') - 20 * 100_000);
    return addRecords(doc, [b]);
  };
  if (d.comment !== undefined) {
    const o = param('Comment');
    if (!o) put(newParam('Comment', d.comment));
    else if ((bagOf(doc, o)!.get('TEXT') ?? '') !== d.comment) put(setProps(doc, o.index, { TEXT: d.comment }));
  }
  for (const [from, to] of d.paramsRenamed) {
    const o = param(from);
    if (o && !param(to)) put(setProps(doc, o.index, { NAME: to }));
  }
  for (const p of d.params) {
    const o = param(p.name);
    if (!o) put(newParam(p.name, p.value));
    else if ((bagOf(doc, o)!.get('TEXT') ?? '') !== p.value) put(setProps(doc, o.index, { TEXT: p.value }));
  }
  const gone: number[] = d.paramsRemoved.map((n) => param(n)?.index).filter((i): i is number => i !== undefined);
  // Footprints: renamed, then brought to the list given (set alike, added), then those taken away
  const fps = () => footprintObjects(doc, comp);
  const fpNamed = (name: string) => fps().find((o) => key(bagOf(doc, o)!.get('MODELNAME') ?? '') === key(name));
  for (const [from, to] of d.footprintsRenamed) {
    const o = fpNamed(from);
    if (o && !fpNamed(to)) { const b = bagOf(doc, o)!; put(setProps(doc, o.index, { MODELNAME: to, ...(b.has('MODELDATAFILEENTITY0') ? { MODELDATAFILEENTITY0: to } : {}) })); }
  }
  for (const f of d.footprints ?? []) {
    const o = fpNamed(f.name);
    if (o) {
      const b = bagOf(doc, o)!, q: Record<string, string | null> = {};
      if (f.description !== (b.get('DESCRIPTION') ?? '')) q.DESCRIPTION = f.description || null;
      if (f.current !== b.bool('ISCURRENT')) q.ISCURRENT = f.current ? 'T' : null;
      if (f.useLib !== b.bool('USECOMPONENTLIBRARY')) q.USECOMPONENTLIBRARY = f.useLib ? 'T' : null;
      if (Object.keys(q).length) put(setProps(doc, o.index, q));
      const lib = f.useLib ? '' : f.library;
      const now = bagOf(doc, doc.objects[o.index]!)!;
      if (lib !== (now.get('MODELDATAFILE0') ?? '')) put(replaceBags(doc, [{ index: o.index, before: now.clone(), after: withModelLibrary(now, lib) }]));
    } else if (f.name.trim()) {
      const bags: PropertyBag[] = [];
      const base = doc.records.length - 1;
      let list = doc.objects.find((x) => x.owner === comp && x.record === SR.IMPLEMENTATION_LIST)?.index;
      if (list === undefined) { bags.push(PropertyBag.from({ RECORD: SR.IMPLEMENTATION_LIST, OWNERINDEX: comp })); list = base; }
      const impl = base + bags.length;
      bags.push(footprintModelBag(list, { name: f.name, description: f.description, current: f.current, useComponentLibrary: f.useLib, library: f.library }));
      bags.push(PropertyBag.from({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl }), PropertyBag.from({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl }));
      put(addRecords(doc, bags));
    }
  }
  for (const n of d.footprintsRemoved) { const o = fpNamed(n); if (o) gone.push(o.index); }
  if (gone.length) put(removeObjects(doc, gone));
  return did;
}

/** The part with this unique id, as the sheet stands now. */
export const partIndex = (doc: SchDocument, unique: string): number | undefined =>
  doc.objects.find((o) => o.kind === 'component' && (bagOf(doc, o)?.get('UNIQUEID') ?? '') === unique)?.index;

/** What a top-level edit did to the parts of a sheet, for the sheets beside it. */
export interface PartsCarried {
  /** A part's edit: the component, the part it was made on, and what changed. */
  edits: { group: string; designator: string; from: number; delta: PartDelta; here: number }[];
  /** Parts that joined a component with no other part on this sheet to take from. */
  joins: { group: string; unique: string }[];
}

/**
 * At the close of an edit: every part whose own holding changed has the change carried to the
 * component's parts that did not change, and every part that joined a component (by its
 * designator, or by giving up its own) takes what the component's parts hold. `before` is the
 * sheet's parts as the edit opened.
 */
export function shareParts(doc: SchDocument, before: PartInfo[], add: (c: Change) => void): PartsCarried {
  const out: PartsCarried = { edits: [], joins: [] };
  const after = partsOf(doc);
  if (!after.length) return out;
  const was = new Map(before.filter((p) => p.unique).map((p) => [p.unique, p]));
  for (const [g, members] of groupsOf(after)) {
    const sharedBefore = (m: PartInfo) => { const b = was.get(m.unique); return b && b.group === m.group && !b.own ? b : undefined; };
    const changed = members.filter((m) => { const b = sharedBefore(m); return !!b && b.sig !== m.sig; });
    const joined = members.filter((m) => !sharedBefore(m));
    const settled = members.filter((m) => !changed.includes(m) && !joined.includes(m));
    const src = changed[0];
    if (src) {
      const delta = diffShared(sharedBefore(src)!.shared, src.shared);
      if (delta) {
        let here = 0;
        for (const s of settled) { const i = partIndex(doc, s.unique); if (i !== undefined && applyDelta(doc, i, delta, add)) here++; }
        out.edits.push({ group: g, designator: src.designator, from: src.partId, delta, here });
      }
    }
    // A part that joined takes what the component's parts hold: of the first of those that were there
    const ref = settled[0] ?? src;
    for (const j of joined) {
      if (!ref) { out.joins.push({ group: g, unique: j.unique }); continue; }
      const ri = partIndex(doc, ref.unique), ji = partIndex(doc, j.unique);
      if (ri === undefined || ji === undefined) continue;
      const d = diffShared(sharedOf(doc, ji), sharedOf(doc, ri));
      if (d) applyDelta(doc, ji, d, add);
    }
  }
  return out;
}
