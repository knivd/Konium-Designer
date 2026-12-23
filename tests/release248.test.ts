/**
 * 26.248, R28 released: What's New opens with it and tells of the three builds it closes (scripts
 * and colour themes as add-ons, 26.246; component libraries and taking one out, 26.247; the
 * public pages and the first eight, 26.248), its pictures are there, and the website, the README
 * and llms.txt name what was added in the program's own words.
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
import service from '../cloudflare/library/README.md?raw';
import '../src/app/commands';
import { commands } from '../src/core/commands';
import { PANELS } from '../src/app/dock/panels';
import { FIRST_ADDONS } from '../src/model/starter/addons';
import { ADDON_LICENCE } from '../src/model/addons';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

const measured = { speed: speedKept, trips: tripsKept, sim: simKept };
const given = { version: '26.248', sha256: 'ab'.repeat(32), mb: '14.4', releases: news.releases, size: () => ({ w: 1180, h: 760 }), measured };
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const pageOf = (site: [string, string][], f: string) => site.find(([n]) => n === f)![1];

describe('the release itself (26.248, R28)', () => {
  const entry = news.releases.find((r) => r.version === '26.248')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };

  it('What\'s New has it straight after 26.245: seven items, five pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(28);
    const at = news.releases.findIndex((r) => r.version === '26.248');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(news.releases[at + 1]!.version).toBe('26.245');
    for (const v of ['26.246', '26.247']) expect(news.releases.some((r) => r.version === v), v).toBe(false);
    expect(entry.items.length).toBe(7);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['add-ons', 'read-script', 'library', 'theme', 'publish'].map((n) => `whats-new/26.248-${n}.webp`));
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
    expect(all).not.toMatch(/\b20[0-3]\d\b/);
    for (const word of ['Tools › Add-ons', 'Tools › Scripts', 'in the sandbox, with no network and no files', 'Place › Part', 'Tools › Parts', 'nothing updates by itself', 'CC0 1.0', 'konium.app/parts/add-ons', 'checked by nobody but their authors']) expect(all, word).toContain(word);
  });

  it('what the entry says of the first add-ons and of the program is so', () => {
    expect(entry.items[0]!.text).toContain('The first eight, five scripts and three colour themes, are Konium Designer\'s own.');
    expect([FIRST_ADDONS.filter((a) => a.kind === 'script').length, FIRST_ADDONS.filter((a) => a.kind === 'theme').length]).toEqual([5, 3]);
    expect(ADDON_LICENCE).toBe('CC0-1.0');
    expect(commands.get('tools.addons')?.label).toBe('Add-ons...');
    expect(PANELS.find((p) => p.id === 'addons')?.category('pcb')).toBe('System');
  });

  it('the Features page, the home page, the README, llms.txt and the service\'s own README tell of it', () => {
    const site = renderSite(given) as [string, string][];
    const features = text(pageOf(site, 'features/index.html'));
    for (const word of ['Add-ons: scripts, libraries and colour themes', 'Tools › Add-ons', 'konium.app/parts/add-ons', 'Nobody checks an add-on but its author']) expect(features, word).toContain(word);
    const addons = (FEATURES as { id: string; p: string[] }[]).find((x) => x.id === 'addons')!;
    expect(addons.p.length).toBe(3);
    expect(addons.p.join(' ')).not.toMatch(/unlike|no other|the only|Altium|KiCad/i);
    expect(text(pageOf(site, 'index.html'))).toContain('Add-ons: scripts, component libraries and colour themes from the library, installed from inside the program.');
    expect(text(pageOf(site, 'whats-new/index.html'))).toContain('26.248');
    for (const word of ['Tools › Add-ons', '.konium-theme.json', 'https://konium.app/parts/add-ons', 'CC0 1.0']) expect(llms, word).toContain(word);
    for (const word of ['**Add-ons.**', '`addons/`', 'cloudflare/library']) expect(readme, word).toContain(word);
    for (const word of ['addons/index.json', 'library.SchLib', '"addons": true']) expect(service, word).toContain(word);
  });
});
