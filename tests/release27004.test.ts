/**
 * 27.004 released: What's New opens with PDF to Schematic, its pictures are there, and the guide, the website, the notes and the
 * command-line tool call it by one name and promise the same.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
// @ts-expect-error: the guides' text is plain JavaScript too
import { GUIDES as PAGES } from '../website/guides.mjs';
import news from '../public/whats-new.json';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';
import { HELP } from '../src/cli/run';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): Uint8Array & string };

describe('the release itself (27.004)', () => {
  const entry = news.releases.find((r) => r.version === '27.004')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, sections = GUIDE.flatMap((c) => c.sections), site = readFileSync('website/site.mjs', 'utf8'), page = JSON.stringify((PAGES as { slug: string }[]).find((p) => p.slug === 'pdf-schematic-to-altium'));

  it('What\'s New has it straight after 26.282: seven items, three pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '27.004'); expect(news.releases[at + 1]!.version).toBe('26.282'); expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image); expect(pictures.map((i) => i.image)).toEqual(['page', 'scan', 'footprints'].map((n) => `whats-new/27.004-${n}.webp`));
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(80); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('one name everywhere: in the guide, on the website, in llms.txt and the README', () => {
    expect(sections.some((s) => /^PDF to Schematic/.test(s.title)) && sections.some((s) => /^Find Footprints/.test(s.title) || s.id === 'sch-find-footprints')).toBe(true);
    for (const [where, t] of [['site', site], ['guide page', page], ['llms', readFileSync('public/llms.txt', 'utf8')], ['README', readFileSync('README.md', 'utf8')], ['news', all]] as const) expect(t, where).toMatch(/PDF to Schematic/);
  });
  it('that it is a reading to be checked is said wherever it is offered, and that drawings made by hand are not read', () => {
    const own = JSON.stringify(sections.find((s) => /^PDF to Schematic/.test(s.title)));
    for (const [where, t] of [['site', site], ['guide page', page], ['guide', own], ['news', all]] as const) { expect(t, where).toMatch(/[Cc]ompare|check/); expect(t, where).toMatch(/by hand/); }
  });
  it('nobody is told that this is the first or the only one', () => { for (const t of [all, page]) expect(t).not.toMatch(/\b(the first|the only|no other)\b/i); });
  it('the tool takes what the pages show', () => { expect(HELP).toMatch(/^ {2}schematic /m); expect(HELP).toContain('--footprints'); expect(page).toContain('konium-cli.mjs schematic Board.pdf --footprints 0603'); });
});
