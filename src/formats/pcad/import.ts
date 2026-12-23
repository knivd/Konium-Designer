/**
 * P-CAD's designs into projects (Import Wizard › P-CAD, File › Open, drops): a schematic (.sch) and a board
 * (.pcb), binary or text; and its libraries (.lib, .lia). Which .sch, .pcb and .lib is P-CAD's is told by
 * what is in it.
 */
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { isPcadAscii, readPcadAscii } from './ascii';
import { isPcadBinary, readPcadBinary } from './binary';
import type { PbBoard } from './board';
import { readLibrary } from './lib';
import { isPcadLibrary } from './libbinary';
import { pageOf, type PcDesign } from './model';
import { readPcadAsciiBoard } from './pcbascii';
import { readPcadBinaryBoard } from './pcbbinary';
import { importDrawings, listDrawings, stemOf, type Program } from './project';

/** The binary files' first bytes, as the head of a file is given here. */
const PACKED = 'II\u0002\u0004\u0000';
const textOf = (b: Uint8Array): string => new TextDecoder(pageOf(b)).decode(b), headOf = (b: Uint8Array): string => new TextDecoder().decode(b.subarray(0, 4096));

/** A design out of either of P-CAD's two kinds of file. */
export function readPcad(bytes: Uint8Array): PcDesign {
  const d = isPcadBinary(bytes) ? readPcadBinary(bytes) : readPcadAscii(textOf(bytes));
  if (d.kind !== 'sch') throw new Error('a board, not a schematic');
  return d;
}
export const readPcadBoard = (bytes: Uint8Array): PbBoard => (isPcadBinary(bytes) ? readPcadBinaryBoard(bytes) : readPcadAsciiBoard(textOf(bytes)));

const PROGRAM: Program = {
  name: 'P-CAD',
  kind: (name, head) => (/\.(sch|pcb)$/i.test(name) && (head.startsWith(PACKED) || isPcadAscii(head)) ? (/\.pcb$/i.test(name) ? 'pcb' : 'sch') : /\.(lib|lia)$/i.test(name) && (isPcadLibrary(head) || isPcadAscii(head)) ? 'lib' : undefined),
  schematic: readPcad, board: readPcadBoard,
  libraries: (files) => files.map((f) => ({ name: stemOf(f.path), path: f.path, read: () => readLibrary(f.bytes, isPcadLibrary(headOf(f.bytes)), () => textOf(f.bytes)) })),
};
export const takesPcad = (name: string, head: string): boolean => PROGRAM.kind(name, head) !== undefined;
export const listPcad = (files: { path: string; bytes?: Uint8Array }[]): ImportItem[] => listDrawings(PROGRAM, files);
export const importPcad = (files: ImportFile[], opts?: ImportOptions): Promise<ImportResult> => importDrawings(PROGRAM, files, opts);
