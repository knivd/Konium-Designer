/**
 * 26.232, R25a released: What's New opens with it and tells of the three builds it closes (the
 * exports of 26.229, the tuning of 26.230, the paths and xSignals of 26.231), its pictures are
 * there, and the website, the README and llms.txt name what was added in the program's own words.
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
import { MENUBAR } from '../src/app/menus/ad17.gen';
import { EXPORTERS } from '../src/formats/exporters';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.232', sha256: 'ab'.repeat(32), mb: '14.2', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const pageOf = (site: [string, string][], f: string) => site.find(([n]) => n === f)![1];

describe('the release itself (26.232, R25a)', () => {
  const entry = news.releases.find((r) => r.version === '26.232')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('What\'s New has it after 26.228 with nothing between: twelve items, six pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(25);
    const at = news.releases.findIndex((r) => r.version === '26.232');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(news.releases[at + 1]!.version).toBe('26.228');
    for (const v of ['26.229', '26.230', '26.231']) expect(news.releases.some((r) => r.version === v), v).toBe(false);
    expect(entry.items.length).toBe(12);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.232-tuning.webp', 'whats-new/26.232-tuning-properties.webp', 'whats-new/26.232-path.webp', 'whats-new/26.232-xsignals.webp',
      'whats-new/26.232-export-wizard.webp', 'whats-new/26.232-kicad.webp']);
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    for (const word of ['three handles', 'Length Tuning', 'Straighten', 'Measure Path Between Pads', 'series part', 'xSignals', "InxSignal('A_B')", "InxSignalClass('DDR')", 'are not read', 'Protect Locked Objects',
      'Toggle Primitive Lock', 'KiCad Project (KiCad 7)', 'KiCad Project (KiCad 6)', 'EAGLE Design Files (EAGLE 6 and 7)', 'kicad7', 'eagle7']) expect(all, word).toContain(word);
  });

  it('what the entry names is in the program: the commands, their places in the menus, the export types', () => {
    const flat = (specs: unknown[]): string[] => specs.flatMap((s) => (Array.isArray(s) ? (Array.isArray(s[1]) ? flat(s[1] as unknown[]) : [String(s[1])]) : []));
    const menu = flat(MENUBAR.pcb as unknown[]);
    for (const id of ['reports.measurePath', 'design.xsignalBetweenPads', 'design.xsignalsThroughParts', 'design.xsignals']) {
      expect(commands.get(id), id).toBeTruthy();
      expect(menu, id).toContain(id);
    }
    expect(commands.get('reports.measurePath')!.label).toBe('Measure Path Between Pads');
    expect(EXPORTERS.map((e) => e.label)).toEqual(expect.arrayContaining(['KiCad Project (KiCad 8 and later)', 'KiCad Project (KiCad 7)', 'KiCad Project (KiCad 6)', 'EAGLE Design Files (EAGLE 6 and 7)']));
  });

  it('the Features page, the README and llms.txt tell of it, and the What\'s New page opens with it', () => {
    const site = renderSite(given) as [string, string][];
    const features = text(pageOf(site, 'features/index.html'));
    for (const word of ['A length tuning stays one object', 'Reports › Measure Path Between Pads', 'xSignals', 'series parts']) expect(features, word).toContain(word);
    const pcb = (FEATURES as { id: string; p: string[] }[]).find((x) => x.id === 'pcb')!;
    expect(pcb.p.join(' ')).toContain('a Length or a Matched Lengths rule that names them checks it');
    // The corner tools stay off the strip (tests/release222.test.ts); nothing here names another program's lack
    expect(features).not.toMatch(/unlike|no other|the only/i);
    const newsPage = text(pageOf(site, 'whats-new/index.html'));
    expect(newsPage.indexOf('26.232')).toBeGreaterThanOrEqual(0);
    expect(newsPage.indexOf('26.232')).toBeLessThan(newsPage.indexOf('26.228'));
    for (const word of ['length between two pads', 'xSignals']) { expect(llms, word).toContain(word); expect(readme, word).toContain(word); }
  });
});
