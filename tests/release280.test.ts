/**
 * 26.280 released: What's New opens with it, its picture is there, and the User Guide says of the reference point what the
 * editor does.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import news from '../public/whats-new.json';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';
import { PAGES } from '../src/app/settingsSchema';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string): Uint8Array };

describe('the release itself (26.280)', () => {
  const entry = news.releases.find((r) => r.version === '26.280')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, guide = JSON.stringify(GUIDE);

  it('What\'s New has it straight after 26.279: four items, a picture of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.280');
    expect(news.releases[at + 1]!.version).toBe('26.279'); expect(entry.items.length).toBe(4);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.280-reference.webp']);
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(80); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the centre and the mark are told of in the guide as they are', () => {
    expect(guide).toContain('The middle of the copper, by its outer edges'); expect(guide).not.toContain('The middle of everything the footprint draws');
    const page = PAGES.find((p) => JSON.stringify(p).includes('pcbShowOriginMarker'))!;
    expect(guide).toContain(`**Preferences › ${page.group} › ${page.title} › Show origin marker**`);
  });
});
