/**
 * Blocks made from a datasheet: what the model said (src/ai/blockJob.ts) held against the pages, tried, drawn, and kept with
 * the part they stand on. A block of one's own is used as the program's are, and says on its sheet what it is.
 */
import { SchBuilder } from '../formats/synthetic/schBuilder';
import { SR } from '../model/sch';
import { linkedFootprints, partFootprint, partKey, partName, partSymbol, readPartFile, partFile, sameRecords, type PartPackage } from '../model/partPackage';
import { unzipSync } from '../formats/inflate';
import { zip } from '../formats/zip';
import type { FootprintDef } from '../formats/altium/pcblib';
import type { BlockAnswer, BlockFact, BlockInput } from '../ai/blockJob';
import type { PageText } from '../ai/jobs';
import { defaults, type Block, type Values } from './block';
import { compiled, differences, footprintFaults, lookJoined, wanted } from './check';
import { schFile } from './compose';
import { blockFrom, dataFaults, type BlockData } from './data';
import { drawFramed, footprintFor, framed, padsFor, sheetHead, settled } from './draw';
import { blockSymbol, loadBlockParts, setOwnParts } from './parts';
import { setOwnBlockList } from './shelf';

/** How a fact stands: its words are on the page it names; they are on another; they aren't in the datasheet; or it is no fact of the datasheet's but a choice. */
export type Standing = 'found' | 'elsewhere' | 'missing' | 'chosen';
export interface Fact extends BlockFact { standing: Standing; /** The page its words are on, where that isn't the one it named. */ on?: number }
export const OWN_FORMAT = 1;
export interface OwnBlock {
  format: number; data: BlockData; facts: Fact[];
  /** The datasheet it was read in: its name, its address ('' for a file) and its fingerprint. */
  sheet: { title: string; url: string; sha256: string; pages: number };
  made: { at: string; app: string; model: string }; part: PartPackage;
}

/* ── the words held against the pages ── */
const plain = (t: string): string => t.toLowerCase().replace(/[μµ]/g, 'u').replace(/[–—−]/g, '-').replace(/²/g, '2').replace(/[^a-z0-9.+-]+/g, ' ').replace(/(\d) (?=[munpk]?[avfhzw]\b)/g, '$1').trim();
/** Whether a page says these words: as they stand, or nearly all of them near one another (a table's row comes out of a PDF in odd orders). */
export function says(page: string, words: string): boolean {
  const p = plain(page), w = plain(words); if (!w) return false; if (p.includes(w)) return true;
  const t = w.split(' ').filter((x) => x.length > 1 || /\d/.test(x)); if (t.length < 2) return false;
  const on = p.split(' '), at = new Map<string, number[]>(); on.forEach((x, i) => { const l = at.get(x); if (l) l.push(i); else at.set(x, [i]); });
  const need = Math.ceil(t.length * 0.8), rare = [...new Set(t)].filter((x) => at.has(x)).sort((a, b) => at.get(a)!.length - at.get(b)!.length)[0]; if (!rare) return false;
  return at.get(rare)!.some((i) => { const near = new Set(on.slice(Math.max(0, i - 60), i + 60)); return t.filter((x) => near.has(x)).length >= need; });
}
export function proven(facts: BlockFact[], pages: PageText[]): Fact[] {
  const text = new Map(pages.map((p) => [p.page, p.text]));
  return facts.map((f) => {
    if (!f.page) return { ...f, standing: 'chosen' }; if (!f.words) return { ...f, standing: 'missing' };
    if (says(text.get(f.page) ?? '', f.words)) return { ...f, standing: 'found' };
    const on = pages.find((p) => says(p.text, f.words))?.page; return on ? { ...f, standing: 'elsewhere', on } : { ...f, standing: 'missing' };
  });
}

/* ── a block tried ── */
export const pinsOf = (p: PartPackage): { number: string; name: string; type: string }[] => {
  const types = new Map(p.record.pins.map((x) => [x.number, x.type]));
  return (partSymbol(p)?.bags ?? []).filter((b) => b.int('RECORD', -1) === SR.PIN).map((b) => { const number = b.get('DESIGNATOR') ?? ''; return { number, name: (b.get('NAME') ?? '').replace(/\\/g, ''), type: types.get(number) ?? '' }; });
};
/** What makes a part unfit to make a block of, in a sentence; '' for one that will do. */
export function unfit(p: PartPackage): string {
  const s = partSymbol(p), f = partFootprint(p); if (!s || !f) return 'Its symbol or its footprint can\'t be read.';
  if ((s.parts ?? 1) > 1) return `Its symbol is drawn in ${s.parts} parts: a block takes a symbol in one.`;
  const n = pinsOf(p); if (!n.length) return 'Its symbol has no pins.'; if (n.length > 100) return `It has ${n.length} pins: a block from a datasheet is for chips of up to 100.`;
  return linkedFootprints(s.bags).length ? '' : 'Its symbol has no footprint.';
}
/** Every face of a block worth trying: as it comes, and with each of its choices changed. */
const faces = (b: Block): Values[] => [{}, ...b.params.filter((p) => !p.auto).flatMap((p) => (p.choices ?? [true, false]).filter((c) => c !== p.default).map((c) => ({ [p.name]: c })))];
export interface Tried { faults: string[]; /** Its sheet, as it comes. */ file: Uint8Array | null; size: [number, number] }
/** A block drawn in every face and read again. Its part has to be known (withParts). */
export function tryBlock(d: BlockData, pins: { number: string; name: string }[]): Tried {
  const faults = dataFaults(d, pins); if (faults.length) return { faults, file: null, size: [0, 0] };
  const b = blockFrom(d); let file: Uint8Array | null = null, size: [number, number] = [0, 0];
  for (const v of faces(b)) {
    const val = defaults(b, v); let bytes: Uint8Array, c = b.make(val), drawn;
    try { c = settled(c); const f = framed(c, d.title), sheet = new SchBuilder(); sheet.add(sheetHead(f.w + 40, f.h + 40)); drawn = drawFramed(sheet, c, d.title, [20, 20]); bytes = schFile(sheet); if (!file) { file = bytes; size = [f.w + 40, f.h + 40]; } } catch (e) { faults.push(e instanceof Error ? e.message : String(e)); break; }
    // (a net that other blocks are joined to has its one pin here, seen by itself)
    const waits = new Set(c.ports.map((q) => q.net)), p = compiled(bytes, 'Block.SchDoc'), bad = [...differences(wanted(c), new Set(Object.keys(c.open)), drawn.pins.keys(), p), ...footprintFaults(p, padsFor), ...lookJoined(bytes, 'Block.SchDoc', p), ...p.messages.filter((m) => m.level === 'error' && !(m.kind === 'SinglePinNet' && [...waits].some((n) => m.message.startsWith(`Net ${n} has only one pin`)))).map((m) => `${m.message}.`)];
    for (const x of bad) if (!faults.includes(x)) faults.push(x);
  }
  return { faults, file, size };
}

/* ── the model asked, and asked again ── */
export const ROUNDS = 2;
export interface AskedBlock { value: BlockAnswer; usage: { in: number; out: number; cost: number | null }; model: string }
export interface MadeBlock { cannot: string; data: BlockData | null; facts: Fact[]; tried: Tried; rounds: number; put: string[][]; model: string; usage: AskedBlock['usage'] }
export const blockId = (mpn: string, taken: Iterable<string> = []): string => { const l = new Set(taken), base = `own-${partKey(mpn).toLowerCase()}`; let id = base; for (let k = 2; l.has(id); k++) id = `${base}-${k}`; return id; };
/** One block from beginning to end. `all`: the whole datasheet's text, which the words are looked for in. */
export async function makeBlock(input: BlockInput, o: { id: string; url: string; all: PageText[]; ask: (i: BlockInput) => Promise<AskedBlock>; say?: (what: string) => void }): Promise<MadeBlock> {
  await loadBlockParts();
  const usage = { in: 0, out: 0, cost: null as number | null }, put: string[][] = []; let next = input, best: MadeBlock | null = null;
  for (let round = 1; ; round++) {
    o.say?.(round === 1 ? 'Reading the datasheet' : `Putting ${put.at(-1)!.length === 1 ? 'a fault' : `${put.at(-1)!.length} faults`} right (round ${round})`);
    const r = await o.ask(next); usage.in += r.usage.in; usage.out += r.usage.out; if (r.usage.cost !== null) usage.cost = (usage.cost ?? 0) + r.usage.cost;
    if (r.value.cannot || !r.value.data) return best ?? { cannot: r.value.cannot || 'No block came back.', data: null, facts: [], tried: { faults: [], file: null, size: [0, 0] }, rounds: round, put, model: r.model, usage };
    const data: BlockData = { ...r.value.data, id: o.id, part: input.mpn, sources: { sheet: { title: `${input.maker || 'Datasheet'}, ${input.mpn}`, url: o.url } }, notes: [`Made from the datasheet of ${input.mpn}, not one of the program's own blocks: compare it with the datasheet.`] };
    o.say?.('Checking and drawing'); const tried = tryBlock(data, input.pins), here: MadeBlock = { cannot: '', data, facts: proven(r.value.facts, o.all), tried, rounds: round, put, model: r.model, usage };
    if (!best || tried.faults.length < best.tried.faults.length) best = here; best.rounds = round;
    if (!tried.faults.length || round > ROUNDS || JSON.stringify(put.at(-1)) === JSON.stringify(tried.faults)) return best;
    put.push(tried.faults); next = { ...input, previous: r.value.raw, faults: tried.faults };
  }
}

/* ── kept, and used ── */
/** The parts blocks of one's own stand on made known to the drawing: those the program carries anyway stay its own; a footprint of a name it has for another gets a name of its own. */
export async function withParts(parts: PartPackage[]): Promise<void> {
  await loadBlockParts(); setOwnParts([]); const names = new Map<string, FootprintDef>();
  setOwnParts(parts.filter((p) => !blockSymbol(p.record.mpn)).flatMap((p) => {
    const s = partSymbol(p), f = partFootprint(p); if (!s || !f) return [];
    const had = footprintFor(f.name) ?? names.get(f.name), name = had && !sameRecords(had.records, f.records) ? `${f.name} (${partName(p.record.mpn)})` : f.name, footprint = { ...f, name }; names.set(name, footprint);
    const bags = name === f.name ? s.bags : s.bags.map((b) => { if (b.int('RECORD', -1) !== SR.IMPLEMENTATION || b.get('MODELNAME') !== f.name) return b; const c = b.clone(); c.set('MODELNAME', name); c.set('MODELDATAFILEENTITY0', name); return c; });
    return [{ mpn: p.record.mpn, symbol: { libRef: s.libRef, bags }, footprint }];
  }));
}
/** The blocks of one's own as they are from now on. */
export async function useOwnBlocks(l: OwnBlock[]): Promise<void> { await withParts(l.map((o) => o.part)); setOwnBlockList(l.map((o) => blockFrom(o.data))); }

const FILE = 'block.json', PART = 'part.kpart';
export const BLOCK_EXT = '.kblock';
export function blockFile(o: OwnBlock): Uint8Array { const { part, ...rest } = o; return zip([{ name: FILE, bytes: new TextEncoder().encode(`${JSON.stringify(rest, null, 1)}\n`) }, { name: PART, bytes: partFile(part) }]); }
/** A block's file read: nothing in it is believed that doesn't pass the same checks as an answer. */
export async function readBlockFile(bytes: Uint8Array): Promise<OwnBlock> {
  let files: { name: string; bytes: Uint8Array }[]; try { files = unzipSync(bytes); } catch { throw new Error('Not a block file'); }
  const json = files.find((f) => f.name === FILE)?.bytes, kept = files.find((f) => f.name === PART)?.bytes; if (!json || !kept) throw new Error('Not a block file: it holds no block with its part');
  let o: Partial<OwnBlock>; try { o = JSON.parse(new TextDecoder().decode(json)) as Partial<OwnBlock>; } catch { throw new Error('Not a block file: its record can\'t be read'); }
  if (typeof o.format !== 'number' || o.format > OWN_FORMAT) throw new Error('This block file is from a later Konium Designer');
  const part = readPartFile(kept), d = soundData(o.data), text = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : ''), whole = (v: unknown): number => (Number.isInteger(v) ? v as number : 0), sheet = (o.sheet ?? {}) as Partial<OwnBlock['sheet']>, made = (o.made ?? {}) as Partial<OwnBlock['made']>;
  if (!d || d.part !== part.record.mpn || unfit(part)) throw new Error('This block file can\'t be used: its block and its part don\'t belong together');
  const out: OwnBlock = { format: OWN_FORMAT, data: d, part, facts: (Array.isArray(o.facts) ? o.facts : []).slice(0, 400).map((f): Fact => ({ what: text(f?.what, 300), page: whole(f?.page), words: text(f?.words, 300), standing: (['found', 'elsewhere', 'missing', 'chosen'] as const).find((s) => s === f?.standing) ?? 'missing', ...(whole(f?.on) ? { on: whole(f?.on) } : {}) })),
    sheet: { title: text(sheet.title, 300), url: /^https?:\/\//i.test(text(sheet.url, 600)) ? text(sheet.url, 600) : '', sha256: /^[0-9a-f]{64}$/.test(text(sheet.sha256, 64)) ? text(sheet.sha256, 64) : '', pages: whole(sheet.pages) }, made: { at: text(made.at, 40), app: text(made.app, 20), model: text(made.model, 80) } };
  return out;
}
/** A block's data from outside, taken field by field; null where it isn't one. */
function soundData(v: unknown): BlockData | null {
  const o = (v && typeof v === 'object' ? v : null) as Partial<BlockData> | null; if (!o) return null;
  const s = (x: unknown, n = 300): string => (typeof x === 'string' ? x.slice(0, n) : ''), n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : NaN), l = <T>(x: unknown, most: number, f: (y: Record<string, unknown>) => T): T[] => (Array.isArray(x) ? x.slice(0, most).map((y) => f((y && typeof y === 'object' ? y : {}) as Record<string, unknown>)) : []), pins = (x: unknown): string[] => (Array.isArray(x) ? x.slice(0, 120).map((y) => s(y, 12)).filter(Boolean) : []);
  const id = s(o.id, 60), part = s(o.part, 80); if (!/^own-[a-z0-9-]+$/.test(id) || !part) return null;
  const tie = (y: Record<string, unknown>) => ({ pin: s(y.pin, 12), to: s(y.to, 24), why: s(y.why), from: s(y.from, 120) });
  return {
    id, title: s(o.title, 60), does: s(o.does, 400), part, what: s(o.what, 120), sources: Object.fromEntries(Object.entries(o.sources ?? {}).slice(0, 6).map(([k, x]) => [s(k, 30), { title: s(x?.title), url: /^https?:\/\//i.test(s(x?.url, 600)) ? s(x?.url, 600) : '' }])),
    supplies: l(o.supplies, 8, (y) => ({ net: s(y.net, 24), pins: pins(y.pins), min: n(y.min), max: n(y.max), mean: n(y.mean), peak: n(y.peak), about: s(y.about), from: s(y.from, 120) })), ...(o.gives?.length ? { gives: l(o.gives, 3, (y) => ({ net: s(y.net, 24), pins: pins(y.pins), volts: n(y.volts), tol: n(y.tol), amps: n(y.amps), of: s(y.of, 24), drop: n(y.drop), ja: n(y.ja), about: s(y.about), from: s(y.from, 120) })) } : {}), ground: pins(o.ground),
    signals: l(o.signals, 120, (y) => ({ net: s(y.net, 24), pins: pins(y.pins), kind: (['input', 'output', 'both', 'line'] as const).find((k) => k === y.kind) ?? 'both', ...(s(y.wants) ? { wants: s(y.wants, 20) } : {}), about: s(y.about), ...(s(y.spare) ? { spare: s(y.spare) } : {}), ...(y.loose === true ? { loose: true } : {}), from: s(y.from, 120) })),
    ties: l(o.ties, 120, tie), ...(o.straps?.length ? { straps: l(o.straps, 6, (y) => ({ name: s(y.name, 20).toLowerCase().replace(/[^a-z0-9]/g, '') || 'choice', label: s(y.label, 160), pin: s(y.pin, 12), choices: l(y.choices, 4, (c) => ({ is: s(c.is, 40), to: s(c.to, 24), ...(Number.isInteger(c.add) ? { add: c.add as number } : {}) })), from: s(y.from, 120) })) } : {}),
    parts: l(o.parts, 40, (y) => ({ ref: /^(C|R|FB)\d{1,3}$/.test(s(y.ref, 6)) ? s(y.ref, 6) : 'C0', what: (['capacitor', 'resistor', 'ferrite'] as const).find((k) => k === y.what) ?? 'capacitor', value: n(y.value), ...(n(y.volts) > 0 ? { volts: n(y.volts) } : {}), ...(/^(X7R|X5R|C0G)$/.test(s(y.diel)) ? { diel: s(y.diel) } : {}), a: s(y.a, 24), b: s(y.b, 24), ...(s(y.near) ? { near: s(y.near, 12) } : {}), why: s(y.why), from: s(y.from, 120) })),
    open: l(o.open, 120, tie), ...(o.i2c ? { i2c: { address: n(o.i2c.address), khz: n(o.i2c.khz) || 400, ...(s(o.i2c.pull) ? { pull: s(o.i2c.pull, 24) } : {}) } } : {}), ...(o.heat === 'feels' || o.heat === 'hot' ? { heat: o.heat } : {}), mind: l(o.mind, 8, (y) => ({ text: s(y.text), from: s(y.from, 120) })), notes: l((o.notes ?? []).map((x) => ({ x })), 3, (y) => s(y.x)),
  };
}
