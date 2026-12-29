/**
 * 26.279 released: What's New opens with it, its pictures are there, and the builder, the User Guide, the website and
 * llms.txt say the same things by the same names.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import site from '../website/site.mjs?raw';
import symbol from '../src/app/dialogs/AiSymbol.tsx?raw';
import builder from '../src/app/dialogs/AiBuilder.tsx?raw';
import kv from '../src/app/panels/kv.tsx?raw';
import { DEFAULTS } from '../src/core/settings';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

describe('the release itself (26.279)', () => {
  const entry = news.releases.find((r) => r.version === '26.279')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, guide = JSON.stringify(GUIDE);

  it('What\'s New has it straight after 26.278: seven items, two pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.279');
    expect(news.releases[at + 1]!.version).toBe('26.278'); expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['instructions', 'handles'].map((n) => `whats-new/26.279-${n}.webp`));
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(40); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the pins\' length is the same in the builder, the settings, the guide and What\'s New', () => {
    expect(DEFAULTS.aiPinLength).toBe(200); expect(all).toContain('200 mil long'); expect(guide).toContain('200 mil to begin with'); expect(symbol).toContain('Pin length (mil)'); expect(guide).toContain('Pin length (mil)');
  });
  it('the instructions, the handles and the AI settings go by one name wherever they are told of', () => {
    for (const t of [builder, guide]) expect(t).toContain('Instructions');
    for (const t of [all, guide]) { expect(t).toMatch(/handles/); expect(t).toMatch(/reference point/); }
    expect(kv).toContain('AI Settings...'); expect(guide).toContain('AI Settings...'); expect(guide).not.toContain('Open Preferences');
    expect(site).toContain('each request comes back as done'); expect(llms).toContain('each answered as done or not');
  });
});
