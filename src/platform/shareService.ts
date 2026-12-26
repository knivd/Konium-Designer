/**
 * Designs shared for review: the program's side of konium.app/api/share (cloudflare/vcs/src/share.ts).
 * What goes is sealed here first with the key in the link (src/share/link.ts); what comes back is
 * opened here. Used only when a design is shared, a link is opened, or a review is on the screen.
 */
import { OFFLINE_NOTE, mayConnect } from './network';
import { shareCrypto } from '../share/link';

export const SHARE_SERVICE = 'https://konium.app/api/share';
export const SHARE_MB = 25;
export interface ShareInfo { version: number; bytes: number; made: number; until: number; notes: number }
/** A comment's sealed entry as it came: its place in the list, when the service took it, and what it opened to. */
export interface ShareNote { n: number; at: number; data: Uint8Array | null }
/** What went wrong, and whether the design is simply not there (any more). */
export class ShareError extends Error { constructor(message: string, readonly gone = false) { super(message); } }

async function ask(path: string, key: string, init: RequestInit & { owner?: string; days?: number }, f: typeof fetch): Promise<Response> {
  if (!mayConnect('share')) throw new ShareError(OFFLINE_NOTE);
  const { token } = await shareCrypto(key), headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.owner) headers['X-Share-Owner'] = init.owner;
  if (init.days) headers['X-Share-Days'] = String(init.days);
  let r: Response;
  try { r = await f(`${SHARE_SERVICE}${path}`, { method: init.method, body: init.body, headers, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); }
  catch { throw new ShareError('konium.app can\'t be reached just now'); }
  if (r.ok) return r;
  const said = await r.json().then((b: { error?: unknown }) => (typeof b.error === 'string' ? b.error.slice(0, 300) : ''), () => '');
  throw new ShareError(said || `konium.app answered ${r.status}`, r.status === 404);
}
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const infoOf = (b: Record<string, unknown>): ShareInfo => ({ version: num(b.version), bytes: num(b.bytes), made: num(b.made), until: num(b.until), notes: num(b.notes) });

/** A design sent, new (kept for `days`) or in place of the one its owner sent before. */
export async function sendShare(key: string, owner: string, design: Uint8Array, days: number, f: typeof fetch = fetch): Promise<ShareInfo> {
  const sealed = await (await shareCrypto(key)).seal('design', design);
  if (sealed.length > SHARE_MB * 1048576) throw new ShareError(`The design is ${(sealed.length / 1048576).toFixed(1)} MB packed; ${SHARE_MB} MB at most can be shared: leave out documents the reviewers don't need`);
  return infoOf(await (await ask('/design', key, { method: 'PUT', body: sealed as Uint8Array<ArrayBuffer>, owner, days }, f)).json() as Record<string, unknown>);
}
export async function fetchShare(key: string, f: typeof fetch = fetch): Promise<{ design: Uint8Array; version: number }> {
  const r = await ask('/design', key, { method: 'GET' }, f), sealed = new Uint8Array(await r.arrayBuffer());
  return { design: await (await shareCrypto(key)).open('design', sealed), version: Number(r.headers.get('X-Share-Version') ?? 0) || 0 };
}
export const shareInfo = async (key: string, f: typeof fetch = fetch): Promise<ShareInfo> => infoOf(await (await ask('', key, { method: 'GET' }, f)).json() as Record<string, unknown>);
export const extendShare = async (key: string, owner: string, days: number, f: typeof fetch = fetch): Promise<ShareInfo> => infoOf(await (await ask('/until', key, { method: 'POST', owner, days }, f)).json() as Record<string, unknown>);
export async function stopShare(key: string, owner: string, f: typeof fetch = fetch): Promise<void> { await ask('', key, { method: 'DELETE', owner }, f); }

/** A comment sent: its place in the list and the time the service gives it. */
export async function sendNote(key: string, data: Uint8Array, f: typeof fetch = fetch): Promise<{ n: number; at: number }> {
  const sealed = await (await shareCrypto(key)).seal('note', data);
  const b = await (await ask('/notes', key, { method: 'POST', body: sealed as Uint8Array<ArrayBuffer> }, f)).json() as Record<string, unknown>;
  return { n: num(b.n), at: num(b.at) };
}
/** The comments after the `after`-th, opened. One that does not open (not made with this key) comes as null. */
export async function fetchNotes(key: string, after: number, f: typeof fetch = fetch): Promise<{ info: ShareInfo; list: ShareNote[] }> {
  const c = await shareCrypto(key), all: ShareNote[] = []; let info: ShareInfo | null = null;
  for (let from = after, was = -1; from !== was;) {
    was = from;
    const b = await (await ask(`/notes?after=${from}`, key, { method: 'GET' }, f)).json() as Record<string, unknown>;
    info = infoOf(b);
    const list = Array.isArray(b.list) ? (b.list as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];
    for (const x of list) {
      const n = num(x.n);
      if (!Number.isInteger(n) || n <= from) continue;
      let data: Uint8Array | null = null;
      try { if (typeof x.body === 'string') data = await c.open('note', Uint8Array.from(atob(x.body), (k) => k.charCodeAt(0))); } catch { /* not this key's */ }
      all.push({ n, at: num(x.at), data }); from = n;
    }
    if (from === was || from >= info.notes) break;
  }
  return { info: info!, list: all };
}
