/**
 * The board with a wave tuning (waveBoard.ts) written to a file, for the browser check to open:
 *
 *   npx vite-node tests/tools/tuning/main.ts -- file.PcbDoc
 */
import { writeFileSync } from 'node:fs';
import { writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { wavedBoard } from './waveBoard';

const out = process.argv.slice(2).find((a) => a.toLowerCase().endsWith('.pcbdoc'));
if (!out) { console.error('main.ts -- file.PcbDoc'); process.exit(1); }
writeFileSync(out, writePcbDoc(wavedBoard().doc));
