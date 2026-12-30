/**
 * 26.228, R25 released: What's New opens with it and its pictures are there; the website has the
 * command-line tool on its Install page with the file's own size and checksum, tells of what the
 * stage added, and says nothing it has no ground for.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { FAQ, FEATURES, renderSite, webpSize } from '../website/site.mjs';
import { STAGE } from '../src/core/release';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import { HELP } from '../src/cli/run';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.228', sha256: 'ab'.repeat(32), mb: '14.2', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const pageOf = (site: [string, string][], f: string) => site.find(([n]) => n === f)![1];

describe('the release itself (26.228, R25)', () => {
  const entry = news.releases.find((r) => r.version === '26.228')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('the stage is on, and What\'s New opens with it: seven items, six pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(25);
    expect(entry.version).toBe('26.228');
    expect(news.releases.length).toBeGreaterThanOrEqual(40);
    expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.228-cli.webp', 'whats-new/26.228-pdf.webp', 'whats-new/26.228-ibom.webp', 'whats-new/26.228-panelise.webp', 'whats-new/26.228-panel.webp', 'whats-new/26.228-sheet-script.webp']);
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    for (const word of ['konium-cli.mjs', 'Node 22', 'Smart PDF', 'Interactive BOM', 'Files For JLCPCB', 'Files For PCBWay', 'Panelise Board', 'mouse bites', 'V-cuts', 'Tools › Scripts', 'Write with AI']) expect(all, word).toContain(word);
    // Every command the entry names is one the tool has
    for (const c of ['outputs', 'outjob', 'erc', 'drc', 'convert', 'info', 'panel', 'run']) { expect(all, c).toMatch(new RegExp(`\\b${c}\\b`)); expect(HELP, c).toMatch(new RegExp(`^  ${c} `, 'm')); }
  });

  it('the Install page has the command-line tool with the size and checksum it is given, and no such section without a tool', () => {
    const cli = { sha256: 'cd'.repeat(32), mb: '6.1' };
    const page = pageOf(renderSite({ ...given, cli }) as [string, string][], 'download/index.html');
    const part = page.slice(page.indexOf('<section id="cli">'), page.indexOf('<section id="tab">'));
    expect(part).toContain('href="konium-cli.mjs" download="konium-cli.mjs"');
    expect(part).toContain(`<code class="hash">${cli.sha256}</code>`);
    expect(text(part)).toContain('6.1 MB. Version 26.228.');
    expect(text(part)).toContain('Node 22 or later');
    // The lines it gives are lines the tool takes
    const lines = [...part.matchAll(/<code>node konium-cli\.mjs ([^<]+)<\/code>/g)].map((m) => m[1]!.split(' ')[0]!);
    expect(lines).toEqual(['outputs', 'outputs', 'drc', 'panel', 'trace', 'compare', 'skill', '--help']);
    for (const c of lines.filter((l) => !l.startsWith('-'))) expect(HELP, c).toMatch(new RegExp(`^  ${c} `, 'm'));
    expect(pageOf(renderSite(given) as [string, string][], 'download/index.html')).not.toContain('id="cli"');
  });

  it('the Features page, the FAQ and llms.txt tell of what the stage added, in the program\'s own words', () => {
    const site = renderSite({ ...given, cli: { sha256: 'cd'.repeat(32), mb: '6.1' } }) as [string, string][];
    const features = text(pageOf(site, 'features/index.html'));
    for (const word of ['Files For JLCPCB', 'Files For PCBWay', 'Tools › Panelise Board', 'interactive BOM', 'PDF files are written by the program itself', 'The command-line tool', 'schematic sheet']) expect(features, word).toContain(word);
    const f = (FEATURES as { id: string; img?: string; p: string[] }[]).find((x) => x.id === 'commandline')!;
    expect(f.img).toBe('whats-new/26.228-cli.webp');
    const faq = (FAQ as { id: string; q: string; a: string[] }[]).find((x) => x.id === 'build-server')!;
    expect(faq.q).toBe('Can it make my fabrication files on a build server?');
    expect(faq.a.join(' ')).toContain('href="../download/#cli"');
    for (const word of ['Files For JLCPCB', 'Tools › Panelise Board', 'Interactive BOM', 'konium-cli.mjs', 'schematic sheet']) expect(llms, word).toContain(word);
    // Nothing here is set beside another maker's product, and nothing is promised
    const added = `${f.p.join(' ')} ${faq.a.join(' ')}`;
    expect(added.length).toBeGreaterThan(600);
    expect(added).not.toMatch(/\b(KiCad|Altium|faster than|better than|soon|planned|will be)\b/);
  });

  it('the README has the command-line tool, with lines the tool takes', () => {
    const readme = readFileSync('README.md', 'utf8') as string;
    const part = readme.slice(readme.indexOf('## The command-line tool'), readme.indexOf('## Run from source'));
    expect(part.length).toBeGreaterThan(400);
    const cmds = [...part.matchAll(/^node konium-cli\.mjs (\S+)/gm)].map((m) => m[1]!);
    expect(cmds).toEqual(['outputs', 'outputs', 'drc', 'convert', 'panel', 'run', '--help']);
    for (const c of cmds.filter((l) => !l.startsWith('-'))) expect(HELP, c).toMatch(new RegExp(`^  ${c} `, 'm'));
  });
});
