/**
 * 26.222, R24 released: the website's home page says what the program has beside the other
 * maker's product only where that maker's own documentation says it, with the page linked; the
 * release's What's New entry and pictures; the README's opening.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { CHECKED_ALTIUM, MORE, SOURCES, renderSite } from '../website/site.mjs';
import { STAGE } from '../src/core/release';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import manifestText from '../public/manifest.webmanifest?raw';

// (the file system by the runtime's own module: the project has no Node type declarations)
const { existsSync, readFileSync, statSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc: 'utf8'): string; statSync(p: string): { size: number } };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const site = renderSite({ version: '26.222', sha256: 'ab'.repeat(32), mb: '13.3', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured }) as [string, string][];
const home = site.find(([f]) => f === 'index.html')![1];
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const LINE = 'Open-source multimodal advanced EDA for PCB design. Feels like home';

describe('the home page\'s headline and its proof (26.222)', () => {
  const more = home.slice(home.indexOf('<section id="more">'), home.indexOf('<section class="band" id="free">'));
  const items = (MORE as { h: string; k: string; a: string }[]);
  const altium = Object.entries(SOURCES as Record<string, string>).filter(([k]) => k.startsWith('altium'));

  it('the headline, the program\'s name over it, and the page\'s title and description as the author worded them', () => {
    expect(text(home)).toContain('Your Altium projects, and more than Altium. No licence. No subscription.');
    expect(home).toContain('<p class="hero-name">Konium Designer</p>');
    expect(home).toContain(`<title>Konium Designer: ${LINE}</title>`);
    expect(home).toMatch(new RegExp(`<meta name="description" content="${LINE.replace(/[.]/g, '\\.')}: `));
    // What multimodal means is said on the page
    expect(text(home)).toMatch(/multimodal EDA for PCB design: the schematic, the board, 3D, the enclosure, simulation and analysis are modes of one program/);
    expect(JSON.parse(manifestText).description).toContain(LINE);
    expect(llms.split('\n')[2]).toContain('Open-source multimodal advanced EDA for PCB design');
  });

  it('nothing has to be installed, so the first button opens the program; installing and the one file follow', () => {
    const actions = /<p class="actions">([\s\S]*?)<\/p>/.exec(home)![1]!;
    expect([...actions.matchAll(/<a class="([^"]+)" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2], m[3]])).toEqual([
      ['btn primary', 'app/', 'Open Konium Designer'], ['btn install', 'app/?install', 'Install it as an app'], ['btn', 'download/#file', 'Download as one file']]);
  });

  it('five things, each beside a page of the other maker\'s own documentation, every page of the list used, and how it was checked', () => {
    expect(items.length).toBe(5);
    expect(altium.length).toBe(7);
    for (const [, url] of altium) expect(url).toMatch(/^https:\/\/www\.altium\.com\/documentation\//);
    for (const m of items) {
      expect(m.a, m.h).toMatch(/href="https:\/\/www\.altium\.com\/documentation\//);
      // What the program does carries no word of the other product; what is said of that product is in the cited half alone
      expect(m.k, m.h).not.toMatch(/Altium/);
      expect(more).toContain(`<h3>${m.h}</h3>`);
    }
    for (const [k, url] of altium) expect(items.some((m) => m.a.includes(`href="${url}"`)), k).toBe(true);
    expect(text(more)).toContain(`The pages were read in ${CHECKED_ALTIUM}.`);
    expect(CHECKED_ALTIUM).toBe('December 2026');
    expect(text(more)).toContain('"More" is this list.');
  });

  it('what was not found in that documentation is not said: corners, copper balance, the parts library, price', () => {
    expect(text(more)).not.toMatch(/fillet|chamfer|copper balanc|parts library|price|costs?\b|[$€£]/i);
    // …and nothing is claimed in words of degree
    expect(text(more)).not.toMatch(/\bbetter\b|\bbest\b|\bfaster\b|\bonly\b.*\bEDA\b|\bunlike\b/i);
  });
});

describe('the release itself (26.222, R24)', () => {
  // (the release's own entry: later releases stand before it)
  const entry = news.releases.find((r) => r.version === '26.222')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('the stage is on, and What\'s New opens with it: seven items, four pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(24);
    expect(entry.version).toBe('26.222');
    expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.222-push.webp', 'whats-new/26.222-impedance.webp', 'whats-new/26.222-models.webp', 'whats-new/26.222-balance.webp']);
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect((i.alt ?? '').length).toBeGreaterThan(40); }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    for (const word of ['Push Obstacles', 'Delay Units', 'By The Field Solver', 'VDMOS', 'POLY', 'Instructions', 'Copper Balance', 'Fillet Selected Corners']) expect(all, word).toContain(word);
  });

  it('the README opens with a picture and a clip, the problem and six lines, then the note that AI wrote the code; the rest as it was', () => {
    const readme = readFileSync('README.md', 'utf8');
    const at = (s: string) => { const i = readme.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    const order = [at('# Konium Designer'), at('](website/img/pcb-editor.webp)'), at('](docs/readme/clip.webp)'), at('**The problem:**'), at('> **Yes, AI wrote this code.**'), at('- **Run it:**'), at('for hobby, learning and other non-commercial work'), at('not a replacement for Altium Designer')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const pitch = readme.slice(order[3], order[4]);
    expect(pitch.split('\n').filter((l: string) => l.startsWith('- ')).length).toBe(6);
    for (const f of ['website/img/pcb-editor.webp', 'docs/readme/clip.webp']) expect(existsSync(f), f).toBe(true);
    // (a clip small enough to live in the repository)
    expect(statSync('docs/readme/clip.webp').size).toBeLessThan(1_500_000);
    expect(existsSync('tests/tools/readmeClip.py')).toBe(true);
  });
});
