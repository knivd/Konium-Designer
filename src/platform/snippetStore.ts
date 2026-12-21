/**
 * Where snippets are kept. Always: a folder in this browser (IndexedDB), which every browser
 * has. Where the browser gives folders (the File System Access API): folders on disk as well,
 * read and written as the desktop software keeps its local snippets, a schematic snippet as
 * Name.SchDoc and a board snippet as Name.PcbDoc, so the two programs share a folder. A folder
 * is remembered in this browser; one from an earlier session is read again once the browser
 * allows it (a click).
 *
 * Nothing here knows what is in a snippet: names, kinds and bytes.
 */
import { signal } from '@preact/signals';
import { ensurePermission, hasFolderAccess, listFolder, writeInto } from './fs';
import { snippetFileName, snippetOfFile, type SnippetKind } from '../model/snippets';

export interface SnippetEntry {
  /** Its folder's id. */
  folder: string;
  name: string;
  kind: SnippetKind;
  /** Under its folder ('' at the folder's top, else "Sub/Sub2"). */
  path: string;
  /** When it was last written (ms), where known. */
  modified: number;
  /** A file on disk. */
  handle?: FileSystemFileHandle;
  dir?: FileSystemDirectoryHandle;
}
export interface SnippetFolder {
  id: string;
  name: string;
  /** The folder kept in this browser. */
  builtin: boolean;
  handle?: FileSystemDirectoryHandle;
  /** ask: remembered, the browser wants a click before it is read again. */
  state: 'ready' | 'ask' | 'reading';
  entries: SnippetEntry[];
}

/** The id of the folder kept in this browser. */
export const BROWSER_FOLDER = 'browser';
export const BROWSER_FOLDER_NAME = 'This browser';
export const snippetFolders = signal<SnippetFolder[]>([{ id: BROWSER_FOLDER, name: BROWSER_FOLDER_NAME, builtin: true, state: 'ready', entries: [] }]);
export const entryKey = (e: { folder: string; path: string; name: string; kind: SnippetKind }): string => `${e.folder}\n${e.path}\n${e.name.toLowerCase()}\n${e.kind}`;

const byName = (a: SnippetEntry, b: SnippetEntry) => `${a.path}/${a.name}`.localeCompare(`${b.path}/${b.name}`, 'en', { numeric: true, sensitivity: 'base' }) || a.kind.localeCompare(b.kind);
function put(f: SnippetFolder): void {
  const list = snippetFolders.value.filter((x) => x.id !== f.id);
  f.entries.sort(byName);
  // This browser's folder first, the others by name
  snippetFolders.value = [...list, f].sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
}
const folder = (id: string) => snippetFolders.value.find((f) => f.id === id);

/* ── this browser's folder ── */

interface Kept { key: string; name: string; kind: SnippetKind; bytes: Uint8Array; modified: number }
const DB = 'konium-snippets', FILES = 'files', FOLDERS = 'folders';
/** What is kept, in memory: the store's copy, and all there is where the browser keeps nothing (a private window). */
const kept = new Map<string, Kept>();
const keptKey = (name: string, kind: SnippetKind) => `${kind}:${name.toLowerCase()}`;

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(FILES, { keyPath: 'key' }); r.result.createObjectStore(FOLDERS, { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function store<T>(name: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((ok, fail) => { const q = fn(d.transaction(name, mode).objectStore(name)); q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error); });
  } finally { d.close(); }
}
const hasDb = () => typeof indexedDB !== 'undefined';

function showKept(): void {
  put({ id: BROWSER_FOLDER, name: BROWSER_FOLDER_NAME, builtin: true, state: 'ready',
    entries: [...kept.values()].map((k) => ({ folder: BROWSER_FOLDER, name: k.name, kind: k.kind, path: '', modified: k.modified })) });
}

/* ── folders on disk ── */

type Perm = FileSystemHandle & { queryPermission?(o: unknown): Promise<string> };
const SKIP = /^(History|__Previews|\.)/i;

/** The snippets under a folder (a few levels down): every Name.SchDoc and Name.PcbDoc. */
async function entriesIn(id: string, top: FileSystemDirectoryHandle, depth = 3): Promise<SnippetEntry[]> {
  const out: SnippetEntry[] = [];
  const walk = async (d: FileSystemDirectoryHandle, path: string, level: number) => {
    for (const e of await listFolder(d)) {
      try {
        if (e.kind === 'file') {
          const s = snippetOfFile(e.name);
          if (!s) continue;
          const h = e.handle as FileSystemFileHandle;
          let modified = 0;
          try { modified = (await h.getFile()).lastModified; } catch { /* listed without its date */ }
          out.push({ folder: id, name: s.name, kind: s.kind, path, modified, handle: h, dir: d });
        } else if (level < depth && !SKIP.test(e.name)) await walk(e.handle as FileSystemDirectoryHandle, path ? `${path}/${e.name}` : e.name, level + 1);
      } catch { /* unreadable: left out */ }
    }
  };
  await walk(top, '', 0);
  return out;
}

async function read(id: string, name: string, handle: FileSystemDirectoryHandle): Promise<void> {
  put({ id, name, builtin: false, handle, state: 'reading', entries: folder(id)?.entries ?? [] });
  const entries = await entriesIn(id, handle).catch(() => [] as SnippetEntry[]);
  put({ id, name, builtin: false, handle, state: 'ready', entries });
}

let restored = false;
/** What was kept in earlier sessions: this browser's snippets, and the folders (read now where the browser still allows it). */
export async function restoreSnippets(): Promise<void> {
  if (restored) return;
  restored = true;
  if (!hasDb()) { showKept(); return; }
  try {
    for (const k of await store<Kept[]>(FILES, 'readonly', (s) => s.getAll() as IDBRequest<Kept[]>)) if (k?.key && k.bytes) kept.set(k.key, k);
  } catch { /* nothing kept */ }
  showKept();
  try {
    const rows = await store<{ id: string; name: string; handle: FileSystemDirectoryHandle }[]>(FOLDERS, 'readonly', (s) => s.getAll());
    for (const r of rows) {
      const ok = (await (r.handle as Perm).queryPermission?.({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
      if (ok) void read(r.id, r.name, r.handle);
      else put({ id: r.id, name: r.name, builtin: false, handle: r.handle, state: 'ask', entries: [] });
    }
  } catch { /* no folders remembered */ }
}

/** A remembered folder the browser wants a click for: ask, then read it. */
export async function allowSnippetFolder(id: string): Promise<boolean> {
  const f = folder(id);
  if (!f?.handle) return false;
  if (!(await ensurePermission(f.handle, 'readwrite'))) return false;
  await read(f.id, f.name, f.handle);
  return true;
}

/** Add a folder on disk (the browser's folder picker). Its id, or null when none was chosen. Throws where the browser gives no folders. */
export async function addSnippetFolder(): Promise<string | null> {
  if (!hasFolderAccess()) throw new Error('This browser gives a page no folders: snippets are kept in the browser, and come in and go out as files.');
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await (window as unknown as { showDirectoryPicker(o?: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ id: 'konium-snippets', mode: 'readwrite' });
  } catch (e) { if ((e as DOMException).name === 'AbortError') return null; throw e; }
  // The same folder again: read anew, not listed twice
  for (const f of snippetFolders.value) {
    if (f.handle && await f.handle.isSameEntry(dir).catch(() => false)) { await read(f.id, f.name, f.handle); return f.id; }
  }
  let id = dir.name, n = 2;
  while (id === BROWSER_FOLDER || folder(id)) id = `${dir.name} (${n++})`;
  try { await store(FOLDERS, 'readwrite', (s) => s.put({ id, name: id, handle: dir })); } catch { /* kept for this session only */ }
  await read(id, id, dir);
  return id;
}

/** Take a folder off the list (its files stay where they are). */
export async function removeSnippetFolder(id: string): Promise<void> {
  if (id === BROWSER_FOLDER) return;
  snippetFolders.value = snippetFolders.value.filter((f) => f.id !== id);
  try { await store(FOLDERS, 'readwrite', (s) => s.delete(id)); } catch { /* was not remembered */ }
}

/** Read a folder on disk again (files added or taken away outside the program). */
export async function refreshSnippetFolder(id: string): Promise<void> {
  const f = folder(id);
  if (f?.handle && f.state === 'ready') await read(f.id, f.name, f.handle);
}

/* ── a snippet's bytes ── */

export function findSnippet(folderId: string, name: string, kind: SnippetKind, path = ''): SnippetEntry | undefined {
  const want = name.toLowerCase();
  return folder(folderId)?.entries.find((e) => e.kind === kind && e.path === path && e.name.toLowerCase() === want);
}

export async function snippetBytes(e: SnippetEntry): Promise<Uint8Array> {
  if (e.folder === BROWSER_FOLDER) {
    const k = kept.get(keptKey(e.name, e.kind));
    if (!k) throw new Error(`${snippetFileName(e.name, e.kind)} is no longer kept in this browser.`);
    return k.bytes;
  }
  if (!e.handle) throw new Error(`${snippetFileName(e.name, e.kind)} has no file.`);
  return new Uint8Array(await (await e.handle.getFile()).arrayBuffer());
}

/** Keep a snippet in a folder (one of that name and kind there is replaced). Throws with the reason when it cannot be written. */
export async function saveSnippet(folderId: string, name: string, kind: SnippetKind, bytes: Uint8Array): Promise<void> {
  const f = folder(folderId);
  if (!f) throw new Error('That folder is no longer in the list.');
  if (f.builtin) {
    const k: Kept = { key: keptKey(name, kind), name, kind, bytes, modified: Date.now() };
    kept.set(k.key, k);
    showKept();
    if (hasDb()) await store(FILES, 'readwrite', (s) => s.put(k)).catch((e) => { throw new Error(`Kept for this session only: the browser's store refused it (${(e as Error)?.message ?? 'no reason given'}).`); });
    return;
  }
  if (!f.handle) throw new Error('That folder has no place on disk.');
  if (!(await ensurePermission(f.handle, 'readwrite'))) throw new Error(`The browser was not allowed to write into ${f.name}.`);
  await writeInto(f.handle, snippetFileName(name, kind), bytes);
  await read(f.id, f.name, f.handle);
}

/** Delete a snippet: from this browser, or its file from disk. */
export async function deleteSnippet(e: SnippetEntry): Promise<void> {
  const f = folder(e.folder);
  if (!f) return;
  if (f.builtin) {
    kept.delete(keptKey(e.name, e.kind));
    showKept();
    if (hasDb()) await store(FILES, 'readwrite', (s) => s.delete(keptKey(e.name, e.kind))).catch(() => undefined);
    return;
  }
  const dir = e.dir ?? f.handle;
  if (!dir || !f.handle) throw new Error('That folder has no place on disk.');
  if (!(await ensurePermission(f.handle, 'readwrite'))) throw new Error(`The browser was not allowed to change ${f.name}.`);
  await dir.removeEntry(snippetFileName(e.name, e.kind));
  await read(f.id, f.name, f.handle);
}

/** Give a snippet another name, where it is. Throws when one of that name is there already. */
export async function renameSnippet(e: SnippetEntry, to: string): Promise<void> {
  const f = folder(e.folder);
  if (!f) return;
  if (to === e.name) return;
  const clash = f.entries.some((x) => x !== e && x.kind === e.kind && x.path === e.path && x.name.toLowerCase() === to.toLowerCase());
  if (clash && to.toLowerCase() !== e.name.toLowerCase()) throw new Error(`${snippetFileName(to, e.kind)} is there already.`);
  const bytes = await snippetBytes(e);
  if (f.builtin) {
    kept.delete(keptKey(e.name, e.kind));
    if (hasDb()) await store(FILES, 'readwrite', (s) => s.delete(keptKey(e.name, e.kind))).catch(() => undefined);
    await saveSnippet(f.id, to, e.kind, bytes);
    return;
  }
  const dir = e.dir ?? f.handle;
  if (!dir || !f.handle) throw new Error('That folder has no place on disk.');
  if (!(await ensurePermission(f.handle, 'readwrite'))) throw new Error(`The browser was not allowed to change ${f.name}.`);
  await writeInto(dir, snippetFileName(to, e.kind), bytes);
  if (to.toLowerCase() !== e.name.toLowerCase()) await dir.removeEntry(snippetFileName(e.name, e.kind));
  await read(f.id, f.name, f.handle);
}

/** For tests: this browser's folder emptied, as a browser new to the program has it. */
export function forgetSnippetsForTest(): void {
  kept.clear();
  restored = false;
  snippetFolders.value = [{ id: BROWSER_FOLDER, name: BROWSER_FOLDER_NAME, builtin: true, state: 'ready', entries: [] }];
}
