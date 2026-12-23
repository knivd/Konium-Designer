/**
 * Proteus designs into projects (Import Wizard › Proteus, File › Open, drops): a Proteus 8 or 9
 * project (.pdsprj, a ZIP of its schematic, its list of parts and its board), a Proteus 7 schematic (.DSN), a
 * board alone (.LYT), a library of devices or packages (.LIB). The sheets are compiled on the way and their nets compared with the file's own;
 * the board's nets take the sheets' names, by their pins. What differs is said.
 */
import { addDocument, iniSet, newPrjPcb, writePrjPcb } from '../altium/prjpcb';
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { readSchDoc } from '../altium/schdoc';
import { compileProject, padsOf, type CompiledProject } from '../../model/compile';
import { ipcFootprintLibrary } from '../ipc2581read';
import { unzipEntries, xmlText } from '../xlsxRead';
import { count } from '../../core/words';
import { breathe } from '../../core/breathe';
import { isProteusDsn, readProteusCdb, readProteusDsn } from './read';
import { isProteusLyt, readProteusLyt, type PrBoard } from './lyt';
import { convertProteusPcb } from './pcb';
import { convertProteusSch } from './sch';
import { againstSheets, few, most } from '../boardSheets';
import { isProteusLib, proteusFootprints, proteusSymbolLibrary, readProteusLib } from './lib';

const td = new TextDecoder('windows-1252');
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const stemOf = (p: string) => baseName(p).replace(/\.[^.]+$/, '');
const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'Proteus';

const isLib = (name: string, head: string): boolean => /\.lib$/i.test(name) && isProteusLib(head);
/** A Proteus 8 project by its name, a Proteus 7 schematic, a board and a library by how they begin (OrCAD's and Specctra's files are .dsn too, SPICE's .lib). */
export const takesProteus = (name: string, head: string): boolean => /\.pdsprj$/i.test(name) || (/\.(dsn|dbk)$/i.test(name) && isProteusDsn(head)) || (/\.(lyt|lbk)$/i.test(name) && isProteusLyt(head)) || isLib(name, head);
const headOf = (b?: Uint8Array): string => (b ? td.decode(b.subarray(0, 64)) : '');
export const listProteus = (files: { path: string; bytes?: Uint8Array }[]): ImportItem[] => files.filter((f) => takesProteus(baseName(f.path), headOf(f.bytes))).map((f) => ({ path: f.path, kind: /\.pdsprj$/i.test(f.path) ? 'Project' : /\.lib$/i.test(f.path) ? 'Library' : /\.l(yt|bk)$/i.test(f.path) ? 'PCB' : 'Schematic' }));

interface Design { dsn?: Uint8Array; cdb?: Uint8Array; lyt?: Uint8Array; encoding?: string; fields: Record<string, string> }
async function designOf(files: ImportFile[]): Promise<Design> {
  const f = files[0]!;
  if (!/\.pdsprj$/i.test(f.path)) { const of = (re: RegExp) => files.find((x) => re.test(x.path))?.bytes; return { dsn: of(/\.d(sn|bk)$/i), lyt: of(/\.l(yt|bk)$/i), fields: {} }; }
  const entries = unzipEntries(f.bytes), get = async (n: string) => { const e = entries.find((x) => x.name.toUpperCase() === n); return e ? await e.data() : undefined; };
  const xml = await get('PROJECT.XML'), head = xml ? /<PROJECT\b[^>]*>/.exec(new TextDecoder().decode(xml))?.[0] ?? '' : '';
  const attr = (n: string) => xmlText(new RegExp(`\\b${n}="([^"]*)"`).exec(head)?.[1] ?? '').trim();
  const dsn = await get('ROOT.DSN'), lyt = await get('ROOT.LYT');
  if (!dsn && !lyt) throw new Error('there is no schematic and no board in the project');
  return { dsn, lyt, cdb: await get('ROOT.CDB'), encoding: attr('ENCODING') || undefined, fields: { Title: attr('TITLE'), DocumentNumber: attr('DOCNO'), Revision: attr('REV'), Author: attr('AUTHOR') } };
}
/** Something is placed on it: a project has a board's file from its start. */
const placed = (b: PrBoard): boolean => b.parts.length + b.pads.length + b.vias.length + b.tracks.length + b.zones.length + b.drawings.length > 0;

export async function importProteus(files: ImportFile[], opts: ImportOptions = {}): Promise<ImportResult> {
  const out: ImportResult = { projects: [], libraries: [], messages: [] };
  // A schematic and a board of one name in one folder are one design
  const designs = new Map<string, ImportFile[]>(), libraries: ImportFile[] = [];
  for (const f of files) {
    if (opts.only && !opts.only.has(f.path)) continue;
    if (!takesProteus(baseName(f.path), headOf(f.bytes))) continue;
    if (/\.lib$/i.test(f.path)) { libraries.push(f); continue; }
    const alone = /\.pdsprj$/i.test(f.path), key = alone ? f.path : `${f.path.replace(/\\/g, '/').replace(/\.[^./]+$/, '').toLowerCase()}|`, had = designs.get(key);
    if (had && !had.some((x) => /\.l(yt|bk)$/i.test(x.path) === /\.l(yt|bk)$/i.test(f.path))) had.push(f); else designs.set(had ? `${key}${f.path}` : key, [f]);
  }
  // The devices' footprints are the one library of packages' that came with them, or are found by their names
  const packs = libraries.filter((f) => /^PACKAGE/.test(headOf(f.bytes)));
  for (const f of libraries) {
    const name = safe(stemOf(f.path)), say = (level: 'info' | 'warn' | 'error', message: string): void => { out.messages.push({ level, source: name, message }); };
    try {
      opts.progress?.(`${name}: library`);
      await breathe();
      const lib = readProteusLib(f.bytes);
      if (lib.kind === 'symbol') { say('warn', 'Not imported: a library of drawings alone (its devices are in another)'); continue; }
      if (lib.kind === 'device') {
        const r = proteusSymbolLibrary(lib, name, packs.length === 1 ? `${safe(stemOf(packs[0]!.path))}.PcbLib` : undefined);
        if (r.parts) out.libraries.push({ name: `${name}.SchLib`, bytes: r.bytes });
        say('info', `Proteus library: ${count(lib.devices.length, 'device')}, ${count(r.parts, 'symbol')}${r.others ? `, ${r.others} of them for a package with other pin numbers` : ''}`);
        for (const w of r.warnings) say('warn', w);
      } else {
        const r = proteusFootprints(lib);
        if (r.footprints.length) out.libraries.push({ name: `${name}.PcbLib`, bytes: ipcFootprintLibrary(r.footprints, `${name}.PcbLib`) });
        say('info', `Proteus library: ${count(lib.packages.length, 'package')}, ${count(r.footprints.length, 'footprint')}`);
        for (const w of r.warnings) say('warn', w);
      }
      if (lib.bad.length) say('warn', `${count(lib.bad.length, 'entry', 'entries')} not read: ${few(lib.bad.map((x) => x.name))}`);
    } catch (e) { say('error', `Not imported: ${(e as Error).message}`); }
  }
  for (const list of designs.values()) {
    const name = safe(stemOf(list[0]!.path));
    const say = (level: 'info' | 'warn' | 'error', message: string): void => { out.messages.push({ level, source: name, message }); };
    try {
      opts.progress?.(`${name}: reading`);
      await breathe();
      const design = await designOf(list), doc = design.dsn ? readProteusDsn(design.dsn, design.encoding) : null;
      let board: PrBoard | null = null;
      if (design.lyt) try { board = readProteusLyt(design.lyt, design.encoding); if (doc && !placed(board)) board = null; } catch (e) { if (!doc) throw e; say('warn', `Its board was not read: ${(e as Error).message}`); }
      const prj = newPrjPcb(`${name}.PrjPcb`), documents: { name: string; bytes: Uint8Array }[] = [];
      let sheets: CompiledProject | null = null;
      if (doc) {
        const cdb = design.cdb ? readProteusCdb(design.cdb, design.encoding) : null;
        opts.progress?.(`${name}: schematics`);
        await breathe();
        const r = convertProteusSch(doc, cdb, name, { footprintLib: board?.parts.length ? `${name}.PcbLib` : undefined, fields: { Title: doc.title, ...Object.fromEntries(Object.entries(design.fields).filter(([, v]) => v)) } });
        documents.push(...r.sheets, { name: `${name}.SchLib`, bytes: r.library });
        iniSet(prj, 'Design', 'HierarchyMode', String(r.scope));
        // (a net that only a terminal names has that name in Proteus)
        iniSet(prj, 'Design', 'AllowPortNetNames', '1');
        out.libraries.push(...r.inner);
        say('info', `From Proteus ${(doc.release / 100).toFixed(doc.release % 10 ? 2 : 1)}: ${count(r.stats.sheets, 'sheet')}, ${count(r.stats.parts, 'part')}, ${count(r.stats.nets, 'net')} of two or more pins; ${count(r.stats.symbols, 'symbol')}`);
        for (const w of r.warnings) say('warn', w);
        sheets = compileProject(r.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), { scope: r.scope, allowPortNetNames: true });
        const wrong = compareProteus(sheets, r.expected);
        if (wrong.length) say('warn', `${count(wrong.length, 'net')} drawn otherwise than Proteus joins ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.slice(0, 4).join('; ')}${wrong.length > 4 ? ' …' : ''}`);
      }
      if (board) {
        opts.progress?.(`${name}: board`);
        await breathe();
        const byPin = new Map<string, string>();
        for (const n of sheets?.nets ?? []) if (n.pins.length > 1 || !n.auto) for (const p of n.pins) for (const pad of padsOf(p)) byPin.set(`${p.designator}.${pad}`, n.name);
        // (Proteus takes a pin's number and a pad's name for the same whatever their case)
        const written = new Map<string, string>();
        for (const n of sheets?.nets ?? []) for (const p of n.pins) for (const pad of padsOf(p)) { const k = `${p.designator}.${pad}`; written.set(k, pad); if (!written.has(k.toUpperCase())) written.set(k.toUpperCase(), pad); }
        const r = convertProteusPcb(board, name, sheets ? { netName: (pins) => most(pins.map((p) => byPin.get(p))), padName: (ref, pad) => written.get(`${ref}.${pad}`) ?? written.get(`${ref}.${pad}`.toUpperCase()) ?? pad } : {});
        documents.splice(documents.length - (doc ? 1 : 0), 0, { name: `${name}.PcbDoc`, bytes: r.bytes });
        if (r.footprints.length) documents.push({ name: `${name}.PcbLib`, bytes: ipcFootprintLibrary(r.footprints, `${name}.PcbLib`) });
        const s = r.stats;
        say('info', `${doc ? 'Its board' : `Board from Proteus ${(board.release / 100).toFixed(board.release % 10 ? 2 : 1)}`}: ${count(s.layers, 'copper layer')}, ${count(s.parts, 'part')}, ${count(s.pads, 'pad')}, ${count(s.vias, 'via')}, ${count(s.tracks, 'track')}, ${count(s.zones, 'zone')}, ${count(s.nets, 'net')}; ${count(r.footprints.length, 'footprint')}`);
        for (const w of r.warnings) say('warn', w);
        for (const w of r.notes) say('info', w);
        if (sheets) for (const w of againstSheets(r.pins, byPin, new Set(sheets.components.map((c) => c.designator)))) say('info', w);
      }
      for (const d of documents) addDocument(prj, d.name);
      out.projects.push({ name, prj: { name: `${name}.PrjPcb`, bytes: writePrjPcb(prj) }, documents });
    } catch (e) { say('error', `Not imported: ${(e as Error).message}`); }
  }
  return out;
}

/** The sheets' nets against the file's: what is parted or joined that should not be, by its pins. */
export function compareProteus(c: CompiledProject, expected: Set<string>[]): string[] {
  const got = new Map<string, number>(), want = new Map<string, number>(), out: string[] = [];
  c.nets.forEach((n, i) => { for (const p of n.pins) got.set(`${p.designator}-${p.pin}`, i); });
  expected.forEach((set, i) => { for (const p of set) want.set(p, i); });
  // (a pin that several units of a part have is on whichever net one of them is drawn on)
  const times = new Map<string, number>();
  for (const set of expected) for (const p of set) times.set(p, (times.get(p) ?? 0) + 1);
  const some = (l: string[]) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ' …' : ''}`;
  for (const set of expected) {
    const pins = [...set].filter((p) => times.get(p) === 1);
    if (pins.length < 2) continue;
    const nets = new Set(pins.map((p) => got.get(p) ?? -1));
    if (nets.size > 1 || nets.has(-1)) out.push(`${some(pins)} not all joined`);
  }
  for (const n of c.nets) {
    const by = new Map<number, string>();
    for (const p of n.pins) { const k = `${p.designator}-${p.pin}`, w = want.get(k); if (w !== undefined && times.get(k) === 1 && !by.has(w)) by.set(w, k); }
    if (by.size > 1) out.push(`${some([...by.values()])} joined`);
  }
  return out;
}
