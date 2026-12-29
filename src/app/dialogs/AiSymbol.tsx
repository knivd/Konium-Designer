import { useMemo, useState } from 'preact/hooks';
import { LARGE_PART, PIN_TYPES, type PinType, type PinsRead, type SymbolPin, type Variant } from '../../ai/jobs';
import { SIDES, autoParts, buildSymbol, byNumber, partsOf, sidesOf, type MadeSymbol, type Side, type SymbolShape } from '../../ai/symbol';
import { countedPins } from '../../ai/pinsRead';
import { partLetter } from '../../model/sch';
import { SymbolPreview } from './PlacePart';
import { settings, updateSettings } from '../../core/settings';

/**
 * A variant's schematic symbol as the designer is shaping it: the pins as read (and edited), the
 * side each goes on, the symbol's name, description, designator prefix and the footprint it links.
 */
export interface SymbolDraft { read: PinsRead; sides: Side[]; name: string; description: string; footprint: string; /** Mils. */ pinLength: number }

export function newSymbolDraft(read: PinsRead, name: string, description: string, footprint = ''): SymbolDraft {
  // A large package the model put in no parts is divided here (the designer can undo it: One Part)
  const large = read.pins.length > LARGE_PART && read.kind !== 'connector' && !read.pins.some((p) => p.part);
  const r = large ? { ...read, pins: autoParts(read.pins) } : read;
  // What was asked of the symbol as a whole, else what it is by itself
  const w = r.look ?? {};
  return { read: r, sides: sidesOf(r), name: w.name ?? name, description: w.description ?? description, footprint, pinLength: w.pinLength ?? settings.aiPinLength };
}

/** What a draft's symbol is made with: its middle is the reference point. `over`: another name or footprint (a part kept under its part number). */
export const shapeOf = (d: SymbolDraft, over: Partial<SymbolShape> = {}): SymbolShape => ({
  name: d.name.trim() || 'Component', description: d.description, footprint: d.footprint.trim() || null, sides: d.sides, pinLength: d.pinLength / 10,
  ...(d.read.look?.width ? { width: d.read.look.width / 10 } : {}), ...(d.read.look?.height ? { height: d.read.look.height / 10 } : {}), ...over,
});
export const draftSymbol = (d: SymbolDraft): MadeSymbol => buildSymbol(d.read, shapeOf(d));

const TYPE_NAMES: Record<PinType, string> = { input: 'Input', output: 'Output', io: 'I/O', passive: 'Passive', power: 'Power', ground: 'Ground', oc: 'Open Collector', oe: 'Open Emitter', hiz: 'HiZ', nc: 'Not connected' };

/** What a designer should look at: the pin count against the variant's, pins and pads that don't meet, numbers twice. */
export function symbolChecks(d: SymbolDraft, v: Pick<Variant, 'pins'>, pads: string[] | null): { level: 'note' | 'warning' | 'error'; text: string }[] {
  const out: { level: 'note' | 'warning' | 'error'; text: string }[] = [];
  const nums = d.read.pins.map((p) => p.number);
  const twice = [...new Set(nums.filter((n, i) => nums.indexOf(n) !== i))];
  if (twice.length) out.push({ level: 'error', text: `Pin numbers used twice: ${twice.slice(0, 8).join(', ')}` });
  const counted = countedPins(d.read.pins);
  // Short of the package's count: said in numbers, not handed over as if whole
  if (v.pins && counted < v.pins) out.push({ level: 'warning', text: `${counted} of the package's ${v.pins} pins were read: ${v.pins - counted} ${v.pins - counted === 1 ? 'is' : 'are'} missing. Read Again may find ${v.pins - counted === 1 ? 'it' : 'them'} (another model, or the pin table's pages given in Instructions); a pin can also be added by hand below the table` });
  else if (v.pins && counted !== v.pins && counted !== v.pins + 1) out.push({ level: 'warning', text: `${counted} pins read for a ${v.pins}-pin package` });
  const parts = partsOf(d.read.pins);
  if (parts.names.length > 1) out.push({ level: 'note', text: `A symbol in ${parts.names.length} parts: ${parts.names.map((n, k) => `${partLetter(k + 1)} ${n} (${parts.of.filter((x) => x === k).length})`).join(', ')}` });
  if (pads) {
    const have = new Set(pads.map((p) => p.toUpperCase()));
    const noPad = nums.filter((n) => !have.has(n.toUpperCase()));
    const want = new Set(nums.map((n) => n.toUpperCase()));
    const noPin = [...new Set(pads)].filter((p) => p && !want.has(p.toUpperCase()));
    if (noPad.length) out.push({ level: 'warning', text: `Pins with no pad in the footprint: ${noPad.sort(byNumber).slice(0, 10).join(', ')}${noPad.length > 10 ? ' …' : ''}` });
    if (noPin.length) out.push({ level: 'warning', text: `Pads with no pin in the symbol: ${noPin.sort(byNumber).slice(0, 10).join(', ')}${noPin.length > 10 ? ' …' : ''}` });
    if (!noPad.length && !noPin.length) out.push({ level: 'note', text: 'Every pin has its pad in the footprint, and every pad its pin' });
  }
  if (d.pinLength % 100) out.push({ level: 'warning', text: `Pins ${d.pinLength} mil long end off the 100 mil grid: a wire meets them on a finer grid only` });
  if (!d.name.trim()) out.push({ level: 'error', text: 'The symbol needs a name' });
  if (d.read.notes) out.push({ level: 'note', text: d.read.notes });
  return out;
}

/**
 * The review of a variant's symbol: its name, description, designator prefix and footprint; the
 * pins (number, name, active low, type, side), editable; the symbol drawn as it will be; the checks.
 */
export function SymbolReview({ draft, onChange, checks }: { draft: SymbolDraft; onChange: (d: SymbolDraft) => void; checks: { level: string; text: string }[] }) {
  const made = useMemo(() => draftSymbol(draft), [draft]);
  const r = draft.read;
  const parts = useMemo(() => partsOf(r.pins), [r.pins]);
  const several = parts.names.length > 1;
  // The part shown in the preview (A, B …)
  const [shownPart, setShownPart] = useState(1);
  const part = Math.min(shownPart, parts.names.length);
  /** The pins without the places they were asked to be in: the sides are being laid out another way. */
  const free = (pins: SymbolPin[]) => pins.map(({ side: _side, row: _row, ...p }) => p);
  const setPin = (i: number, patch: Partial<SymbolPin>) => onChange({ ...draft, read: { ...r, pins: r.pins.map((p, j) => (j === i ? { ...p, ...patch } : p)) } });
  /** The pins put in parts another way: every side worked out again, as the parts decide them. */
  const withPins = (pins: SymbolPin[]) => { const read = { ...r, pins }; onChange({ ...draft, read, sides: sidesOf(read) }); };
  const addPin = () => onChange({ ...draft, read: { ...r, pins: [...r.pins, { number: '', name: '', activeLow: false, type: 'passive', group: '', description: '', ...(several ? { part: parts.names[part - 1] } : {}) }] }, sides: [...draft.sides, 'left'] });
  const removePin = (i: number) => onChange({ ...draft, read: { ...r, pins: r.pins.filter((_, j) => j !== i) }, sides: draft.sides.filter((_, j) => j !== i) });
  const setSide = (i: number, s: Side) => onChange({ ...draft, sides: draft.sides.map((x, j) => (j === i ? s : x)), read: r.pins[i]!.side ? { ...r, pins: r.pins.map((p, j) => (j === i ? { ...p, side: s } : p)) } : r });
  const field = (label: string, value: string, put: (v: string) => void) => (
    <label class="do-row"><span>{label}</span><input type="text" aria-label={label} value={value} onInput={(e) => put((e.target as HTMLInputElement).value)} /></label>
  );
  return (
    <div class="ai-symbol">
      <div class="ai-review">
        <div class="ai-review-form">
          <fieldset><legend>Symbol</legend>
            {field('Symbol name', draft.name, (name) => onChange({ ...draft, name }))}
            {field('Description', draft.description, (description) => onChange({ ...draft, description }))}
            {field('Designator prefix', r.prefix, (prefix) => onChange({ ...draft, read: { ...r, prefix: prefix.toUpperCase().replace(/[^A-Z]/g, '') } }))}
            {field('Footprint', draft.footprint, (footprint) => onChange({ ...draft, footprint }))}
            <label class="do-row" title="How long every pin is. On a 100 mil grid its end can be wired when the length is a multiple of 100. Kept for the next symbol"><span>Pin length (mil)</span>
              <input type="number" aria-label="Pin length" min={10} max={2000} step={50} list="ai-pin-lengths" value={draft.pinLength} onChange={(e) => {
                const n = Math.round(Number((e.target as HTMLInputElement).value) / 10) * 10;
                if (n >= 10 && n <= 2000) { updateSettings({ aiPinLength: n }); onChange({ ...draft, pinLength: n }); } else (e.target as HTMLInputElement).value = String(draft.pinLength);
              }} /></label>
            <datalist id="ai-pin-lengths">{[100, 200, 300, 400].map((n) => <option key={n} value={n} />)}</datalist>
          </fieldset>
        </div>
        <div class="ai-review-side">
          {several && (
            <div class="ai-symbol-parts" role="tablist" aria-label="Symbol part">
              {parts.names.map((n, k) => <button key={k} role="tab" aria-selected={part === k + 1} class={`btn${part === k + 1 ? ' on' : ''}`} title={`Part ${partLetter(k + 1)}: ${n}`} onClick={() => setShownPart(k + 1)}>{partLetter(k + 1)}</button>)}
              <span class="small muted">{parts.names[part - 1]}: {parts.of.filter((x) => x === part - 1).length} pins</span>
            </div>
          )}
          <div class="ai-symbol-preview"><SymbolPreview bags={made.bags} part={part} origin /></div>
          <ul class="ai-checks">{checks.map((c, i) => <li key={i} class={c.level}>{c.level === 'error' ? '✖ ' : c.level === 'warning' ? '⚠ ' : 'ℹ '}{c.text}</li>)}</ul>
        </div>
      </div>
      <fieldset><legend>Pins ({r.pins.length})</legend>
        <div class="sync-buttons">
          <button class="btn" title="Supplies on top, grounds below, inputs left, outputs right, the rest by group (a diode's anodes left, cathodes right)" onClick={() => { const read = { ...r, pins: free(r.pins) }; onChange({ ...draft, read, sides: sidesOf({ ...read, kind: r.kind === 'connector' || r.kind === 'passive' ? 'ic' : r.kind }) }); }}>Sides by Function</button>
          <button class="btn" title="Pins in number order down the sides" onClick={() => { const read = { ...r, pins: free(r.pins) }; onChange({ ...draft, read, sides: sidesOf({ ...read, kind: 'connector' }) }); }}>Sides by Number</button>
          <button class="btn" title="The symbol in several parts: supplies and grounds in parts of their own, the other pins by their groups" disabled={r.pins.length < 8} onClick={() => { setShownPart(1); withPins(autoParts(free(r.pins))); }}>Parts by Function</button>
          <button class="btn" title="The whole symbol in one part" disabled={!several} onClick={() => { setShownPart(1); withPins(r.pins.map(({ part: _gone, ...p }) => p)); }}>One Part</button>
        </div>
        <div class="ai-pads ai-pins"><table class="ai-variants">
          <thead><tr><th>Pin</th><th>Name</th><th title="Active low: drawn with an overbar">Low</th><th>Type</th><th>Side</th>{several && <th title="The part of the symbol the pin is drawn in">Part</th>}<th>Group</th><th>Function</th><th /></tr></thead>
          <tbody>{r.pins.map((p, i) => (
            <tr key={i}>
              <td><input type="text" aria-label={`Pin ${i + 1} number`} value={p.number} onInput={(e) => setPin(i, { number: (e.target as HTMLInputElement).value.trim() })} /></td>
              <td><input type="text" class="ai-pin-name" aria-label={`Pin ${i + 1} name`} value={p.name} onInput={(e) => setPin(i, { name: (e.target as HTMLInputElement).value })} /></td>
              <td class="al-center"><input type="checkbox" aria-label={`Pin ${i + 1} active low`} checked={p.activeLow} onChange={(e) => setPin(i, { activeLow: (e.target as HTMLInputElement).checked })} /></td>
              <td><select aria-label={`Pin ${i + 1} type`} value={p.type} onChange={(e) => setPin(i, { type: (e.target as HTMLSelectElement).value as PinType })}>
                {PIN_TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></td>
              <td><select aria-label={`Pin ${i + 1} side`} value={draft.sides[i]} onChange={(e) => setSide(i, (e.target as HTMLSelectElement).value as Side)}>
                {SIDES.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}</select></td>
              {several && <td><select aria-label={`Pin ${i + 1} part`} value={p.part && parts.names.includes(p.part) ? p.part : parts.names[0]} onChange={(e) => setPin(i, { part: (e.target as HTMLSelectElement).value })}>
                {parts.names.map((n, k) => <option key={n} value={n}>{partLetter(k + 1)} {n}</option>)}</select></td>}
              <td>{p.group}</td>
              <td class="small">{p.description}</td>
              <td><button class="btn ai-pin-remove" aria-label={`Remove pin ${p.number || i + 1}`} title="Remove this pin" onClick={() => removePin(i)}>×</button></td>
            </tr>))}</tbody>
        </table></div>
        <div class="sync-buttons"><button class="btn" title="A pin the reading missed: a row at the foot of the table, to fill in" onClick={addPin}>Add Pin</button></div>
      </fieldset>
    </div>
  );
}
