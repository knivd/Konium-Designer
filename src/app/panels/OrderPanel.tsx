/**
 * Ready to Order (File › Fabrication Outputs › Ready to Order): what is to be ordered, one button
 * that checks everything that decides it, and the answer: a line for each check with what it
 * found (a click goes to the place on the board or the sheet), and at the top of them go or no-go.
 * What only wants looking at is ticked as looked at; the house's files and a report are written
 * from here. The checks themselves are in model/orderCheck.ts.
 */
import { signal } from '@preact/signals';
import { Icon } from '../icons';
import { SectionHead, Tool } from './kv';
import { active, docs, projects, replaceMessages, tick } from '../state';
import { crossProbe } from '../project';
import { footprintFinder } from '../eco';
import { showDialog } from '../dialogs';
import { showPanel } from '../dock/store';
import { deliverOutputs } from '../dialogs/Outputs';
import { PartRotationsDialog } from '../dialogs/PartRotations';
import { saveFileAs } from '../../platform/fs';
import { PcbEditor } from '../../editors/pcb/PcbEditor';
import { PcbLibEditor } from '../../editors/pcb/PcbLibEditor';
import { count } from '../../core/words';
import { FAB_PROFILES } from '../../model/fabProfiles';
import { FAB_HOUSES } from '../../model/fabSets';
import { BOARDS_MOST, orderVerdict, profileFor, stockQuestions, type OrderFinding, type OrderRow, type OrderSetup, type OrderState } from '../../model/orderCheck';
import { readVariants } from '../../model/variants';
import { STATE_WORDS } from '../../formats/orderReport';
import { askOrderStock, checkOrder, currentOrder, orderBusy, orderReport, orderRun, readOrderSetup, saveOrderSetup, setLooked, type PanelRun } from '../orderRun';

const forms = new Map<string, OrderSetup>(), changed = signal(0), opened = signal<string | null>(null);
const STATE_ICON: Record<OrderState, string> = { pass: 'orderPass', look: 'orderLook', stop: 'orderStop' };
/** The most found by one check that is listed: past it, how many more there are. */
const LISTED = 200;

export function OrderPanel() {
  void tick.value; void changed.value; void orderRun.value;
  const od = active.value, e = od?.editor, kept = orderRun.value;
  if (kept && !orderBusy.value && !docs.value.some((d) => d.editor === kept.ed)) queueMicrotask(() => { if (orderRun.value === kept) orderRun.value = null; });
  if (!od || !(e instanceof PcbEditor) || e instanceof PcbLibEditor) return <p class="panel-empty">Open a board to see whether it is ready to order.</p>;
  const p = projects.value.find((x) => x.id === od.projectId) ?? null, variants = p ? readVariants(p.prj).map((v) => v.name) : [];
  let f = forms.get(od.id);
  if (!f) { f = readOrderSetup(od.name); forms.set(od.id, f); }
  const set = (patch: Partial<OrderSetup>) => { const next = { ...f!, ...patch }; forms.set(od.id, next); saveOrderSetup(od.name, next); changed.value++; };
  const setup: OrderSetup = { ...f, variant: variants.includes(f.variant) ? f.variant : '' };
  const profile = profileFor(setup.house, e.doc, setup.profile), busy = orderBusy.value;
  const same = (r: PanelRun) => JSON.stringify(r.setup) === JSON.stringify(setup), now = currentOrder(e), run = now && same(now) ? now : null, stale = !run && kept?.ed === e;
  const house = FAB_HOUSES.find((h) => h.id === setup.house)!.label;

  const show = (i: OrderFinding) => {
    if (i.refs?.length) { crossProbe(i.refs, p); return; }
    if (i.violation) { e.showViolation(i.violation); return; }
    const keys = e.doc.components.filter((c) => i.parts?.includes(c.designator)).flatMap((c) => e.componentKeys(c.index));
    if (!keys.length) return;
    e.select(keys);
    const b = e.boundsOf(keys); if (b) e.zoomToBox(b, 2_000_000);
  };
  const shows = (i: OrderFinding) => !!i.refs?.length || !!i.violation || !!i.parts?.some((d) => e.doc.components.some((c) => c.designator === d));
  const write = async (r: PanelRun) => {
    const ok = await deliverOutputs(p, od.name, `Files For ${house}`, [...r.files, await orderReport(r, r.looked)]);
    if (ok === false || !r.notes.length) return;
    replaceMessages(`Board-House Files: ${house}`, r.notes.map((message) => ({ doc: od.name, level: 'warn' as const, message })));
    showPanel('messages');
  };
  const report = async (r: PanelRun) => { const t = await orderReport(r, r.looked); await saveFileAs(t.name, new TextEncoder().encode(t.text)); };

  const line = (r: PanelRun, x: OrderRow) => {
    const open = opened.value === x.id, looked = r.looked.has(x.id);
    const asks = x.id === 'stock' ? stockQuestions(r.setup.house, r.from.lines).length : 0;
    return (
      <li key={x.id} class={`ord-row ${x.state}${looked ? ' looked' : ''}`}>
        <span class="ord-state" title={looked ? 'Looked at' : STATE_WORDS[x.state]}><Icon name={looked ? 'orderPass' : STATE_ICON[x.state]} /></span>
        <div class="ord-what">
          <b>{x.title}</b>
          <span>{x.says}</span>
          {(x.findings.length > 0 || asks > 0 || x.id === 'rotations' || x.state === 'look') && (
            <div class="ord-acts">
              {x.findings.length > 0 && <button class="linklike" aria-expanded={open} onClick={() => { opened.value = open ? null : x.id; }}>{open ? 'Hide' : `Show ${x.findings.length === 1 ? 'it' : `all ${x.findings.length}`}`}</button>}
              {asks > 0 && <button class="linklike" disabled={!!busy} title={`Asks for ${count(asks, 'part number')}: the numbers are all that is sent`} onClick={() => void askOrderStock(r)}>{r.from.stock ? 'Ask again' : 'Ask for stock'}</button>}
              {x.id === 'rotations' && <button class="linklike" onClick={() => showDialog(PartRotationsDialog, { ed: e, house: setup.house })}>Part Rotations...</button>}
              {x.state === 'look' && <label class="ord-looked"><input type="checkbox" checked={looked} onChange={(ev) => setLooked(r, x.id, (ev.target as HTMLInputElement).checked)} />Looked at</label>}
            </div>
          )}
          {open && x.findings.length > 0 && (
            <ul class="pw-issues" aria-label={x.title}>
              {x.findings.slice(0, LISTED).map((i, n) => <li key={n}>{shows(i) ? <button class="linklike" onClick={() => show(i)}>{i.message}</button> : <span>{i.message}</span>}</li>)}
              {x.findings.length > LISTED && <li><span class="muted">{`and ${x.findings.length - LISTED} more`}</span></li>}
            </ul>
          )}
        </div>
      </li>
    );
  };
  const end = run ? orderVerdict(run.rows, run.looked) : null;
  return (
    <div class="panel-body powerpanel orderpanel">
      <section aria-label="Order">
        <SectionHead title="Order" />
        <label class="pw-field">Board house <select aria-label="Board house" value={setup.house} onChange={(ev) => set({ house: (ev.target as HTMLSelectElement).value })}>
          {FAB_HOUSES.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</select></label>
        <label class="pw-field" title="The published limits the board is held to">Service {setup.house === 'generic'
          ? <select aria-label="Service" value={setup.profile} onChange={(ev) => set({ profile: (ev.target as HTMLSelectElement).value })}>
            <option value="">(none: the board's own rules)</option>
            {FAB_PROFILES.filter((x) => !/^(jlcpcb|pcbway)/.test(x.id)).map((x) => <option key={x.id} value={x.id}>{`${x.name}, ${x.service}`}</option>)}</select>
          : <span class="ord-field">{profile?.service}</span>}</label>
        <label class="pw-field">Boards <input aria-label="Boards" type="number" min={1} max={BOARDS_MOST} step={1} value={setup.boards}
          onChange={(ev) => { const el = ev.target as HTMLInputElement, n = Math.round(Number(el.value)); if (n >= 1 && n <= BOARDS_MOST) set({ boards: n }); else el.value = String(setup.boards); }} /></label>
        <label class="pw-field">Made as <select aria-label="Made as" value={setup.assembly ? 'assembled' : 'bare'} onChange={(ev) => set({ assembly: (ev.target as HTMLSelectElement).value === 'assembled' })}>
          <option value="assembled">Assembled boards</option><option value="bare">Bare boards</option></select></label>
        {variants.length > 0 && setup.assembly && <label class="pw-field">Variant <select aria-label="Variant" value={setup.variant} onChange={(ev) => set({ variant: (ev.target as HTMLSelectElement).value })}>
          <option value="">(none: every part)</option>{variants.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>}
      </section>
      <div class="pw-run">
        <button class="btn default" disabled={!!busy} onClick={() => void checkOrder(p, e, setup, footprintFinder(p))}><Icon name="kpStart" />Check Everything</button>
        <span class="muted small" role="status">{busy ?? (stale ? 'Changed since the check: check again.' : '')}</span>
      </div>
      {!run && !stale && !busy && <p class="muted small">Checks the schematic, the board against it, the routing, the design rules, what the house can make, the bill of materials, stock and how the parts are turned, then writes the house's files and reads them back.</p>}
      {run && end && (
        <section aria-label="Result" class="ord-result">
          <SectionHead title="Result"><Tool icon="anReport" label="Report..." title="Report: what was checked and what was found, as a page to keep or send" onClick={() => void report(run)} /></SectionHead>
          <p class={`ord-end ${end.stops ? 'stop' : end.looks ? 'look' : 'pass'}`} role="status"><Icon name={end.stops ? 'orderStop' : end.looks ? 'orderLook' : 'orderPass'} size={18} /><span>{end.says}</span></p>
          <ul class="ord-rows">{run.rows.map((x) => line(run, x))}</ul>
          <div class="pw-run">
            <button class={`btn${end.go ? ' default' : ''}`} disabled={!!busy} title={`${run.files.map((x) => x.name).join(', ')} and the report`} onClick={() => void write(run)}><Icon name="getDownload" />Write the Files</button>
            <span class="muted small">{`${count(run.files.length, 'file')} for ${setup.house === 'generic' ? 'the house' : house}, and the report.`}</span>
          </div>
        </section>
      )}
    </div>
  );
}
