/**
 * Sharing a design for review (R34), behind its window (dialogs/ShareReview.tsx) and the Comments
 * panel (panels/CommentsPanel.tsx): the designs shared from this browser and the links opened in
 * it, a share made, replaced, kept longer or stopped, a link opened as a project in memory, and
 * the comments fetched, written and pinned. What travels is in platform/shareService.ts, what a
 * comment is in share/review.ts.
 *
 * Kept in this browser alone: each link (whoever has it has the design), the secret that makes a
 * share one's own, and the name and number one's comments go under.
 */
import { signal } from '@preact/signals';
import { newOwnerSecret, newShareKey, readShareKey, shareLink } from '../share/link';
import { packDesign, unpackDesign, type SharedFile, type ShareNote as PackNote } from '../share/pack';
import { comments, entryBytes, newId, pinAt, readEntry, type Anchor, type Comment, type Entry, type Writer } from '../share/review';
import { ShareError, extendShare, fetchNotes, fetchShare, sendNote, sendShare, stopShare } from '../platform/shareService';
import { addDocument, docBaseName, newPrjPcb, writePrjPcb } from '../formats/altium/prjpcb';
import type { Vec2 } from '../core/geom';
import { PcbEditor, primKey } from '../editors/pcb/PcbEditor';
import { SchEditor } from '../editors/sch/SchEditor';
import { nextId, openBatch, openProjectDocument } from './actions';
import { currentBytes } from './libPkg';
import { active, activeId, docs, notify, projects, tick, type OpenDoc, type Project } from './state';

declare const __APP_VERSION__: string;
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

/** A design shared from here, or one opened here by its link (no `owner`). */
export interface Kept {
  key: string; owner?: string;
  project: string; by: string; note: string;
  /** The documents sent, by name. */
  docs: string[];
  made: number; until: number; version: number;
}
const MINE = 'konium.shares', ME = 'konium.reviewer', MOST_KEPT = 100;
export const sharesTick = signal(0);
const read = <T>(k: string, d: T): T => { try { const v: unknown = JSON.parse(globalThis.localStorage?.getItem(k) ?? 'null'); return v === null || typeof v !== typeof d || Array.isArray(v) !== Array.isArray(d) ? d : v as T; } catch { return d; } };
const write = (k: string, v: unknown): boolean => { try { globalThis.localStorage?.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

/** The shares kept here whose time is not up, newest first. */
export function keptShares(now = Date.now()): Kept[] {
  void sharesTick.value;
  return read<Kept[]>(MINE, []).filter((s) => s && typeof s === 'object' && typeof s.key === 'string' && readShareKey(s.key) === s.key && typeof s.project === 'string' && s.until > now)
    .map((s) => ({ ...s, docs: Array.isArray(s.docs) ? s.docs.filter((d) => typeof d === 'string') : [], by: String(s.by ?? ''), note: String(s.note ?? '') })).sort((a, b) => b.made - a.made);
}
function keepShare(s: Kept): boolean {
  const ok = write(MINE, [s, ...keptShares().filter((x) => x.key !== s.key)].slice(0, MOST_KEPT)); sharesTick.value++;
  return ok;
}
export function forgetShare(key: string): void {
  write(MINE, keptShares().filter((x) => x.key !== key)); sharesTick.value++;
  for (const [id, r] of reviews) if (r.share.key === key) { reviews.delete(id); pinsTick.value++; }
}

/** Who one is on comments: a name typed, and a number this browser gave itself. */
export function writer(): Writer {
  const w = read<{ who?: string; name?: string }>(ME, {});
  if (typeof w.who === 'string' && /^[0-9a-f]{16}$/.test(w.who)) return { who: w.who, name: typeof w.name === 'string' ? w.name : '' };
  const made = { who: newId(), name: '' }; write(ME, made);
  return made;
}
export function setWriterName(name: string): void { write(ME, { who: writer().who, name: name.replace(/\s+/g, ' ').trim().slice(0, 60) }); sharesTick.value++; }

/* ─── What is shared ─── */

export interface Shareable { name: string; bytes: number; usual: boolean }
/** The project's documents with their sizes: those a reviewer looks at are the usual ones, libraries and output jobs are not. */
export function shareable(p: Project): Shareable[] {
  return p.prj.documents.flatMap((path) => { const b = currentBytes(p, path), name = docBaseName(path); return b ? [{ name, bytes: b.length, usual: /\.(schdoc|pcbdoc|bomdoc|pcbdwf|reqdoc|mbsdoc|wirdoc|ldrdoc|dgmdoc|schdot)$/i.test(name) }] : []; });
}
/** The files as they stand in the program now, unsaved changes included, with a project file that lists them and nothing else. */
export function shareFiles(p: Project, names: string[]): SharedFile[] {
  const want = new Set(names.map((n) => n.toLowerCase())), files: SharedFile[] = [];
  for (const path of p.prj.documents) { const name = docBaseName(path), b = want.has(name.toLowerCase()) ? currentBytes(p, path) : null; if (b && !files.some((f) => f.name.toLowerCase() === name.toLowerCase())) files.push({ name, bytes: b }); }
  return [{ name: p.name, bytes: sharedProject(p, files.map((f) => f.name)) }, ...files];
}
/** The project file for reviewers: its settings, with the documents that go, each by its name alone (no folders of the sender's). */
function sharedProject(p: Project, names: string[]): Uint8Array {
  const text = new TextDecoder('latin1').decode(writePrjPcb(p.prj)), parts = text.split(/\r?\n(?=\[)/), keep = parts.filter((s) => !/^\[(Document|GeneratedDocument|OutputGroup|SearchPath|Configuration)\d*\]/i.test(s))
    .map((s) => s.replace(/^((?:OutputPath|LogFolder|[A-Za-z]*(?:Path|Folder))=).*$/gim, '$1'));
  return Uint8Array.from([...keep, ...names.map((n, i) => `[Document${i + 1}]\r\nDocumentPath=${n}\r\nAnnotationEnabled=1\r\nAnnotateStartValue=1\r\n`)].join('\r\n'), (c) => c.charCodeAt(0) & 255);
}

/** A project made round a document that is in none, in memory, so that it can be shared (what goes behind a link is a project). */
export function projectAround(od: OpenDoc): Project {
  const name = `${od.name.replace(/\.[^.]+$/, '')}.PrjPcb`, prj = newPrjPcb(name);
  addDocument(prj, od.name);
  const p: Project = { id: nextId('p'), name, prj, files: new Map([[od.name.toLowerCase(), { name: od.name, bytes: od.bytes, handle: od.handle }]]), dirty: true };
  projects.value = [...projects.value, p]; od.projectId = p.id; docs.value = [...docs.value];
  return p;
}

/** Share a project's documents under a new link. */
export async function shareProject(p: Project, o: { names: string[]; days: number; note: string }): Promise<Kept> {
  const key = newShareKey(), owner = newOwnerSecret(), files = shareFiles(p, o.names), by = writer().name, made = Date.now();
  // Kept before it is sent: a share whose secret was lost could never be stopped from here
  const s: Kept = { key, owner, project: p.name, by, note: o.note, docs: files.slice(1).map((f) => f.name), made, until: made + o.days * 86_400_000, version: 0 };
  if (!keepShare(s)) throw new Error('This browser has no room to keep the link: nothing was sent');
  try {
    const i = await sendShare(key, owner, await packDesign(files, { project: p.name, by, note: o.note, app: VERSION, made }), o.days);
    const kept = { ...s, until: i.until, version: i.version };
    keepShare(kept); attach(p, kept);
    return kept;
  } catch (e) { forgetShare(key); throw e; }
}
/** The project as it stands now in place of what was sent before, under the same link. */
export async function replaceShare(p: Project, s: Kept): Promise<Kept> {
  const files = shareFiles(p, s.docs.length ? s.docs : shareable(p).filter((d) => d.usual).map((d) => d.name));
  const i = await sendShare(s.key, s.owner!, await packDesign(files, { project: p.name, by: s.by, note: s.note, app: VERSION, made: Date.now() }), 30);
  const kept = { ...s, until: i.until, version: i.version, docs: files.slice(1).map((f) => f.name) };
  keepShare(kept); attach(p, kept);
  return kept;
}
export async function keepLonger(s: Kept, days: number): Promise<Kept> { const i = await extendShare(s.key, s.owner!, days), kept = { ...s, until: i.until }; keepShare(kept); return kept; }
/** Stopped: deleted at the service, and forgotten here. One that is not there any more is only forgotten. */
export async function endShare(s: Kept): Promise<void> { try { await stopShare(s.key, s.owner!); } catch (e) { if (!(e instanceof ShareError && e.gone)) throw e; } forgetShare(s.key); }

/* ─── A link opened ─── */

export interface Arrived { key: string; files: SharedFile[]; note: PackNote; version: number; until: number; notes: number }
export async function fetchDesign(key: string): Promise<Arrived> {
  const [d, n] = await Promise.all([fetchShare(key), fetchNotes(key, 0)]), u = unpackDesign(d.design);
  return { key, files: u.files, note: u.note, version: d.version, until: n.info.until, notes: n.info.notes };
}
/** Opened as a project of its own, in memory: nothing of it is written anywhere until it is saved. */
export function openArrived(a: Arrived): Project | null {
  const had = new Set(projects.value.map((p) => p.id));
  openBatch(a.files.map((f) => ({ name: f.name, path: f.name, bytes: f.bytes })));
  const p = projects.value.find((x) => !had.has(x.id)) ?? null, mine = keptShares().find((s) => s.key === a.key);
  const s: Kept = { key: a.key, ...(mine?.owner ? { owner: mine.owner } : {}), project: a.note.project || p?.name || a.files[0]!.name, by: a.note.by, note: a.note.note, docs: a.files.map((f) => f.name), made: a.note.made || Date.now(), until: a.until, version: a.version };
  keepShare(s);
  if (p) attach(p, s);
  return p;
}

/* ─── The comments ─── */

export interface Review {
  share: Kept;
  entries: { n: number; entry: Entry; at: number }[]; last: number;
  list: Comment[];
  /** The design's newest version at the service, when it is newer than the one open here. */
  newer: number;
  /** Not there any more, or why it could not be asked. */
  gone: boolean; error: string; busy: boolean; asked: number;
}
const reviews = new Map<string, Review>();
/** Changes when a review, or what is shown of it, does. */
export const pinsTick = signal(0);
export const showPins = signal(true), showDone = signal(false), pickedComment = signal<string | null>(null);

export function attach(p: Project, s: Kept): Review {
  const had = reviews.get(p.id);
  const r: Review = had && had.share.key === s.key ? Object.assign(had, { share: s, newer: 0 }) : { share: s, entries: [], last: 0, list: [], newer: 0, gone: false, error: '', busy: false, asked: 0 };
  reviews.set(p.id, r); pinsTick.value++;
  return r;
}
/** A project's review: attached when it was shared or opened by a link, or found among the shares kept here by its name (one's own, opened again another day). */
export function reviewOf(p: Project | null): Review | null {
  void pinsTick.value; void sharesTick.value;
  if (!p) return null;
  const r = reviews.get(p.id);
  if (r) return r;
  const s = keptShares().find((x) => x.owner && x.project.toLowerCase() === p.name.toLowerCase());
  if (!s) return null;
  const made: Review = { share: s, entries: [], last: 0, list: [], newer: 0, gone: false, error: '', busy: false, asked: 0 };
  reviews.set(p.id, made);
  return made;
}
export const sharesOf = (p: Project | null): Kept[] => (p ? keptShares().filter((s) => s.project.toLowerCase() === p.name.toLowerCase()) : []);

/** What is new asked for. */
export async function refreshReview(r: Review): Promise<void> {
  if (r.busy) return;
  r.busy = true; pinsTick.value++;
  try {
    const a = await fetchNotes(r.share.key, r.last);
    for (const x of a.list) { r.last = Math.max(r.last, x.n); const e = x.data && readEntry(x.data); if (e && !r.entries.some((y) => y.n === x.n)) r.entries.push({ n: x.n, entry: e, at: x.at }); }
    r.entries.sort((x, y) => x.n - y.n); r.list = comments(r.entries);
    r.newer = a.info.version > r.share.version ? a.info.version : 0;
    if (a.info.until !== r.share.until) { r.share = { ...r.share, until: a.info.until }; keepShare(r.share); }
    r.gone = false; r.error = '';
  } catch (e) { r.error = (e as Error).message; r.gone = e instanceof ShareError && e.gone; } finally { r.busy = false; r.asked = Date.now(); pinsTick.value++; tick.value++; }
}
async function put(r: Review, e: Entry): Promise<void> {
  const got = await sendNote(r.share.key, entryBytes(e));
  // (what others wrote meanwhile comes with it, in the order the service took them)
  if (got.n === r.last + 1) { r.entries.push({ n: got.n, entry: e, at: got.at }); r.last = got.n; r.list = comments(r.entries); pinsTick.value++; } else await refreshReview(r);
}
export async function addComment(r: Review, text: string, at: Anchor | null): Promise<string> { const id = newId(); await put(r, { t: 'new', id, by: writer(), text, at, ver: r.share.version }); return id; }
export const addAnswer = (r: Review, to: string, text: string): Promise<void> => put(r, { t: 'answer', id: newId(), to, by: writer(), text });
export const setDone = (r: Review, to: string, done: boolean): Promise<void> => put(r, { t: done ? 'done' : 'open', to, by: writer() });
export const takeBack = (r: Review, to: string): Promise<void> => put(r, { t: 'gone', to, by: writer() });

/* ─── Pins ─── */

/** Where a part stands on a document of the project, by its designator. */
export function partPlace(od: OpenDoc, designator: string): Vec2 | null {
  const e = od.editor;
  if (e instanceof PcbEditor) { const c = e.doc.components.find((x) => x.designator === designator); return c ? c.at : null; }
  if (e instanceof SchEditor) { const o = e.doc.objects.find((x) => x.kind === 'component' && x.designator === designator); return o && 'at' in o ? o.at as Vec2 : null; }
  return null;
}
/** What a click on a document pins a comment to: the part under it, else the net, else the place. */
export function anchorAt(od: OpenDoc, at: Vec2): Anchor {
  const base = { doc: od.name, x: Math.round(at.x), y: Math.round(at.y) }, e = od.editor;
  if (e instanceof PcbEditor) {
    const keys = new Set(e.hits(at).flatMap((h) => (h.group ? [h.key, h.group] : [h.key])));
    const c = e.doc.components.find((x) => e.componentKeys(x.index).some((k) => keys.has(k)));
    if (c?.designator) return { ...base, part: c.designator, dx: Math.round(at.x - c.at.x), dy: Math.round(at.y - c.at.y) };
    // (what lies on top first, as a click picks)
    for (const h of e.hits(at)) {
      const q = e.doc.prims.find((x) => primKey(x) === h.key), net = q && 'net' in q ? e.doc.nets[q.net]?.name : e.doc.polygons.find((g) => `poly:${g.index}` === h.key)?.net;
      const name = typeof net === 'number' ? e.doc.nets[net]?.name : net;
      if (name) return { ...base, net: name };
    }
    return base;
  }
  if (e instanceof SchEditor) {
    for (const h of e.hits(at)) for (const k of [h.key, h.group]) {
      const o = k ? e.doc.objects[parseInt(k.slice(1), 10)] : undefined, c = o?.kind === 'component' ? o : o && o.owner >= 0 ? e.doc.objects[o.owner] : undefined;
      if (c?.kind === 'component' && c.designator) return { ...base, part: c.designator, dx: Math.round(at.x - c.at.x), dy: Math.round(at.y - c.at.y) };
    }
    const net = e.netAt(at);
    return net ? { ...base, net } : base;
  }
  return base;
}
/** The document a comment is pinned to, when it is open. */
const docOf = (p: Project | null, name: string): OpenDoc | undefined => docs.value.find((d) => (d.projectId ?? null) === (p?.id ?? null) && d.name.toLowerCase() === name.toLowerCase());
export interface Pin { comment: Comment; at: Vec2 }
/** The pins of a document. */
export function pinsOn(od: OpenDoc): Pin[] {
  void tick.value;
  const p = projects.value.find((x) => x.id === od.projectId) ?? null, r = reviewOf(p);
  // (the pins stand on the flat view: none over the board in 3D)
  if (!r || !showPins.value || (od.editor instanceof PcbEditor && od.editor.mode3d)) return [];
  return r.list.filter((c) => c.at && c.at.doc.toLowerCase() === od.name.toLowerCase() && (!c.done || showDone.value || pickedComment.value === c.id)).map((c) => ({ comment: c, at: pinAt(c.at!, (d) => partPlace(od, d)) }));
}
/** Go to where a comment is pinned: its document opened when it isn't, in the middle of the view. */
export function goToComment(p: Project | null, c: Comment): void {
  pickedComment.value = c.id;
  if (!c.at) return;
  let od = docOf(p, c.at.doc);
  if (!od && p) { const path = p.prj.documents.find((d) => docBaseName(d).toLowerCase() === c.at!.doc.toLowerCase()); if (path) { openProjectDocument(p, path); od = docOf(p, c.at.doc); } }
  if (!od) { notify(`${c.at.doc} is not in the project here`, 'error'); return; }
  const here = od === active.value;
  if (od.editor instanceof PcbEditor) od.editor.set3d(false);
  activeId.value = od.id;
  const centre = () => { const v = od!.editor?.viewport; if (!v) return; const at = pinAt(c.at!, (d) => partPlace(od!, d)); v.cam.centreOn(at); v.requestRender(); };
  if (here) centre(); else setTimeout(centre, 250);
}
export { shareLink };
