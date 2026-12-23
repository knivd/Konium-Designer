/**
 * Designs of gEDA and Lepton EDA into projects (Import Wizard › gEDA, File › Open, drops): a schematic (.sch)
 * with the schematics its parts name, the pages a project file (gsch2pcb's `schematics a.sch b.sch`) lists
 * together, a board of gEDA PCB (.pcb) with the schematic it is of, or symbols (.sym) and footprints (.fp)
 * alone as libraries. Symbols and footprints given with a design are used for its parts.
 */
import { addDocument, iniSet, newPrjPcb, writePrjPcb } from '../altium/prjpcb';
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { readSchDoc } from '../altium/schdoc';
import { count } from '../../core/words';
import { breathe } from '../../core/breathe';
import { compileProject, padsOf, type CompiledProject } from '../../model/compile';
import { againstNets, againstSheets, most } from '../boardSheets';
import { ipcFootprintLibrary } from '../ipc2581read';
import { convertGedaPcb } from './pcb';
import { isGedaFootprint, isGedaPcb, readGedaFootprint, readGedaPcb, type GpBoard, type GpElement } from './pcbread';
import { attrOf, isGeda, readGeda, type GObject, type GText } from './read';
import { convertGeda, type GedaSource } from './sch';

const td = new TextDecoder();
const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p;
const stemOf = (p: string): string => baseName(p).replace(/\.[^.]+$/, '');
const safe = (s: string): string => s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'gEDA';

const drawn = (name: string, head: string): boolean => /\.(sch|sym)$/i.test(name) && isGeda(head);
export const takesGeda = (name: string, head: string): boolean => drawn(name, head) || (/\.pcb$/i.test(name) && isGedaPcb(head)) || (/\.fp$/i.test(name) && isGedaFootprint(head));
const headOf = (b?: Uint8Array): string => (b ? td.decode(b.subarray(0, 4096)) : '');
/** gsch2pcb's own file: the pages that are one design. */
const PROJECT = /^(project|.+\.(prj|gsch2pcb))$/i, SETTINGS = /^(gafrc|gnetlistrc|lepton\.conf|geda\.conf)$/i;
export const alongGeda = { exts: ['.prj', '.gsch2pcb', '.conf'] as `.${string}`[], takes: (name: string): boolean => PROJECT.test(baseName(name)) || SETTINGS.test(baseName(name)) };

interface Design { name: string; pages: ImportFile[]; board?: ImportFile; path: string; /** What the project file calls its results. */ output?: string }
interface Found { designs: Design[]; sheets: Map<string, GObject[]>; symbols: Map<string, GObject[]>; footprints: Map<string, GpElement>; bad: [string, string][] }
function designsOf(files: ImportFile[]): Found {
  const sheets = new Map<string, GObject[]>(), symbols = new Map<string, GObject[]>(), footprints = new Map<string, GpElement>(), pages: ImportFile[] = [], boards: ImportFile[] = [], bad: [string, string][] = [];
  for (const f of files) {
    if (!takesGeda(baseName(f.path), headOf(f.bytes))) continue;
    const name = baseName(f.path).toLowerCase();
    try {
      if (name.endsWith('.pcb')) boards.push(f);
      else if (name.endsWith('.fp')) footprints.set(stemOf(f.path), readGedaFootprint(td.decode(f.bytes)));
      else { const { objects } = readGeda(td.decode(f.bytes)); if (name.endsWith('.sch')) { sheets.set(name, objects); pages.push(f); } else symbols.set(name, objects); }
    } catch (e) { bad.push([f.path, (e as Error).message]); }
  }
  // A page that a part names as its schematic is not a design of its own
  const inner = new Set<string>(), source = (l: GObject[]) => l.filter((o): o is GText => o.kind === 'text').map(attrOf).filter((a) => a?.name === 'source').flatMap((a) => a!.value.split(','));
  for (const [own, l] of sheets) for (const o of l) if (o.kind === 'part') for (const s of [...source(o.attrs), ...source(o.own ?? symbols.get(o.symbol.toLowerCase()) ?? [])]) { const n = baseName(s.trim()).toLowerCase(); if (n !== own) inner.add(n); }
  const left = pages.filter((f) => !inner.has(baseName(f.path).toLowerCase())), designs: Design[] = [];
  for (const f of files) if (PROJECT.test(baseName(f.path))) {
    const text = td.decode(f.bytes), m = /^[ \t]*schematics[ \t]+(.+)$/im.exec(text), output = /^[ \t]*output-name[ \t]+(\S+)/im.exec(text)?.[1];
    const mine = (m?.[1] ?? '').trim().split(/\s+/).flatMap((n) => { const i = left.findIndex((p) => baseName(p.path).toLowerCase() === baseName(n).toLowerCase()); return i < 0 ? [] : left.splice(i, 1); });
    if (mine.length) designs.push({ name: stemOf(mine[0]!.path), pages: mine, path: mine[0]!.path, output });
  }
  for (const f of left) designs.push({ name: stemOf(f.path), pages: [f], path: f.path });
  // A board goes with the schematic of its name, or with the only one there is
  const same = (a: string | undefined, b: string): boolean => !!a && baseName(a).toLowerCase() === b.toLowerCase();
  for (const f of boards) {
    const stem = stemOf(f.path), d = designs.find((x) => !x.board && x.pages.length && (same(x.output, stem) || same(x.name, stem))) ?? (boards.length === 1 && designs.length === 1 ? designs[0] : undefined);
    if (d) d.board = f; else designs.push({ name: stem, pages: [], path: f.path, board: f });
  }
  return { designs, sheets, symbols, footprints, bad };
}

export function listGeda(files: { path: string; bytes?: Uint8Array }[]): ImportItem[] {
  const got = files.filter((f): f is ImportFile => !!f.bytes), { designs } = designsOf(got);
  if (designs.length) return designs.map((d) => ({ path: d.path, kind: d.pages.length ? (d.board ? 'Schematic and board' : 'Schematic') : 'Board' }));
  return got.filter((f) => takesGeda(baseName(f.path), headOf(f.bytes))).map((f) => ({ path: f.path, kind: /\.fp$/i.test(f.path) ? 'Footprint' : 'Symbol' }));
}

/** Footprints as a library: each laid down once on a board of their own. */
function footprintLibrary(fps: Map<string, GpElement>, name: string): Uint8Array {
  const none = { has: new Set<string>(), therm: new Map<number, number>(), shape: 0 }, step = 100_000_000;
  const board: GpBoard = { name, w: 0, h: 0, layers: [], groups: [[1], [2]], top: 0, bottom: 1, vias: [], nets: [], styles: [], drc: { gap: 0, line: 0, silk: 0, drill: 0, ring: 0 }, thermal: 0.5, shows: 1, version: 0,
    elements: [...fps].map(([n, e], i) => ({ ...e, desc: n, ref: `U${i + 1}`, flags: none, mark: { x: (i % 10) * step, y: -Math.floor(i / 10) * step } })) };
  return ipcFootprintLibrary(convertGedaPcb(board, name).footprints, `${name}.PcbLib`);
}

export async function importGeda(files: ImportFile[], opts: ImportOptions = {}): Promise<ImportResult> {
  const out: ImportResult = { projects: [], libraries: [], messages: [] }, { designs, sheets, symbols, footprints, bad } = designsOf(files);
  for (const [path, why] of bad) out.messages.push({ level: 'error', source: stemOf(path), message: `Not read: ${why}` });
  const fpOf = new Map([...footprints].map(([n, e]) => [n.toLowerCase(), e]));
  const from: GedaSource = { sheet: (n) => sheets.get(baseName(n).toLowerCase()), symbol: (n) => symbols.get(baseName(n).toLowerCase()),
    flatNames: files.some((f) => SETTINGS.test(baseName(f.path)) && /mangle-netname-attribute\s*=\s*false|\(\s*hierarchy-netname-mangle\s+"disabled"/i.test(td.decode(f.bytes))) };
  for (const d of designs) {
    if (opts.only && !opts.only.has(d.path)) continue;
    const name = safe(d.name), say = (level: 'info' | 'warn' | 'error', message: string): void => { out.messages.push({ level, source: name, message }); };
    try {
      const prj = newPrjPcb(`${name}.PrjPcb`), documents: { name: string; bytes: Uint8Array }[] = [];
      let compiled: CompiledProject | undefined, library: { name: string; bytes: Uint8Array } | undefined;
      const fits = new Set<string>();
      if (d.pages.length) {
        opts.progress?.(`${name}: schematics`);
        await breathe();
        const c = convertGeda(d.pages.map((p) => ({ name: baseName(p.path), objects: sheets.get(baseName(p.path).toLowerCase())! })), name, from, d.board || footprints.size ? `${name}.PcbLib` : undefined);
        documents.push(...c.sheets);
        if (c.stats.symbols) library = { name: `${name}.SchLib`, bytes: c.library };
        for (const f of c.footprints.values()) fits.add(f);
        iniSet(prj, 'Design', 'HierarchyMode', String(c.scope));
        say('info', `From gEDA: ${count(c.stats.sheets, 'sheet')}, ${count(c.stats.parts, 'part')}, ${count(c.stats.symbols, 'symbol')}`);
        for (const w of c.warnings) say('warn', w);
        for (const w of c.notes) say('info', w);
        compiled = compileProject(c.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), { scope: c.scope });
        if (c.scope === 3) { const wrong = againstNets(compiled, c.expected); if (wrong.length) say('warn', `${count(wrong.length, 'net')} drawn otherwise than gEDA joins ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.slice(0, 4).join('; ')}${wrong.length > 4 ? ' …' : ''}`); }
      }
      let boardLib: Uint8Array | undefined;
      if (d.board) {
        opts.progress?.(`${name}: board`);
        await breathe();
        const b = readGedaPcb(td.decode(d.board.bytes)), byPin = new Map<string, string>();
        for (const n of compiled?.nets ?? []) if (n.pins.length > 1 || !n.auto) for (const p of n.pins) for (const pad of padsOf(p)) byPin.set(`${p.designator}.${pad}`, n.name);
        const r = convertGedaPcb(b, name, { footprint: (n) => fpOf.get(n.toLowerCase()), ...(compiled ? { netName: (pins: string[]) => most(pins.map((p) => byPin.get(p))) } : {}) }), s = r.stats;
        documents.push({ name: `${name}.PcbDoc`, bytes: r.bytes });
        if (r.footprints.length) boardLib = ipcFootprintLibrary(r.footprints, `${name}.PcbLib`);
        say('info', `${compiled ? 'Its board' : 'Board from gEDA PCB'}: ${count(s.layers, 'copper layer')}, ${count(s.parts, 'part')}, ${count(s.pads, 'pad')}, ${count(s.vias, 'via')}, ${count(s.tracks, 'track')}, ${count(s.zones, 'polygon')}, ${count(s.nets, 'net')}`);
        for (const w of r.warnings) say('warn', w);
        for (const w of r.notes) say('info', w);
        if (compiled) for (const w of againstSheets(r.pins, byPin, new Set(compiled.components.map((c) => c.designator)))) say('info', w);
      } else {
        const mine = new Map([...footprints].filter(([n]) => [...fits].some((f) => f.replace(/\.fp$/i, '').toLowerCase() === n.toLowerCase())));
        if (mine.size) boardLib = footprintLibrary(mine, name);
      }
      if (library) documents.push(library);
      if (boardLib) documents.push({ name: `${name}.PcbLib`, bytes: boardLib });
      for (const x of documents) addDocument(prj, x.name);
      out.projects.push({ name, prj: { name: `${name}.PrjPcb`, bytes: writePrjPcb(prj) }, documents });
    } catch (e) { say('error', `Not imported: ${(e as Error).message}`); }
  }
  // Symbols and footprints with no design: a library of each
  if (!designs.length && symbols.size) {
    const names = files.filter((f) => /\.sym$/i.test(f.path)).map((f) => baseName(f.path)).filter((n) => symbols.has(n.toLowerCase())), name = names.length === 1 ? safe(stemOf(names[0]!)) : 'gEDA Symbols';
    const c = convertGeda([{ name, objects: names.map((n, i): GObject => ({ kind: 'part', at: { x: (i % 10) * 10_000, y: Math.floor(i / 10) * 10_000 }, angle: 0, mirror: false, symbol: n, attrs: [{ kind: 'text', at: { x: 0, y: 0 }, size: 10, visible: false, show: 1, angle: 0, align: 0, text: `refdes=U${i + 1}` }] })) }], name, { ...from, sheet: () => undefined });
    out.libraries.push({ name: `${name}.SchLib`, bytes: c.library });
    out.messages.push({ level: 'info', source: name, message: `gEDA symbols: ${count(c.stats.symbols, 'symbol')}` });
  }
  if (!designs.length && footprints.size) {
    const name = footprints.size === 1 ? safe([...footprints.keys()][0]!) : 'gEDA Footprints';
    out.libraries.push({ name: `${name}.PcbLib`, bytes: footprintLibrary(footprints, name) });
    out.messages.push({ level: 'info', source: name, message: `gEDA footprints: ${count(footprints.size, 'footprint')}` });
  }
  return out;
}
