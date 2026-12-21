/**
 * 26.229: the versions the exports are written for are named where the program is described: the
 * website's Formats table and its KiCad and EAGLE guides, the README and the summary for programs.
 * (26.229 was an intermediate build: What's New tells of it with the release that follows R25a.)
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { TOOLS } from '../website/site.mjs';
// @ts-expect-error: the website's guides are plain JavaScript (website/guides.mjs)
import { GUIDES } from '../website/guides.mjs';
import { STAGE } from '../src/core/release';
import { EXPORTERS } from '../src/formats/exporters';
import { HELP } from '../src/cli/run';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import readme from '../README.md?raw';

describe('the versions written are named (26.229)', () => {
  it('an intermediate build: the stage and What\'s New are as the last release left them; the types are in the wizard and the tool', () => {
    expect(STAGE).toBeGreaterThanOrEqual(25);
    expect(news.releases.some((r) => r.version === '26.229')).toBe(false);
    for (const label of ['KiCad Project (KiCad 8 and later)', 'KiCad Project (KiCad 7)', 'KiCad Project (KiCad 6)', 'EAGLE Design Files (EAGLE 6 and 7)']) expect(EXPORTERS.some((e) => e.label === label), label).toBe(true);
    for (const id of ['kicad', 'kicad7', 'kicad6', 'eagle', 'eagle7']) expect(HELP, id).toMatch(new RegExp(`\\b${id}\\b`));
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
