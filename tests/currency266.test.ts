/**
 * 26.266: part prices in the currency a BOM document is in. Digi-Key asked for its own prices in it
 * (cloudflare/parts), the rest converted at the European Central Bank's reference rates, one total.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { handle, type PartsEnv } from '../cloudflare/parts/src/handler';
import { PartsStoreLogic, type Sql } from '../cloudflare/parts/src/store';
import { CURRENCIES, DIGIKEY_SITES, checkedRates, convert, currencyOfZone, moneyText, readEcbRates, type PricesIn } from '../src/model/currency';
import { digikeyParts } from '../src/model/suppliers';
import { bomTotals, lineCells, lineCost, sortLines, supplierChoiceBag, type BomLine } from '../src/model/activeBom';
import { newBomDoc, readBomDoc, writeBomDoc } from '../src/formats/altium/bomdoc';
import { defaultBomSetup } from '../src/model/bom';
import { ensureRates, ratesNow, setRates } from '../src/platform/rates';
import { searchSupplier } from '../src/platform/supplierSearch';
import { bomPrices, ownCurrency, shownPrice } from '../src/app/prices';
import { settings } from '../src/core/settings';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import { GUIDE_CHAPTERS } from '../src/help/guide';

function sqlite(): Sql {
  const { DatabaseSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:sqlite') as
    { DatabaseSync: new (p: string) => { prepare(q: string): { all(...b: unknown[]): Record<string, unknown>[] } } };
  const db = new DatabaseSync(':memory:');
  return { exec: (q, ...b) => { const rows = db.prepare(q).all(...b); return { toArray: () => rows }; } };
}

// The bank's file as it is written, with rates of this test's own
const XML = `<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
<gesmes:subject>Reference rates</gesmes:subject><Cube><Cube time='2026-12-23'><Cube currency='USD' rate='1.25'/><Cube currency='JPY' rate='160.00'/><Cube currency='GBP' rate='0.80000'/><Cube currency='PLN' rate='4'/></Cube></Cube></gesmes:Envelope>`;
const RATES = readEcbRates(XML)!;
const inCur = (currency: string, rates: PricesIn['rates'] = RATES): PricesIn => ({ currency, rates });
const line = (cur: string, price: number, quantity = 1, d = 'X') => ({ quantity, parts: [{}], designators: [d], item: { choices: [supplierChoiceBag({ supplier: 'S', spn: 'a', mpn: 'b', manufacturer: '', description: '', prices: [{ qty: 1, price }], currency: cur, lifecycle: '', url: '', packaging: '' })] } }) as unknown as BomLine;

afterEach(() => { setRates(null); settings.currency = 'auto'; settings.offline = false; });

describe('the currencies and the day\'s rates (26.266)', () => {
  it('31 currencies, Digi-Key\'s sites for 26 of them, each with a site of its own', () => {
    expect(Object.keys(CURRENCIES)).toHaveLength(31);
    expect(Object.keys(DIGIKEY_SITES)).toHaveLength(26);
    expect(Object.keys(DIGIKEY_SITES).every((c) => c in CURRENCIES)).toBe(true);
    expect(new Set(Object.values(DIGIKEY_SITES)).size).toBe(26);
  });

  it('the bank\'s file read; anything else is no rates', () => {
    expect(RATES).toEqual({ date: '2026-12-23', per: { USD: 1.25, JPY: 160, GBP: 0.8, PLN: 4 } });
    expect(readEcbRates('<html>Not found</html>')).toBeNull();
    expect(readEcbRates("<Cube time='2026-12-23'></Cube>")).toBeNull();
    expect(checkedRates({ date: '2026-12-23', per: { USD: 1.25, GBP: -1, bad: 2, EURO: 3, PLN: 'x' } })).toEqual({ date: '2026-12-23', per: { USD: 1.25 } });
    for (const v of [null, 5, {}, { date: 'today', per: { USD: 1 } }, { date: '2026-12-23', per: {} }]) expect(checkedRates(v)).toBeNull();
  });

  it('amounts converted through the euro; none without a rate, whatever the name asked for', () => {
    expect(convert(1.25, 'USD', 'EUR', RATES)).toBeCloseTo(1, 12);
    expect(convert(1.25, 'USD', 'GBP', RATES)).toBeCloseTo(0.8, 12);
    expect(convert(8, 'GBP', 'PLN', RATES)).toBeCloseTo(40, 12);
    expect(convert(3, 'TWD', 'TWD', null)).toBe(3);
    expect(convert(3, 'TWD', 'EUR', RATES)).toBeUndefined();
    expect(convert(3, 'USD', 'EUR', null)).toBeUndefined();
    expect(convert(3, 'constructor', 'EUR', RATES)).toBeUndefined();
    expect(moneyText(0.0123, 'EUR', true)).toBe('≈ €0.0123');
    expect(moneyText(12.5, 'PLN')).toBe('PLN 12.50');
  });

  it('the place a computer\'s clock is set for', () => {
    const at: Record<string, string> = { 'Europe/London': 'GBP', 'Europe/Berlin': 'EUR', 'Europe/Sofia': 'EUR', 'Europe/Zurich': 'CHF', 'Europe/Warsaw': 'PLN', 'America/New_York': 'USD', 'America/Toronto': 'CAD',
      'America/Argentina/Buenos_Aires': 'USD', 'Asia/Tokyo': 'JPY', 'Asia/Kolkata': 'INR', 'Australia/Perth': 'AUD', 'Pacific/Auckland': 'NZD', 'Africa/Johannesburg': 'ZAR', UTC: 'USD', '': 'USD' };
    for (const [z, c] of Object.entries(at)) expect(currencyOfZone(z), z).toBe(c);
  });
});

describe('a BOM document in one currency (26.266)', () => {
  const lines = [line('GBP', 0.8, 1, 'A'), line('USD', 2.5, 2, 'B'), line('EUR', 3, 1, 'C')];

  it('one total, what was converted marked; a price with no rate added up in its own currency', () => {
    const t = bomTotals(lines, 10, inCur('EUR'));
    expect(t.byCurrency).toHaveLength(1);
    expect(t.byCurrency[0]).toMatchObject({ currency: 'EUR', lines: 3, about: true });
    expect(t.byCurrency[0]!.run).toBeCloseTo(10 * (1 + 2 * 2 + 3), 9);
    expect(t.mixed).toBe(false);
    const some = bomTotals([...lines, line('TWD', 30)], 1, inCur('EUR'));
    expect(some.byCurrency.map((x) => [x.currency, x.about])).toEqual([['EUR', true], ['TWD', false]]);
    expect(some.mixed).toBe(true);
    // The document's own currency goes first, however few lines are in it
    expect(bomTotals([line('USD', 1), line('USD', 1), line('GBP', 1)], 1, inCur('GBP', null)).byCurrency.map((x) => x.currency)).toEqual(['GBP', 'USD']);
  });

  it('a line\'s cost says what the supplier gives; the table and what is exported carry the mark; sorted by what is shown', () => {
    expect(lineCost(lines[1]!, 10, inCur('GBP'))).toMatchObject({ units: 20, currency: 'GBP', given: { unit: 2.5, currency: 'USD' } });
    expect(lineCost(lines[2]!, 10, inCur('EUR')).given).toBeUndefined();
    expect(lineCells(lines[1]!, ['Supplier Unit Price 1', 'Supplier Subtotal 1'], 10, inCur('EUR'))).toEqual(['≈ €2.00', '≈ €40.00']);
    expect(lineCells(lines[1]!, ['Supplier Unit Price 1'], 10)).toEqual(['$2.50']);
    const by = { ...defaultBomSetup(), sort: { column: 'Supplier Unit Price 1', descending: false } };
    expect(sortLines(lines, by, 1, inCur('EUR')).map((l) => l.designators[0])).toEqual(['A', 'B', 'C']);
    expect(shownPrice(2.5, 'USD', inCur('EUR'))).toEqual({ text: '≈ €2.00', title: '$2.50 as the supplier gives it' });
    expect(shownPrice(2.5, 'USD', inCur('EUR', null))).toEqual({ text: '$2.50' });
  });

  it('the currency is kept in the file: a new document\'s, one chosen, dollars chosen; none chosen follows Preferences', () => {
    const again = (d: ReturnType<typeof newBomDoc>) => readBomDoc(writeBomDoc(d), 'A.BomDoc');
    expect(again(newBomDoc('A.BomDoc', new Date(0), 'CHF'))).toMatchObject({ currency: 'CHF', currencySet: true });
    const none = again(newBomDoc('A.BomDoc'));
    expect(none).toMatchObject({ currency: 'USD', currencySet: false });
    settings.currency = 'SEK';
    expect(ownCurrency()).toBe('SEK');
    expect(bomPrices(none).currency).toBe('SEK');
    none.currency = 'USD'; none.currencySet = true;
    const dollars = again(none);
    expect(dollars).toMatchObject({ currency: 'USD', currencySet: true });
    expect(bomPrices(dollars).currency).toBe('USD');
    dollars.currency = 'EUR';
    expect(new TextDecoder().decode(writeBomDoc(dollars))).not.toContain('KONIUMCURRENCY');
  });
});

describe('the parts service (cloudflare/parts, 26.266)', () => {
  const env: PartsEnv = { DIGIKEY_CLIENT_ID: 'id', DIGIKEY_CLIENT_SECRET: 'secret', MOUSER_KEY: 'mk', SALT: 's' };
  const ask = (body: object) => new Request('https://konium.app/api/parts/search', { method: 'POST', body: JSON.stringify(body), headers: { 'CF-Connecting-IP': '1.2.3.4' } });
  const rates = () => new Request('https://konium.app/api/parts/rates', { headers: { 'CF-Connecting-IP': '1.2.3.4' } });
  const product = { ManufacturerProductNumber: 'M1', Manufacturer: { Name: 'Maker' }, ProductVariations: [{ DigiKeyProductNumber: 'M1-ND', StandardPricing: [{ BreakQuantity: 1, UnitPrice: 0.5 }] }] };
  const outside = (o: { ecb?: () => Response; used?: (asked: string) => string } = {}) => {
    const calls: { url: string; h: Record<string, string> }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      const h = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, h });
      if (url.endsWith('/oauth2/token')) return new Response(JSON.stringify({ access_token: 't', expires_in: 600 }));
      if (url.includes('ecb.europa.eu')) return o.ecb ? o.ecb() : new Response(XML);
      const cur = h['X-DIGIKEY-Locale-Currency']!;
      return new Response(JSON.stringify({ Products: [product], SearchLocaleUsed: { Site: h['X-DIGIKEY-Locale-Site'], Currency: o.used ? o.used(cur) : cur } }));
    }) as typeof fetch;
    return { calls, f, searches: () => calls.filter((c) => c.url.includes('/search/')).map((c) => `${c.h['X-DIGIKEY-Locale-Site']} ${c.h['X-DIGIKEY-Locale-Currency']}`) };
  };

  it('Digi-Key is asked in the currency named, at a site that has it; each currency\'s answer kept on its own', async () => {
    const store = new PartsStoreLogic(sqlite()), o = outside();
    const cur = async (currency?: string) => ((await (await handle(ask({ source: 'digikey', q: 'M1', ...(currency ? { currency } : {}) }), env, store, o.f, 1e6)).json()) as { parts: { currency: string }[]; cached?: boolean });
    expect((await cur('EUR')).parts[0]!.currency).toBe('EUR');
    expect((await cur('jpy')).parts[0]!.currency).toBe('JPY');
    // One it does not price in: dollars; none named (an earlier Konium): the service's own
    expect((await cur('ISK')).parts[0]!.currency).toBe('USD');
    expect((await cur()).parts[0]!.currency).toBe('GBP');
    expect(o.searches()).toEqual(['DE EUR', 'JP JPY', 'US USD', 'UK GBP']);
    expect((await cur('EUR')).cached).toBe(true);
    expect((await cur('GBP')).cached).toBe(true);
    expect(o.searches()).toHaveLength(4);
    for (const bad of ['EURO', 'E1R', '€']) expect((await handle(ask({ source: 'digikey', q: 'M1', currency: bad }), env, store, o.f, 1e6)).status, bad).toBe(400);
  });

  it('the currency is the one Digi-Key says it used, not the one asked for', async () => {
    const store = new PartsStoreLogic(sqlite()), o = outside({ used: () => 'USD' });
    const r = await (await handle(ask({ source: 'digikey', q: 'M1', currency: 'THB' }), env, store, o.f, 1e6)).json() as { parts: { currency: string }[] };
    expect(r.parts[0]!.currency).toBe('USD');
    expect(digikeyParts({ Products: [product] }, 'THB')[0]!.currency).toBe('THB');
  });

  it('the rates: read once, given again for six hours, the last kept when the bank cannot be read, asked no more than twice a minute', async () => {
    const store = new PartsStoreLogic(sqlite()), h = 3_600_000;
    const down = outside({ ecb: () => new Response('', { status: 503 }) });
    expect((await handle(rates(), env, store, down.f, h)).status).toBe(503);
    for (let i = 0; i < 5; i++) await handle(rates(), env, store, down.f, h);
    expect(down.calls).toHaveLength(2);
    const o = outside();
    const r = await handle(rates(), env, store, o.f, 2 * h);
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(await r.json()).toEqual(RATES);
    await handle(rates(), env, store, o.f, 7 * h);
    expect(o.calls).toHaveLength(1);
    expect(await (await handle(rates(), env, store, down.f, 9 * h)).json()).toEqual(RATES);
  });
});

describe('the app asks (26.266)', () => {
  it('for the rates at most twice a day, never with network activity off; what it gets is checked and kept', async () => {
    let n = 0;
    const good = (async () => { n++; return new Response(JSON.stringify(RATES)); }) as unknown as typeof fetch, h = 3_600_000, t0 = 1e12;
    settings.offline = true;
    expect(await ensureRates(good, t0)).toBeNull();
    settings.offline = false;
    const bad = (async () => { n++; return new Response('{"date":"x"}'); }) as unknown as typeof fetch;
    expect(await ensureRates(bad, t0)).toBeNull();
    // (not again at once)
    expect(await ensureRates(good, t0 + 60_000)).toBeNull();
    expect(n).toBe(1);
    expect(await ensureRates(good, t0 + h)).toEqual(RATES);
    expect(ratesNow()).toEqual(RATES);
    await ensureRates(good, t0 + 10 * h);
    expect(n).toBe(2);
    await ensureRates(bad, t0 + 14 * h);
    expect(n).toBe(3);
    expect(ratesNow()).toEqual(RATES);
  });

  it('for Digi-Key\'s prices in the document\'s currency', async () => {
    let sent = '';
    const f = (async (_: string, init?: RequestInit) => { sent = String(init?.body); return new Response('{"parts":[],"at":0}'); }) as unknown as typeof fetch;
    await searchSupplier('digikey', ' M1 ', { currency: 'EUR' }, f);
    expect(JSON.parse(sent)).toEqual({ source: 'digikey', q: 'M1', exact: false, currency: 'EUR' });
  });
});

describe('the release tells of it (26.266)', () => {
  it('What\'s New (in 26.267, straight after 26.265); llms.txt; the User Guide', () => {
    const at = news.releases.findIndex((r) => r.version === '26.267'), e = news.releases[at]! as { items: { text: string; image?: string; alt?: string }[] };
    expect(news.releases[at + 1]!.version).toBe('26.265');
    expect(e.items.filter((i) => i.image).map((i) => i.image)).toEqual(['currency', 'suppliers', 'choices'].map((n) => `whats-new/26.267-${n}.webp`));
    for (const t of ['Farnell, Newark, element14, TME, Arrow and LCSC', 'a key of your own', 'keeps neither the key nor the answer']) expect(e.items.map((i) => i.text).join(' '), t).toContain(t);
    const all = e.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ');
    for (const t of ['one of 31', '26 currencies', 'European Central Bank', 'one total']) expect(all, t).toContain(t);
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    expect(llms).toContain('one of 31');
    const guide = JSON.stringify(GUIDE_CHAPTERS);
    for (const t of ['**Currency of part prices**', 'published by the European Central Bank']) expect(guide, t).toContain(t);
  });
});
