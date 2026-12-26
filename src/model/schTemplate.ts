/**
 * Design › Templates: a sheet template (.SchDot) is a schematic whose graphics and text are
 * copied into the sheet under one TEMPLATE record (RECORD 39, FILENAME), each owned by it; the
 * sheet record names the file (TEMPLATEFILENAME). Its fonts join the sheet's own table, its
 * embedded pictures the sheet's store, its document parameters the sheet's where the sheet has
 * none of the name, and its sheet size and border come along. Removing a template takes that
 * record and everything under it away. A sheet's template can be taken out again as a document
 * of its own (templateSheet), to edit or to keep.
 */
import type { Change } from '../core/undo';
import { PropertyBag } from '../formats/altium/props';
import { newSchDoc, schStorage, storageStream, storedBytes } from '../formats/altium/schdoc';
import { cfbPut, cloneCfb, newEntry } from '../formats/cfb/cfb';
import { SR, bagOf, rederive, type SchDocument } from './sch';
import { addRecords, removeObjects, setProps } from './schEdit';
import { ensureFont, sheetFonts } from './schProps';
import { docParam } from './schParams';

/** The template record on a sheet, if any. */
export const templateOf = (doc: SchDocument) => doc.objects.find((o) => o.record === SR.TEMPLATE);
/** The name of the template a sheet has (its file, without a folder), or ''. */
export function templateName(doc: SchDocument): string {
  const t = templateOf(doc);
  return ((t && bagOf(doc, t)?.get('FILENAME')) || (t ? doc.sheet.template : '')).split(/[\\/]/).pop() ?? '';
}
/** A template's file name: .SchDot whatever it was made from. */
export const templateFileName = (name: string): string => `${name.replace(/\.(schdot|schdoc)$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'Template'}.SchDot`;
export const isTemplateFile = (name: string): boolean => /\.schdot$/i.test(name);

/** Keys of the sheet record a template sets. */
export const SHEET_KEYS = ['SHEETSTYLE', 'USECUSTOMSHEET', 'CUSTOMX', 'CUSTOMY', 'CUSTOMXZONES', 'CUSTOMYZONES', 'CUSTOMMARGINWIDTH', 'WORKSPACEORIENTATION',
  'BORDERON', 'TITLEBLOCKON', 'REFERENCEZONESON', 'DOCUMENTBORDERSTYLE'];

/** A change built when first applied (its records depend on what earlier steps left). */
function lazy(make: () => Change | null): Change {
  let inner: Change | null | undefined;
  return { apply() { inner ??= make(); inner?.apply(); }, revert() { inner?.revert(); } };
}

export function removeTemplateChanges(doc: SchDocument): Change[] {
  const t = templateOf(doc);
  const sheet = doc.objects.find((o) => o.record === SR.SHEET);
  const out: Change[] = [];
  if (t) out.push(removeObjects(doc, [t.index]));
  if (sheet) out.push(lazy(() => {
    const s = doc.objects.find((o) => o.record === SR.SHEET);
    return s && bagOf(doc, s)?.has('TEMPLATEFILENAME') ? setProps(doc, s.index, { TEMPLATEFILENAME: null }) : null;
  }));
  return out;
}

/** Files embedded in a sheet, one of a name that is there already replaced: the Storage stream written anew. */
export function storeFiles(doc: SchDocument, files: { name: string; bytes: Uint8Array }[]): Change | null {
  if (!files.length || doc.asciiEol !== null) return null;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase(), was = schStorage(doc);
  if (files.every((f) => { const w = was.find((x) => same(x.name, f.name)); if (!w) return false; const b = storedBytes(w); return b.length === f.bytes.length && b.every((v, i) => v === f.bytes[i]); })) return null;
  const all = [...was.filter((w) => !files.some((f) => same(f.name, w.name))).map((w) => ({ name: w.name, bytes: storedBytes(w) })), ...files];
  const before = doc.cfb, root = before ? cloneCfb(before.root) : newEntry('Root Entry', 'root');
  cfbPut(root, 'Storage', storageStream(all));
  const after: NonNullable<SchDocument['cfb']> = before ? { ...before, root } : { root, majorVersion: 3 };
  return { apply: () => { doc.cfb = after; }, revert: () => { doc.cfb = before; } };
}

/** Replace the sheet's template with the one in tpl (a .SchDot read as a schematic). `size`: false leaves the sheet's own size and border. */
export function applyTemplateChanges(doc: SchDocument, tpl: SchDocument, fileName: string, size = true): Change[] {
  const out = removeTemplateChanges(doc);
  // The template's own objects: everything but its sheet record and its document parameters (and a template of its own is taken apart)
  const own0 = templateOf(tpl)?.index, isParam = (o: (typeof tpl.objects)[number]) => o.record === SR.PARAMETER && (o.owner < 0 || tpl.objects[o.owner]?.record === SR.SHEET);
  const src = tpl.objects.filter((o) => o.record !== SR.SHEET && o.record !== SR.HEADER && o.record !== SR.TEMPLATE && !isParam(o) && bagOf(tpl, o));
  // Its fonts, under the numbers they get here
  const fonts = new Map<number, number>(), theirs = sheetFonts(tpl);
  out.push(...[...new Set(src.map((o) => bagOf(tpl, o)!.int('FONTID')).filter((n) => n > 0))].map((n) => lazy(() => {
    const f = theirs[n - 1]; if (!f) return null;
    const { id, change } = ensureFont(doc, f); fonts.set(n, id); return change;
  })));
  // Its pictures
  const names = new Set(src.filter((o) => o.kind === 'image' && o.embedded).map((o) => (o as { file: string }).file.toLowerCase()));
  if (names.size) out.push(lazy(() => storeFiles(doc, schStorage(tpl).filter((f) => [...names].some((n) => n === f.name.toLowerCase() || n.endsWith(f.name.toLowerCase()) || f.name.toLowerCase().endsWith(n))).map((f) => ({ name: f.name, bytes: storedBytes(f) })))));
  out.push(lazy(() => {
    const base = doc.records.length - 1;
    const map = new Map<number, number>(src.map((o, i) => [o.index, base + 1 + i]));
    const bags = [PropertyBag.from({ RECORD: SR.TEMPLATE, ISNOTACCESIBLE: true, OWNERPARTID: -1, FILENAME: fileName })];
    for (const o of src) {
      const b = bagOf(tpl, o)!.clone();
      const own = b.has('OWNERINDEX') && b.int('OWNERINDEX') !== own0 ? map.get(b.int('OWNERINDEX')) : undefined;
      b.set('OWNERINDEX', String(own ?? base));
      if (own === undefined) b.set('OWNERPARTID', '-1');
      const f = fonts.get(b.int('FONTID')); if (f !== undefined) b.set('FONTID', String(f));
      bags.push(b);
    }
    return addRecords(doc, bags);
  }));
  // Parameters the sheet has none of
  const params = tpl.objects.filter(isParam).map((o) => bagOf(tpl, o)!).filter((b) => b.get('NAME'));
  if (params.length) out.push(lazy(() => {
    const add = params.filter((b) => !docParam(doc, b.get('NAME')!)).map((b) => { const c = b.clone(); c.delete('OWNERINDEX'); c.set('OWNERPARTID', '-1'); c.set('ISHIDDEN', 'T'); return c; });
    return add.length ? addRecords(doc, add) : null;
  }));
  out.push(lazy(() => {
    const s = doc.objects.find((o) => o.record === SR.SHEET);
    const tb = tpl.records.find((r) => r.bag?.int('RECORD', -1) === SR.SHEET)?.bag;
    if (!s) return null;
    const props: Record<string, string | null> = { TEMPLATEFILENAME: fileName, SHOWTEMPLATEGRAPHICS: 'T' };
    if (size) for (const k of SHEET_KEYS) props[k] = tb?.has(k) ? tb.get(k)! : null;
    return setProps(doc, s.index, props);
  }));
  return out;
}

/** A new document of a sheet's size and border, with nothing drawn on it: what a template for that sheet starts from. */
export function blankLike(doc: SchDocument, name: string): SchDocument {
  const out = newSchDoc(name, 0, Math.max(0, doc.sheet.unit)), from = doc.records.find((r) => r.bag?.int('RECORD', -1) === SR.SHEET)?.bag, to = out.records[1]!.bag!;
  if (from) for (const k of [...SHEET_KEYS, 'AREACOLOR', 'COLOR', 'SHEETNUMBERSPACESIZE']) { if (from.has(k)) to.set(k, from.get(k)!); else to.delete(k); }
  out.records[1]!.data = to.toBytes();
  rederive(out);
  return out;
}

/** The sheet's template as a document of its own: its graphics on a sheet of the same size (null: the sheet has none). */
export function templateSheet(doc: SchDocument, name: string): SchDocument | null {
  const t = templateOf(doc);
  if (!t) return null;
  const out = blankLike(doc, name), under = new Set<number>([t.index]), mine: number[] = [];
  for (const o of doc.objects) if (o.owner >= 0 && under.has(o.owner) && bagOf(doc, o)) { under.add(o.index); mine.push(o.index); }
  const base = out.records.length - 1, map = new Map(mine.map((i, k) => [i, base + k])), fonts = sheetFonts(doc), ids = new Map<number, number>();
  const bags = mine.map((i) => {
    const b = bagOf(doc, doc.objects[i]!)!.clone(), own = map.get(b.int('OWNERINDEX'));
    if (own === undefined) { b.delete('OWNERINDEX'); b.set('OWNERPARTID', '-1'); } else b.set('OWNERINDEX', String(own));
    const n = b.int('FONTID'), f = fonts[n - 1];
    if (f) { if (!ids.has(n)) { const e = ensureFont(out, f); e.change?.apply(); ids.set(n, e.id); } b.set('FONTID', String(ids.get(n))); }
    return b;
  });
  if (bags.length) addRecords(out, bags).apply();
  const used = new Set(mine.map((i) => doc.objects[i]!).filter((o) => o.kind === 'image' && o.embedded).map((o) => (o as { file: string }).file.toLowerCase()));
  if (used.size) storeFiles(out, schStorage(doc).filter((f) => [...used].some((n) => n.endsWith(f.name.toLowerCase()) || f.name.toLowerCase().endsWith(n))).map((f) => ({ name: f.name, bytes: storedBytes(f) })))?.apply();
  return out;
}
