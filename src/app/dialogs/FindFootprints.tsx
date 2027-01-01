import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog, Grid } from '../Dialog';
import { closeDialog, showDialog } from './index';
import { BrowseFootprintsDialog } from './PcbModel';
import { FootprintPreview } from './FootprintPreview';
import { assignFootprints, footprintShelf } from '../findFootprints';
import { findAnywhere } from '../worldLibrary';
import type { Project } from '../state';
import type { SheetInput } from '../../model/compile';
import { fitOf, needsOf, offersFor, SIZES, usualSize, worthAsking, type Need, type Offer } from '../../model/findFootprints';
import { padNames, type PartPackage } from '../../model/partPackage';
import { footprintDoc } from '../../model/pcbLib';
import type { PcbPrim } from '../../model/pcb';
import { count } from '../../core/words';

interface Row { need: Need; offers: Offer[]; pick: number; on: boolean }
const NONE = -1, BROWSE = -2;
const keyOf = (o: Offer | undefined) => (o ? `${o.library}|${o.footprint.name}` : '');
/** R1, R2, R5 and 9 more. */
const named = (n: Need, most = 3) => { const l = n.parts.map((p) => p.ref || '?'); return l.length > most + 1 ? `${l.slice(0, most).join(', ')} and ${l.length - most} more` : l.join(', '); };
const primsOf = (o: Offer): PcbPrim[] => (o.footprint as { prims?: PcbPrim[] }).prims ?? footprintDoc(o.footprint.name, o.footprint.records).prims;
const soft = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t);
const fits = (o: Offer): string => (o.fit.missing.length ? `No pad for ${o.fit.missing.length > 3 ? count(o.fit.missing.length, 'pin') : `pin ${o.fit.missing.join(', ')}`}` : 'Every pin has a pad');

/**
 * Tools › Find Footprints: the parts that have none, those of a kind together, each with what it may take and why. What is sure is
 * ticked; the rest waits for a look at it.
 */
export function FindFootprintsDialog({ project, sheets }: { project: Project | null; sheets: SheetInput[] }) {
  const [all, setAll] = useState(false), needs = useMemo(() => needsOf(sheets, all), [sheets, all]);
  const [chip, setChip] = useState(() => usualSize(needs) || '0603'), [found, setFound] = useState<PartPackage[]>([]);
  const [own, setOwn] = useState<Map<string, Offer>>(new Map()), [picks, setPicks] = useState<Map<string, string>>(new Map()), [ticks, setTicks] = useState<Map<string, boolean>>(new Map());
  const [sel, setSel] = useState(0), [asking, setAsking] = useState(''), live = useRef(true); useEffect(() => () => { live.current = false; }, []);
  const shelf = useMemo(() => footprintShelf(found, chip), [found, chip]);
  const rows: Row[] = useMemo(() => needs.map((need) => { const mine = own.get(need.key), offers = [...(mine ? [mine] : []), ...offersFor(need, shelf).filter((x) => keyOf(x) !== keyOf(mine))], said = picks.get(need.key), pick = said === undefined ? (offers.length ? 0 : NONE) : offers.findIndex((x) => keyOf(x) === said), o = offers[pick]; return { need, offers, pick: o ? pick : NONE, on: !!o && (ticks.get(need.key) ?? (o.sound || !!mine)) }; }), [needs, shelf, own, picks, ticks]);
  const put = <T,>(m: Map<string, T>, k: string, v: T) => new Map(m).set(k, v), row = rows[sel], shown = row?.offers[row.pick];
  const unknown = needs.filter((n) => worthAsking(n) && !rows.find((r) => r.need === n)?.offers.some((o) => o.why === 'number'));
  const ask = async () => {
    const got: PartPackage[] = []; let wrong = '', n = 0; const todo = [...unknown]; setAsking(`Looking up ${count(todo.length, 'part number')}...`);
    const one = async () => { for (let x = todo.shift(); x && !wrong; x = todo.shift()) { try { const f = (await findAnywhere(x.value)).found; if (f) got.push(f.part); } catch (e) { wrong = (e as Error).message; } n++; if (live.current) setAsking(`Looking up part numbers: ${n} of ${unknown.length}...`); } };
    await Promise.all([one(), one(), one(), one()]); if (!live.current) return; setFound([...found, ...got]); setAsking(wrong || (got.length ? `${count(got.length, 'part')} found in the parts library` : 'The parts library has none of these numbers'));
  };
  const choose = (r: Row, v: number) => {
    if (v !== BROWSE) { setPicks(put(picks, r.need.key, keyOf(r.offers[v]))); setTicks(put(ticks, r.need.key, v !== NONE)); return; }
    showDialog(BrowseFootprintsDialog, { current: r.offers[r.pick]?.footprint.name ?? '', onOk: (f: { library: string; footprint: Offer['footprint'] }) => { const fit = fitOf(r.need.pins, padNames(f.footprint.records)), mine: Offer = { ...f, why: 'drawing', note: `Chosen here, from ${f.library}`, fit, sound: !fit.missing.length }; setOwn(put(own, r.need.key, mine)); setPicks(put(picks, r.need.key, keyOf(mine))); setTicks(put(ticks, r.need.key, true)); } });
  };
  const taken = rows.filter((r) => r.on && r.offers[r.pick]), parts = taken.reduce((n, r) => n + r.need.parts.length, 0), of = needs.reduce((n, x) => n + x.parts.length, 0);
  const accept = () => { if (!taken.length) return; closeDialog(); assignFootprints(project, sheets, taken.map((r) => ({ need: r.need, offer: r.offers[r.pick]! }))); };
  return (
    <Dialog title="Find Footprints" width={1040} height={640} onClose={closeDialog} onAccept={() => { accept(); return false; }} class="findfp"
      footer={<><span class="muted small" role="status">{asking || (of ? `${parts} of ${count(of, 'part')} ${of === 1 ? 'gets' : 'get'} a footprint` : '')}</span><span class="spacer" />
        <button class="btn default" disabled={!taken.length} onClick={accept}>Assign</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="findfp-top">
        <label for="findfp-chip">Chip parts that say no size</label>
        <select id="findfp-chip" value={chip} onChange={(e) => setChip((e.target as HTMLSelectElement).value)}><option value="">Leave them</option>{SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <button class="btn" disabled={!unknown.length || /^Looking/.test(asking)} title="Ask the parts library (and your company's, where you have one) for these part numbers: the numbers are all that is sent" onClick={() => void ask()}>{unknown.length ? `Look Up ${count(unknown.length, 'Part Number')}` : 'Look Up Part Numbers'}</button>
        <label class="findfp-all"><input type="checkbox" checked={all} onChange={(e) => { setAll((e.target as HTMLInputElement).checked); setSel(0); }} /> Parts that have a footprint too</label>
      </div>
      <div class="findfp-cols">
        <Grid rows={rows} sel={rows.length ? sel : null} onSel={setSel} empty={all ? 'No parts on the sheets' : 'Every part has a footprint'} rowClass={(r) => (r.on ? '' : 'off')}
          cols={[
            { label: '', width: '28px', get: (r: Row) => <input type="checkbox" checked={r.on} disabled={r.pick === NONE} aria-label={`Assign ${named(r.need)}`} onChange={(e) => setTicks(put(ticks, r.need.key, (e.target as HTMLInputElement).checked))} /> },
            { label: 'Parts', width: 'minmax(110px, 1.1fr)', get: (r) => <span title={named(r.need, 999)}>{named(r.need)}</span> },
            { label: 'Value', width: 'minmax(90px, 0.9fr)', get: (r) => <span title={r.need.value}>{r.need.value || <span class="muted">{r.need.libRef}</span>}</span> },
            { label: 'Pins', width: '44px', align: 'right', get: (r) => String(r.need.pins.length) },
            { label: 'Footprint', width: 'minmax(150px, 1.3fr)', get: (r) => <select value={String(r.pick)} aria-label={`Footprint of ${named(r.need)}`} onChange={(e) => choose(r, Number((e.target as HTMLSelectElement).value))}>
              {r.offers.map((o, i) => <option key={i} value={String(i)}>{o.footprint.name}</option>)}<option value={String(NONE)}>{r.offers.length ? 'None' : 'None found'}</option><option value={String(BROWSE)}>Browse...</option></select> },
            { label: 'Why', width: 'minmax(150px, 1.5fr)', get: (r) => { const o = r.offers[r.pick]; const t = o && (o.fit.missing.length ? `${fits(o)} (${soft(o.note)})` : o.note); return o ? <span title={t}>{t}</span> : <span class="muted">{r.need.guessed ? 'Its pins have no numbers in the drawing' : 'Nothing in reach goes by this'}</span>; } },
          ]} />
        <aside class="findfp-side" aria-label="The footprint chosen">
          <div class="findfp-pic">{shown ? <FootprintPreview prims={primsOf(shown)} size={238} /> : <span class="muted small">{row ? 'No footprint chosen' : ''}</span>}</div>
          {shown && row && <dl>
            <dt>Footprint</dt><dd title={shown.footprint.name}>{shown.footprint.name}</dd><dt>Library</dt><dd title={shown.library}>{shown.library}</dd>
            <dt>Pads</dt><dd class={shown.fit.missing.length ? 'error-text' : ''}>{fits(shown)}{shown.fit.spare.length ? `; ${shown.fit.spare.length > 3 ? count(shown.fit.spare.length, 'pad') : `pad ${shown.fit.spare.join(', ')}`} without a pin` : ''}</dd>
            {(row.need.guessed || shown.numbers) && <><dt>Pins</dt><dd>{shown.numbers ? `${[...shown.numbers].slice(0, 6).map(([a, b]) => (row.need.guessed ? `${row.need.pins.find((p) => p.number === a)?.name || a} is ${b}` : `${a} is ${b}`)).join(', ')}${shown.numbers.size > 6 ? ' ...' : ''}` : 'Their numbers were not in the drawing: check them'}</dd></>}
            {row.need.notes.length > 0 && <><dt>Beside it</dt><dd>{row.need.notes.join(', ')}</dd></>}
          </dl>}
        </aside>
      </div>
    </Dialog>
  );
}
