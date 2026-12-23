/**
 * The demo project as CircuitStudio would have it (its board Demo.CSPcbDoc, its project file naming that), and its
 * board alone as CircuitMaker's and SOLIDWORKS PCB's, for the browser run.
 *
 *   npx vite-node tests/tools/sisters/main.ts -- folder
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { demoFiles } from '../../../src/formats/synthetic/demo';
import { readPrjPcb, renameDocument, writePrjPcb } from '../../../src/formats/altium/prjpcb';
import { asSister } from './samples';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
const files = new Map(demoFiles().map((f) => [f.name, f.bytes])), prj = readPrjPcb(files.get('Demo.PrjPcb')!, 'Demo.PrjPcb'), board = files.get('Demo.PcbDoc')!;
renameDocument(prj, prj.documents.find((d) => /Demo\.PcbDoc$/i.test(d))!, 'Demo.CSPcbDoc');
for (const [n, b] of [['Demo.PrjPcb', writePrjPcb(prj)], ['Demo.CSPcbDoc', asSister(board, 'CircuitStudio')], ['Lamp.CMPcbDoc', asSister(board, 'CircuitMaker')], ['Case.SWPcbDoc', asSister(board, 'PCBWorks')],
  ...[...files].filter(([n]) => !/^Demo\.(PrjPcb|PcbDoc)$/.test(n))] as const) writeFileSync(`${out}/${n}`, b);
