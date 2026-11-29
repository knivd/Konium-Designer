/**
 * 26.215, the starter library's release (R22). It is switched on. Its footprints are parts of the
 * parts library, published by Konium Designer: the service finds one in the repository as it finds
 * any part, hands it out, and takes what people say of it, so that it stands as any part does
 * (Unverified, Confirmed, Proven). Their numbers, which begin with KONIUM, are nobody else's to
 * publish under. The app's client is driven against the service's own code with GitHub and the
 * mail stood in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, pinOf } from '../cloudflare/library/src/handler';
import { LibraryStoreLogic } from '../cloudflare/library/src/store';
import { ENV, T0, b64, hex40, sqlite, world } from './helpers/libraryWorld';
import { FEATURES, STAGE, featureOn } from '../src/core/release';
import { examplePart } from '../src/model/partExample';
import { ENTRY_FILE, FOOTPRINT_FILE, LIBRARY_LICENCE, RECORD_FILE, RESERVED_NOTE, SYMBOL_FILE, MAX_FOOTPRINT, MAX_RECORD, MAX_SYMBOL, partFolder, recordProblems, reservedNumber, type LibraryEntry } from '../src/model/worldLibrary';
import { partChecks, partFootprint } from '../src/model/partPackage';
import { STARTER_BY, STARTER_PUBLISHER, sourceLink, starterParts, type StarterPart } from '../src/model/starter/published';
import { ALL_PACKAGES } from '../src/model/starter/catalogue';
import { STARTER_PACKAGES } from '../src/model/starter/packages';
import { JSON_HEAD, LibraryError, askSignIn, findInLibrary, libraryNote, mine, publishProblems, resetLibraryConfig, sayOfPart, sessionFor } from '../src/platform/libraryService';

const PARTS = starterParts('26.215', new Date(T0));
const part = (footprint: string): StarterPart => PARTS.find((p) => p.footprint === footprint)!;
/** A part's four files as the repository keeps them: the record and the note as text, the two libraries as they are. */
const files = (p: StarterPart) => ({ [RECORD_FILE]: `${JSON.stringify(p.part.record, null, 1)}\n`, [ENTRY_FILE]: `${JSON.stringify(p.entry, null, 1)}\n`, [SYMBOL_FILE]: p.part.schlib, [FOOTPRINT_FILE]: p.part.pcblib });

function service() {
  const w = world(), store = new LibraryStoreLogic(sqlite());
  const clock = { now: T0 };
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => handle(new Request(String(input), { ...init, headers: { 'CF-Connecting-IP': '203.0.113.7', ...((init?.headers ?? {}) as Record<string, string>) } }), ENV, store, w.fetchFn, clock.now)) as typeof fetch;
  const as = async (email: string) => {
    clock.now += 3_600_000;
    const { ticket } = await askSignIn(email, f);
    const link = /confirm\?id=([0-9a-f]{32})&code=([0-9a-f]{40})/.exec(w.mails.at(-1)!.text)!;
    await handle(new Request('https://konium.app/api/library/confirm', { method: 'POST', body: new URLSearchParams({ id: link[1]!, code: link[2]!, pin: await pinOf(ENV, link[1]!) }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '203.0.113.7' } }), ENV, store, w.fetchFn, clock.now);
    const s = await sessionFor(ticket, f, clock.now);
    if (s === 'pending') throw new Error('still pending');
    clock.now += 1000;
    return s.user.id;
  };
  /** A starter part put into the repository as a release puts it: its folder, its four files. */
  let n = 900000;
  const seed = (p: StarterPart) => {
    for (const [name, v] of Object.entries(files(p))) {
      if (typeof v === 'string') w.put(`${partFolder(p.key)}/${name}`, v);
      else { const sha = hex40(n++); w.blobs.set(sha, b64(v)); w.put(`${partFolder(p.key)}/${name}`, sha); }
    }
  };
  const noteInRepo = (p: StarterPart) => JSON.parse(w.filesAt(w.head())[`${partFolder(p.key)}/${ENTRY_FILE}`]!) as LibraryEntry;
  return { w, clock, f, as, seed, noteInRepo };
}

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  resetLibraryConfig();
});
afterEach(() => { vi.unstubAllGlobals(); });
const refusal = async (p: Promise<unknown>): Promise<LibraryError> => { try { await p; } catch (e) { return e as LibraryError; } throw new Error('it was not refused'); };

describe('the starter library is switched on (R22, 26.215)', () => {
  it('is of this release\'s stage', () => {
    expect(STAGE).toBeGreaterThanOrEqual(22);
    expect(FEATURES.starterLibrary.stage).toBe(22);
    expect(featureOn('starterLibrary')).toBe(true);
  });
});

describe('the starter footprints as the repository gets them (26.215)', () => {
  it('each is a part the library takes as it is: a sound record, a symbol and a footprint within its sizes, every pin on its pad', () => {
    expect(PARTS).toHaveLength(224);
    for (const p of PARTS) {
      const f = files(p);
      expect(recordProblems(JSON.parse(f[RECORD_FILE] as string)), p.number).toEqual([]);
      expect(partChecks(p.part).filter((c) => c.level === 'error'), p.number).toEqual([]);
      expect([(f[RECORD_FILE] as string).length <= MAX_RECORD, p.part.schlib.byteLength <= MAX_SYMBOL, p.part.pcblib.byteLength <= MAX_FOOTPRINT], p.number).toEqual([true, true, true]);
      expect(partFootprint(p.part)!.name, p.number).toBe(p.footprint);
      expect('library' in p.part.record, p.number).toBe(false);
    }
  });
  it('each names the sheet it was read from, and links it where the sheet is on the web', () => {
    const sources = [...STARTER_PACKAGES, ...ALL_PACKAGES].map((p) => p.source);
    expect(sources.every((s) => s.length > 10)).toBe(true);
    for (const p of PARTS) expect(p.part.record.datasheet.title.length, p.number).toBeGreaterThan(10);
    // (a standard is named and not linked: its text is its publisher's to sell; a test point is a pad of Konium Designer's own choosing)
    expect([...new Set(sources.filter((s) => !sourceLink(s)))].sort()).toEqual(['ISO 273 (clearance holes, medium series) and ISO 7089 (plain washers)', 'Konium Designer', 'SMEMA fiducial mark design guidelines']);
    for (const s of sources) if (sourceLink(s)) expect(sourceLink(s)).toMatch(/^https:\/\/[^\s<>"']+$/);
  });
});

describe('a starter footprint in the parts library (26.215)', () => {
  it('is found by its number from the repository, published by Konium Designer and unverified, and handed out whole', async () => {
    const s = service(), p = part('SOT-23');
    expect(await libraryNote(p.number, s.f)).toBeNull();
    s.seed(p);
    const noted = await libraryNote('konium sot-23', s.f);
    expect(noted!.entry).toEqual(p.entry);
    expect([noted!.entry.by, noted!.entry.name, noted!.entry.status, noted!.entry.licence]).toEqual([STARTER_BY, STARTER_PUBLISHER, 'unverified', LIBRARY_LICENCE]);
    const found = await findInLibrary(p.number, s.f);
    expect(found!.part.record.mpn).toBe('KONIUM-SOT-23');
    expect(partFootprint(found!.part)!.name).toBe('SOT-23');
    expect(found!.checks.filter((c) => c.level === 'error')).toEqual([]);
    expect(found!.part.record.library).toEqual(p.entry);
  });

  it('stands as any part does: two people who find it right confirm it, and a board built with it proves it', async () => {
    const s = service(), p = part('RESC1608X55N');
    s.seed(p);
    await s.as('ada@example.org');
    const one = await sayOfPart(p.entry, 'confirm', {}, s.f, s.clock.now);
    expect([one.entry.status, one.entry.checked?.length]).toEqual(['unverified', 1]);
    await s.as('ben@example.org');
    const two = await sayOfPart(p.entry, 'confirm', {}, s.f, s.clock.now);
    expect([two.entry.status, two.entry.checked?.length, two.entry.by, two.entry.revision]).toEqual(['confirmed', 2, STARTER_BY, 1]);
    const built = await sayOfPart(p.entry, 'built', {}, s.f, s.clock.now);
    expect(built.entry.status).toBe('proven');
    expect([s.noteInRepo(p).status, s.noteInRepo(p).name]).toEqual(['proven', STARTER_PUBLISHER]);
    expect((await libraryNote(p.number, s.f))!.entry.status).toBe('proven');
  });

  it('is nobody else\'s to publish: under its number, or under any number that begins with KONIUM', async () => {
    const s = service(), p = part('SOT-23');
    s.seed(p);
    expect([reservedNumber('KONIUM-SOT-23'), reservedNumber('konium sot23'), reservedNumber('Konium.X'), reservedNumber('KD-EX1833-SO8'), reservedNumber('LM358'), reservedNumber(7)]).toEqual([true, true, true, false, false, false]);
    // The program says so before anything is sent
    expect(publishProblems(p.part)).toEqual([RESERVED_NOTE]);
    const mine1 = ((x) => ({ ...x, record: { ...x.record, maker: 'Konium Test Parts', mpn: 'KONIUM-FAKE1' } }))(examplePart('26.215'));
    expect(publishProblems(mine1)).toContain(RESERVED_NOTE);
    expect(recordProblems(mine1.record)).toEqual([]);
    // ...and so does the service, to a client that does not ask the program
    await s.as('eve@example.org');
    for (const record of [mine1.record, { ...mine1.record, mpn: 'KONIUM-SOT-23' }]) {
      const no = await refusal(mine(s.f, '/publish', { method: 'POST', headers: JSON_HEAD, body: JSON.stringify({ record, licence: LIBRARY_LICENCE, symbol: 'x', footprint: 'x' }) }, s.clock.now));
      expect([no.status, no.problems]).toEqual([400, [RESERVED_NOTE]]);
    }
    expect(s.noteInRepo(p)).toEqual(p.entry);
  });
});
