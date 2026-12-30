/**
 * 26.282 released: What's New opens with the agents, its pictures are there, and the guide, the website and the tool go by the
 * same commands and the same names.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
// @ts-expect-error: the guides' text is plain JavaScript too
import { GUIDES as PAGES } from '../website/guides.mjs';
import news from '../public/whats-new.json';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';
import { TOOLS } from '../src/cli/mcp';
import { HELP, parseArgs } from '../src/cli/run';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): Uint8Array & string };

describe('the release itself (26.282)', () => {
  const entry = news.releases.find((r) => r.version === '26.282')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, section = GUIDE.flatMap((c) => c.sections).find((s) => s.id === 'out-agents')!, guide = JSON.stringify(section), page = JSON.stringify((PAGES as { slug: string }[]).find((p) => p.slug === 'ai-agent-altium'));

  it('What\'s New has it straight after 26.281: seven items, two pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.282');
    expect(news.releases[at + 1]!.version).toBe('26.281'); expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['agents', 'make'].map((n) => `whats-new/26.282-${n}.webp`));
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(80); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the guide names every tool the server has, and no other', () => { expect([...new Set(guide.match(/konium_[a-z]+/g))].sort()).toEqual(TOOLS.map((t) => t.name).sort()); });
  it('every command and option shown to people is one the tool takes', () => {
    const outputs = JSON.stringify(GUIDE.flatMap((c) => c.sections).find((s) => s.id === 'out-command-line'));
    for (const [where, t] of [['guide', guide], ['outputs', outputs], ['website', page], ['install', readFileSync('website/site.mjs', 'utf8')]] as const) for (const m of t.matchAll(/node (?:\/tools\/)?konium-cli\.mjs ([a-z]+)([^`<"]*)/g)) { expect(HELP, `${where}: ${m[1]}`).toMatch(new RegExp(`^ {2}${m[1]} `, 'm')); expect(() => parseArgs((m[2] ?? '').split(/\s+/).filter((x) => /^--?[a-z]/.test(x)).flatMap((x) => [x, ...(/^(--(columns|rows|gap|rails|through|write|on)|-o)$/.test(x) ? ['1'] : [])])), `${where}: ${m[0]}`).not.toThrow(); }
  });
  it('what an agent can\'t do is said as plainly as what it can', () => { for (const [where, t] of [['guide', guide], ['website', page]] as const) { expect(t, where).toMatch(/mains voltage/); expect(t, where).toMatch(/goes to whoever runs/); expect(t, where).toMatch(/makes no connections/); } });
  it('free for any use is said the same everywhere', () => { for (const f of ['README.md', 'src/app/dialogs/About.tsx', 'src/help/guide/gettingStarted.ts', 'website/site.mjs']) expect(readFileSync(f, 'utf8').replace(/\s+/g, ' '), f).toMatch(/for any use, work included/); for (const f of ['README.md', 'src/app/dialogs/About.tsx', 'src/help/guide/gettingStarted.ts']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/hobby|non-commercial/); });
});
