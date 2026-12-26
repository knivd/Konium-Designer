/**
 * 26.272 released: What's New opens with it (title blocks filled in and laid out as a table, the
 * list of templates, a template as a drawing, boards from other tools inside the area a .PcbDoc
 * has), its pictures are there, and the windows, the User Guide, the website and llms.txt say the
 * same things by the same names.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import site from '../website/site.mjs?raw';
import releases from '../docs/RELEASES.md?raw';
import titleBlock from '../src/app/dialogs/TitleBlock.tsx?raw';
import templates from '../src/app/dialogs/Templates.tsx?raw';
import commands from '../src/app/templates.ts?raw';
import { MENUBAR } from '../src/app/menus/ad17.gen';
import '../src/app/menus';
import { TB_LAYOUTS } from '../src/model/titleBlock';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

describe('the release itself (26.272)', () => {
  const entry = news.releases.find((r) => r.version === '26.272')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, guide = JSON.stringify(GUIDE);

  it('What\'s New has it straight after 26.271: eight items, three pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.272');
    expect(news.releases[at + 1]!.version).toBe('26.271');
    expect(entry.items.length).toBe(8);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['fillin', 'layout', 'templates'].map((n) => `whats-new/26.272-${n}.webp`));
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the windows, their buttons and the ready-made templates go by one name', () => {
    for (const n of ['Fill In', 'Layout', 'Every sheet', 'Edit as a Drawing']) for (const [where, t] of [['window', titleBlock], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    for (const n of ['Apply to This Sheet', 'Save as a File...', 'New schematics start from this one', "Keep This Sheet's..."]) for (const [where, t] of [['window', templates], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    for (const n of ['Edit Current Template as a Drawing', 'Update Sheets from This Template']) for (const [where, t] of [['commands', commands], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    expect(all).toContain('Edit Current Template as a Drawing'); expect(all).toContain('Every sheet'); expect(TB_LAYOUTS.length).toBe(5); expect(all).toContain('five ready-made templates');
  });
  it('Design › Templates begins with them', () => {
    const design = MENUBAR.sch!.find((s) => Array.isArray(s) && s[0] === '&Design') as [string, unknown[]], sub = design[1].find((s) => Array.isArray(s) && s[0] === '&Templates') as [string, unknown[]];
    expect(sub[1].slice(0, 5).map((s) => (Array.isArray(s) ? s[1] : s))).toEqual(['sch.titleBlock', 'sch.templates', 'sch.editTemplate', 'sch.updateFromTemplate', 0]);
  });
  it('the website and llms.txt tell of it, and docs/RELEASES.md has it', () => {
    for (const t of [site, llms]) { expect(t).toMatch(/for every sheet of the project/); expect(t).toContain('.SchDot'); }
    expect(releases).toContain('## 26.272: title blocks and templates');
  });
});
