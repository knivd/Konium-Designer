/**
 * The day's exchange rates (26.266), for part prices given in another currency than a BOM document
 * is in: the European Central Bank's reference rates, asked of Konium's parts service
 * (konium.app/api/parts/rates) only when a price on show needs one, at most twice a day, and kept
 * in this browser so the last ones serve offline too.
 */
import { signal } from '@preact/signals';
import { mayConnect } from './network';
import { partsService } from './supplierSearch';
import { checkedRates, type Rates } from '../model/currency';

const KEY = 'konium.rates', FRESH = 12 * 3_600_000, AGAIN = 10 * 60_000;

function kept(): { rates: Rates | null; got: number } {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null') as { rates?: unknown; got?: unknown } | null;
    return { rates: checkedRates(v?.rates), got: Number(v?.got) || 0 };
  } catch { return { rates: null, got: 0 }; }
}
let got = 0, tried = 0, asking: Promise<Rates | null> | null = null, loaded = false;
const now$ = signal<Rates | null>(null);

/** The rates to hand (null: none yet). A signal's value: what reads it is drawn again when they come. */
export function ratesNow(): Rates | null {
  if (!loaded) { loaded = true; const k = kept(); got = k.got; now$.value = k.rates; }
  return now$.value;
}

/** The day's rates asked for, unless those to hand are recent, Offline is on, or it was tried a moment ago. */
export function ensureRates(f: typeof fetch = fetch, now = Date.now()): Promise<Rates | null> {
  const have = ratesNow();
  if ((have && now - got < FRESH && now >= got) || !mayConnect('parts') || (tried && Math.abs(now - tried) < AGAIN)) return asking ?? Promise.resolve(have);
  tried = now;
  asking = f(`${partsService()}/rates`, { headers: { Accept: 'application/json' } })
    .then(async (r) => (r.ok ? checkedRates(await r.json()) : null)).catch(() => null)
    .then((r) => {
      asking = null;
      if (!r) return now$.value;
      got = now; now$.value = r;
      try { globalThis.localStorage?.setItem(KEY, JSON.stringify({ rates: r, got })); } catch { /* private mode: asked again next time */ }
      return r;
    });
  return asking;
}

/** Rates set or forgotten (tests). */
export function setRates(r: Rates | null, when = Date.now()): void { loaded = true; got = r ? when : 0; tried = 0; asking = null; now$.value = r; }
