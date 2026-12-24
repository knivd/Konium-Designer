/**
 * Konium's parts service (konium.app/api/parts): a BOM document's searches at distributors. Digi-Key
 * and Mouser with the author's own keys (Worker secrets), for anyone using Konium — within the
 * distributors' limits, which are the author's:
 * - only searches: a part number or a few words in, the parts found out (src/model/suppliers.ts);
 * - an answer is kept for CACHE_HOURS and given again without asking the distributor (nor counting);
 * - each user (a salted hash of the IP address) gets LOOKUPS_PER_USER new searches a day;
 * - each distributor gets no more than its own day's and minute's calls (DIGIKEY_PER_DAY,
 *   MOUSER_PER_DAY, MOUSER_PER_MINUTE …), a little under what the distributor allows.
 *
 * And at those two, Farnell, TME, Arrow and LCSC with the user's own key, sent with the search (own.ts):
 * neither the key nor the answer is kept; OWN_PER_USER searches a day each, so that nobody uses the relay
 * for anything else.
 *
 * GET  /config  which distributors are set up, and the user's searches left today
 * GET  /rates   { date, per }: the European Central Bank's reference rates of the day (how many of each
 *               currency one euro is), read from its public file at most every RATES_HOURS
 * POST /search  { source: 'digikey' | 'mouser', q, exact?, currency? } → { parts, at, cached?, left }
 *               exact: q is the distributor's own part number (Update Supplier Data)
 *               currency: what Digi-Key prices them in (Mouser has only its account's); without it, DIGIKEY_CURRENCY
 *               with keys (the user's own, SUPPLIER_KEYS), token? and spn? → { parts, at, left, token? }: token is a sign-in
 *               the app may send again until it runs out
 */
import { SHARED, SUPPLIER_NAMES, checkedKeys, digikeyParts, mouserParts, type SupplierId, type SupplierPart } from '../../../src/model/suppliers';
import { DIGIKEY_SITES, checkedRates, readEcbRates } from '../../../src/model/currency';
import { SupplierError, searchOwn, type OwnAnswer } from './own';
import type { Taken } from './store';
import { limitKey } from '../../limitKey';
import { jsonUpTo } from '../../body';

export interface PartsEnv {
  DIGIKEY_CLIENT_ID?: string;
  DIGIKEY_CLIENT_SECRET?: string;
  MOUSER_KEY?: string;
  /** Mixed into the hash that stands for a user's IP address (a secret). */
  SALT?: string;
  /** Digi-Key's locale for a search that names no currency: site (UK, US, DE …), currency (GBP, USD, EUR …); and the language of them all. */
  DIGIKEY_SITE?: string;
  DIGIKEY_LANGUAGE?: string;
  DIGIKEY_CURRENCY?: string;
  DIGIKEY_PER_DAY?: string;
  DIGIKEY_PER_MINUTE?: string;
  MOUSER_PER_DAY?: string;
  MOUSER_PER_MINUTE?: string;
  LOOKUPS_PER_USER?: string;
  /** Searches a day each user may send with keys of their own. */
  OWN_PER_USER?: string;
  CACHE_HOURS?: string;
}

/** The Durable Object's methods (PartsStoreLogic's), called over RPC. */
export interface PartsStoreApi {
  take(day: string, who: string, kind: string, limit: number): Taken | Promise<Taken>;
  left(day: string, who: string, kind: string, limit: number): number | Promise<number>;
  takeMinute(kind: string, minute: number, limit: number): boolean | Promise<boolean>;
  answer(key: string, since: number): { at: number; body: unknown } | null | Promise<{ at: number; body: unknown } | null>;
  keep(key: string, at: number, body: unknown): void | Promise<void>;
  token(id: string, now: number): string | null | Promise<string | null>;
  setToken(id: string, value: string, until: number): void | Promise<void>;
  prune(beforeDay: string, beforeAt: number, beforeMinute: number): void | Promise<void>;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const reply = (body: object, status = 200, more: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...more } });

const DIGIKEY = 'https://api.digikey.com';
const MOUSER = 'https://api.mouser.com/api/v1';
const ECB = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
/** Hours the day's exchange rates are given again without reading them anew (they change once a working day). */
const RATES_HOURS = 6;
/** Parts asked for in one search. */
const RECORDS = 20;
const int = (v: string | undefined, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && v !== undefined && v !== '' ? n : d; };

export const limits = (env: PartsEnv) => ({
  user: int(env.LOOKUPS_PER_USER, 100),
  own: int(env.OWN_PER_USER, 2000),
  day: { digikey: int(env.DIGIKEY_PER_DAY, 950), mouser: int(env.MOUSER_PER_DAY, 950) } as Record<SupplierId, number>,
  minute: { digikey: int(env.DIGIKEY_PER_MINUTE, 100), mouser: int(env.MOUSER_PER_MINUTE, 28) } as Record<SupplierId, number>,
  cacheMs: int(env.CACHE_HOURS, 24) * 3_600_000,
});
const ready = (env: PartsEnv, s: SupplierId) => (s === 'digikey' ? !!(env.DIGIKEY_CLIENT_ID && env.DIGIKEY_CLIENT_SECRET) : !!env.MOUSER_KEY);
/**
 * What Digi-Key is asked for: the currency named and a site of its that has it; for one it does not
 * price in, dollars (which the app then converts); for a search that names none, the service's own.
 */
function digikeyLocale(env: PartsEnv, currency: string): { site: string; currency: string } {
  const own = { site: (env.DIGIKEY_SITE || 'UK').toUpperCase(), currency: (env.DIGIKEY_CURRENCY || 'GBP').toUpperCase() };
  if (!currency || currency === own.currency) return own;
  return Object.hasOwn(DIGIKEY_SITES, currency) ? { site: DIGIKEY_SITES[currency]!, currency } : { site: 'US', currency: 'USD' };
}

async function clientOf(req: Request, env: PartsEnv): Promise<string> {
  // (an IPv6 address by its /64: one subscriber, however many addresses they use)
  const ip = limitKey(req.headers.get('CF-Connecting-IP') ?? 'unknown');
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.SALT ?? ''}|${ip}`)));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** What a search may be: a part number or a few words, nothing else. */
const QUERY = /^[\p{L}\p{N} .,+\-_/#%()µΩ±°]{1,80}$/u;

export async function handle(req: Request, env: PartsEnv, store: PartsStoreApi, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  const day = new Date(now).toISOString().slice(0, 10);
  const lim = limits(env);
  const client = await clientOf(req, env);

  if (req.method === 'GET' && path.endsWith('/config')) {
    return reply({
      sources: SHARED.map((id) => ({ id, name: SUPPLIER_NAMES[id], ready: ready(env, id) })),
      left: await store.left(day, client, 'lookups', lim.user), perDay: lim.user, cacheHours: lim.cacheMs / 3_600_000,
    });
  }
  if (req.method === 'GET' && path.endsWith('/rates')) {
    const rates = await dayRates(store, fetchFn, now);
    return rates ? reply(rates, 200, { 'Cache-Control': 'public, max-age=3600' }) : reply({ error: 'No exchange rates just now' }, 503);
  }
  if (req.method !== 'POST' || !path.endsWith('/search')) return reply({ error: 'Not here' }, 404);
  // (a search is a few words: read no further than that, whatever its Content-Length says or leaves unsaid)
  const read = await jsonUpTo<{ source?: string; q?: string; exact?: boolean; currency?: string; keys?: unknown; token?: unknown; spn?: unknown }>(req, 8192);
  if (read === 'long' || read === 'bad' || !read || typeof read !== 'object') return reply({ error: 'Not a search' }, read === 'long' ? 413 : 400);
  const body = read;
  const source = body.source as SupplierId;
  if (typeof source !== 'string' || !Object.hasOwn(SUPPLIER_NAMES, source)) return reply({ error: 'Not a distributor the service searches' }, 400);
  const name = SUPPLIER_NAMES[source], own = body.keys !== undefined;
  if (!own && !SHARED.includes(source)) return reply({ error: `${name} is searched with a key of your own: Preferences › Data Management › Suppliers` }, 400);
  if (!own && !ready(env, source)) return reply({ error: `${name} searches aren't set up on the Konium service yet` }, 503);
  const q = String(body.q ?? '').trim().replace(/\s+/g, ' ');
  if (!QUERY.test(q)) return reply({ error: 'Search for a part number or a few words (up to 80 characters)' }, 400);
  const exact = !!body.exact;
  const currency = String(body.currency ?? '').toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) return reply({ error: 'Not a currency' }, 400);
  const locale = digikeyLocale(env, currency);
  if (own) return ownSearch(body, source, q, exact, currency, locale, store, fetchFn, now, day, client, lim.own);

  const key = `${source}|${exact ? 'n' : 'k'}|${source === 'digikey' ? locale.currency : ''}|${q.toLowerCase()}`;
  const kept = await store.answer(key, now - lim.cacheMs);
  if (kept) return reply({ parts: kept.body, at: kept.at, cached: true, left: await store.left(day, client, 'lookups', lim.user) });

  const mine = await store.take(day, client, 'lookups', lim.user);
  if (!mine.ok) return reply({ error: `That's today's ${lim.user} new searches from here: searches already made today still answer, and the count starts again tomorrow (UTC)` }, 429);
  if (!(await store.takeMinute(source, Math.floor(now / 60_000), lim.minute[source]))) return reply({ error: `${name} is busy with Konium's searches: try again in a minute`, left: mine.left }, 429);
  if (!(await store.take(day, 'service', source, lim.day[source])).ok) return reply({ error: `Konium's ${name} searches for today are used up: try again tomorrow (UTC)`, left: mine.left }, 429);

  let parts: SupplierPart[];
  try {
    parts = source === 'digikey' ? await searchDigikey(env, store, fetchFn, q, exact, now, locale) : await searchMouser(env, fetchFn, q, exact);
  } catch (e) {
    return reply({ error: `${name}: ${(e as Error).message}`, left: mine.left }, 502);
  }
  await store.keep(key, now, parts);
  await store.prune(new Date(now - 2 * 86_400_000).toISOString().slice(0, 10), now - 2 * lim.cacheMs, Math.floor(now / 60_000) - 5);
  return reply({ parts, at: now, left: mine.left });
}

/* ─── Exchange rates ─── */

/** The European Central Bank's reference rates: those read in the last hours, else read now, else the last there are. */
async function dayRates(store: PartsStoreApi, fetchFn: typeof fetch, now: number): Promise<object | null> {
  const kept = await store.answer('rates', 0), last = kept ? checkedRates(kept.body) : null;
  if (last && now - kept!.at < RATES_HOURS * 3_600_000) return last;
  // (the file asked for no more than twice a minute, however many ask here while it cannot be read)
  if (!(await store.takeMinute('rates', Math.floor(now / 60_000), 2))) return last;
  try {
    const res = await fetchFn(ECB, { headers: { Accept: 'application/xml, text/xml' } });
    const read = res.ok ? readEcbRates((await res.text()).slice(0, 65_536)) : null;
    if (read) { await store.keep('rates', now, read); return read; }
  } catch { /* the last there are */ }
  return last;
}

/* ─── With the user's own key ─── */

async function ownSearch(body: { keys?: unknown; token?: unknown; spn?: unknown }, source: SupplierId, q: string, exact: boolean, currency: string, locale: { site: string; currency: string },
  store: PartsStoreApi, fetchFn: typeof fetch, now: number, day: string, client: string, limit: number): Promise<Response> {
  const name = SUPPLIER_NAMES[source], keys = checkedKeys(source, body.keys), spn = String(body.spn ?? '').trim();
  if (!keys) return reply({ error: `Your ${name} key is not complete: Preferences › Data Management › Suppliers` }, 400);
  if (!/^[\x20-\x7e]{0,80}$/.test(spn)) return reply({ error: 'Not a part number' }, 400);
  const token = typeof body.token === 'string' && /^[\x21-\x7e]{1,4096}$/.test(body.token) ? body.token : undefined;
  const mine = await store.take(day, client, 'own', limit);
  if (!mine.ok) return reply({ error: `That's today's ${limit} searches with keys of your own from here: the count starts again tomorrow (UTC)` }, 429);
  try {
    const a = source === 'digikey' ? await digikeyOwn(keys, token, fetchFn, q, exact, locale, now) : await searchOwn({ source, keys, token, q, exact, spn, currency, now }, fetchFn);
    return reply({ parts: a.parts, at: now, left: mine.left, ...(a.token ? { token: a.token } : {}) });
  } catch (e) {
    // (words of this service's own, or the supplier's about the search: an address with the key in it is never among them)
    const why = e instanceof SupplierError || /^Mouser: /.test((e as Error).message) ? (e as Error).message.replace(/^Mouser: /, '') : 'it could not be reached';
    return reply({ error: `${name}: ${why}`, left: mine.left }, 502);
  }
}

async function digikeyOwn(keys: Record<string, string>, had: string | undefined, fetchFn: typeof fetch, q: string, exact: boolean, locale: { site: string; currency: string }, now: number): Promise<OwnAnswer> {
  let token: { value: string; until: number } | undefined;
  const signIn = async () => { token = await digikeySignIn(keys.id!, keys.secret!, fetchFn, now); return token.value; };
  const call = (t: string) => digikeyAsk(fetchFn, t, keys.id!, keys.account ?? '', 'en', locale, q, exact);
  let res = await call(had ?? await signIn());
  if (res.status === 401 && had) res = await call(await signIn());
  try {
    return { parts: await digikeyAnswer(res, q, exact, locale.currency), ...(token ? { token } : {}) };
  } catch (e) { throw new SupplierError(res.status === 401 || res.status === 403 ? 'the key was refused: look at it in Preferences › Data Management › Suppliers' : (e as Error).message); }
}

/* ─── Digi-Key ─── */

/** A sign-in for an app's id and secret, and until when it lasts. */
async function digikeySignIn(id: string, secret: string, fetchFn: typeof fetch, now: number): Promise<{ value: string; until: number }> {
  const res = await fetchFn(`${DIGIKEY}/v1/oauth2/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }).toString(),
  });
  if (!res.ok) throw new SupplierError(`sign-in refused (HTTP ${res.status})`);
  const t = await res.json() as { access_token?: string; expires_in?: number };
  if (!t.access_token) throw new SupplierError('sign-in gave no token');
  return { value: t.access_token, until: now + Math.max(60, Number(t.expires_in) || 600) * 1000 };
}

async function digikeyToken(env: PartsEnv, store: PartsStoreApi, fetchFn: typeof fetch, now: number, fresh = false): Promise<string> {
  const have = fresh ? null : await store.token('digikey', now + 60_000);
  if (have) return have;
  const t = await digikeySignIn(env.DIGIKEY_CLIENT_ID!, env.DIGIKEY_CLIENT_SECRET!, fetchFn, now);
  await store.setToken('digikey', t.value, t.until);
  return t.value;
}

/** A search, or a number's details (with the prices agreed with an account, when one is named). */
function digikeyAsk(fetchFn: typeof fetch, token: string, id: string, account: string, language: string, locale: { site: string; currency: string }, q: string, exact: boolean): Promise<Response> {
  const headers = {
    Authorization: `Bearer ${token}`, 'X-DIGIKEY-Client-Id': id, 'X-DIGIKEY-Locale-Site': locale.site, 'X-DIGIKEY-Locale-Language': language, 'X-DIGIKEY-Locale-Currency': locale.currency,
    'Content-Type': 'application/json', Accept: 'application/json', ...(account && exact ? { 'X-DIGIKEY-Account-ID': account } : {}),
  };
  return exact
    ? fetchFn(`${DIGIKEY}/products/v4/search/${encodeURIComponent(q)}/productdetails`, { headers })
    : fetchFn(`${DIGIKEY}/products/v4/search/keyword`, { method: 'POST', headers, body: JSON.stringify({ Keywords: q, Limit: RECORDS, Offset: 0 }) });
}

async function searchDigikey(env: PartsEnv, store: PartsStoreApi, fetchFn: typeof fetch, q: string, exact: boolean, now: number, locale: { site: string; currency: string }): Promise<SupplierPart[]> {
  const call = (token: string) => digikeyAsk(fetchFn, token, env.DIGIKEY_CLIENT_ID!, '', (env.DIGIKEY_LANGUAGE || 'en').toLowerCase(), locale, q, exact);
  let res = await call(await digikeyToken(env, store, fetchFn, now));
  if (res.status === 401) res = await call(await digikeyToken(env, store, fetchFn, now, true));
  return digikeyAnswer(res, q, exact, locale.currency);
}

async function digikeyAnswer(res: Response, q: string, exact: boolean, currency: string): Promise<SupplierPart[]> {
  if (exact && res.status === 404) return [];
  if (!res.ok) throw new Error(res.status === 429 ? 'too many searches just now' : `HTTP ${res.status}`);
  const parts = digikeyParts(await res.json(), currency);
  // A Digi-Key number asked for: that packaging only, when it is among them
  if (exact) { const one = parts.filter((p) => p.spn.toLowerCase() === q.toLowerCase()); return one.length ? one : parts; }
  return parts;
}

/* ─── Mouser ─── */

async function searchMouser(env: PartsEnv, fetchFn: typeof fetch, q: string, exact: boolean): Promise<SupplierPart[]> {
  const url = `${MOUSER}/search/${exact ? 'partnumber' : 'keyword'}?apiKey=${encodeURIComponent(env.MOUSER_KEY!)}`;
  const body = exact
    ? { SearchByPartRequest: { mouserPartNumber: q, partSearchOptions: 'Exact' } }
    : { SearchByKeywordRequest: { keyword: q, records: RECORDS, startingRecord: 0, searchOptions: '', searchWithYourSignUpLanguage: '' } };
  const res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(res.status === 429 ? 'too many searches just now' : `HTTP ${res.status}`);
  const parts = mouserParts(await res.json());
  if (exact) { const one = parts.filter((p) => p.spn.toLowerCase() === q.toLowerCase()); return one.length ? one : parts; }
  return parts;
}
