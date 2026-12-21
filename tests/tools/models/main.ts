/**
 * The library with a STEP model on its footprint (library.ts), written to a file.
 *
 *   npx vite-node tests/tools/models/main.ts -- Modelled.PcbLib
 */
import { writeFileSync } from 'node:fs';
import { modelledLibrary } from './library';

const out = process.argv.slice(2).find((a) => a.toLowerCase().endsWith('.pcblib'));
if (!out) { console.error('main.ts -- file.PcbLib'); process.exit(1); }
const lib = await modelledLibrary();
writeFileSync(out, lib.bytes);
console.log(JSON.stringify({ file: out, bytes: lib.bytes.length, footprint: lib.footprint, model: lib.model, id: lib.id }));
