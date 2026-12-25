/** A board with a dimension of each kind, for the KiCad checks (tests/kicadDims269.test.ts, and by hand in KiCad itself): Konium's own. */
import { newPcbDocBytes } from '../../../src/formats/altium/newBoard';
import { readPcbDoc } from '../../../src/formats/altium/pcbdoc';
import { mm, mil } from '../../../src/core/units';
import { addDimension, newDimension, type NewDimension } from '../../../src/model/dimensions';
import { L } from '../../../src/model/layers';
import type { PcbDocument } from '../../../src/model/pcb';

const O = mil(1000), P = (x: number, y: number) => ({ x: O + mm(x), y: O + mm(y) });
const dim = (doc: PcbDocument, o: Partial<NewDimension> & { kind: number }) => addDimension(doc, newDimension({ layer: L.MECH1, refs: [], at: P(0, 0), angle: 0, metric: true, ...o }, doc.dimensions.length)).apply();
/** One of each kind, and a linear one along its own points and one at an odd angle. */
export function dimensionBoard(): PcbDocument {
  const doc = readPcbDoc(newPcbDocBytes('Dims.PcbDoc'), 'Dims.PcbDoc');
  dim(doc, { kind: 1, refs: [P(10, 10), P(50, 20)], at: P(10, 30), angle: 0 });
  dim(doc, { kind: 1, refs: [P(10, 10), P(50, 20)], at: P(60, 10), angle: 90 });
  dim(doc, { kind: 1, refs: [P(10, 40), P(40, 70)], at: P(5, 45), angle: 45 });
  dim(doc, { kind: 1, refs: [P(60, 40), P(90, 50)], at: P(60, 60), angle: 30 });
  dim(doc, { kind: 2, refs: [P(20, 80), P(40, 80), P(20, 80), P(20, 95)], at: P(20, 80), pick: P(30, 90) });
  dim(doc, { kind: 3, refs: [P(80, 80), P(96, 88)], at: P(90, 85) });
  dim(doc, { kind: 3, refs: [P(80, 80), P(100, 72)], at: P(90, 85) });
  dim(doc, { kind: 4, refs: [P(100, 20), P(110, 30)], at: P(100, 20), text: 'chamfer' });
  dim(doc, { kind: 5, refs: [P(100, 50), P(110, 50), P(125, 50)], at: P(100, 60), pick: P(100, 60), angle: 0 });
  dim(doc, { kind: 6, refs: [P(100, 70), P(115, 70), P(130, 70)], at: P(100, 80), angle: 0 });
  dim(doc, { kind: 7, refs: [], at: P(130, 20), height: mm(4) });
  return doc;
}
