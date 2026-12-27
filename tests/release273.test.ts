/**
 * 26.273 released (R34): What's New opens with it (a design shared for review, Ready to Order, the
 * parts library's growth), its pictures are there, and the windows, the User Guide, the website and
 * llms.txt say the same things by the same names.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import site from '../website/site.mjs?raw';
import releases from '../docs/RELEASES.md?raw';
import share from '../src/app/dialogs/ShareReview.tsx?raw';
import comments from '../src/app/panels/CommentsPanel.tsx?raw';
import order from '../src/app/panels/OrderPanel.tsx?raw';
import toml from '../cloudflare/vcs/wrangler.toml?raw';
import { MENUBAR } from '../src/app/menus/ad17.gen';
import '../src/app/menus';
import { SHARE_DAYS } from '../cloudflare/vcs/src/share';
import { SHARE_MB } from '../src/platform/shareService';
import { STAGE, featureOn } from '../src/core/release';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

describe('the release itself (26.273)', () => {
  const entry = news.releases.find((r) => r.version === '26.273')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, guide = JSON.stringify(GUIDE);

  it('What\'s New has it straight after 26.272: eight items, three pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.273');
    expect(news.releases[at + 1]!.version).toBe('26.272'); expect(entry.items.length).toBe(8);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['comments', 'share', 'order'].map((n) => `whats-new/26.273-${n}.webp`));
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(40); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the windows, their buttons and the guide go by one name', () => {
    for (const n of ['Share for Review', 'Send What Is Here Now', 'Stop Sharing', 'Links']) for (const [where, t] of [['window', share], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    for (const n of ['Pin a Comment', 'General Comment', 'Take back', 'Resolve', 'Answer']) for (const [where, t] of [['panel', comments], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    for (const n of ['Check Everything', 'Write the Files', 'Ask for stock', 'Looked at']) for (const [where, t] of [['panel', order], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
  });
  it('the days and the size are the service\'s own everywhere', () => {
    expect(SHARE_DAYS).toEqual([7, 30, 90]); expect(SHARE_MB).toBe(25); expect(toml).toContain('MAX_SHARE_MB = "25"');
    for (const t of [all, site, llms, guide]) expect(t).toMatch(/7, 30 or 90 days/); expect(llms).toContain('25 MB a design'); expect(guide).toContain('25 MB for a design');
  });
  it('File has both, in every editor and with nothing open; the stage is on', () => {
    for (const [k, bar] of Object.entries(MENUBAR)) { const file = bar.find((s) => Array.isArray(s) && s[0] === '&File') as [string, unknown[]] | undefined; if (!file || !file[1].some((s) => Array.isArray(s) && s[1] === 'file.importWizard')) continue; for (const id of ['share.new', 'share.open']) expect(file[1].some((s) => Array.isArray(s) && s[1] === id), `${id} in ${k}`).toBe(true); }
    expect(STAGE).toBeGreaterThanOrEqual(34); expect(featureOn('share') && featureOn('order')).toBe(true);
  });
  it('the website and llms.txt tell of them, and docs/RELEASES.md has them', () => {
    for (const t of [site, llms]) { expect(t).toContain('Share for Review'); expect(t).toContain('Ready to Order'); expect(t).toContain('key that is only in the link'); }
    expect(releases).toContain('Released as 26.273.');
  });
});
