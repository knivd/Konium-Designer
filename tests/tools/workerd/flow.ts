/** What the program does with the library's service, step by step, for main.mjs: `f` reaches the service in Cloudflare's runtime. */
import { pinOf } from '../../../cloudflare/library/src/handler';
import { ENV, world } from '../../helpers/libraryWorld';
import { addonFiles, addonList, addonText, publishAddon, withdrawAddon } from '../../../src/platform/addonService';
import { askSignIn, libraryConfig, sessionFor } from '../../../src/platform/libraryService';
import { FIRST_ADDONS } from '../../../src/model/starter/addons';
import { demoFiles } from '../../../src/formats/synthetic/demo';

export { ENV, world };
const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });

export async function flow(f: typeof fetch, w: ReturnType<typeof world>, say: (step: string, right: boolean, what: string) => void): Promise<void> {
  const page = async (path: string) => { const r = await f(`https://konium.app${path}`); return { status: r.status, text: await r.text() }; };
  const c = await libraryConfig(f, true); say('the service says what it has', !!c?.ready && !!c.addons, JSON.stringify(c));
  say('an empty list', (await addonList(f)).addons.length === 0, '');
  const { ticket } = await askSignIn('ada@example.org', f), link = /confirm\?id=([0-9a-f]{32})&code=([0-9a-f]{40})/.exec(w.mails.at(-1)!.text)!;
  await f('https://konium.app/api/library/confirm', { method: 'POST', body: new URLSearchParams({ id: link[1]!, code: link[2]!, pin: await pinOf(ENV, link[1]!) }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const s = await sessionFor(ticket, f); say('signed in by the mailed link', s !== 'pending', s === 'pending' ? 'still pending' : s.user.id);
  for (const a of FIRST_ADDONS.slice(0, 1).concat(FIRST_ADDONS.filter((x) => x.kind === 'theme').slice(0, 1))) {
    const mine = { ...a, name: `Trial ${a.name}` };
    const p = await publishAddon(mine as never, { agreed: true, app: '26.261' } as never, f); say(`published: ${mine.name}`, !!p, JSON.stringify(p).slice(0, 80));
  }
  const sch = demoFiles().find((x) => x.name === 'Demo.SchLib')!;
  const lib = await publishAddon({ kind: 'library', name: 'Trial symbols', summary: 'The demo project\'s symbols', files: [{ part: 'sch', called: 'Demo', bytes: sch.bytes, holds: 4 }] }, { agreed: true, app: '26.261' }, f); say('a component library published', !!lib.entry.files?.length, '');
  const l = await addonList(f); say('all three in the list', l.addons.length === 3, l.addons.map((e) => e.name).join(', '));
  for (const e of l.addons) {
    if (e.kind === 'library') { const got = await addonFiles(e, l.commit, f); say(`${e.name}: its files, byte for byte`, got.length === 1 && got[0]!.bytes.length === sch.bytes.length && got[0]!.bytes.every((b, i) => b === sch.bytes[i]), `${got[0]?.bytes.length} bytes`); }
    else { const t = await addonText(e, l.commit, f); say(`${e.name}: its text`, t.length > 40, `${t.length} characters`); }
    const g = await page(`/parts/add-ons/${e.kind}/${e.key}`); say(`${e.name}: its page`, g.status === 200 && g.text.includes(e.name), String(g.status)); }
  const all = await page('/parts/add-ons'); say('the page of all of them', all.status === 200 && l.addons.every((e) => all.text.includes(e.name)), String(all.status));
  const map = await page('/parts/sitemap.xml'); say('the site\'s map names them', l.addons.every((e) => map.text.includes(e.key)), String(map.status));
  await withdrawAddon(l.addons[0]!, f); say('one taken out', (w.filesAt(w.head())['addons/index.json'] ?? '').includes(l.addons[0]!.key) === false, '');
  // (26.273) a number that is not there is counted, and named once several have asked for it
  for (let k = 1; k < 8; k++) await f('https://konium.app/api/library/part/WANTEDPART9', { headers: { 'CF-Connecting-IP': `198.51.100.${k}` } });
  const wanted = await (await f('https://konium.app/api/library/wanted')).json() as { wanted: { key: string; times: number }[] };
  say('a number several people looked for is named', wanted.wanted.some((x) => x.key === 'WANTEDPART9' && x.times === 7), JSON.stringify(wanted));
  const parts = await page('/parts/?from=elsewhere'); say('the page of the parts answers with a query, and names it', parts.status === 200 && parts.text.includes('WANTEDPART9'), String(parts.status));
}
