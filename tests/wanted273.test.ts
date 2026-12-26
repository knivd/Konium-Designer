/**
 * 26.273 (R34): the parts people look for and don't find. The library's service counts them by
 * their numbers, keeps nothing that says who asked, and names in public only what several people
 * asked for; a part published is asked for no longer.
 */
import { describe, expect, it } from 'vitest';
import { handle, type LibraryEnv } from '../cloudflare/library/src/handler';
import { ASKER_BOXES, LibraryStoreLogic, WANTED_DAYS, WANTED_MOST } from '../cloudflare/library/src/store';
import { ENV, T0, sqlite, world } from './helpers/libraryWorld';

const DAY = 86_400_000;
function service(more: Partial<LibraryEnv> = {}) {
  const w = world(), db = sqlite(), store = new LibraryStoreLogic(db), env = { ...ENV, ...more };
  const get = (path: string, ip = '192.0.2.1', now = T0) => handle(new Request(`https://konium.app${path}`, { headers: { 'CF-Connecting-IP': ip } }), env, store, w.fetchFn as typeof fetch, now);
  return { store, db, get, look: async (key: string, ip: string, now = T0) => (await get(`/api/library/part/${key}`, ip, now)).json() as Promise<{ found: boolean }>, wanted: async (now = T0) => ((await (await get('/api/library/wanted', '203.0.113.9', now)).json()) as { wanted: { key: string; times: number }[] }).wanted };
}

describe('parts that are wanted (26.273)', () => {
  it('counts a number that is not here once a day for each asker, and names it when several have asked', async () => {
    const s = service();
    for (let k = 0; k < 5; k++) expect((await s.look('LM317T', '192.0.2.1')).found).toBe(false);
    expect(s.store.wanted(1, 10)).toMatchObject([{ key: 'LM317T', times: 1, askers: 1 }]);
    await s.look('LM317T', '192.0.2.1', T0 + DAY);
    expect(s.store.wanted(1, 10)).toMatchObject([{ times: 2, askers: 1 }]);
    // (one place asking on many days is one place still: its own part's number stays its own)
    expect(await s.wanted()).toEqual([]);
    for (let k = 2; k < 14; k++) await s.look('LM317T', `198.51.100.${k}`);
    const list = await s.wanted();
    expect(list).toEqual([{ key: 'LM317T', times: 14 }]);
  });
  it('keeps nothing that says who asked', async () => {
    const s = service(); await s.look('OURBOARD77', '192.0.2.44');
    const row = s.db.exec('SELECT * FROM wanted').toArray()[0]!;
    expect(Object.keys(row).sort()).toEqual(['boxes', 'first', 'key', 'last', 'times']);
    expect(String(row.boxes)).toMatch(new RegExp(`^[01]{${ASKER_BOXES}}$`));
    expect(JSON.stringify(row)).not.toContain('192.0.2');
  });
  it('lists it on the page of the parts, as text, with the way to make it; and not the program\'s own numbers', async () => {
    const s = service();
    for (let k = 1; k < 14; k++) { await s.look('TPS7A4700', `198.51.100.${k}`); await s.look('KONIUMSOICX', `198.51.100.${k}`); }
    const html = await (await s.get('/parts')).text();
    expect(html).toContain('Asked for, and not here yet'); expect(html).toContain('/app/?part=TPS7A4700'); expect(html).toContain('13 times'); expect(html).not.toContain('KONIUMSOICX');
    expect(await (await service().get('/parts')).text()).not.toContain('Asked for');
  });
  it('forgets it when the part is published, and when nobody has asked for half a year', () => {
    const s = new LibraryStoreLogic(sqlite()), day = (n: number) => new Date(T0 + n * DAY).toISOString().slice(0, 10);
    s.want('AAA1', 0, day(0)); s.want('BBB2', 1, day(0)); s.want('CCC3', 2, day(100));
    s.keepPart({ key: 'AAA1', mpn: 'AAA-1', status: 'unverified', by: 'k-1', name: '', published: '', revision: 1, licence: 'CC0-1.0', app: '', commit: '', uid: '' });
    expect(s.wanted(1, 10).map((w) => w.key).sort()).toEqual(['BBB2', 'CCC3']);
    s.prune('2000', T0 + (WANTED_DAYS + 1) * DAY);
    expect(s.wanted(1, 10).map((w) => w.key)).toEqual(['CCC3']);
  });
  it('keeps so many and no more: those asked for least, longest ago, make room', () => {
    const db = sqlite(), s = new LibraryStoreLogic(db);
    db.exec(`WITH RECURSIVE n(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < ${WANTED_MOST - 1}) INSERT INTO wanted SELECT 'K' || k, 1, '1', '2026-01-01', '2026-01-02' FROM n`);
    s.want('OLD1', 3, '2026-01-01'); s.want('NEW1', 3, '2026-02-01'); s.want('NEW2', 3, '2026-02-01');
    expect(Number(db.exec('SELECT COUNT(*) AS n FROM wanted').toArray()[0]!.n)).toBe(WANTED_MOST);
    expect(db.exec(`SELECT key FROM wanted WHERE key IN ('OLD1','NEW1','NEW2') ORDER BY key`).toArray().map((r) => r.key)).toEqual(['NEW1', 'NEW2']);
  });
  it('answers an address that begins with /parts whatever its query, and says of any other that it is no page', async () => {
    const s = service();
    expect((await s.get('/parts?from=mail')).status).toBe(200);
    const none = await s.get('/partsbin');
    expect(none.status).toBe(404); expect(await none.text()).toContain('No such page');
  });
});
