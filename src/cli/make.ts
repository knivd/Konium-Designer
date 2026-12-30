/**
 * Prompt to Gerbers without its panel: whoever runs the tool chooses the blocks, a person or an agent of their own, and the
 * program does what it does for the panel. It joins the blocks, works out the values, draws the sheet, holds it against the
 * list, places and routes the board, checks it as Ready to Order does and writes the house's files, which it does only when
 * nothing stands in the way. No model is asked here and nothing is sent anywhere.
 */
import { DESIGN, HOW_CHOSEN, HOW_JOINED } from '../ai/designJob';
import { defaultOrder, orderReport, orderVerdict, runOrder } from '../app/orderRun';
import { footprintFinder } from '../app/eco';
import { makeBoard } from '../design/board';
import { BLOCKS } from '../design/blocks';
import { catalogue } from '../design/catalogue';
import { compose, type Composed } from '../design/compose';
import { blockLibrary } from '../design/library';
import { loadBlockParts } from '../design/parts';
import { defaults, readable, type Block } from '../design/block';
import { writePcbDoc } from '../formats/altium/pcbdoc';
import { addDocument, newPrjPcb } from '../formats/altium/prjpcb';
import { STATE_WORDS } from '../formats/orderReport';
import { save } from '../formats/registry';
import { FAB_HOUSES } from '../model/fabSets';
import type { OutputFile } from '../formats/gerber/gerber';
import { UsageError, type Target } from './host';
import { joinPath, type Io } from './io';
import { clean, compiled } from './look';

/* ─── blocks ─────────────────────────────────────────────────────────────────────────── */

const entries = (): Map<string, string> => new Map(catalogue().split('\n\n').map((t) => [t.slice(0, t.indexOf(':')), t]));
/** The chips a block is made of, by their makers' numbers. */
const chips = (b: Block): string => [...new Set(b.make(defaults(b)).parts.filter((p) => /^U\d/.test(p.ref) && typeof p.is === 'string').map((p) => p.is as string))].join(', ');
/** The blocks there are: a line for each without words, else those the words name or are found in, in full; `how` tells how they are joined. */
export function blocksText(words: string[]): string[] {
  if (!words.length) return [`${BLOCKS.length} circuit blocks. "blocks <name or word>" tells one in full, "blocks how" how they are joined and what a request looks like.`, ...BLOCKS.map((b) => { const c = chips(b); return `${b.id}: ${readable(b.title)}${c ? ` [${c}]` : ''}`; })];
  const all = entries(), out: string[] = [];
  for (const w of words.map((x) => x.toLowerCase())) {
    if (w === 'how') { out.push(HOW); continue; }
    if (w === 'all') { out.push(...all.values()); continue; }
    const hit = all.has(w) ? [all.get(w)!] : [...all].filter(([id, t]) => { const b = BLOCKS.find((x) => x.id === id); return `${id} ${t} ${b ? `${b.title} ${chips(b)}` : ''}`.toLowerCase().includes(w); }).map(([, t]) => t);
    if (!hit.length) out.push(`No block has "${clean(w)}" in it.`);
    for (const t of hit) if (!out.includes(t)) out.push(t);
  }
  return out.map(readable);
}

/** What an agent has to know to write a request. */
export const HOW = `${HOW_JOINED}

${HOW_CHOSEN}

What can't be built with them, and must not be: mains voltage on the board, or anything a person's life hangs on.

A request:
{"name": "Garden Watering", "uses": [
  {"block": "dc-in", "title": "12 V adapter", "values": {"v": 12}, "why": "The valve needs 12 V"},
  {"block": "buck-28v", "title": "3.3 V", "values": {"vout": 3.3}, "nets": {"VIN": "12V"}},
  {"block": "mcu-esp32-s3", "title": "Wi-Fi module", "values": {"usb": false}, "nets": {"TXD0": "TXD0", "RXD0": "RXD0", "IO5": "VALVE_ON"}},
  {"block": "header", "title": "Programming", "values": {"pins": "3V3 TXD0 RXD0 GND"}},
  {"block": "out-low-side", "title": "Valve", "values": {"iload": 0.5}, "nets": {"VLOAD": "12V", "OUT_ON": "VALVE_ON"}}]}
Beside "uses", all of it optional: "board": {"width": 60, "height": 40} in mm (as small as it fits without it), "layers": 2 or 4 (two, and four where two are not enough), "holes": false (an M3 hole in each corner without it), "house": "jlcpcb", "pcbway" or "generic".`;

/* ─── make ───────────────────────────────────────────────────────────────────────────── */

export interface Making { /** The sheet and its footprints alone. */ sheetOnly?: boolean; /** Write over what an earlier run made. */ replace?: boolean }
export interface MadeDesign {
  name: string; /** Every check passed and the files are written. */ ready: boolean;
  /** What is wrong with the list: nothing is written then. */
  faults: string[]; /** What a person has to decide. */ decide: string[]; know: string[];
  supplies: { net: string; volts: [number, number]; from: string; takes_mA: number; gives_mA: number | null }[];
  parts: { ref: string; part: string; block: string; why: string }[]; nets: number;
  board: { width_mm: number; height_mm: number; layers: number; vias: number; open: number; not_placed: string[]; rule_faults: number } | null;
  checks: { check: string; state: string; says: string; findings: string[] }[]; files: string[];
}
const milli = (a: number): number => Number((a * 1000).toPrecision(3));

export async function makeDesign(io: Io, request: unknown, dir: string, o: Making = {}, say: (s: string) => void = () => undefined): Promise<MadeDesign> {
  await loadBlockParts();
  const raw = (request && typeof request === 'object' && !Array.isArray(request) ? request : {}) as Record<string, unknown>;
  if (!Array.isArray(raw.uses) || !raw.uses.length) throw new UsageError('The request has no "uses": a list of blocks ("blocks how" tells what it looks like)');
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw new UsageError('The request has no "name": what the design is called');
  const a = DESIGN.check({ ...raw, questions: [], cannot: '' }, DESIGN.blank), house = String(raw.house ?? 'jlcpcb').toLowerCase(), layers = raw.layers === 2 || raw.layers === 4 ? raw.layers : 0;
  if (!FAB_HOUSES.some((h) => h.id === house)) throw new UsageError(`"house": ${clean(house)} is not one of ${FAB_HOUSES.map((h) => h.id).join(', ')}`);
  const c: Composed = compose(a.uses), out: MadeDesign = {
    name: a.name, ready: false, faults: c.faults, decide: c.heed, know: c.mind.flatMap((m) => m.what.map((w) => readable(`${m.who}: ${w.text}`))), nets: c.nets, board: null, checks: [], files: [],
    supplies: c.rails.map((r) => ({ net: r.net, volts: r.volts, from: r.who, takes_mA: milli(r.takes.mean), gives_mA: Number.isFinite(r.gives.mean) ? milli(r.gives.mean) : null })),
    parts: c.placed.flatMap((p) => p.parts.map((x) => ({ ref: x.ref, part: x.is || x.value, block: p.title, why: readable(x.why.text) }))),
  };
  if (c.faults.length || !c.file) return out;

  // The project, held as an opened one is, and then written
  const stem = a.name, names = [`${stem}.PrjPcb`, `${stem}.SchDoc`, `${stem}.PcbLib`, ...(o.sheetOnly ? [] : [`${stem}.PcbDoc`])], there = names.filter((n) => io.exists(joinPath(dir, n)));
  if (there.length && !o.replace) throw new UsageError(`${there.join(', ')} ${there.length === 1 ? 'is' : 'are'} there already: give another name or folder, or say that it is to be replaced`);
  const prj = newPrjPcb(names[0]!), files = new Map<string, { name: string; bytes: Uint8Array }>(), put = (name: string, bytes: Uint8Array): void => { addDocument(prj, name); files.set(name.toLowerCase(), { name, bytes }); };
  put(names[1]!, c.file); put(names[2]!, blockLibrary(c.file, names[2]!));
  const t: Target = { project: { id: 'cli', name: names[0]!, prj, files, folder: '' }, dir, from: 'project', messages: [] };
  let board = null, made: OutputFile[] = [];
  if (!o.sheetOnly) {
    const project = compiled(t)!, bad = project.messages.filter((m) => m.level === 'error'); if (bad.length) { out.faults = bad.map((m) => m.message); return out; }
    const find = footprintFinder(t.project), m = await makeBoard(c, project, find, names[3]!, { size: a.board.w ? [a.board.w, a.board.h] : undefined, holes: raw.holes !== false, layers, job: { cancelled: false, paused: false }, say });
    out.board = { width_mm: m.plan.w, height_mm: m.plan.h, layers: m.layers, vias: m.run?.vias ?? 0, open: m.open, not_placed: m.left, rule_faults: m.faults.length };
    board = m.doc; put(names[3]!, writePcbDoc(m.doc));
    say('Checking everything');
    // (no connections from here: whether the parts are in stock is for the program to ask)
    const r = runOrder(t.project, board, { ...defaultOrder(), house, assembly: true, variant: '' }, find), rows = r.rows.filter((x) => x.id !== 'stock'), end = orderVerdict(rows, new Set());
    out.checks = rows.map((x) => ({ check: x.title, state: STATE_WORDS[x.state], says: x.says, findings: x.findings.map((f) => f.message) })); out.ready = end.stops === 0;
    if (out.ready) made = [...r.files, await orderReport({ ...r, rows }, new Set())];
  }
  const write = (name: string, bytes: Uint8Array | string): void => { const at = joinPath(dir, name); io.write(at, bytes); out.files.push(at); };
  write(names[0]!, save(prj)); for (const f of files.values()) write(f.name, f.bytes);
  for (const f of made) write(`Project Outputs for ${stem}/${f.name}`, f.bytes ?? f.text);
  return out;
}

export function madeText(m: MadeDesign): string[] {
  const l: string[] = [], add = (head: string, lines: string[]): void => { if (lines.length) l.push(head, ...lines.map((x) => `  ${x}`)); };
  if (m.faults.length) { add(`${m.name}: ${m.faults.length === 1 ? 'a fault' : `${m.faults.length} faults`} in the list. Nothing was written: put ${m.faults.length === 1 ? 'it' : 'every one'} right and make it again.`, m.faults); return l; }
  l.push(`${m.name}: ${m.parts.length} parts, ${m.nets} nets; every pin accounted for, every supply reckoned.`);
  add('Supplies', m.supplies.map((r) => `${r.net}, ${Number(r.volts[0].toFixed(2))} to ${Number(r.volts[1].toFixed(2))} V from ${r.from}: ${r.takes_mA} mA taken${r.gives_mA === null ? '' : ` of ${r.gives_mA} mA`}`));
  if (m.board) l.push(`Board: ${m.board.width_mm} x ${m.board.height_mm} mm, ${m.board.layers} layers, ${m.board.open ? `${m.board.open} connections open` : 'every connection routed'}, ${m.board.vias} vias${m.board.not_placed.length ? `; no room for ${m.board.not_placed.join(', ')}` : ''}`);
  add('Checks', m.checks.flatMap((c) => [`${c.state.padEnd(12)} ${c.check}: ${c.says}`, ...(c.findings.length ? c.findings.slice(0, 12).map((f) => `  ${f}`) : [])]));
  add('For a person to decide', m.decide); add('To know', m.know);
  if (m.board) l.push(m.ready ? 'Nothing stands in the way of an order: the board house\'s files are written.' : 'Something has to be put right first, so no files for a board house were written.');
  add('Written', m.files); l.push('Read it through before it is made: the checks can\'t tell whether it suits the need.');
  return l;
}
