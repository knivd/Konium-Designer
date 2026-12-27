/**
 * A board house's files in one go: the Gerber and drill files as one zip to upload, and for
 * assembly the bill of materials and the placement list in the columns the house reads.
 *
 * What each house asks for is taken from its own help pages, named here and read in December
 * 2026:
 * - JLCPCB. The BOM "must contain" Comment, Designator and Footprint, with the part number of
 *   its supplier LCSC beside them; .csv, .xls or .xlsx
 *   (jlcpcb.com/help/article/bill-of-materials-for-pcb-assembly). The placement list has
 *   Designator, Mid X, Mid Y, Layer and Rotation, in one unit throughout, the layer as Top or
 *   Bottom, both sides in one file, the designators exactly those of the BOM
 *   (jlcpcb.com/help/article/advice-for-bom-and-cpl-files-preparation and its guide to the files).
 * - PCBWay. The BOM has the line, the quantity, the reference designators, a part number, the
 *   description, the package and the type (surface mount or thru-hole), and for parts PCBWay
 *   buys the manufacturer's name and part number and a distributor's part number; .xls, .xlsx or
 *   .csv. The centroid file gives each surface-mount part's designator, X and Y, rotation and
 *   side, and lists surface-mount parts only (pcbway.com/assembly-file-requirements.html).
 * - Any other house: the same zip, the BOM as the program writes it and its pick and place file.
 *
 * A part's rotation is given from the zero the house counts from (partRotations.ts).
 *
 * Gerber files go as RS-274X with the drill file, by the board's relative origin, which the
 * placement list uses too, so the three agree.
 */
import { defaultGerberSetup, gerberFiles, type OutputFile } from '../formats/gerber/gerber';
import { defaultDrillSetup, drillFiles } from '../formats/gerber/drill';
import { defaultPnpSetup, pnpFile } from '../formats/gerber/pnp';
import { xlsx } from '../formats/xlsx';
import { zip } from '../formats/zip';
import { bomLines, jlcBomCsv, lineChoices, linesByNumber, type BomLine } from './activeBom';
import { defaultBomSetup } from './bom';
import { L } from './layers';
import { boardRotations, footprintTurns, rotationsFor } from './partRotations';
import { count } from '../core/words';
import type { PcbDocument } from './pcb';

export interface FabHouse { id: string; label: string; /** What the set holds, said to the user. */ note: string; /** Where its file rules are published. */ source: string }
export const FAB_HOUSES: FabHouse[] = [
  { id: 'jlcpcb', label: 'JLCPCB', note: 'The Gerber and drill files as one zip; the assembly BOM (Comment, Designator, Footprint, LCSC Part #, and the maker\'s number where there is one) and the placement list (Designator, Mid X, Mid Y, Layer, Rotation), both as .csv.', source: 'https://jlcpcb.com/help/article/bill-of-materials-for-pcb-assembly' },
  { id: 'pcbway', label: 'PCBWay', note: 'The Gerber and drill files as one zip; the BOM as .xlsx with the line, quantity, designators, part numbers, description, package and type; the centroid file of the surface-mount parts as .csv.', source: 'https://www.pcbway.com/assembly-file-requirements.html' },
  { id: 'generic', label: 'Another house', note: 'The Gerber and drill files as one zip; the bill of materials as .csv and the pick and place file as the program writes them.', source: '' },
];

const enc = new TextEncoder();
const csv = (rows: string[][]): string => rows.map((r) => r.map((v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\r\n') + '\r\n';
const mm = (c: number): string => ((c * 25.4) / 10_000_000).toFixed(4);

interface Placed { ref: string; x: number; y: number; rotation: number; bottom: boolean; smd: boolean; footprint: string }
/** Where each part sits: the middle of its pads, from the board's relative origin; and whether all its pads are on one side. */
function placements(doc: PcbDocument, rotation: (index: number) => number, notFitted?: Set<string>): Placed[] {
  const o = doc.board.origin;
  const padsOf = new Map<number, { at: { x: number; y: number }; layer: number }[]>();
  for (const p of doc.prims) if (p.kind === 'pad') { const l = padsOf.get(p.component); if (l) l.push(p); else padsOf.set(p.component, [p]); }
  return doc.components.filter((c) => c.designator && !notFitted?.has(c.designator)).map((c) => {
    const pads = padsOf.get(c.index) ?? [];
    const xs = pads.map((p) => p.at.x), ys = pads.map((p) => p.at.y);
    const at = pads.length ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } : c.at;
    return { ref: c.designator, x: at.x - o.x, y: at.y - o.y, rotation: rotation(c.index), bottom: c.layer === L.BOTTOM, smd: pads.length > 0 && pads.every((p) => p.layer !== L.MULTI), footprint: c.pattern };
  }).sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }));
}

/** The files a manufacturer plots and drills from, as one zip: the Gerber layers and the drill files, without the reports beside them. */
function gerberZip(doc: PcbDocument, name: string, notes: string[]): OutputFile {
  const g = gerberFiles(doc, defaultGerberSetup(doc), doc.name);
  notes.push(...g.notes);
  const layers = g.files.filter((f) => /\.G[A-Z0-9]{1,3}$/i.test(f.name));
  const drills = drillFiles(doc, defaultDrillSetup()).filter((f) => /\.TXT$/i.test(f.name));
  return { name: `${name}-Gerber.zip`, text: '', bytes: zip([...layers, ...drills].map((f) => ({ name: f.name, bytes: f.bytes ?? enc.encode(f.text) }))) };
}

function pcbwayBom(lines: BomLine[], placed: Map<string, Placed>): Uint8Array {
  const head = ['Line#', 'Quantity', 'Reference Designator', 'Part Number', 'Part Description', 'Package', 'Type', 'Manufacturers Name', 'Manufacturers Part Number', 'Distributors Part Number'];
  const rows = lines.map((l, i) => {
    const it = l.parts[0]!, c = lineChoices(l)[0];
    const kinds = new Set(l.designators.map((d) => placed.get(d)).filter((p): p is Placed => !!p).map((p) => p.smd));
    const type = kinds.size === 2 ? 'Hybrid' : kinds.has(false) ? 'Thru-hole' : 'Surface mount';
    return [String(i + 1), String(l.designators.length), l.designators.join(', '), c?.mpn || (it.Comment ?? ''), it.Description || (it.Comment ?? ''), it.Footprint ?? '', type, c?.manufacturer ?? '', c?.mpn ?? '', c?.spn ?? ''];
  });
  return xlsx('BOM', head, rows);
}

/**
 * The set for a house: the files, and what is to be said of them. `items` are the BOM's items as
 * the project compiles them (model/bom bomItems); a board alone has none, and gets its zip and
 * placement list with a note.
 */
export function fabSet(house: string, doc: PcbDocument, items: Record<string, string>[], o: { name: string; notFitted?: Set<string>; when?: Date }): { files: OutputFile[]; notes: string[] } {
  const h = FAB_HOUSES.find((x) => x.id === house);
  if (!h) throw new Error(`${house}: not a board house (${FAB_HOUSES.map((x) => x.id).join(', ')})`);
  const notes: string[] = [], name = o.name;
  const files: OutputFile[] = [gerberZip(doc, name, notes)];
  // Each part's rotation from the house's own zero (model/partRotations): what was turned, and what the house's preview is to be asked about
  const h0 = boardRotations(doc, house), turns = footprintTurns(doc, h0, (d) => !o.notFitted?.has(d)), rotation = rotationsFor(doc, turns, house);
  const some = (list: string[]) => `${list.slice(0, 8).join(', ')}${list.length > 8 ? ` and ${list.length - 8} more` : ''}`;
  const turned = turns.filter((t) => t.turn).flatMap((t) => t.designators), asked = turns.flatMap((t) => t.ask);
  if (turned.length) notes.push(`${h.label}: ${count(turned.length, 'part')} turned in the placement list, from the footprint's zero to ${h0.zero === 'tape' ? 'the way it lies in its tape' : h0.zero === 'board' ? 'the one set by hand' : 'the standard\'s'} (${some(turned)}); File › Assembly Outputs › Part Rotations shows and sets the turns, the house's placement preview is the proof`);
  if (asked.length) notes.push(`${h.label}: ${count(asked.length, 'part')} left as drawn, the zero not being known (${some(asked)}): look at ${asked.length === 1 ? 'it' : 'them'} in the house's placement preview`);
  const placed = placements(doc, rotation, o.notFitted), byRef = new Map(placed.map((p) => [p.ref, p]));
  // The bill's lines: parts of one value and footprint together. Only what the board has placed goes into it, so the
  // bill and the placement list name the same parts (a house checks one against the other)
  const wanted = items.filter((it) => !o.notFitted?.has(it.Designator ?? ''));
  const fitted = wanted.filter((it) => byRef.has(it.Designator ?? ''));
  const lines = linesByNumber(bomLines(fitted, { ...defaultBomSetup(), group: ['Comment', 'Footprint'] }, null));
  if (!wanted.length) notes.push(`${h.label}: no schematic to take the bill of materials from; the Gerber zip and the placement list are written`);
  const unplaced = wanted.map((it) => it.Designator ?? '').filter((d) => d && !byRef.has(d));
  if (unplaced.length) notes.push(`${h.label}: ${unplaced.length} part${unplaced.length === 1 ? ' of the schematic is' : 's of the schematic are'} not on the board and left out of the bill (${unplaced.slice(0, 8).join(', ')}${unplaced.length > 8 ? '...' : ''})`);
  if (house === 'jlcpcb') {
    if (lines.length) files.push({ name: `${name}-BOM-JLCPCB.csv`, text: jlcBomCsv(lines) });
    files.push({ name: `${name}-CPL-JLCPCB.csv`, text: csv([['Designator', 'Mid X', 'Mid Y', 'Layer', 'Rotation'], ...placed.map((p) => [p.ref, `${mm(p.x)}mm`, `${mm(p.y)}mm`, p.bottom ? 'Bottom' : 'Top', String(p.rotation)])]) });
  } else if (house === 'pcbway') {
    if (lines.length) files.push({ name: `${name}-BOM-PCBWay.xlsx`, text: '', bytes: pcbwayBom(lines, byRef) });
    const smd = placed.filter((p) => p.smd);
    files.push({ name: `${name}-Centroid-PCBWay.csv`, text: csv([['Designator', 'Footprint', 'X (mm)', 'Y (mm)', 'Rotation', 'Side'], ...smd.map((p) => [p.ref, p.footprint, mm(p.x), mm(p.y), String(p.rotation), p.bottom ? 'Bottom' : 'Top'])]) });
    if (smd.length < placed.length) notes.push(`${h.label}: ${placed.length - smd.length} through-hole part${placed.length - smd.length === 1 ? ' is' : 's are'} left out of the centroid file, which lists surface-mount parts only`);
  } else {
    const nums = lines.map((l) => lineChoices(l)[0]), some = nums.some((c) => c?.mpn);
    if (lines.length) files.push({ name: `${name}-BOM.csv`, text: csv([['Comment', 'Description', 'Designator', 'Footprint', 'Quantity', ...(some ? ['Manufacturer', 'Manufacturer Part Number'] : [])], ...lines.map((l, i) => [l.parts[0]!.Comment ?? '', l.parts[0]!.Description ?? '', l.designators.join(', '), l.parts[0]!.Footprint ?? '', String(l.designators.length), ...(some ? [nums[i]?.manufacturer ?? '', nums[i]?.mpn ?? ''] : [])])]) });
    files.push(pnpFile(doc, defaultPnpSetup(), name, o.when ?? new Date(), o.notFitted ? { name: '', notFitted: o.notFitted } : undefined, rotation));
  }
  return { files, notes };
}
