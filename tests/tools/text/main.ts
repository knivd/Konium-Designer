/** npx vite-node tests/tools/text/main.ts -- <Text.PcbDoc>: the board of every kind of text, as a file. */
import { writeFileSync } from 'node:fs';
import { writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { textBoard } from './board';

const [out] = process.argv.slice(2).filter((a) => a !== '--');
if (!out) throw new Error('where to?');
writeFileSync(out, writePcbDoc(textBoard()));
