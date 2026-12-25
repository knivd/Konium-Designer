/**
 * 26.271, R32 and R33 released: What's New opens with it (routing to an impedance, supply pins by
 * way of their capacitors, equal lengths; to KiCad and back; part rotations; boards turned in a
 * panel), its pictures are there, and the website, llms.txt, the User Guide and the windows say
 * the same things by the same names.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import { STAGE } from '../src/core/release';
import news from '../public/whats-new.json';
import llms from '../public/llms.txt?raw';
import site from '../website/site.mjs?raw';
import releases from '../docs/RELEASES.md?raw';
import wizard from '../src/app/dialogs/ExportWizard.tsx?raw';
import panelise from '../src/app/dialogs/Panelise.tsx?raw';
import commands from '../src/app/outputCommands.ts?raw';
import strategies from '../src/app/dialogs/AutoTools.tsx?raw';
import schema from '../src/app/settingsSchema.ts?raw';
import { ZEROS } from '../src/model/partRotations';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): string & Uint8Array };

describe('the release itself (26.271, R32 and R33)', () => {
  const entry = news.releases.find((r) => r.version === '26.271')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`;

  it('What\'s New has it straight after 26.267: nineteen items, six pictures of the size the log shows', () => {
    expect(STAGE).toBeGreaterThanOrEqual(33);
    const at = news.releases.findIndex((r) => r.version === '26.271');
    expect(news.releases[at + 1]!.version).toBe('26.267');
    expect(entry.items.length).toBe(19);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['impedance', 'supply', 'lengths', 'kicad', 'rotations', 'panel'].map((n) => `whats-new/26.271-${n}.webp`));
    for (const i of pictures) {
      expect(existsSync(`public/${i.image}`), i.image).toBe(true);
      expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 });
      expect((i.alt ?? '').length).toBeGreaterThan(40);
    }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the tick, the window and the choices go by one name in What\'s New, the windows and the guide', () => {
    const guide = JSON.stringify(GUIDE);
    for (const t of [all, wizard, guide, site, llms]) expect(t).toContain('Way back');
    for (const t of [all, commands, guide, site]) expect(t).toContain('Part Rotations');
    for (const z of ZEROS) expect(guide).toContain(`**${z.label}**`);
    expect(panelise).toContain('Turned By 180°'); expect(guide).toContain('Turned By 180°');
  });
  it('the options go by one name in What\'s New, the window, Preferences and the guide', () => {
    const guide = JSON.stringify(GUIDE);
    for (const n of ['Supply Pins by Way of Their Capacitors', 'Make Lengths Equal']) for (const [where, t] of [['log', all], ['window', strategies], ['Preferences', schema], ['guide', guide]] as const) expect(t, `${n} in the ${where}`).toContain(n);
    for (const n of ['**Impedances.**', '**Lengths.**', '**Supply pins**']) expect(guide).toContain(n);
  });
  it('the website and llms.txt tell of it, and docs/RELEASES.md has the stage', () => {
    for (const t of [site, llms]) for (const w of [/every other row, column or board/, /[Aa] plan can ask for an impedance/, /by way of the capacitor beside it/]) expect(t).toMatch(w);
    expect(releases).toContain('## R33 (STAGE = 33): to KiCad and back, and assembly, public from 26.271');
    expect(releases).toContain('## R32 (STAGE = 33): high-speed routing, public from 26.271');
  });
});
