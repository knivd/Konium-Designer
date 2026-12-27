/**
 * File › Fabrication Outputs › Ready to Order, behind its panel (app/panels/OrderPanel.tsx) and the
 * command-line tool's `order`: gathers what model/orderCheck.ts goes by from the project as it
 * stands, asks the suppliers for stock when told to, writes the house's files and the report.
 */
import { signal } from '@preact/signals';
import type { PcbEditor } from '../editors/pcb/PcbEditor';
import type { OutputFile } from '../formats/gerber/gerber';
import { bomLines, linesByNumber } from '../model/activeBom';
import { defaultBomSetup } from '../model/bom';
import { runDrc } from '../model/drc';
import { drcSettings } from '../model/drcOptions';
import { forOutput } from '../model/duplicates';
import { checkAgainstProfile } from '../model/fabProfiles';
import { FAB_HOUSES } from '../model/fabSets';
import { BOARDS_MOST, orderRows, orderVerdict, profileFor, stockKey, stockQuestions, type OrderIn, type OrderRow, type OrderSetup, type StockAnswer, type StockQuestion } from '../model/orderCheck';
import { readBack } from '../model/orderFiles';
import { orderReportHtml } from '../formats/orderReport';
import { boardRotations, footprintTurns } from '../model/partRotations';
import { planPcbUpdate, type FootprintFinder } from '../model/pcbEco';
import type { PcbDocument } from '../model/pcb';
import { readVariants } from '../model/variants';
import { searchJlc } from '../platform/jlcSearch';
import { canSearch } from '../platform/supplierKeys';
import { searchSupplier } from '../platform/supplierSearch';
import { SUPPLIER_NAMES } from '../model/suppliers';
import { compileProject } from '../model/compile';
import { boardHouseFiles, billItems } from './outjobRun';
import { compileOptions, projectSheets } from './project';
import { bomDocOf, revision } from './reqFacts';
import { notify, tick, type Project } from './state';

declare const __APP_VERSION__: string;

export const defaultOrder = (): OrderSetup => ({ house: FAB_HOUSES[0]!.id, profile: '', assembly: true, boards: 5, variant: '' });

const key = (name: string) => `konium.order:${name}`;
export function readOrderSetup(name: string): OrderSetup {
  try {
    const raw = globalThis.localStorage?.getItem(key(name)), o = raw ? JSON.parse(raw) as Partial<OrderSetup> : null, d = defaultOrder();
    if (o && typeof o === 'object') return {
      house: FAB_HOUSES.some((h) => h.id === o.house) ? o.house! : d.house, profile: typeof o.profile === 'string' ? o.profile : '', assembly: o.assembly !== false,
      boards: Number.isInteger(o.boards) && o.boards! > 0 && o.boards! <= BOARDS_MOST ? o.boards! : d.boards, variant: typeof o.variant === 'string' ? o.variant : '' };
  } catch { /* nothing kept, or not to be read */ }
  return defaultOrder();
}
export function saveOrderSetup(name: string, o: OrderSetup): void {
  try { globalThis.localStorage?.setItem(key(name), JSON.stringify(o)); } catch { /* no room: it is only a convenience */ }
}

export interface OrderRun {
  setup: OrderSetup;
  board: string;
  /** What the rows were made from, kept so that the stock can be asked for without checking everything again. */
  from: OrderIn;
  rows: OrderRow[];
  files: OutputFile[]; notes: string[];
}

/** Rules a board can't be ordered without, whatever its own check leaves out. */
const ALWAYS = ['Clearance', 'ShortCircuit', 'UnRoutedNet', 'Width', 'HoleSize'];

/** Everything checked on a project's board as it stands. */
export function runOrder(p: Project | null, board: PcbDocument, setup: OrderSetup, find: FootprintFinder, stock: Map<string, StockAnswer> | null = null): OrderRun {
  const variant = p && setup.variant ? readVariants(p.prj).find((v) => v.name === setup.variant) ?? null : null;
  if (setup.variant && !variant) throw new Error(`There is no variant called ${setup.variant}`);
  const sheets = projectSheets(p), compiled = sheets.length ? compileProject(sheets, compileOptions(p)) : null;
  const doc = forOutput(board), profile = profileFor(setup.house, doc, setup.profile), { items, notFitted } = billItems(p, variant), bom = p ? bomDocOf(p) : null;
  const placed = new Set(doc.components.map((c) => c.designator)), notes: string[] = [];
  const rotations = boardRotations(doc, setup.house);
  const files = boardHouseFiles(p, board, setup.house, notes, variant).filter((f) => setup.assembly || f.bytes && /\.zip$/i.test(f.name));
  const from: OrderIn = {
    setup, doc, compiled, plan: compiled ? planPcbUpdate(compiled, board, find) : null,
    drc: runDrc(board, new Set([...drcSettings(board).batch, ...ALWAYS])),
    profile, fit: profile ? checkAgainstProfile(doc, profile) : null,
    lines: linesByNumber(bomLines(items.filter((it) => !notFitted.has(it.Designator ?? '') && placed.has(it.Designator ?? '')), bom ? { ...bom.setup, group: [] } : { ...defaultBomSetup(), group: ['Comment', 'Footprint'] }, bom)),
    stock, turns: footprintTurns(doc, rotations, (d) => !notFitted.has(d)), zero: rotations.zero, read: readBack(doc, files),
  };
  return { setup, board: board.name, from, rows: orderRows(from), files, notes };
}
/** The same run with the suppliers' answers in it. */
export const withStock = (r: OrderRun, stock: Map<string, StockAnswer>): OrderRun => { const from = { ...r.from, stock }; return { ...r, from, rows: orderRows(from) }; };

/** One number asked for. */
async function ask(q: StockQuestion, f: typeof fetch): Promise<StockAnswer> {
  if (q.at === 'jlc') { const h = (await searchJlc(q.spn, f))[0]; return h ? { found: true, stock: h.stock, library: h.library } : { found: false }; }
  if (!canSearch(q.at)) return { found: false, error: `${SUPPLIER_NAMES[q.at]} needs a key of your own: Preferences › Data Management › Suppliers` };
  const a = await searchSupplier(q.at, q.at === 'arrow' ? q.mpn || q.spn : q.spn, { exact: true, ...(q.at === 'arrow' ? { spn: q.spn } : {}) }, f), h = a.parts.find((x) => x.spn.toLowerCase() === q.spn.toLowerCase());
  return h ? { found: true, stock: h.stock, lifecycle: h.lifecycle } : { found: false };
}
/** Every number of a run asked for, one after another; a supplier that fails twice running is not asked further. */
export async function askStock(r: OrderRun, said: (text: string) => void = () => undefined, f: typeof fetch = fetch): Promise<Map<string, StockAnswer>> {
  const all = stockQuestions(r.setup.house, r.from.lines), out = new Map<string, StockAnswer>(), failed = new Map<string, { n: number; why: string }>();
  for (const [i, q] of all.entries()) {
    said(`Asking for ${i + 1} of ${all.length}…`);
    const bad = failed.get(q.at);
    if (bad && bad.n >= 2) { out.set(stockKey(q), { found: false, error: bad.why }); continue; }
    try { out.set(stockKey(q), await ask(q, f)); failed.delete(q.at); }
    catch (e) { const why = (e as Error).message; failed.set(q.at, { n: (bad?.n ?? 0) + 1, why }); out.set(stockKey(q), { found: false, error: why }); }
  }
  return out;
}

/** The report that goes beside the files: what was checked, what was found, what was looked at, and the files with their checksums. */
export async function orderReport(r: OrderRun, looked: ReadonlySet<string>, when = new Date()): Promise<OutputFile> {
  const stem = r.board.replace(/\.pcbdoc$/i, '');
  const sums = await Promise.all(r.files.map(async (f) => {
    const bytes = f.bytes ?? new TextEncoder().encode(f.text), sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
    return { name: f.name, size: bytes.length, sha256: [...sum].map((b) => b.toString(16).padStart(2, '0')).join('') };
  }));
  return { name: `${stem} - Ready to Order.html`, text: orderReportHtml({ board: r.board, run: r.from, rows: r.rows, looked, notes: r.notes, files: sums, when, version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '' }) };
}

/* ─── The panel's state ─── */

export interface PanelRun extends OrderRun { ed: PcbEditor; project: Project | null; rev: string; looked: ReadonlySet<string> }
export const orderRun = signal<PanelRun | null>(null);
export const orderBusy = signal<string | null>(null);
const revOf = (p: Project | null, ed: PcbEditor): string => `${p ? revision(p) : ''}|${ed.undo.revision}`;
/** The run that belongs to a board as it and its project now stand. */
export function currentOrder(ed: PcbEditor): PanelRun | null { const r = orderRun.value; return r && r.ed === ed && r.rev === revOf(r.project, ed) ? r : null; }

const busy = async (text: string, what: () => Promise<void>): Promise<void> => {
  if (orderBusy.value) return;
  orderBusy.value = text;
  // (the note is painted before the work, which holds the page)
  await new Promise<void>((r) => setTimeout(r, 30));
  try { await what(); } catch (e) { notify(`Ready to Order: ${(e as Error).message}`, 'error'); } finally { orderBusy.value = null; tick.value++; }
};
export const checkOrder = (p: Project | null, ed: PcbEditor, setup: OrderSetup, find: FootprintFinder): Promise<void> =>
  busy('Checking…', async () => {
    // (the suppliers' answers of a minute ago still hold for the same numbers)
    const had = orderRun.value?.ed === ed && orderRun.value.setup.house === setup.house ? orderRun.value.from.stock : null;
    orderRun.value = { ...runOrder(p, ed.doc, setup, find, had), ed, project: p, rev: revOf(p, ed), looked: new Set() };
  });
export const askOrderStock = (r: PanelRun): Promise<void> =>
  busy('Asking for stock…', async () => { const stock = await askStock(r, (t) => { orderBusy.value = t; }); if (orderRun.value === r) orderRun.value = { ...withStock(r, stock), ed: r.ed, project: r.project, rev: r.rev, looked: r.looked }; });
export function setLooked(r: PanelRun, id: string, on: boolean): void {
  const looked = new Set(r.looked); if (on) looked.add(id); else looked.delete(id);
  orderRun.value = { ...r, looked };
}
export { orderVerdict };
