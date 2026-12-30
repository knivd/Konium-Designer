/**
 * From a design of the Design Builder to documents of a project: its sheet with a library of its footprints, then a board placed
 * and routed (src/design/board.ts), then everything Ready to Order checks and the board house's files. The board is made of the
 * project's sheets as they stand, so what somebody changed on the sheet meanwhile is on the board too.
 */
import { compileProject, type CompiledProject } from '../model/compile';
import type { PcbDocument } from '../model/pcb';
import type { RouteJob } from '../model/autoroute';
import { writePcbDoc } from '../formats/altium/pcbdoc';
import { PcbEditor } from '../editors/pcb/PcbEditor';
import type { Composed } from '../design/compose';
import type { DesignAnswer } from '../ai/designJob';
import { currentProjectId, docs, notify, projects, type OpenDoc, type Project } from './state';
import { addNewDocument, cmdClose, createProject } from './actions';
import { compileOptions, projectSheets } from './project';
import { footprintFinder } from './eco';
import { deliverOutputs } from './dialogs/Outputs';
import { checkOrder, currentOrder, orderReport, orderVerdict, saveOrderSetup, type PanelRun } from './orderRun';
import { docBaseName, removeDocument } from '../formats/altium/prjpcb';

/** The names a project has already, open or not. */
const names = (p: Project): Set<string> => new Set([...p.files.keys(), ...p.prj.documents.map((d) => docBaseName(d).toLowerCase())]);
const freeProject = (name: string): string => { let n = name, k = 2; while (projects.value.some((p) => p.name.toLowerCase() === `${n}.PrjPcb`.toLowerCase())) n = `${name} ${k++}`; return n; };
const freeDoc = (p: Project, name: string, ext: string): string => { const has = names(p); let n = name, k = 2; while (has.has(`${n}.${ext}`.toLowerCase())) n = `${name} ${k++}`; return n; };

/** What was made in each project, and how each document stood then: a new design takes the place of the last one made there. */
interface Kept { name: string; bytes: Uint8Array | undefined; mark: unknown }
const kept = new Map<string, Map<string, Kept>>();
const openIn = (p: Project, name: string): OpenDoc | undefined => docs.value.find((d) => d.projectId === p.id && d.name.toLowerCase() === name.toLowerCase());
function keep(p: Project, name: string): void { (kept.get(p.id) ?? kept.set(p.id, new Map()).get(p.id)!).set(name.toLowerCase(), { name, bytes: p.files.get(name.toLowerCase())?.bytes, mark: openIn(p, name)?.editor?.undo.checkpoint() }); }
const keptIn = (p: Project): Kept[] => [...(kept.get(p.id)?.values() ?? [])].filter((k) => p.prj.documents.some((d) => docBaseName(d).toLowerCase() === k.name.toLowerCase()));

/** What a design would find in a project: no sheet with parts, only what was made there before, or sheets of somebody's own. */
export type Room = 'empty' | 'made' | 'taken';
export function roomIn(p: Project): Room {
  const sheets = projectSheets(p).filter((s) => s.doc.objects.some((o) => o.kind === 'component')); if (!sheets.length) return 'empty';
  const mine = new Set(keptIn(p).map((k) => k.name.toLowerCase())); return sheets.every((s) => mine.has(s.name.toLowerCase())) ? 'made' : 'taken';
}
/** The documents made in a project that somebody has changed since. */
export const changedIn = (p: Project): string[] => keptIn(p).filter((k) => { const od = openIn(p, k.name); return od ? od.editor?.undo.checkpoint() !== k.mark : p.files.get(k.name.toLowerCase())?.bytes !== k.bytes; }).map((k) => k.name);
/** What was made in a project goes out of it (files on disk stay where they are, as Remove from Project leaves them). */
async function takeOut(p: Project): Promise<void> {
  for (const k of keptIn(p)) { await cmdClose(openIn(p, k.name) ?? null, false); const path = p.prj.documents.find((d) => docBaseName(d).toLowerCase() === k.name.toLowerCase()); if (path) removeDocument(p.prj, path); p.files.delete(k.name.toLowerCase()); }
  kept.delete(p.id);
}

export interface Opened { project: string; sheet: string; /** The project's sheets hold this design alone, so that its board can be made. */ alone: boolean }
/** The sheet as a document with a library of its footprints beside it, in a project of its own or in one there is: there it has the project's name, unless other sheets are in it. */
export async function openDesign(answer: DesignAnswer, made: Composed, into: Project | null, foot?: string): Promise<Opened | null> {
  const [{ blockLibrary }, { compose }] = await Promise.all([import('../design/library'), import('../design/compose')]);
  const room = into ? roomIn(into) : 'empty'; if (into && room === 'made') await takeOut(into);
  const p = into ?? await createProject({ name: freeProject(answer.name), createFolder: false }), name = freeDoc(p, into && room !== 'taken' ? into.name.replace(/\.[^.]+$/, '') : answer.name, 'SchDoc');
  // Beside other sheets its parts go on from their numbers
  const after: Record<string, number> = {}; if (into && room === 'taken') for (const x of projectSheets(p)) for (const o of x.doc.objects) if (o.kind === 'component') { const q = /^([A-Z]+)(\d+)$/i.exec(o.designator); if (q) after[q[1]!.toUpperCase()] = Math.max(after[q[1]!.toUpperCase()] ?? 0, Number(q[2])); }
  const sheet = (Object.keys(after).length ? compose(answer.uses, { after, foot }).file : null) ?? made.file!;
  addNewDocument(`${name}.PcbLib`, blockLibrary(sheet, `${name}.PcbLib`), p);
  if (!addNewDocument(`${name}.SchDoc`, sheet, p)) return null;
  keep(p, `${name}.PcbLib`); keep(p, `${name}.SchDoc`);
  notify(`${name}.SchDoc is open in ${p.name}, with the footprints of its parts in ${name}.PcbLib`);
  return { project: p.id, sheet: `${name}.SchDoc`, alone: room !== 'taken' };
}

/** One sheet with a library of its footprints, in the project in front or in one of its own. */
export async function openSheetOf(sheet: Uint8Array, title: string): Promise<boolean> {
  const { blockLibrary } = await import('../design/library'), stem = title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Block', front = projects.value.find((x) => x.id === currentProjectId.value);
  const p = front ?? await createProject({ name: freeProject(stem), createFolder: false }), name = freeDoc(p, stem, 'SchDoc');
  addNewDocument(`${name}.PcbLib`, blockLibrary(sheet, `${name}.PcbLib`), p); if (!addNewDocument(`${name}.SchDoc`, sheet, p)) return false;
  notify(`${name}.SchDoc is open in ${p.name}, with the footprints of its parts in ${name}.PcbLib`); return true;
}

export interface BoardAsk { size: [number, number] | null; holes: boolean; /** 0: two, and four where two are not enough. */ layers: 0 | 2 | 4; house: string }
export interface BoardDone { board: string; w: number; h: number; layers: 2 | 4; parts: number; routed: number; open: number; vias: number; left: string[]; unnamed: string[]; faults: number; tries: number; ms: number; order: PanelRun | null }
/** The board of an opened design: made, opened in its project and checked as Ready to Order does. */
export async function makeTheBoard(at: Opened, c: Composed, ask: BoardAsk, job: RouteJob, say: (what: string) => void): Promise<BoardDone> {
  const p = projects.value.find((x) => x.id === at.project); if (!p) throw new Error('Its project is closed: open the schematic again');
  const { makeBoard } = await import('../design/board'), project: CompiledProject = compileProject(projectSheets(p), compileOptions(p)), find = footprintFinder(p), stem = freeDoc(p, at.sheet.replace(/\.schdoc$/i, ''), 'PcbDoc'), name = `${stem}.PcbDoc`;
  const bad = project.messages.filter((m) => m.level === 'error'); if (bad.length) throw new Error(`The schematic has ${bad.length === 1 ? 'an error' : `${bad.length} errors`}: ${bad[0]!.message}`);
  const m = await makeBoard(c, project, find, name, { size: ask.size ?? undefined, holes: ask.holes, layers: ask.layers, job, say });
  if (job.cancelled) throw new Error('Stopped');
  const od = addNewDocument(name, writePcbDoc(m.doc), p), ed = od?.editor instanceof PcbEditor ? od.editor : null, setup = { house: ask.house, profile: '', assembly: true, boards: 5, variant: '' };
  let order: PanelRun | null = null;
  if (od && ed) { say('Checking everything'); saveOrderSetup(od.name, setup); await checkOrder(p, ed, setup, footprintFinder(p)); order = currentOrder(ed); }
  keep(p, name);
  return { board: name, w: m.plan.w, h: m.plan.h, layers: m.layers, parts: (m.doc as PcbDocument).components.length, routed: (m.run?.before ?? 0) - m.open, open: m.open, vias: m.run?.vias ?? 0, left: m.left, unnamed: m.unnamed, faults: m.faults.length, tries: m.tries, ms: m.ms, order };
}

/** The house's files with the report beside them. */
export async function writeTheFiles(r: PanelRun, house: string): Promise<boolean> { return await deliverOutputs(r.project, r.board, `Files For ${house}`, [...r.files, await orderReport(r, r.looked)]) !== false; }
export { orderVerdict };
