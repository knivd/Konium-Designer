/**
 * /api/share: a design shared for review by a link (R34). The link carries a key after its #, which
 * a browser never sends; from it come the token a request shows here and the key the design and the
 * notes are sealed with before they leave the browser. So the service knows a share by its token
 * and can read nothing of it, and whoever has the link has all of it.
 *
 *   GET    /api/share               what it is: version, size, until when, how many notes
 *   GET    /api/share/design        the design, sealed
 *   PUT    /api/share/design        a new share (X-Share-Days: 7, 30 or 90), or its owner's newer version
 *   GET    /api/share/notes?after=  the notes after that one, in order
 *   POST   /api/share/notes         a note added (sealed; it is never changed or taken out by itself)
 *   POST   /api/share/until         until when it is kept, set anew by its owner (X-Share-Days)
 *   DELETE /api/share               stopped by its owner: the design and the notes are deleted at once
 *
 * Whose it is goes by a second secret the sender's browser keeps (X-Share-Owner); its hash alone is
 * kept here. What keeps strangers from filling the bucket: a design's size, new shares and megabytes
 * a day for each user and for the service, a ceiling on all shares together, notes a share takes and
 * a user may write in a day, and how often one link is opened in a day (it is no place to put files
 * for the public).
 */
import { limitKey } from '../../limitKey';
import type { Env, LedgerApi } from './handler';
import type { Kept, Note, ShareInfo } from './shareStore';

export interface ShareApi {
  info(now: number): ShareInfo | null | Promise<ShareInfo | null>;
  owned(owner: string, now: number): boolean | Promise<boolean>;
  keep(id: string, owner: string, bytes: number, until: number, now: number): Kept | Promise<Kept>;
  extend(owner: string, until: number, now: number): Kept | Promise<Kept>;
  add(body: string, most: number, now: number): Note | null | Promise<Note | null>;
  notes(after: number, most: number, bytes: number): Note[] | Promise<Note[]>;
  /** Deleted, with its blob and its place in the ledger. */
  end(): void | Promise<void>;
}

export const SHARE_DAYS = [7, 30, 90];
const MB = 1048576, DAY = 86_400_000;
/** A sealed note's most bytes; notes given in one answer, and their most characters together. */
export const NOTE_MOST = 12_000, NOTES_AT_ONCE = 200, NOTES_CHARS = 1_000_000;

const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && v !== undefined && v !== '' ? n : d; };
export const shareLimits = (env: Env) => ({ bytes: num(env.MAX_SHARE_MB, 25) * MB, all: num(env.MAX_SHARES_GB, 10) * 1024 * MB, store: num(env.MAX_STORE_GB, 50) * 1024 * MB, userDay: num(env.SHARES_PER_USER, 20), day: num(env.SHARES_PER_DAY, 1000),
  mb: num(env.SHARE_MB_PER_USER, 300), notes: num(env.NOTES_PER_SHARE, 2000), noteDay: num(env.NOTES_PER_USER, 500), opens: num(env.OPENS_PER_DAY, 500) });

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Share-Owner, X-Share-Days', 'Access-Control-Expose-Headers': 'X-Share-Version', 'Access-Control-Max-Age': '86400',
};
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const b64 = (b: Uint8Array): string => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };

/** A share's number, from the token a request shows: the bucket's folder, the object's name and the ledger's row. */
export const shareId = async (token: string, salt: string): Promise<string> => (await sha(`share|${token}|${salt}`)).slice(0, 32);
export const shareBlob = (id: string): string => `s/${id}/design`;
/** Its row in the ledger, among the teams'. */
export const shareRow = (id: string): string => `share:${id}`;

/** A body read whole, `most` bytes at most, whatever its header says; null: longer. */
async function upTo(req: Request, most: number): Promise<Uint8Array | null> {
  if (Number(req.headers.get('Content-Length') ?? 0) > most) return null;
  const parts: Uint8Array[] = []; let n = 0;
  const r = req.body?.getReader();
  for (; r;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > most) { await r.cancel().catch(() => undefined); return null; } parts.push(value); }
  const out = new Uint8Array(n); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const NONE = 'There is no design here: the link has run out, or whoever shared it has stopped it';
const seen = (i: ShareInfo) => ({ version: i.version, bytes: i.bytes, made: i.made, until: i.until, notes: i.notes });

export async function handleShare(req: Request, url: URL, env: Env, ledger: LedgerApi | undefined, shares: ((id: string) => ShareApi) | undefined, now: number): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  // Asked for as a page, a frame or a picture: not the program's request
  const dest = req.headers.get('Sec-Fetch-Dest') ?? '';
  if (dest !== '' && dest !== 'empty') return reply({ error: 'Not here' }, 403);
  const auth = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') ?? '');
  if (!auth) return reply({ error: 'No link' }, 401);
  if (!env.SALT || !ledger || !shares) return reply({ error: 'Sharing isn\'t set up on the server yet' }, 503);
  const lim = shareLimits(env), id = await shareId(auth[1]!, env.SALT), share = shares(id), day = new Date(now).toISOString().slice(0, 10);
  const user = (await sha(`ip|${limitKey(req.headers.get('CF-Connecting-IP') ?? 'unknown')}|${env.SALT}`)).slice(0, 24);
  const said = /^[0-9a-f]{64}$/.exec(req.headers.get('X-Share-Owner') ?? ''), owner = said ? await sha(`owner|${said[0]}|${env.SALT}`) : '';
  const path = url.pathname.slice('/api/share'.length).replace(/\/+$/, '');
  const days = Number(req.headers.get('X-Share-Days') ?? NaN), until = SHARE_DAYS.includes(days) ? now + days * DAY : null;

  if (path === '' && req.method === 'GET') { const i = await share.info(now); return i ? reply(seen(i)) : reply({ error: NONE }, 404); }
  if (path === '' && req.method === 'DELETE') {
    // (the service's own key, where one is set, stops any share: for one that must not stand)
    const admin = !!env.SHARE_ADMIN && env.SHARE_ADMIN.length >= 32 && (req.headers.get('X-Share-Owner') ?? '') === env.SHARE_ADMIN;
    if (!(await share.info(now))) return reply({ error: NONE }, 404);
    if (!admin && !(await share.owned(owner, now))) return reply({ error: 'Only whoever shared it can stop it' }, 403);
    await share.end();
    return reply({ ok: true });
  }
  if (path === '/until' && req.method === 'POST') {
    if (until === null) return reply({ error: `Kept for ${SHARE_DAYS.join(', ')} days: nothing between` }, 400);
    const k = await share.extend(owner, until, now);
    return k.ok ? reply(seen(k.info)) : reply({ error: k.why === 'none' ? NONE : 'Only whoever shared it can say how long it is kept' }, k.why === 'none' ? 404 : 403);
  }
  if (path === '/design' && req.method === 'GET') {
    const i = await share.info(now);
    if (!i) return reply({ error: NONE }, 404);
    if (!(await ledger.take(day, shareRow(id), 'opens', lim.opens)).ok) return reply({ error: `This link was opened ${lim.opens} times today: it opens again tomorrow (UTC)` }, 429);
    const o = await env.STORE.get(shareBlob(id));
    if (!o) return reply({ error: NONE }, 404);
    return new Response(o.body, { headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment', 'X-Share-Version': String(i.version) } });
  }
  if (path === '/design' && req.method === 'PUT') {
    if (!owner) return reply({ error: 'Nothing says whose it is' }, 400);
    const had = await share.info(now);
    if (had && !(await share.owned(owner, now))) return reply({ error: 'Only whoever shared it can replace it' }, 403);
    if (!had && until === null) return reply({ error: `Kept for ${SHARE_DAYS.join(', ')} days: nothing between` }, 400);
    const data = await upTo(req, lim.bytes);
    if (!data) return reply({ error: `Too large to share: ${Math.round(lim.bytes / MB)} MB at most` }, 413);
    if (data.length < 29) return reply({ error: 'Not a sealed design' }, 400);
    if (!had) {
      if (!(await ledger.take(day, user, 'shares', lim.userDay)).ok) return reply({ error: `That is today's ${lim.userDay} designs shared from here: try again tomorrow (UTC)` }, 429);
      if (!(await ledger.take(day, 'everyone', 'shares', lim.day)).ok) return reply({ error: 'Konium\'s store takes no more shared designs today: try again tomorrow (UTC)' }, 429);
      await ledger.prune(new Date(now - 3 * DAY).toISOString().slice(0, 10));
    }
    if (!(await ledger.take(day, user, 'sharemb', lim.mb, Math.ceil(data.length / MB))).ok) return reply({ error: `That's today's ${lim.mb} MB shared from here: try again tomorrow (UTC)` }, 429);
    // Room in one step with the check, for the difference between what it was and what it is to be
    const delta = data.length - (had?.bytes ?? 0);
    if (!(await ledger.reserveShare(shareRow(id), delta, lim.all, lim.store, now)).ok) return reply({ error: 'Konium\'s store is full: no more designs can be shared for now' }, 507);
    try { await env.STORE.put(shareBlob(id), data); } catch (e) { await ledger.release(shareRow(id), delta); throw e; }
    const k = await share.keep(id, owner, data.length, until ?? 0, now);
    if (!k.ok) { await ledger.release(shareRow(id), delta); return k.why === 'none' ? reply({ error: NONE }, 404) : reply({ error: 'Only whoever shared it can replace it' }, 403); }
    return reply(seen(k.info));
  }
  if (path === '/notes' && req.method === 'GET') {
    const i = await share.info(now);
    if (!i) return reply({ error: NONE }, 404);
    const after = Number(url.searchParams.get('after') ?? 0);
    return reply({ ...seen(i), list: Number.isInteger(after) && after >= 0 ? await share.notes(after, NOTES_AT_ONCE, NOTES_CHARS) : [] });
  }
  if (path === '/notes' && req.method === 'POST') {
    if (!(await share.info(now))) return reply({ error: NONE }, 404);
    const data = await upTo(req, NOTE_MOST);
    if (!data) return reply({ error: 'Too long for one comment' }, 413);
    if (data.length < 29) return reply({ error: 'Not a sealed comment' }, 400);
    if (!(await ledger.take(day, user, 'notes', lim.noteDay)).ok) return reply({ error: `That is today's ${lim.noteDay} comments from here: try again tomorrow (UTC)` }, 429);
    const n = await share.add(b64(data), lim.notes, now);
    return n ? reply({ n: n.n, at: n.at }) : reply({ error: `This design has its ${lim.notes} comments: no more fit` }, 507);
  }
  return reply({ error: 'Not here' }, 404);
}
