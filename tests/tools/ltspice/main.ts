/**
 * The LTspice samples as files, for the browser run: Preamp.asc (one sheet, ready to simulate), chain.asc
 * with its block's schematic and symbol (pole.asc, pole.asy), m.asc with a maker's part (KTEN.asy, kten.lib).
 *
 *   npx vite-node tests/tools/ltspice/main.ts -- folder
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { bytesOf, chain, makersModel, makersSheet, makersSymbol, poleSheet, poleSymbol, preamp } from './samples';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
for (const [n, b] of [['Preamp.asc', bytesOf(preamp(), 'utf-16')], ['chain.asc', bytesOf(chain())], ['pole.asc', bytesOf(poleSheet())], ['pole.asy', bytesOf(poleSymbol())], ['m.asc', bytesOf(makersSheet())], ['KTEN.asy', bytesOf(makersSymbol())], ['kten.lib', bytesOf(makersModel)]] as const) writeFileSync(`${out}/${n}`, b);
