/**
 * 26.278 released (R35): What's New opens with it (a board from a description), its pictures are there, and the panel, the User
 * Guide, the website and llms.txt say the same things by the same names and the same numbers.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import site from '../website/site.mjs?raw';
import releases from '../docs/RELEASES.md?raw';
import panel from '../src/app/panels/DesignBuilderPanel.tsx?raw';
import { BLOCKS } from '../src/design/blocks';
import { EXAMPLES } from '../src/design/examples';
import { STAGE, featureOn } from '../src/core/release';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

describe('the release itself (26.278)', () => {
  const entry = news.releases.find((r) => r.version === '26.278')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, guide = JSON.stringify(GUIDE);

  it('What\'s New has it straight after 26.273: nine items, two pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.278');
    expect(news.releases[at + 1]!.version).toBe('26.273'); expect(entry.items.length).toBe(9);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['design-builder', 'design-board'].map((n) => `whats-new/26.278-${n}.webp`));
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(40); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('how many circuits and examples there are is the same wherever it is said', () => {
    // (What's New of 26.278 keeps the numbers it was released with: ten more blocks and two examples came with 26.281)
    expect(BLOCKS.length).toBe(41); expect(EXAMPLES.length).toBe(17);
    expect(all).toContain('thirty-one circuits'); expect(all).toContain('Fifteen examples'); expect(guide).toContain('Forty-one, each drawn'); expect(guide).toContain('seventeen designs');
    expect(site.match(/forty-one circuits/g)!.length).toBe(3); expect(site).toContain('Seventeen examples'); expect(site).not.toMatch(/thirty-one|fifteen examples/i); expect(llms).toContain('41 circuit blocks'); expect(llms).toContain('seventeen examples');
  });
  it('the panel, the guide and What\'s New go by one name', () => {
    for (const n of ['Show an Example', 'Make the Design', 'Write the Files']) for (const [where, t] of [['panel', panel], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    for (const t of [all, guide, site, llms]) expect(t).toContain('Prompt to Gerbers');
  });
  it('the website says what it can\'t do as plainly as what it can', () => {
    expect(site).toMatch(/What it isn\\'t: an engineer/); expect(site).toContain('not by building them'); expect(site).toContain('nothing for mains voltage');
  });
  it('stage 35 is out, and the release notes say so', () => {
    expect(STAGE).toBeGreaterThanOrEqual(35); expect(featureOn('aiDesign')).toBe(true); expect(releases).toContain('Released as 26.278.');
  });
});
