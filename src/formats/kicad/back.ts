/**
 * The way back from KiCad. A project exported to KiCad's files takes a file of Konium's along
 * (its name and .konium): the project as it was, the KiCad files as they were written, and which
 * of KiCad's objects is which of the project's. Opened again with the KiCad files as they are now,
 * the two are read alike and compared (backSheet.ts, backBoard.ts), and what was changed in KiCad
 * is done to the project as it was: everything KiCad did not touch, and everything it has no place
 * for, comes back as it left.
 *
 * The file is a ZIP: notes.json; konium/ the project's documents; kicad/ the files as written.
 */
import { count } from '../../core/words';
import { compileProject } from '../../model/compile';
import type { SchDocument } from '../../model/sch';
import { addDocument, docBaseName, iniSet, newPrjPcb, projectParameters, readPrjPcb, removeDocument, setProjectParameters, writePrjPcb } from '../altium/prjpcb';
import { readPcbDoc, writePcbDoc } from '../altium/pcbdoc';
import { readSchDoc, writeSchDoc } from '../altium/schdoc';
import type { PcbDocument } from '../../model/pcb';
import type { SheetInput } from '../../model/compile';
import type { ImportedDoc, ImportedProject, ImportMessage } from '../importers';
import { unzipSync } from '../inflate';
import { boardBack, type BackReport, type BoardNotes } from './backBoard';
import { sheetBack } from './backSheet';
import { convertBoard, netNamesFrom, parseBoard } from './board';
import type { SheetNotes } from './exportSch';
import type { PcbExport } from './exportPcb';
import type { SchExport } from './exportSch';
import { keepLine, projectSettings } from './settings';
import { convertSchematics, normPath, type ConvertedSheet } from './schematic';

export const WAY_BACK = /\.konium$/i;

interface Notes {
  konium: 1;
  /** The KiCad project's name, the folder's and the files'. */ name: string;
  /** Net labels go everywhere in the design. */ global: boolean;
  /** The root sheet made to hold several top sheets, by its file. */ madeRoot: string | null;
  sheets: SheetNotes[];
  board: (BoardNotes & { document: string; frame: { x: number; y: number } }) | null;
  /** The project file and the project's documents, by their names, and each one's entry in the ZIP. */
  project: string | null; documents: { name: string; entry: string }[];
}

/** What a project's own documents add to the way back: its project file, and those KiCad has no files for. */
export interface OwnFiles { project: ImportedDoc | null; others: ImportedDoc[] }

/** The entries of the file for the way back (packed by who writes the files: exporters' `packs`). */
export function wayBack(o: { name: string; global: boolean; sheets: SheetInput[]; board?: PcbDocument; sch: SchExport | null; pcb: PcbExport | null; own: OwnFiles; written: { path: string; text: string }[] }): { name: string; bytes: Uint8Array }[] {
  const enc = new TextEncoder();
  const documents: Notes['documents'] = [], entries: { name: string; bytes: Uint8Array }[] = [];
  const put = (d: ImportedDoc) => {
    if (documents.some((x) => x.name.toLowerCase() === d.name.toLowerCase())) return;
    const entry = `konium/${documents.length + 1}`;
    documents.push({ name: d.name, entry }); entries.push({ name: entry, bytes: d.bytes });
  };
  for (const s of o.sheets) put({ name: s.name, bytes: writeSchDoc(s.doc) });
  if (o.board) put({ name: o.board.name, bytes: writePcbDoc(o.board) });
  for (const d of o.own.others) put(d);
  const notes: Notes = {
    konium: 1, name: o.name, global: o.global, madeRoot: o.sch?.madeRoot ?? null, sheets: o.sch?.maps ?? [],
    board: o.board && o.pcb ? { document: o.board.name, links: o.pcb.links, layers: o.pcb.layers, frame: o.pcb.frame } : null,
    project: o.own.project?.name ?? null, documents,
  };
  return [
    { name: 'notes.json', bytes: enc.encode(JSON.stringify(notes)) },
    ...(o.own.project ? [{ name: 'konium/project', bytes: o.own.project.bytes }] : []), ...entries,
    ...o.written.map((f) => ({ name: `kicad/${f.path}`, bytes: enc.encode(f.text) })),
  ];
}

/* ── read back: a file from outside, so each value looked at before it is used ── */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length < 400);
const point = (v: unknown): v is { x: number; y: number } => isObj(v) && Number.isFinite(v.x) && Number.isFinite(v.y);
const plainName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 256 && !/[/\\\0]/.test(v) && v !== '.' && v !== '..';

function notesOf(json: string): Notes | null {
  let j: unknown;
  try { j = JSON.parse(json); } catch { return null; }
  if (!isObj(j) || j.konium !== 1 || typeof j.name !== 'string' || !Array.isArray(j.sheets) || !Array.isArray(j.documents)) return null;
  const sheets: SheetNotes[] = [];
  for (const s of j.sheets) {
    if (!isObj(s) || !plainName(s.sheet) || typeof s.file !== 'string' || !isObj(s.ids) || !point(s.frame)) return null;
    const ids: Record<string, number> = Object.create(null) as Record<string, number>;
    for (const [k, v] of Object.entries(s.ids)) if (Number.isInteger(v) && (v as number) >= 0) ids[k] = v as number;
    sheets.push({ sheet: s.sheet, file: s.file, ids, frame: { x: s.frame.x, y: s.frame.y } });
  }
  let board: Notes['board'] = null;
  if (isObj(j.board)) {
    const b = j.board;
    if (!plainName(b.document) || !Array.isArray(b.links) || !isObj(b.layers) || !point(b.frame)) return null;
    board = { document: b.document, frame: { x: b.frame.x, y: b.frame.y }, links: b.links.filter((l): l is { ids: string[]; keys: string[] } => isObj(l) && texts(l.ids) && l.ids.length > 0 && texts(l.keys) && l.keys.length > 0),
      layers: Object.fromEntries(Object.entries(b.layers).filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) > 0 && (e[1] as number) < 0x1000000)) };
  }
  const documents = j.documents.filter((d): d is { name: string; entry: string } => isObj(d) && plainName(d.name) && typeof d.entry === 'string').map((d) => ({ name: d.name, entry: d.entry }));
  return { konium: 1, name: j.name, global: j.global === true, madeRoot: typeof j.madeRoot === 'string' ? j.madeRoot : null, sheets, board, project: plainName(j.project) ? j.project : null, documents };
}

export interface BackInput {
  /** The .konium file. */ pack: Uint8Array;
  /** The KiCad project's name now, and its files as they are now by their paths from its folder. */
  name: string; files: Map<string, string>;
  step?: (s: string) => Promise<void>;
}

/** The project as it was exported with what was changed in KiCad since; null when the file isn't one of these, or the KiCad project isn't the one it was written with. */
export async function backFromKicad(i: BackInput): Promise<{ project: ImportedProject; messages: ImportMessage[] } | null> {
  let entries: Map<string, Uint8Array>;
  try { entries = new Map(unzipSync(i.pack).map((e) => [e.name, e.bytes])); } catch { return null; }
  const td = new TextDecoder();
  const notes = notesOf(td.decode(entries.get('notes.json') ?? new Uint8Array()));
  if (!notes) return null;
  const messages: ImportMessage[] = [];
  const say = (source: string, message: string, level: ImportMessage['level'] = 'info', shown = true) => { messages.push({ level, source, message, ...(level === 'info' && shown ? { shown } : {}) }); };
  const own = new Map(notes.documents.flatMap((d) => { const b = entries.get(d.entry); return b ? [[d.name, b] as [string, Uint8Array]] : []; }));
  const then = new Map([...entries].filter(([n]) => n.startsWith('kicad/')).map(([n, b]) => [normPath(n.slice(6)), td.decode(b)]));
  // The files as they are now, by the names they were written with (a project saved under another name: its own files are named after it)
  const now = new Map<string, string>();
  for (const [p, t] of i.files) { const m = /^([^/]*)(\.kicad_(?:pro|sch|pcb|dru|prl))$/i.exec(normPath(p)); now.set(m && m[1]!.toLowerCase() === i.name.toLowerCase() ? `${notes.name}${m[2]!.toLowerCase()}` : normPath(p), t); }
  const root = `${notes.name}.kicad_sch`, pcb = `${notes.name}.kicad_pcb`, pro = `${notes.name}.kicad_pro`;
  const settings = (m: Map<string, string>) => projectSettings(m.get(pro) ?? '{}');
  const s0 = settings(then), s1 = now.has(pro) ? settings(now) : s0;

  const docs = new Map(own), dropped: string[] = [], added: ImportedDoc[] = [];
  let anyKnown = false;
  const told = (name: string, r: BackReport, bytes: () => Uint8Array) => {
    const what = [r.changed && `${count(r.changed, 'object')} changed`, r.added && `${r.added} added`, r.removed && `${r.removed} removed`].filter(Boolean).join(', ');
    if (what) docs.set(name, bytes());
    say(name, what ? `${what} in KiCad; the rest as it was` : 'As it was: nothing changed in KiCad', 'info', !!what);
    for (const n of r.notes) say(name, n, /left out|stays as it was|set them here/.test(n) ? 'warn' : 'info');
  };
  const read = (s: ConvertedSheet) => ({ doc: readSchDoc(s.bytes, s.name), made: s.made! });
  const nets = (sheets: ConvertedSheet[] | null, tree: ReturnType<typeof parseBoard>) => {
    if (!sheets?.length) return undefined;
    try { return netNamesFrom(tree, compileProject(sheets.map((d) => ({ name: d.name, doc: readSchDoc(d.bytes, d.name) })), { scope: 2 }).nets); } catch { return undefined; }
  };

  /* ── the schematics ── */
  let was: ConvertedSheet[] | null = null, are: ConvertedSheet[] | null = null;
  if (notes.sheets.length && then.has(root) && now.has(root)) {
    await i.step?.(`${i.name}: schematics`);
    const frames = new Map(notes.sheets.map((s) => [normPath(s.file), s.frame]));
    const sch = (m: Map<string, string>) => new Map([...m].filter(([p]) => /\.kicad_sch$/i.test(p)));
    was = convertSchematics(sch(then), root, i.name, frames);
    are = convertSchematics(sch(now), root, i.name, frames);
    // Which sheet read is which document here: a file's first use its first, the second its second …
    const uses = (l: ConvertedSheet[]) => { const m = new Map<string, ConvertedSheet[]>(); for (const s of l) m.set(s.file.toLowerCase(), [...(m.get(s.file.toLowerCase()) ?? []), s]); return m; };
    const w = uses(was), k = uses(are), nth = new Map<string, number>(), here = new Map<string, string>();
    const pairs = notes.sheets.map((s) => {
      const f = normPath(s.file).toLowerCase(), n = nth.get(f) ?? 0;
      nth.set(f, n + 1);
      const a = w.get(f)?.[n], b = k.get(f)?.[n];
      if (b) here.set(b.name, s.sheet);
      return { s, a, b };
    });
    // (a sheet symbol of a repeated sheet: its document's name for each of its uses)
    for (const [f, list] of k) { const first = notes.sheets.find((s) => normPath(s.file).toLowerCase() === f); if (first) for (const x of list) if (!here.has(x.name)) here.set(x.name, first.sheet); }
    const taken = new Set(notes.documents.map((d) => d.name.toLowerCase()));
    const fresh = are.filter((x) => !here.has(x.name) && normPath(notes.madeRoot ?? '') !== x.file);
    for (const x of fresh) { let n = x.name; for (let q = 2; taken.has(n.toLowerCase()); q++) n = x.name.replace(/(\.SchDoc)$/i, `_${q}$1`); taken.add(n.toLowerCase()); here.set(x.name, n); }
    const ctx = { global: notes.global, nameHere: (n: string) => here.get(n) ?? n };
    if (pairs.some(({ a, b }) => a && b && [...a.made!.keys()].some((id) => b.made!.has(id)))) anyKnown = true;
    if (anyKnown) {
      for (const { s, a, b } of pairs) {
        const bytes = own.get(s.sheet);
        if (!bytes || !a) continue;
        if (!b) { dropped.push(s.sheet); say(s.sheet, 'No longer in the design in KiCad: left out of the project', 'warn'); continue; }
        const doc = readSchDoc(bytes, s.sheet);
        const r = sheetBack(doc, s, read(a), read(b), ctx);
        told(s.sheet, r, () => writeSchDoc(doc));
      }
      for (const x of fresh) { added.push({ name: here.get(x.name)!, bytes: renamed(x, here) }); say(here.get(x.name)!, 'A sheet added in KiCad'); }
      // The root sheet made for KiCad: of use here only if something was drawn on it
      if (notes.madeRoot) {
        const a = was.find((x) => x.file === normPath(notes.madeRoot!)), b = are.find((x) => x.file === normPath(notes.madeRoot!));
        const drawn = a && b ? [...b.made!.keys()].filter((id) => !a.made!.has(id) && readSchDoc(b.bytes, b.name).records[b.made!.get(id)![0]]?.bag?.int('RECORD') !== 15) : [];
        if (b && drawn.length) {
          const n = taken.has(b.name.toLowerCase()) ? b.name.replace(/(\.SchDoc)$/i, ' (KiCad root)$1') : b.name;
          added.push({ name: n, bytes: renamed(b, here) });
          say(n, `${count(drawn.length, 'object')} drawn in KiCad on the root sheet that holds the others there: added to the project as a sheet of its own`, 'warn');
        }
      }
    }
  }

  /* ── the board ── */
  if (notes.board && then.has(pcb) && now.has(pcb) && own.has(notes.board.document)) {
    await i.step?.(`${i.name}: board`);
    const b = notes.board;
    const conv = (m: Map<string, string>, sheets: ConvertedSheet[] | null, s: typeof s0) => { const tree = parseBoard(m.get(pcb)!); return convertBoard('', { name: b.document, tree, rules: s.rules, netNames: nets(sheets, tree), frame: b.frame, tell: true }).from!; };
    const a = conv(then, was, s0), k = conv(now, are, s1);
    const ids = new Set(a.prims.values());
    if ([...k.prims.values()].some((id) => ids.has(id))) {
      anyKnown = true;
      const doc = readPcbDoc(own.get(b.document)!, b.document);
      const r = boardBack(doc, b, a, k);
      told(b.document, r, () => writePcbDoc(doc));
    }
  }
  if (!anyKnown) return null;

  /* ── the project ── */
  const names = notes.documents.map((d) => d.name).filter((n) => docs.has(n) && !dropped.includes(n));
  const src = entries.get('konium/project');
  const prj = notes.project && src ? readPrjPcb(src, notes.project) : newPrjPcb(`${notes.name}.PrjPcb`);
  if (!src) for (const n of names) addDocument(prj, n);
  for (const n of dropped) { const at = prj.documents.find((p) => docBaseName(p).toLowerCase() === n.toLowerCase()); if (at) removeDocument(prj, at); }
  for (const d of added) addDocument(prj, d.name);
  // Text variables changed there: the project's parameters
  const v0 = new Map(s0.variables.map((v) => [v.name, v.value])), v1 = new Map(s1.variables.map((v) => [v.name, v.value]));
  if ([...new Set([...v0.keys(), ...v1.keys()])].some((n) => v0.get(n) !== v1.get(n))) {
    const list = new Map(projectParameters(prj).map((v) => [v.name, v.value]));
    for (const n of v0.keys()) if (!v1.has(n)) list.delete(n);
    for (const [n, v] of v1) if (v0.get(n) !== v) list.set(n, v);
    setProjectParameters(prj, [...list].map(([name, value]) => ({ name, value })));
    say(prj.name, 'Text variables changed in KiCad: the project\'s parameters are as they are there');
  }
  // KiCad's own settings (its project's, custom rules, local ones), for the next time it goes there
  for (const [key, ext] of [['Project', 'pro'], ['Rules', 'dru'], ['Local', 'prl']] as const) { const f = `${notes.name}.kicad_${ext}`, t = now.get(f); if (t !== undefined && t !== then.get(f)) iniSet(prj, 'KiCad', key, keepLine(t)); }
  return { project: { name: prj.name.replace(/\.PrjPcb$/i, ''), prj: { name: prj.name, bytes: writePrjPcb(prj) }, documents: [...names.map((n) => ({ name: n, bytes: docs.get(n)! })), ...added], back: messages.some((m) => m.shown || m.level !== 'info') ? 'changed' : 'as it was' }, messages };
}

/** A sheet read from KiCad under the names its sheets have here. */
function renamed(s: ConvertedSheet, here: Map<string, string>): Uint8Array {
  const doc: SchDocument = readSchDoc(s.bytes, s.name);
  let any = false;
  for (const r of doc.records) if (r.bag?.int('RECORD', -1) === 33) { const t = r.bag.get('TEXT') ?? '', n = here.get(t); if (n && n !== t) { r.bag.set('TEXT', n); any = true; } }
  return any ? writeSchDoc(doc) : s.bytes;
}
