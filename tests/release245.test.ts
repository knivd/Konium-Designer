/**
 * 26.245, R27 released: What's New opens with it and tells of the three builds it closes
 * (snippets and the fonts of a paste, 26.242; the reuse block, 26.243; device sheets changed in
 * their folder, 26.244), its pictures are there, and the website, the README and llms.txt name
 * what was added in the program's own words.
 *
 * What the entry says of the desktop software is what its documentation says: how it keeps its
 * local snippets. Nothing says a snippet written here was seen in it, because nothing here runs it.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { FEATURES, renderSite, webpSize } from '../website/site.mjs';
import { STAGE } from '../src/core/release';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import readme from '../README.md?raw';
import '../src/app/commands';
import { commands } from '../src/core/commands';
import '../src/app/menus';
import { CONTEXT, MENUBAR } from '../src/app/menus/ad17.gen';
import { PANELS } from '../src/app/dock/panels';
import { PAGES } from '../src/app/settingsSchema';
import { BLOCK_PARAMS } from '../src/model/reuseBlock';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.245', sha256: 'ab'.repeat(32), mb: '14.4', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const pageOf = (site: [string, string][], f: string) => site.find(([n]) => n === f)![1];

describe('the release itself (26.245, R27)', () => {
  const entry = news.releases.find((r) => r.version === '26.245')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('What\'s New has it straight after 26.241: seven items, five pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(27);
    const at = news.releases.findIndex((r) => r.version === '26.245');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(news.releases[at + 1]!.version).toBe('26.241');
    for (const v of ['26.242', '26.243', '26.244']) expect(news.releases.some((r) => r.version === v), v).toBe(false);
    expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.245-snippets.webp', 'whats-new/26.245-reuse-block.webp', 'whats-new/26.245-reuse-update-pcb.webp', 'whats-new/26.245-reuse-board.webp', 'whats-new/26.245-device-sheets.webp']);
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    // No year in it (the log shows no dates)
    expect(all).not.toMatch(/\b20[0-3]\d\b/);
    for (const word of ['Tools › Convert › Create Snippet from selected objects', 'View › Workspace Panels › System › Snippets', 'Name.SchDoc or Name.PcbDoc', 'by name',
      'Tools › Convert › Create Reuse Block from selected objects', 'Design › Update PCB Document', 'Add Reuse Blocks', 'no library is asked', 'ordinary components',
      'Sheet Symbol Actions › Edit Device Sheet', 'Preferences › Schematic › Device Sheets', 'Make Device Sheets in Projects Read-Only', 'keeps its fonts']) expect(all, word).toContain(word);
    // Of the desktop software: how it keeps its snippets, which its documentation states. Not that it was seen to read one written here.
    expect(all).toContain('which is how the desktop software keeps its local snippets');
    expect(all).not.toMatch(/(opens|reads|lists|shows) (them|it|these) in the desktop software|tested (in|with) the desktop software/i);
  });

  it('what the entry names is in the program: the commands, their places in the menus, the panel, the option, the parameters', () => {
    const flat = (specs: unknown[]): string[] => specs.flatMap((s) => (Array.isArray(s) ? (Array.isArray(s[1]) ? flat(s[1] as unknown[]) : [String(s[1])]) : []));
    for (const [id, label] of [['tools.createSnippet', 'Create Snippet from selected objects'], ['tools.createReuseBlock', 'Create Reuse Block from selected objects'],
      ['sch.editDeviceSheetWithContext', 'Edit Device Sheet'], ['view.panel.snippets', 'Snippets'], ['design.updatePcb', 'Update PCB Document']] as const) expect(commands.get(id)?.label, id).toBe(label);
    expect(flat(MENUBAR.sch as unknown[])).toEqual(expect.arrayContaining(['tools.createSnippet', 'tools.createReuseBlock']));
    expect(flat(MENUBAR.pcb as unknown[])).toContain('tools.createSnippet');
    expect(flat(MENUBAR.pcb as unknown[])).not.toContain('tools.createReuseBlock');
    expect(flat([CONTEXT.sch] as unknown[])).toEqual(expect.arrayContaining(['tools.createSnippet', 'tools.createReuseBlock', 'sch.editDeviceSheetWithContext']));
    expect(flat([CONTEXT.pcb_object] as unknown[])).toContain('tools.createSnippet');
    expect(PANELS.find((p) => p.id === 'snippets')?.category('sch')).toBe('System');
    expect(PAGES.find((p) => p.id === 'sch-devsheets')!.sections.flatMap((s) => s.fields).some((f) => f.label === 'Make Device Sheets in Projects Read-Only')).toBe(true);
    expect(Object.values(BLOCK_PARAMS)).toEqual(['ReuseBlock', 'ReuseBlockRef', 'ReuseBlockInstance']);
  });

  it('the Features page, the README and llms.txt tell of it, and the What\'s New page opens with it', () => {
    const site = renderSite(given) as [string, string][];
    const features = text(pageOf(site, 'features/index.html'));
    for (const word of ['Reuse: snippets, reuse blocks and device sheets', 'Create Snippet from selected objects', 'Create Reuse Block from selected objects', 'Add Reuse Blocks', 'Name.SchDoc, Name.PcbDoc', 'Device sheets']) expect(features, word).toContain(word);
    const reuse = (FEATURES as { id: string; p: string[] }[]).find((x) => x.id === 'reuse')!;
    expect(reuse.p.length).toBe(3);
    // Nothing names another program's lack
    expect(`${reuse.p.join(' ')}`).not.toMatch(/unlike|no other|the only|Altium|KiCad/i);
    const home = text(pageOf(site, 'index.html'));
    expect(home).toContain('Snippets and reuse blocks: a circuit kept with its layout and placed on another board in two steps.');
    const newsPage = text(pageOf(site, 'whats-new/index.html'));
    expect(newsPage.indexOf('26.245')).toBeGreaterThanOrEqual(0);
    expect(newsPage.indexOf('26.245')).toBeLessThan(newsPage.indexOf('26.241'));
    for (const word of ['Snippets', 'Reuse block', 'Add Reuse Blocks', 'Device sheets']) { expect(llms, word).toContain(word); }
    for (const word of ['Create Snippet from selected objects', 'Create Reuse Block from selected objects', 'Update PCB', 'Device sheets']) expect(readme, word).toContain(word);
    for (const word of Object.values(BLOCK_PARAMS)) expect(llms, word).toContain(word);
  });
});
