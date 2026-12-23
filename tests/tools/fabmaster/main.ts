/**
 * The Fabmaster sample as a file, for the browser run: cds2f_lamp.txt.
 *
 *   npx vite-node tests/tools/fabmaster/main.ts -- folder
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fab } from './samples';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/cds2f_lamp.txt`, fab({ unit: 'mils' }));
