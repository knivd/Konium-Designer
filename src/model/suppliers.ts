/**
 * Distributors' parts in one form, for a BOM document's part choices: what Konium's parts service
 * (cloudflare/parts) answers with, made from each distributor's own answer. Pure: the app, the
 * service and the tests use it alike. Field names as the distributors' APIs give them (Digi-Key
 * Product Information V4; Mouser Search API; element14's Product Search API, for Farnell, Newark and
 * element14; TME API v2; Arrow Pricing & Availability v4; LCSC's API).
 */
import type { PriceBreak } from './activeBom';

export type SupplierId = 'digikey' | 'mouser' | 'farnell' | 'tme' | 'arrow' | 'lcsc';
export const SUPPLIER_NAMES: Record<SupplierId, string> = { digikey: 'Digi-Key', mouser: 'Mouser', farnell: 'Farnell', tme: 'TME', arrow: 'Arrow', lcsc: 'LCSC' };
/** Those the service searches with keys of its own, for anyone; the rest are searched with the user's own key (which these can be too). */
export const SHARED: SupplierId[] = ['digikey', 'mouser'];

/** What a user's own key for a supplier is made of (26.267). `optional` ones may be left empty; `options`: chosen, not typed. */
export interface KeyPart { id: string; label: string; secret?: boolean; optional?: boolean; options?: [string, string][] }

/** element14's stores by their address, with the currency each prices in (its answers do not say it). Those whose currency is not certain are left out. */
export const FARNELL_STORES: Record<string, { place: string; currency: string }> = Object.fromEntries(([
  ['uk.farnell.com', 'Farnell, United Kingdom', 'GBP'], ['ie.farnell.com', 'Farnell, Ireland', 'EUR'], ['at.farnell.com', 'Farnell, Austria', 'EUR'], ['be.farnell.com', 'Farnell, Belgium', 'EUR'],
  ['bg.farnell.com', 'Farnell, Bulgaria', 'EUR'], ['cz.farnell.com', 'Farnell, Czechia', 'CZK'], ['dk.farnell.com', 'Farnell, Denmark', 'DKK'], ['ee.farnell.com', 'Farnell, Estonia', 'EUR'],
  ['fi.farnell.com', 'Farnell, Finland', 'EUR'], ['fr.farnell.com', 'Farnell, France', 'EUR'], ['de.farnell.com', 'Farnell, Germany', 'EUR'], ['hu.farnell.com', 'Farnell, Hungary', 'HUF'],
  ['it.farnell.com', 'Farnell, Italy', 'EUR'], ['lv.farnell.com', 'Farnell, Latvia', 'EUR'], ['lt.farnell.com', 'Farnell, Lithuania', 'EUR'], ['nl.farnell.com', 'Farnell, Netherlands', 'EUR'],
  ['no.farnell.com', 'Farnell, Norway', 'NOK'], ['pl.farnell.com', 'Farnell, Poland', 'PLN'], ['pt.farnell.com', 'Farnell, Portugal', 'EUR'], ['ro.farnell.com', 'Farnell, Romania', 'RON'],
  ['sk.farnell.com', 'Farnell, Slovakia', 'EUR'], ['si.farnell.com', 'Farnell, Slovenia', 'EUR'], ['es.farnell.com', 'Farnell, Spain', 'EUR'], ['se.farnell.com', 'Farnell, Sweden', 'SEK'],
  ['ch.farnell.com', 'Farnell, Switzerland', 'CHF'], ['www.newark.com', 'Newark, United States', 'USD'], ['canada.newark.com', 'Newark, Canada', 'CAD'],
  ['au.element14.com', 'element14, Australia', 'AUD'], ['cn.element14.com', 'element14, China', 'CNY'], ['hk.element14.com', 'element14, Hong Kong', 'HKD'], ['in.element14.com', 'element14, India', 'INR'],
  ['kr.element14.com', 'element14, South Korea', 'KRW'], ['my.element14.com', 'element14, Malaysia', 'MYR'], ['nz.element14.com', 'element14, New Zealand', 'NZD'], ['ph.element14.com', 'element14, Philippines', 'PHP'],
  ['sg.element14.com', 'element14, Singapore', 'SGD'], ['tw.element14.com', 'element14, Taiwan', 'TWD'], ['th.element14.com', 'element14, Thailand', 'THB'],
] as [string, string, string][]).map(([id, place, currency]) => [id, { place, currency }]));

/** The store for a computer's place (its clock's time zone), else the first that prices in its currency, else Britain's. */
export function farnellStoreFor(zone: string, currency: string): string {
  const city = zone.split('/').at(-1) ?? '';
  const at = Object.entries({ de: 'Berlin Busingen', fr: 'Paris', it: 'Rome', es: 'Madrid Canary Ceuta', nl: 'Amsterdam', be: 'Brussels', at: 'Vienna', ie: 'Dublin', fi: 'Helsinki', pt: 'Lisbon Madeira Azores', bg: 'Sofia', ee: 'Tallinn',
    lv: 'Riga', lt: 'Vilnius', sk: 'Bratislava', si: 'Ljubljana' }).find(([, c]) => c.split(' ').includes(city))?.[0];
  return at ? `${at}.farnell.com` : Object.keys(FARNELL_STORES).find((s) => FARNELL_STORES[s]!.currency === currency && currency !== 'EUR') ?? (currency === 'EUR' ? 'de.farnell.com' : 'uk.farnell.com');
}

/** A supplier's own key: its parts as its site names them, and the page to get one at. */
export const SUPPLIER_KEYS: Record<SupplierId, { parts: KeyPart[]; at: string; how: string; gain: string }> = {
  digikey: { parts: [{ id: 'id', label: 'Client ID' }, { id: 'secret', label: 'Client Secret', secret: true }, { id: 'account', label: 'Account number', optional: true }], at: 'https://developer.digikey.com',
    how: 'Create a production app with Product Information V4 in it', gain: 'your own daily searches; with an account number, your own prices' },
  mouser: { parts: [{ id: 'key', label: 'Search API key', secret: true }], at: 'https://www.mouser.com/api-hub/', how: 'My Mouser › APIs › Search API', gain: 'your own daily searches, and prices in your account\'s currency' },
  farnell: { parts: [{ id: 'key', label: 'API key', secret: true }, { id: 'store', label: 'Store', options: Object.entries(FARNELL_STORES).map(([id, s]): [string, string] => [id, `${s.place} (${s.currency})`]) }], at: 'https://partner.element14.com',
    how: 'Register, then apply for a Product Search API key', gain: 'Farnell, Newark and element14, priced by the store of your country' },
  tme: { parts: [{ id: 'token', label: 'Token' }, { id: 'secret', label: 'Application secret', secret: true }], at: 'https://developers.tme.eu', how: 'Create an application, then its private key', gain: 'the prices your tme.eu account has' },
  arrow: { parts: [{ id: 'login', label: 'Login' }, { id: 'key', label: 'API key', secret: true }], at: 'https://developers.arrow.com', how: 'Request an API key for Pricing and Availability', gain: 'Arrow\'s list prices and stock, Verical\'s among them' },
  lcsc: { parts: [{ id: 'key', label: 'API key' }, { id: 'secret', label: 'API secret', secret: true }], at: 'https://www.lcsc.com/agent', how: 'Apply for API access with your LCSC account', gain: 'LCSC\'s own stock and prices, straight from it' },
};
/** A key as kept or sent: only its known parts, each a short printable text; null when a needed one is missing. */
export function checkedKeys(source: SupplierId, v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object') return null;
  const out: Record<string, string> = {};
  for (const p of SUPPLIER_KEYS[source].parts) {
    const x = Object.hasOwn(v, p.id) ? (v as Record<string, unknown>)[p.id] : undefined, t = typeof x === 'string' ? x.trim() : '';
    if (!t) { if (p.optional) continue; return null; }
    if (!/^[\x21-\x7e][\x20-\x7e]{0,255}$/.test(t) || (p.options && !p.options.some(([o]) => o === t))) return null;
    out[p.id] = t;
  }
  return out;
}
/** A choice's supplier name back to the service's id (as Altium and Konium write it, and the usual spellings). */
export function supplierIdOf(name: string): SupplierId | null {
  const n = name.toLowerCase().replace(/[^a-z]/g, '');
  return n === 'digikey' || n === 'digikeyelectronics' ? 'digikey' : n === 'mouser' || n === 'mouserelectronics' ? 'mouser'
    : /^(farnell|newark|element)/.test(n) ? 'farnell' : n === 'tme' || n === 'transfermultisortelektronik' ? 'tme' : /^arrow/.test(n) ? 'arrow' : null;
}

export interface SupplierPart {
  supplier: string;
  /** The distributor's own part number. */
  spn: string;
  mpn: string;
  manufacturer: string;
  description: string;
  /** Units in stock; undefined when the distributor doesn't say. */
  stock?: number;
  prices: PriceBreak[];
  /** ISO code (GBP, USD, EUR …). */
  currency: string;
  /** Active, Obsolete, Not For New Designs … as the distributor says it; '' when it doesn't. */
  lifecycle: string;
  url: string;
  /** Packaging (Cut Tape, Tape & Reel …), when the distributor sells it in several. */
  packaging: string;
  /** The least that can be ordered. */
  moq?: number;
}

const num = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const m = /-?\d[\d,]*(\.\d+)?/.exec(v.replace(/\s/g, ''));
  if (!m) return undefined;
  const n = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
};

/**
 * A price as a distributor writes it ("£0.085", "$1,234.50", "0,085 €", "1.234,50 €"): the last
 * separator followed by other than three digits is the decimal point; a lone comma before exactly
 * three digits is a thousands separator unless the number starts "0,".
 */
export function parseMoney(s: string | number | undefined | null): number | undefined {
  if (typeof s === 'number') return Number.isFinite(s) ? s : undefined;
  if (!s) return undefined;
  const t = String(s).replace(/[^\d.,-]/g, '');
  if (!/\d/.test(t)) return undefined;
  const dot = t.lastIndexOf('.'), comma = t.lastIndexOf(',');
  let v: string;
  if (dot >= 0 && comma >= 0) v = dot > comma ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) v = /^-?\d{1,3}(,\d{3})+$/.test(t) && !/^-?0,/.test(t) ? t.replace(/,/g, '') : t.replace(/,/g, '.');
  else v = t;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

const breaks = (list: { qty: number; price: number | undefined }[]): PriceBreak[] =>
  list.filter((b): b is PriceBreak => Number.isFinite(b.qty) && b.qty > 0 && b.price !== undefined && b.price > 0).sort((a, b) => a.qty - b.qty);

/* ─── Digi-Key: Product Information V4 ─── */

interface DkVariation { DigiKeyProductNumber?: string; PackageType?: { Name?: string }; StandardPricing?: { BreakQuantity?: number; UnitPrice?: number }[]; MyPricing?: { BreakQuantity?: number; UnitPrice?: number }[] | null; QuantityAvailableforPackageType?: number; MinimumOrderQuantity?: number }
interface DkProduct {
  ManufacturerProductNumber?: string; Manufacturer?: { Name?: string }; Description?: { ProductDescription?: string; DetailedDescription?: string };
  QuantityAvailable?: number; ProductStatus?: { Status?: string; Text?: string }; ProductUrl?: string; DigiKeyProductNumber?: string;
  ProductVariations?: DkVariation[];
}

/** A Digi-Key product as parts: one for each packaging it is sold in (each its own Digi-Key number). */
export function digikeyProduct(p: DkProduct, currency: string): SupplierPart[] {
  const base = {
    supplier: SUPPLIER_NAMES.digikey, mpn: p.ManufacturerProductNumber ?? '', manufacturer: p.Manufacturer?.Name ?? '',
    description: p.Description?.ProductDescription || p.Description?.DetailedDescription || '',
    currency, lifecycle: p.ProductStatus?.Status ?? p.ProductStatus?.Text ?? '', url: p.ProductUrl ?? '',
  };
  const vars = (p.ProductVariations ?? []).filter((v) => v.DigiKeyProductNumber);
  if (!vars.length) return p.DigiKeyProductNumber ? [{ ...base, spn: p.DigiKeyProductNumber, stock: num(p.QuantityAvailable), prices: [], packaging: '' }] : [];
  return vars.map((v) => ({
    ...base, spn: v.DigiKeyProductNumber!, packaging: v.PackageType?.Name ?? '',
    stock: num(v.QuantityAvailableforPackageType) ?? num(p.QuantityAvailable),
    // (the prices agreed with an account, when it was named and has any)
    prices: breaks((v.MyPricing?.length ? v.MyPricing : v.StandardPricing ?? []).map((b) => ({ qty: Number(b.BreakQuantity), price: num(b.UnitPrice) }))),
    moq: num(v.MinimumOrderQuantity),
  }));
}

/**
 * Digi-Key's keyword search answer ({ ExactMatches, Products }) as parts, exact matches first, each
 * once; their prices in the currency the answer says it used (which is the site's own when it does
 * not have the one asked for).
 */
export function digikeyParts(body: unknown, currency: string): SupplierPart[] {
  const b = (body ?? {}) as { ExactMatches?: DkProduct[]; Products?: DkProduct[]; Product?: DkProduct; SearchLocaleUsed?: { Currency?: string } };
  const used = b.SearchLocaleUsed?.Currency || currency;
  const all = [...(b.Product ? [b.Product] : []), ...(b.ExactMatches ?? []), ...(b.Products ?? [])].flatMap((p) => digikeyProduct(p, used));
  const seen = new Set<string>();
  return all.filter((x) => (seen.has(x.spn) ? false : (seen.add(x.spn), true)));
}

/* ─── Mouser: Search API ─── */

interface MouserPart {
  MouserPartNumber?: string; ManufacturerPartNumber?: string; Manufacturer?: string; Description?: string;
  Availability?: string; AvailabilityInStock?: string | number | null; LifecycleStatus?: string | null; ProductDetailUrl?: string;
  PriceBreaks?: { Quantity?: number | string; Price?: string | number; Currency?: string }[]; Min?: string | number;
}

/** Mouser's search answer ({ Errors, SearchResults: { Parts } }) as parts; its errors thrown. */
export function mouserParts(body: unknown): SupplierPart[] {
  const b = (body ?? {}) as { Errors?: { Message?: string; message?: string }[]; SearchResults?: { Parts?: MouserPart[] } | null };
  const errs = (b.Errors ?? []).map((e) => e.Message ?? e.message ?? '').filter(Boolean);
  if (errs.length && !b.SearchResults?.Parts?.length) throw new Error(`Mouser: ${errs.join('; ')}`);
  return (b.SearchResults?.Parts ?? []).filter((p) => p.MouserPartNumber && !/^N\/?A$/i.test(p.MouserPartNumber)).map((p) => {
    const inStock = p.AvailabilityInStock === null || p.AvailabilityInStock === undefined || p.AvailabilityInStock === '' ? undefined : num(p.AvailabilityInStock);
    const fromText = /in stock/i.test(p.Availability ?? '') ? num(p.Availability) : undefined;
    return {
      supplier: SUPPLIER_NAMES.mouser, spn: p.MouserPartNumber!, mpn: p.ManufacturerPartNumber ?? '', manufacturer: p.Manufacturer ?? '', description: p.Description ?? '',
      stock: inStock ?? fromText,
      prices: breaks((p.PriceBreaks ?? []).map((x) => ({ qty: Number(x.Quantity), price: parseMoney(x.Price) }))),
      currency: p.PriceBreaks?.find((x) => x.Currency)?.Currency ?? '',
      lifecycle: p.LifecycleStatus ?? '', url: p.ProductDetailUrl ?? '', packaging: '', moq: num(p.Min),
    };
  });
}

/* ─── element14's Product Search API: Farnell, Newark, element14 ─── */

interface E14Price { from?: number; to?: number; cost?: number | string }
interface E14Product {
  sku?: string; displayName?: string; translatedManufacturerPartNumber?: string; brandName?: string; vendorName?: string; productStatus?: string; releaseStatusCode?: number; packSize?: number; unitOfMeasure?: string;
  translatedMinimumOrderQuality?: number; prices?: E14Price[] | E14Price; stock?: { level?: number } | null; inv?: number; productURL?: string;
}
const list = <T,>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);

/**
 * element14's answer as parts: { keywordSearchReturn | manufacturerPartNumberSearchReturn |
 * premierFarnellPartNumberReturn: { products } }. The store says the currency (the answer does not).
 */
export function farnellParts(body: unknown, store: string): SupplierPart[] {
  const s = FARNELL_STORES[store], kind = Object.values((body ?? {}) as Record<string, { products?: E14Product[] } | null>).find((v) => v && typeof v === 'object' && 'products' in v);
  return list(kind?.products).filter((p) => p.sku).map((p) => ({
    supplier: /newark/.test(store) ? 'Newark' : /element14/.test(store) ? 'element14' : 'Farnell', spn: String(p.sku), mpn: p.translatedManufacturerPartNumber ?? '', manufacturer: p.brandName || p.vendorName || '',
    // ("SCHURTER - 0001.1001 - FUSE, FAST ACTING": what follows the maker and the number)
    description: (p.displayName ?? '').split(' - ').slice(2).join(' - ') || (p.displayName ?? ''),
    stock: num(p.stock?.level) ?? num(p.inv), prices: breaks(list(p.prices).map((x) => ({ qty: Number(x.from), price: num(x.cost) }))), currency: s?.currency ?? '',
    lifecycle: p.productStatus === 'NO_LONGER_MANUFACTURED' ? 'Obsolete' : p.releaseStatusCode === 7 ? 'Discontinued' : p.releaseStatusCode === 6 ? 'To be discontinued' : p.productStatus === 'NO_LONGER_STOCKED' ? 'No longer stocked' : '',
    url: /^https:/.test(p.productURL ?? '') ? p.productURL! : `https://${store}/${encodeURIComponent(String(p.sku))}`,
    packaging: (p.packSize ?? 1) > 1 ? `Pack of ${p.packSize}` : '', moq: num(p.translatedMinimumOrderQuality),
  }));
}

/* ─── TME API v2 ─── */

interface TmeProduct { symbol?: string; description?: string; manufacturer?: { name?: string }; manufacturer_symbols?: string[]; minimal_amount?: number; product_status?: string[] }
interface TmeData { symbol?: string; stock_quantity?: number | null; prices?: { elements?: { amount?: number; price?: number }[]; tax?: { rate?: string | number }; currency?: string; type?: string } | null }
/** TME's products (/products/search or /products) with their prices and stock (/products/data); prices without tax, as the other suppliers'. */
export function tmeParts(products: unknown, data: unknown): SupplierPart[] {
  const d = (products as { data?: { products?: { elements?: TmeProduct[] } | null; elements?: TmeProduct[] } } | null)?.data;
  const info = new Map(((data as { data?: { elements?: TmeData[] } } | null)?.data?.elements ?? []).map((x) => [x.symbol, x]));
  return (d?.products?.elements ?? d?.elements ?? []).filter((p) => p.symbol).map((p) => {
    const x = info.get(p.symbol), rate = Number(x?.prices?.tax?.rate), net = x?.prices?.type === 'GROSS' && rate > 0 ? 1 + rate / 100 : 1, st = p.product_status ?? [];
    return {
      supplier: SUPPLIER_NAMES.tme, spn: p.symbol!, mpn: p.manufacturer_symbols?.[0] ?? '', manufacturer: p.manufacturer?.name ?? '', description: p.description ?? '', stock: num(x?.stock_quantity),
      prices: breaks((x?.prices?.elements ?? []).map((e) => { const v = num(e.price); return { qty: Number(e.amount), price: v === undefined ? undefined : +(v / net).toFixed(6) }; })), currency: x?.prices?.currency ?? '',
      lifecycle: st.includes('AVAILABLE_WHILE_STOCKS_LAST') ? 'While stocks last' : st.includes('NOT_IN_OFFER') || st.includes('CANNOT_BE_ORDERED') ? 'Not in the offer' : '',
      url: `https://www.tme.eu/en/details/${encodeURIComponent(p.symbol!.toLowerCase())}/`, packaging: '', moq: num(p.minimal_amount),
    };
  });
}

/* ─── Arrow: Pricing & Availability (item service v4) ─── */

interface ArrowRes { type?: string; uri?: string }
interface ArrowLine { sourcePartId?: string | number; packSize?: number; minimumOrderQuantity?: number; Prices?: { resaleList?: { minQty?: number; price?: number }[] } | null; Availability?: { fohQty?: number }[]; resources?: ArrowRes[]; containerType?: string; inStock?: boolean }
interface ArrowSource { currency?: string; sourceCd?: string; displayName?: string; sourceParts?: ArrowLine[] }
interface ArrowItem { partNum?: string; desc?: string; manufacturer?: { mfrName?: string }; resources?: ArrowRes[]; status?: string; InvOrg?: { sources?: ArrowSource[]; webSites?: { sources?: ArrowSource[] }[] } }
/** Arrow's answer as parts: one for each line of stock it can be ordered from (Arrow's own warehouses, Verical). A refusal comes with HTTP 200 and is thrown. */
export function arrowParts(body: unknown): SupplierPart[] {
  const r = (body as { itemserviceresult?: { transactionArea?: { response?: { success?: boolean | string; returnMsg?: string } }[]; data?: { PartList?: ArrowItem[] }[] } } | null)?.itemserviceresult;
  const said = r?.transactionArea?.[0]?.response, page = (l: ArrowRes[] | undefined, t: string) => l?.find((x) => x.type === t && /^https:/.test(x.uri ?? ''))?.uri;
  const items = (r?.data ?? []).flatMap((d) => d.PartList ?? []);
  if (!items.length && String(said?.success) === 'false' && !/no (results|data|parts?|match)|not found/i.test(said?.returnMsg ?? '')) throw new Error(said?.returnMsg || 'the search was refused');
  return items.flatMap((it) => [...(it.InvOrg?.sources ?? []), ...(it.InvOrg?.webSites ?? []).flatMap((w) => w.sources ?? [])].flatMap((s) => (s.sourceParts ?? []).filter((l) => l.sourcePartId !== undefined && l.sourcePartId !== '').map((l) => ({
    supplier: SUPPLIER_NAMES.arrow, spn: String(l.sourcePartId), mpn: it.partNum ?? '', manufacturer: it.manufacturer?.mfrName ?? '', description: it.desc ?? '',
    stock: l.Availability ? l.Availability.reduce((n, a) => n + (num(a.fohQty) ?? 0), 0) : undefined, prices: breaks((l.Prices?.resaleList ?? []).map((x) => ({ qty: Number(x.minQty), price: num(x.price) }))),
    currency: (s.currency ?? '').toUpperCase(), lifecycle: it.status ?? '', url: page(l.resources, 'detail') ?? page(it.resources, 'cloud_part_detail') ?? '', packaging: [s.displayName || s.sourceCd, l.containerType].filter(Boolean).join(', '), moq: num(l.minimumOrderQuantity),
  }))));
}

/* ─── LCSC's API ─── */

type Loose = Record<string, unknown>;
const of = (o: Loose | null | undefined, ...names: string[]): unknown => { for (const n of names) { const v = o?.[n]; if (v !== undefined && v !== null && v !== '') return v; } return undefined; };
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
/**
 * LCSC's answer as parts. Its documentation names the requests and not the answer's fields [est: the
 * names below are those programs that use it read]; an answer with parts and none of these names is
 * said to be one Konium does not read yet, never shown as nothing found.
 */
export function lcscParts(body: unknown): SupplierPart[] {
  const b = (body ?? {}) as Loose, code = Number(of(b, 'code'));
  if (code === 429 || /not found/i.test(str(of(b, 'message', 'msg')))) return [];
  if (b.success === false || (code && code !== 200)) throw new Error(str(of(b, 'message', 'msg')) || `answer ${code}`);
  const r = b.result as Loose | Loose[] | null, some = Array.isArray(r) ? r : of(r, 'product_list', 'productList', 'products', 'list', 'tipProductDetailUrlVO');
  const items = Array.isArray(some) ? some as Loose[] : r && !Array.isArray(r) && !some && of(r, 'productCode', 'product_code', 'number', 'product_number', 'lcsc_part_number') ? [r] : [];
  const parts = items.map((p): SupplierPart => {
    const spn = str(of(p, 'productCode', 'product_code', 'lcsc_part_number', 'product_number', 'number')).toUpperCase(), maker = of(p, 'brandNameEn', 'brand_name_en', 'manufacturer', 'brand_name', 'brand');
    const prices = (of(p, 'productPriceList', 'product_price_list', 'prices', 'price_list') ?? []) as Loose[], cur = str(of(Array.isArray(prices) ? prices[0] : undefined, 'currency', 'currencySymbol')) || str(of(p, 'currency'));
    return {
      supplier: SUPPLIER_NAMES.lcsc, spn, mpn: str(of(p, 'productModel', 'product_model', 'mpn', 'mfr_part_number', 'manufacturer_part')), manufacturer: str(maker) || str(of(maker as Loose, 'name', 'en')),
      description: str(of(p, 'productIntroEn', 'product_intro_en', 'productDescEn', 'description', 'title')), stock: num(of(p, 'stockNumber', 'stock_number', 'stock', 'quantity')),
      prices: breaks((Array.isArray(prices) ? prices : []).map((x) => ({ qty: Number(of(x, 'startAmount', 'ladder', 'min_qty', 'minQty', 'start_amount')), price: num(of(x, 'productPrice', 'product_price', 'price', 'currencyPrice', 'usdPrice')) }))),
      currency: cur === 'US$' || cur === '$' || !cur ? 'USD' : cur === 'RMB' || cur === '¥' ? 'CNY' : cur === '€' ? 'EUR' : cur.toUpperCase(), lifecycle: '', url: spn ? `https://www.lcsc.com/product-detail/${encodeURIComponent(spn)}.html` : '',
      packaging: str(of(p, 'encapStandard', 'encap_standard', 'package')), moq: num(of(p, 'minBuyNumber', 'min_buy_number', 'minimum', 'moq')),
    };
  });
  if (parts.length && !parts.some((p) => /^C\d+$/.test(p.spn))) throw new Error('its answer is in a form Konium does not read yet (Help › Report a Bug tells the author)');
  return parts.filter((p) => /^C\d+$/.test(p.spn));
}
