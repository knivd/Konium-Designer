/**
 * The CADSTAR samples as files, for the browser run: Filter.csa and Filter.cpa, a schematic and its board;
 * Parts.csa, Parts.cpa and Parts.lib, its parts as libraries.
 *
 *   npx vite-node tests/tools/cadstar/main.ts -- folder
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { bytes, cpa, csa, footprints, parts, symbols } from './samples';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
for (const [n, t] of [['Filter.csa', csa()], ['Filter.cpa', cpa()], ['Parts.csa', symbols()], ['Parts.cpa', footprints()], ['Parts.lib', parts()]] as const) writeFileSync(`${out}/${n}`, bytes(t));
