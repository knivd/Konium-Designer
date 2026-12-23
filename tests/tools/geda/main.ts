/**
 * The gEDA samples as files, for the browser run and for Lepton EDA's own programs: clock.sch and driver.sch
 * (two pages, `project` lists them), two.sch with its block's schematic and symbol (filter.sch, filter.sym);
 * clock.pcb, the clock's board, alone.pcb, the same without its netlist, and 0805.fp, a footprint.
 *
 *   npx vite-node tests/tools/geda/main.ts -- folder
 *   (with Lepton EDA installed: cd folder && lepton-netlist -g geda -o - clock.sch driver.sch)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { clockBoard, smd } from './board';
import { bytesOf, clock, driver, filterSheet, filterSymbol, project, twoFilters } from './samples';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
for (const [n, t] of [['clock.sch', clock()], ['driver.sch', driver()], ['project', project], ['two.sch', twoFilters()], ['filter.sch', filterSheet()], ['filter.sym', filterSymbol()], ['clock.pcb', clockBoard()], ['alone.pcb', clockBoard({ netlist: false })], ['0805.fp', smd('', '', { x: 0, y: 0, turn: 0 })]] as const) writeFileSync(`${out}/${n}`, bytesOf(t));
