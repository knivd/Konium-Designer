/**
 * The first add-ons (26.248, R28): the scripts and colour themes Konium Designer itself publishes
 * in the library. Each passes the checks anybody's does, each script is run on the demo design or
 * on a sheet made for it, and each theme names colours the program has.
 */
import { describe, expect, it } from 'vitest';
import { FIRST_ADDONS, firstEntry } from '../src/model/starter/addons';
import { ADDON_KEY, addonIndexText, contentProblems, describedProblems, readAddon, readAddonIndex, readTheme } from '../src/model/addons';
import { runScriptCode, type ScriptRun } from '../src/cli/script';
import { snapshot } from '../src/scripting/board';
import { sheetSnapshot } from '../src/scripting/sheet';
import type { Snapshot } from '../src/scripting/runtime';
import type { SheetSnapshot } from '../src/scripting/sheetRuntime';
import { demoFiles } from '../src/formats/synthetic/demo';
import { load } from '../src/formats/registry';
import type { PcbDocument } from '../src/model/pcb';
import type { SchDocument } from '../src/model/sch';
import { compileProject } from '../src/model/compile';
import { compileOptions, projectSheets } from '../src/app/project';
import { openTarget } from '../src/cli/host';
import { memoryIo } from '../src/cli/io';
import { themeKeys } from '../src/app/themes';
import { EXAMPLES } from '../src/scripting/examples';

const code = (name: string) => FIRST_ADDONS.find((a) => a.name === name)!.text;
const demo = (name: string) => { const f = demoFiles().find((x) => x.name === name)!; return load(f.bytes, f.name); };
const board = (): Snapshot => snapshot(demo('Demo.PcbDoc') as PcbDocument, 'board', new Set());
async function sheet(): Promise<SheetSnapshot> {
  const files = memoryIo(Object.fromEntries(demoFiles().map((f) => [`work/${f.name}`, f.bytes])));
  const t = await openTarget(files, 'work');
  return sheetSnapshot(demo('Demo.SchDoc') as SchDocument, new Set(), compileProject(projectSheets(t.project), compileOptions(t.project)));
}
const done = (r: ScriptRun) => { if (r.type !== 'done') throw new Error(`${r.message} (line ${r.line})`); return r; };

describe('the first add-ons (26.248)', () => {
  it('each passes the checks anybody\'s does, under names of their own', async () => {
    const entries = [];
    for (const a of FIRST_ADDONS) {
      expect(describedProblems(a.name, a.summary), a.name).toEqual([]);
      expect(contentProblems(a.kind, a.text), a.name).toEqual([]);
      expect(EXAMPLES.some((e) => e.name === a.name)).toBe(false);
      const { entry, text } = await firstEntry(a, '26.248', '2026-12-22T18:00:00.000Z');
      expect(entry.key).toMatch(ADDON_KEY);
      expect(readAddon(entry), a.name).toEqual(entry);
      expect(new TextEncoder().encode(text).byteLength).toBe(entry.size);
      expect(`${a.name} ${a.summary}`).not.toMatch(/[–—]|Altium|KiCad/);
      entries.push(entry);
    }
    expect(entries.filter((e) => e.kind === 'script').map((e) => e.runsOn)).toEqual(['board', 'board', 'board', 'sheet', 'sheet']);
    expect(readAddonIndex(JSON.parse(addonIndexText(entries)))).toHaveLength(FIRST_ADDONS.length);
    expect(new Set(entries.map((e) => `${e.kind}/${e.key}`)).size).toBe(8);
  });

  it('the themes name colours the program has, each layer\'s copper unlike the others', () => {
    const known = new Set(themeKeys());
    for (const a of FIRST_ADDONS.filter((x) => x.kind === 'theme')) {
      const t = readTheme(a.text).theme!;
      expect(Object.keys(t.colours).filter((k) => !known.has(k)), a.name).toEqual([]);
      const copper = [1, 32, 2, 3, 4, 5].map((l) => t.layers[l]!);
      expect(new Set(copper).size, a.name).toBe(6);
    }
  });

  it('Hole sizes in use: every hole counted once, and the file the same table', async () => {
    const b = board(), r = done(await runScriptCode(code('Hole sizes in use'), b));
    const pcb = demo('Demo.PcbDoc') as PcbDocument;
    const holes = pcb.prims.filter((p) => p.kind === 'via' || (p.kind === 'pad' && (p as { hole: number }).hole > 0)).length;
    expect(r.files.map((f) => f.name)).toEqual(['Demo-holes.csv']);
    const rows = r.files[0]!.text.trim().split('\r\n').slice(1).map((l) => Number(l.split(',').at(-1)));
    expect(rows.reduce((n, x) => n + x, 0)).toBe(holes);
    expect(r.log.at(-1)).toMatch(/^\d+ different sizes?$/);
    expect(r.ops).toEqual([]);
  });

  it('Tracks thinner than a width: what is found is selected, and nothing is changed', async () => {
    const at = (least: string) => code('Tracks thinner than a width').replace('const least = 0.2;', `const least = ${least};`);
    const none = done(await runScriptCode(at('0.01'), board()));
    expect(none.log.at(-1)).toBe('Nothing on a net is thinner than 0.01 mm.');
    const all = done(await runScriptCode(at('5'), board()));
    expect(all.log.at(-1)).toMatch(/^\d+ selected$/);
    expect(all.ops.every((o) => o.op === 'select')).toBe(true);
    expect(Number(all.log.at(-1)!.split(' ')[0])).toBeGreaterThan(5);
  });

  it('Remove vias stacked on each other: the largest stays, another net\'s is named and left', async () => {
    const setUp = `board.addVia({ x: 5, y: 5, diameter: 0.6, hole: 0.3, net: 'GND' }); board.addVia({ x: 5, y: 5, diameter: 0.8, hole: 0.4, net: 'GND' }); board.addVia({ x: 5, y: 5.001, diameter: 0.6, hole: 0.3, net: 'VIN' });\n`;
    const r = done(await runScriptCode(setUp + code('Remove vias stacked on each other'), board()));
    expect(r.log).toEqual(['Different nets on one spot at 5.00, 5.00: GND and VIN', '1 via removed']);
    expect(done(await runScriptCode(code('Remove vias stacked on each other'), board())).log).toEqual(['No vias of one net are stacked.']);
  });

  it('Sheet: parts with no footprint, listed and selected', async () => {
    const s = await sheet();
    expect(done(await runScriptCode(code('Sheet: parts with no footprint'), s)).log.at(-1)).toMatch(/^(Every part has a footprint\.|\d+ of \d+ selected)$/);
    const bare = { ...s, parts: s.parts.map((p, i) => (i < 2 ? { ...p, footprint: '' } : p)) } as SheetSnapshot;
    const r = done(await runScriptCode(code('Sheet: parts with no footprint'), bare));
    expect(r.log.at(-1)).toMatch(new RegExp(`^\\d+ of ${s.parts.length} selected$`));
  });

  it('Sheet: values written one way: what it reads, what it leaves', async () => {
    const s = await sheet();
    const first = s.parts[0]!;
    const values: [string, string, string | null][] = [
      ['R1', '4K7', '4.7k'], ['R2', '10K', '10k'], ['R3', '4R7', '4.7'], ['R4', '10 k', '10k'], ['R5', '1000', '1k'], ['R6', '2M2', '2.2M'], ['R7', '100R', '100'], ['R8', '4.7k', null], ['R9', '0R', null], ['R10', '10 kohm', '10k'], ['R11', '10k 1%', null], ['R12', 'DNP', null],
      ['C1', '0.1uF', '100nF'], ['C2', '1000pF', '1nF'], ['C3', '100n', '100nF'], ['C4', '104', null], ['C5', '100nF', null], ['C6', '0.1uF 16V', '100nF 16V'], ['C7', '4u7', '4.7uF'], ['C8', '10 uF', '10uF'], ['C9', '22p', '22pF'], ['C10', '10uF/25V', null],
      ['L1', '4.7uH', null], ['L2', '0.1mH', '100uH'], ['L3', '10u', '10uH'], ['U1', '10K', null], ['RV1', '10K', null],
    ];
    const made = { ...s, parts: values.map(([designator, comment], i) => ({ ...first, id: `c${1000 + i}`, designator, comment })) } as SheetSnapshot;
    const r = done(await runScriptCode(code('Sheet: values written one way'), made));
    const want = values.filter(([, , to]) => to !== null);
    expect(r.log).toEqual([...want.map(([d, from, to]) => `${d}: ${from} -> ${to}`), `${want.length} changed`]);
    expect(r.ops.map((o) => (o as unknown as { value: string }).value)).toEqual(want.map(([, , to]) => to));
  });
});
