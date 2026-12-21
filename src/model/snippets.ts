/**
 * Snippets: a piece of a schematic or of a board kept as a file and placed again. As the desktop
 * software keeps its local snippets, a schematic snippet is a schematic document (Name.SchDoc)
 * and a board snippet a board document (Name.PcbDoc) holding the piece alone, so a folder of
 * snippets is read by both programs.
 *
 * Here: a copy made into such a document, and such a document read back as a copy that the
 * paste tools place. Nothing of the screen or of storage is in this file.
 */
import type { BBox, Vec2 } from '../core/geom';
import { mil, parseLength } from '../core/units';
import { count } from '../core/words';
import type { PcbClip, SchClip } from '../editors/clipboard';
import { newPcbDocBytes } from '../formats/altium/newBoard';
import { readPcbDoc, writePcbDoc } from '../formats/altium/pcbdoc';
import { placement } from '../formats/altium/pcbTransform';
import { newSchDoc, readSchDoc, writeSchDoc } from '../formats/altium/schdoc';
import { carryModels } from './modelCarry';
import type { PcbDocument } from './pcb';
import { clipBounds, clipNets, landedClip, pcbClipOf, pcbEverything } from './pcbClip';
import { addNet, addObjects, repourMany } from './pcbEdit';
import { readStack, setStack } from './pcbStack';
import { rederive, SR, type SchDocument } from './sch';
import { applyFontPlan, clipFontPlan, schClipOf, schItemsBounds } from './schClip';
import { addRecords } from './schEdit';
import { ensureFont } from './schProps';
import { identity, transformBag } from './schTransform';

export type SnippetKind = 'sch' | 'pcb';
export const SNIPPET_EXT: Record<SnippetKind, string> = { sch: '.SchDoc', pcb: '.PcbDoc' };
export const snippetFileName = (name: string, kind: SnippetKind): string => `${name}${SNIPPET_EXT[kind]}`;
/** The kind of snippet a file of this name is (by its ending), and its name without the ending. Null: no snippet. */
export function snippetOfFile(fileName: string): { name: string; kind: SnippetKind } | null {
  const m = /^(.*)\.(SchDoc|PcbDoc)$/i.exec(fileName);
  if (!m || !m[1]) return null;
  return { name: m[1], kind: m[2]!.toLowerCase() === 'schdoc' ? 'sch' : 'pcb' };
}

/** What is wrong with a name for a snippet (it is a file's name), or null when it will do. */
export function snippetNameFault(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give the snippet a name.';
  if (n.length > 80) return 'The name is too long: 80 characters at most.';
  if (/[\\/:*?"<>|]/.test(n)) return 'A name cannot have any of \\ / : * ? " < > | in it: it is a file\'s name.';
  if (/^\.+$/.test(n) || /[. ]$/.test(name)) return 'A name cannot end with a dot or a space.';
  return null;
}

/* ── schematic ── */

/** A4, A3, A2, A1, A0 by their SHEETSTYLE numbers, smallest first. */
const A_SIZES = [0, 1, 2, 3, 4];
const SCH_GRID = mil(100), SCH_MARGIN = mil(500);

/** A copy of schematic objects as a snippet's document: on the smallest sheet that holds it, about its middle, no title block. */
export function schSnippetDoc(clip: SchClip, name: string): SchDocument {
  const box: BBox = schItemsBounds(clip.items) ?? { minX: clip.ref.x, minY: clip.ref.y, maxX: clip.ref.x, maxY: clip.ref.y };
  const w = box.maxX - box.minX + 2 * SCH_MARGIN, h = box.maxY - box.minY + 2 * SCH_MARGIN;
  let doc = newSchDoc(snippetFileName(name, 'sch'));
  for (const style of A_SIZES) {
    doc = newSchDoc(snippetFileName(name, 'sch'), style);
    if (doc.sheet.width >= w && doc.sheet.height >= h) break;
  }
  const sheet = doc.records.find((r) => r.bag?.int('RECORD', -1) === SR.SHEET)!.bag!;
  sheet.delete('TITLEBLOCKON');
  if (doc.sheet.width < w || doc.sheet.height < h) {
    // Larger than A0: a sheet of its own size (in the sheet's 10 mil steps)
    sheet.set('USECUSTOMSHEET', 'T');
    sheet.set('CUSTOMX', String(Math.ceil(w / mil(10))));
    sheet.set('CUSTOMY', String(Math.ceil(h / mil(10))));
  }
  rederive(doc);
  // Moved by whole grid steps, so what was on the grid stays on it
  const step = (v: number) => Math.round(v / SCH_GRID) * SCH_GRID;
  const d = { x: step(doc.sheet.width / 2 - (box.minX + box.maxX) / 2), y: step(doc.sheet.height / 2 - (box.minY + box.maxY) / 2) };
  const plan = clipFontPlan(doc, clip);
  for (const [id, f] of plan.missing) { const { id: to, change } = ensureFont(doc, f); change?.apply(); plan.map.set(id, to); }
  const base = doc.records.length - 1;
  const bags = clip.items.map((it) => {
    const b = transformBag(it.bag, { ...identity(), d });
    if (it.owner >= 0) b.setRaw('OWNERINDEX', String(base + it.owner));
    applyFontPlan(b, plan.map);
    return b;
  });
  addRecords(doc, bags).apply();
  return doc;
}
export const schSnippetBytes = (clip: SchClip, name: string): Uint8Array => writeSchDoc(schSnippetDoc(clip, name));

/** What of a schematic document is the snippet: everything on the sheet but the sheet itself, its template and its own parameters. */
export function schSnippetIndices(doc: SchDocument): number[] {
  return doc.objects.filter((o) => o.owner < 0 && o.kind !== 'meta' && o.record !== SR.SHEET && o.record !== SR.TEMPLATE && o.record !== SR.PARAMETER).map((o) => o.index);
}

/** A snippet's document as a copy to place, hung from the grid point at its lower left. Null: nothing in it. */
export function schSnippetClip(doc: SchDocument): SchClip | null {
  const clip = schClipOf(doc, schSnippetIndices(doc), { x: 0, y: 0 });
  if (!clip) return null;
  const box = schItemsBounds(clip.items);
  if (box) clip.ref = { x: Math.floor(box.minX / SCH_GRID) * SCH_GRID, y: Math.floor(box.minY / SCH_GRID) * SCH_GRID };
  return clip;
}
export const readSchSnippet = (bytes: Uint8Array, name: string): { doc: SchDocument; clip: SchClip | null } => {
  const doc = readSchDoc(bytes, snippetFileName(name, 'sch'));
  return { doc, clip: schSnippetClip(doc) };
};

/* ── board ── */

const PCB_MARGIN = mil(500);

/** Where a board copy hangs from when it comes out of a file: the component nearest its lower left corner, else that corner. */
export function pcbClipRef(clip: PcbClip): Vec2 {
  const box = clipBounds(clip);
  if (!box) return clip.ref;
  let best: Vec2 | null = null, bestD = Infinity;
  for (const c of clip.components) {
    const x = parseLength(c.bag.get('X') ?? ''), y = parseLength(c.bag.get('Y') ?? '');
    if (x === undefined || y === undefined) continue;
    const at = { x, y };
    const dist = Math.hypot(at.x - box.minX, at.y - box.minY);
    if (dist < bestD) { bestD = dist; best = at; }
  }
  return best ?? { x: box.minX, y: box.minY };
}

/**
 * A copy of board objects as a snippet's document: a board just larger than the piece, with the
 * nets it is on and the models it names. `from`, the board copied from: its layer stack is the
 * snippet's when it has inner layers, so copper on them is on layers the snippet has.
 */
export function pcbSnippetDoc(clip: PcbClip, name: string, from?: PcbDocument): PcbDocument {
  const fileName = snippetFileName(name, 'pcb');
  const box = clipBounds(clip) ?? { minX: clip.ref.x, minY: clip.ref.y, maxX: clip.ref.x, maxY: clip.ref.y };
  // The piece where it was, moved by whole mils to stand a margin inside a board from (1000, 1000) mil
  const o = mil(1000);
  const d = { x: Math.round((o + PCB_MARGIN - box.minX) / mil(1)) * mil(1), y: Math.round((o + PCB_MARGIN - box.minY) / mil(1)) * mil(1) };
  const w = Math.ceil((box.maxX - box.minX + 2 * PCB_MARGIN) / mil(100)) * mil(100), h = Math.ceil((box.maxY - box.minY + 2 * PCB_MARGIN) / mil(100)) * mil(100);
  const outline = [[o, o], [o + w, o], [o + w, o + h], [o, o + h]].map(([x, y]) => ({ p: { x: x!, y: y! } }));
  const doc = readPcbDoc(newPcbDocBytes(fileName, new Date(), outline), fileName);
  if (from?.board.bag && from.board.copperStack.length > 2 && doc.board.bag) setStack(doc, readStack(from.board.bag, from.board.copperStack)).apply();
  // The nets the piece is on, by their names (a paste finds its nets by name)
  const used = [...clipNets(clip)].sort((a, b) => a - b);
  for (const n of used) { const nm = clip.nets.get(n); if (nm && !doc.nets.some((x) => x.name === nm)) addNet(doc, nm).apply(); }
  if (clip.models?.length) carryModels(doc.cfb.root, clip.models).apply();
  const add = landedClip(doc, clip, placement(clip.ref, 0, d), 0);
  const firstPoly = doc.polygons.length;
  addObjects(doc, add).apply();
  if (add.polygons.length) repourMany(doc, add.polygons.map((_, i) => firstPoly + i)).apply();
  return doc;
}
export const pcbSnippetBytes = (clip: PcbClip, name: string, from?: PcbDocument): Uint8Array => writePcbDoc(pcbSnippetDoc(clip, name, from));

/** A snippet's board document as a copy to place: everything on it, hung from the component nearest its lower left corner. Null: nothing on it. */
export function pcbSnippetClip(doc: PcbDocument): PcbClip | null {
  const set = pcbEverything(doc);
  if (!set.components.length && !set.polygons.length && !set.prims.length) return null;
  const clip = pcbClipOf(doc, set, { x: 0, y: 0 });
  clip.ref = pcbClipRef(clip);
  return clip;
}
export const readPcbSnippet = (bytes: Uint8Array, name: string): { doc: PcbDocument; clip: PcbClip | null } => {
  const doc = readPcbDoc(bytes, snippetFileName(name, 'pcb'));
  return { doc, clip: pcbSnippetClip(doc) };
};

/* ── what a snippet holds, in words ── */

/** The kinds there are any of, each with its count: "3 parts, 14 wires". */
const said = (kinds: [number, string, string?][]): string => kinds.filter(([n]) => n > 0).map(([n, one, many]) => count(n, one, many)).join(', ') || 'nothing';

/** "3 parts, 14 wires, 2 net labels". */
export function schSnippetSummary(clip: SchClip | null): string {
  if (!clip) return 'nothing';
  let parts = 0, wires = 0, labels = 0, power = 0, ports = 0, other = 0;
  for (const it of clip.items) {
    if (it.owner >= 0) continue;
    const r = it.bag.int('RECORD', -1);
    if (r === SR.COMPONENT) parts++;
    else if (r === SR.WIRE || r === SR.BUS) wires++;
    else if (r === SR.NET_LABEL) labels++;
    else if (r === SR.POWER_PORT) power++;
    else if (r === SR.PORT) ports++;
    else if (r !== SR.JUNCTION) other++;
  }
  return said([[parts, 'part'], [wires, 'wire'], [labels, 'net label'], [power, 'power port'], [ports, 'port'], [other, 'other object']]);
}

/** "4 components, 31 tracks, 6 vias, 1 fill or region, 1 polygon pour". */
export function pcbSnippetSummary(clip: PcbClip | null): string {
  if (!clip) return 'nothing';
  let tracks = 0, vias = 0, pads = 0, shapes = 0, texts = 0, other = 0;
  for (const r of clip.records) {
    if (r.storage === 'Tracks6' || r.storage === 'Arcs6') tracks++;
    else if (r.storage === 'Vias6') vias++;
    else if (r.storage === 'Pads6') pads++;
    else if (r.storage === 'Fills6' || r.storage === 'Regions6' || r.storage === 'ShapeBasedRegions6') shapes++;
    else if (r.storage === 'Texts6') texts++;
    else other++;
  }
  return said([[clip.components.length, 'component'], [tracks, 'track'], [vias, 'via'], [pads, 'free pad'], [shapes, 'fill or region', 'fills and regions'], [clip.polygons.length, 'polygon pour'], [texts, 'text'], [other, 'other object']]);
}

/** The nets a board snippet is on, by name, in order. */
export function pcbSnippetNets(clip: PcbClip): string[] {
  return [...clipNets(clip)].map((n) => clip.nets.get(n) ?? '').filter((n, i, a) => n && a.indexOf(n) === i).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
