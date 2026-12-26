/**
 * A sheet's title block as a table: rows of cells, each with a small label and what it shows (a
 * document parameter, a fact of the document, or plain text), and a picture down its left side if
 * it has one. The Title Block window edits it as that; the sheet gets it as a template's ordinary
 * lines, texts and picture, which any program that reads the format shows. And back: lines and
 * texts that make such a table (made here, or drawn so by hand elsewhere) are read as one again,
 * so nothing about the table has to be kept beside the drawing.
 */
import type { Vec2 } from '../core/geom';
import { SCH_UNIT } from '../core/units';
import { PropertyBag } from '../formats/altium/props';
import { schStorage, storedBytes, storedFile } from '../formats/altium/schdoc';
import { SR, bagOf, type SchDocument, type SchObject } from './sch';
import { addRecords, uniqueId } from './schEdit';
import { ensureFont, sheetFonts } from './schProps';
import { specialTerms } from './schSpecial';
import { blankLike, storeFiles, templateOf } from './schTemplate';
import { bgrOf } from './schProps';

/** Lengths are in the sheet's units of 10 mil; sizes of text in points. */
export interface TbCell { label: string; /** '=Title', '=SheetNumber+' of '+SheetTotal', or plain text. */ text: string; w: number; /** The size of what it shows, where not the block's. */ size?: number }
export interface TbRow { h: number; cells: TbCell[] }
export interface TbLogo { w: number; name: string; /** Width over height. */ aspect: number; bytes: Uint8Array | null }
export interface TitleBlock { /** Its width; `full`: as wide as the sheet's border. */ w: number; full: boolean; rows: TbRow[]; logo: TbLogo | null; font: string; label: number; value: number; line: string; ink: string }

/** What a cell can show, with the label it usually has. `auto`: the program knows it; the rest are filled in. */
export const TB_FIELDS: { text: string; name: string; label: string; auto?: true }[] = [
  { text: '=Title', name: 'Title', label: 'Title' }, { text: '=DocumentNumber', name: 'Document number', label: 'Number' }, { text: '=Revision', name: 'Revision', label: 'Revision' },
  { text: '=Date', name: 'Date', label: 'Date' }, { text: "=SheetNumber+' of '+SheetTotal", name: 'Sheet number and count', label: 'Sheet' }, { text: '=SheetNumber', name: 'Sheet number', label: 'Sheet' },
  { text: '=SheetTotal', name: 'Number of sheets', label: 'Sheets' },
  { text: '=DrawnBy', name: 'Drawn by', label: 'Drawn by' }, { text: '=CheckedBy', name: 'Checked by', label: 'Checked by' }, { text: '=ApprovedBy', name: 'Approved by', label: 'Approved by' },
  { text: '=Engineer', name: 'Engineer', label: 'Engineer' }, { text: '=Author', name: 'Author', label: 'Author' }, { text: '=CompanyName', name: 'Company', label: '' }, { text: '=Organization', name: 'Organisation', label: '' },
  { text: '=Address1', name: 'Address, line 1', label: '' }, { text: '=Address2', name: 'Address, line 2', label: '' }, { text: '=Address3', name: 'Address, line 3', label: '' }, { text: '=Address4', name: 'Address, line 4', label: '' },
  { text: '=DocumentName', name: 'File name', label: 'File', auto: true }, { text: '=ProjectName', name: 'Project name', label: 'Project', auto: true }, { text: '=SheetSize', name: 'Sheet size', label: 'Size', auto: true },
  { text: '=CurrentDate', name: 'Today\'s date', label: 'Printed', auto: true }, { text: '=CurrentTime', name: 'The time now', label: 'Time', auto: true },
];
/** Names the program answers itself (schSpecial.ts); a value typed for one would never show. */
export const AUTO_NAMES = new Set(['DOCUMENTNAME', 'DOCUMENTFULLPATHANDNAME', 'CURRENTDATE', 'CURRENTTIME', 'PROJECTNAME', 'SHEETSIZE', 'PAPERSIZE']);

const cell = (label: string, text: string, w: number, size?: number): TbCell => ({ label, text, w, ...(size ? { size } : {}) });
const block = (w: number, rows: TbRow[], more: Partial<TitleBlock> = {}): TitleBlock => ({ w, full: false, rows, logo: null, font: 'Arial', label: 7, value: 10, line: '#000000', ink: '#000080', ...more });
const SHEETS = "=SheetNumber+' of '+SheetTotal";
/** The ready-made ones, each a fresh copy. */
export const TB_LAYOUTS: { id: string; name: string; make: () => TitleBlock }[] = [
  { id: 'standard', name: 'Standard', make: () => block(350, [{ h: 28, cells: [cell('Title', '=Title', 350, 14)] }, { h: 22, cells: [cell('Size', '=SheetSize', 50), cell('Number', '=DocumentNumber', 210), cell('Revision', '=Revision', 90)] },
    { h: 22, cells: [cell('Date', '=Date', 110), cell('Drawn by', '=DrawnBy', 150), cell('Sheet', SHEETS, 90)] }]) },
  { id: 'company', name: 'With company', make: () => block(400, [{ h: 28, cells: [cell('', '=CompanyName', 400, 14)] }, { h: 28, cells: [cell('Title', '=Title', 400, 12)] },
    { h: 22, cells: [cell('Size', '=SheetSize', 50), cell('Number', '=DocumentNumber', 260), cell('Revision', '=Revision', 90)] }, { h: 22, cells: [cell('Date', '=Date', 110), cell('Drawn by', '=DrawnBy', 200), cell('Sheet', SHEETS, 90)] }]) },
  { id: 'approvals', name: 'With approvals', make: () => block(420, [{ h: 28, cells: [cell('Project', '=ProjectName', 160), cell('Title', '=Title', 260, 14)] },
    { h: 22, cells: [cell('Drawn by', '=DrawnBy', 140), cell('Checked by', '=CheckedBy', 140), cell('Approved by', '=ApprovedBy', 140)] },
    { h: 22, cells: [cell('Size', '=SheetSize', 50), cell('Number', '=DocumentNumber', 190), cell('Revision', '=Revision', 70), cell('Date', '=Date', 110)] },
    { h: 22, cells: [cell('File', '=DocumentName', 330), cell('Sheet', SHEETS, 90)] }]) },
  { id: 'small', name: 'Small', make: () => block(240, [{ h: 22, cells: [cell('Title', '=Title', 240, 11)] }, { h: 20, cells: [cell('Revision', '=Revision', 70), cell('Date', '=Date', 100), cell('Sheet', SHEETS, 70)] }]) },
  { id: 'strip', name: 'Strip along the edge', make: () => block(1000, [{ h: 24, cells: [cell('Company', '=CompanyName', 220), cell('Title', '=Title', 320, 12), cell('Number', '=DocumentNumber', 160), cell('Revision', '=Revision', 70), cell('Date', '=Date', 100), cell('Drawn by', '=DrawnBy', 130), cell('Sheet', SHEETS, 80)] }], { full: true }) },
];

/** The area the block stands in: inside the sheet's border and reference zones. */
export function innerBox(doc: SchDocument): { x0: number; y0: number; x1: number; y1: number } {
  const s = doc.sheet, m = s.border && s.referenceZones ? Math.round(s.margin / SCH_UNIT) : 0;
  return { x0: m, y0: m, x1: Math.round(s.width / SCH_UNIT) - m, y1: Math.round(s.height / SCH_UNIT) - m };
}
export const MIN_CELL = 20, MIN_ROW = 10;
/** Widths that add up to `w`, in proportion (whole units; no cell under the least). */
export function fitWidths(cells: TbCell[], w: number): number[] {
  const sum = cells.reduce((n, c) => n + Math.max(1, c.w), 0), out = cells.map((c) => Math.max(MIN_CELL, Math.round((Math.max(1, c.w) / sum) * w)));
  let over = out.reduce((a, b) => a + b, 0) - w;
  for (let k = 0; over !== 0 && k < 10_000; k++) { const i = out.indexOf(Math.max(...out)); const by = over > 0 ? Math.min(over, Math.max(1, Math.floor((out[i]! - MIN_CELL) / 2))) : over; if (out[i]! - by < MIN_CELL && over > 0) break; out[i]! -= by; over -= by; }
  return out;
}
export const blockHeight = (b: TitleBlock): number => b.rows.reduce((n, r) => n + r.h, 0);

/** The table's lines, texts and picture on a sheet of the document's size, in its units. */
export interface TbDrawing { box: { x0: number; y0: number; x1: number; y1: number }; lines: [Vec2, Vec2][]; texts: { at: Vec2; text: string; size: number; label: boolean; row: number; cell: number }[]; picture: { a: Vec2; b: Vec2 } | null; cells: { x0: number; y0: number; x1: number; y1: number; row: number; cell: number }[] }
/** A text of so many points on a sheet, in its units: its capitals are half as high as its size, its em 0.7 of it (SchEditor's schFont); and about how wide it comes out. */
export const CAPS = 0.5, EM = 0.7;
const wide = (t: string, size: number) => Math.ceil(t.length * size * EM * 0.56);
export function drawBlock(doc: SchDocument, b: TitleBlock): TbDrawing {
  const inner = innerBox(doc), w = Math.min(inner.x1 - inner.x0, b.full ? Infinity : Math.max(MIN_CELL * 2, Math.round(b.w))), h = blockHeight(b);
  const x1 = inner.x1, x0 = x1 - w, y0 = inner.y0, y1 = y0 + h, side = b.logo ? Math.min(Math.round(b.logo.w), w - MIN_CELL * 2) : 0, gx = x0 + side;
  const out: TbDrawing = { box: { x0, y0, x1, y1 }, lines: [[{ x: x0, y: y0 }, { x: x1, y: y0 }], [{ x: x1, y: y0 }, { x: x1, y: y1 }], [{ x: x1, y: y1 }, { x: x0, y: y1 }], [{ x: x0, y: y1 }, { x: x0, y: y0 }]], texts: [], picture: null, cells: [] };
  if (b.logo) {
    out.lines.push([{ x: gx, y: y0 }, { x: gx, y: y1 }]);
    const pad = 4, bw = side - 2 * pad, bh = h - 2 * pad, a = b.logo.aspect || 1, pw = Math.max(4, Math.round(Math.min(bw, bh * a))), ph = Math.max(4, Math.round(pw / a)), px = x0 + Math.round((side - pw) / 2), py = y0 + Math.round((h - ph) / 2);
    out.picture = { a: { x: px, y: py }, b: { x: px + pw, y: py + ph } };
  }
  let top = y1;
  b.rows.forEach((r, i) => {
    const low = top - r.h, widths = fitWidths(r.cells, x1 - gx);
    if (i) out.lines.push([{ x: gx, y: top }, { x: x1, y: top }]);
    let x = gx;
    r.cells.forEach((c, k) => {
      if (k) out.lines.push([{ x, y: low }, { x, y: top }]);
      const size = c.size ?? b.value, beside = r.h < (b.label + size) * CAPS + 9;
      if (c.label) out.texts.push({ at: { x: x + 3, y: beside ? low + Math.round((r.h - b.label * CAPS) / 2) : Math.round(top - b.label * CAPS - 3) }, text: c.label, size: b.label, label: true, row: i, cell: k });
      if (c.text) out.texts.push({ at: { x: x + 3 + (c.label ? (beside ? wide(c.label, b.label) + 4 : 3) : 3), y: c.label && !beside ? low + 4 : low + Math.round((r.h - size * CAPS) / 2) }, text: c.text, size, label: false, row: i, cell: k });
      out.cells.push({ x0: x, y0: low, x1: x + widths[k]!, y1: top, row: i, cell: k });
      x += widths[k]!;
    });
    top = low;
  });
  return out;
}

/** The table as a template for the document's sheet (its size and border kept, the built-in title block off). */
export function blockTemplate(doc: SchDocument, b: TitleBlock, name: string): SchDocument {
  const out = blankLike(doc, name), d = drawBlock(doc, b), sheet = out.records[1]!.bag!;
  sheet.delete('TITLEBLOCKON'); out.records[1]!.data = sheet.toBytes();
  const line = String(bgrOf(b.line) ?? 0), ink = String(bgrOf(b.ink) ?? 0), at = (k: string, p: Vec2) => ({ [`${k}.X`]: p.x, [`${k}.Y`]: p.y }), bags: PropertyBag[] = [];
  const font = (size: number) => { const { id, change } = ensureFont(out, { name: b.font, size, bold: false, italic: false, rotation: 0, underline: false, strikeout: false }); change?.apply(); return id; };
  for (const [p, q] of d.lines) bags.push(PropertyBag.from({ RECORD: SR.LINE, OWNERPARTID: -1, ...at('LOCATION', p), ...at('CORNER', q), LINEWIDTH: 1, COLOR: line, UNIQUEID: uniqueId() }));
  for (const t of d.texts) bags.push(PropertyBag.from({ RECORD: SR.LABEL, OWNERPARTID: -1, ...at('LOCATION', t.at), COLOR: t.label ? line : ink, FONTID: font(t.size), TEXT: t.text, UNIQUEID: uniqueId() }));
  if (b.logo && d.picture) bags.push(PropertyBag.from({ RECORD: SR.IMAGE, OWNERPARTID: -1, ...at('LOCATION', d.picture.a), ...at('CORNER', d.picture.b), LINEWIDTH: 1, COLOR: 0, KEEPASPECT: true, ...(b.logo.bytes ? { EMBEDIMAGE: true } : {}), FILENAME: b.logo.name, UNIQUEID: uniqueId() }));
  addRecords(out, bags).apply();
  if (b.logo?.bytes) storeFiles(out, [{ name: b.logo.name, bytes: b.logo.bytes }])?.apply();
  return out;
}

const U = (v: number) => v / SCH_UNIT, near = (a: number, b: number) => Math.abs(a - b) < 0.6;
/** Is all of a..b covered by the stretches (each [from, to])? */
function covers(list: [number, number][], a: number, b: number): boolean {
  let at = a;
  for (const [p, q] of [...list].sort((x, y) => x[0] - y[0])) { if (p > at + 0.6) return false; at = Math.max(at, q); if (at >= b - 0.6) return true; }
  return at >= b - 0.6;
}
const hex = (v: number) => `#${(v & 0xffffff).toString(16).padStart(6, '0')}`;

/**
 * The table a sheet's template draws (or, for a template opened as a document, what is drawn on it), or why it is not one:
 * straight lines that make a frame, rows right across it, cells the height of their row, and at most two texts in a cell.
 */
export function readBlock(doc: SchDocument): TitleBlock | { why: string } {
  const t = templateOf(doc), all: SchObject[] = t ? doc.objects.filter((o) => o.owner === t.index) : doc.objects.filter((o) => o.owner < 0 || doc.objects[o.owner]?.record === SR.SHEET);
  const h = new Map<number, [number, number][]>(), v = new Map<number, [number, number][]>(), texts: { x: number; y: number; text: string; size: number; font: string; color: number }[] = [], pictures: { x: number; y: number; w: number; h: number; o: SchObject & { kind: 'image' } }[] = [];
  let colour: number | null = null, freehand = false;
  const put = (m: typeof h, at: number, a: number, b: number) => { const k = [...m.keys()].find((q) => near(q, at)) ?? at; m.set(k, [...(m.get(k) ?? []), [Math.min(a, b), Math.max(a, b)]]); };
  const seg = (p: Vec2, q: Vec2) => { const a = { x: U(p.x), y: U(p.y) }, b = { x: U(q.x), y: U(q.y) }; if (near(a.y, b.y) && near(a.x, b.x)) return; if (near(a.y, b.y)) put(h, a.y, a.x, b.x); else if (near(a.x, b.x)) put(v, a.x, a.y, b.y); else freehand = true; };
  const fonts = sheetFonts(doc);
  for (const o of all) {
    if (o.hidden || o.kind === 'meta') continue;
    if (o.kind === 'polyline') { colour ??= o.color; for (let i = 1; i < o.pts.length; i++) seg(o.pts[i - 1]!, o.pts[i]!); }
    else if (o.kind === 'rect' && !o.solid && !o.r) { colour ??= o.color; const { a, b } = o; seg(a, { x: b.x, y: a.y }); seg({ x: b.x, y: a.y }, b); seg(b, { x: a.x, y: b.y }); seg({ x: a.x, y: b.y }, a); }
    else if (o.kind === 'text' && o.role === 'label') { if (o.orient) { freehand = true; continue; } const f = fonts[o.font - 1]; texts.push({ x: U(o.at.x), y: U(o.at.y), text: bagOf(doc, o)?.get('TEXT') ?? o.text, size: f?.size ?? 10, font: f?.name ?? 'Arial', color: o.color }); }
    else if (o.kind === 'image') pictures.push({ x: U(Math.min(o.a.x, o.b.x)), y: U(Math.min(o.a.y, o.b.y)), w: U(Math.abs(o.b.x - o.a.x)), h: U(Math.abs(o.b.y - o.a.y)), o });
    else if (o.record !== SR.PARAMETER) freehand = true;
  }
  if (!all.some((o) => o.kind !== 'meta' && !o.hidden)) return { why: 'The template has nothing drawn on it' };
  const no = { why: 'It is drawn freely, not as a table of rows and cells' };
  if (freehand || !h.size || !v.size || pictures.length > 1) return no;
  const xs = [...v.keys()].sort((a, b) => a - b), ys = [...h.keys()].sort((a, b) => a - b), x0 = xs[0]!, x1 = xs.at(-1)!, y0 = ys[0]!, y1 = ys.at(-1)!;
  if (![y0, y1].every((y) => covers(h.get(y)!, x0, x1)) || ![x0, x1].every((x) => covers(v.get(x)!, y0, y1))) return no;
  let used = 0; const count = (m: typeof h) => [...m.values()].reduce((n, l) => n + l.length, 0);
  // A picture's own column down the left side
  const pic = pictures[0], gx = pic ? xs.find((x) => x > x0 + 1 && covers(v.get(x)!, y0, y1) && pic.x + pic.w <= x + 1) : x0;
  if (gx === undefined) return no;
  const inner = ys.filter((y) => y > y0 + 0.6 && y < y1 - 0.6);
  if (inner.some((y) => !covers(h.get(y)!, gx, x1) || h.get(y)!.some(([a]) => a < gx - 0.6))) return no;
  const edges = [y1, ...inner.reverse(), y0], rows: TbRow[] = [], taken = new Set<number>(), sizes: number[] = [], labels: number[] = [];
  let ink: number | null = null, ok = true;
  for (let i = 0; i + 1 < edges.length; i++) {
    const top = edges[i]!, low = edges[i + 1]!, cuts = [gx, ...xs.filter((x) => x > gx + 0.6 && x < x1 - 0.6 && covers(v.get(x)!, low, top)), x1], cells: TbCell[] = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k]!, b = cuts[k + 1]!, mine = texts.map((q, n) => ({ q, n })).filter(({ q }) => q.x >= a - 0.6 && q.x < b - 0.6 && q.y >= low - 3 && q.y < top - 1);
      if (mine.length > 2) ok = false;
      for (const m of mine) taken.add(m.n);
      const l = mine.map((m) => m.q), shows = l.find((q) => q.text.startsWith('=')) ?? (l.length === 2 ? l.reduce((p, q) => (q.y < p.y || (q.y === p.y && q.x > p.x) ? q : p)) : l[0] && l[0].y - low < (top - low) / 2 && l[0].size > 8 ? l[0] : undefined), label = l.find((q) => q !== shows);
      if (l.filter((q) => q.text.startsWith('=')).length > 1) ok = false;
      if (shows) { sizes.push(shows.size); ink ??= shows.color; } if (label) labels.push(label.size);
      cells.push({ label: label?.text ?? '', text: shows?.text ?? '', w: Math.round(b - a), ...(shows ? { size: shows.size } : {}) });
    }
    rows.push({ h: Math.round(top - low), cells }); used++;
  }
  // Every upright line is a cell's side in some row, for the whole of its height
  for (const x of xs) if (x > gx + 0.6 && x < x1 - 0.6) { const len = rows.reduce((n, _, i) => n + (covers(v.get(x)!, edges[i + 1]!, edges[i]!) ? edges[i]! - edges[i + 1]! : 0), 0), has = v.get(x)!.reduce((n, [p, q]) => n + q - p, 0); if (len < has - 1.2) ok = false; }
  if (!ok || !used || taken.size !== texts.length || count(h) + count(v) > 400) return no;
  const most = (l: number[], def: number) => { const n = new Map<number, number>(); for (const q of l) n.set(q, (n.get(q) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? def; };
  const value = most(sizes, 10), file = pic ? storedFile(schStorage(doc), pic.o.file) : undefined, whole = innerBox(doc);
  for (const r of rows) for (const c of r.cells) if (c.size === value) delete c.size;
  return { w: Math.round(x1 - x0), full: near(x0, whole.x0) && near(x1, whole.x1), rows, logo: pic ? { w: Math.round(gx - x0), name: pic.o.file.split(/[\\/]/).pop()!, aspect: pic.w / Math.max(1, pic.h), bytes: file ? storedBytes(file) : null } : null,
    font: texts[0]?.font ?? 'Arial', label: most(labels, 7), value, line: hex(colour ?? 0), ink: hex(ink ?? 0x000080) };
}

/** The names a template's texts show, in reading order, each with the label beside it (from the table, when it is one). */
export function shownNames(doc: SchDocument): { name: string; label: string }[] {
  const t = templateOf(doc), out: { name: string; label: string }[] = [], seen = new Set<string>(), b = readBlock(doc), labels = new Map<string, string>();
  if (!('why' in b)) for (const r of b.rows) for (const c of r.cells) if (c.label && c.text.startsWith('=')) { const n = specialTerms(c.text).filter((x): x is { name: string } => 'name' in x); if (n.length === 1) labels.set(n[0]!.name.toUpperCase(), c.label); }
  const texts = doc.objects.filter((o): o is SchObject & { kind: 'text' } => o.kind === 'text' && !o.hidden && (t ? o.owner === t.index : o.owner < 0 && o.role === 'label') && !!bagOf(doc, o)?.get('TEXT')?.startsWith('='));
  for (const o of [...texts].sort((p, q) => q.at.y - p.at.y || p.at.x - q.at.x)) for (const term of specialTerms(bagOf(doc, o)!.get('TEXT')!)) {
    if (!('name' in term)) continue;
    const k = term.name.toUpperCase(); if (seen.has(k)) continue; seen.add(k);
    out.push({ name: term.name, label: labels.get(k) ?? TB_FIELDS.find((f) => f.text.toUpperCase() === `=${k}`)?.name ?? term.name });
  }
  return out;
}
