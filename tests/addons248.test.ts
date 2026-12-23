/**
 * 26.248 (R28): the add-ons' public pages, beside the parts' at konium.app/parts, and the program
 * opened on an add-on from its page. The service's own code is driven, with GitHub and the mail
 * stood in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, isPagePath, pinOf } from '../cloudflare/library/src/handler';
import { LibraryStoreLogic } from '../cloudflare/library/src/store';
import { ENV, T0, sqlite, world } from './helpers/libraryWorld';
import toml from '../cloudflare/library/wrangler.toml?raw';
import { themeText } from '../src/model/addons';
import { layerName } from '../src/model/layers';
import * as names from '../src/model/layerNames';
import { publishAddon, withdrawAddon } from '../src/platform/addonService';
import { askSignIn, resetLibraryConfig, sessionFor } from '../src/platform/libraryService';
import { askedAddon } from '../src/app/addons';
import { examplePart } from '../src/model/partExample';

const SITE = 'https://konium.app', BASE = `${SITE}/api/library`;

function service() {
  const w = world(), store = new LibraryStoreLogic(sqlite());
  const clock = { now: T0 };
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => handle(new Request(String(input), { ...init, headers: { 'CF-Connecting-IP': '203.0.113.7', ...(init?.headers as Record<string, string> | undefined) } }), ENV, store, w.fetchFn, clock.now)) as typeof fetch;
  const signIn = async (email: string) => {
    const { ticket } = await askSignIn(email, f);
    const link = /confirm\?id=([0-9a-f]{32})&code=([0-9a-f]{40})/.exec(w.mails.at(-1)!.text)!;
    await handle(new Request(`${BASE}/confirm`, { method: 'POST', body: new URLSearchParams({ id: link[1]!, code: link[2]!, pin: await pinOf(ENV, link[1]!) }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }), ENV, store, w.fetchFn, clock.now);
    if (await sessionFor(ticket, f, clock.now) === 'pending') throw new Error('still pending');
  };
  const get = async (path: string) => { const r = await handle(new Request(`${SITE}${path}`, { headers: { 'CF-Connecting-IP': '198.51.100.9' } }), ENV, store, w.fetchFn, clock.now); return { status: r.status, text: await r.text(), res: r }; };
  return { w, clock, f, signIn, get };
}

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  resetLibraryConfig();
});
afterEach(() => { vi.unstubAllGlobals(); });

const PART = examplePart('26.248');
const bytes = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('the add-ons\' public pages (26.248)', () => {
  it('the list and each kind\'s page say what the library\'s files say, as text and with no script on them', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const script = `// Counts the vias\nprint(board.vias.length + ' vias </pre><script>alert(1)</script>');\n`;
    await publishAddon({ kind: 'script', name: 'Count the vias', summary: 'Says how many vias & holes there are', text: script }, { agreed: true, author: 'Ada L.', app: '26.248' }, s.f, s.clock.now);
    await publishAddon({ kind: 'theme', name: 'Harbour', summary: 'Quiet blues and a rust top layer', text: themeText({ name: 'Harbour', colours: { schSheetColour: '#e8e0c8' }, layers: { 1: '#d0702a', 1003: '#2f7fb8' } }) }, { agreed: true }, s.f, s.clock.now);
    await publishAddon({ kind: 'library', name: 'Motor drivers', summary: 'Gate drivers in SO packages', files: [{ part: 'sch', called: 'Drivers.SchLib', bytes: PART.schlib, holds: 1 }, { part: 'pcb', called: 'Drivers.PcbLib', bytes: PART.pcblib, holds: 1 }] }, { agreed: true }, s.f, s.clock.now);

    const list = await s.get('/parts/add-ons');
    expect(list.status).toBe(200);
    expect(list.text).toContain('3 add-ons: scripts, component libraries and colour themes');
    for (const [path, name] of [['script/count-the-vias', 'Count the vias'], ['library/motor-drivers', 'Motor drivers'], ['theme/harbour', 'Harbour']]) expect(list.text).toContain(`<a href="${SITE}/parts/add-ons/${path}">${name}</a>`);

    const one = await s.get('/parts/add-ons/script/count-the-vias');
    expect(one.status).toBe(200);
    expect(one.text).toContain('Count the vias<span class="chip">Script</span>');
    expect(one.text).toContain('Says how many vias &#38; holes there are');
    expect(one.text).toContain('a board or a footprint');
    expect(one.text).toContain('<pre>// Counts the vias\nprint(board.vias.length + &#39; vias &#60;/pre&#62;&#60;script&#62;alert(1)&#60;/script&#62;&#39;);\n</pre>');
    expect(one.text).not.toMatch(/<script/i);
    expect(one.text).toContain(`href="${SITE}/app/?addon=script%2Fcount-the-vias"`);
    expect(one.text).toMatch(/Published by Ada L\. <small>\(k-[0-9a-f]{8}\)<\/small> on 20 Nov 2026, revision 1, from Konium Designer 26\.248/);
    expect(one.text).not.toContain('ada@example.org');
    expect(one.res.headers.get('Content-Security-Policy')).toMatch(/^default-src 'none'; style-src 'unsafe-inline'/);

    const theme = await s.get('/parts/add-ons/theme/harbour');
    expect(theme.text).toContain('<span class="sw" style="background:#d0702a"></span>Top Layer <small>#d0702a</small>');
    expect(theme.text).toContain(`${layerName(1003)} <small>#2f7fb8</small>`);
    expect(theme.text).toContain('Schematic sheet colour <small>#e8e0c8</small>');

    const lib = await s.get('/parts/add-ons/library/motor-drivers/');
    expect(lib.text).toMatch(/<td>Drivers\.SchLib<\/td><td>1 symbol<\/td><td>[\d.]+ KB<\/td>/);
    expect(lib.text).toMatch(/<td>Drivers\.PcbLib<\/td><td>1 footprint<\/td>/);
    expect(lib.text).toContain('compare a footprint with its datasheet');

    const map = await s.get('/parts/sitemap.xml');
    for (const p of ['/parts/add-ons', '/parts/add-ons/script/count-the-vias', '/parts/add-ons/theme/harbour']) expect(map.text).toContain(`<loc>${SITE}${p}</loc>`);
    expect((await s.get('/parts')).text).toContain(`href="${SITE}/parts/add-ons"`);
  });

  it('one that is not there, or was taken out, says so; a file that cannot be read leaves the entry\'s words; the parts\' pages are as they were', async () => {
    const s = service();
    expect((await s.get('/parts/add-ons')).text).toContain('None published yet.');
    for (const p of ['/parts/add-ons/script/nothing-here', '/parts/add-ons/part/harbour']) expect((await s.get(p)).status, p).toBe(404);
    await s.signIn('ada@example.org');
    const { entry } = await publishAddon({ kind: 'script', name: 'Count the vias', summary: 'Says how many vias there are', text: 'print(board.vias.length);\n' }, { agreed: true }, s.f, s.clock.now);
    s.w.put('addons/script/count-the-vias/script.js', 'print(1) \u202e hidden');
    const page = await s.get('/parts/add-ons/script/count-the-vias');
    expect([page.status, page.text.includes('could not be read just now'), page.text.includes('hidden')]).toEqual([200, true, false]);
    await withdrawAddon(entry, s.f, s.clock.now);
    const gone = await s.get('/parts/add-ons/script/count-the-vias');
    expect(gone.status).toBe(404);
    expect(gone.text).toContain('taken out by whoever published it');
    expect(gone.text).toContain('noindex');
    expect((await s.get('/parts/NOTHERE123')).status).toBe(404);
  });

  it('its address is among the pages\' paths and the routes that are there already', () => {
    for (const p of ['/parts', '/parts/', '/parts/ABC123', '/parts/add-ons', '/parts/add-ons/', '/parts/add-ons/script/count-the-vias']) expect(isPagePath(p), p).toBe(true);
    for (const p of ['/parts/ABC/def', '/parts/add-ons/script', '/parts/add-ons/script/a/b', '/api/library/addons', '/partsx']) expect(isPagePath(p), p).toBe(false);
    expect(toml).toContain('pattern = "konium.app/parts/*"');
  });
});

describe('the program opened on an add-on (26.248)', () => {
  it('?addon= names one by its kind and key, or the panel alone; anything else is the panel alone', () => {
    expect(askedAddon('?addon=script%2Fcount-the-vias')).toBe('script/count-the-vias');
    expect(askedAddon('?debug&addon=library/motor-drivers')).toBe('library/motor-drivers');
    expect(askedAddon('?addon')).toBe('');
    for (const v of ['script/../x', 'part/abc', 'script', 'script/a/b', '%3Cimg%3E']) expect(askedAddon(`?addon=${v}`), v).toBe('');
    expect(askedAddon('?part=LM358')).toBeNull();
  });

  it('the layers\' names are one table, in a file the service can take without the program\'s settings', () => {
    for (const n of [...bytes(90), 1001, 1032]) expect(names.layerName(n)).toBe(layerName(n));
  });
});
