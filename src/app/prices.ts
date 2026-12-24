/** The currency part prices are shown in (26.266): a BOM document's own, or until one is chosen in it, the user's. */
import { settings } from '../core/settings';
import { CURRENCIES, currencyOfZone, moneyText, convert, type PricesIn } from '../model/currency';
import { ratesNow } from '../platform/rates';
import type { BomDocument } from '../formats/altium/bomdoc';

/** Where this computer's clock is set for ('Europe/Prague'). */
export const placeZone = (): string => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''; } catch { return ''; } };
/** The currency of that place. */
export const placeCurrency = (): string => currencyOfZone(placeZone());
/** The currency chosen in Preferences, or this computer's place's. */
export const ownCurrency = (): string => (Object.hasOwn(CURRENCIES, settings.currency) ? settings.currency : placeCurrency());

export const bomPrices = (bd: Pick<BomDocument, 'currency' | 'currencySet'>): PricesIn => ({ currency: bd.currencySet ? bd.currency : ownCurrency(), rates: ratesNow() });

/** A price as it is shown: in the BOM's currency (≈ when converted, `title` then gives it as the supplier does), or its own where there is no rate. */
export function shownPrice(v: number | undefined, cur: string, m: PricesIn): { text: string; title?: string } {
  if (v === undefined) return { text: '—' };
  const c = convert(v, cur, m.currency, m.rates);
  if (c === undefined || cur === m.currency) return { text: moneyText(v, cur) };
  return { text: moneyText(c, m.currency, true), title: `${moneyText(v, cur)} as the supplier gives it` };
}
