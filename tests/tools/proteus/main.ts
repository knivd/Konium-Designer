/**
 * The sample designs as Proteus files, for the browser run: Lamp.pdsprj (Proteus 8, one sheet), Amp.DSN
 * (Proteus 7, two root sheets and two sub-circuits), Lampboard.pdsprj (the first with a board of four layers),
 * USERDVC.LIB and USERPKG.LIB (libraries of devices and of packages).
 *
 *   npx vite-node tests/tools/proteus/main.ts -- folder
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deviceLib, packageLib } from './lib';
import { lampBoard, writeLyt } from './lyt';
import { amplifier, timer } from './samples';
import { writeDsn, writeProject } from './write';

const out = process.argv.slice(2).find((a) => a !== '--');
if (!out) { console.error('main.ts -- folder'); process.exit(1); }
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/Lamp.pdsprj`, writeProject(timer()));
writeFileSync(`${out}/Amp.DSN`, writeDsn(amplifier(), 750));
writeFileSync(`${out}/Lampboard.pdsprj`, writeProject(timer(false), 847, [{ name: 'ROOT.LYT', bytes: writeLyt(lampBoard(2)) }]));
writeFileSync(`${out}/USERDVC.LIB`, deviceLib());
writeFileSync(`${out}/USERPKG.LIB`, packageLib());
