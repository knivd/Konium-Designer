/** Blocks made from datasheets, kept in this browser (IndexedDB) each under its id with the part it stands on. Nothing here leaves the computer. */
import type { OwnBlock } from '../design/own';

const DB = 'konium-blocks', STORE = 'blocks';
function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const d = await db();
  try { return await new Promise<T>((ok, fail) => { const q = fn(d.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error); }); } finally { d.close(); }
};
export async function loadBlocks(): Promise<OwnBlock[]> {
  if (typeof indexedDB === 'undefined') return [];
  try { return (await tx<OwnBlock[]>('readonly', (s) => s.getAll() as IDBRequest<OwnBlock[]>)).filter((b) => b?.data?.id && b.part?.record?.mpn); } catch { return []; }
}
export async function storeBlock(b: OwnBlock): Promise<void> { await tx('readwrite', (s) => s.put(b, b.data.id)); }
export async function dropBlock(id: string): Promise<void> { await tx('readwrite', (s) => s.delete(id)); }
