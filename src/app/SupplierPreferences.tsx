/**
 * Preferences › Data Management › Suppliers (26.267): the user's own keys for the suppliers a BOM
 * document searches. Digi-Key and Mouser are searched without one; Farnell, TME, Arrow and LCSC only
 * with one. Kept in this browser only, apart from the settings, and changed at once (not on OK).
 */
import { useState } from 'preact/hooks';
import { SHARED, SUPPLIER_KEYS, SUPPLIER_NAMES, farnellStoreFor, type SupplierId } from '../model/suppliers';
import { KEYED, keysTick, setSupplierKeys, supplierKeys } from '../platform/supplierKeys';
import { searchSupplier } from '../platform/supplierSearch';
import { count } from '../core/words';
import { ownCurrency, placeZone } from './prices';

const TITLES: Partial<Record<SupplierId, string>> = { farnell: 'Farnell, Newark, element14' };

export function SupplierPreferences() {
  void keysTick.value;
  return <>{KEYED.map((id) => <SupplierKey key={id} id={id} />)}</>;
}

function SupplierKey({ id }: { id: SupplierId }) {
  const k = SUPPLIER_KEYS[id], kept = supplierKeys(id), name = SUPPLIER_NAMES[id];
  const [keys, setKeys] = useState<Record<string, string>>(() => kept ?? (id === 'farnell' ? { store: farnellStoreFor(placeZone(), ownCurrency()) } : {}));
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null), [busy, setBusy] = useState(false);
  const type = (part: string) => (e: Event) => { setKeys({ ...keys, [part]: (e.target as HTMLInputElement).value }); setSaid(null); };
  const whole = k.parts.every((p) => p.optional || keys[p.id]?.trim());
  const test = async () => {
    if (!setSupplierKeys(id, keys)) { setSaid({ text: 'That does not look like a whole key: letters, digits and signs only', bad: true }); return; }
    setBusy(true); setSaid({ text: `Kept. Searching ${name} for NE555…` });
    try {
      const a = await searchSupplier(id, 'NE555', { currency: ownCurrency() });
      setSaid(a.parts.length ? { text: `It works: ${count(a.parts.length, 'part')} found for NE555` } : { text: 'The key was taken, but nothing was found for NE555', bad: true });
    } catch (e) { setSaid({ text: (e as Error).message, bad: true }); }
    setBusy(false);
  };
  return (
    <fieldset class="pref-section sup-key" aria-label={name}>
      <legend>{TITLES[id] ?? name}</legend>
      <p class="pref-help">{kept ? 'Searched with your own key.' : SHARED.includes(id) ? 'Searched without a key of yours. With one:' : 'Searched once you give your own key:'}{!kept && ` ${k.gain}.`}</p>
      {k.parts.map((p) => (
        <label key={p.id} class="sup-row"><span>{p.label}</span>
          {p.options
            ? <select aria-label={`${name}: ${p.label}`} value={keys[p.id] ?? ''} onChange={(e) => setKeys({ ...keys, [p.id]: (e.target as HTMLSelectElement).value })}>{p.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            : p.secret
              ? <input aria-label={`${name}: ${p.label}`} type="password" autocomplete="off" value={keys[p.id] ?? ''} onInput={type(p.id)} />
              : <input aria-label={`${name}: ${p.label}`} placeholder={p.optional ? 'Optional' : undefined} autocomplete="off" spellcheck={false} value={keys[p.id] ?? ''} onInput={type(p.id)} />}
        </label>
      ))}
      {said ? <p class={`small${said.bad ? ' ai-error' : ''}`} role="status">{said.text}</p> : <p class="small muted">{k.how}.</p>}
      <div class="sup-acts">
        <button class="btn" disabled={!whole || busy} onClick={() => void test()}>Keep and Test</button>
        <button class="btn" disabled={!kept || busy} title="This browser forgets the key; it stays yours at the supplier" onClick={() => { setSupplierKeys(id, null); setKeys(id === 'farnell' ? { store: keys.store! } : {}); setSaid({ text: 'Forgotten' }); }}>Forget</button>
        <a href={k.at} target="_blank" rel="noopener noreferrer" title={k.how}>Get a key</a>
      </div>
    </fieldset>
  );
}
