/**
 * 26.267: suppliers searched with the user's own key (Farnell, TME, Arrow, LCSC; Digi-Key and Mouser
 * too, for who wants it). Each supplier's answer is read from a stand-in made to its documentation; the
 * parts service passes the key on and keeps neither it nor the answer.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handle, type PartsEnv } from '../cloudflare/parts/src/handler';
import { PartsStoreLogic, type Sql } from '../cloudflare/parts/src/store';
import { CURRENCIES } from '../src/model/currency';
import {
  FARNELL_STORES, SHARED, SUPPLIER_KEYS, SUPPLIER_NAMES, arrowParts, checkedKeys, digikeyParts, farnellParts, farnellStoreFor, lcscParts, supplierIdOf, tmeParts, type SupplierId, type SupplierPart,
} from '../src/model/suppliers';
import { canSearch, heldToken, setSupplierKeys, supplierKeys } from '../src/platform/supplierKeys';
import { searchSupplier } from '../src/platform/supplierSearch';

function sqlite(): Sql & { dump(): string } {
  const { DatabaseSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:sqlite') as
    { DatabaseSync: new (p: string) => { prepare(q: string): { all(...b: unknown[]): Record<string, unknown>[] } } };
  const db = new DatabaseSync(':memory:');
  return { exec: (q, ...b) => { const r = db.prepare(q).all(...b); return { toArray: () => r }; }, dump: () => JSON.stringify(['counts', 'minutes', 'answers', 'tokens'].map((t) => db.prepare(`SELECT * FROM ${t}`).all())) };
}

const E14 = { premierFarnellPartNumberReturn: { numberOfResults: 1, products: [{ sku: '1360825', displayName: 'ACME - F500MA - FUSE - FAST, 500MA', productURL: 'https://de.farnell.com/acme/f500ma/dp/1360825', brandName: 'ACME', translatedManufacturerPartNumber: 'F500MA',
  translatedMinimumOrderQuality: 10, packSize: 1, unitOfMeasure: 'EACH', productStatus: 'STOCKED', releaseStatusCode: 4, stock: { level: 1234, status: 1 }, prices: [{ from: 100, to: 499, cost: 0.62 }, { from: 10, to: 99, cost: 0.78 }] },
{ sku: '99', displayName: 'Old', productStatus: 'NO_LONGER_MANUFACTURED', prices: { from: 1, to: 999999999, cost: 1.44 }, packSize: 5 }] } };
const TME_FOUND = { status: 'OK', data: { products: { elements: [{ symbol: 'NE555D', description: 'IC: timer', manufacturer: { id: 1, name: 'ACME' }, manufacturer_symbols: ['NE555DR'], minimal_amount: 5, multiples: 5, product_status: ['AVAILABLE_WHILE_STOCKS_LAST'] }] } } };
const TME_DATA = { status: 'OK', data: { elements: [{ symbol: 'NE555D', stock_quantity: 647, prices: { elements: [{ amount: 50, price: 0.984, special: false }, { amount: 5, price: 1.23, special: false }], tax: { type: 'VAT', rate: 23 }, currency: 'EUR', type: 'GROSS' } }] } };
const ARROW = { itemserviceresult: { transactionArea: [{ response: { returnCode: '0', returnMsg: '', success: true } }], data: [{ PartList: [{ itemId: 1, partNum: 'BAV99', desc: 'Diode', manufacturer: { mfrCd: 'A', mfrName: 'ACME' }, status: 'Active',
  resources: [{ type: 'cloud_part_detail', uri: 'https://www.arrow.com/en/products/bav99/acme' }], InvOrg: { webSites: [{ code: 'arrow.com', sources: [{ currency: 'USD', sourceCd: 'ACNA', displayName: 'Americas', sourceParts: [
    { sourcePartId: 'V36:1790_1', packSize: 3000, minimumOrderQuantity: 3000, containerType: 'Tape and Reel', Prices: { resaleList: [{ minQty: 3000, maxQty: 5999, price: 0.0151 }] }, Availability: [{ fohQty: 9000 }, { fohQty: 3000 }] }] }] },
  { code: 'Verical.com', sources: [{ currency: 'USD', sourceCd: 'VERICAL', displayName: 'Verical', sourceParts: [{ sourcePartId: '26296337', minimumOrderQuantity: 1, Prices: { resaleList: [{ minQty: 1, price: 0.05 }] }, Availability: [{ fohQty: 218 }], resources: [{ type: 'detail', uri: 'https://www.verical.com/x' }] }] }] }] } }] }] } };
const LCSC = { success: true, code: 200, result: { total: 1, productList: [{ productCode: 'C25804', productModel: '0603WAF1002T5E', brandNameEn: 'ACME', productIntroEn: '10k 0603', stockNumber: 5_000_000, encapStandard: '0603', minBuyNumber: 100, productPriceList: [{ startAmount: 1000, productPrice: 0.0007, currency: 'EUR' }, { startAmount: 100, productPrice: 0.0011, currency: 'EUR' }] }] } };

const KEYS: Record<SupplierId, Record<string, string>> = {
  digikey: { id: 'OWNID', secret: 'OWNSECRET', account: '777' }, mouser: { key: 'OWNMOUSER' }, farnell: { key: 'OWNFARNELL', store: 'de.farnell.com' }, tme: { token: 'OWNTME', secret: 'OWNSECRET' }, arrow: { login: 'me', key: 'OWNARROW' }, lcsc: { key: 'OWNLCSC', secret: 'OWNSECRET' },
};

describe('the suppliers and their keys (26.267)', () => {
  it('Digi-Key and Mouser need no key; every supplier says what its key is made of and where to get one', () => {
    expect(SHARED).toEqual(['digikey', 'mouser']);
    expect(Object.keys(SUPPLIER_KEYS)).toEqual(Object.keys(SUPPLIER_NAMES));
    for (const [id, k] of Object.entries(SUPPLIER_KEYS)) { expect(k.at, id).toMatch(/^https:\/\//); expect(checkedKeys(id as SupplierId, KEYS[id as SupplierId]), id).toEqual(KEYS[id as SupplierId]); }
    expect(checkedKeys('digikey', { id: 'a', secret: ' b ', extra: 'c' })).toEqual({ id: 'a', secret: 'b' });
    for (const bad of [null, 'x', {}, { key: 'a' }, { key: 'a', store: 'evil.example.com' }, { key: 'a\nb', store: 'de.farnell.com' }, { key: 5, store: 'de.farnell.com' }]) expect(checkedKeys('farnell', bad)).toBeNull();
  });

  it('each of element14\'s stores prices in a currency a BOM can be in; the store for a place', () => {
    for (const [s, x] of Object.entries(FARNELL_STORES)) { expect(s).toMatch(/^[a-z]+\.(farnell|newark|element14)\.com$/); expect(CURRENCIES[x.currency], s).toBeTruthy(); }
    expect(farnellStoreFor('Europe/Sofia', 'EUR')).toBe('bg.farnell.com');
    expect(farnellStoreFor('Europe/London', 'GBP')).toBe('uk.farnell.com');
    expect(farnellStoreFor('America/New_York', 'USD')).toBe('www.newark.com');
    expect(farnellStoreFor('Europe/Belgrade', 'EUR')).toBe('de.farnell.com');
    expect(farnellStoreFor('UTC', 'BRL')).toBe('uk.farnell.com');
  });

  it('a supplier\'s name in a part choice is known again', () => {
    for (const [n, id] of [['Farnell', 'farnell'], ['Newark', 'farnell'], ['element14', 'farnell'], ['TME', 'tme'], ['Arrow', 'arrow'], ['Arrow Electronics', 'arrow'], ['LCSC', null], ['RS', null]] as const) expect(supplierIdOf(n), n).toBe(id);
  });
});

describe('each supplier\'s answer as parts (26.267)', () => {
  it('element14: the store\'s currency, breaks in order, stock, what is no longer made', () => {
    const [a, b] = farnellParts(E14, 'de.farnell.com');
    expect(a).toEqual({ supplier: 'Farnell', spn: '1360825', mpn: 'F500MA', manufacturer: 'ACME', description: 'FUSE - FAST, 500MA', stock: 1234, prices: [{ qty: 10, price: 0.78 }, { qty: 100, price: 0.62 }], currency: 'EUR', lifecycle: '',
      url: 'https://de.farnell.com/acme/f500ma/dp/1360825', packaging: '', moq: 10 });
    expect(b).toMatchObject({ lifecycle: 'Obsolete', packaging: 'Pack of 5', prices: [{ qty: 1, price: 1.44 }], url: 'https://de.farnell.com/99' });
    expect(farnellParts(E14, 'www.newark.com')[0]).toMatchObject({ supplier: 'Newark', currency: 'USD' });
    expect(farnellParts({ keywordSearchReturn: { numberOfResults: 0, products: [] } }, 'uk.farnell.com')).toEqual([]);
    expect(farnellParts(null, 'uk.farnell.com')).toEqual([]);
  });

  it('TME: products and prices joined, tax taken off', () => {
    expect(tmeParts(TME_FOUND, TME_DATA)).toEqual([{ supplier: 'TME', spn: 'NE555D', mpn: 'NE555DR', manufacturer: 'ACME', description: 'IC: timer', stock: 647, prices: [{ qty: 5, price: 1 }, { qty: 50, price: 0.8 }], currency: 'EUR', lifecycle: 'While stocks last',
      url: 'https://www.tme.eu/en/details/ne555d/', packaging: '', moq: 5 }]);
    expect(tmeParts({ data: { elements: TME_FOUND.data.products.elements } }, null)[0]).toMatchObject({ spn: 'NE555D', prices: [], stock: undefined });
  });

  it('Arrow: a part for each line of stock, Verical\'s too; a refusal is thrown', () => {
    const p = arrowParts(ARROW);
    expect(p.map((x) => [x.spn, x.packaging, x.stock, x.moq, x.currency])).toEqual([['V36:1790_1', 'Americas, Tape and Reel', 12000, 3000, 'USD'], ['26296337', 'Verical', 218, 1, 'USD']]);
    expect(p.map((x) => x.url)).toEqual(['https://www.arrow.com/en/products/bav99/acme', 'https://www.verical.com/x']);
    const say = (m: string) => ({ itemserviceresult: { transactionArea: [{ response: { success: false, returnMsg: m } }], data: [] } });
    expect(() => arrowParts(say('Invalid login or apikey'))).toThrow(/Invalid login/);
    expect(arrowParts(say('No results found'))).toEqual([]);
  });

  it('LCSC: read under the names in use; nothing found; a form not known is said, not taken for nothing', () => {
    expect(lcscParts(LCSC)).toEqual([{ supplier: 'LCSC', spn: 'C25804', mpn: '0603WAF1002T5E', manufacturer: 'ACME', description: '10k 0603', stock: 5_000_000, prices: [{ qty: 100, price: 0.0011 }, { qty: 1000, price: 0.0007 }], currency: 'EUR', lifecycle: '',
      url: 'https://www.lcsc.com/product-detail/C25804.html', packaging: '0603', moq: 100 }]);
    const other = { success: true, code: 200, result: { number: 'C7063', mpn: 'X1', manufacturer: { id: 1, name: 'ACME' }, quantity: 12, prices: [{ min_qty: 1, max_qty: 9, currency: 'USD', price: 0.05 }] } };
    expect(lcscParts(other)[0]).toMatchObject({ spn: 'C7063', mpn: 'X1', manufacturer: 'ACME', stock: 12, prices: [{ qty: 1, price: 0.05 }], currency: 'USD' });
    expect(lcscParts({ success: false, code: 429, message: 'Not Found This Product' })).toEqual([]);
    expect(() => lcscParts({ success: false, code: 430, message: 'Appsecret failed verification' })).toThrow(/Appsecret/);
    expect(() => lcscParts({ success: true, code: 200, result: { products: [{ something: 'else' }] } })).toThrow(/does not read yet/);
  });

  it('Digi-Key: the prices agreed with an account before the list ones', () => {
    const v = { DigiKeyProductNumber: 'M-ND', StandardPricing: [{ BreakQuantity: 1, UnitPrice: 2 }] };
    expect(digikeyParts({ Product: { ProductVariations: [{ ...v, MyPricing: [{ BreakQuantity: 1, UnitPrice: 1.5 }] }] } }, 'EUR')[0]!.prices).toEqual([{ qty: 1, price: 1.5 }]);
    expect(digikeyParts({ Product: { ProductVariations: [{ ...v, MyPricing: [] }] } }, 'EUR')[0]!.prices).toEqual([{ qty: 1, price: 2 }]);
  });
});

describe('the parts service with a user\'s own key (26.267)', () => {
  const env: PartsEnv = { SALT: 's', OWN_PER_USER: '40' };
  type Call = { url: URL; init: RequestInit; h: Record<string, string> };
  const world = (over: (u: URL, n: number) => Response | undefined = () => undefined) => {
    const calls: Call[] = [];
    const f = (async (url: string, init: RequestInit = {}) => {
      const u = new URL(url); calls.push({ url: u, init, h: (init.headers ?? {}) as Record<string, string> });
      const o = over(u, calls.length); if (o) return o;
      const json = (x: unknown) => new Response(JSON.stringify(x));
      switch (u.host) {
        case 'api.element14.com': return json(E14);
        case 'api.tme.eu': return json(u.pathname === '/auth/token' ? { access_token: 'TMESIGNIN', token_type: 'Bearer', expires_in: 300 } : u.pathname === '/products/data' ? TME_DATA : u.pathname === '/products' ? { data: { elements: TME_FOUND.data.products.elements } } : TME_FOUND);
        case 'api.arrow.com': return json(ARROW);
        case 'ips.lcsc.com': return json(LCSC);
        case 'api.mouser.com': return json({ Errors: [], SearchResults: { Parts: [{ MouserPartNumber: '1-M', PriceBreaks: [{ Quantity: 1, Price: '0,08 €', Currency: 'EUR' }] }] } });
        case 'api.digikey.com': return json(u.pathname.endsWith('/token') ? { access_token: 'DKSIGNIN', expires_in: 600 } : { SearchLocaleUsed: { Currency: 'EUR' }, Product: { ProductVariations: [{ DigiKeyProductNumber: 'M-ND', MyPricing: [{ BreakQuantity: 1, UnitPrice: 1.5 }] }] } });
      }
      return new Response('', { status: 500 });
    }) as typeof fetch;
    return { calls, f };
  };
  const ask = async (body: object, f: typeof fetch, store = new PartsStoreLogic(sqlite()), now = 1_800_000_000_000) => {
    const r = await handle(new Request('https://konium.app/api/parts/search', { method: 'POST', body: JSON.stringify(body), headers: { 'CF-Connecting-IP': '1.2.3.4' } }), env, store, f, now);
    return { status: r.status, body: await r.json() as { parts?: SupplierPart[]; error?: string; token?: { value: string; until: number } } };
  };

  it('each supplier is asked at its own address with the key given', async () => {
    const got: Record<string, string> = {};
    for (const id of Object.keys(KEYS) as SupplierId[]) {
      const w = world(), r = await ask({ source: id, q: 'NE555', keys: KEYS[id], currency: 'EUR' }, w.f);
      expect(r.status, `${id}: ${r.body.error}`).toBe(200);
      expect(r.body.parts!.length, id).toBeGreaterThan(0);
      got[id] = w.calls.map((c) => `${c.url.host}${c.url.pathname}`).join(' ');
    }
    expect(got).toEqual({
      digikey: 'api.digikey.com/v1/oauth2/token api.digikey.com/products/v4/search/keyword', mouser: 'api.mouser.com/api/v1/search/keyword', farnell: 'api.element14.com/catalog/products',
      tme: 'api.tme.eu/auth/token api.tme.eu/products/search api.tme.eu/products/data', arrow: 'api.arrow.com/itemservice/v4/en/search/token', lcsc: 'ips.lcsc.com/rest/wmsc2agent/search/product',
    });
  });

  it('neither the key nor a sign-in nor the answer is kept, and the same search is asked again', async () => {
    const db = sqlite(), store = new PartsStoreLogic(db);
    for (const id of Object.keys(KEYS) as SupplierId[]) {
      const w = world();
      await ask({ source: id, q: 'NE555', keys: KEYS[id] }, w.f, store);
      const n = w.calls.length;
      await ask({ source: id, q: 'NE555', keys: KEYS[id] }, w.f, store);
      expect(w.calls.length, id).toBe(2 * n);
    }
    const kept = db.dump();
    expect(kept).not.toMatch(/OWN|SIGNIN|NE555|ACME|1360825|C25804/);
  });

  it('element14 by its number and store; TME signed in once for as long as the app gives the sign-in back; Arrow by the maker\'s number and the line of stock', async () => {
    const e = world(); await ask({ source: 'farnell', q: '1360825', exact: true, keys: KEYS.farnell }, e.f);
    expect(e.calls[0]!.url.searchParams.get('term')).toBe('id:1360825');
    expect(e.calls[0]!.url.searchParams.get('storeInfo.id')).toBe('de.farnell.com');
    expect(e.calls[0]!.url.searchParams.get('callInfo.apiKey')).toBe('OWNFARNELL');
    const t = world(), first = await ask({ source: 'tme', q: 'NE555', keys: KEYS.tme, currency: 'EUR' }, t.f);
    expect(t.calls[0]!.h.Authorization).toBe(`Basic ${btoa('OWNTME:OWNSECRET')}`);
    expect(t.calls[2]!.url.searchParams.getAll('symbols[]')).toEqual(['NE555D']);
    expect(t.calls[2]!.url.searchParams.get('currency')).toBe('EUR');
    expect(first.body.token).toEqual({ value: 'TMESIGNIN', until: 1_800_000_000_000 + 270_000 });
    const again = world(), r = await ask({ source: 'tme', q: 'NE555D', exact: true, keys: KEYS.tme, token: 'TMESIGNIN' }, again.f);
    expect(again.calls.map((c) => c.url.pathname)).toEqual(['/products', '/products/data']);
    expect(r.body.token).toBeUndefined();
    const a = world(), one = await ask({ source: 'arrow', q: 'BAV99', spn: '26296337', exact: true, keys: KEYS.arrow }, a.f);
    expect(a.calls[0]!.url.searchParams.get('search_token')).toBe('BAV99');
    expect(one.body.parts!.map((p) => p.spn)).toEqual(['26296337']);
  });

  it('a sign-in run out is made again; a currency TME does not price in is left to the account', async () => {
    const t = world((u, n) => (n === 1 && u.pathname === '/products/search' ? new Response('{}', { status: 401 }) : undefined));
    const r = await ask({ source: 'tme', q: 'NE555', keys: KEYS.tme, token: 'OLD' }, t.f);
    expect(r.body.parts).toHaveLength(1);
    expect(r.body.token!.value).toBe('TMESIGNIN');
    const c = world((u) => (u.pathname === '/products/data' && u.searchParams.get('currency') === 'THB' ? new Response('{}', { status: 400 }) : undefined));
    expect((await ask({ source: 'tme', q: 'NE555', keys: KEYS.tme, currency: 'THB' }, c.f)).body.parts![0]!.currency).toBe('EUR');
  });

  it('LCSC: signed with the time, the currency only when it has it', async () => {
    const l = world(); await ask({ source: 'lcsc', q: 'c25804', exact: true, keys: KEYS.lcsc, currency: 'GBP' }, l.f);
    const u = l.calls[0]!.url, q = u.searchParams;
    expect(u.pathname).toBe('/rest/wmsc2agent/product/info/C25804');
    expect(q.get('nonce')).toMatch(/^[a-z2-7]{16}$/);
    expect(q.get('timestamp')).toBe('1800000000');
    const want = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`key=OWNLCSC&nonce=${q.get('nonce')}&secret=OWNSECRET&timestamp=1800000000`));
    expect(q.get('signature')).toBe([...new Uint8Array(want)].map((b) => b.toString(16).padStart(2, '0')).join(''));
    expect(q.has('currency')).toBe(false);
    expect(u.search).not.toContain('OWNSECRET');
    const e = world(); await ask({ source: 'lcsc', q: '10k 0603', keys: KEYS.lcsc, currency: 'EUR' }, e.f);
    expect(e.calls[0]!.url.searchParams.get('currency')).toBe('EUR');
  });

  it('Digi-Key with an account number: named when a part is asked for, for its own prices', async () => {
    const d = world(), r = await ask({ source: 'digikey', q: 'M-ND', exact: true, keys: KEYS.digikey, currency: 'EUR' }, d.f);
    expect(d.calls[1]!.h).toMatchObject({ 'X-DIGIKEY-Client-Id': 'OWNID', 'X-DIGIKEY-Account-ID': '777', 'X-DIGIKEY-Locale-Site': 'DE', Authorization: 'Bearer DKSIGNIN' });
    expect(r.body.parts![0]!.prices).toEqual([{ qty: 1, price: 1.5 }]);
  });

  it('what goes wrong is said without the key; a key not whole, or none, is told where to give it; the day\'s limit', async () => {
    const no = await ask({ source: 'farnell', q: 'x', keys: KEYS.farnell }, world(() => new Response('', { status: 403 })).f);
    expect(no).toMatchObject({ status: 502, body: { error: 'Farnell: the key was refused: look at it in Preferences › Data Management › Suppliers' } });
    const lost = await ask({ source: 'arrow', q: 'x', keys: KEYS.arrow }, (async (u: string) => { throw new Error(`could not connect to ${u}`); }) as unknown as typeof fetch);
    expect(lost.body.error).toBe('Arrow: it could not be reached');
    expect((await ask({ source: 'lcsc', q: 'x', keys: { key: 'a' } }, world().f)).body.error).toMatch(/not complete: Preferences › Data Management › Suppliers/);
    expect(await ask({ source: 'tme', q: 'x' }, world().f)).toMatchObject({ status: 400, body: { error: 'TME is searched with a key of your own: Preferences › Data Management › Suppliers' } });
    for (const source of ['constructor', 'rs', 5, null]) expect((await ask({ source, q: 'x', keys: {} }, world().f)).status).toBe(400);
    const store = new PartsStoreLogic(sqlite()), w = world();
    let last = 0; for (let i = 0; i < 41; i++) last = (await ask({ source: 'arrow', q: 'x', keys: KEYS.arrow }, w.f, store)).status;
    expect([last, w.calls.length]).toEqual([429, 40]);
  });

  it('the service still says it searches Digi-Key and Mouser only', async () => {
    const r = await handle(new Request('https://konium.app/api/parts/config'), env, new PartsStoreLogic(sqlite()), world().f);
    expect((await r.json() as { sources: { id: string }[] }).sources.map((s) => s.id)).toEqual(['digikey', 'mouser']);
  });
});

describe('the user\'s keys in the app (26.267)', () => {
  const kept = new Map<string, string>(), was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  beforeEach(() => { kept.clear(); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } } }); });
  afterEach(() => { for (const id of Object.keys(KEYS) as SupplierId[]) setSupplierKeys(id, null); if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete (globalThis as { localStorage?: unknown }).localStorage; });

  it('kept on their own, whole or not at all; forgotten', () => {
    expect(canSearch('digikey')).toBe(true); expect(canSearch('farnell')).toBe(false);
    expect(setSupplierKeys('farnell', { key: 'a' })).toBe(false);
    expect(setSupplierKeys('farnell', KEYS.farnell)).toBe(true);
    expect(canSearch('farnell')).toBe(true);
    expect([...kept.keys()]).toEqual(['konium.supplierKeys']);
    setSupplierKeys('farnell', null);
    expect(supplierKeys('farnell')).toBeNull();
    expect(kept.size).toBe(0);
  });

  it('sent only for their supplier, with a sign-in while it lasts', async () => {
    const sent: Record<string, unknown>[] = [];
    const f = (async (_: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ parts: [], at: 0, left: 9, token: { value: 'T1', until: Date.now() + 60_000 } })); }) as unknown as typeof fetch;
    setSupplierKeys('tme', KEYS.tme);
    expect((await searchSupplier('tme', 'a', { currency: 'EUR' }, f)).left).toBeUndefined();
    await searchSupplier('tme', 'b', {}, f);
    await searchSupplier('mouser', 'c', {}, f);
    expect(sent).toEqual([{ source: 'tme', q: 'a', exact: false, currency: 'EUR', keys: KEYS.tme }, { source: 'tme', q: 'b', exact: false, keys: KEYS.tme, token: 'T1' }, { source: 'mouser', q: 'c', exact: false }]);
    setSupplierKeys('tme', { ...KEYS.tme, token: 'OTHER' });
    expect(heldToken('tme')).toBeUndefined();
  });
});
