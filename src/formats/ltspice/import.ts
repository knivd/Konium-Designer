/**
 * LTspice schematics into projects (Import Wizard › LTspice, File › Open, drops): a schematic (.asc) is a
 * project of its sheet, one more for each block's schematic given with it, a schematic library, and a model
 * file of its directives; its analyses are the project's simulation set-up. Symbols (.asy), models (.lib,
 * .sub …) and LTspice's lists of parts (standard.bjt …) given with it are used; a symbol on its own is a library.
 */
import { addDocument, iniSet, newPrjPcb, writePrjPcb } from '../altium/prjpcb';
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { readSchDoc } from '../altium/schdoc';
import { compileProject } from '../../model/compile';
import { writeSimSettings } from '../../sim/settings';
import { count } from '../../core/words';
import { breathe } from '../../core/breathe';
import { LtspiceError, isLtspiceSheet, isLtspiceSymbol, ltText, readAsc, readAsy, type LtSheet, type LtSymbol } from './read';
import { convertLtspice, type LtSource } from './sch';

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const stemOf = (p: string) => baseName(p).replace(/\.[^.]+$/, '');
const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'LTspice';
/** (LTspice XVII writes two bytes a letter: the first bytes read as one-byte text have noughts between) */
const plain = (head: string): string => head.replace(/[\0\ufffd\ufeffÿþ]/g, '');
const LISTS = /^standard\.(bjt|dio|mos|jft)$/i, MODELS = /\.(lib|sub|inc|mod|cir|net)$/i;

export const takesLtspice = (name: string, head: string): boolean => (/\.asc$/i.test(name) && isLtspiceSheet(plain(head))) || (/\.asy$/i.test(name) && isLtspiceSymbol(plain(head)));
/** Files that belong to a schematic they come with: models, and LTspice's lists of parts. */
export const alongLtspice = { exts: ['.lib', '.sub', '.inc', '.mod', '.cir', '.net', '.bjt', '.dio', '.mos', '.jft'] as `.${string}`[], takes: (name: string): boolean => LISTS.test(baseName(name)) || MODELS.test(name) };

const headText = (b?: Uint8Array): string => (b ? ltText(b.subarray(0, 1024)) : '');
/** The sheets that are another's block are part of it, not designs of their own. */
function blocksOf(sheets: Map<string, LtSheet>, symbols: Map<string, LtSymbol>): Set<string> {
  const out = new Set<string>();
  for (const [own, s] of sheets) for (const i of s.symbols) {
    const n = baseName(i.name).toLowerCase(), y = symbols.get(n);
    if (n !== own && y && !(i.attrs.get('prefix') ?? y.attrs.get('prefix')) && sheets.has(n)) out.add(n);
  }
  return out;
}

interface Read { sheets: Map<string, LtSheet>; symbols: Map<string, LtSymbol>; paths: Map<string, string>; bad: [string, string][] }
function readAll(files: { path: string; bytes?: Uint8Array }[]): Read {
  const out: Read = { sheets: new Map(), symbols: new Map(), paths: new Map(), bad: [] };
  for (const f of files) {
    if (!f.bytes || !takesLtspice(baseName(f.path), headText(f.bytes))) continue;
    const k = stemOf(f.path).toLowerCase();
    try { if (/\.asc$/i.test(f.path)) { out.sheets.set(k, readAsc(ltText(f.bytes))); out.paths.set(k, f.path); } else out.symbols.set(k, readAsy(ltText(f.bytes), stemOf(f.path))); } catch (e) { if (!(e instanceof LtspiceError)) throw e; out.bad.push([f.path, e.message]); }
  }
  return out;
}

export function listLtspice(files: { path: string; bytes?: Uint8Array }[]): ImportItem[] {
  const r = readAll(files), blocks = blocksOf(r.sheets, r.symbols);
  const own = [...r.paths].filter(([k]) => !blocks.has(k)).map(([, path]): ImportItem => ({ path, kind: 'Schematic' }));
  return own.length ? own : files.filter((f) => /\.asy$/i.test(f.path) && takesLtspice(baseName(f.path), headText(f.bytes))).map((f) => ({ path: f.path, kind: 'Symbol' }));
}

export async function importLtspice(files: ImportFile[], opts: ImportOptions = {}): Promise<ImportResult> {
  const out: ImportResult = { projects: [], libraries: [], messages: [] };
  const r = readAll(files), blocks = blocksOf(r.sheets, r.symbols);
  for (const [path, why] of r.bad) out.messages.push({ level: 'error', source: stemOf(path), message: `Not read: ${why}` });
  const given = new Map(files.filter((f) => MODELS.test(f.path)).map((f) => [baseName(f.path).toLowerCase(), f]));
  // LTspice's own lists, a card a line (with its + lines), by name
  const cards = new Map<string, string>();
  for (const f of files) if (LISTS.test(baseName(f.path))) for (const m of ltText(f.bytes).matchAll(/^[ \t]*\.model[ \t]+(\S+)[^\n]*(?:\n[ \t]*\+[^\n]*)*/gim)) if (!cards.has(m[1]!.toUpperCase())) cards.set(m[1]!.toUpperCase(), m[0].replace(/\r/g, '').trim());
  const from: LtSource = {
    sheet: (n) => r.sheets.get(n.toLowerCase()), symbol: (n) => r.symbols.get(baseName(n).toLowerCase()),
    model: (n) => cards.get(n.toUpperCase()), has: (n) => given.has(baseName(n).toLowerCase()),
  };
  const roots = [...r.sheets].filter(([k]) => !blocks.has(k) && (!opts.only || opts.only.has(r.paths.get(k)!)));
  for (const [k, sheet] of roots) {
    const name = safe(stemOf(r.paths.get(k)!)), say = (level: 'info' | 'warn' | 'error', message: string): void => { out.messages.push({ level, source: name, message }); };
    try {
      opts.progress?.(`${name}: schematic`);
      await breathe();
      const c = convertLtspice(sheet, name, from), documents = [...c.sheets, { name: `${name}.SchLib`, bytes: c.library }];
      if (c.directives) {
        documents.push({ name: c.directives.name, bytes: new TextEncoder().encode(c.directives.text) });
        // The model files it brings in, and those they do
        const seen = new Set<string>();
        for (const list = [c.directives.text]; list.length;) for (const m of list.pop()!.matchAll(/^[ \t]*\.(?:include|inc|lib)[ \t]+"?([^"\r\n]+?)"?[ \t]*$/gim)) {
          const n = baseName(m[1]!).toLowerCase(), f = given.get(n);
          if (f && !seen.has(n)) { seen.add(n); const text = ltText(f.bytes); documents.push({ name: baseName(f.path), bytes: new TextEncoder().encode(text) }); list.push(text); }
        }
      }
      const prj = newPrjPcb(`${name}.PrjPcb`);
      for (const d of documents) addDocument(prj, d.name);
      iniSet(prj, 'Design', 'HierarchyMode', String(c.scope));
      iniSet(prj, 'Design', 'AllowPortNetNames', '1');
      writeSimSettings(prj, c.settings);
      const on = (['tran', 'ac', 'dc', 'noise', 'tf'] as const).filter((a) => c.settings[a].on).map((a) => ({ tran: 'transient', ac: 'AC sweep', dc: 'DC sweep', noise: 'noise', tf: 'transfer function' })[a]);
      say('info', `From LTspice: ${count(c.stats.sheets, 'sheet')}, ${count(c.stats.parts, 'part')}, ${count(c.stats.symbols, 'symbol')}; set up to simulate: ${['operating point', ...on].join(', ')}`);
      for (const w of c.warnings) say('warn', w);
      for (const w of c.notes) say('info', w);
      const wrong = compareSheets(c);
      if (wrong.length) say('warn', `${count(wrong.length, 'net')} drawn otherwise than LTspice joins ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.slice(0, 4).join('; ')}${wrong.length > 4 ? ' …' : ''}`);
      out.projects.push({ name, prj: { name: `${name}.PrjPcb`, bytes: writePrjPcb(prj) }, documents });
    } catch (e) { say('error', `Not imported: ${(e as Error).message}`); }
  }
  // Symbols with no schematic: a library of them
  if (!r.sheets.size && r.symbols.size) {
    const list = [...r.symbols.values()], name = list.length === 1 ? safe(list[0]!.name) : 'LTspice Symbols';
    const all: LtSheet = { version: '4', size: { x: 880, y: 680 }, wires: [], flags: [], taps: [], data: [], shapes: [], texts: [], unknown: new Map(), symbols: list.map((s, i) => ({ name: s.name, at: { x: (i % 10) * 1600, y: Math.floor(i / 10) * 1600 }, orient: 'R0', windows: new Map(), attrs: new Map([['instname', `U${i + 1}`]]) })) };
    const c = convertLtspice(all, name, { ...from, sheet: () => undefined });
    out.libraries.push({ name: `${name}.SchLib`, bytes: c.library });
    out.messages.push({ level: 'info', source: name, message: `LTspice symbols: ${count(list.length, 'symbol')}` });
  }
  return out;
}

/** Each sheet compiled on its own, its nets against the wires' own: what is parted or joined that should not be, by its pins. */
export function compareSheets(c: { sheets: { name: string; bytes: Uint8Array }[]; expected: Map<string, Set<string>[]> }): string[] {
  const out: string[] = [];
  for (const s of c.sheets) {
    const nets = compileProject([{ name: s.name, doc: readSchDoc(s.bytes, s.name) }], { scope: 3, allowPortNetNames: true }).nets, got = new Map<string, number>(), want = new Map<string, number>();
    nets.forEach((n, i) => { for (const p of n.pins) got.set(`${p.designator}-${p.pin}`.toUpperCase(), i); });
    c.expected.get(s.name)?.forEach((set, i) => { for (const p of set) want.set(p.toUpperCase(), i); });
    for (const set of c.expected.get(s.name) ?? []) if (new Set([...set].map((p) => got.get(p.toUpperCase()) ?? -1)).size > 1) out.push(`${[...set].slice(0, 3).join(', ')} not all joined`);
    for (const n of nets) { const by = new Set(n.pins.map((p) => want.get(`${p.designator}-${p.pin}`.toUpperCase())).filter((x) => x !== undefined)); if (by.size > 1) out.push(`${n.pins.slice(0, 3).map((p) => `${p.designator}-${p.pin}`).join(', ')} joined`); }
  }
  return out;
}
