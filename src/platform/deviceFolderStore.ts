/**
 * The device sheet folders remembered between sessions: each by its handle (IndexedDB), where
 * the browser gives folders. A handle from an earlier session can be read again once the browser
 * allows it, which may take a click. Nothing here reads a folder's files.
 */
export interface RememberedFolder { name: string; handle: FileSystemDirectoryHandle }

const DB = 'konium-device-sheets', STORE = 'folders';
function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'name' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function store<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((ok, fail) => { const q = fn(d.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error); });
  } finally { d.close(); }
}
const hasDb = () => typeof indexedDB !== 'undefined';

/** The folders remembered. An empty list where the browser keeps nothing. */
export async function rememberedDeviceFolders(): Promise<RememberedFolder[]> {
  if (!hasDb()) return [];
  try { return (await store<RememberedFolder[]>('readonly', (s) => s.getAll() as IDBRequest<RememberedFolder[]>)).filter((r) => r?.name && r.handle); } catch { return []; }
}
export async function rememberDeviceFolder(f: RememberedFolder): Promise<void> {
  if (!hasDb()) return;
  try { await store('readwrite', (s) => s.put({ name: f.name, handle: f.handle })); } catch { /* kept for this session only */ }
}
export async function forgetDeviceFolder(name: string): Promise<void> {
  if (!hasDb()) return;
  try { await store('readwrite', (s) => s.delete(name)); } catch { /* was not remembered */ }
}

/** Whether the browser lets a remembered folder be read now without asking. */
export async function folderReadable(h: FileSystemDirectoryHandle): Promise<boolean> {
  const q = h as FileSystemHandle & { queryPermission?(o: unknown): Promise<string> };
  try { return (await q.queryPermission?.({ mode: 'read' })) === 'granted'; } catch { return false; }
}
