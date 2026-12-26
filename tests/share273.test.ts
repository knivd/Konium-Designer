/**
 * R34: a design shared for review by a link. The service (cloudflare/vcs/src/share.ts) keeps it
 * sealed and can read none of it; only its owner replaces, extends or stops it; it is gone when its
 * time is up; what strangers can fill is limited. The link's key, the sealed package and the
 * comments' list are checked as what comes from outside.
 */
import { describe, expect, it } from 'vitest';
import { shareWorld } from './helpers/shareWorld';
import { newOwnerSecret, newShareKey, readShareKey, shareCrypto, shareLink } from '../src/share/link';
import { packDesign, unpackDesign } from '../src/share/pack';
import { comments, entryBytes, newId, pinAt, readEntry, reviewText, type Entry, type Writer } from '../src/share/review';
import { extendShare, fetchNotes, fetchShare, sendNote, sendShare, shareInfo, stopShare } from '../src/platform/shareService';
import { zip } from '../src/formats/zip';
import toml from '../cloudflare/vcs/wrangler.toml?raw';

const DAY = 86_400_000, te = (s: string) => new TextEncoder().encode(s), td = (b: Uint8Array) => new TextDecoder().decode(b);
const design = te('A design with SECRETNET in it'.repeat(20));

describe('the link (R34)', () => {
  it('carries its key after the #, which no request sends; read back from the link, or typed by hand', () => {
    const k = newShareKey(), l = shareLink(k);
    expect(k).toMatch(/^[0-9A-HJKMNP-TV-Z]{32}$/); expect(l).toBe(`https://konium.app/app/#share=${k}`); expect(new URL(l).search + new URL(l).pathname).not.toContain(k);
    expect(readShareKey(l)).toBe(k); expect(readShareKey(k.toLowerCase().match(/.{4}/g)!.join('-'))).toBe(k); expect(readShareKey(`https://konium.app/app/?debug#x=1&share=${k}`)).toBe(k);
    for (const no of ['', 'https://konium.app/app/', '#share=', '#share=short', `${k}7`, k.slice(1), `#share=${'!'.repeat(32)}`]) expect(readShareKey(no), no).toBeNull();
  });
  it('gives the service a token the key can\'t be had from, and seals so that nothing passes for something else', async () => {
    const a = await shareCrypto(newShareKey()), b = await shareCrypto(newShareKey());
    expect(a.token).not.toBe(b.token);
    const s = await a.seal('design', design); expect(td(s)).not.toContain('SECRETNET'); expect(await a.open('design', s)).toEqual(design);
    await expect(a.open('note', s)).rejects.toThrow(/can't be opened/); await expect(b.open('design', s)).rejects.toThrow(/can't be opened/);
    s[40]! ^= 1; await expect(a.open('design', s)).rejects.toThrow(/damaged/);
  });
});

describe('the service (R34)', () => {
  it('keeps a design sealed and gives it to whoever has the link; the key, the names and the content never reach it', async () => {
    const w = shareWorld(), k = newShareKey(), o = newOwnerSecret(), i = await sendShare(k, o, design, 30, w.f);
    expect(i).toMatchObject({ version: 1, notes: 0, until: w.clock.now + 30 * DAY });
    expect((await fetchShare(k, w.at('198.51.100.1'))).design).toEqual(design);
    const all = w.asked.map((a) => `${a.url} ${JSON.stringify(a.headers)} ${td(a.body)}`).join('\n') + [...w.blobs].map(([n, b]) => n + td(b)).join('');
    expect(all).not.toContain(k); expect(all).not.toContain('SECRETNET');
    expect([...w.blobs.keys()][0]).toMatch(/^s\/[0-9a-f]{32}\/design$/);
    // (the owner's secret and the token are not kept as they are)
    const rows = JSON.stringify([...w.made.values()].map((m) => m.db.exec('SELECT * FROM share').toArray())); expect(rows).not.toContain(o); expect(rows).not.toContain((await shareCrypto(k)).token);
    await expect(fetchShare(newShareKey(), w.f)).rejects.toMatchObject({ gone: true });
  });
  it('is replaced, kept longer and stopped by its owner alone', async () => {
    const w = shareWorld(), k = newShareKey(), o = newOwnerSecret(), other = newOwnerSecret(); await sendShare(k, o, design, 7, w.f);
    await expect(sendShare(k, other, te('another design altogether'), 7, w.f)).rejects.toThrow(/Only whoever shared it/); await expect(extendShare(k, other, 90, w.f)).rejects.toThrow(/Only whoever/); await expect(stopShare(k, other, w.f)).rejects.toThrow(/Only whoever/);
    expect((await fetchShare(k, w.f)).design).toEqual(design);
    const next = te('the second version of it, a little longer than nothing'); expect(await sendShare(k, o, next, 7, w.f)).toMatchObject({ version: 2, until: w.clock.now + 7 * DAY });
    expect(await fetchShare(k, w.f)).toEqual({ design: next, version: 2 });
    expect((await extendShare(k, o, 90, w.f)).until).toBe(w.clock.now + 90 * DAY);
    await stopShare(k, o, w.f);
    expect(w.blobs.size).toBe(0); expect(w.ledger.total()).toBe(0); await expect(shareInfo(k, w.f)).rejects.toMatchObject({ gone: true }); await expect(fetchNotes(k, 0, w.f)).rejects.toMatchObject({ gone: true });
  });
  it('is not there when its time is up, and asking for one that is not there leaves nothing behind', async () => {
    const w = shareWorld(), k = newShareKey(), o = newOwnerSecret(); await sendShare(k, o, design, 7, w.f); await sendNote(k, te('a comment'), w.f);
    w.clock.now += 7 * DAY + 1; await expect(fetchShare(k, w.f)).rejects.toMatchObject({ gone: true });
    // (the same link used again before it was cleared starts anew, without the old comments)
    expect(await sendShare(k, newOwnerSecret(), design, 7, w.f)).toMatchObject({ version: 1, notes: 0 });
    await expect(shareInfo(newShareKey(), w.f)).rejects.toThrow(/run out/);
    expect([...w.made.values()].at(-1)!.db.exec(`SELECT name FROM sqlite_master`).toArray()).toEqual([]);
  });
  it('takes comments in the order they come, sealed, and gives those after the one last seen', async () => {
    const w = shareWorld(), k = newShareKey(); await sendShare(k, newOwnerSecret(), design, 30, w.f);
    for (let n = 1; n <= 3; n++) expect((await sendNote(k, te(`comment SECRET ${n}`), w.at(`198.51.100.${n}`))).n).toBe(n);
    const all = await fetchNotes(k, 0, w.f); expect(all.list.map((x) => td(x.data!))).toEqual(['comment SECRET 1', 'comment SECRET 2', 'comment SECRET 3']); expect(all.info.notes).toBe(3);
    expect((await fetchNotes(k, 2, w.f)).list.map((x) => x.n)).toEqual([3]); expect((await fetchNotes(k, 3, w.f)).list).toEqual([]);
    expect(JSON.stringify([...w.made.values()].map((m) => m.db.exec('SELECT * FROM notes').toArray()))).not.toContain('SECRET');
    // One put there by somebody without the key opens to nothing, and stops nothing
    const { token } = await shareCrypto(k); await w.f('https://konium.app/api/share/notes', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: new Uint8Array(60) as Uint8Array<ArrayBuffer> });
    await sendNote(k, te('after it'), w.f); expect((await fetchNotes(k, 3, w.f)).list.map((x) => (x.data ? td(x.data) : null))).toEqual([null, 'after it']);
  });
  it('gives a long list in pieces, all of it', async () => {
    const w = shareWorld({ NOTES_PER_USER: '1000' }), k = newShareKey(); await sendShare(k, newOwnerSecret(), design, 30, w.f);
    for (let n = 1; n <= 230; n++) await sendNote(k, te(`c${n}`), w.f);
    w.asked.length = 0; expect((await fetchNotes(k, 0, w.f)).list.map((x) => td(x.data!)).slice(-1)).toEqual(['c230']); expect(w.asked).toHaveLength(2);
  });
  it('holds to its limits: size, new ones a day, room for all, comments, opens a day', async () => {
    const big = shareWorld({ MAX_SHARE_MB: '1' }), k = newShareKey();
    await expect(sendShare(k, newOwnerSecret(), new Uint8Array(1_100_000), 30, big.f)).rejects.toThrow(/1 MB at most/); expect(big.blobs.size).toBe(0);
    await expect(sendShare(k, newOwnerSecret(), new Uint8Array(27_000_000), 30, big.f)).rejects.toThrow(/leave out documents/);
    const few = shareWorld({ SHARES_PER_USER: '2' }); for (let n = 0; n < 2; n++) await sendShare(newShareKey(), newOwnerSecret(), design, 30, few.f);
    await expect(sendShare(newShareKey(), newOwnerSecret(), design, 30, few.f)).rejects.toThrow(/today's 2 designs/); await sendShare(newShareKey(), newOwnerSecret(), design, 30, few.at('198.51.100.9'));
    const full = shareWorld({ MAX_SHARES_GB: '0.0005' }); await expect(sendShare(newShareKey(), newOwnerSecret(), new Uint8Array(700_000), 30, full.f)).rejects.toThrow(/store is full/); expect([full.blobs.size, full.ledger.total()]).toEqual([0, 0]);
    const notes = shareWorld({ NOTES_PER_SHARE: '2' }), kn = newShareKey(); await sendShare(kn, newOwnerSecret(), design, 30, notes.f); await sendNote(kn, te('one of them'), notes.f); await sendNote(kn, te('two of them'), notes.f);
    await expect(sendNote(kn, te('three of them'), notes.f)).rejects.toThrow(/its 2 comments/); await expect(sendNote(kn, new Uint8Array(13_000), notes.f)).rejects.toThrow(/Too long/);
    const often = shareWorld({ OPENS_PER_DAY: '2' }), ko = newShareKey(); await sendShare(ko, newOwnerSecret(), design, 30, often.f); await fetchShare(ko, often.f); await fetchShare(ko, often.at('198.51.100.4'));
    await expect(fetchShare(ko, often.at('198.51.100.5'))).rejects.toThrow(/opened 2 times today/);
  });
  it('shared designs together stay below the room teams have, and take none of a team\'s own count', async () => {
    const w = shareWorld({ MAX_SHARES_GB: '1' }); await sendShare(newShareKey(), newOwnerSecret(), design, 30, w.f);
    const team = 'a'.repeat(32); w.ledger.enter(team, 0, 1); expect(w.ledger.reserve(team, 1000, 2000, 1e12, 2).ok).toBe(true); expect(w.ledger.team(team)).toBe(1000);
  });
  it('refuses what is not a request of the program\'s, and says it is not set up when it is not', async () => {
    const w = shareWorld(), t = 'a'.repeat(64), ask = (path: string, init: RequestInit) => w.f(`https://konium.app/api/share${path}`, init);
    expect((await ask('', {})).status).toBe(401); expect((await ask('/design', { headers: { Authorization: `Bearer ${t}`, 'Sec-Fetch-Dest': 'document' } })).status).toBe(403);
    expect((await ask('/elsewhere', { headers: { Authorization: `Bearer ${t}` } })).status).toBe(404); expect((await ask('/design', { method: 'PUT', headers: { Authorization: `Bearer ${t}` }, body: 'x'.repeat(40) })).status).toBe(400);
    expect((await ask('/design', { method: 'PUT', headers: { Authorization: `Bearer ${t}`, 'X-Share-Owner': t, 'X-Share-Days': '365' }, body: 'x'.repeat(40) })).status).toBe(400);
    const pre = await ask('/design', { method: 'OPTIONS' }); expect(pre.status).toBe(204); expect(pre.headers.get('Access-Control-Allow-Methods')).toContain('DELETE'); expect(pre.headers.get('Access-Control-Allow-Headers')).toContain('X-Share-Owner');
    const none = shareWorld({ SALT: '' }); await expect(shareInfo(newShareKey(), none.f)).rejects.toThrow(/isn't set up/);
  });
  it('one that must not stand is stopped with the service\'s own key, where one is set', async () => {
    const admin = 'k'.repeat(40), w = shareWorld({ SHARE_ADMIN: admin }), k = newShareKey(); await sendShare(k, newOwnerSecret(), design, 30, w.f); await stopShare(k, admin, w.f); expect(w.blobs.size).toBe(0);
    const no = shareWorld(), kn = newShareKey(); await sendShare(kn, newOwnerSecret(), design, 30, no.f); await expect(stopShare(kn, '', no.f)).rejects.toThrow(/Only whoever/);
  });
  it('the Worker is set up for it: its route, its object, its limits', () => {
    expect(toml).toContain('pattern = "konium.app/api/share*"'); expect(toml).toMatch(/tag = "v2"\nnew_sqlite_classes = \["Share"\]/); expect(toml).toMatch(/^MAX_SHARE_MB = "25"$/m);
  });
});

describe('the package (R34)', () => {
  const note = { project: 'X.PrjPcb', by: 'Ada', note: 'Look at the supply, please', app: '26.274', made: 5 };
  it('goes and comes back whole', async () => {
    const files = [{ name: 'X.PrjPcb', bytes: te('[Design]') }, { name: 'X.PcbDoc', bytes: new Uint8Array(100_000).fill(7) }], b = await packDesign(files, note);
    expect(b.length).toBeLessThan(2000); expect(unpackDesign(b)).toEqual({ files, note });
  });
  it('takes names as names only and leaves out what it can\'t open; a bomb is refused before it is unpacked', () => {
    const z = zip([{ name: '..\\..\\Windows\\a.SchDoc', bytes: te('a') }, { name: '/etc/b.PcbDoc', bytes: te('b') }, { name: 'x/A.schdoc', bytes: te('again') }, { name: '..', bytes: te('c') }, { name: 'konium-share.json', bytes: te('{"by":"\u202eevil","note":7}') }]);
    const u = unpackDesign(z); expect(u.files.map((f) => f.name)).toEqual(['a.SchDoc', 'b.PcbDoc']); expect(u.note).toMatchObject({ by: 'evil', note: '', project: '', made: 0 });
    const dv = new DataView(z.buffer.slice(0)), big = new Uint8Array(dv.buffer), at = dv.getUint32(big.length - 6, true); dv.setUint32(at + 24, 0x7fffffff, true);
    expect(() => unpackDesign(big)).toThrow(/more than can be opened/); expect(() => unpackDesign(te('not a zip at all, in any way'))).toThrow(/damaged/); expect(() => unpackDesign(zip([]))).toThrow(/no documents/);
  });
});

describe('the comments (R34)', () => {
  const ada: Writer = { who: '0123456789abcdef', name: 'Ada' }, bo: Writer = { who: 'fedcba9876543210', name: 'Bo' };
  const at = { doc: 'X.PcbDoc', x: 1000, y: 2000 }, list = (...e: Entry[]) => comments(e.map((entry, i) => ({ entry, at: i + 1 })));
  it('stand as the entries leave them: answers, resolved and open again, one\'s own taken back', () => {
    const [a, b, c, r] = [newId(), newId(), newId(), newId()] as [string, string, string, string];
    const e: Entry[] = [{ t: 'new', id: a, by: ada, text: 'Too thin', at: { ...at, part: 'U1', dx: 5, dy: 6 }, ver: 1 }, { t: 'new', id: b, by: bo, text: 'And this', at: null, ver: 1 }, { t: 'answer', id: r, to: a, by: bo, text: 'Yes' }, { t: 'done', to: a, by: bo }];
    const l = list(...e); expect(l.map((x) => [x.no, x.text, x.answers.length, x.done?.by.name])).toEqual([[1, 'Too thin', 1, 'Bo'], [2, 'And this', 0, undefined]]);
    expect(list(...e, { t: 'open', to: a, by: ada })[0]!.done).toBeNull();
    // another's can't be taken back; one's own can, and the numbers of the rest stay
    expect(list(...e, { t: 'gone', to: a, by: bo })).toHaveLength(2); expect(list(...e, { t: 'gone', to: a, by: ada }, { t: 'new', id: c, by: ada, text: 'New', at, ver: 2 }).map((x) => x.no)).toEqual([2, 3]);
    expect(list(...e, { t: 'gone', to: r, by: bo })[0]!.answers).toEqual([]); expect(list({ t: 'answer', id: r, to: a, by: bo, text: 'to nothing' })).toEqual([]);
    expect(list(e[0]!, { ...e[0]!, text: 'the same number again' } as Entry)).toHaveLength(1);
  });
  it('an entry is read as what a stranger sent: checked, cut, or left out', () => {
    const good: Entry = { t: 'new', id: newId(), by: ada, text: 'Hello', at: { ...at, part: 'U1', dx: 1, dy: 2 }, ver: 3 };
    expect(readEntry(entryBytes(good))).toEqual(good);
    const raw = (o: object) => readEntry(te(JSON.stringify({ v: 1, ...good, ...o })));
    expect(raw({ v: 2 })).toBeNull(); expect(raw({ by: { who: '<b>', name: 'x' } })).toBeNull(); expect(raw({ id: '../x' })).toBeNull(); expect(raw({ text: '   ' })).toBeNull(); expect(raw({ t: 'erase' })).toBeNull(); expect(readEntry(te('nonsense'))).toBeNull(); expect(readEntry(te('null'))).toBeNull(); expect(readEntry(new Uint8Array([255, 254]))).toBeNull();
    expect((raw({ text: 'x'.repeat(9000) }) as { text: string }).text).toHaveLength(4000); expect((raw({ by: { who: ada.who, name: 'A\u202eB\n<i>' } }) as { by: Writer }).by.name).toBe('A B <i>');
    expect((raw({ at: { doc: 'X', x: 1e99, y: 0 } }) as { at: unknown }).at).toBeNull(); expect((raw({ at: { doc: 'X', x: 1.4, y: 2, part: 5, net: 'GND' } }) as { at: unknown }).at).toEqual({ doc: 'X', x: 1, y: 2, net: 'GND' });
  });
  it('a pin goes along with its part; without it, it stays where it was put', () => {
    const a = { ...at, part: 'U1', dx: 10, dy: -5 };
    expect(pinAt(a, () => ({ x: 500, y: 500 }))).toEqual({ x: 510, y: 495 }); expect(pinAt(a, () => null)).toEqual({ x: 1000, y: 2000 }); expect(pinAt(at, () => ({ x: 1, y: 1 }))).toEqual({ x: 1000, y: 2000 });
  });
  it('kept as a text', () => {
    const id = newId(), t = reviewText({ project: 'X.PrjPcb', when: new Date(0), stamp: (n) => `t${n}`, list: list({ t: 'new', id, by: ada, text: 'Too thin\nhere', at: { ...at, net: 'GND' }, ver: 1 }, { t: 'answer', id: newId(), to: id, by: bo, text: 'Yes' }, { t: 'done', to: id, by: bo }) });
    expect(t).toBe('Review of X.PrjPcb\r\nt0\r\n1 comment, 0 open\r\n\r\n1. Ada, t1, X.PcbDoc, net GND (resolved by Bo, t3)\r\n   Too thin\r\n   here\r\n   Bo, t2:\r\n      Yes\r\n');
  });
});
