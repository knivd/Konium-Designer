/** The footprints of a sheet made of circuit blocks, as a library to go beside it: Update PCB Document finds every part's there. */
import { writePcbLib } from '../formats/altium/pcblib';
import { compiled } from './check';
import { footprintFor } from './draw';
export function blockLibrary(sheet: Uint8Array, name: string): Uint8Array {
  const used = new Set(compiled(sheet, 'Sheet.SchDoc').components.map((c) => c.footprint).filter(Boolean));
  return writePcbLib([...used].sort().flatMap((n) => { const f = footprintFor(n); return f ? [f] : []; }), name);
}
