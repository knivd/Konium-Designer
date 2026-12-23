/**
 * Boards of the programs made from the same source as the desktop software: CircuitStudio
 * (.CSPcbDoc), CircuitMaker (.CMPcbDoc) and SOLIDWORKS PCB, whose files say PCBWorks
 * (.SWPcbDoc). What is in them is a .PcbDoc's, record for record, but each storage has 30
 * hexadecimal figures for a name, others in each program; their schematics, libraries and
 * projects are the desktop software's own.
 *
 * A storage is known here by what its records are, so nothing depends on a list of names: the
 * tag a drawn thing's records begin with, the keys of a list of properties. Checked on public
 * boards of all three: a name stands for the same thing in every file of its program. What a
 * storage with no records was is not asked; the present format's are all made anew.
 */
import { BinWriter } from '../bin';
import { binToBytes, bytesToBin } from '../text';
import { cfbFind, cfbPut, cfbStream, cloneCfb, readCfb, writeCfb, type CfbEntry, type CfbFile } from '../cfb/cfb';
import { PCB_TAG, countHeader, splitBinaryRecords } from './framing';
import { REGION, get } from './pcbLayouts';
import { renameDocument, type PrjPcb } from './prjpcb';

/** Their boards' extensions. */
export const SISTER_BOARD = /\.(cs|cm|sw|pw)pcbdoc$/i;
/** The name of such a board in the present format. */
export const presentName = (name: string): string => name.replace(SISTER_BOARD, '.PcbDoc');

/** Every storage a board of the present format has. */
const STORAGES = ['Arcs6', 'Pads6', 'Vias6', 'Tracks6', 'Texts6', 'Fills6', 'Regions6', 'ShapeBasedRegions6', 'ComponentBodies6', 'ShapeBasedComponentBodies6', 'BoardRegions', 'Board6', 'Classes6', 'Nets6',
  'Components6', 'Polygons6', 'Rules6', 'Dimensions6', 'Coordinates6', 'Connections6', 'DifferentialPairs6', 'EmbeddedBoards6', 'EmbeddedFonts6', 'Embeddeds6', 'FromTos6', 'Models', 'ModelsNoEmbed', 'PadViaLibraryLinks',
  'PinPairsSection', 'PrimitiveParameters', 'SmartUnions', 'Textures', 'WaivedViolations', 'WideStrings6', 'ExtendedPrimitiveInformation', 'UniqueIDPrimitiveInformation'];

/** The program a board is of, by its header: none for the desktop software's own. */
export function sisterOf(root: CfbEntry): string | undefined {
  const h = cfbStream(root, 'FileHeaderSix'), name = h && /^(\w[\w ]*?) PCB 6\.0 Binary File/.exec(bytesToBin(h.subarray(5, 64)))?.[1];
  return !name ? undefined : name === 'PCBWorks' ? 'SOLIDWORKS PCB' : name;
}
export const isSister = (root: CfbEntry): boolean => !cfbFind(root, 'Board6') && !!sisterOf(root);

const u32 = (d: Uint8Array, at: number): number => (at + 4 <= d.length ? (d[at]! | (d[at + 1]! << 8) | (d[at + 2]! << 16) | (d[at + 3]! << 24)) >>> 0 : NaN);
const DRAWN: Record<number, string> = { [PCB_TAG.ARC]: 'Arcs6', [PCB_TAG.PAD]: 'Pads6', [PCB_TAG.VIA]: 'Vias6', [PCB_TAG.TRACK]: 'Tracks6', [PCB_TAG.TEXT]: 'Texts6', [PCB_TAG.FILL]: 'Fills6' };
/** A list of properties, by a key that only its kind has (the first that is there decides). */
const KEYS: [key: RegExp, storage: string][] = [
  [/\|RECORD=DesignRuleCheckerOptions/, 'Design Rule Checker Options6'], [/\|RECORD=PinSwapOptions/, 'Pin Swap Options6'], [/\|RECORD=AdvancedPlacerOptions/, 'Advanced Placer Options6'],
  [/\|FWDMSG0=/, 'FileVersionInfo'], [/^\|PRIMITIVEINDEX=/, 'UniqueIDPrimitiveInformation'], [/^\|ID=\{/, 'Models'], [/\|RULEKIND=/, 'Rules6'], [/\|DIMENSIONKIND=/, 'Dimensions6'],
  [/\|POSITIVENETNAME=/, 'DifferentialPairs6'], [/\|UNIONTYPE=/, 'SmartUnions'], [/\|(SHEETHEIGHT|KIND0?=Protel_Advanced_PCB|VERSION=[\d.]+\|DATE=|BOARDINSIGHTVIEWCONFIGURATIONNAME)/, 'Board6'],
  [/\|(POLYGONTYPE|HATCHSTYLE|POUROVER)=/, 'Polygons6'], [/\|(PATTERN|SOURCEDESIGNATOR)=/, 'Components6'], [/\|SUPERCLASS=/, 'Classes6'], [/\|NAME=.*\|VISIBLE=/, 'Nets6'],
];

/** Whether a region's record has corners and holes of 16 bytes each and nothing else (its other copy has them with arcs, 37 bytes each). */
function plain(record: Uint8Array): boolean {
  let at = REGION.propsAt + 4 + (u32(record, REGION.propsAt) & 0xffffff);
  for (let rings = 1 + (get(record, REGION.holeCount) ?? 0); rings > 0; rings--) { const n = u32(record, at); if (!(n * 16 <= record.length)) return false; at += 4 + n * 16; }
  return at === record.length;
}

/** What a storage holds: a present storage's name, or undefined where it is not known. */
export function storageOf(e: CfbEntry): string | undefined {
  const d = cfbStream(e, 'Data');
  if (!d?.length) return undefined;
  // Properties: a length and the text, two bytes before them where the records have a kind
  for (const at of [0, 2]) {
    const n = u32(d, at);
    if (d[at + 4] !== 0x7c || !(n > 1) || at + 4 + n > d.length) continue;
    const text = bytesToBin(d.subarray(at + 4, at + 4 + Math.min(n, 1 << 20)));
    return KEYS.find(([k]) => k.test(text))?.[1];
  }
  const tag = d[0]!, first = u32(d, 1);
  if ((DRAWN[tag] || tag === PCB_TAG.REGION || tag === PCB_TAG.MODEL) && first > 0 && first + 5 <= d.length) {
    let recs;
    try { recs = splitBinaryRecords(d); } catch { recs = undefined; }
    const r = recs?.[0]?.subs[0];
    if (r && recs!.every((x) => x.tag === tag)) {
      // (the strings that tell an older program the file is not for it: made anew when the board is saved)
      if (tag === PCB_TAG.TEXT) return recs!.length <= 3 && recs!.some((x) => /This is a version 6/.test(bytesToBin(x.subs[1] ?? r))) ? 'Texts' : 'Texts6';
      if (DRAWN[tag]) return DRAWN[tag];
      if (tag === PCB_TAG.REGION && /\|(OBJECTKIND=BoardRegion|LAYERSTACKID=)/i.test(bytesToBin(r))) return 'BoardRegions';
      return `${recs!.every((x) => plain(x.subs[0]!)) ? '' : 'ShapeBased'}${tag === PCB_TAG.MODEL ? 'ComponentBodies6' : 'Regions6'}`;
    }
  }
  // Wide strings: a number counted from 0 and a length in bytes; a font: its name, two bytes a letter
  if (u32(d, 0) === 0 && u32(d, 4) + 8 <= d.length && u32(d, 4) % 2 === 0) return 'WideStrings6';
  if (first > 0 && u32(d, 0) < 200 && d[5] === 0 && d[4]! > 0x20 && d[7] === 0) return 'EmbeddedFonts6';
  return undefined;
}

/** The same board as a file of the present format, and how many storages' records are not known. */
export function asPcbDoc(cfb: CfbFile): { cfb: CfbFile; program: string; unknown: number } {
  const root = cloneCfb(cfb.root), program = sisterOf(root) ?? '', had = new Set<string>(); let unknown = 0;
  root.children = root.children.filter((c) => {
    if (c.kind !== 'storage' || !/^[0-9A-F]{30,31}$/i.test(c.name)) { had.add(c.name); return true; }
    const d = cfbStream(c, 'Data')?.length ?? 0, name = d ? storageOf(c) : undefined;
    if (name && !had.has(name)) { had.add(name); c.name = name; return name !== 'Texts'; }
    if (d && !isRats(c)) unknown++;
    return false;
  });
  for (const s of STORAGES) if (!had.has(s)) { cfbPut(root, `${s}/Header`, countHeader(0)); cfbPut(root, `${s}/Data`, new Uint8Array(0)); }
  const six = binToBytes('PCB 6.0 Binary File');
  cfbPut(root, 'FileHeaderSix', new BinWriter(32).u32(six.length).u8(six.length).bytes(six).f64(5.01).finish());
  return { cfb: { ...cfb, root }, program, unknown };
}
/** The lines of what is not routed yet (43 or 44 bytes each): worked out anew. */
const isRats = (c: CfbEntry): boolean => { const d = cfbStream(c, 'Data')!, n = u32(d, 0); return n > 40 && n < 60 && d.length % (n + 4) === 0 && d[4] === 0x4b; };

interface Named { name: string; path?: string; bytes: Uint8Array; handle?: unknown }
/** One of their boards as it is opened. */
export interface MadeBoard { from: string; to: string; program: string; unknown: number; /** A .PcbDoc of that name is there already: made of it earlier, and opened instead. */ had: boolean }

/** Files about to be opened, with these programs' boards as boards of the present format, under its extension: the file they came from is not written to. */
export function presentBoards<F extends Named>(files: F[]): { files: F[]; made: MadeBoard[] } {
  if (!files.some((f) => SISTER_BOARD.test(f.name))) return { files, made: [] };
  const key = (f: Named): string => (f.path ?? f.name).toLowerCase(), there = new Set(files.map(key)), made: MadeBoard[] = [];
  return {
    made,
    files: files.flatMap((f) => {
      if (!SISTER_BOARD.test(f.name)) return [f];
      const to = presentName(f.name), note = { from: f.name, to, program: '', unknown: 0, had: false };
      if (there.has(presentName(f.path ?? f.name).toLowerCase())) { made.push({ ...note, had: true }); return []; }
      let bytes = f.bytes;
      // (a file that cannot be read says so when it is opened)
      try { const cfb = readCfb(bytes); if (isSister(cfb.root)) { const r = asPcbDoc(cfb); note.program = r.program; note.unknown = r.unknown; bytes = writeCfb(r.cfb); } } catch { /* as it is */ }
      made.push(note);
      return [{ ...f, name: to, ...(f.path !== undefined ? { path: presentName(f.path) } : {}), bytes, handle: undefined }];
    }),
  };
}
/** A project's list with its boards under their present names, for those that `has` finds: how many. */
export function presentDocuments(prj: PrjPcb, has: (path: string) => boolean): number {
  const list = prj.documents.filter((d) => SISTER_BOARD.test(d) && has(presentName(d)));
  for (const d of list) renameDocument(prj, d, presentName(d));
  return list.length;
}
/** What is said of a board opened so. */
export function madeNote(m: MadeBoard): string {
  if (m.had) return `${m.from}: ${m.to} is beside it already, and is the one opened`;
  const left = m.unknown ? ` ${m.unknown === 1 ? 'A part of the file is' : `${m.unknown} parts of the file are`} not known here, and left out.` : '';
  return `${m.from}${m.program ? ` is a ${m.program} board` : ''}: opened as ${m.to}, which is what is saved. The file itself stays as it is.${left}`;
}
