/**
 * 26.265, R31 released: What's New opens with it and tells of the three builds it closes (board text
 * made as it is seen, 26.262; return paths in the routers, 26.263 and 26.264) and of the EMC Check's
 * Set the Vias; its pictures are there, and the website, llms.txt and the User Guide say what it does.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { renderSite, webpSize } from '../website/site.mjs';
import { STAGE } from '../src/core/release';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import releases from '../docs/RELEASES.md?raw';
import emcPanel from '../src/app/panels/EmcPanel.tsx?raw';
import strategies from '../src/app/dialogs/PrimDialogs.tsx?raw';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.265', sha256: 'ab'.repeat(32), mb: '14.4', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');

describe('the release itself (26.265, R31)', () => {
  const entry = news.releases.find((r) => r.version === '26.265')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;

  it('What\'s New has it straight after 26.261: eight items, four pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(31);
    const at = news.releases.findIndex((r) => r.version === '26.265');
    expect(news.releases[at + 1]!.version).toBe('26.261');
    for (let v = 262; v < 265; v++) expect(news.releases.some((r) => r.version === `26.${v}`), String(v)).toBe(false);
    expect(entry.items.length).toBe(8);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['text', 'string', 'returns', 'emc'].map((n) => `whats-new/26.265-${n}.webp`));
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    expect(all).not.toMatch(/\b20[0-3]\d\b/);
  });

  it('it says the reversed lines plainly, and names the options as the windows have them', () => {
    expect(all).toContain('came out in the Gerber files with its lines in reverse order');
    for (const n of ['Look After Return Paths', 'Set the Vias', 'Text Frame', 'Inverted']) expect(all, n).toContain(n);
    expect(emcPanel).toContain('Set the Vias');
    expect(strategies).toContain('label="Inverted"');
    expect(strategies).toContain('Text Frame');
  });

  it('the website, llms.txt, the User Guide and the release notes tell of it', () => {
    const site = renderSite(given) as [string, string][];
    const features = text(site.find(([n]) => n === 'features/index.html')![1]);
    for (const t of ["as its letters' own outlines, filled", "look after the signals' return paths", 'Set the Vias']) expect(features, t).toContain(t);
    expect(text(site.find(([n]) => n === 'whats-new/index.html')![1])).toContain('26.265');
    for (const t of ['Look After Return Paths', 'Set the Vias', "TrueType text as its letters' own outlines"]) expect(llms, t).toContain(t);
    const guide = JSON.stringify(GUIDE);
    for (const t of ['**Set the Vias**', '**Look After Return Paths**']) expect(guide, t).toContain(t);
    expect(releases).toContain('Released as 26.265.');
  });
});
