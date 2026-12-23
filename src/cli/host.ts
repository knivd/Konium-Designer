/**
 * A design as the command-line tool holds it: a project with its files read into memory, the way
 * the program holds one whose documents are all closed. A .PrjPcb is read with the files of its
 * folder; a lone document is given a project of its own; another tool's files go through the
 * importer the Import Wizard would use, and what comes out is the project.
 *
 * Nothing here draws or asks: the program's own functions (compile, the rule check, the outputs,
 * the exporters) are then run on the project as they are.
 */
import type { Project } from '../app/state';
import type { PickedFile } from '../platform/fs';
import { addDocument, docBaseName, newPrjPcb, readPrjPcb } from '../formats/altium/prjpcb';
import { load } from '../formats/registry';
import { importerFor, type ImportFile, type ImportMessage } from '../formats/importers';
import { SISTER_BOARD, madeNote, presentBoards, presentDocuments, presentName } from '../formats/altium/sisters';
import type { PcbDocument } from '../model/pcb';
import { baseOf, dirOf, extOf, joinPath, stemOf, type Io } from './io';

/** The command or a file was not understood (exit status 2). */
export class UsageError extends Error {}

export interface Target {
  project: Project;
  /** The folder the design is in: outputs go beside it. */
  dir: string;
  /** What was read: "project", "document", or the importer's name. */
  from: string;
  /** What an import said. */
  messages: ImportMessage[];
}

/** The files a project works with (as the program takes them from a folder), and the folders left alone. */
const KEPT = /\.(prjpcb|schdoc|(?:cs|cm|sw|pw)?pcbdoc|schlib|pcblib|intlib|outjob|harness|bomdoc|dblink|dblib|nsx|mdl|ckt|cir|lib|inc|sub|mod|step|stp)$/i;
const SKIPPED = /^(history|__previews|node_modules|\..*|project logs for .*|project outputs for .*)$/i;
const NATIVE = new Set(['prjpcb', 'schdoc', 'pcbdoc', 'cspcbdoc', 'cmpcbdoc', 'swpcbdoc', 'schlib', 'pcblib']);

/** The files under a folder, as paths relative to it ('/'-separated), a few levels deep. */
function filesUnder(io: Io, dir: string, depth: number, take: (name: string) => boolean, prefix = '', out: string[] = []): string[] {
  for (const name of io.list(joinPath(dir, prefix)).sort()) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (io.isDir(joinPath(dir, rel))) { if (depth > 0 && !SKIPPED.test(name)) filesUnder(io, dir, depth - 1, take, rel, out); } else if (take(name)) out.push(rel);
  }
  return out;
}

/** The boards of CircuitStudio, CircuitMaker and SOLIDWORKS PCB among a design's files, as the program opens them. */
function asPresent(files: Map<string, PickedFile>): ImportMessage[] {
  if (![...files.values()].some((f) => SISTER_BOARD.test(f.name))) return [];
  // (by their names, as the files are kept here: a board that is there under its present name goes before)
  const { files: now, made } = presentBoards([...files.values()].map((f) => ({ name: f.name, bytes: f.bytes })));
  for (const m of made) files.delete(m.from.toLowerCase());
  for (const f of now) if (!files.has(f.name.toLowerCase())) files.set(f.name.toLowerCase(), f);
  return made.map((m) => ({ level: m.unknown ? 'warn' : 'info', source: m.to, message: madeNote(m) }));
}

function projectAt(io: Io, path: string): Target {
  const dir = dirOf(path), name = baseOf(path);
  const prj = readPrjPcb(io.read(path), name);
  const files = new Map<string, PickedFile>();
  for (const rel of filesUnder(io, dir, 4, (n) => KEPT.test(n))) {
    const key = baseOf(rel).toLowerCase();
    if (!files.has(key)) files.set(key, { name: baseOf(rel), bytes: io.read(joinPath(dir, rel)), path: rel });
  }
  // Documents kept outside the folder (a shared library beside it)
  for (const doc of prj.documents) {
    const key = docBaseName(doc).toLowerCase(), at = joinPath(dir, doc.replace(/\\/g, '/'));
    if (!files.has(key) && io.exists(at) && !io.isDir(at)) files.set(key, { name: docBaseName(doc), bytes: io.read(at) });
  }
  const messages = asPresent(files);
  presentDocuments(prj, (d) => files.has(docBaseName(d).toLowerCase()));
  return { project: { id: 'cli', name, prj, files, folder: baseOf(dir) }, dir, from: 'project', messages };
}

function loneDocument(io: Io, path: string): Target {
  const dir = dirOf(path), name = baseOf(path);
  const prj = newPrjPcb(`${stemOf(name)}.PrjPcb`);
  addDocument(prj, presentName(name));
  const files = new Map<string, PickedFile>([[name.toLowerCase(), { name, bytes: io.read(path) }]]), messages = asPresent(files);
  return { project: { id: 'cli', name: prj.name, prj, files, folder: baseOf(dir) }, dir, from: 'document', messages };
}

async function imported(io: Io, path: string): Promise<Target> {
  const dir = dirOf(path), name = baseOf(path), bytes = io.read(path);
  const imp = importerFor(name, bytes);
  if (!imp) throw new UsageError(`${name}: not a file Konium Designer reads`);
  // With the files beside it that the same importer takes: a project's sheets and board, a board's schematic
  const exts = new Set([...imp.exts, ...imp.along?.exts ?? []].map((e) => e.toLowerCase()));
  const rels = filesUnder(io, dir, 3, (n) => exts.has(`.${extOf(n)}`));
  if (!rels.includes(name)) rels.push(name);
  const files: ImportFile[] = rels.map((rel) => ({ path: rel, bytes: rel === name ? bytes : io.read(joinPath(dir, rel)) }));
  const mine = imp.list(files).filter((i) => stemOf(i.path).toLowerCase() === stemOf(name).toLowerCase());
  const r = await imp.run(files, mine.length ? { only: new Set(mine.map((i) => i.path)) } : {});
  const ip = r.projects.find((p) => p.name.toLowerCase() === stemOf(name).toLowerCase()) ?? r.projects[0];
  const docs = ip ? ip.documents : r.libraries;
  if (!docs.length) throw new UsageError(`${name}: ${r.messages.find((m) => m.level === 'error')?.message ?? 'nothing in it could be imported'}`);
  const prj = ip ? readPrjPcb(ip.prj.bytes, ip.prj.name) : newPrjPcb(`${stemOf(name)}.PrjPcb`);
  if (!ip) for (const d of docs) addDocument(prj, d.name);
  const map = new Map<string, PickedFile>([...docs, ...(ip ? r.libraries : [])].map((d) => [d.name.toLowerCase(), { name: d.name, bytes: d.bytes }]));
  return { project: { id: 'cli', name: prj.name, prj, files: map, folder: baseOf(dir) }, dir, from: imp.label, messages: r.messages };
}

/** The design a path names: a project, a folder with one, a document, or another tool's files. */
export async function openTarget(io: Io, path: string): Promise<Target> {
  if (!io.exists(path)) throw new UsageError(`${path}: no such file or folder`);
  if (io.isDir(path)) {
    // The folder's project, or the one a folder inside it holds (an exporter writes into a folder named after the project)
    const top = io.list(path).sort();
    const inside = top.filter((n) => !SKIPPED.test(n) && io.isDir(joinPath(path, n))).flatMap((d) => io.list(joinPath(path, d)).sort().map((n) => `${d}/${n}`));
    const pick = (names: string[]) => { const prj = names.filter((n) => /\.prjpcb$/i.test(n)); return prj.length ? prj : names.filter((n) => /\.kicad_pro$/i.test(n)); };
    const found = pick(top).length ? pick(top) : pick(inside);
    if (found.length !== 1) throw new UsageError(found.length ? `${path}: ${found.length} projects in the folder (${found.join(', ')}); name one` : `${path}: no project in the folder; name a file`);
    return openTarget(io, joinPath(path, found[0]!));
  }
  const ext = extOf(path);
  if (ext === 'prjpcb') return projectAt(io, path);
  if (NATIVE.has(ext)) return loneDocument(io, path);
  return imported(io, path);
}

const boards = new WeakMap<Project, PcbDocument | null>();
/** The project's board (its first PCB document), read once. */
export function boardOfTarget(t: Target): PcbDocument | null {
  const p = t.project;
  if (!boards.has(p)) {
    const name = p.prj.documents.map(docBaseName).find((n) => /\.pcbdoc$/i.test(n));
    const f = name ? p.files.get(name.toLowerCase()) : undefined;
    let doc: PcbDocument | null = null;
    if (f) { const d = load(f.bytes, f.name); if (d.kind === 'PcbDoc') doc = d; }
    boards.set(p, doc);
  }
  return boards.get(p) ?? null;
}
