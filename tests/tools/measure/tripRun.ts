/**
 * The round trips made and scored (trips.ts), with Konium's own designs: the demo project (three
 * sheets and a board, the one File › Open Demo opens), the showcase project (four sheets and a
 * routed six-layer board, made by tests/tools/showcase) and the measuring board of 1,000 objects.
 *
 *  - The program's own files: each document read, every part of it written anew from what was
 *    read, and read again. What was read is set beside what was read the second time, object by
 *    object, and the file written is set beside the same file written once more, byte by byte.
 *  - KiCad's files: the design as a KiCad project, read by the program and written back as a
 *    KiCad project, and the two projects set side by side (tests/tools/kicadRoundTrip.ts: the
 *    board, the schematics, the symbols in them, the project's settings, KiCad's uuids).
 *
 *  - To KiCad's files and back into the project: the design written as a KiCad project with itself
 *    beside it (Way back: src/formats/kicad/back.ts), KiCad's files written anew as another program
 *    might (every list on lines of its own, a symbol's drawing in another order), and imported.
 *
 * A fourth trip is a finding tool and is not kept with the numbers (--through): the same without
 * the project going along. KiCad's files have no place for some of what a design holds, so that
 * trip is not one that can come back whole.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load, save } from '../../../src/formats/registry';
import { writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { readPrjPcb, iniGet, projectParameters } from '../../../src/formats/altium/prjpcb';
import { exportKicad } from '../../../src/formats/kicad/export';
import { importKicad } from '../../../src/formats/kicad/project';
import { isList, parseSexpr, val, writeSexpr, type SList } from '../../../src/formats/kicad/sexpr';
import { toWNode } from '../../../src/formats/kicad/kept';
import type { OwnFiles } from '../../../src/formats/kicad/back';
import { packed } from '../../../src/formats/exporters';
import { demoFiles } from '../../../src/formats/synthetic/demo';
import { bytesEqual } from '../../../src/formats/bin';
import type { PcbDocument } from '../../../src/model/pcb';
import type { SchDocument } from '../../../src/model/sch';
import { measureBoard } from './board';
import { boardBags, boardShift, compare, sheetBags, type Trip, type TripRow } from './trips';

export interface Design { name: string; what: string; prj?: { name: string; bytes: Uint8Array }; sheets: { name: string; bytes: Uint8Array }[]; board?: { name: string; bytes: Uint8Array } }

/** Konium's own designs, as files. */
export function designs(): Design[] {
  const demo = demoFiles();
  const pick = (fs: { name: string; bytes: Uint8Array }[], n: string) => fs.find((f) => f.name === n)!;
  const out: Design[] = [{ name: 'Demo', what: 'the demo project: three sheets and a two-layer board', prj: pick(demo, 'Demo.PrjPcb'), sheets: demo.filter((f) => /\.SchDoc$/i.test(f.name)), board: pick(demo, 'Demo.PcbDoc') }];
  // The showcase project is made by its own tool (about a minute: its board is routed)
  const dir = mkdtempSync(join(tmpdir(), 'konium-showcase-'));
  try {
    const r = spawnSync(process.execPath, ['node_modules/.bin/vite-node', 'tests/tools/showcase/main.ts', dir], { encoding: 'utf8', timeout: 600_000, killSignal: 'SIGKILL', stdio: ['ignore', 'ignore', 'ignore'] });
    if (r.status === 0) {
      const file = (n: string) => ({ name: n, bytes: new Uint8Array(readFileSync(join(dir, n))) });
      const names = readdirSync(dir);
      out.push({ name: 'Showcase', what: 'the showcase project: four sheets and a routed six-layer board', prj: file('Showcase.PrjPcb'), sheets: names.filter((n) => /\.SchDoc$/i.test(n)).sort().map(file), board: { ...file('Showcase-routed.PcbDoc'), name: 'Showcase.PcbDoc' } });
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  out.push({ name: 'Measuring board', what: 'the measuring board of about 1,000 objects', sheets: [], board: { name: 'Measure.PcbDoc', bytes: writePcbDoc(measureBoard(1000)) } });
  return out;
}

export const OWN = 'Its own files, read and written anew', KICAD = 'KiCad\'s files, read and written back', BACK = 'To KiCad\'s files and back into the project';

/** The program's own files: each document read, written anew in every part, and read again. */
function ownTrip(d: Design): Trip {
  const a: ReturnType<typeof boardBags> = [], b: typeof a = [], notes: string[] = [];
  let files = 0, identical = 0;
  const anew = (bytes: Uint8Array, name: string) => {
    const doc = load(bytes, name) as SchDocument | PcbDocument;
    // (a board keeps the parts of its file it has not changed: here every part is written from what was read)
    if (doc.kind === 'PcbDoc') for (const k of doc.streams.keys()) doc.dirty.add(k);
    return { doc, bytes: save(doc) };
  };
  for (const f of [...d.sheets, ...(d.board ? [d.board] : [])]) {
    const first = anew(f.bytes, f.name), second = anew(first.bytes, f.name);
    files++;
    if (bytesEqual(first.bytes, second.bytes)) identical++;
    if (first.doc.kind === 'PcbDoc' && second.doc.kind === 'PcbDoc') { a.push(...boardBags(first.doc)); b.push(...boardBags(second.doc)); }
    if (first.doc.kind === 'SchDoc' && second.doc.kind === 'SchDoc') { a.push(...sheetBags(first.doc)); b.push(...sheetBags(second.doc)); }
  }
  notes.push(`files that come out byte for byte the same when written a second time: ${identical} of ${files}`);
  return { design: d.name, trip: OWN, rows: compare(a, b), notes };
}

/** The design as a KiCad project, as the program writes one. */
function asKicad(d: Design, own?: OwnFiles) {
  const sheets = d.sheets.map((f) => ({ name: f.name, doc: load(f.bytes, f.name) as SchDocument }));
  const board = d.board ? (load(d.board.bytes, d.board.name) as PcbDocument) : undefined;
  const prj = d.prj ? readPrjPcb(d.prj.bytes, d.prj.name) : undefined;
  return { sheets, board, out: exportKicad({ own, name: d.name.replace(/\s+/g, '_'), sheets, board, hierarchyMode: prj ? Number(iniGet(prj, 'Design', 'HierarchyMode') ?? 0) : 0, variables: prj ? projectParameters(prj) : [] }) };
}

interface Counts { total: number; same: number; changed: number; lost: number; added: number }
interface ToolSummary { board?: TripRow[]; schematics?: TripRow[]; shift?: [number, number]; nets?: { onPads: number; kept: number; renamed: number }; sheets?: [number, number]; symbols?: Counts; settings?: Counts; uuids?: Record<string, [number, number]>; messages?: number }

/** KiCad's files: the KiCad project read by the program and written back, the two projects compared by the tool that does that. */
function kicadTrip(d: Design): Trip {
  const dir = mkdtempSync(join(tmpdir(), 'konium-kicad-'));
  try {
    const { out } = asKicad(d);
    for (const f of out.files) { const p = join(dir, 'in', f.path); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.bytes); }
    const json = join(dir, 'counts.json');
    const r = spawnSync(process.execPath, ['node_modules/.bin/vite-node', 'tests/tools/kicadRoundTrip.ts', '--', join(dir, 'in'), '--json', json], { encoding: 'utf8', timeout: 600_000, killSignal: 'SIGKILL', stdio: ['ignore', 'ignore', 'ignore'] });
    if (r.status !== 0) return { design: d.name, trip: KICAD, rows: [], notes: [`the comparing stopped (${r.signal ?? `status ${r.status}`})`] };
    const t = JSON.parse(readFileSync(json, 'utf8')) as ToolSummary;
    const named = (of: string, rows: TripRow[] = []) => rows.map((x) => ({ ...x, kind: `${of}: ${x.kind}` }));
    const one = (kind: string, c?: Counts): TripRow[] => (c ? [{ kind, before: c.total, after: c.total - c.lost + c.added, same: c.same, changed: c.changed, lost: c.lost, added: c.added, examples: [] }] : []);
    const rows = [...named('Board', t.board), ...named('Schematic', t.schematics), ...one('Symbols in the schematics', t.symbols), ...one('Project settings', t.settings)];
    const notes: string[] = [];
    const n = (v: number) => v.toLocaleString('en-GB');
    if (t.nets) notes.push(`net names kept: ${n(t.nets.kept)} of ${n(t.nets.onPads)}`);
    const ids = Object.values(t.uuids ?? {}).reduce((x, [k, n]) => [x[0]! + k, x[1]! + n], [0, 0]);
    if (ids[1]) notes.push(`KiCad's own identifiers (uuids) kept: ${n(ids[0]!)} of ${n(ids[1]!)}`);
    if (t.shift && d.board) notes.push(t.shift[0] || t.shift[1] ? `the board comes back moved on its page by ${t.shift[0]}, ${t.shift[1]} mm` : 'the board comes back where it was on its page');
    if (t.messages) notes.push(`${t.messages} warnings on the way`);
    return { design: d.name, trip: KICAD, rows, notes };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The text of a KiCad file as another program might write it: its lists laid out otherwise, a library symbol's pins and drawing the other way round, a board's edge drawn from its other end. */
export function anotherHand(text: string): string {
  const root = parseSexpr(text);
  const turn = (n: SList, inSymbols: boolean): void => {
    const symbols = inSymbols || n.k === 'lib_symbols';
    const at = n.items.flatMap((x, i) => (isList(x) && (symbols ? ['pin', 'polyline', 'rectangle', 'circle', 'arc', 'text'].includes(x.k) : (x.k === 'gr_line' || x.k === 'gr_arc') && val(x, 'layer') === 'Edge.Cuts') ? [i] : []));
    const items = at.map((i) => n.items[i]!).reverse();
    at.forEach((i, k) => { n.items[i] = items[k]!; });
    for (const x of n.items) if (isList(x)) turn(x, symbols);
  };
  turn(root, false);
  return `${writeSexpr(toWNode(root)).replace(/"(?:[^"\\]|\\.)*"| \(/g, (m) => (m === ' (' ? '\n(' : m))}\n`;
}

/** To KiCad's files and back into the project, which goes along. */
export async function backTrip(d: Design): Promise<Trip> {
  const { sheets, board, out } = asKicad(d, { project: d.prj ?? null, others: [] });
  const files = (await packed(out)).files.map((f) => (/\.kicad_(sch|pcb)$/i.test(f.path) ? { path: f.path, bytes: new TextEncoder().encode(anotherHand(new TextDecoder().decode(f.bytes))) } : f));
  const docs = (await importKicad(files)).projects[0]?.documents ?? [];
  const a: ReturnType<typeof boardBags> = [], b: typeof a = [];
  let same = 0;
  const all = [...d.sheets, ...(d.board ? [d.board] : [])];
  for (const f of all) {
    const came = docs.find((x) => x.name === f.name);
    const was = f.name === d.board?.name ? board! : sheets.find((s) => s.name === f.name)!.doc, now = came ? load(came.bytes, f.name) as SchDocument | PcbDocument : null;
    // (the file as the program writes the document: what it was read from may be another program's)
    if (came && bytesEqual(came.bytes, save(was))) same++;
    if (was.kind === 'PcbDoc') { a.push(...boardBags(was)); if (now?.kind === 'PcbDoc') b.push(...boardBags(now)); } else { a.push(...sheetBags(was, f.name)); if (now?.kind === 'SchDoc') b.push(...sheetBags(now, f.name)); }
  }
  return { design: d.name, trip: BACK, rows: compare(a, b), notes: [`files that come back byte for byte: ${same} of ${all.length}`] };
}

/** A finding tool, not kept with the numbers: the design written as a KiCad project and read back into the program's own files. */
export async function throughKicad(d: Design): Promise<Trip> {
  const { sheets, board, out } = asKicad(d);
  const imported = await importKicad(out.files);
  const proj = imported.projects[0];
  const notes: string[] = [`${out.files.length} KiCad files written`];
  if (!proj) return { design: d.name, trip: 'Through KiCad\'s files and back', rows: [], notes: [...notes, 'nothing came back'] };
  const docs = proj.documents.filter((x) => /\.(schdoc|pcbdoc)$/i.test(x.name)).map((x) => load(x.bytes, x.name) as SchDocument | PcbDocument);
  const backBoard = docs.find((x): x is PcbDocument => x.kind === 'PcbDoc');
  const backSheets = docs.filter((x): x is SchDocument => x.kind === 'SchDoc');
  const a: ReturnType<typeof boardBags> = [], b: typeof a = [];
  if (board && backBoard) { const [dx, dy] = boardShift(board, backBoard); a.push(...boardBags(board)); b.push(...boardBags(backBoard, dx, dy)); }
  // Sheets are matched by their names less the ending (KiCad's file names are the sheets')
  const stem = (n: string) => n.replace(/\.[^.]*$/, '').toLowerCase();
  for (const s of sheets) a.push(...sheetBags(s.doc, stem(s.name)));
  for (const s of backSheets) b.push(...sheetBags(s, stem(s.name)));
  const warns = [...out.messages, ...imported.messages].filter((m) => m.level !== 'info');
  if (warns.length) notes.push(`${warns.length} messages on the way: ${warns.slice(0, 3).map((m) => m.message).join(' | ').slice(0, 300)}`);
  return { design: d.name, trip: 'Through KiCad\'s files and back', rows: compare(a, b), notes };
}

export interface Trips { designs: { name: string; what: string }[]; trips: Trip[] }
export async function trips(say: (s: string) => void = () => undefined, through = false): Promise<Trips> {
  const ds = designs(), out: Trip[] = [];
  for (const d of ds) {
    say(`  ${d.name}: its own files`);
    out.push(ownTrip(d));
    say(`  ${d.name}: KiCad's files`);
    out.push(kicadTrip(d));
    say(`  ${d.name}: to KiCad and back`);
    out.push(await backTrip(d));
    if (through) { const t = await throughKicad(d); say(`  ${d.name}, through KiCad and back (a finding, not kept):`); for (const r of t.rows) say(`    ${r.kind}: ${r.same} of ${r.before} the same, ${r.changed} changed, ${r.lost} lost, ${r.added} added${r.examples.length ? `\n      ${r.examples.slice(0, 3).join('\n      ')}` : ''}`); }
  }
  return { designs: ds.map((d) => ({ name: d.name, what: d.what })), trips: out };
}
