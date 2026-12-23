/**
 * CADSTAR's archives into projects (Import Wizard › CADSTAR, File › Open, drops): a schematic (.csa) and a
 * board (.cpa); and its libraries: symbols (.csa), footprints (.cpa) and parts (.lib). An archive says in its
 * first lines what it is.
 */
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { importDrawings, listDrawings, stemOf, type LibraryFiles, type Program } from '../pcad/project';
import { isArchive, isCadstarParts, readCadstarLibrary, textOf } from './lib';
import { readCpa } from './pcb';
import { Archive, parseCadstar } from './read';
import { readCsa } from './sch';

const archive = (bytes: Uint8Array): Archive => new Archive(parseCadstar(textOf(bytes))), isParts = (f: ImportFile): boolean => /\.lib$/i.test(f.path);
/** Parts name the symbols and footprints they have: with a parts library, all that are given are one library; else each file is one. */
function librariesOf(files: ImportFile[]): LibraryFiles[] {
  const parts = files.filter(isParts), one = (l: ImportFile[], name: string): LibraryFiles => ({ name, path: l[0]!.path, read: () => readCadstarLibrary(l) });
  return parts.length ? [one([...parts, ...files.filter((f) => !isParts(f))], parts.length === 1 ? stemOf(parts[0]!.path) : 'CADSTAR Library')] : files.map((f) => one([f], stemOf(f.path)));
}
const PROGRAM: Program = {
  name: 'CADSTAR',
  kind: (name, head) => {
    if (/\.lib$/i.test(name)) return isCadstarParts(head) ? 'lib' : undefined;
    if (!/\.(csa|cpa)$/i.test(name) || !isArchive(head)) return undefined;
    return /\(\s*FORMAT\s+"?(LIBRARY|SYMBOL)/i.test(head) ? 'lib' : /CADSTARPCB/i.test(head) ? 'pcb' : 'sch';
  },
  schematic: (b) => readCsa(archive(b)), board: (b) => readCpa(archive(b)), libraries: librariesOf,
};
export const takesCadstar = (name: string, head: string): boolean => PROGRAM.kind(name, head) !== undefined;
export const listCadstar = (files: { path: string; bytes?: Uint8Array }[]): ImportItem[] => listDrawings(PROGRAM, files);
export const importCadstar = (files: ImportFile[], opts?: ImportOptions): Promise<ImportResult> => importDrawings(PROGRAM, files, opts);
