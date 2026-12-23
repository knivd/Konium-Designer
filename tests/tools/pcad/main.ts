/**
 * The P-CAD samples as files, for the browser run: Filter.sch and Filter.pcb as P-CAD saves them (binary),
 * Text.sch and Text.pcb the same as ASCII; Parts.lib and Parts.lia, their parts as libraries.
 *
 *   npx vite-node tests/tools/pcad/main.ts -- folder
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { asBinary } from './binary';
import { boardBinary, boardBytes } from './boards';
import { libraryBinary, libraryText } from './library';
import { asText, bytes1251, filter } from './samples';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
for (const [n, b] of [['Filter.sch', asBinary(filter)], ['Text.sch', bytes1251(asText(filter))], ['Filter.pcb', boardBinary()], ['Text.pcb', boardBytes({ plane: true })], ['Parts.lib', libraryBinary()], ['Parts.lia', libraryText()]] as const) writeFileSync(`${out}/${n}`, b);
