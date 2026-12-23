/**
 * Files of a program whose schematics, boards and libraries are read as model.ts and board.ts have them, as
 * projects and libraries: a schematic and a board go in one project when they have one name (or are the only
 * two), each with a library of what it uses.
 */
import { breathe } from '../../core/breathe';
import { count } from '../../core/words';
import { compileProject, padsOf, type CompiledProject } from '../../model/compile';
import { addDocument, iniSet, newPrjPcb, writePrjPcb } from '../altium/prjpcb';
import { readSchDoc } from '../altium/schdoc';
import { againstNets, againstSheets, most } from '../boardSheets';
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { ipcFootprintLibrary } from '../ipc2581read';
import type { PbBoard } from './board';
import { convertPcadLib } from './lib';
import type { PcLibrary } from './libbinary';
import type { PcDesign } from './model';
import { convertPcadPcb } from './pcb';
import { convertPcadSch } from './sch';

export interface LibraryFiles { name: string; /** The file it is listed as. */ path: string; read(): PcLibrary }
export interface Program {
  name: string;
  /** What a file is, where it is this program's. */ kind(name: string, head: string): 'sch' | 'pcb' | 'lib' | undefined;
  schematic(bytes: Uint8Array): PcDesign;
  board(bytes: Uint8Array): PbBoard;
  /** The libraries that files of libraries make. */ libraries(files: ImportFile[]): LibraryFiles[];
}

const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p;
export const stemOf = (p: string): string => baseName(p).replace(/\.[^.]+$/, '');
const headOf = (b: Uint8Array): string => new TextDecoder().decode(b.subarray(0, 4096));

interface Design { name: string; path: string; sch?: ImportFile; pcb?: ImportFile }
type Given = { path: string; bytes?: Uint8Array };
const of = (p: Program, files: Given[], kind: 'sch' | 'pcb' | 'lib'): ImportFile[] => files.filter((f): f is ImportFile => !!f.bytes && p.kind(baseName(f.path), headOf(f.bytes)) === kind);
function designsOf(p: Program, files: Given[]): Design[] {
  const out: Design[] = of(p, files, 'sch').map((f) => ({ name: stemOf(f.path), path: f.path, sch: f })), boards = of(p, files, 'pcb'), sheets = out.length;
  for (const f of boards) {
    const d = out.find((x) => x.sch && !x.pcb && x.name.toLowerCase() === stemOf(f.path).toLowerCase()) ?? (boards.length === 1 && sheets === 1 ? out[0] : undefined);
    if (d) d.pcb = f; else out.push({ name: stemOf(f.path), path: f.path, pcb: f });
  }
  return out;
}
export const listDrawings = (p: Program, files: Given[]): ImportItem[] => [...designsOf(p, files).map((d) => ({ path: d.path, kind: d.sch ? (d.pcb ? 'Schematic and board' : 'Schematic') : 'Board' })), ...p.libraries(of(p, files, 'lib')).map((l) => ({ path: l.path, kind: 'Library' }))];

export async function importDrawings(p: Program, files: ImportFile[], opts: ImportOptions = {}): Promise<ImportResult> {
  const out: ImportResult = { projects: [], libraries: [], messages: [] }, safe = (s: string): string => s.replace(/[\\/:*?"<>|]/g, '_').trim() || p.name;
  for (const d of designsOf(p, files)) {
    if (opts.only && !opts.only.has(d.path)) continue;
    const name = safe(d.name), say = (level: 'info' | 'warn' | 'error', message: string): void => { out.messages.push({ level, source: name, message }); }, prj = newPrjPcb(`${name}.PrjPcb`), documents: { name: string; bytes: Uint8Array }[] = [], libs: typeof documents = [];
    let compiled: CompiledProject | undefined, known: Set<string> | undefined;
    if (d.sch) try {
      opts.progress?.(`${name}: schematic`);
      await breathe();
      const c = convertPcadSch(p.schematic(d.sch.bytes), name, d.pcb ? `${name}.PcbLib` : undefined);
      documents.push(...c.sheets);
      known = c.pins;
      if (c.stats.symbols) libs.push({ name: `${name}.SchLib`, bytes: c.library });
      iniSet(prj, 'Design', 'HierarchyMode', '3');
      // (a net that only ports name keeps the name it had)
      iniSet(prj, 'Design', 'AllowPortNetNames', '1');
      say('info', `From ${c.program}: ${count(c.stats.sheets, 'sheet')}, ${count(c.stats.parts, 'part')}, ${count(c.stats.symbols, 'symbol')}`);
      for (const w of c.warnings) say('warn', w);
      for (const w of c.notes) say('info', w);
      opts.progress?.(`${name}: nets`);
      await breathe();
      compiled = compileProject(c.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), { scope: 3, allowPortNetNames: true });
      const wrong = againstNets(compiled, c.expected);
      if (wrong.length) say('warn', `${count(wrong.length, 'net')} drawn otherwise than ${p.name} joins ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.slice(0, 5).join('; ')}`);
    } catch (e) { say('error', `Not imported: ${(e as Error).message}`); }
    if (d.pcb) try {
      opts.progress?.(`${name}: board`);
      await breathe();
      const b = p.board(d.pcb.bytes), byPin = new Map<string, string>();
      for (const n of compiled?.nets ?? []) if (n.pins.length > 1 || !n.auto) for (const q of n.pins) for (const pad of padsOf(q)) byPin.set(`${q.designator}.${pad}`, n.name);
      const r = convertPcadPcb(b, name, compiled ? { netName: (pins) => most(pins.map((q) => byPin.get(q))) } : {}), s = r.stats;
      documents.push({ name: `${name}.PcbDoc`, bytes: r.bytes });
      if (r.footprints.length) libs.push({ name: `${name}.PcbLib`, bytes: ipcFootprintLibrary(r.footprints, `${name}.PcbLib`) });
      say('info', `${compiled ? 'Its board' : `Board from ${b.program}`}: ${count(s.layers, 'copper layer')}, ${count(s.parts, 'part')}, ${count(s.pads, 'pad')}, ${count(s.vias, 'via')}, ${count(s.tracks, 'track')}, ${count(s.zones, 'polygon')}, ${count(s.nets, 'net')}`);
      for (const w of r.warnings) say('warn', w);
      for (const w of r.notes) say('info', w);
      if (compiled) for (const w of againstSheets(r.pins, byPin, new Set(compiled.components.map((c) => c.designator)), known)) say('info', w);
    } catch (e) { say('error', `Board not imported: ${(e as Error).message}`); }
    if (!documents.length) continue;
    documents.push(...libs);
    for (const x of documents) addDocument(prj, x.name);
    out.projects.push({ name, prj: { name: `${name}.PrjPcb`, bytes: writePrjPcb(prj) }, documents });
  }
  for (const l of p.libraries(of(p, files, 'lib'))) {
    if (opts.only && !opts.only.has(l.path)) continue;
    const name = safe(l.name), say = (level: 'info' | 'warn' | 'error', message: string): void => { out.messages.push({ level, source: name, message }); };
    try {
      opts.progress?.(name);
      await breathe();
      const c = convertPcadLib(l.read(), name);
      if (c.symbols) out.libraries.push({ name: `${name}.SchLib`, bytes: c.symbols });
      if (c.footprints.length) out.libraries.push({ name: `${name}.PcbLib`, bytes: ipcFootprintLibrary(c.footprints, `${name}.PcbLib`) });
      say(c.symbols || c.footprints.length ? 'info' : 'warn', `${p.name} library: ${count(c.parts, 'component')}, ${count(c.footprints.length, 'footprint')}`);
      for (const w of c.warnings) say('warn', w);
      for (const w of c.notes) say('info', w);
    } catch (e) { say('error', `Not imported: ${(e as Error).message}`); }
  }
  return out;
}
