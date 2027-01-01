/**
 * A published schematic (a PDF that draws it with lines, or a picture of it) as a project of its own: a sheet for each page, redrawn as published, the
 * parts as components of a library whose symbols are the drawn ones, and a list of what the reader was unsure of. It runs here,
 * with no connection and no model.
 */
import { supplyPins } from './supplies';
import { compileProject } from '../model/compile';
import { readSchDoc } from '../formats/altium/schdoc';
import { addDocument, iniSet, newPrjPcb, writePrjPcb } from '../formats/altium/prjpcb';
import { drawPages, styleOf, unitsOf, type Drawn } from './draw';
import { markIndex, takeMarks, type MarkIndex, type Marks } from './marks';
import { netsOf, tieSheets, type ReadNet } from './nets';
import type { Bookmark, DrawnPdf } from './pdf';
import { openDrawing, PICTURES, type Decoder } from './picture';
import { scanPage, type Guess, type ToScan } from './scan';
import { readPage } from './read';
import { midOf } from './shape';
import type { Ink } from './ink';
import type { Doubt, PageRead } from './types';

/** What a page is, before it is read in full: for the list to choose from. */
export interface PageKind { page: number; /** A schematic, or what else it seems to be. */ kind: 'schematic' | 'picture' | 'outlined' | 'text' | 'drawing'; title: string; strokes: number; words: number; pictures: number }
export interface Opened { pdf: DrawnPdf; name: string; /** The netlist that the PDF's bookmarks have, when it was printed with one. */ said: MarkIndex['nets']; kinds: PageKind[]; inks: Map<number, { ink: Ink; marks: Marks | null }> }

/** The sheets' own names, where the PDF has them: by its bookmarks (Power.SchDoc), or by its title block (File: power.kicad_sch). */
function titleOf(bookmarks: Bookmark[], pages: number, n: number, frame: string[]): string {
  const files = bookmarks.filter((b) => /\.(schdoc|sch|dsn|kicad_sch)\b/i.test(b.title)).map((b) => b.title.replace(/\(.*$/, '').trim()); if (pages && files.length === pages) return files[n - 1]!;
  const said = frame.map((t) => /([^\\/:*?"<>|\s][^\\/:*?"<>|]*?)\.(?:schdoc|kicad_sch|sch|dsn)\b/i.exec(t)?.[1]).find(Boolean); return said ?? '';
}

/** Opens a PDF and tells its pages apart. */
export async function openSchematic(bytes: Uint8Array, name: string, progress?: (done: number, of: number) => void, decode?: Decoder): Promise<Opened> {
  const pdf = await openDrawing(bytes, name, decode), index = markIndex(pdf.bookmarks), inks: Opened['inks'] = new Map(), kinds: PageKind[] = [];
  for (let n = 1; n <= pdf.pageCount; n++) { const got = takeMarks(await pdf.ink(n), index); inks.set(n, got); progress?.(n, pdf.pageCount); }
  const said = [...inks.values()].some((x) => x.marks?.pins.length);
  for (const [n, { ink, marks }] of inks) {
    const words = ink.runs.filter((r) => /[A-Za-z0-9]/.test(r.text)), names = new Set(words.map((r) => r.text).filter((t) => /^(?:\d{1,2})?(?:R|C|L|D|U|J|Q|X|Y|P|K|T|F|IC|FB|TP|SW|CN|CON|JP|LED|RN|H|BT|CR|XTAL)\d{1,4}[A-Z]?$/.test(t))).size, prose = words.filter((r) => /\S \S+ \S+ \S/.test(r.text)).length / Math.max(1, words.length), straight = ink.strokes.filter((s) => s.pts.length === 2 && (Math.abs(s.pts[0]!.x - s.pts[1]!.x) < 0.05 || Math.abs(s.pts[0]!.y - s.pts[1]!.y) < 0.05)).length;
    // (a shape with four sides counts as the four lines it may be drawn as)
    const sides = ink.strokes.reduce((k, q) => k + (q.ctrl.some(Boolean) ? 1 : q.pts.length - 1), 0), way = wayOf(ink), kind: PageKind['kind'] = !said && way !== 'lines' ? way : said ? (marks?.pins.length ? 'schematic' : ink.strokes.length > 60 ? 'drawing' : 'text') : sides < 40 ? (ink.pictures > 0.3 ? 'picture' : 'text') : straight > 20 && (names >= 3 ? prose < 0.3 : names >= 1 && prose < 0.1) ? 'schematic' : words.length < 5 && ink.pictures > 0.3 ? 'picture' : 'drawing';
    kinds.push({ page: n, kind, title: titleOf(pdf.bookmarks, pdf.pageCount, n, ink.runs.map((r) => r.text)), strokes: ink.strokes.length, words: words.length, pictures: ink.pictures });
  }
  return { pdf, name, said: index.nets, kinds, inks };
}

/** The pages of a program that ties every net by its name alone, whatever sheet it is on. */
const GLOBAL_NAMES = /EAGLE|EasyEDA|jsPDF|Fusion/i;

export interface SheetDoubt extends Doubt { sheet: string; page: number }
/** Something else than this thread to read a page with (worker.ts). */
export type PageReader = (ink: Ink, page: number, known: { marks: Marks | null; nets: Set<string> }) => Promise<PageRead> | PageRead;
/** The same for a page that is a picture: its ink and the words that were guessed. */
export type PictureReader = (what: ToScan) => Promise<{ ink: Ink; guesses: Guess[] }> | { ink: Ink; guesses: Guess[] };
export interface SchematicResult { name: string; /** What the PDF is called in the project. */ source: string; sheets: Drawn['sheets']; library: { name: string; bytes: Uint8Array }; project: { name: string; bytes: Uint8Array }; pages: PageRead[]; nets: ReadNet[]; symbols: number; parts: number; pins: number; doubts: SheetDoubt[]; /** Pages chosen on which nothing of a schematic was found: no sheet was made of them. */ empty: number[] }

/** How a page is read: by its own lines and text; as a picture, where it has one in place of its drawing; or painted first, where its letters are drawn as lines and no text says what they are. */
export function wayOf(ink: Ink): 'lines' | 'picture' | 'outlined' {
  if (ink.runs.filter((r) => !r.hidden && /[A-Za-z0-9]/.test(r.text)).length >= 10) return 'lines'; return ink.pictures > 0.25 && ink.strokes.length < 400 ? 'picture' : ink.strokes.length > 800 ? 'outlined' : 'lines';
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.+|\.+$/g, '').slice(0, 80);

/** Reads the pages chosen and draws the project. `global`: names join over all sheets (undefined: as the PDF's program has it). */
export async function readSchematic(o: Opened, chosen: number[], opts: { global?: boolean; read?: PageReader; scan?: PictureReader; progress?: (done: number, of: number) => void; pause?: () => Promise<void> } = {}): Promise<SchematicResult> {
  const nets = new Set([...o.inks.values()].flatMap((x) => x.marks?.labels.map((l) => l.key) ?? [])), pages: PageRead[] = [], empty: number[] = [], guessed = new Map<number, Guess[]>(); let k = 0;
  for (const n of chosen) { const got = o.inks.get(n); if (!got) continue; let ink = got.ink;
    // A picture of a drawing: followed line by line and read letter by letter first
    const way = got.marks?.pins.length ? 'lines' : wayOf(ink); if (way !== 'lines') { const p = way === 'picture' ? await o.pdf.picture(n) : null, what: ToScan | null = p ? { picture: p, points: ink.width } : way === 'outlined' ? { outlined: ink } : null; if (what) { const s = await (opts.scan ? opts.scan(what) : scanPage(what)); if (s.ink.strokes.length) { ink = s.ink; guessed.set(n, s.guesses); } } }
    const read = await (opts.read ?? readPage)(ink, n, { marks: got.marks, nets }); if (!read.parts.length && !read.wires.length) { empty.push(n); opts.progress?.(++k, chosen.length); continue; } pages.push(read); opts.progress?.(++k, chosen.length); await opts.pause?.(); }
  // A page that nothing of a schematic could be found on makes no sheet
  if (!pages.length) throw new Error(empty.length > 1 ? 'No part and no wire could be found on these pages, so no sheet was made' : 'No part and no wire could be found on this page, so no sheet was made');
  const ending = /\.[a-z0-9]{1,5}$/i.exec(o.name)?.[0] ?? '.pdf', stem = safe(o.name.replace(/\.[a-z0-9]{1,5}$/i, '')) || 'Schematic', names = new Map<number, string>(), taken = new Set<string>();
  for (const p of pages) { const t = safe((o.kinds.find((q) => q.page === p.page)?.title || titleOf([], 0, 0, p.frame)).replace(/\.(schdoc|sch|dsn|kicad_sch)$/i, '')), base = t || (pages.length === 1 ? stem : `${stem} - Page ${p.page}`); let name = `${base}.SchDoc`; for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} (${i}).SchDoc`; taken.add(name.toLowerCase()); names.set(p.page, name); }
  const grounds = nameGrounds(pages), tied = tieSheets(pages), global = opts.global ?? (GLOBAL_NAMES.test(o.pdf.maker) || (!tied && acrossByName(pages))), joined = pages.some((p) => p.ports.length), scope = tied ? 2 : global || !joined ? 3 : 1;
  if (o.said.length) saidNumbers(o.said, pages, scope !== 3); for (const p of pages) { for (const q of p.parts) numbered(p, q); supplyPins(p); }
  const library = `${stem}.SchLib`, source = `${stem}${PICTURES.test(o.name) ? ending.toLowerCase() : '.pdf'}`, drawn = drawPages(pages, library, names, scope, source), prj = newPrjPcb(`${stem}.PrjPcb`);
  iniSet(prj, 'Design', 'HierarchyMode', String(scope)); for (const s of drawn.sheets) addDocument(prj, s.name); addDocument(prj, library); addDocument(prj, source);
  const read = netsOf(pages, scope !== 3), doubts: SheetDoubt[] = pages.flatMap((p) => p.doubts.map((d) => ({ ...d, sheet: names.get(p.page)!, page: p.page })));
  doubts.push(...grounds.map((d) => ({ ...d, sheet: names.get(d.page)! })), ...checked(drawn, pages, read, names, scope), ...againstSaid(o.said, read, names, pages));
  // Words of a picture that were hard to read, with what else they may be
  for (const p of pages) for (const g of guessed.get(p.page) ?? []) if (g.sure < 0.5 && /[A-Za-z0-9]/.test(g.text)) { const also = g.others.filter((x) => x.text && x.sure > 0.2 * g.sure).slice(0, 2).map((x) => x.text); doubts.push({ at: { x: g.at.x * p.place.k + p.place.x, y: g.at.y * p.place.k + p.place.y }, what: `"${g.text}" was hard to read${also.length ? `; it may be ${also.join(' or ')}` : ''}`, kind: 'text', page: p.page, sheet: names.get(p.page)! }); }
  for (const p of pages) if (p.images.length) doubts.push({ at: midOf(p.images[0]!), what: `${p.images.length === 1 ? 'A picture' : `${p.images.length} pictures`} left out (a logo, most often)`, kind: 'drawing', page: p.page, sheet: names.get(p.page)! });
  return { name: stem, source, sheets: drawn.sheets, library: { name: library, bytes: drawn.library }, project: { name: `${stem}.PrjPcb`, bytes: writePrjPcb(prj) }, pages, nets: read, symbols: drawn.symbols, parts: drawn.parts, pins: pages.reduce((s, p) => s + p.parts.reduce((t, q) => t + q.pins.length, 0), 0), doubts, empty };
}

/** Whether names join over the sheets though ports are drawn as well: names of two sheets that would lead nowhere on each of them say so. */
function acrossByName(pages: PageRead[]): boolean {
  if (pages.length < 2 || !pages.some((p) => p.ports.length)) return false; const on = new Map<string, Set<number>>(); for (const p of pages) for (const l of p.labels) on.set(l.text.text, (on.get(l.text.text) ?? new Set()).add(p.page));
  for (const p of pages) for (const w of [...p.ports, ...p.powers]) on.delete(w.name); const shared = new Set([...on].filter(([, s]) => s.size > 1).map(([n]) => n)); if (shared.size < 5) return false;
  const best = new Map<string, number>(); for (const n of netsOf(pages, true)) for (const x of n.names) if (shared.has(x)) best.set(x, Math.max(best.get(x) ?? 0, n.pins.length)); const lone = [...best.values()].filter((n) => n < 2).length; return lone >= 5 && lone > 0.4 * shared.size;
}

/** The designator of the whole component: U1 for U1A and U1.2. */
const baseOf = (d: string) => d.replace(/(?<=\d)[A-Z]$|[:.][A-Z0-9]+$/, '');
/** Pins without a number in the drawing get theirs from the PDF's own list of nets, where the nets they are on tell which each one is. */
function saidNumbers(said: MarkIndex['nets'], pages: PageRead[], local: boolean): void {
  const lists = new Map<string, { pin: string; net: number }[]>(); said.forEach((n, i) => { for (const p of n.pins) lists.set(p.des, [...(lists.get(p.des) ?? []), { pin: p.pin, net: i }]); });
  const read = netsOf(pages, local), netAt = new Map<string, number>(), same = new Map<number, number>(); read.forEach((n, i) => { for (const p of n.pins) netAt.set(`${p.page}|${p.part}|${p.pin}|${Math.round(p.at.x)},${Math.round(p.at.y)}`, i); });
  // Which of its nets each of the nets read is: by the pins that have numbers, else by the name
  const at = new Map<string, number>(); read.forEach((n, i) => { for (const p of n.pins) if (!p.pin.startsWith('#')) for (const d of new Set([p.part, baseOf(p.part)])) at.set(`${d}-${p.pin}`, i); });
  const votes = new Map<number, Map<number, number>>(), vote = (mine: number, theirs: number, w: number) => { const m = votes.get(mine) ?? new Map<number, number>(); votes.set(mine, m); m.set(theirs, (m.get(theirs) ?? 0) + w); };
  said.forEach((n, i) => { for (const p of n.pins) { const m = at.get(`${p.des}-${p.pin}`); if (m !== undefined) vote(m, i, 2); } }); const byName = new Map(said.map((n, i) => [n.name, i])); read.forEach((n, i) => { for (const x of n.names) { const t = byName.get(x); if (t !== undefined) vote(i, t, 1); } });
  for (const [mine, m] of votes) same.set(mine, [...m].sort((a, b) => b[1] - a[1])[0]![0]);
  const open: { page: PageRead; part: PageRead['parts'][number]; pins: { q: PageRead['parts'][number]['pins'][number]; net: number }[]; left: { pin: string; net: number }[] }[] = [];
  for (const page of pages) for (const part of page.parts) {
    const list = lists.get(part.designator) ?? lists.get(baseOf(part.designator)); if (!list || !part.designator || pages.reduce((s, p) => s + p.parts.filter((x) => baseOf(x.designator) === baseOf(part.designator)).length, 0) > 1) continue;
    const none = part.pins.map((q, i) => ({ q, net: netAt.get(`${page.page}|${part.designator}|#${i + 1}|${Math.round(q.at.x)},${Math.round(q.at.y)}`) ?? -1 })).filter((x) => !x.q.number); if (!none.length) continue; const had = new Set(part.pins.map((q) => q.number)), left = list.filter((x) => !had.has(x.pin)); if (left.length <= none.length) open.push({ page, part, pins: none, left });
  }
  for (let more = true; more;) { more = false; for (const o of open) {
    // (one net of the drawing and one of the list left over: they are the same)
    const mine = [...new Set(o.pins.filter((x) => !same.has(x.net) && x.net >= 0).map((x) => x.net))], known = new Set(o.pins.map((x) => same.get(x.net)).filter((x) => x !== undefined)), theirs = [...new Set(o.left.filter((x) => !known.has(x.net)).map((x) => x.net))]; if (mine.length === 1 && theirs.length === 1 && o.left.length === o.pins.length) { same.set(mine[0]!, theirs[0]!); more = true; }
  } }
  for (const o of open) {
    const by = (l: number[]) => { const m = new Map<number, number>(); for (const x of l) m.set(x, (m.get(x) ?? 0) + 1); return m; }, a = by(o.pins.map((x) => same.get(x.net) ?? -1)), b = by(o.left.map((x) => x.net)); if ([...b].some(([n, c]) => a.get(n) !== c)) continue;
    const queue = [...o.left].sort((x, y) => x.pin.localeCompare(y.pin, 'en', { numeric: true })); for (const x of [...o.pins].sort((p, q) => q.q.at.y - p.q.at.y || p.q.at.x - q.q.at.x)) { const k = queue.findIndex((y) => y.net === same.get(x.net)); if (k >= 0) x.q.number = queue.splice(k, 1)[0]!.pin; }
  }
}

/** Which of a diode's two pins its triangle points to: two slanting lines that meet on the line between the pins, as far to one side as to the other. Null where it points both ways, or none does. */
export function cathodeOf(p: PageRead['parts'][number]): number | null {
  const [a, b] = [p.pins[0]!.at, p.pins[1]!.at], l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 4) return null; const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, on = (q: { x: number; y: number }) => ({ s: (q.x - a.x) * u.x + (q.y - a.y) * u.y, t: -(q.x - a.x) * u.y + (q.y - a.y) * u.x });
  const slants: [{ s: number; t: number }, { s: number; t: number }][] = []; for (const x of p.shapes) for (let i = 1; i < x.pts.length; i++) { if (x.ctrl[i - 1]) continue; const e = on(x.pts[i - 1]!), f = on(x.pts[i]!); if (Math.abs(e.s - f.s) > 1.5 && Math.abs(e.t - f.t) > 1.5) slants.push([e, f]); }
  let way = 0, both = false; for (const [e, f] of slants) for (const [tip, end] of [[e, f], [f, e]] as const) { if (Math.abs(tip.t) > 0.8) continue; for (const [g, h] of slants) for (const [tip2, end2] of [[g, h], [h, g]] as const) { if (g === e || Math.hypot(tip2.s - tip.s, tip2.t - tip.t) > 0.6 || Math.abs(end2.t + end.t) > 0.8 || Math.abs(end2.s - end.s) > 0.8 || Math.abs(end.t) < 2) continue; const d = Math.sign(tip.s - end.s); if (way && way !== d) both = true; way = d; } }
  return both || !way ? null : way > 0 ? 1 : 0;
}

/** Pins that the drawing gives no number: 1, 2 and so on from the left, or from the top, among those that have one. */
function numbered(page: PageRead, p: PageRead['parts'][number]): void {
  const none = p.pins.filter((q) => !q.number); if (!none.length) return;
  // A diode by its triangle: 1 is the cathode, as its footprints have it
  if (none.length === 2 && p.pins.length === 2 && /^(?:D|LED|CR|ZD|TVS|VD|HL)\d/i.test(p.designator)) { const k = cathodeOf(p); if (k !== null) { p.pins.forEach((q, i) => { q.number = i === k ? '1' : '2'; q.name ||= i === k ? 'K' : 'A'; }); return; } } const had = new Set(p.pins.map((q) => q.number)); let n = 0;
  const wide = Math.max(...none.map((q) => q.at.x)) - Math.min(...none.map((q) => q.at.x)), high = Math.max(...none.map((q) => q.at.y)) - Math.min(...none.map((q) => q.at.y));
  for (const q of [...none].sort((a, b) => (none.length === 2 && wide > high ? a.at.x - b.at.x || b.at.y - a.at.y : Math.abs(a.at.x - b.at.x) > 5 && none.length > 2 ? a.at.x - b.at.x : b.at.y - a.at.y || a.at.x - b.at.x))) { do n++; while (had.has(String(n))); q.number = String(n); q.guessed = true; }
  if (p.pins.length > 2 || /^(?:D|LED|Q|BT|CE|ZD|TVS)\d/.test(p.designator)) page.doubts.push({ at: p.pins[0]!.at, kind: 'pin', what: `${p.designator || 'A part'}: ${none.length === p.pins.length ? 'its pins have' : `${none.length} of its ${p.pins.length} pins have`} no numbers in the drawing; numbered from the ${none.length === 2 && wide > high ? 'left' : 'top'} here` });
}

const SIGNS = ['circles', 'arrows', 'single bars', 'waves', 'bars, each shorter than the last', 'triangles', 'chassis signs'];
/** Ground signs without a name: those of one kind are one net, and two kinds are not joined on a guess (an analogue and a digital ground, most often). */
function nameGrounds(pages: PageRead[]): (Doubt & { page: number })[] {
  const kinds = new Map<number, { p: PageRead; w: PageRead['powers'][number] }[]>(), named = new Map<number, number>(); for (const p of pages) for (const w of p.powers) { const k = styleOf(w); if (!w.text) kinds.set(k, [...(kinds.get(k) ?? []), { p, w }]); else if (w.name === 'GND') named.set(k, (named.get(k) ?? 0) + 1); }
  // GND is the kind that is called so elsewhere, or the one there is most of
  // (a circle, an arrow or a bar that points up is a supply's sign: without a name nobody can say which)
  const supply = (k: number, l: { w: PageRead['powers'][number] }[]) => k < 2 || (k === 2 && l.every((x) => x.w.dir === 1));
  const list = [...kinds].sort((a, b) => (named.get(b[0]) ?? 0) - (named.get(a[0]) ?? 0) || b[1].length - a[1].length), out: (Doubt & { page: number })[] = [], used = new Set(pages.flatMap((p) => p.powers.filter((w) => w.text).map((w) => w.name)));
  let grounds = 0; list.forEach(([k, l]) => { const s = supply(k, l), i = s ? 0 : grounds++; let name = s ? 'SUPPLY' : 'GND'; if (i || (s && used.has(name))) for (let n = 2; ; n++) if (!used.has(name = `${s ? 'SUPPLY' : 'GND'}${n}`)) break; used.add(name); for (const x of l) x.w.name = name; out.push({ at: l[0]!.w.at, page: l[0]!.p.page, kind: 'net', what: s ? `${l.length === 1 ? 'A supply\'s sign has' : `${l.length} supply signs have`} no name (${SIGNS[k]}): called ${name} here` : `${l.length === 1 ? 'One ground sign has' : `${l.length} ground signs have`} no name (${SIGNS[k]}): ${i ? `kept apart as ${name}, as they are drawn in another way` : `taken as ${name}`}` }); });
  return out;
}

/** The nets as they were read, against the list of nets that the PDF itself has. */
function againstSaid(said: MarkIndex['nets'], read: ReadNet[], names: Map<number, string>, pages: PageRead[]): SheetDoubt[] {
  const of = new Map<string, number>(), at = new Map<string, ReadNet['pins'][number]>(), guessed = new Set(pages.flatMap((p) => p.parts.flatMap((x) => x.pins.filter((q) => q.guessed).map((q) => `${x.designator}-${q.number}`)))); read.forEach((n, i) => { for (const p of n.pins) if (!guessed.has(`${p.part}-${p.pin}`)) for (const d of new Set([p.part, baseOf(p.part)])) { of.set(`${d}-${p.pin}`, i); at.set(`${d}-${p.pin}`, p); } });
  const out: SheetDoubt[] = [], owner = new Map<number, string>(), say = (p: ReadNet['pins'][number], what: string) => { if (out.length < 200) out.push({ at: p.at, page: p.page, sheet: names.get(p.page)!, kind: 'net', what }); };
  for (const n of said) {
    const got = n.pins.map((p) => `${p.des}-${p.pin}`).filter((k) => of.has(k)); if (!got.length) continue; const votes = new Map<number, number>(); for (const k of got) votes.set(of.get(k)!, (votes.get(of.get(k)!) ?? 0) + 1); const main = [...votes].sort((a, b) => b[1] - a[1])[0]![0];
    const apart = got.filter((k) => of.get(k) !== main); if (apart.length) say(at.get(apart[0]!)!, `${apart.slice(0, 6).join(', ')}: on ${n.name} by the PDF's own list of nets, not in the drawing as it was read`);
    const other = owner.get(main); if (other !== undefined && other !== n.name) say(at.get(got[0]!)!, `${n.name} and ${other} are two nets by the PDF's own list, and were read as one`); else owner.set(main, n.name);
  }
  return out;
}

/** The drawn sheets compiled, against the connections as they were read: what differs is said. */
function checked(drawn: Drawn, pages: PageRead[], read: ReadNet[], names: Map<number, string>, scope: number): SheetDoubt[] {
  const units = unitsOf(pages), whole = new Map<string, string>(); for (const [p, u] of units) whole.set(p.designator, u.whole);
  const made = compileProject(drawn.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), { scope }), key = (d: string, p: string) => `${whole.get(d) ?? d}.${p}`, mine = new Map<string, number>(); made.nets.forEach((n, i) => n.pins.forEach((p) => mine.set(key(p.designator, p.pin), i)));
  const out: SheetDoubt[] = [], seen = new Map<number, number>();
  read.forEach((n, i) => { const at = n.pins.filter((p) => p.part && !p.part.startsWith('?') && !p.pin.startsWith('#')), to = at.map((p) => mine.get(key(p.part, p.pin))), first = to.find((x) => x !== undefined); if (first === undefined || at.length < 1) return; const odd = at.filter((_, k) => to[k] !== first), merged = seen.get(first); seen.set(first, i);
    if (odd.length) out.push({ at: odd[0]!.at, page: odd[0]!.page, sheet: names.get(odd[0]!.page)!, kind: 'net', what: `${odd.slice(0, 6).map((p) => `${p.part}-${p.pin}`).join(', ')}: joined to ${[...n.names][0] ?? `${at[0]!.part}-${at[0]!.pin}`} in the PDF, not on the sheet` }); else if (merged !== undefined && merged !== i) out.push({ at: at[0]!.at, page: at[0]!.page, sheet: names.get(at[0]!.page)!, kind: 'net', what: `${[...n.names][0] ?? `${at[0]!.part}-${at[0]!.pin}`}: on one net with ${[...read[merged]!.names][0] ?? 'another'} on the sheet, apart in the PDF` }); });
  return out;
}
