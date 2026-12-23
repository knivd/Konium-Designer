/** npx vite-node tests/tools/returns/main.ts -- <Returns.PcbDoc> [<Layers.PcbDoc>]: the board whose ground is cut in two, and the one with two ground planes, as files. */
import { writeFileSync } from 'node:fs';
import { writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { cutBoard, hopBoard } from './board';

const [out, hop] = process.argv.slice(2).filter((a) => a !== '--');
if (!out) throw new Error('where to?');
writeFileSync(out, writePcbDoc(cutBoard()));
if (hop) writeFileSync(hop, writePcbDoc(hopBoard()));
