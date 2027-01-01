/** schematic: a published schematic (a PDF, or a picture of a page) as a project whose sheets are redrawn as published. It runs here; no AI service is asked. */
import { openSchematic, readSchematic, type PageKind } from '../schread';
import { withFootprints, type Given } from '../schread/footprints';
import { PICTURES } from '../schread/picture';
import { SIZES } from '../model/findFootprints';
import { pixelsOf } from '../schread/pixels';
import { UsageError } from './host';
import { baseOf, dirOf, joinPath, stemOf, type Io } from './io';

export interface ReadingOf { /** Pages wanted ("1,3-5"); every one that is a schematic without it. */ pages?: string; /** Only say what the pages are. */ list?: boolean; replace?: boolean; /** Names join over all sheets, or stay on their own. */ names?: 'project' | 'sheet'; /** Give the parts footprints; the size of chip parts that say none, or 'none' to leave those. */ footprints?: string }
export interface ReadPdf {
  pdf: string; made_by: string; pages: { page: number; is: PageKind['kind']; title: string; read: boolean }[];
  sheets: string[]; library: string; parts: number; symbols: number; pins: number; nets: number;
  /** What the reader was unsure of. */
  look_at: { sheet: string; page: number; about: string; what: string }[]; files: string[]; folder: string;
  /** With footprints asked for: what was given, and what is left. */
  footprints?: Given;
}
const KINDS: Record<PageKind['kind'], string> = { schematic: 'a schematic', drawing: 'a drawing, not a schematic', picture: 'a scan or a picture', outlined: 'a page whose letters are drawn as lines', text: 'text' };

/** "1,3-5" as page numbers, each once and in order. */
export function pagesOf(text: string, count: number): number[] {
  const out = new Set<number>();
  for (const t of text.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(t), a = m ? +m[1]! : 0, b = m?.[2] ? +m[2] : a;
    if (!m || a < 1 || b < a || b > count) throw new UsageError(`Pages "${t}": the PDF has ${count === 1 ? 'one page' : `pages 1 to ${count}`}; "1,3-5" names four of them`);
    for (let n = a; n <= b; n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

export async function readPdf(io: Io, path: string, dir: string | undefined, o: ReadingOf, say: (s: string) => void = () => undefined): Promise<ReadPdf> {
  if (o.footprints !== undefined && o.footprints !== 'none' && !SIZES.includes(o.footprints)) throw new UsageError(`Footprints "${o.footprints}": a size for chip parts that say none (${SIZES.join(', ')}), or none`);
  if (!io.exists(path) || io.isDir(path)) throw new UsageError(`${path}: no such file (a schematic published as a .pdf, or a .png or .jpg of a page)`);
  const bytes = io.read(path); if (!PICTURES.test(path) && !new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new UsageError(`${path}: neither a PDF nor a picture`);
  const pdf = await openSchematic(bytes, baseOf(path), (n, of) => say(`Opening page ${n} of ${of}`), pixelsOf), all = pdf.kinds.length, drawn = pdf.kinds.filter((k) => k.kind === 'schematic'), chosen = o.pages ? pagesOf(o.pages, all) : (drawn.length ? drawn : pdf.kinds.filter((k) => k.kind === 'picture' || k.kind === 'outlined')).map((k) => k.page);
  const pages = pdf.kinds.map((k) => ({ page: k.page, is: k.kind, title: k.title, read: !o.list && chosen.includes(k.page) })), folder = dir ?? joinPath(dirOf(path), stemOf(path)), none = { pdf: baseOf(path), made_by: pdf.pdf.maker, pages, sheets: [], library: '', parts: 0, symbols: 0, pins: 0, nets: 0, look_at: [], files: [], folder };
  if (o.list) { await pdf.pdf.close(); return none; }
  if (!chosen.length) { await pdf.pdf.close(); throw new UsageError(`${baseOf(path)}: no page of it looks like a schematic (${pdf.kinds.slice(0, 6).map((k) => `page ${k.page} is ${KINDS[k.kind]}`).join('; ')}${all > 6 ? ' ...' : ''}). --pages reads one all the same`); }
  if (io.exists(folder) && !o.replace && io.list(folder).some((n) => /\.(prjpcb|schdoc|schlib)$/i.test(n))) { await pdf.pdf.close(); throw new UsageError(`${folder} has a project in it already: --replace writes over it, --out names another folder`); }
  try {
    const size = o.footprints, r0 = await readSchematic(pdf, chosen, { ...(o.names ? { global: o.names === 'project' } : {}), progress: (n, of) => say(`Reading page ${n} of ${of}`) }), f0 = size === undefined ? null : await withFootprints(r0, size === 'none' ? '' : size), r = f0 ?? r0, made = [r.project, ...r.sheets, r.library, ...(f0?.footprints ? [f0.footprints] : []), { name: r.source, bytes }];
    for (const f of made) io.write(joinPath(folder, f.name), f.bytes);
    return { ...none, sheets: r.sheets.map((s) => s.name), library: r.library.name, parts: r.parts, symbols: r.symbols, pins: r.pins, nets: r.nets.length, look_at: r.doubts.map((d) => ({ sheet: d.sheet, page: d.page, about: d.kind, what: d.what })), files: made.map((f) => f.name), ...(f0 ? { footprints: { given: f0.given, left: f0.left } } : {}) };
  } finally { await pdf.pdf.close(); }
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
export function readText(r: ReadPdf, most = 60): string[] {
  const out: string[] = [];
  if (!r.files.length) return [`${r.pdf}: ${count(r.pages.length, 'page')}${r.made_by ? `, made by ${r.made_by}` : ''}`, ...r.pages.map((p) => `  ${p.page}  ${KINDS[p.is]}${p.title ? ` (${p.title})` : ''}`)];
  out.push(`${r.pdf}: ${count(r.sheets.length, 'sheet')} redrawn, ${count(r.parts, 'part')} (${count(r.symbols, 'symbol')} in ${r.library}), ${count(r.pins, 'pin')}, ${count(r.nets, 'net')}`);
  const left = r.pages.filter((p) => !p.read); if (left.length) out.push(`Left out: ${left.slice(0, 12).map((p) => `page ${p.page}, ${KINDS[p.is]}`).join('; ')}${left.length > 12 ? ` and ${left.length - 12} more` : ''}`);
  if (!r.look_at.length) out.push('Nothing in it was unclear. Look at it beside the original all the same before a board is made from it.');
  else { out.push(`To look at, beside the original (${r.look_at.length}):`); for (const d of r.look_at.slice(0, most)) out.push(`  ${d.sheet}: ${d.what}`); if (r.look_at.length > most) out.push(`  and ${r.look_at.length - most} more (--json lists them all)`); }
  const soft = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t), refs = (l: string[]) => (l.length > 6 ? `${l.slice(0, 5).join(', ')} and ${l.length - 5} more` : l.join(', ')), sum = (l: { parts: string[] }[]) => l.reduce((n, x) => n + x.parts.length, 0);
  if (!r.footprints) out.push('The parts have no footprints yet (--footprints 0603 gives those that are sure).');
  else { out.push(`Footprints: ${sum(r.footprints.given)} of ${count(r.parts, 'part')}`); for (const g of r.footprints.given) out.push(`  ${refs(g.parts)}${g.value ? ` (${g.value})` : ''}: ${g.footprint}, ${soft(g.why)}`); if (r.footprints.left.length) { out.push(`Without one (${sum(r.footprints.left)}):`); for (const l of r.footprints.left) out.push(`  ${refs(l.parts)}${l.value ? ` (${l.value})` : ''}: ${l.perhaps ? `perhaps ${l.perhaps}; ` : ''}${soft(l.why)}`); } }
  out.push(`${count(r.files.length, 'file')} written to ${r.folder}`);
  return out;
}
