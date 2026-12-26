/**
 * Sheet templates and title blocks (26.272). Design › Templates has them all: Title Block... fills
 * in what the sheet's title block shows and lays the block out as a table; Templates... has the
 * ready-made ones, those kept in this browser and the project's .SchDot files, each with its
 * picture; and a sheet's template opens as a drawing of its own (Name.SchDot), whose saving offers
 * to bring it to the sheets that use it. Double-clicking a sheet's title block opens Title Block.
 *
 * The drawing itself is an ordinary template (src/model/schTemplate.ts, src/model/titleBlock.ts).
 */
import { signal } from '@preact/signals';
import type { Change } from '../core/undo';
import type { Command, Scope } from '../core/commands';
import type { Vec2 } from '../core/geom';
import { SCH_UNIT } from '../core/units';
import { count } from '../core/words';
import { SchEditor } from '../editors/sch/SchEditor';
import { sheetFrame } from '../editors/sch/sheetFrame';
import { readSchDoc, writeSchDoc } from '../formats/altium/schdoc';
import { docBaseName } from '../formats/altium/prjpcb';
import type { SchDocument } from '../model/sch';
import { docParam, docParamChange } from '../model/schParams';
import { applyTemplateChanges, isTemplateFile, templateFileName, templateName, templateOf, templateSheet } from '../model/schTemplate';
import { AUTO_NAMES, TB_LAYOUTS, blockTemplate, shownNames } from '../model/titleBlock';
import { sceneToSvg } from '../render/svgExport';
import { pickFile, saveFileAs } from '../platform/fs';
import { openDocument } from './actions';
import { editSheet } from './hierarchy';
import { projectSheets } from './project';
import { setNewSheetTemplate } from './dataManagement';
import { active, docs, notify, projects, type OpenDoc, type Project } from './state';
import { showDialog } from './dialogs';
import { ConfirmDialog } from './dialogs/Confirm';

/* ── what there is to choose from ── */

export interface TemplateItem {
  key: string; name: string; where: 'ready' | 'mine' | 'project';
  /** The template for this sheet: a ready-made one is drawn for the sheet's own size, a file is as it was drawn. */
  make: (doc: SchDocument) => SchDocument;
  bytes?: Uint8Array;
}
interface Kept { key: string; name: string; bytes: Uint8Array; modified: number }
/** The templates kept in this browser, by name. */
export const myTemplates = signal<Kept[]>([]);

const DB = 'konium-templates', FILES = 'files';
function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(FILES, { keyPath: 'key' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
  });
}
async function store<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  if (typeof indexedDB === 'undefined') return null;
  // (a private window may keep nothing: what is made then lasts as long as the page)
  try {
    const d = await db();
    try { return await new Promise<T>((ok, fail) => { const q = fn(d.transaction(FILES, mode).objectStore(FILES)); q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error); }); } finally { d.close(); }
  } catch { return null; }
}
const sorted = (l: Kept[]) => [...l].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
let read = false;
export async function loadMyTemplates(): Promise<void> {
  if (read) return;
  read = true;
  const l = await store<Kept[]>('readonly', (s) => s.getAll() as IDBRequest<Kept[]>);
  if (l) myTemplates.value = sorted([...l.filter((k) => !myTemplates.value.some((m) => m.key === k.key)), ...myTemplates.value]);
}
/** Keep a template in this browser (one of the same name is replaced). */
export async function keepTemplate(name: string, doc: SchDocument): Promise<string> {
  await loadMyTemplates();
  const file = templateFileName(name), k: Kept = { key: file.toLowerCase(), name: file, bytes: writeSchDoc(doc), modified: Date.now() };
  myTemplates.value = sorted([...myTemplates.value.filter((x) => x.key !== k.key), k]);
  await store('readwrite', (s) => s.put(k));
  return file;
}
export async function forgetTemplate(name: string): Promise<void> {
  const key = templateFileName(name).toLowerCase();
  myTemplates.value = myTemplates.value.filter((x) => x.key !== key);
  await store('readwrite', (s) => s.delete(key));
}

/** The file name a ready-made one goes by on a sheet. */
const readyFile = (id: string) => templateFileName(`Konium ${id.charAt(0).toUpperCase()}${id.slice(1)}`);
/** Is this the file name of a ready-made one? */
export const isReadyFile = (file: string): boolean => TB_LAYOUTS.some((l) => readyFile(l.id).toLowerCase() === file.toLowerCase());
export function templateItems(p: Project | null): TemplateItem[] {
  const file = (where: 'mine' | 'project', name: string, bytes: Uint8Array): TemplateItem => ({ key: `${where}:${name.toLowerCase()}`, name, where, bytes, make: () => readSchDoc(bytes, name) });
  return [...TB_LAYOUTS.map((l): TemplateItem => ({ key: `ready:${l.id}`, name: l.name, where: 'ready', make: (d) => blockTemplate(d, l.make(), readyFile(l.id)) })),
    ...myTemplates.value.map((k) => file('mine', k.name, k.bytes)),
    ...(p ? [...p.files.values()].filter((f) => isTemplateFile(f.name)).map((f) => { const open = docs.value.find((d) => d.projectId === p.id && d.name.toLowerCase() === f.name.toLowerCase()); return file('project', f.name, open?.doc.kind === 'SchDoc' ? writeSchDoc(open.doc) : f.bytes); }) : [])];
}
/** The template file of a name, where it is at hand: in the project, or kept in this browser. */
export async function templateFileOf(name: string, p: Project | null): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (!name) return null;
  await loadMyTemplates();
  const it = templateItems(p).filter((i) => i.bytes && i.name.toLowerCase() === name.toLowerCase()), best = it.find((i) => i.where === 'project') ?? it[0];
  return best ? { name: best.name, bytes: best.bytes! } : null;
}
export const itemFile = (it: TemplateItem): string => (it.where === 'ready' ? readyFile(it.key.slice(6)) : it.name);

/* ── on the sheets ── */

/** A sheet's fields that say only '*' (what a new sheet starts with) emptied, so that a block's empty cells look empty. */
const unstar = (doc: SchDocument, tpl: SchDocument): (Change | null)[] =>
  shownNames(tpl).map((n) => later(() => (docParam(doc, n.name)?.value === '*' ? docParamChange(doc, n.name, '') : null)));
/** A change made up when it is applied: one that depends on those before it. */
export function later(make: () => Change | null): Change { let c: Change | null | undefined; return { apply() { if (c === undefined) c = make(); c?.apply(); }, revert() { c?.revert(); } }; }
/** What applying a template to a sheet changes (a ready-made one is drawn for the sheet, so the sheet's size stays what it is). */
export const templateChanges = (doc: SchDocument, tpl: SchDocument, file: string): (Change | null)[] => [...applyTemplateChanges(doc, tpl, file), ...unstar(doc, tpl)];

/** One change on one sheet, or on every sheet of its project; how many changed. */
export function onSheets(od: OpenDoc, all: boolean, label: string, build: (doc: SchDocument, name: string) => (Change | null)[]): number {
  const p = od.projectId ? projects.value.find((x) => x.id === od.projectId) ?? null : null;
  const names = all && p ? p.prj.documents.map(docBaseName).filter((n) => /\.schdoc$/i.test(n) && p.files.has(n.toLowerCase())) : [od.name];
  let n = 0;
  for (const name of names) {
    if (name.toLowerCase() === od.name.toLowerCase()) {
      const ed = od.editor;
      if (!(ed instanceof SchEditor)) continue;
      const ch = build(ed.doc, name).filter((c): c is Change => !!c);
      if (!ch.length) continue;
      ed.undo.transact(label, (tx) => { for (const c of ch) tx.add(c); }); ed.selection.clear(); ed.invalidate(); n++;
    } else if (editSheet(p, name, label, (d) => build(d, name))) n++;
  }
  return n;
}
export function applyItem(od: OpenDoc, it: TemplateItem, all: boolean): void {
  const file = itemFile(it), n = onSheets(od, all, `Apply template ${file}`, (doc) => templateChanges(doc, it.make(doc), file));
  notify(n > 1 ? `${file} is on ${count(n, 'sheet')}` : `${file} is on ${od.name}`);
}

/** The sheets, open or in a project, whose template is this file. */
function users(name: string): { p: Project | null; od: OpenDoc | null; name: string }[] {
  const key = name.toLowerCase(), out: { p: Project | null; od: OpenDoc | null; name: string }[] = [];
  for (const p of projects.value) for (const s of projectSheets(p)) if (templateName(s.doc).toLowerCase() === key) out.push({ p, od: null, name: s.name });
  for (const d of docs.value) if (!d.projectId && d.doc.kind === 'SchDoc' && !isTemplateFile(d.name) && templateName(d.doc).toLowerCase() === key) out.push({ p: null, od: d, name: d.name });
  return out;
}
/** Bring an open template to the sheets that use it. */
export function updateSheets(od: OpenDoc): number {
  if (od.doc.kind !== 'SchDoc') return 0;
  const tpl = readSchDoc(writeSchDoc(od.doc), od.name), label = `Update template ${od.name}`;
  let n = 0;
  for (const u of users(od.name)) {
    if (u.od) n += onSheets(u.od, false, label, (doc) => templateChanges(doc, tpl, od.name));
    else if (editSheet(u.p, u.name, label, (doc) => templateChanges(doc, tpl, od.name).filter((c): c is Change => !!c))) n++;
  }
  return n;
}
const updated = (od: OpenDoc) => { const n = updateSheets(od); notify(n ? `${od.name}: ${count(n, 'sheet')} updated` : `No open sheet or project uses ${od.name}`); };
/** A template saved: the copy kept in this browser follows it, and the sheets that use it are offered it. */
export async function templateSaved(od: OpenDoc): Promise<void> {
  if (od.doc.kind !== 'SchDoc') return;
  await loadMyTemplates();
  if (myTemplates.value.some((k) => k.key === od.name.toLowerCase())) await keepTemplate(od.name, od.doc);
  const l = users(od.name);
  if (l.length) showDialog(ConfirmDialog, { title: 'Update Sheets', message: `${l.length === 1 ? `${l[0]!.name} uses` : `${count(l.length, 'sheet')} use`} ${od.name}. Bring ${l.length === 1 ? 'it' : 'them'} up to date?`, detail: l.length > 1 ? l.slice(0, 8).map((u) => u.name).join(', ') + (l.length > 8 ? ' and more' : '') : undefined, yes: 'Update', no: 'Not Now', onYes: () => updated(od) });
}

/** A template opened as a drawing of its own. */
export function openTemplate(name: string, tpl: SchDocument, unsaved: boolean): void {
  const file = templateFileName(name);
  const od = openDocument({ name: file, bytes: writeSchDoc(tpl) });
  if (!od) return;
  if (unsaved && !od.handle) od.editor?.undo.markUnsaved();
  notify(`${file} is open as a drawing: save it, or Design › Templates › Update Sheets from This Template, to bring it to the sheets that use it`, 'ok', 8000);
}

/** A sheet (or a template) drawn small, as the editor draws it: the whole of it, or a part. */
export function sheetPicture(doc: SchDocument, box?: { minX: number; minY: number; maxX: number; maxY: number }): string | null {
  try {
    const b = box ?? { minX: 0, minY: 0, maxX: doc.sheet.width, maxY: doc.sheet.height }, ed = new SchEditor(doc);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sceneToSvg(ed.scene(), b, { minStroke: (b.maxX - b.minX) / 900, skip: (k) => k === 'masked' }))}`;
  } catch { return null; }
}

/* ── the title block under the cursor ── */

/** The corner of a sheet its template's title block stands in (a template may draw the border as well: its texts tell). */
export function blockArea(doc: SchDocument): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const t = templateOf(doc);
  if (!t || !doc.sheet.showTemplate) return null;
  const texts = doc.objects.filter((o) => o.owner === t.index && o.kind === 'text' && !o.hidden).map((o) => (o as { at: Vec2 }).at);
  if (!texts.length) return null;
  const m = 20 * SCH_UNIT;
  return { minX: Math.min(...texts.map((q) => q.x)) - m, minY: 0, maxX: doc.sheet.width, maxY: Math.max(...texts.map((q) => q.y)) + m };
}
/** Is this place on the sheet's title block: its template's drawing, or the built-in one? */
export function onTitleBlock(ed: SchEditor, at: Vec2 | null): boolean {
  if (!at || ed.libraryMode || isTemplateFile(ed.doc.name)) return false;
  const doc = ed.doc, b = blockArea(doc);
  if (b && at.x >= b.minX && at.y <= b.maxY && at.x <= b.maxX && at.y >= b.minY) return true;
  if (!doc.sheet.titleBlock) return false;
  const without = sheetFrame({ ...doc.sheet, titleBlock: false }, false, { date: '', file: '' }).lines.length, lines = sheetFrame(doc.sheet, false, { date: '', file: '' }).lines.slice(without), xs = lines.flatMap(([a, b]) => [a.x, b.x]), ys = lines.flatMap(([a, b]) => [a.y, b.y]);
  return !!xs.length && at.x >= Math.min(...xs) && at.x <= Math.max(...xs) && at.y >= Math.min(...ys) && at.y <= Math.max(...ys);
}
/** Set by the dialogs' module (it needs this one). */
export const windows: { titleBlock: (od: OpenDoc, tab?: 'values' | 'layout') => void; templates: (od: OpenDoc | null) => void } = { titleBlock: () => {}, templates: () => {} };
/** Nothing on a sheet picked by a double-click: its title block, if that is where it was. */
export function doubleClickedSheet(ed: SchEditor, at: Vec2): boolean {
  const od = docs.value.find((d) => d.editor === ed);
  if (!od || !onTitleBlock(ed, at)) return false;
  windows.titleBlock(od, templateOf(ed.doc) ? 'values' : 'layout');
  return true;
}

/** The names a sheet's title block asks for (what the program knows itself left out), and what the sheet has for each. */
export function askedNames(doc: SchDocument): { name: string; label: string; auto: boolean; value: string }[] {
  return shownNames(doc).map((n) => ({ ...n, auto: AUTO_NAMES.has(n.name.toUpperCase()), value: (docParam(doc, n.name)?.value ?? '').replace(/^\*$/, '') }));
}

const SCH: Scope[] = ['sch'];
const sheetDoc = (): OpenDoc | null => { const od = active.value; return od?.doc.kind === 'SchDoc' && od.editor instanceof SchEditor && !od.editor.libraryMode ? od : null; };
export function templateCommands(): Command[] {
  const sheet = () => { const od = sheetDoc(); return od && !isTemplateFile(od.name) ? od : null; }, tpl = () => { const od = sheetDoc(); return od && isTemplateFile(od.name) ? od : null; };
  const has = () => { const od = sheet(); return !!od && !!templateOf(od.doc as SchDocument); };
  return [
    { id: 'sch.titleBlock', label: 'Title Block...', scopes: SCH, enabled: () => !!sheet(), run: () => { const od = sheet(); if (od) windows.titleBlock(od); } },
    { id: 'sch.titleBlockWithContext', label: 'Title Block...', scopes: SCH, enabled: () => { const od = sheet(); return !!od && onTitleBlock(od.editor as SchEditor, (od.editor as SchEditor).contextAt); }, run: () => { const od = sheet(); if (od) windows.titleBlock(od); } },
    { id: 'sch.templates', label: 'Templates...', scopes: SCH, enabled: () => !!sheetDoc(), run: () => windows.templates(sheet()) },
    { id: 'dm.templates', label: 'Templates...', run: () => windows.templates(sheet()) },
    { id: 'sch.editTemplate', label: 'Edit Current Template as a Drawing', scopes: SCH, enabled: has, run: () => { const od = sheet(), doc = od?.doc as SchDocument | undefined, name = doc && templateName(doc), out = name && templateSheet(doc, templateFileName(name)); if (out) openTemplate(name, out, true); } },
    { id: 'sch.updateFromTemplate', label: 'Update Sheets from This Template', scopes: SCH, enabled: () => !!tpl(), run: () => { const od = tpl(); if (od) updated(od); } },
  ];
}

/** A template's file read from disk into this browser's list. */
export async function importTemplate(): Promise<string | null> {
  const f = await pickFile('.SchDot,.SchDoc');
  if (!f) return null;
  try { return await keepTemplate(f.name, readSchDoc(f.bytes, f.name)); } catch (e) { notify(`${f.name}: ${(e as Error).message}`, 'error'); return null; }
}
export async function exportTemplate(it: TemplateItem, doc: SchDocument): Promise<void> {
  const file = itemFile(it), h = await saveFileAs(file, it.bytes ?? writeSchDoc(it.make(doc)));
  if (h !== null) notify(`Saved ${file}`);
}
export function useForNew(it: TemplateItem | null, doc: SchDocument): void {
  setNewSheetTemplate(it ? { name: itemFile(it), bytes: it.bytes ?? writeSchDoc(it.make(doc)) } : null);
  notify(it ? `New schematics start from ${itemFile(it)}` : 'New schematics start from a blank sheet');
}
