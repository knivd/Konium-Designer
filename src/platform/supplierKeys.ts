/**
 * The user's own keys for suppliers (26.267): kept in this browser only, apart from the settings
 * (Preferences › Save... leaves them out), and sent with a search to Konium's parts service, which
 * passes them to that supplier and keeps nothing. A sign-in a supplier gives for a key is held in
 * memory until it runs out.
 */
import { signal } from '@preact/signals';
import { SHARED, SUPPLIER_KEYS, checkedKeys, type SupplierId } from '../model/suppliers';

const KEY = 'konium.supplierKeys';
/** Goes up when a key is given or forgotten (what shows them is drawn again). */
export const keysTick = signal(0);
const tokens = new Map<SupplierId, { value: string; until: number }>();

function all(): Record<string, unknown> {
  try { const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}; } catch { return {}; }
}
/** The user's key for a supplier, or null: none given (or not a whole one). */
export const supplierKeys = (id: SupplierId): Record<string, string> | null => checkedKeys(id, all()[id]);
/** A key given (all its needed parts there: true) or, with null, forgotten. */
export function setSupplierKeys(id: SupplierId, keys: Record<string, string> | null): boolean {
  const good = keys ? checkedKeys(id, keys) : null;
  if (keys && !good) return false;
  const v = all();
  if (good) v[id] = good; else delete v[id];
  tokens.delete(id);
  try { if (Object.keys(v).length) globalThis.localStorage?.setItem(KEY, JSON.stringify(v)); else globalThis.localStorage?.removeItem(KEY); } catch { return false; }
  keysTick.value++;
  return true;
}
/** May this supplier be searched: with Konium's key, or the user's own? */
export const canSearch = (id: SupplierId): boolean => SHARED.includes(id) || !!supplierKeys(id);
/** The suppliers there are keys for, in the order Preferences lists them. */
export const KEYED = Object.keys(SUPPLIER_KEYS) as SupplierId[];

export const heldToken = (id: SupplierId, now = Date.now()): string | undefined => { const t = tokens.get(id); return t && t.until > now ? t.value : undefined; };
export function holdToken(id: SupplierId, t: unknown): void {
  const v = t as { value?: unknown; until?: unknown } | null | undefined;
  if (typeof v?.value === 'string' && typeof v.until === 'number') tokens.set(id, { value: v.value, until: v.until });
}
