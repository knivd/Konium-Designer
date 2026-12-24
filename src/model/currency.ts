/**
 * Currencies for part prices (26.266): the ones prices are shown in, the day's exchange rates
 * (the European Central Bank's reference rates: units of each currency for one euro), and prices
 * turned from the currency a supplier gives them in into the one a BOM document is in. Pure: the
 * app, the parts service (cloudflare/parts) and the tests use it alike.
 */

/** Every currency a BOM document can be in: Digi-Key's, and the rest the European Central Bank has a rate for. */
export const CURRENCIES: Record<string, string> = {
  AUD: 'Australian dollar', BRL: 'Brazilian real', CAD: 'Canadian dollar', CHF: 'Swiss franc', CNY: 'Chinese yuan', CZK: 'Czech koruna', DKK: 'Danish krone', EUR: 'Euro',
  GBP: 'Pound sterling', HKD: 'Hong Kong dollar', HUF: 'Hungarian forint', IDR: 'Indonesian rupiah', ILS: 'Israeli shekel', INR: 'Indian rupee', ISK: 'Icelandic króna', JPY: 'Japanese yen',
  KRW: 'South Korean won', MXN: 'Mexican peso', MYR: 'Malaysian ringgit', NOK: 'Norwegian krone', NZD: 'New Zealand dollar', PHP: 'Philippine peso', PLN: 'Polish złoty', RON: 'Romanian leu',
  SEK: 'Swedish krona', SGD: 'Singapore dollar', THB: 'Thai baht', TRY: 'Turkish lira', TWD: 'New Taiwan dollar', USD: 'US dollar', ZAR: 'South African rand',
};

/** The Digi-Key site asked for each currency it prices in (Product Information V4: a currency has to be one of the site's). */
export const DIGIKEY_SITES: Record<string, string> = {
  AUD: 'AU', CAD: 'CA', CHF: 'CH', CNY: 'CN', CZK: 'CZ', DKK: 'DK', EUR: 'DE', GBP: 'UK', HKD: 'HK', HUF: 'HU', ILS: 'IL', INR: 'IN', JPY: 'JP',
  KRW: 'KR', MYR: 'MY', NOK: 'NO', NZD: 'NZ', PHP: 'PH', PLN: 'PL', RON: 'RO', SEK: 'SE', SGD: 'SG', THB: 'TH', TWD: 'TW', USD: 'US', ZAR: 'ZA',
};

/** A day's reference rates: `per` is how many of each currency one euro is. */
export interface Rates { date: string; per: Record<string, number> }
/** The currency prices are shown in, and the rates to bring others to it (null: none to hand). */
export interface PricesIn { currency: string; rates: Rates | null }

/** The European Central Bank's daily file (eurofxref-daily.xml) as rates; null when it isn't one. */
export function readEcbRates(xml: string): Rates | null {
  const date = /<Cube\s+time=['"](\d{4}-\d\d-\d\d)['"]/.exec(xml)?.[1];
  const per: Record<string, number> = {};
  for (const m of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"](\d+(?:\.\d+)?)['"]/g)) { const r = Number(m[2]); if (r > 0) per[m[1]!] = r; }
  return date && per.USD && per.GBP ? { date, per } : null;
}

/** Rates as they came from outside (the service, this browser's store): checked, or null. */
export function checkedRates(v: unknown): Rates | null {
  const r = v as Partial<Rates> | null;
  if (!r || typeof r !== 'object' || typeof r.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(r.date) || !r.per || typeof r.per !== 'object') return null;
  const per: Record<string, number> = {};
  for (const [k, n] of Object.entries(r.per)) if (/^[A-Z]{3}$/.test(k) && typeof n === 'number' && Number.isFinite(n) && n > 0) per[k] = n;
  return Object.keys(per).length ? { date: r.date, per } : null;
}

const perEuro = (rates: Rates, cur: string): number | undefined => (cur === 'EUR' ? 1 : Object.hasOwn(rates.per, cur) ? rates.per[cur] : undefined);

/** An amount in another currency; undefined when there is no rate for one of the two. */
export function convert(v: number, from: string, to: string, rates: Rates | null): number | undefined {
  if (from === to) return v;
  const a = rates && perEuro(rates, from), b = rates && perEuro(rates, to);
  return a && b ? (v / a) * b : undefined;
}

const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹', KRW: '₩' };
/** A currency as written before an amount: its sign where that says which it is, else its code. */
export const moneySign = (cur: string): string => SYMBOLS[cur] ?? `${cur} `;
/** An amount of money: to a hundredth of a cent under one unit (a resistor's price), else to a cent. */
export const moneyText = (v: number, cur: string, about = false): string => `${about ? '≈ ' : ''}${moneySign(cur)}${v < 1 ? v.toFixed(4) : v.toFixed(2)}`;

/** The currency of the place a computer's clock is set for ('Europe/Prague'); other places' prices are in dollars. */
export function currencyOfZone(zone: string): string {
  const [area, ...rest] = zone.split('/'), city = rest.at(-1) ?? '';
  for (const [cur, cities] of ZONES) if (cities.includes(city)) return cur;
  return area === 'Europe' ? 'EUR' : area === 'Australia' ? 'AUD' : 'USD';
}
const ZONES: [string, string[]][] = Object.entries({
  GBP: 'London Belfast Jersey Guernsey Isle_of_Man', CHF: 'Zurich Vaduz', CZK: 'Prague', DKK: 'Copenhagen Faroe', HUF: 'Budapest', ISK: 'Reykjavik', NOK: 'Oslo Longyearbyen', PLN: 'Warsaw',
  RON: 'Bucharest', SEK: 'Stockholm', TRY: 'Istanbul', EUR: 'Canary Madeira Azores Ceuta Nicosia Reunion Martinique Guadeloupe Cayenne',
  CAD: 'Toronto Montreal Vancouver Edmonton Calgary Winnipeg Halifax St_Johns Regina Moncton Whitehorse Yellowknife Iqaluit Glace_Bay Goose_Bay Swift_Current',
  MXN: 'Mexico_City Tijuana Monterrey Cancun Merida Chihuahua Hermosillo Mazatlan Ciudad_Juarez Matamoros Ojinaga Bahia_Banderas',
  BRL: 'Sao_Paulo Rio_Branco Manaus Fortaleza Recife Bahia Belem Cuiaba Campo_Grande Porto_Velho Boa_Vista Maceio Araguaina Santarem Noronha',
  JPY: 'Tokyo', KRW: 'Seoul', CNY: 'Shanghai Urumqi', HKD: 'Hong_Kong', TWD: 'Taipei', SGD: 'Singapore', MYR: 'Kuala_Lumpur Kuching', THB: 'Bangkok', PHP: 'Manila',
  IDR: 'Jakarta Pontianak Makassar Jayapura', INR: 'Kolkata Calcutta', ILS: 'Jerusalem Tel_Aviv', NZD: 'Auckland Chatham', ZAR: 'Johannesburg',
}).map(([c, s]) => [c, s.split(' ')]);
