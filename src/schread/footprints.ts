/** Footprints for a schematic that has just been redrawn, where nobody is there to choose: those that are sure, out of what the program has with it. */
import { addDocument, readPrjPcb, writePrjPcb } from '../formats/altium/prjpcb';
import { readSchDoc, writeSchDoc } from '../formats/altium/schdoc';
import { writePcbLib, type FootprintDef } from '../formats/altium/pcblib';
import { needsOf, offersFor, putFootprints, usualSize, type Shelf, type Taken } from '../model/findFootprints';
import { linkedFootprints } from '../model/partPackage';
import { starterFootprints } from '../model/starter/footprints';
import { starterSchLibs } from '../model/starter/library';
import { STARTER_PCB_LIB } from '../model/starter/symbols';
import { readSchLib } from '../formats/altium/schlib';
import { BLOCK_LIB, blockFootprints, blockSymbols, loadBlockParts } from '../design/parts';
import type { SchematicResult } from './index';

export interface Given { /** What was given to which parts, and why. */ given: { parts: string[]; value: string; footprint: string; why: string }[]; /** Those left without, with what might do. */ left: { parts: string[]; value: string; perhaps: string; why: string }[] }

/** The same project, its parts with the footprints that are sure; `chip` for resistors and capacitors that say no size ('' leaves them, unless the rest of the drawing says one). */
export async function withFootprints(r: SchematicResult, chip: string): Promise<SchematicResult & Given & { footprints?: { name: string; bytes: Uint8Array } }> {
  await loadBlockParts(); const symbols = [...starterSchLibs().flatMap((l) => readSchLib(l.bytes, l.name).symbols), ...blockSymbols()].flatMap((y) => { const f = linkedFootprints(y.bags); return f.length ? [{ name: y.libRef, footprints: f }] : []; });
  const docs = r.sheets.map((s) => ({ name: s.name, doc: readSchDoc(s.bytes, s.name) })), needs = needsOf(docs), shelf: Shelf = { footprints: [{ library: STARTER_PCB_LIB, list: starterFootprints() }, { library: BLOCK_LIB, list: blockFootprints().footprints }], symbols, parts: [], chip: chip || usualSize(needs) };
  const taken: Taken[] = [], out: Given = { given: [], left: [] }, used = new Map<string, FootprintDef>();
  for (const need of needs) {
    const o = offersFor(need, shelf)[0], parts = need.parts.map((p) => p.ref || '?');
    if (o?.sound) { taken.push({ need, offer: o }); const f = o.footprint; used.set(f.name.toLowerCase(), { name: f.name, description: f.description, height: f.height, records: f.records, models: f.models }); out.given.push({ parts, value: need.value, footprint: f.name, why: o.note }); }
    else out.left.push({ parts, value: need.value, perhaps: o?.footprint.name ?? '', why: o?.note ?? (need.guessed ? 'its pins have no numbers in the drawing' : 'nothing here goes by this') });
  }
  if (!taken.length) return { ...r, ...out };
  const sheets = docs.map(({ name, doc }, i) => (putFootprints(doc, name, taken, (c) => c.apply()) ? { ...r.sheets[i]!, bytes: writeSchDoc(doc) } : r.sheets[i]!)), name = `${r.name} Footprints.PcbLib`, prj = readPrjPcb(r.project.bytes, r.project.name); addDocument(prj, name);
  return { ...r, ...out, sheets, project: { ...r.project, bytes: writePrjPcb(prj) }, footprints: { name, bytes: writePcbLib([...used.values()].sort((a, b) => a.name.localeCompare(b.name)), name) } };
}
