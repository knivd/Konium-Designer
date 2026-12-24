/**
 * Searches at distributors through Konium's parts service (konium.app/api/parts, cloudflare/parts),
 * which holds the author's keys for Digi-Key and Mouser; for the others, and for those two once the
 * user has given a key of their own, that key goes with the search. Only what is asked for goes (a part number,
 * or a few words, and the currency for its prices), nothing of the design. The service keeps answers for a day and limits each
 * user's new searches; see its README.
 */
import { OFFLINE_NOTE, mayConnect } from './network';
import type { SupplierId, SupplierPart } from '../model/suppliers';
import { heldToken, holdToken, supplierKeys } from './supplierKeys';

/** The service: this site's when Konium is served from konium.app, else konium.app's. */
export function partsService(): string {
  const host = globalThis.location?.hostname ?? '';
  return /(^|\.)konium\.app$/.test(host) ? `${globalThis.location.origin}/api/parts` : 'https://konium.app/api/parts';
}

export interface PartsConfig { sources: { id: SupplierId; name: string; ready: boolean }[]; left: number; perDay: number; cacheHours: number }
export interface PartsAnswer { parts: SupplierPart[]; at: number; cached?: boolean; left?: number }

let config: Promise<PartsConfig | null> | null = null;
/** Which distributors the service searches (null: it can't be reached, or isn't there yet). Asked once. */
export function partsConfig(f: typeof fetch = fetch, again = false): Promise<PartsConfig | null> {
  if (!mayConnect('parts')) return Promise.resolve(null);
  if (!config || again) {
    config = f(`${partsService()}/config`, { headers: { Accept: 'application/json' } })
      .then(async (r) => (r.ok ? await r.json() as PartsConfig : null))
      .catch(() => null)
      .then((c) => { if (!c) config = null; return c; });
  }
  return config;
}

export interface SearchFor {
  /** `q` is the distributor's own part number (Arrow's: the maker's, and `spn` the line of stock). */
  exact?: boolean;
  spn?: string;
  /** The currency to be priced in, where the distributor has it. */
  currency?: string;
}
/** Parts at a distributor matching a search (or its own part number, exact): with the user's own key for it, if there is one. */
export async function searchSupplier(source: SupplierId, q: string, o: SearchFor = {}, f: typeof fetch = fetch): Promise<PartsAnswer> {
  if (!mayConnect('parts')) throw new Error(OFFLINE_NOTE);
  const keys = supplierKeys(source), token = keys ? heldToken(source) : undefined;
  let res: Response;
  try {
    res = await f(`${partsService()}/search`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ source, q: q.trim(), exact: !!o.exact, ...(o.currency ? { currency: o.currency } : {}), ...(o.spn ? { spn: o.spn } : {}), ...(keys ? { keys } : {}), ...(token ? { token } : {}) }) });
  } catch {
    throw new Error('Konium\'s parts service can\'t be reached');
  }
  if (res.status === 404) throw new Error('Konium\'s parts service isn\'t there yet');
  const body = await res.json().catch(() => ({})) as Partial<PartsAnswer> & { error?: string; token?: unknown };
  if (!res.ok) throw new Error(body.error ?? `Konium's parts service: HTTP ${res.status}`);
  if (keys) holdToken(source, body.token);
  // (searches left are told of Konium's own keys only: with one's own, the supplier counts)
  return { parts: body.parts ?? [], at: body.at ?? Date.now(), cached: body.cached, left: keys ? undefined : body.left };
}

/** Forget the service's answer about itself (tests). */
export function resetPartsConfig(): void { config = null; }
