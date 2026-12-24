/**
 * Searches with a user's own key for a supplier (26.267): the key comes with the search, is used for
 * it and is forgotten; neither it nor the answer is kept or logged. The suppliers' own terms ask for
 * that (element14 and Arrow let nothing of theirs be kept), and it is why these searches go through
 * here at all: the suppliers' services answer no web page straight.
 */
import {
  arrowParts, farnellParts, lcscParts, mouserParts, tmeParts, type SupplierId, type SupplierPart,
} from '../../../src/model/suppliers';

export interface OwnSearch {
  source: SupplierId;
  /** The parts of the key (SUPPLIER_KEYS), checked. */
  keys: Record<string, string>;
  /** A sign-in the app was given for these keys and still has. */
  token?: string;
  q: string;
  /** q is the supplier's own number (Arrow's: q the maker's, `spn` the line of stock). */
  exact: boolean;
  spn: string;
  currency: string;
  now: number;
}
/** A sign-in to use again until then, for the app to keep (nothing is kept here). */
export interface Token { value: string; until: number }
export interface OwnAnswer { parts: SupplierPart[]; token?: Token }

/** What went wrong, in words that hold nothing of the key. */
export class SupplierError extends Error {}
const refused = (status: number) => new SupplierError(status === 401 || status === 403 ? 'the key was refused: look at it in Preferences › Data Management › Suppliers' : status === 429 ? 'too many searches with this key just now' : `HTTP ${status}`);
const JSON_ONLY = { Accept: 'application/json' };
/** Parts asked for in one search. */
const RECORDS = 20;

async function answerOf(res: Response): Promise<unknown> {
  if (!res.ok) throw refused(res.status);
  try { return await res.json(); } catch { throw new SupplierError('its answer could not be read'); }
}
const only = (parts: SupplierPart[], spn: string) => { const one = parts.filter((p) => p.spn.toLowerCase() === spn.toLowerCase()); return one.length ? one : parts; };
const basic = (user: string, pass: string) => `Basic ${btoa(`${user}:${pass}`)}`;

export async function searchOwn(s: OwnSearch, fetchFn: typeof fetch): Promise<OwnAnswer> {
  switch (s.source) {
    case 'mouser': {
      const body = s.exact ? { SearchByPartRequest: { mouserPartNumber: s.q, partSearchOptions: 'Exact' } }
        : { SearchByKeywordRequest: { keyword: s.q, records: RECORDS, startingRecord: 0, searchOptions: '', searchWithYourSignUpLanguage: '' } };
      const res = await fetchFn(`https://api.mouser.com/api/v1/search/${s.exact ? 'partnumber' : 'keyword'}?apiKey=${encodeURIComponent(s.keys.key!)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...JSON_ONLY }, body: JSON.stringify(body) });
      const parts = mouserParts(await answerOf(res));
      return { parts: s.exact ? only(parts, s.q) : parts };
    }
    case 'farnell': return { parts: await farnell(s, fetchFn) };
    case 'tme': return tme(s, fetchFn);
    case 'arrow': return { parts: await arrow(s, fetchFn) };
    case 'lcsc': return { parts: await lcsc(s, fetchFn) };
    default: throw new SupplierError('not searched with a key of your own');
  }
}

/* ─── element14 (Farnell, Newark): GET /catalog/products ─── */

async function farnell(s: OwnSearch, fetchFn: typeof fetch): Promise<SupplierPart[]> {
  const u = new URLSearchParams({
    term: `${s.exact ? 'id' : 'any'}:${s.q}`, 'storeInfo.id': s.keys.store!, 'resultsSettings.offset': '0', 'resultsSettings.numberOfResults': String(RECORDS),
    'resultsSettings.responseGroup': 'large', 'callInfo.responseDataFormat': 'JSON', 'callInfo.omitXmlSchema': 'false', 'callInfo.apiKey': s.keys.key!,
  });
  const res = await fetchFn(`https://api.element14.com/catalog/products?${u}`, { headers: JSON_ONLY });
  // (a number it does not have is refused as "SKUs not valid", with an error's status)
  if (s.exact && (res.status === 400 || res.status === 404 || res.status === 500)) return [];
  const parts = farnellParts(await answerOf(res), s.keys.store!);
  return s.exact ? only(parts, s.q) : parts;
}

/* ─── TME v2: a sign-in, the products, their prices and stock ─── */

async function tme(s: OwnSearch, fetchFn: typeof fetch): Promise<OwnAnswer> {
  let token = s.token, fresh: Token | undefined;
  const signIn = async () => {
    const res = await fetchFn('https://api.tme.eu/auth/token', { method: 'POST', headers: { Authorization: basic(s.keys.token!, s.keys.secret!), 'Content-Type': 'application/x-www-form-urlencoded', ...JSON_ONLY }, body: 'grant_type=client_credentials' });
    const t = await answerOf(res) as { access_token?: string; expires_in?: number };
    if (!t.access_token) throw new SupplierError('the sign-in gave no token');
    token = t.access_token;
    fresh = { value: token, until: s.now + Math.max(30, (Number(t.expires_in) || 300) - 30) * 1000 };
  };
  const get = async (path: string, q: URLSearchParams): Promise<Response> => {
    if (!token) await signIn();
    const ask = () => fetchFn(`https://api.tme.eu${path}?${q}`, { headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'en', ...JSON_ONLY } });
    const res = await ask();
    // (the sign-in run out before its time: once more with a new one)
    if (res.status !== 401 || fresh) return res;
    await signIn();
    return ask();
  };
  const q = new URLSearchParams();
  if (s.exact) q.append('symbols[]', s.q); else { q.append('scope[]', 'products'); q.append('phrase', s.q.slice(0, 40)); q.append('limit', String(RECORDS)); }
  const first = await get(s.exact ? '/products' : '/products/search', q);
  if (s.exact && first.status === 400) return { parts: [], ...(fresh ? { token: fresh } : {}) };
  const products = await answerOf(first);
  const symbols = tmeParts(products, null).map((p) => p.spn).slice(0, 50);
  if (!symbols.length) return { parts: [], ...(fresh ? { token: fresh } : {}) };
  const more = (currency: string) => { const d = new URLSearchParams(); for (const x of ['prices', 'stock']) d.append('scope[]', x); for (const x of symbols) d.append('symbols[]', x); if (currency) d.append('currency', currency); return get('/products/data', d); };
  let data = await more(s.currency);
  // A currency it does not price in: the account's own
  if (s.currency && (data.status === 400 || data.status === 406)) data = await more('');
  return { parts: tmeParts(products, await answerOf(data)), ...(fresh ? { token: fresh } : {}) };
}

/* ─── Arrow: item service v4 ─── */

async function arrow(s: OwnSearch, fetchFn: typeof fetch): Promise<SupplierPart[]> {
  const u = new URLSearchParams({ login: s.keys.login!, apikey: s.keys.key!, search_token: s.q, rows: String(RECORDS), fmt: 'json' });
  const body = await answerOf(await fetchFn(`https://api.arrow.com/itemservice/v4/en/search/token?${u}`, { headers: JSON_ONLY }));
  let parts: SupplierPart[];
  try { parts = arrowParts(body); } catch (e) { throw new SupplierError((e as Error).message.slice(0, 200)); }
  return s.exact ? parts.filter((p) => p.spn === s.spn) : parts;
}

/* ─── LCSC: each request signed (SHA-1 of the key, a nonce, the secret and the time) ─── */

const LCSC_CURRENCIES = ['USD', 'CNY', 'EUR', 'HKD'];
async function lcsc(s: OwnSearch, fetchFn: typeof fetch): Promise<SupplierPart[]> {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b % 32]).join(''), timestamp = String(Math.floor(s.now / 1000));
  const signed = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`key=${s.keys.key}&nonce=${nonce}&secret=${s.keys.secret}&timestamp=${timestamp}`)));
  const u = new URLSearchParams({ key: s.keys.key!, nonce, timestamp, signature: [...signed].map((b) => b.toString(16).padStart(2, '0')).join('') });
  if (LCSC_CURRENCIES.includes(s.currency)) u.set('currency', s.currency);
  if (!s.exact) { u.set('keyword', s.q); u.set('match_type', 'fuzzy'); u.set('current_page', '1'); u.set('page_size', '30'); }
  const body = await answerOf(await fetchFn(`https://ips.lcsc.com/rest/wmsc2agent/${s.exact ? `product/info/${encodeURIComponent(s.q.toUpperCase())}` : 'search/product'}?${u}`, { headers: JSON_ONLY }));
  let parts: SupplierPart[];
  try { parts = lcscParts(body); } catch (e) { throw new SupplierError((e as Error).message.slice(0, 200)); }
  return s.exact ? parts.filter((p) => p.spn === s.q.toUpperCase()) : parts;
}
