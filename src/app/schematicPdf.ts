/**
 * File › PDF to Schematic: the pages chosen are read and redrawn as sheets of a new project, with a library of their symbols and
 * the PDF beside them. What the reader was unsure of goes to Messages, each entry with its place; the Original panel shows the page
 * that a sheet was redrawn from. Everything happens on this computer: nothing is sent and no model is asked.
 */
import { signal } from '@preact/signals';
import ReadWorker from '../schread/worker?worker&inline';
import { openSchematic, readSchematic, type Opened, type PageReader, type PictureReader, type SchematicResult } from '../schread';
import type { DrawnPdf } from '../schread/pdf';
import { openDrawing } from '../schread/picture';
import type { PageRead } from '../schread/types';
import type { Vec2 } from '../core/geom';
import { SCH_UNIT } from '../core/units';
import { openProject } from './importFiles';
import { openProjectDocument } from './actions';
import { dockPanel, layout, panelOpen, setLayout } from './dock/store';
import { findPanel, resizeZone } from './dock/layout';
import { activeId, docs, log, messages, notify, projects, type OpenDoc } from './state';

export const PDF_SOURCE = 'PDF to Schematic';

/* ─── reading beside the window ─────────────────────────────────────────── */

/** Pages read in a worker, one after the other, pictures followed and read there too. `stop` ends it at once. */
function reader(progress?: (share: number) => void): { read: PageReader; scan: PictureReader; stop(): void } {
  const w = new ReadWorker(); let settle: { resolve(r: unknown): void; reject(e: Error): void } | null = null;
  w.onmessage = (e: MessageEvent<{ done?: unknown; share?: number; error?: string }>) => { if (e.data.share !== undefined) { progress?.(e.data.share); return; } const s = settle; settle = null; if (e.data.done) s?.resolve(e.data.done); else s?.reject(new Error(e.data.error ?? 'The page could not be read')); };
  w.onerror = (e) => { const s = settle; settle = null; s?.reject(new Error(e.message || 'The reader stopped')); };
  const ask = <T,>(q: unknown) => new Promise<T>((resolve, reject) => { settle = { resolve: resolve as (r: unknown) => void, reject }; w.postMessage(q); });
  return { read: (ink, page, known) => ask<PageRead>({ ink, page, known }), scan: (what) => ask<Awaited<ReturnType<PictureReader>>>(what), stop() { w.terminate(); const s = settle; settle = null; s?.reject(new Error('Stopped')); } };
}

export const openPdf = (bytes: Uint8Array, name: string, progress?: (done: number, of: number) => void): Promise<Opened> => openSchematic(bytes, name, progress);

export interface Redrawing { result: Promise<SchematicResult>; stop(): void }
/** Reads the pages chosen, saves the project (into `outDir`) or keeps it here until it is saved, and opens it with its first sheet in front. */
export function redraw(o: Opened, bytes: Uint8Array, pages: number[], opts: { global?: boolean; outDir?: FileSystemDirectoryHandle | null; progress?: (s: string) => void }): Redrawing {
  let page = 1; const r = reader((share) => opts.progress?.(`Page ${page} of ${pages.length}: ${share < 0.4 ? 'following its lines' : 'reading its words'}, ${Math.round(share * 100)}%`));
  const run = async (): Promise<SchematicResult> => {
    try {
      const s = await readSchematic(o, pages, { global: opts.global, read: r.read, scan: r.scan, progress: (n, of) => { page = n + 1; opts.progress?.(n < of ? `Reading page ${n + 1} of ${of}...` : 'Drawing the sheets...'); }, pause: () => new Promise((done) => { setTimeout(done); }) });
      await openProject({ name: s.name, prj: s.project, documents: [...s.sheets.map((x) => ({ name: x.name, bytes: x.bytes })), s.library, { name: s.source, bytes }] }, opts.outDir ?? null);
      const p = [...projects.value].reverse().find((x) => x.name === s.project.name), first = docs.value.find((d) => d.projectId === p?.id && d.name === s.sheets[0]?.name); if (first) activeId.value = first.id;
      // (what an earlier reading of the same sheets said is over)
      const names = new Set(s.sheets.map((x) => x.name)); messages.value = messages.value.filter((m) => m.source !== PDF_SOURCE || !names.has(m.doc));
      for (const sheet of s.sheets) log(sheet.name, s.doubts.filter((d) => d.sheet === sheet.name).map((d) => ({ level: 'warn' as const, message: d.what, locate: () => showOriginalAt(sheet.name, d.at, p?.id) })), PDF_SOURCE);
      return s;
    } finally { r.stop(); }
  };
  return { result: run(), stop: r.stop };
}

/* ─── the page a sheet was redrawn from ──────────────────────────────────── */

export interface Original { file: string; page: number; /** Sheet units (10 mil) for a point of the page, and where its left lower corner lies. */ k: number; x: number; y: number }
/** What a sheet's own record says of the page it was redrawn from (KONIUMPDF), or null. */
export function originalOf(od: OpenDoc | null | undefined): Original | null {
  if (od?.doc.kind !== 'SchDoc') return null; const said = od.doc.records.find((r) => r.bag?.int('RECORD') === 31)?.bag?.get('KONIUMPDF'); if (!said) return null;
  const [page, k, x, y, ...file] = said.split(';'), n = [page, k, x, y].map(Number); return n.length === 4 && n.every(Number.isFinite) && n[0]! >= 1 && n[1]! > 0.01 && file.length ? { page: n[0]!, k: n[1]!, x: n[2]!, y: n[3]!, file: file.join(';') } : null;
}
/** The PDFs opened for the panel, by the project and their name. */
const pdfs = new Map<string, Promise<DrawnPdf>>();
export function pdfOf(od: OpenDoc, o: Original): Promise<DrawnPdf> | null {
  const p = projects.value.find((x) => x.id === od.projectId), f = p?.files.get(o.file.toLowerCase()); if (!f) return null;
  const key = `${p!.id}|${f.name}|${f.bytes.length}`; let got = pdfs.get(key); if (!got) { got = openDrawing(f.bytes, f.name); pdfs.set(key, got); got.catch(() => pdfs.delete(key)); } return got;
}
/** The place that was asked for last, in the coordinates of its sheet: the panel marks it. */
export const markedPlace = signal<{ doc: string; at: Vec2 } | null>(null);
/** The panel beside the sheet, wide enough to compare the two when it opens first. */
export function openOriginal(): void {
  const was = panelOpen('original'); dockPanel('original'); if (was) return;
  const side = findPanel(layout.value, 'original')?.side; if (side === 'left' || side === 'right') setLayout(resizeZone(layout.value, side, Math.max(layout.value.zones[side].size, Math.min(620, Math.round(window.innerWidth * 0.36)))));
}
/** The sheet in front at one place, and the page it came from beside it. */
export function showOriginalAt(sheet: string, at: Vec2, project?: string): void {
  const find = () => docs.value.find((d) => d.name === sheet && d.doc.kind === 'SchDoc' && (!project || d.projectId === project)); let od = find();
  if (!od) { const p = projects.value.find((x) => x.id === project), path = p?.prj.documents.find((d) => d.split(/[\\/]/).pop() === sheet); if (p && path) { openProjectDocument(p, path); od = find(); } }
  if (!od) { notify(`${sheet} isn't open`, 'error'); return; }
  const here = activeId.value === od.id, p = { x: at.x * SCH_UNIT, y: at.y * SCH_UNIT }; activeId.value = od.id; openOriginal(); markedPlace.value = { doc: sheet, at: p };
  const go = () => { const v = od.editor?.viewport; if (!v) return; const half = 90 * SCH_UNIT; v.fitBox({ minX: p.x - half, minY: p.y - half, maxX: p.x + half, maxY: p.y + half }); }; 
  // (a document just opened is fitted to its window first)
  if (here) { go(); return; } let n = 0; const wait = window.setInterval(() => { if (!od!.editor?.viewport?.laidOut && ++n < 60) return; clearInterval(wait); setTimeout(go, 80); }, 50);
}
