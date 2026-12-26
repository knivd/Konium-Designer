/**
 * A board house's files read back (26.273): the Gerber zip opened, every file in it read by the
 * program's Gerber and drill readers (which know nothing of the board), and what they hold held
 * against the board: a pad on each copper layer where the board has one, every hole at its place
 * and of its size, the board's edge on a layer of its own. The bill and the placement list are
 * read the same way: a house refuses, or asks about, a part that one names and the other does not.
 */
import { camLayerFrom, type CamLayer } from '../formats/cam/camDoc';
import { inside, piecesOf, type Piece } from '../formats/cam/camAnalysis';
import { gerberExtension, stackFor, type OutputFile } from '../formats/gerber/gerber';
import { unzipSync } from '../formats/inflate';
import type { Vec2 } from '../core/geom';
import { UNITS_PER_MM } from '../core/units';
import { isCopper, layerName } from './layers';
import type { PcbDocument } from './pcb';

export interface FilesRead {
  /** Gerber layers and drill files read. */
  layers: number; drills: number;
  /** Pads found on copper, holes found, of how many the board has. */
  pads: number; padsOf: number; holes: number; holesOf: number;
  /** The board's edge is on a layer of the files. */
  edge: boolean;
  /** What the files do not have that the board has, or have and it has not, in words. */
  faults: string[];
}

const SLACK = UNITS_PER_MM * 0.02;
const some = (list: string[], most = 6): string => `${list.slice(0, most).join(', ')}${list.length > most ? ` and ${list.length - most} more` : ''}`;
const mm = (v: number) => `${+(v / UNITS_PER_MM).toFixed(2)} mm`;

/** Pieces by the squares of a grid their boxes touch: the few that can lie over a point. */
function over(pieces: Piece[], cell: number): (p: Vec2) => boolean {
  const grid = new Map<string, Piece[]>(), wide: Piece[] = [];
  for (const q of pieces) {
    const x0 = Math.floor(q.box.minX / cell), x1 = Math.floor(q.box.maxX / cell), y0 = Math.floor(q.box.minY / cell), y1 = Math.floor(q.box.maxY / cell);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) { wide.push(q); continue; }
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = `${x}:${y}`, l = grid.get(k); if (l) l.push(q); else grid.set(k, [q]); }
  }
  const hits = (q: Piece, p: Vec2) => p.x >= q.box.minX - SLACK && p.x <= q.box.maxX + SLACK && p.y >= q.box.minY - SLACK && p.y <= q.box.maxY + SLACK && q.polys.some((poly) => inside(p, poly));
  return (p) => (grid.get(`${Math.floor(p.x / cell)}:${Math.floor(p.y / cell)}`) ?? []).some((q) => hits(q, p)) || wide.some((q) => hits(q, p));
}

const near = (p: Vec2, net: number): string => `${Math.round(p.x / 1000)}:${Math.round(p.y / 1000)}:${net}`;
/** Where the tracks of a layer end, and the net they are of. */
function endsOn(doc: PcbDocument, layer: number): Set<string> {
  return new Set(doc.prims.flatMap((p) => (p.kind === 'track' && p.layer === layer && !p.keepout ? [near(p.a, p.net), near(p.b, p.net)] : [])));
}

/** A .csv's rows (quoted fields with commas in them kept whole). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], v = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) { if (c === '"') { if (text[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(v); v = ''; }
    else if (c === '\n') { row.push(v.replace(/\r$/, '')); rows.push(row); row = []; v = ''; }
    else v += c;
  }
  if (v || row.length) { row.push(v); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}
/** The designators a file's column of that name lists ("R1, R2"). */
export function listed(f: OutputFile | undefined): string[] | null {
  if (!f || f.bytes) return null;
  const rows = csvRows(f.text), head = rows.findIndex((r) => r.some((c) => c.trim() === 'Designator'));
  if (head < 0) return null;
  const at = rows[head]!.findIndex((c) => c.trim() === 'Designator');
  return rows.slice(head + 1).flatMap((r) => (r[at] ?? '').split(',').map((d) => d.trim()).filter(Boolean));
}

export function readBack(doc: PcbDocument, files: OutputFile[]): FilesRead {
  const out: FilesRead = { layers: 0, drills: 0, pads: 0, padsOf: 0, holes: 0, holesOf: 0, edge: false, faults: [] };
  const zip = files.find((f) => f.bytes && /\.zip$/i.test(f.name));
  if (!zip) { out.faults.push('There is no zip of Gerber files among them'); return out; }
  const read: CamLayer[] = [];
  for (const e of unzipSync(zip.bytes!)) {
    const l = camLayerFrom(e.name, new TextDecoder('latin1').decode(e.bytes));
    if (!l) { out.faults.push(`${e.name} could not be read`); continue; }
    for (const w of l.data.warnings) out.faults.push(`${e.name}: ${w}`);
    read.push(l); if (l.data.kind === 'drill') out.drills++; else out.layers++;
  }
  const o = doc.board.origin, at = (p: Vec2): Vec2 => ({ x: p.x - o.x, y: p.y - o.y });
  // Copper: over each pad there is copper in the layer's file (a plane's file is its negative: left out). A pad that
  // its hole takes away has none; an inner layer has only the pads something on it is joined to, so those a track of their net ends on are looked for
  const stack = doc.board.copperStack.filter(isCopper);
  for (const layer of stack) {
    const inner = layer !== doc.board.copperStack[0] && layer !== doc.board.copperStack.at(-1);
    const ends = inner ? endsOn(doc, layer) : null;
    const pads = doc.prims.flatMap((p) => { if (p.kind !== 'pad') return []; const s = stackFor(p, layer, doc); return s && Math.min(s.w, s.h) > p.hole && (!ends || ends.has(near(p.at, p.net))) ? [p] : []; });
    const name = doc.board.layerNames.get(layer) ?? layerName(layer), ext = gerberExtension(layer).toLowerCase();
    const l = read.find((r) => r.data.kind === 'gerber' && r.name.toLowerCase().endsWith(ext.startsWith('.') ? ext : `.${ext}`));
    out.padsOf += pads.length;
    if (!l) { out.faults.push(`There is no file for ${name}`); continue; }
    const covered = over(piecesOf(l), UNITS_PER_MM * 2);
    // (its middle and four places near its edges: a track that only ends on the pad does not stand in for it)
    const gone = pads.filter((p) => {
      const q = stackFor(p, layer, doc)!, a = (p.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      return ![[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]].every(([x, y]) => covered(at({ x: p.at.x + x! * q.w * cos - y! * q.h * sin, y: p.at.y + x! * q.w * sin + y! * q.h * cos })));
    });
    out.pads += pads.length - gone.length;
    if (gone.length) out.faults.push(`${l.name} has no copper at ${some(gone.map((p) => `${doc.components.find((c) => c.index === p.component)?.designator ?? 'a free pad'}${p.name ? `-${p.name}` : ''}`))}`);
  }
  // Holes: each at its place and of its size, and none that the board has not
  const hits = read.flatMap((l) => (l.data.kind === 'drill' ? [...l.data.hits.map((h) => ({ at: h.slot ? { x: (h.at.x + h.slot.x) / 2, y: (h.at.y + h.slot.y) / 2 } : h.at, d: (l.data as { tools: Map<number, number> }).tools.get(h.tool) ?? 0 })),
    ...l.data.routes.map((r) => ({ at: { x: r.path.reduce((n, p) => n + p.x, 0) / r.path.length, y: r.path.reduce((n, p) => n + p.y, 0) / r.path.length }, d: (l.data as { tools: Map<number, number> }).tools.get(r.tool) ?? 0 }))] : []));
  const cell = UNITS_PER_MM, byCell = new Map<string, { at: Vec2; d: number }[]>();
  for (const h of hits) { const k = `${Math.round(h.at.x / cell)}:${Math.round(h.at.y / cell)}`, l = byCell.get(k); if (l) l.push(h); else byCell.set(k, [h]); }
  const lost: string[] = [];
  for (const p of doc.prims) {
    if ((p.kind !== 'pad' && p.kind !== 'via') || p.hole <= 0) continue;
    out.holesOf++;
    const c = at(p.at), x = Math.round(c.x / cell), y = Math.round(c.y / cell);
    let ok = false;
    for (let i = -1; i <= 1 && !ok; i++) for (let j = -1; j <= 1 && !ok; j++) ok = (byCell.get(`${x + i}:${y + j}`) ?? []).some((h) => Math.hypot(h.at.x - c.x, h.at.y - c.y) <= SLACK && Math.abs(h.d - p.hole) <= SLACK);
    if (ok) out.holes++; else lost.push(`${mm(p.hole)} at ${mm(c.x)}, ${mm(c.y)}`);
  }
  if (lost.length) out.faults.push(`The drill files lack ${lost.length === 1 ? 'a hole' : `${lost.length} holes`}: ${some(lost, 3)}`);
  // The board's edge: a layer whose drawing is as wide and as high as the board and lies where it does
  const shape = doc.board.outline;
  if (shape.length > 2) {
    const xs = shape.map((p) => p.x - o.x), ys = shape.map((p) => p.y - o.y), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    out.edge = read.some((l) => {
      if (l.data.kind !== 'gerber' || !/\.(gm\d*|gko)$/i.test(l.name)) return false;
      const pts = l.data.objects.flatMap((q) => (q.kind === 'draw' || q.kind === 'arc' ? [q.a, q.b] : []));
      // (another drawing on the layer may reach past the edge: what counts is that the edge's four sides are drawn)
      return [0, 1, 2, 3].every((i) => pts.some((p) => Math.abs((i % 2 ? p.y : p.x) - box[i]!) <= SLACK));
    });
    if (!out.edge) out.faults.push('No file has the edge of the board');
  }
  // The bill and the placement list name the same parts
  const bill = listed(files.find((f) => /-BOM[^/]*\.csv$/i.test(f.name))), placed = listed(files.find((f) => /(-CPL-|-Centroid-)[^/]*\.csv$/i.test(f.name)));
  if (bill && placed) {
    const inBill = new Set(bill), inList = new Set(placed), noPlace = bill.filter((d) => !inList.has(d)), noBill = placed.filter((d) => !inBill.has(d));
    if (noPlace.length) out.faults.push(`In the bill of materials and not in the placement list: ${some(noPlace)}`);
    if (noBill.length) out.faults.push(`In the placement list and not in the bill of materials: ${some(noBill)}`);
  }
  return out;
}
