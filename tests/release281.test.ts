/**
 * 26.281 released: What's New opens with the Component Builder in one step and the blocks from a datasheet, its pictures are
 * there, and the guide goes by the names the windows have.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: the website's generator is plain JavaScript (website/site.mjs)
import { webpSize } from '../website/site.mjs';
import news from '../public/whats-new.json';
import { GUIDE_CHAPTERS as GUIDE } from '../src/help/guide';
import { BLOCKS } from '../src/design/blocks';
import { EXAMPLES } from '../src/design/examples';
import { MADE } from '../src/design/made';
import { BLOCK_EXT } from '../src/design/own';

const { existsSync, readFileSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:fs') as {
  existsSync(p: string): boolean; readFileSync(p: string, enc?: 'utf8'): Uint8Array & string };
const text = (p: string): string => readFileSync(p, 'utf8');

describe('the release itself (26.281)', () => {
  const entry = news.releases.find((r) => r.version === '26.281')! as { version: string; title: string; items: { text: string; image?: string; alt?: string }[] };
  const all = `${entry.title} ${entry.items.map((i) => `${i.text} ${i.alt ?? ''}`).join(' ')}`, guide = JSON.stringify(GUIDE);
  const builder = text('src/app/dialogs/AiBuilder.tsx'), window = text('src/app/dialogs/BlockBuilder.tsx'), panel = text('src/app/panels/DesignBuilderPanel.tsx');

  it('What\'s New has it straight after 26.280: five items, three pictures of the size the log shows', () => {
    const at = news.releases.findIndex((r) => r.version === '26.281');
    expect(news.releases[at + 1]!.version).toBe('26.280'); expect(entry.items.length).toBe(5);
    const pictures = entry.items.filter((i) => i.image);
    expect(pictures.map((i) => i.image)).toEqual(['builder', 'block', 'weather-station'].map((n) => `whats-new/26.281-${n}.webp`));
    for (const i of pictures) { expect(existsSync(`public/${i.image}`), i.image).toBe(true); expect(webpSize(readFileSync(`public/${i.image}`)), i.image).toEqual({ w: 1180, h: 760 }); expect((i.alt ?? '').length).toBeGreaterThan(80); }
    expect(all).not.toMatch(/[–—]|\bAltium\b|\bProtel\b|\bAD\b|\bKD\b/);
  });
  it('the numbers it gives are the program\'s', () => {
    expect(BLOCKS.length).toBe(41); expect(MADE.length).toBe(10); expect(EXAMPLES.length).toBe(17);
    expect(all).toContain('Ten more circuits come with the program, forty-one in all');
    for (const n of ['Weather Station', 'RS-232 to Wi-Fi']) { expect(EXAMPLES.some((e) => e.name === n), n).toBe(true); expect(all).toContain(n); }
  });
  it('the Component Builder has one button, and the guide says so', () => {
    expect(builder).toContain('Create Selected'); expect(guide).toContain('**Create Selected**'); expect(all).toContain('Create Selected');
    for (const old of ['Create Footprints', 'Create Symbols', 'Select None']) { expect(builder, old).not.toContain(old); expect(guide, old).not.toMatch(new RegExp(`\\*\\*${old}\\*\\*[^"]*ticked variant`)); }
  });
  it('the blocks from a datasheet go by one name everywhere, and are said to be compared before they are kept', () => {
    for (const n of ['Block From a Datasheet', 'Keep the Block', 'I have compared it with the datasheet']) { expect(window, n).toContain(n); expect(guide, n).toContain(n); }
    for (const t of [panel, all]) expect(t).toContain('Block From a Datasheet'); expect(BLOCK_EXT).toBe('.kblock'); expect(guide).toContain('.kblock');
    expect(text('website/site.mjs')).toContain('You compare the two, and only then is it used.'); expect(text('public/llms.txt')).toContain('compared by the user before it is kept');
  });
});
