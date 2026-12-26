/**
 * The service that keeps shared designs, with stand-ins around it (R34): a bucket in memory, the
 * ledger and each share's object over Node's SQLite. `f` is a fetch that reaches it. Shared by the
 * service's tests and the program's.
 */
import { handle, type Env, type R2Object } from '../../cloudflare/vcs/src/handler';
import { LedgerLogic } from '../../cloudflare/vcs/src/ledger';
import { ShareLogic } from '../../cloudflare/vcs/src/shareStore';
import { shareBlob, shareRow, type ShareApi } from '../../cloudflare/vcs/src/share';
import { sqlite } from './libraryWorld';

export function shareWorld(more: Partial<Env> = {}) {
  const blobs = new Map<string, Uint8Array>(), db = sqlite(), ledger = new LedgerLogic(db), made = new Map<string, { logic: ShareLogic; db: ReturnType<typeof sqlite> }>();
  const obj = (b: Uint8Array): R2Object & { body: ReadableStream } => ({ httpEtag: '"x"', size: b.length, body: new Response(b as Uint8Array<ArrayBuffer>).body! });
  const env: Env = { SALT: 'pepper', STORE: {
    async get(k) { const b = blobs.get(k); return b ? obj(b) : null; }, async head(k) { const b = blobs.get(k); return b ? obj(b) : null; },
    async put(k, v) { const b = v instanceof Uint8Array ? v.slice() : new Uint8Array(await new Response(v as BodyInit).arrayBuffer()); blobs.set(k, b); return obj(b); }, async delete(k) { blobs.delete(k); },
  }, ...more };
  const clock = { now: Date.UTC(2026, 11, 26, 12) }, asked: { method: string; url: string; headers: Record<string, string>; body: Uint8Array }[] = [];
  const shares = (id: string): ShareApi => {
    let s = made.get(id); if (!s) { const d = sqlite(); made.set(id, s = { logic: new ShareLogic(d), db: d }); }
    const l = s.logic;
    return { info: (n) => l.info(n), owned: (o, n) => l.owned(o, n), keep: (i, o, b, u, n) => l.keep(i, o, b, u, n), extend: (o, u, n) => l.extend(o, u, n), add: (b, m, n) => l.add(b, m, n), notes: (a, m, b) => l.notes(a, m, b),
      end() { const i = l.id(); if (i) { blobs.delete(shareBlob(i)); ledger.leave(shareRow(i)); } l.clear(); } };
  };
  /** As from an address: `at('203.0.113.7')`. */
  const at = (ip: string): typeof fetch => (async (u: RequestInfo | URL, init: RequestInit = {}) => {
    const h = new Headers(init.headers), b = init.body ? new Uint8Array(await new Response(init.body).arrayBuffer()) : undefined;
    asked.push({ method: init.method ?? 'GET', url: String(u), headers: Object.fromEntries(h), body: b ?? new Uint8Array() });
    h.set('CF-Connecting-IP', ip); if (b) h.set('Content-Length', String(b.length));
    return handle(new Request(String(u), { method: init.method, headers: h, body: b as Uint8Array<ArrayBuffer> | undefined }), env, fetch, ledger, clock.now, shares);
  }) as typeof fetch;
  return { env, blobs, ledger, made, shares, clock, asked, at, f: at('203.0.113.7') };
}
