/**
 * The demo board with one capacitor turned over to the bottom, moved and turned by 30 degrees,
 * written to a file: a board with a part underneath for the IDF export's check against another
 * program's reader (tests/tools/idfKicad.py).
 *
 *   npx vite-node tests/tools/idf/main.ts -- file.PcbDoc
 */
import { writeFileSync } from 'node:fs';
import { readPcbDoc, writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../../../src/formats/synthetic/demo';
import { moveComponent } from '../../../src/model/pcbEdit';
import { mm } from '../../../src/core/units';

const out = process.argv.slice(2).find((a) => a.toLowerCase().endsWith('.pcbdoc'));
if (!out) { console.error('main.ts -- file.PcbDoc'); process.exit(1); }
const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
const c1 = doc.components.find((c) => c.designator === 'C1')!.index;
moveComponent(doc, c1, { x: mm(2), y: mm(-1) }, 30, { flip: true }).apply();
writeFileSync(out, writePcbDoc(doc));
