/**
 * 26.260, R29 released: What's New opens with it and tells of the eleven builds it closes (more
 * formats, 26.249 to 26.259), its pictures are there, and the website, the README, llms.txt and the
 * provenance notes name every format that was added, as the wizards have them.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { FEATURES, TOOLS, renderSite, webpSize } from '../website/site.mjs';
import { STAGE } from '../src/core/release';
import speedKept from '../docs/measurements/speed.json';
import tripsKept from '../docs/measurements/trips.json';
import simKept from '../docs/measurements/sim.json';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import readme from '../README.md?raw';
import provenance from '../docs/PROVENANCE.md?raw';
import { IMPORTERS } from '../src/formats/importers';
import { EXPORTERS } from '../src/formats/exporters';
import '../src/app/commands';
import { commands } from '../src/core/commands';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.260', sha256: 'ab'.repeat(32), mb: '14.4', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const pageOf = (site: [string, string][], f: string) => site.find(([n]) => n === f)![1];
const NEW = ['Proteus', 'LTspice', 'gEDA', 'P-CAD', 'CADSTAR', 'CircuitStudio', 'CircuitMaker', 'SOLIDWORKS PCB'];

describe('the release itself (26.260, R29)', () => {
  const entry = news.releases.find((r) => r.version === '26.260')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;

  it('What\'s New has it straight after 26.248: eight items, four pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(29);
    const at = news.releases.findIndex((r) => r.version === '26.260');
    expect(news.releases[at + 1]!.version).toBe('26.248');
    for (let v = 249; v < 260; v++) expect(news.releases.some((r) => r.version === `26.${v}`), String(v)).toBe(false);
    expect(entry.items.length).toBe(8);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['import-wizard', 'ltspice', 'circuitstudio', 'svg'].map((n) => `whats-new/26.260-${n}.webp`));
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    expect(all).not.toMatch(/\b20[0-3]\d\b/);
  });

  it('it names every format added, and the wizards and menus have them', () => {
    for (const n of [...NEW, 'Lepton EDA', 'Fabmaster', 'GenCAD', 'SVG', '.CSPcbDoc', '.CMPcbDoc', '.SWPcbDoc']) expect(all, n).toContain(n);
    const added = ['proteus', 'ltspice', 'geda', 'pcad', 'cadstar', 'sisters', 'fabmaster'];
    for (const id of added) expect(IMPORTERS.some((x) => x.id === id), id).toBe(true);
    expect(entry.items[0]!.text).toContain('has seven more kinds of files');
    expect(EXPORTERS.some((x) => x.id === 'gencad')).toBe(true);
    expect(commands.get('file.exportSvg')?.label).toBe('Export SVG...');
    expect(commands.get('design.updatePcb')?.label).toBe('Update PCB Document');
  });

  it('the website, the README, llms.txt and the provenance notes tell of it', () => {
    const site = renderSite(given) as [string, string][];
    const features = text(pageOf(site, 'features/index.html')), formats = text(pageOf(site, 'formats/index.html')), home = text(pageOf(site, 'index.html')), faq = text(pageOf(site, 'faq/index.html'));
    const section = (FEATURES as { id: string; p: string[] }[]).find((x) => x.id === 'import')!;
    expect(section.p.join(' ')).not.toMatch(/unlike|no other|the only/i);
    for (const n of NEW) for (const [where, t] of [['features', features], ['formats', formats], ['home', home], ['faq', faq], ['README', readme], ['llms', llms], ['provenance', provenance]] as const) expect(t, `${where}: ${n}`).toContain(n);
    const tools = (TOOLS as string[][]).map((r) => r[0]);
    expect(tools).toEqual(expect.arrayContaining(['Proteus', 'LTspice', 'gEDA and Lepton EDA', 'P-CAD', 'CADSTAR', 'CircuitStudio, CircuitMaker and SOLIDWORKS PCB', 'Fabmaster', 'GenCAD']));
    for (const w of ['File › Export SVG', 'GenCAD 1.4']) expect(llms, w).toContain(w);
    expect(text(pageOf(site, 'whats-new/index.html'))).toContain('26.260');
    // Every extension the tables give is one the importers take
    const exts = IMPORTERS.flatMap((x) => x.exts.map((e: string) => e.toLowerCase().replace(/^\./, '')));
    for (const [tool, reads] of (TOOLS as string[][]).filter((r) => NEW.some((n) => r[0]!.includes(n)))) for (const [, e] of reads!.matchAll(/\.([A-Za-z]+)\b/g)) expect(exts, `${tool}: .${e}`).toContain(e!.toLowerCase());
  });
});
