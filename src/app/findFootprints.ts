/**
 * Tools › Find Footprints: what the parts of the sheets may take, out of the libraries in reach, the user's own parts and the parts
 * library, and the footprints chosen put on them. The choosing itself is in model/findFootprints.ts.
 */
import { footprintFinder, availablePcbLibraries } from './eco';
import { openSheet } from './hierarchy';
import { SchEditor } from '../editors/sch/SchEditor';
import { addNewDocument } from './actions';
import { activeId, notify } from './state';
import { availableLibraries } from './dialogs/PlacePart';
import { shelf, keepPart } from './partShelf';
import type { Project } from './state';
import type { SheetInput } from '../model/compile';
import { linkedFootprints, type PartPackage } from '../model/partPackage';
import { putFootprints, type Shelf, type Taken } from '../model/findFootprints';
import { starterFootprints } from '../model/starter/footprints';
import { STARTER_PCB_LIB } from '../model/starter/symbols';
import { BLOCK_LIB, blockFootprints, blockSymbols } from '../design/parts';
import { footprintModels } from '../model/pcbEco';
import { writePcbLib, type Footprint, type FootprintDef } from '../formats/altium/pcblib';
import { count } from '../core/words';

/** What the parts library is called where a footprint's library is named. */
export const PARTS_LIBRARY = 'Parts library', OWN_PARTS = 'Your parts';

/** Everything in reach that has footprints. */
export function footprintShelf(found: readonly PartPackage[], chip: string): Shelf {
  const footprints: Shelf['footprints'] = availablePcbLibraries().map((l) => ({ library: l.name, list: l.footprints })); if (!footprints.some((l) => l.library === STARTER_PCB_LIB)) footprints.push({ library: STARTER_PCB_LIB, list: starterFootprints() });
  const symbols: Shelf['symbols'] = []; for (const l of availableLibraries()) for (const y of l.symbols) { const f = linkedFootprints(y.bags); if (f.length) symbols.push({ name: y.libRef, footprints: f }); }
  // (the parts of the circuit blocks, which the program has with it)
  footprints.push({ library: BLOCK_LIB, list: blockFootprints().footprints }); for (const y of blockSymbols()) { const f = linkedFootprints(y.bags); if (f.length) symbols.push({ name: y.libRef, footprints: f }); }
  return { footprints, symbols, parts: [...shelf.value.map((part) => ({ part, library: OWN_PARTS })), ...found.map((part) => ({ part, library: PARTS_LIBRARY }))], chip };
}

/** The footprints chosen put on the parts, one undo step a sheet; those that are in no library in reach go into one of the project. Gives back how many parts have one now. */
export function assignFootprints(p: Project | null, sheets: readonly SheetInput[], taken: readonly Taken[]): number {
  const find = footprintFinder(p), away = new Map<string, FootprintDef>();
  for (const { offer } of taken) { const name = offer.footprint.name; if (find(name) || away.has(name.toLowerCase())) continue; const f = offer.footprint; away.set(name.toLowerCase(), { name: f.name, description: f.description, height: f.height, records: f.records, models: f.models ?? footprintModels(f as Footprint) }); }
  if (away.size) {
    if (p) { const base = `${p.name.replace(/\.[^.]+$/, '')} Footprints`; let name = `${base}.PcbLib`; for (let n = 2; p.files.has(name.toLowerCase()); n++) name = `${base} ${n}.PcbLib`; const was = activeId.value; addNewDocument(name, writePcbLib([...away.values()], name), p); activeId.value = was; }
    else for (const { offer } of taken) if (offer.part && away.has(offer.footprint.name.toLowerCase())) keepPart(offer.part);
  }
  let parts = 0; for (const s of sheets) { const here = taken.filter((t) => t.need.parts.some((q) => q.at.some((a) => a.sheet === s.name))); const ed = here.length ? openSheet(s.name, p, false)?.editor : null; if (!(ed instanceof SchEditor)) continue; ed.undo.transact('Find Footprints', (tx) => { putFootprints(ed.doc, s.name, here, (c) => tx.add(c)); }); ed.invalidate(); }
  for (const t of taken) parts += t.need.parts.length; if (parts) notify(`${count(parts, 'part')} ${parts === 1 ? 'has a footprint' : 'have footprints'} now${away.size && p ? `; ${count(away.size, 'footprint')} from elsewhere ${away.size === 1 ? 'is' : 'are'} in a library of this project` : ''}`); return parts;
}
