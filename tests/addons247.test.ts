/**
 * 26.247 (R28): component libraries as add-ons, and an add-on taken out by whoever published it.
 * The program's client against the service's own code, with GitHub and the mail stood in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, pinOf } from '../cloudflare/library/src/handler';
import { LibraryStoreLogic } from '../cloudflare/library/src/store';
import { ENV, T0, sqlite, world } from './helpers/libraryWorld';
import { ADDON_INDEX, MAX_LIBRARY, gitBlobHex, libraryCalled, libraryFileProblems, readAddon, readAddonFiles, type AddonEntry } from '../src/model/addons';
import { LIBRARY_LICENCE } from '../src/model/worldLibrary';
import { addonFiles, addonList, addonProblems, publishAddon, withdrawAddon, type LibraryFile } from '../src/platform/addonService';
import { LibraryError, askSignIn, base64, resetLibraryConfig, sessionFor, signOut } from '../src/platform/libraryService';
import { catalogue, dropLibrary, fetchLibrary, forgetAddonsForTest, installLibrary, installScript, installedOf, newerThanHere, notePublished, readCatalogue, takeOut } from '../src/app/addons';
import { chosenFile, holdsWords, libraryChoices, lookInside } from '../src/app/addonLibraries';
import { installedLibs, installedPcbLibs } from '../src/app/dialogs/PlacePart';
import { deleteScript, userScripts } from '../src/scripting/store';
import { settings } from '../src/core/settings';
import { examplePart } from '../src/model/partExample';
import { SHELF_SCH } from '../src/model/partPackage';

const BASE = 'https://konium.app/api/library';

function service(ip = '203.0.113.7') {
  const w = world(), store = new LibraryStoreLogic(sqlite());
  const clock = { now: T0 };
  const lines: string[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    lines.push(`${init?.method ?? 'GET'} ${url.replace(BASE, '')}`);
    return handle(new Request(url, { ...init, headers: { 'CF-Connecting-IP': ip, ...(init?.headers as Record<string, string> | undefined) } }), ENV, store, w.fetchFn, clock.now);
  }) as typeof fetch;
  const signIn = async (email: string) => {
    const { ticket } = await askSignIn(email, f);
    const link = /confirm\?id=([0-9a-f]{32})&code=([0-9a-f]{40})/.exec(w.mails.at(-1)!.text)!;
    await handle(new Request(`${BASE}/confirm`, { method: 'POST', body: new URLSearchParams({ id: link[1]!, code: link[2]!, pin: await pinOf(ENV, link[1]!) }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }), ENV, store, w.fetchFn, clock.now);
    const s = await sessionFor(ticket, f, clock.now);
    if (s === 'pending') throw new Error('still pending');
    lines.length = 0;
    return s;
  };
  return { w, store, clock, lines, f, signIn, files: () => w.filesAt(w.head()) };
}

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  resetLibraryConfig(); forgetAddonsForTest();
  installedLibs.value = []; installedPcbLibs.value = [];
  for (const s of userScripts.value) deleteScript(s.id);
});
afterEach(() => { vi.unstubAllGlobals(); Object.assign(settings, { offline: false }); });

const refusal = async (p: Promise<unknown>): Promise<LibraryError> => { try { await p; } catch (e) { return e as LibraryError; } throw new Error('it was not refused'); };

const PART = examplePart('26.247');
const SYMBOLS: LibraryFile = { part: 'sch', called: 'Drivers.SchLib', bytes: PART.schlib, holds: 1 };
const FOOTPRINTS: LibraryFile = { part: 'pcb', called: 'Drivers.PcbLib', bytes: PART.pcblib, holds: 1 };
const LIB = { kind: 'library' as const, name: 'Motor drivers', summary: 'Gate drivers in SO packages, drawn from their sheets', files: [SYMBOLS, FOOTPRINTS] };

describe('a component library\'s form (26.247)', () => {
  it('git\'s own name for a file\'s content is what the program works out', async () => {
    // (the example of the Pro Git book: echo -n "what is up, doc?" | git hash-object --stdin)
    expect(await gitBlobHex(new TextEncoder().encode('what is up, doc?'))).toBe('bd9dbf5aae1a3862dd1526723246b20206e5fc37');
  });

  it('its files\' names are names and no paths, and what an entry says of them is checked', () => {
    expect(libraryCalled('sch', 'C:\\parts\\..\\Drivers.lib')).toBe('C parts .. Drivers.SchLib');
    expect(libraryCalled('pcb', ' ../../etc/Drivers.PcbLib\n')).toBe('etc Drivers.PcbLib');
    expect(libraryCalled('pcb', '...')).toBe('');
    const f = { part: 'sch', called: 'Drivers.SchLib', size: 4096, git: 'a'.repeat(40), holds: 3 };
    expect(readAddonFiles([{ ...f, part: 'pcb' }, f])!.map((x) => [x.part, x.called])).toEqual([['sch', 'Drivers.SchLib'], ['pcb', 'Drivers.PcbLib']]);
    for (const bad of [[], [f, f], [f, f, f], [{ ...f, part: 'step' }], [{ ...f, size: MAX_LIBRARY + 1 }], [{ ...f, git: 'x' }], [{ ...f, holds: -1 }], [null], 'no']) expect(readAddonFiles(bad), JSON.stringify(bad)).toBeNull();
    const e = { kind: 'library', key: 'drivers', name: 'Drivers', summary: 'Gate drivers', by: 'k-0123abcd', author: '', published: '2026-12-22T12:00:00.000Z', revision: 1, licence: LIBRARY_LICENCE, app: '', size: 7, sha256: 'whatever', files: [f] };
    expect(readAddon(e)).toMatchObject({ size: 4096, sha256: '', files: [f] });
    expect(readAddon({ ...e, files: undefined })).toBeNull();
    expect(readAddon({ ...e, kind: 'script' })).toBeNull();
  });

  it('what is no library, is too large, or is empty is said before anything is sent', () => {
    expect(libraryFileProblems('sch', new Uint8Array(4096))).toEqual(['The symbol library is not a .SchLib file']);
    const big = new Uint8Array(MAX_LIBRARY + 1); big.set(PART.pcblib.subarray(0, 8));
    expect(libraryFileProblems('pcb', big)).toEqual([expect.stringMatching(/too large for the library \(4 MB at most\)/)]);
    expect(addonProblems(LIB)).toEqual([]);
    expect(addonProblems({ ...LIB, files: [] })).toEqual(['Choose a symbol library, a footprint library, or both']);
    expect(addonProblems({ ...LIB, files: [{ ...SYMBOLS, holds: 0 }] })).toEqual(['Drivers.SchLib is empty']);
  });

  it('the libraries that can be published are the installed ones, less the parts shelf and the starter library', () => {
    installedLibs.value = [{ name: SHELF_SCH, bytes: PART.schlib }, { name: 'Drivers.SchLib', bytes: PART.schlib }, { name: 'Text.SchLib', bytes: new TextEncoder().encode('|HEADER=…') }];
    expect(libraryChoices('sch').map((c) => [c.name, c.from])).toEqual([['Drivers.SchLib', 'installed']]);
    expect(chosenFile(libraryChoices('sch')[0]!)).toEqual(SYMBOLS);
    expect(libraryChoices('pcb')).toEqual([]);
    expect(holdsWords(12, 1)).toBe('12 symbols and 1 footprint');
    expect(() => lookInside([{ ...SYMBOLS, bytes: PART.schlib.slice(0, 600) }])).toThrow(/Drivers\.SchLib could not be read as a library/);
  });
});

describe('a component library published by one user and used by another (26.247)', () => {
  it('goes to the repository as its two files, comes back byte for byte, and is among the installed libraries', async () => {
    const s = service();
    const ada = await s.signIn('ada@example.org');
    const done = await publishAddon(LIB, { agreed: true, author: 'Ada L.', app: '26.247' }, s.f, s.clock.now);
    expect(s.lines).toEqual(['POST /blob?kind=schlib', 'POST /blob?kind=pcblib', 'POST /addon']);
    expect(done.entry).toEqual({
      kind: 'library', key: 'motor-drivers', name: LIB.name, summary: LIB.summary, by: ada.user.id, author: 'Ada L.', published: new Date(T0).toISOString(), revision: 1, licence: LIBRARY_LICENCE, app: '26.247',
      size: PART.schlib.byteLength + PART.pcblib.byteLength, sha256: '',
      files: [{ part: 'sch', called: 'Drivers.SchLib', size: PART.schlib.byteLength, git: await gitBlobHex(PART.schlib), holds: 1 }, { part: 'pcb', called: 'Drivers.PcbLib', size: PART.pcblib.byteLength, git: await gitBlobHex(PART.pcblib), holds: 1 }],
    });
    expect(Object.keys(s.files()).sort()).toEqual([ADDON_INDEX, 'addons/library/motor-drivers/addon.json', 'addons/library/motor-drivers/library.PcbLib', 'addons/library/motor-drivers/library.SchLib']);
    signOut(); s.lines.length = 0;

    installedLibs.value = [{ name: 'drivers.SchLib', bytes: new Uint8Array([1]) }];   // (one of that name already: another library, left as it is)
    await readCatalogue(s.f);
    const e = catalogue.value.list[0]!;
    const files = await fetchLibrary(e, s.f);
    expect(files.map((x) => x.bytes)).toEqual([PART.schlib, PART.pcblib]);
    await fetchLibrary(e, s.f);
    expect(s.lines).toHaveLength(3);
    const inside = lookInside(files);
    expect([inside.symbols.length, inside.footprints.length]).toEqual([1, 1]);
    expect(installLibrary(e, files)).toEqual(['Drivers 2.SchLib', 'Drivers.PcbLib']);
    expect(installedLibs.value.map((x) => x.name)).toEqual(['drivers.SchLib', 'Drivers 2.SchLib']);
    expect(installedPcbLibs.value.map((x) => x.name)).toEqual(['Drivers.PcbLib']);
    expect(installedOf(e)!.revision).toBe(1);
    // Removed among the installed libraries, it is no longer installed; dropped here, its files go and no other's
    dropLibrary(installedOf(e)!);
    expect(installedOf(e)).toBeUndefined();
    expect(installedLibs.value.map((x) => x.name)).toEqual(['drivers.SchLib']);
  });

  it('a new revision without its footprints takes that file out of the repository, and replaces the installed files', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const first = (await publishAddon(LIB, { agreed: true }, s.f, s.clock.now)).entry;
    installLibrary(first, LIB.files);
    expect(newerThanHere(first)).toBe(false);
    s.clock.now += 60_000;
    const second = (await publishAddon({ ...LIB, files: [SYMBOLS] }, { agreed: true }, s.f, s.clock.now)).entry;
    expect(second.revision).toBe(2);
    expect(Object.keys(s.files()).filter((p) => p.startsWith('addons/library')).sort()).toEqual(['addons/library/motor-drivers/addon.json', 'addons/library/motor-drivers/library.SchLib']);
    expect(newerThanHere(second)).toBe(true);
    installLibrary(second, await addonFiles(second, s.w.head(), s.f));
    expect([installedLibs.value.map((x) => x.name), installedPcbLibs.value.map((x) => x.name)]).toEqual([['Drivers.SchLib'], []]);
    expect(newerThanHere(second)).toBe(false);
    // The same again changes nothing
    const head = s.w.head();
    expect((await publishAddon({ ...LIB, files: [SYMBOLS] }, { agreed: true }, s.f, s.clock.now)).unchanged).toBe(true);
    expect(s.w.head()).toBe(head);
  });

  it('a pass is for its sender, its kind and its length; what is no library is not taken; a file changed since is refused', async () => {
    const s = service();
    const ada = await s.signIn('ada@example.org');
    const post = async (path: string, body: string, token: string) => { const r = await s.f(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body }); return { status: r.status, body: await r.json() as { error?: string; sha: string; pass: string } }; };
    const wrap = (b: string) => `{"content":"${b}","encoding":"base64"}`;
    expect((await post('/blob?kind=schlib', wrap(btoa('not a library at all')), ada.token)).body.error).toBe('That is not a symbol library');
    expect((await post('/blob?kind=pcblib', wrap(`0M8R4KGxGuE${'A'.repeat(Math.ceil(MAX_LIBRARY / 3) * 4 + 64)}`), ada.token)).status).toBe(413);
    expect((await post('/blob?kind=toString', wrap('0M8R4KGxGuE'), ada.token)).status).toBe(400);
    const sent = await post('/blob?kind=schlib', wrap(base64(PART.schlib)), ada.token);
    const ask = (file: object, token = ada.token) => post('/addon', JSON.stringify({ kind: 'library', name: 'Drivers', summary: LIB.summary, licence: LIBRARY_LICENCE, files: [{ part: 'sch', called: 'Drivers.SchLib', size: PART.schlib.byteLength, holds: 1, sha: sent.body.sha, pass: sent.body.pass, ...file }] }), token);
    const bob = await s.signIn('bob@example.org');
    expect((await ask({}, bob.token)).body.error).toMatch(/must be sent again/);
    expect((await ask({ size: PART.schlib.byteLength + 512 })).body.error).toMatch(/must be sent again/);
    expect((await ask({ part: 'pcb' })).body.error).toMatch(/must be sent again/);
    expect((await ask({ sha: 'b'.repeat(40) })).body.error).toMatch(/must be sent again/);
    expect((await ask({})).status).toBe(200);
    const e = (await addonList(s.f)).addons[0]!;
    s.w.put('addons/library/drivers/library.SchLib', 'something else');
    expect((await refusal(addonFiles(e, '', s.f))).message).toMatch(/is not what its list says/);
  });
});

describe('an add-on taken out by its publisher (26.247)', () => {
  it('its folder and its entry go in one commit; nobody else can take it out; copies here stay', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const lib = (await publishAddon(LIB, { agreed: true }, s.f, s.clock.now)).entry;
    const script = (await publishAddon({ kind: 'script', name: 'Count the vias', summary: 'Says how many vias there are', text: 'print(board.vias.length);\n' }, { agreed: true }, s.f, s.clock.now)).entry;
    installLibrary(lib, LIB.files);
    await s.signIn('bob@example.org');
    const no = await refusal(withdrawAddon(lib, s.f, s.clock.now));
    expect([no.status, no.message]).toEqual([403, `Motor drivers was published by ${lib.by}: only they can take it out`]);
    const ada = await s.signIn('ada@example.org');
    expect(ada.user.id).toBe(lib.by);
    await readCatalogue(s.f);
    await takeOut(lib, s.f, s.clock.now);
    expect(catalogue.value.list.map((e) => e.key)).toEqual([script.key]);
    expect((await addonList(s.f)).addons.map((e) => e.key)).toEqual([script.key]);
    expect(Object.keys(s.files()).sort()).toEqual([ADDON_INDEX, 'addons/script/count-the-vias/addon.json', 'addons/script/count-the-vias/script.js']);
    expect(s.w.commits.get(s.w.head())!.message).toBe(`Take out component library: Motor drivers\n\nTaken out by ${lib.by}, who published it.\n`);
    expect(installedLibs.value.map((x) => x.name)).toEqual(['Drivers.SchLib']);
    expect((await refusal(withdrawAddon(lib, s.f, s.clock.now))).status).toBe(404);
  });

  it('a name taken up by somebody else afterwards is another add-on: it is not offered as an update of the copy here', async () => {
    const s = service();
    await s.signIn('ada@example.org');
    const mine = { kind: 'script' as const, name: 'Nudge', summary: 'Moves the parts a little', text: 'for (const c of board.components) c.moveTo(c.x + 1, c.y);\n' };
    const first = (await publishAddon(mine, { agreed: true }, s.f, s.clock.now)).entry;
    installScript(first, mine.text);
    await withdrawAddon(first, s.f, s.clock.now);
    s.clock.now += 86_400_000;
    await s.signIn('bob@example.org');
    const other = (await publishAddon({ ...mine, text: 'for (const v of board.vias) v.remove();\n' }, { agreed: true }, s.f, s.clock.now)).entry;
    expect(other).toMatchObject({ key: first.key, revision: 1 });
    expect(other.by).not.toBe(first.by);
    expect(newerThanHere(other)).toBe(false);
    expect(installedOf(other)).toBeUndefined();
    expect(installedOf(first)).toBeDefined();
    // Published again by its own author, it is offered, though its count of revisions began again
    const again: AddonEntry = { ...first, published: new Date(T0 + 1000).toISOString(), revision: 1 };
    expect(newerThanHere(again)).toBe(true);
    notePublished(again, installedOf(first)!.id);
    expect(newerThanHere(again)).toBe(false);
  });
});
