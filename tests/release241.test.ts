/**
 * 26.241, R26 released: What's New opens with it and tells of the eight builds it closes (the pour
 * order and the tuning points of 26.233, glTF and VRML of 26.234, IDF of 26.235, the picture of
 * 26.236, the 3D PDF of 26.237 with its faces' pictures of 26.238 and its views of 26.240, the
 * models that come with their footprints of 26.239 and 26.240), its pictures are there, and the
 * website, the README and llms.txt name what was added in the program's own words.
 *
 * What the entry says was checked is what was: nothing in it says the 3D PDF was seen in a reader
 * that plays 3D, because no such reader runs where this is built.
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
import { OUTPUT_KINDS } from '../src/formats/altium/outjob';
import { OUTPUT_KINDS as CLI_KINDS } from '../src/cli/run';
import { PDF3D_VIEWS } from '../src/formats/u3d';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.241', sha256: 'ab'.repeat(32), mb: '14.3', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const pageOf = (site: [string, string][], f: string) => site.find(([n]) => n === f)![1];

describe('the release itself (26.241, R26)', () => {
  const entry = news.releases.find((r) => r.version === '26.241')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('What\'s New has it after 26.232 with nothing between: eight items, five pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(26);
    const at = news.releases.findIndex((r) => r.version === '26.241');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(news.releases[at + 1]!.version).toBe('26.232');
    for (const v of ['26.233', '26.234', '26.235', '26.236', '26.237', '26.238', '26.239', '26.240']) expect(news.releases.some((r) => r.version === v), v).toBe(false);
    expect(entry.items.length).toBe(8);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['whats-new/26.241-pdf3d.webp', 'whats-new/26.241-picture.webp', 'whats-new/26.241-gltf.webp', 'whats-new/26.241-models.webp', 'whats-new/26.241-pour-order.webp']);
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    for (const word of ['File › Export › PDF3D', 'U3D', 'byte for byte', 'media9', 'a picture of the board in its place', 'File › Export › 3D Picture...', 'glTF 3D', 'VRML 3D', 'Khronos validator', 'IDF 3D', 'IDF 3.0',
      'Update PCB Document', 'Make PCB Library', 'Bring to front', 'Send to back', 'Smallest First', 'IsThruPin', 'IsSMTPin', '0,5mm']) expect(all, word).toContain(word);
    // What was checked is said; that a reader played the model is not
    const pdf = entry.items[0]!.text;
    expect(pdf).toContain('Checked here:');
    expect(pdf).toContain("but for the pictures' own JPEG data");
    expect(pdf).toMatch(/for a reader that plays 3D in PDFs, as Adobe Acrobat Reader does once 3D content is allowed there/);
    expect(all).not.toMatch(/opened in (Adobe )?Acrobat|seen in (Adobe )?Acrobat|tested in (Adobe )?Acrobat|works in (Adobe )?Acrobat/i);
    // The picture of the page says what kind of reader shows it so
    expect(pictures[0]!.alt).toContain('as a reader that plays no 3D shows it');
    expect(pictures[2]!.alt).toContain('three.js');
  });

  it('what the entry names is in the program: the commands, their places in the menus, the output kinds, the views', () => {
    const flat = (specs: unknown[]): string[] => specs.flatMap((s) => (Array.isArray(s) ? (Array.isArray(s[1]) ? flat(s[1] as unknown[]) : [String(s[1])]) : []));
    const menu = flat(MENUBAR.pcb as unknown[]);
    for (const [id, label] of [['file.exportPdf3d', 'PDF3D'], ['file.exportPicture3d', '3D Picture'], ['file.exportGltf', 'glTF 3D'], ['file.exportVrml', 'VRML 3D'], ['file.exportIdf', 'IDF 3D'], ['design.makePcbLib', 'Make PCB Library']] as const) {
      expect(commands.get(id)?.label, id).toBe(label);
    }
    for (const id of ['ad:PCB:BringPolygonsToFront', 'ad:PCB:SendPolygonsToBack', 'design.makePcbLib']) expect(commands.get(id), id).toBeTruthy();
    expect(menu).toContain('design.makePcbLib');
    const kinds = OUTPUT_KINDS.flatMap((k) => k.types.map((t) => `${k.category}:${t[0]}`));
    expect(kinds).toEqual(expect.arrayContaining(['Documentation:PDF3D', 'Export:ExportVRML', 'Export:ExportGLTF', 'Export:ExportIDF']));
    for (const k of ['pdf3d', 'gltf', 'vrml', 'idf']) expect(CLI_KINDS[k], k).toBeTruthy();
    expect(PDF3D_VIEWS.map((v) => v.name)).toEqual(['Isometric', 'Top', 'Bottom', 'Front', 'Back', 'Left', 'Right']);
  });

  it('the Features page, the README and llms.txt tell of it, and the What\'s New page opens with it', () => {
    const site = renderSite(given) as [string, string][];
    const features = text(pageOf(site, 'features/index.html'));
    for (const word of ['glTF and VRML', 'IDF pair', 'File › Export › 3D Picture', 'File › Export › PDF3D', 'for a reader that plays 3D in PDFs', 'brings the STEP models of its bodies onto the board']) expect(features, word).toContain(word);
    const three = (FEATURES as { id: string; p: string[] }[]).find((x) => x.id === '3d')!;
    expect(three.p.length).toBe(3);
    // Nothing names another program's lack, and nothing says a reader was seen playing the PDF
    expect(features).not.toMatch(/unlike|no other|the only/i);
    expect(`${features} ${llms} ${readme}`).not.toMatch(/(opened|seen|tested|works) in (Adobe )?Acrobat/i);
    const home = text(pageOf(site, 'index.html'));
    expect(home).toContain('export as STEP, glTF, VRML, IDF and 3D PDF');
    expect(site.map(([, html]) => text(html)).some((t) => t.includes('boards written as STEP, STL, glTF, VRML, IDF and 3D PDF (U3D)'))).toBe(true);
    const newsPage = text(pageOf(site, 'whats-new/index.html'));
    expect(newsPage.indexOf('26.241')).toBeGreaterThanOrEqual(0);
    expect(newsPage.indexOf('26.241')).toBeLessThan(newsPage.indexOf('26.232'));
    for (const word of ['PDF3D', 'glTF', 'IDF', 'STEP models']) { expect(llms, word).toContain(word); expect(readme, word).toContain(word); }
    expect(llms).toContain('Pour order');
  });
});
