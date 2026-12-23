/**
 * Component libraries as add-ons (R28, 26.247): what a library holds, read by the program's own
 * readers, and the libraries in reach that can be published. The parts shelf, the starter library
 * and the database libraries are not among them: a shelf's part is published as a part
 * (Tools › Parts), and the starter library comes with the program.
 */
import { docs } from './state';
import { activeProject } from './project';
import { installedLibs, installedPcbLibs } from './dialogs/PlacePart';
import { save } from '../formats/registry';
import { readSchLib, type LibSymbol } from '../formats/altium/schlib';
import { readPcbLib, type Footprint } from '../formats/altium/pcblib';
import { SHELF_PCB, SHELF_SCH } from '../model/partPackage';
import { isStarterLibrary } from '../model/starter/library';
import { count } from '../core/words';
import { isCompound, libraryCalled, type LibraryPart } from '../model/addons';
import type { LibraryFile } from '../platform/addonService';

export interface LibraryInside { symbols: LibSymbol[]; footprints: Footprint[] }

/** What a component library's files hold. A file that is no library is said by name. */
export function lookInside(files: readonly Pick<LibraryFile, 'part' | 'called' | 'bytes'>[]): LibraryInside {
  const out: LibraryInside = { symbols: [], footprints: [] };
  for (const f of files) {
    try {
      if (f.part === 'sch') out.symbols.push(...readSchLib(f.bytes, f.called).symbols);
      else out.footprints.push(...readPcbLib(f.bytes, f.called).footprints);
    } catch (e) { throw new Error(`${f.called} could not be read as a library: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return out;
}
/** "12 symbols and 8 footprints", of what a library says of itself or of what was found in it. */
export function holdsWords(symbols: number, footprints: number): string {
  const l = [...(symbols ? [count(symbols, 'symbol')] : []), ...(footprints ? [count(footprints, 'footprint')] : [])];
  return l.length ? l.join(' and ') : 'nothing';
}

/** A library in reach: where it is, and its file as it now is. */
export interface LibraryChoice { part: LibraryPart; name: string; from: string; bytes(): Uint8Array }

/** The libraries that can be published: those open (as they are now, unsaved changes with them), the project's, the installed ones. */
export function libraryChoices(part: LibraryPart): LibraryChoice[] {
  const out: LibraryChoice[] = [], seen = new Set<string>();
  const ext = part === 'sch' ? /\.schlib$/i : /\.pcblib$/i, kind = part === 'sch' ? 'SchLib' : 'PcbLib';
  const add = (name: string, from: string, bytes: () => Uint8Array) => {
    const k = name.toLowerCase();
    if (seen.has(k) || name === SHELF_SCH || name === SHELF_PCB || isStarterLibrary(name)) return;
    seen.add(k); out.push({ part, name, from, bytes });
  };
  for (const d of docs.value) if (d.doc.kind === kind) add(d.name, 'open', () => (d.editor ? d.editor.withToolSuspended(() => save(d.doc)) : save(d.doc)));
  const p = activeProject();
  if (p) for (const f of p.files.values()) if (ext.test(f.name) && isCompound(f.bytes)) add(f.name, p.name, () => f.bytes);
  for (const f of (part === 'sch' ? installedLibs : installedPcbLibs).value) if (isCompound(f.bytes)) add(f.name, 'installed', () => f.bytes);
  return out;
}

/** A library chosen, read: its file, and how many symbols or footprints it holds. */
export function chosenFile(c: LibraryChoice): LibraryFile {
  const bytes = c.bytes(), called = libraryCalled(c.part, c.name) || (c.part === 'sch' ? 'Library.SchLib' : 'Library.PcbLib');
  const inside = lookInside([{ part: c.part, called, bytes }]);
  return { part: c.part, called, bytes, holds: inside.symbols.length + inside.footprints.length };
}
