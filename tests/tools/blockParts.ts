/**
 * The parts the circuit blocks are made of, taken from a clone of the parts library into the two library files the program
 * carries (src/design/parts): `npx vite-node tests/tools/blockParts.ts -- CLONE`. Run it after a block has a new part.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readPcbLib, writePcbLib } from '../../src/formats/altium/pcblib';
import { readSchLib, writeSchLib } from '../../src/formats/altium/schlib';
import { defaults, type Values } from '../../src/design/block';
import { BLOCKS, VARIANTS } from '../../src/design/blocks';
import { partKey } from '../../src/model/partKey';
import { BLOCK_LIB } from '../../src/design/parts';

const clone = process.argv.at(-1)!, used = new Set<string>();
for (const b of BLOCKS) for (const v of [{}, ...(VARIANTS[b.id] ?? [])] as Values[]) for (const p of b.make(defaults(b, v)).parts) if (typeof p.is === 'string') used.add(p.is);
const symbols = [], footprints = new Map<string, ReturnType<typeof readPcbLib>['footprints'][number]>();
for (const mpn of [...used].sort()) {
  const k = partKey(mpn), dir = `${clone}/parts/${k.slice(0, 2)}/${k}`; if (!existsSync(dir)) throw new Error(`The library has no ${mpn}`);
  symbols.push(...readSchLib(new Uint8Array(readFileSync(`${dir}/symbol.SchLib`)), 'symbol.SchLib').symbols);
  for (const f of readPcbLib(new Uint8Array(readFileSync(`${dir}/footprint.PcbLib`)), 'footprint.PcbLib').footprints) footprints.set(f.name, f);
}
const sch = writeSchLib(symbols), pcb = writePcbLib([...footprints.values()], `${BLOCK_LIB}.PcbLib`);
writeFileSync(`src/design/parts/${BLOCK_LIB}.SchLib`, sch); writeFileSync(`src/design/parts/${BLOCK_LIB}.PcbLib`, pcb);
console.log(`${symbols.length} parts, ${footprints.size} footprints; ${sch.length} and ${pcb.length} bytes`);
