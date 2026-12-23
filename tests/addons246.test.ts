/**
 * 26.246 (R28): add-ons. Scripts and colour themes published to the library by one user, found,
 * read through, installed and run by another: the program's client against the service's own code,
 * with GitHub and the mail stood in for (the real ones can't be reached from the tests).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, pinOf } from '../cloudflare/library/src/handler';
import { LibraryStoreLogic } from '../cloudflare/library/src/store';
import { ENV, T0, sqlite, world } from './helpers/libraryWorld';
import {
  ADDON_INDEX, MAX_SCRIPT, addonKey, addonIndexText, cleanTheme, describedProblems, readAddon, readAddonIndex, readTheme, scriptProblems, scriptRunsOn, scriptText, sha256Hex, themeText,
  type AddonEntry, type ColourTheme,
} from '../src/model/addons';
import { LIBRARY_LICENCE } from '../src/model/worldLibrary';
import { addonList, addonText, publishAddon } from '../src/platform/addonService';
import { LibraryError, askSignIn, libraryConfig, resetLibraryConfig, sessionFor, signOut } from '../src/platform/libraryService';
import { catalogue, fetchAddon, forgetAddonsForTest, installScript, installTheme, installedOf, readCatalogue } from '../src/app/addons';
import { applyTheme, coloursInUse, forgetThemesForTest, freeThemeName, keepTheme, keptThemes, ownColours, themeFile, themeInUse, themeKeys } from '../src/app/themes';
import { DEFAULTS, settings, updateSettings } from '../src/core/settings';
import { userScripts, scriptById, saveScript, deleteScript } from '../src/scripting/store';
import { EXAMPLES } from '../src/scripting/examples';
import { applyScript, snapshot } from '../src/scripting/board';
import { runScriptCode } from '../src/cli/script';
import { demoFiles } from '../src/formats/synthetic/demo';
import { load } from '../src/formats/registry';
import type { PcbDocument } from '../src/model/pcb';
import { UndoStack } from '../src/core/undo';
import '../src/app/menus';
import { MENUBAR } from '../src/app/menus/ad17.gen';

const BASE = 'https://konium.app/api/library';

/** The service as the app reaches it, and a whole sign-in as the app does it. */
function service(ip = '203.0.113.7') {
  const w = world(), store = new LibraryStoreLogic(sqlite());
  const clock = { now: T0 };
  const calls: { line: string; body: string; auth: string }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input), headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ line: `${init?.method ?? 'GET'} ${url.replace(BASE, '')}`, body: typeof init?.body === 'string' ? init.body : '', auth: headers.Authorization ?? '' });
    return handle(new Request(url, { ...init, headers: { 'CF-Connecting-IP': ip, ...headers } }), ENV, store, w.fetchFn, clock.now);
  }) as typeof fetch;
  const signIn = async (email: string) => {
    const { ticket } = await askSignIn(email, f);
    const link = /confirm\?id=([0-9a-f]{32})&code=([0-9a-f]{40})/.exec(w.mails.at(-1)!.text)!;
    await handle(new Request(`${BASE}/confirm`, { method: 'POST', body: new URLSearchParams({ id: link[1]!, code: link[2]!, pin: await pinOf(ENV, link[1]!) }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }), ENV, store, w.fetchFn, clock.now);
    const s = await sessionFor(ticket, f, clock.now);
    if (s === 'pending') throw new Error('still pending');
    calls.length = 0;
    return s;
  };
  return { w, store, clock, calls, f, signIn, lines: () => calls.map((c) => c.line), files: () => w.filesAt(w.head()) };
}

const colourSettings = () => Object.fromEntries([...themeKeys(), 'layerColours', 'theme'].map((k) => [k, structuredClone((settings as unknown as Record<string, unknown>)[k])]));
let kept: Map<string, string>, before: Record<string, unknown>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  resetLibraryConfig(); forgetAddonsForTest(); forgetThemesForTest();
  for (const s of userScripts.value) deleteScript(s.id);
  before = colourSettings();
});
afterEach(() => { updateSettings(before); vi.unstubAllGlobals(); Object.assign(settings, { offline: false }); });

const refusal = async (p: Promise<unknown>): Promise<LibraryError> => { try { await p; } catch (e) { return e as LibraryError; } throw new Error('it was not refused'); };

const NUDGE = `// Moves every part 1 mm to the right, and says so
for (const c of board.components) c.moveTo(c.x + 1, c.y);
print(board.components.length + ' parts moved');
`;
const SCRIPT = { kind: 'script' as const, name: 'Nudge the parts', summary: 'Moves every part 1 mm to the right', text: NUDGE };
const THEME: ColourTheme = { name: 'Harbour', colours: {}, layers: { 1: '#aa3322', 32: '#2255aa' } };

describe('an add-on\'s form (26.246)', () => {
  it('its key is made from its name, and what is said of it is checked in words', () => {
    expect(addonKey('Nudge the parts')).toBe('nudge-the-parts');
    expect(addonKey('  Éclair №7 / "Größe" ')).toBe('eclair-no7-gro-e');
    expect(addonKey('a'.repeat(80))).toHaveLength(48);
    expect(describedProblems('Nudge the parts', 'Moves every part 1 mm to the right')).toEqual([]);
    expect(describedProblems('ab', '')).toEqual(['Its name needs 3 characters at least', expect.stringMatching(/^Say in a line what it does/)]);
    expect(describedProblems('Преместване', 'Moves every part 1 mm to the right')).toEqual([expect.stringMatching(/three Latin letters or digits/)]);
  });

  it('a script is plain text: hidden and control characters, an empty one and one too long are refused', () => {
    expect(scriptProblems(NUDGE)).toEqual([]);
    for (const s of EXAMPLES) expect(scriptProblems(s.code), s.name).toEqual([]);
    expect(scriptProblems('print(1); \u202e//x')).toEqual([expect.stringMatching(/hide or reorder text/)]);
    expect(scriptProblems('print("\u0000 zero")')).toEqual([expect.stringMatching(/control characters/)]);
    expect(scriptProblems('  \n')).toEqual(['The script is empty']);
    expect(scriptProblems(`print(1);${'x'.repeat(MAX_SCRIPT)}`)).toEqual([expect.stringMatching(/too long/)]);
    expect(scriptText('// @name Mine\r\nprint(1);\r\n\r\n')).toBe('print(1);\n');
  });

  it('what a script works on is read from what it speaks of, its comments aside', () => {
    expect(scriptRunsOn(NUDGE)).toBe('board');
    expect(scriptRunsOn('// board.parts\nprint(sheet.parts.length)')).toBe('sheet');
    expect(scriptRunsOn('print(1)')).toBe('');
    for (const s of EXAMPLES) expect(scriptRunsOn(s.code), s.name).toBe(s.on === 'sheet' ? 'sheet' : 'board');
  });

  it('a theme is colours by name and nothing else, and the same theme is the same text', () => {
    const text = themeText(THEME);
    expect(readTheme(text)).toEqual({ theme: THEME, problems: [] });
    expect(themeText(cleanTheme({ ...THEME, layers: { 32: '#2255AA', 1: '#AA3322' } }))).toBe(text);
    expect(readTheme('{}').problems).toEqual(['Not a Konium Designer colour theme']);
    expect(readTheme('no').theme).toBeNull();
    expect(readTheme(JSON.stringify({ konium: 'colour-theme', name: 'X', colours: { schSheetColour: 'url(https://example.org/x)' }, layers: { 1: '#aa3322' } })).problems).toEqual([expect.stringMatching(/something other than colours/)]);
    expect(readTheme(JSON.stringify({ konium: 'colour-theme', name: 'X', colours: {}, layers: {} })).problems).toEqual(['The theme changes no colour']);
    expect(readTheme(JSON.stringify({ konium: 'colour-theme', name: 'X', colours: { __proto__x: '#112233' }, layers: {} })).theme).toBeNull();
  });

  it('a list read from outside is rebuilt entry by entry: what is no entry is left out, each add-on once', () => {
    const e: AddonEntry = { kind: 'script', key: 'nudge-the-parts', name: 'Nudge the parts', summary: 'Moves them', by: 'k-0123abcd', author: 'Ada', published: '2026-11-20T12:00:00.000Z', revision: 1, licence: LIBRARY_LICENCE, app: '26.246', size: 40, sha256: 'a'.repeat(64), runsOn: 'board' };
    expect(readAddon(e)).toEqual(e);
    expect(readAddon({ ...e, extra: '<b>', summary: 'Moves\n<img src=x> them' })).toEqual({ ...e, summary: 'Moves img src=x them' });
    for (const bad of [{ key: '../x' }, { by: 'someone' }, { sha256: 'x' }, { size: 1e9 }, { revision: 0 }, { published: 'today' }, { kind: 'program' }]) expect(readAddon({ ...e, ...bad }), JSON.stringify(bad)).toBeNull();
    expect(readAddonIndex({ addons: [e, null, { ...e, name: 'Twice' }, 7] })).toEqual([e]);
    expect(readAddonIndex(JSON.parse(addonIndexText([e])))).toEqual([e]);
    expect(readAddonIndex('no')).toEqual([]);
  });
});

describe('an add-on published by one user and used by another (26.246)', () => {
  it('a script goes to the repository, is listed, fetched, installed and run on another\'s board', async () => {
    const s = service();
    expect((await libraryConfig(s.f))!.addons).toBe(true);
    const ada = await s.signIn('ada@example.org');
    const done = await publishAddon(SCRIPT, { agreed: true, author: 'Ada L.', app: '26.246' }, s.f, s.clock.now);
    expect(done.entry).toEqual({
      kind: 'script', key: 'nudge-the-parts', name: SCRIPT.name, summary: SCRIPT.summary, by: ada.user.id, author: 'Ada L.', published: new Date(T0).toISOString(), revision: 1,
      licence: LIBRARY_LICENCE, app: '26.246', size: NUDGE.length, sha256: await sha256Hex(NUDGE), runsOn: 'board',
    });
    expect(done.url).toBe('https://github.com/o/parts/tree/main/addons/script/nudge-the-parts');
    // One request, with the text and what was written about it, and no address
    expect(s.lines()).toEqual(['POST /addon']);
    expect(s.calls[0]!.body).not.toContain('ada@example.org');
    expect(Object.keys(JSON.parse(s.calls[0]!.body) as object).sort()).toEqual(['app', 'author', 'kind', 'licence', 'name', 'summary', 'text']);
    // One commit holds the add-on and the list that names it
    expect(Object.keys(s.files()).sort()).toEqual([ADDON_INDEX, 'addons/script/nudge-the-parts/addon.json', 'addons/script/nudge-the-parts/script.js']);
    expect(s.files()['addons/script/nudge-the-parts/script.js']).toBe(NUDGE);
    const commit = s.w.commits.get(s.w.head())!;
    expect(commit.message).toBe(`Add script: Nudge the parts\n\nPublished from Konium Designer 26.246 by Ada L. (${ada.user.id}), under ${LIBRARY_LICENCE}.\n`);
    expect(commit.author.email).toBe(`${ada.user.id}@parts.konium.app`);

    // Somebody else, not signed in: the list, the script read through, installed and run
    signOut(); s.calls.length = 0;
    await readCatalogue(s.f);
    expect(catalogue.value).toMatchObject({ state: 'ready', commit: s.w.head(), error: '' });
    const e = catalogue.value.list[0]!;
    expect(e).toEqual(done.entry);
    const text = await fetchAddon(e, s.f);
    expect(text).toBe(NUDGE);
    await fetchAddon(e, s.f);
    expect(s.lines()).toEqual(['GET /addons', `GET /addon/script/nudge-the-parts/script.js?c=${s.w.head()}`]);
    expect(s.calls.every((c) => !c.auth)).toBe(true);
    expect(installedOf(e)).toBeUndefined();
    const id = installScript(e, text);
    expect(installedOf(e)).toEqual({ kind: 'script', key: e.key, by: e.by, revision: 1, published: e.published, id });
    const mine = scriptById(id)!;
    expect(mine).toMatchObject({ name: 'Nudge the parts', code: NUDGE });

    const pcb = load(demoFiles().find((x) => x.name === 'Demo.PcbDoc')!.bytes, 'Demo.PcbDoc') as PcbDocument;
    const was = pcb.components.map((c) => c.at.x);
    const ran = await runScriptCode(mine.code, snapshot(pcb, 'board', new Set()));
    if (ran.type !== 'done') throw new Error(ran.message);
    expect(ran.log).toEqual([`${was.length} parts moved`]);
    new UndoStack().transact('Run script', (tx) => applyScript(pcb, ran.ops, tx));
    for (const [i, c] of pcb.components.entries()) expect(Math.abs(c.at.x - was[i]! - 10_000_000 / 25.4)).toBeLessThan(2);

    // Deleted from one's scripts, it is no longer installed
    deleteScript(id);
    expect(installedOf(e)).toBeUndefined();
  });

  it('published again by its author it is a new revision, offered to who has the earlier one; the same again changes nothing', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const first = await publishAddon(SCRIPT, { agreed: true }, s.f, s.clock.now);
    const id = installScript(first.entry, NUDGE);
    const head = s.w.head();
    expect((await publishAddon(SCRIPT, { agreed: true }, s.f, s.clock.now)).unchanged).toBe(true);
    expect(s.w.head()).toBe(head);
    s.clock.now += 120_000;
    const better = `${NUDGE}print('done');\n`;
    const second = await publishAddon({ ...SCRIPT, text: better }, { agreed: true }, s.f, s.clock.now);
    expect(second.entry).toMatchObject({ key: first.entry.key, revision: 2, size: better.length });
    expect(s.w.commits.get(s.w.head())!.message).toMatch(/^Update script: Nudge the parts, revision 2\n/);
    await readCatalogue(s.f);
    expect(catalogue.value.list).toHaveLength(1);
    const e = catalogue.value.list[0]!;
    expect(installedOf(e)!.revision).toBeLessThan(e.revision);
    // The copy here is brought up to it in place, under the name it has here
    saveScript({ id, name: 'My nudge', code: NUDGE });
    expect(installScript(e, await fetchAddon(e, s.f))).toBe(id);
    expect(scriptById(id)).toMatchObject({ name: 'My nudge', code: better });
    expect(installedOf(e)!.revision).toBe(2);
  });

  it('another\'s name is not taken; what is not signed, agreed or as it should be is refused', async () => {
    const s = service();
    expect((await refusal(publishAddon(SCRIPT, { agreed: true }, s.f, s.clock.now))).message).toMatch(/Sign in to the world parts library first/);
    await s.signIn('ada@example.org');
    await publishAddon(SCRIPT, { agreed: true, author: 'Ada L.' }, s.f, s.clock.now);
    const bob = await s.signIn('bob@example.org');
    const head = s.w.head();
    const taken = await refusal(publishAddon({ ...SCRIPT, name: 'Nudge the Parts!', text: 'print("mine now");' }, { agreed: true }, s.f, s.clock.now));
    expect(taken.status).toBe(409);
    expect(taken.message).toBe('There is a script called Nudge the parts in the library already, published by Ada L.: give yours another name');
    expect((await refusal(publishAddon({ ...SCRIPT, name: 'Other' }, { agreed: false }, s.f, s.clock.now))).message).toMatch(/given to the public domain/);
    expect((await refusal(publishAddon({ ...SCRIPT, name: 'Other', text: 'x' }, { agreed: true }, s.f, s.clock.now))).problems).toEqual(['The script is empty']);
    // The service checks for itself, whatever the program sent
    const raw = async (body: object) => { const r = await s.f(`${BASE}/addon`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bob.token}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as { error: string; problems?: string[] } }; };
    const good = { kind: 'script', name: 'Other', summary: SCRIPT.summary, text: NUDGE, licence: LIBRARY_LICENCE };
    expect((await raw({ ...good, licence: 'MIT' })).status).toBe(400);
    expect((await raw({ ...good, kind: '../parts' })).status).toBe(400);
    expect((await raw({ ...good, text: 'print(1) \u2066 hidden' })).body.problems).toEqual([expect.stringMatching(/hide or reorder/)]);
    expect((await raw({ ...good, kind: 'theme', text: '{"konium":"colour-theme","colours":{"a":"<svg>"}}' })).status).toBe(400);
    expect((await raw({ ...good, text: 'x'.repeat(MAX_SCRIPT * 3) })).status).toBe(413);
    expect(s.w.head()).toBe(head);
    // (a name's own marks never reach the commit's message as a mention)
    expect((await raw({ ...good, name: 'Other @someone #12' })).status).toBe(200);
    expect(s.w.commits.get(s.w.head())!.message).not.toMatch(/[@#]\w/);
  });

  it('a day\'s publishing has its limit, and one that found the repository moved tries again on what is there', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    s.w.state.refuseMove = 1;
    const done = await publishAddon(SCRIPT, { agreed: true }, s.f, s.clock.now);
    expect(done.entry.revision).toBe(1);
    expect(s.w.calls.filter((c) => c.startsWith('PATCH'))).toHaveLength(2);
    for (let i = 1; i < 20; i++) await publishAddon({ ...SCRIPT, name: `Nudge number ${i}` }, { agreed: true }, s.f, s.clock.now);
    expect((await refusal(publishAddon({ ...SCRIPT, name: 'One more' }, { agreed: true }, s.f, s.clock.now))).status).toBe(429);
    expect((await addonList(s.f)).addons).toHaveLength(20);
  });

  it('a file that is not what the list says is not taken, and no path but an add-on\'s own is served', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const { entry } = await publishAddon(SCRIPT, { agreed: true }, s.f, s.clock.now);
    s.w.put('addons/script/nudge-the-parts/script.js', NUDGE.replace('+ 1', '- 1'));
    expect((await refusal(addonText(entry, '', s.f))).message).toMatch(/is not what its list says/);
    const get = async (p: string) => (await s.f(`${BASE}${p}`)).status;
    expect(await get('/addon/script/nudge-the-parts/other.js')).toBe(404);
    expect(await get('/addon/script/..%2f..%2fREADME/script.js')).toBe(400);
    expect(await get('/addon/part/nudge-the-parts/script.js')).toBe(400);
    expect(await get('/addon/script/not-there/script.js')).toBe(404);
    const r = await s.f(`${BASE}/addon/script/nudge-the-parts/script.js`);
    expect(r.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('with network activity off nothing is asked; an earlier service and an unreachable one are said in words', async () => {
    const s = service();
    Object.assign(settings, { offline: true });
    await readCatalogue(s.f);
    expect(catalogue.value.state).toBe('off');
    expect(s.calls).toEqual([]);
    Object.assign(settings, { offline: false });
    await readCatalogue((async () => new Response('{"error":"Not here"}', { status: 404, headers: { 'Content-Type': 'application/json' } })) as typeof fetch);
    expect(catalogue.value).toMatchObject({ state: 'error', error: 'The library on this service has no add-ons yet' });
    await readCatalogue((async () => { throw new Error('no'); }) as typeof fetch);
    expect(catalogue.value.error).toMatch(/can't be reached/);
    await readCatalogue(s.f);
    expect(catalogue.value).toMatchObject({ state: 'ready', list: [] });
  });
});

describe('colour themes (26.246)', () => {
  it('the colours in use kept as a theme, put back to Konium Designer\'s own, and applied again', () => {
    ownColours();
    expect(coloursInUse('x')).toEqual({ name: 'x', colours: {}, layers: {} });
    const key = themeKeys()[0]!;
    expect(themeKeys().length).toBeGreaterThan(5);
    updateSettings({ [key]: '#123456', layerColours: { 1: '#aa3322' } } as Partial<typeof settings>);
    const t = coloursInUse('Harbour');
    expect(t).toEqual({ name: 'Harbour', colours: { [key]: '#123456' }, layers: { 1: '#aa3322' } });
    const id = keepTheme(t);
    expect(themeInUse(keptThemes.value[0]!.theme)).toBe(true);
    ownColours();
    expect((settings as unknown as Record<string, unknown>)[key]).toBe((DEFAULTS as unknown as Record<string, unknown>)[key]);
    expect(settings.layerColours).toEqual({});
    expect(themeInUse(t)).toBe(false);
    applyTheme(t);
    expect(coloursInUse('Harbour')).toEqual(t);
    expect(keptThemes.value.map((k) => k.id)).toEqual([id]);
    expect(freeThemeName('harbour')).toBe('harbour 2');
    expect(themeFile({ ...t, name: 'A/B' }).name).toBe('A B.konium-theme.json');
    expect(JSON.parse(kept.get('konium.themes')!)).toHaveLength(1);
  });

  it('a theme published by one user is kept and applied by another; a colour this program has not is passed over', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const theme = { ...THEME, colours: { aColourOfALaterProgram: '#010203' } };
    const { entry } = await publishAddon({ kind: 'theme', name: 'Harbour', summary: 'Quiet blues and a rust top layer', text: themeText(theme) }, { agreed: true }, s.f, s.clock.now);
    expect(entry).toMatchObject({ kind: 'theme', key: 'harbour', revision: 1 });
    expect(entry.runsOn).toBeUndefined();
    signOut();
    await readCatalogue(s.f);
    const e = catalogue.value.list[0]!;
    ownColours();
    installTheme(e, await fetchAddon(e, s.f));
    expect(settings.layerColours).toEqual(THEME.layers);
    expect(Object.keys(settings)).not.toContain('aColourOfALaterProgram');
    expect(themeInUse(keptThemes.value[0]!.theme)).toBe(true);
    expect(installedOf(e)!.revision).toBe(1);
  });
});

describe('where it is found (26.246)', () => {
  it('Tools › Add-ons... is in every editor\'s Tools menu, after Calculators', () => {
    for (const scope of ['sch', 'schlib', 'pcb', 'pcblib']) {
      const tools = (MENUBAR[scope]!.find((m) => Array.isArray(m) && m[0] === '&Tools') as [string, unknown[]])[1].map((m) => (Array.isArray(m) ? m[1] : m));
      expect(tools.indexOf('tools.addons'), scope).toBe(tools.indexOf('tools.calculators') + 1);
    }
  });
});
