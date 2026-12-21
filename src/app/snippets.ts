/**
 * Snippets (R27): a piece of the schematic or the board in front kept under a name and placed
 * again, here or in another project. Tools › Convert › Create Snippet from selected objects (and
 * the right-click menu's Snippets) makes one of the selection; the Snippets panel lists them by
 * folder and places the one chosen, which then follows the cursor as a paste does.
 *
 * A snippet is a document (src/model/snippets.ts); where it is kept is src/platform/snippetStore.ts.
 */
import { signal } from '@preact/signals';
import type { Command, Scope } from '../core/commands';
import { count } from '../core/words';
import { active, log, notify } from './state';
import { showDialog } from './dialogs';
import { showPanel } from './dock/store';
import { SchEditor } from '../editors/sch/SchEditor';
import { SchPasteTool } from '../editors/sch/SchPasteTool';
import { PcbEditor } from '../editors/pcb/PcbEditor';
import { PcbPasteTool } from '../editors/pcb/PcbPasteTool';
import type { PcbClip, SchClip } from '../editors/clipboard';
import { isCopper, layerName } from '../model/layers';
import type { PcbDocument } from '../model/pcb';
import type { SchDocument } from '../model/sch';
import { schItemsBounds } from '../model/schClip';
import { mil } from '../core/units';
import { sceneToSvg } from '../render/svgExport';
import { clipBounds, clipPrims, pcbClipOf } from '../model/pcbClip';
import {
  pcbSnippetBytes, pcbSnippetNets, pcbSnippetSummary, readPcbSnippet, readSchSnippet, schSnippetBytes, schSnippetSummary, snippetFileName,
  type SnippetKind,
} from '../model/snippets';
import { entryKey, restoreSnippets, saveSnippet, snippetBytes, snippetFolders, type SnippetEntry } from '../platform/snippetStore';
import { readPcbDoc } from '../formats/altium/pcbdoc';
import { placement } from '../formats/altium/pcbTransform';
import { docBaseName } from '../formats/altium/prjpcb';
import { blockBoardHalf, itemDesignators, markedItems, newBlockInstance, primInside, unmarkedItems } from '../model/reuseBlock';
import { docs } from './state';
import { activeProject } from './project';
import { NewSnippetDialog } from './dialogs/NewSnippet';

const SCH_PCB: Scope[] = ['sch', 'pcb'];

/** The selection in front as a snippet would take it. Null: no schematic or board in front, or nothing selected. */
export interface SnippetSource {
  kind: SnippetKind; summary: string; bytes: (name: string) => Uint8Array;
  /** A reuse block: this is its schematic half, and here is its layout (the board half, kept under the same name). */
  layout?: { summary: string; bytes: (name: string) => Uint8Array; board: string; how: 'selection' | 'nets'; missing: string[] };
}
export function selectionForSnippet(): SnippetSource | null {
  const ed = active.value?.editor;
  if (ed instanceof SchEditor && !ed.libraryMode) {
    const clip = ed.selectionClip();
    return clip ? { kind: 'sch', summary: schSnippetSummary(clip), bytes: (name) => schSnippetBytes(clip, name) } : null;
  }
  if (ed instanceof PcbEditor && ed.scope === 'pcb') {
    const set = ed.moveSet();
    if (!set.components.length && !set.polygons.length && !set.prims.length) return null;
    const clip = pcbClipOf(ed.doc, set, ed.snap(ed.cursor));
    const doc = ed.doc;
    return { kind: 'pcb', summary: pcbSnippetSummary(clip), bytes: (name) => pcbSnippetBytes(clip, name, doc) };
  }
  return null;
}

/** The snippet last made or placed: the panel shows it chosen. */
export const lastSnippet = signal<string>('');

/** Keep the selection as a snippet of this name in this folder. What happened is said; false when it was not kept. */
export async function keepSnippet(src: SnippetSource, name: string, folderId: string, folderName: string): Promise<boolean> {
  const file = snippetFileName(name, src.kind);
  try {
    await saveSnippet(folderId, name, src.kind, src.bytes(name));
    if (src.layout) await saveSnippet(folderId, name, 'pcb', src.layout.bytes(name));
  } catch (e) {
    notify(`${src.layout ? name : file} was not kept: ${(e as Error).message}`, 'error');
    return false;
  }
  lastSnippet.value = entryKey({ folder: folderId, path: '', name, kind: src.kind });
  showPanel('snippets');
  notify(src.layout ? `The reuse block ${name} kept in ${folderName}: ${src.summary}, with their layout of ${src.layout.summary}` : `${file} kept in ${folderName}: ${src.summary}`, 'ok', src.layout ? 6000 : undefined);
  return true;
}

/* ── a snippet read ── */

export interface ReadSnippet { kind: SnippetKind; summary: string; sch?: SchClip | null; pcb?: PcbClip | null; sheet?: SchDocument; board?: PcbDocument; nets: string[] }
const read = new Map<string, Promise<ReadSnippet>>();
/** A snippet's file read (once for each writing of it): what it holds and the copy to place. */
export function readSnippet(e: SnippetEntry): Promise<ReadSnippet> {
  const key = `${entryKey(e)}\n${e.modified}`;
  let p = read.get(key);
  if (!p) {
    p = snippetBytes(e).then((bytes): ReadSnippet => {
      if (e.kind === 'sch') { const { clip, doc } = readSchSnippet(bytes, e.name); return { kind: 'sch', summary: schSnippetSummary(clip), sch: clip, sheet: doc, nets: [] }; }
      const { clip, doc } = readPcbSnippet(bytes, e.name);
      return { kind: 'pcb', summary: pcbSnippetSummary(clip), pcb: clip, board: doc, nets: clip ? pcbSnippetNets(clip) : [] };
    });
    if (read.size > 60) read.clear();
    read.set(key, p);
    p.catch(() => read.delete(key));
  }
  return p;
}

/**
 * A snippet drawn small, as the editors draw it: an SVG picture (shown as an image, so nothing in it can run or fetch),
 * with the colour of the ground it stands on. 'large': too much to draw small. Null: nothing to draw, or it cannot be drawn.
 */
export function snippetPicture(s: ReadSnippet): { src: string; ground: string } | 'large' | null {
  // A whole design brought in as a snippet: placed as any other, but not drawn small (the drawing would hold the panel up)
  if ((s.sch?.items.length ?? 0) > 20_000 || (s.pcb ? s.pcb.records.length + s.pcb.components.reduce((n, c) => n + c.records.length, 0) : 0) > 20_000) return 'large';
  try {
    if (s.kind === 'sch' && s.sheet && s.sch) {
      const b = schItemsBounds(s.sch.items);
      if (!b) return null;
      const m = mil(150), box = { minX: b.minX - m, minY: b.minY - m, maxX: b.maxX + m, maxY: b.maxY + m };
      const ed = new SchEditor(s.sheet);
      const svg = sceneToSvg(ed.scene(), box, { minStroke: (box.maxX - box.minX) / 400, skip: (k) => k === 'masked' });
      // (the ground: the sheet's own colour, so the picture has no band of another colour beside it)
      const area = s.sheet.records.find((r) => r.bag?.int('RECORD', -1) === 31)?.bag?.int('AREACOLOR', 0xffffff) ?? 0xffffff;
      const hex = (v: number) => v.toString(16).padStart(2, '0');
      return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, ground: `#${hex(area & 0xff)}${hex((area >> 8) & 0xff)}${hex((area >> 16) & 0xff)}` };
    }
    if (s.kind === 'pcb' && s.board && s.pcb) {
      const b = clipBounds(s.pcb);
      if (!b) return null;
      const m = Math.max(mil(40), (b.maxX - b.minX) * 0.05), box = { minX: b.minX - m, minY: b.minY - m, maxX: b.maxX + m, maxY: b.maxY + m };
      const ed = new PcbEditor(s.board);
      const svg = sceneToSvg(ed.scene(), box, { minStroke: (box.maxX - box.minX) / 600, skip: (k) => k === 'masked' });
      return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, ground: '#000000' };
    }
  } catch { /* shown without its picture */ }
  return null;
}

/** What of a board snippet this board cannot take as it is: nets it lacks, copper layers its stack lacks. One sentence each. */
export function boardMisfits(clip: PcbClip, doc: PcbDocument): string[] {
  const out: string[] = [];
  const have = new Set(doc.nets.map((n) => n.name));
  const lacking = pcbSnippetNets(clip).filter((n) => !have.has(n));
  if (lacking.length) {
    const some = lacking.slice(0, 6).join(', ');
    out.push(lacking.length === 1
      ? `The net ${some} is not on this board: what was on it comes without a net.`
      : `${count(lacking.length, 'net')} of the snippet are not on this board (${some}${lacking.length > 6 ? ' and others' : ''}): what was on them comes without a net.`);
  }
  const stack = new Set(doc.board.copperStack);
  const off = new Set<number>();
  for (const p of clipPrims(clip)) if ('layer' in p && isCopper(p.layer) && !stack.has(p.layer)) off.add(p.layer);
  if (off.size) {
    const names = [...off].sort((a, b) => a - b).map(layerName).join(', ');
    out.push(off.size === 1
      ? `It has copper on ${names}, a layer this board's stack does not have.`
      : `It has copper on ${names}, layers this board's stack does not have.`);
  }
  return out;
}

/** Place a snippet in the document in front: it follows the cursor as a paste does (click places it, Space turns it, Esc ends). */
export async function placeSnippet(e: SnippetEntry, block = false): Promise<void> {
  const ed = active.value?.editor;
  const file = snippetFileName(e.name, e.kind);
  const wantSch = e.kind === 'sch';
  if (wantSch ? !(ed instanceof SchEditor && !ed.libraryMode) : !(ed instanceof PcbEditor && ed.scope === 'pcb')) {
    notify(wantSch ? `${file} is a schematic snippet: bring a schematic in front to place it.` : `${file} is a board snippet: bring a board in front to place it.`, 'error');
    return;
  }
  let s: ReadSnippet;
  try { s = await readSnippet(e); } catch (err) { notify(`${file} could not be read: ${(err as Error).message}`, 'error'); return; }
  // The document in front may have changed while the file was read
  const now = active.value?.editor;
  if (now !== ed) return;
  lastSnippet.value = entryKey(e);
  if (ed instanceof SchEditor) {
    if (!s.sch) { notify(`${file} has nothing in it.`, 'error'); return; }
    if (block) {
      // A reuse block's schematic half: each part marked as of this placement, so that Update PCB Document brings the layout
      ed.setTool(new SchPasteTool(ed, { ...s.sch, items: markedItems(s.sch.items, e.name, newBlockInstance()) }));
      notify(`The reuse block ${e.name}: ${s.summary}. Click to place it; Design › Update PCB Document then brings its layout onto the board.`, 'ok', 7000);
      return;
    }
    ed.setTool(new SchPasteTool(ed, s.sch));
    notify(`${e.name}: ${s.summary}. Click to place it.`);
    return;
  }
  if (ed instanceof PcbEditor) {
    if (!s.pcb) { notify(`${file} has nothing on it.`, 'error'); return; }
    ed.setTool(new PcbPasteTool(ed, s.pcb));
    const misfits = boardMisfits(s.pcb, ed.doc);
    if (misfits.length) log(active.value?.name ?? file, misfits.map((message) => ({ level: 'warn' as const, message: `${file}: ${message}` })), 'Snippets');
    notify(misfits.length ? `${e.name}: ${s.summary}. ${misfits.join(' ')} Click to place it.` : `${e.name}: ${s.summary}. Click to place it.`, 'ok', misfits.length ? 9000 : undefined);
  }
}

/** Tools › Convert › Create Snippet from selected objects: its dialog (the name, the folder). */
export function createSnippet(): void {
  const src = selectionForSnippet();
  if (!src) { notify('Select what the snippet is to hold first.', 'error'); return; }
  showDialog(NewSnippetDialog, { source: src });
}

/* ── reuse blocks: a schematic snippet and a board snippet of one name ── */

/** The board halves of these blocks, read from the snippet folders (the first folder that has Name.PcbDoc); the names found nowhere. */
export async function blockBoards(names: string[]): Promise<{ boards: Map<string, PcbDocument>; missing: string[] }> {
  await restoreSnippets();
  const boards = new Map<string, PcbDocument>(), missing: string[] = [];
  for (const name of names) {
    const want = name.toLowerCase();
    const e = snippetFolders.value.filter((f) => f.state === 'ready').flatMap((f) => f.entries).find((x) => x.kind === 'pcb' && x.name.toLowerCase() === want);
    try {
      if (!e) throw new Error('not found');
      boards.set(want, readPcbDoc(await snippetBytes(e), snippetFileName(e.name, 'pcb')));
    } catch { missing.push(name); }
  }
  return { boards, missing };
}

/** Select what blocks set down on a board brought: their components and the free copper within each one's box. How many objects. */
export function selectLanded(ed: PcbEditor, list: { clip: PcbClip; at: { x: number; y: number }; designators: string[] }[]): number {
  const doc = ed.doc, keys: string[] = [];
  let n = 0;
  for (const b of list) {
    for (const d of b.designators) { const i = doc.components.findIndex((c) => c.designator === d); if (i >= 0) { keys.push(...ed.componentKeys(i)); n++; } }
    const box = clipBounds(b.clip);
    if (!box) continue;
    const map = placement(b.clip.ref, 0, { x: b.at.x - b.clip.ref.x, y: b.at.y - b.clip.ref.y });
    const lo = map({ x: box.minX, y: box.minY }), hi = map({ x: box.maxX, y: box.maxY });
    const m = mil(2), around = { minX: lo.x - m, minY: lo.y - m, maxX: hi.x + m, maxY: hi.y + m };
    doc.prims.forEach((p, i) => {
      if (('component' in p && p.component >= 0 && doc.components[p.component]) || ('polygon' in p && p.polygon >= 0 && doc.polygons[p.polygon])) return;
      if (!primInside(around, p)) return;
      const k = ed.keyOf(i);
      if (k) { keys.push(k); n++; }
    });
  }
  ed.select(keys);
  ed.invalidate();
  return n;
}

/** The project's board: the document open (with its editor, for what is selected on it) or read from the project's files. */
function projectBoard(): { name: string; doc: PcbDocument; ed: PcbEditor | null } | null {
  const p = activeProject();
  if (!p) return null;
  const name = p.prj.documents.map(docBaseName).find((n) => /\.pcbdoc$/i.test(n));
  if (!name) return null;
  const od = docs.value.find((d) => d.projectId === p.id && d.name.toLowerCase() === name.toLowerCase());
  if (od && od.doc.kind === 'PcbDoc') return { name: od.name, doc: od.doc as PcbDocument, ed: od.editor instanceof PcbEditor ? od.editor : null };
  const f = p.files.get(name.toLowerCase());
  if (!f) return null;
  try { return { name, doc: readPcbDoc(f.bytes, name), ed: null }; } catch { return null; }
}

/**
 * Tools › Convert › Create Reuse Block from selected objects (a schematic in front): the selected circuit and, from the
 * project's board, the components of its parts with their copper, kept under one name as a schematic snippet and a board
 * snippet. The copper is what is selected on the board when anything is, else chosen by its nets (model/reuseBlock.ts).
 */
export function createReuseBlock(): void {
  const ed = active.value?.editor;
  if (!(ed instanceof SchEditor) || ed.libraryMode) { notify('A reuse block is made from a schematic: select its circuit there first.', 'error'); return; }
  const clip0 = ed.selectionClip();
  if (!clip0) { notify('Select the circuit the reuse block is to hold first.', 'error'); return; }
  const clip = { ...clip0, items: unmarkedItems(clip0.items) };
  const designators = [...new Set([...itemDesignators(clip.items).values()].filter((d) => d && !d.endsWith('?')))];
  if (!designators.length) { notify('The selection has no annotated parts: a reuse block ties its parts to their components by their designators.', 'error'); return; }
  const board = projectBoard();
  if (!board) { notify('A reuse block needs the layout of its parts: this schematic is in no project with a board. Tools › Convert › Create Snippet from selected objects keeps the circuit alone.', 'error', 8000); return; }
  const picked = board.ed && board.ed.selection.size ? board.ed.moveSet() : undefined;
  const half = blockBoardHalf(board.doc, designators, picked, mil(20));
  if (!half.set.components.length) { notify(`None of the selected parts is on ${board.name} yet: a reuse block needs their layout. Tools › Convert › Create Snippet from selected objects keeps the circuit alone.`, 'error', 8000); return; }
  const layout = pcbClipOf(board.doc, half.set, { x: 0, y: 0 });
  const from = board.doc;
  const source: SnippetSource = {
    kind: 'sch', summary: schSnippetSummary(clip), bytes: (name) => schSnippetBytes(clip, name),
    layout: { summary: pcbSnippetSummary(layout), bytes: (name) => pcbSnippetBytes(layout, name, from), board: board.name, how: half.how, missing: half.missing },
  };
  showDialog(NewSnippetDialog, { source });
}

export function snippetCommands(): Command[] {
  const can = () => { const ed = active.value?.editor; return (ed instanceof SchEditor && !ed.libraryMode && ed.selection.size > 0) || (ed instanceof PcbEditor && ed.scope === 'pcb' && ed.selection.size > 0); };
  return [
    { id: 'tools.createSnippet', label: 'Create Snippet from selected objects', scopes: SCH_PCB, enabled: can, run: createSnippet },
    { id: 'tools.createReuseBlock', label: 'Create Reuse Block from selected objects', scopes: ['sch'], enabled: () => { const ed = active.value?.editor; return ed instanceof SchEditor && !ed.libraryMode && ed.selection.size > 0; }, run: createReuseBlock },
  ];
}
