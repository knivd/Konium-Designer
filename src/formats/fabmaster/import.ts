/** Fabmaster files of Allegro into projects (Import Wizard › Fabmaster, File › Open, drops): a board and the library of its parts. */
import type { ImportFile, ImportItem, ImportOptions, ImportResult } from '../importers';
import { importDrawings, listDrawings, type Program } from '../pcad/project';
import { isFabmaster, readFabmaster } from './read';

/** The words are Windows' Western ones, or UTF-8 where they can be read as that. */
const textOf = (b: Uint8Array): string => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
const PROGRAM: Program = {
  name: 'Fabmaster', kind: (_name, head) => (isFabmaster(head) ? 'pcb' : undefined),
  schematic: () => { throw new Error('no schematic in it'); }, board: (b) => readFabmaster(textOf(b)), libraries: () => [],
};
export const takesFabmaster = (name: string, head: string): boolean => PROGRAM.kind(name, head) !== undefined;
export const listFabmaster = (files: { path: string; bytes?: Uint8Array }[]): ImportItem[] => listDrawings(PROGRAM, files);
export const importFabmaster = (files: ImportFile[], opts?: ImportOptions): Promise<ImportResult> => importDrawings(PROGRAM, files, opts);
