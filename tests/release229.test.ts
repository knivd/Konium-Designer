/**
 * 26.229, public: exports that the older versions of KiCad and EAGLE open. What's New opens with
 * it and its two pictures are there; the website, the README and the summary for programs name the
 * versions written; the stage is the one it was.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { TOOLS, webpSize } from '../website/site.mjs';
// @ts-expect-error: the website's guides are plain JavaScript (website/guides.mjs)
import { GUIDES } from '../website/guides.mjs';
import { STAGE } from '../src/core/release';
import { EXPORTERS } from '../src/formats/exporters';
import { HELP } from '../src/cli/run';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import readme from '../README.md?raw';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

describe('the release itself (26.229)', () => {
  const entry = news.releases[0]! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('What\'s New opens with it: six items, two pictures; the stage is unchanged', () => {
    expect(STAGE).toBe(25);
    expect(entry.version).toBe('26.229');
    expect(news.releases.length).toBe(41);
    expect(entry.items.length).toBe(6);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.229-export-wizard.webp', 'whats-new/26.229-kicad.webp']);
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    // Every type the entry names is one the wizard lists, and every word for the command line one the tool takes
    for (const label of ['KiCad Project (KiCad 8 and later)', 'KiCad Project (KiCad 7)', 'KiCad Project (KiCad 6)', 'EAGLE Design Files (EAGLE 6 and 7)']) {
      expect(all, label).toContain(label);
      expect(EXPORTERS.some((e) => e.label === label), label).toBe(true);
    }
    for (const id of ['kicad', 'kicad7', 'kicad6', 'eagle', 'eagle7']) { expect(all, id).toMatch(new RegExp(`\\b${id}\\b`)); expect(EXPORTERS.some((e) => e.id === id), id).toBe(true); expect(HELP, id).toMatch(new RegExp(`\\b${id}\\b`)); }
    // What was checked is said as it was: the KiCad versions run, and that no EAGLE was
    for (const v of ['6.0.2', '7.0.11', '8.0.9', '9.0.9', '10.0.9']) expect(all, v).toContain(v);
    expect(all).toContain('No EAGLE could be run');
    expect(existsSync('tests/tools/kicadOpen.py')).toBe(true);
  });

  it('the website\'s Formats table and its KiCad and EAGLE guides name the versions written', () => {
    const row = (t: string) => (TOOLS as string[][]).find((r) => r[0] === t)!;
    expect(row('KiCad')[2]).toBe('Files for KiCad 8 and later, for KiCad 7 or for KiCad 6');
    expect(row('EAGLE')[2]).toBe('Files for EAGLE 9 and Fusion, or for EAGLE 6 and 7');
    const guides = GUIDES as { slug: string; description: string; lead: string; exports?: string[][] }[];
    const kicad = guides.find((g) => (g.exports ?? []).some((e) => e[0] === 'KiCad Project (KiCad 8 and later)'))!;
    const eagle = guides.find((g) => (g.exports ?? []).some((e) => e[0] === 'EAGLE Design Files (EAGLE 9, Fusion)'))!;
    expect(kicad.exports!.map((e) => e[0])).toEqual(['KiCad Project (KiCad 8 and later)', 'KiCad Project (KiCad 7) and (KiCad 6)']);
    expect(eagle.exports!.map((e) => e[0])).toEqual(['EAGLE Design Files (EAGLE 9, Fusion)', 'EAGLE Design Files (EAGLE 6 and 7)']);
    for (const g of [kicad, eagle]) expect(`${g.description} ${g.lead} ${g.exports!.flat().join(' ')}`).not.toMatch(/[–—]/);
    expect(kicad.lead).toContain('for KiCad 8 and later, for KiCad 7 or for KiCad 6');
    expect(eagle.lead).toContain('for EAGLE 9 and Fusion or for EAGLE 6 and 7');
  });

  it('the README and the summary for programs say the same', () => {
    expect(readme.replace(/\s+/g, ' ')).toContain('a KiCad project (for KiCad 8 and later, for KiCad 7 or for KiCad 6)');
    expect(readme.replace(/\s+/g, ' ')).toContain('EAGLE (for EAGLE 9, or for EAGLE 6 and 7)');
    expect(llms).toContain('KiCad files (for KiCad 8 and later, for KiCad 7 or for KiCad 6)');
    expect(llms).toContain('for EAGLE 9 and Fusion or for EAGLE 6 and 7');
  });
});
