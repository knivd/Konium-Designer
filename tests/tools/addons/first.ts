/**
 * The first add-ons (src/model/starter/addons.ts) written into a clone of the library's
 * repository: `npx vite-node tests/tools/addons/first.ts -- <folder of the clone> <version> <time>`
 * (the time as 2026-12-22T18:00:00.000Z). What is there from others stays: the list is read,
 * these eight are put in it (a new revision where one's file has changed), and it is written back
 * as the service writes it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADDON_ENTRY, ADDON_FILE, ADDON_INDEX, addonFolder, addonIndexText, readAddonIndex } from '../../../src/model/addons';
import { FIRST_ADDONS, firstEntry } from '../../../src/model/starter/addons';

const [dir, app, at] = process.argv.slice(2).filter((a) => a !== '--');
if (!dir || !existsSync(join(dir, 'parts')) || !/^\d+\.\d+$/.test(app ?? '') || Number.isNaN(Date.parse(at ?? ''))) throw new Error('first.ts <clone of the library> <version> <time>');
const index = join(dir, ADDON_INDEX);
let list = existsSync(index) ? readAddonIndex(JSON.parse(readFileSync(index, 'utf8'))) : [];
for (const a of FIRST_ADDONS) {
  const { entry, text } = await firstEntry(a, app!, new Date(at!).toISOString());
  const had = list.find((e) => e.kind === entry.kind && e.key === entry.key);
  if (had && had.by !== entry.by) throw new Error(`${entry.name}: the name is somebody else's there`);
  if (had && had.sha256 === entry.sha256 && had.summary === entry.summary) { console.log(`as it was  ${entry.kind}/${entry.key}`); continue; }
  if (had) entry.revision = had.revision + 1;
  list = [...list.filter((e) => e !== had), entry];
  const folder = join(dir, addonFolder(entry.kind, entry.key));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, ADDON_ENTRY), `${JSON.stringify(entry, null, 1)}\n`);
  writeFileSync(join(folder, ADDON_FILE[a.kind]), text);
  console.log(`${had ? `revision ${entry.revision}` : 'new       '} ${entry.kind}/${entry.key}`);
}
mkdirSync(join(dir, 'addons'), { recursive: true });
writeFileSync(index, addonIndexText(list));
console.log(`${list.length} in the list`);
