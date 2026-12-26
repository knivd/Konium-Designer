/**
 * R34: the key in a link to a shared design reaches nobody. A browser sends nothing of what follows
 * a # in an address, but a script on the page can read it, as the one that counts the website's
 * visits does: the key is out of the address before that script could be asked for, and such a
 * visit is not counted. Any other visit is, and the script is told to leave that part alone.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newShareKey } from '../src/share/link';
import site from '../website/site.mjs?raw';

/** The program opened at an address, with a page's few parts stood in for: what was done, in order. */
async function opened(hash: string) {
  vi.resetModules();
  const did: string[] = [], location = { protocol: 'https:', hostname: 'konium.app', pathname: '/app/', search: '?x=1', hash, get href() { return `https://konium.app/app/?x=1${this.hash}`; } };
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, to: string) => { did.push(`address ${to}`); location.hash = to.includes('#') ? to.slice(to.indexOf('#')) : ''; } });
  vi.stubGlobal('document', { querySelector: () => null, createElement: () => ({ dataset: {} as Record<string, string> }), head: { append: (s: { src: string; dataset: Record<string, string> }) => { did.push(`script ${s.src} at ${location.href} ${JSON.stringify(s.dataset)}`); } } });
  const { startConnections } = await import('../src/platform/network'), { sharedAtStart } = await import('../src/share/arrival');
  startConnections();
  return { did, key: sharedAtStart(), address: location.href };
}
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('a link to a shared design, opened (R34)', () => {
  it('its key is taken out of the address first of all, and the visit is not counted', async () => {
    const k = newShareKey(), o = await opened(`#share=${k}`);
    expect(o.key).toBe(k); expect(o.address).toBe('https://konium.app/app/?x=1'); expect(o.did).toEqual(['address /app/?x=1']);
  });
  it('a damaged link likewise: it may hold most of a key', async () => {
    const k = newShareKey().slice(0, 30), o = await opened(`#share=${k}`);
    expect(o.key).toBe(''); expect(o.did.join()).not.toContain(k); expect(o.did).toHaveLength(1);
  });
  it('any other visit is counted as before, without what follows a #', async () => {
    const o = await opened('#elsewhere');
    expect(o.key).toBeNull(); expect(o.did).toHaveLength(1); expect(o.did[0]).toContain('"excludeHash":"true"');
    expect(site).toContain('data-domains="konium.app" data-exclude-hash="true"');
  });
});
