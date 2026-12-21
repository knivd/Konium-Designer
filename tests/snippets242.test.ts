import { describe, expect, it } from 'vitest';
import { demoPcbDoc, demoSchDoc } from '../src/formats/synthetic/demo';
import { newSchDoc, readSchDoc, writeSchDoc } from '../src/formats/altium/schdoc';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { mil } from '../src/core/units';
import { SR } from '../src/model/sch';
import { NO_NET } from '../src/model/pcb';
import { sameFont, sheetFonts } from '../src/model/schProps';
import { schClipOf, schItemsBounds } from '../src/model/schClip';
import { clipBounds, clipNets, pcbClipOf, pcbEverything } from '../src/model/pcbClip';
import {
  pcbSnippetBytes, pcbSnippetNets, pcbSnippetSummary, readPcbSnippet, readSchSnippet, schSnippetBytes, schSnippetSummary,
  snippetFileName, snippetNameFault, snippetOfFile,
} from '../src/model/snippets';
import { SchEditor } from '../src/editors/sch/SchEditor';
import { SchPasteTool } from '../src/editors/sch/SchPasteTool';
import { PcbEditor } from '../src/editors/pcb/PcbEditor';
import { PcbPasteTool } from '../src/editors/pcb/PcbPasteTool';
import type { ToolPointer } from '../src/core/tools';
import { CONTEXT, MENUBAR, type MenuSpec } from '../src/app/menus/ad17.gen';
import '../src/app/menus';
import { PANELS } from '../src/app/dock/panels';
import { commands } from '../src/core/commands';
import '../src/app/commands';
import { boardMisfits } from '../src/app/snippets';
import { BROWSER_FOLDER, deleteSnippet, findSnippet, forgetSnippetsForTest, renameSnippet, restoreSnippets, saveSnippet, snippetBytes, snippetFolders } from '../src/platform/snippetStore';
import { GUIDE_CHAPTERS } from '../src/help/guide';
import { clipFontPlan } from '../src/model/schClip';
import { addNet, retarget } from '../src/model/pcbEdit';
import type { PcbRawRecord } from '../src/formats/altium/framing';

const retargetNet = (rec: PcbRawRecord, to: number): PcbRawRecord => retarget(rec, { net: () => to });

const at = (x: number, y: number): ToolPointer => ({ world: { x, y }, raw: { x, y }, button: 0, shift: false, ctrl: false, alt: false });

describe('snippets (26.242): a piece of a schematic kept as a document and placed again', () => {
  const src = readSchDoc(demoSchDoc(), 'Demo.SchDoc');
  const parts = src.objects.filter((o) => o.kind === 'component');
  const wires = src.objects.filter((o) => o.kind === 'wire');
  // Text in the sheet's second font (the demo's title), so the fonts have something to carry
  const big = src.objects.filter((o) => o.owner < 0 && o.kind === 'text' && o.font === 2);
  const picked = [...parts.slice(0, 2), ...wires.slice(0, 4), ...big.slice(0, 1)].map((o) => o.index);
  const clip = schClipOf(src, picked, { x: 0, y: 0 })!;

  it('the demo has what the test needs', () => {
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(wires.length).toBeGreaterThanOrEqual(4);
    expect(big.length).toBeGreaterThanOrEqual(1);
    expect(sheetFonts(src).length).toBeGreaterThanOrEqual(2);
  });

  it('a copy takes its sheet\'s fonts along', () => {
    expect(clip.fonts).toEqual(sheetFonts(src));
    expect(clip.items.filter((i) => i.owner < 0).length).toBe(picked.length);
  });

  it('written as Name.SchDoc: the piece alone on a sheet that holds it, no title block, read back whole', () => {
    const bytes = schSnippetBytes(clip, 'Regulator');
    const { doc, clip: back } = readSchSnippet(bytes, 'Regulator');
    expect(doc.name).toBe('Regulator.SchDoc');
    expect(doc.diags.items.filter((d) => d.level === 'error')).toEqual([]);
    const sheet = doc.records.find((r) => r.bag?.int('RECORD', -1) === SR.SHEET)!.bag!;
    expect(sheet.bool('TITLEBLOCKON')).toBe(false);
    expect(back).not.toBeNull();
    expect(back!.items.length).toBe(clip.items.length);
    // The same records in the same order, owners by position
    expect(back!.items.map((i) => [i.bag.int('RECORD', -1), i.owner])).toEqual(clip.items.map((i) => [i.bag.int('RECORD', -1), i.owner]));
    // …lying as they lay: the box the same size, inside the sheet
    const a = schItemsBounds(clip.items)!, b = schItemsBounds(back!.items)!;
    expect(b.maxX - b.minX).toBe(a.maxX - a.minX);
    expect(b.maxY - b.minY).toBe(a.maxY - a.minY);
    expect(b.minX).toBeGreaterThan(0); expect(b.minY).toBeGreaterThan(0);
    expect(b.maxX).toBeLessThan(doc.sheet.width); expect(b.maxY).toBeLessThan(doc.sheet.height);
    // …moved by whole grid steps
    expect(Math.abs((b.minX - a.minX) % mil(100))).toBe(0);
    expect(Math.abs((b.minY - a.minY) % mil(100))).toBe(0);
    // The reference: the grid point at its lower left
    expect(back!.ref.x % mil(100)).toBe(0);
    expect(back!.ref.x).toBeLessThanOrEqual(b.minX);
    expect(b.minX - back!.ref.x).toBeLessThan(mil(100));
    // Each text in the font it had
    const was = sheetFonts(src), now = sheetFonts(doc);
    clip.items.forEach((it, k) => {
      if (!it.bag.has('FONTID')) return;
      expect(sameFont(was[it.bag.int('FONTID') - 1]!, now[back!.items[k]!.bag.int('FONTID') - 1]!)).toBe(true);
    });
    // The file reads and writes the same again
    expect(writeSchDoc(readSchDoc(bytes, 'Regulator.SchDoc')).length).toBe(bytes.length);
    expect(schSnippetSummary(back)).toMatch(/^2 parts, 4 wires/);
  });

  it('a piece larger than A4 gets a larger sheet', () => {
    const all = schClipOf(src, src.objects.filter((o) => o.owner < 0 && o.kind !== 'meta' && o.record !== SR.SHEET && o.record !== SR.TEMPLATE && o.record !== SR.PARAMETER).map((o) => o.index), { x: 0, y: 0 })!;
    // …spread out: a second copy of everything far to the right
    const far = { ...all, items: [...all.items, ...all.items.map((i) => ({ bag: i.bag.clone(), owner: i.owner < 0 ? -1 : i.owner + all.items.length }))] };
    for (const it of far.items.slice(all.items.length)) if (it.bag.has('LOCATION.X')) it.bag.setRaw('LOCATION.X', String(it.bag.int('LOCATION.X') + 1500));
    const { doc, clip: back } = readSchSnippet(schSnippetBytes(far, 'Wide'), 'Wide');
    const b = schItemsBounds(back!.items)!;
    expect(doc.sheet.width).toBeGreaterThan(mil(11500));
    expect(b.maxX).toBeLessThan(doc.sheet.width);
  });

  it('placed on a sheet with other fonts: the parts land, the fonts it lacked join its list, one undo step', () => {
    const { clip: snip } = readSchSnippet(schSnippetBytes(clip, 'Regulator'), 'Regulator');
    const target = newSchDoc('Target.SchDoc');
    const before = sheetFonts(target);
    const ed = new SchEditor(target);
    const n0 = target.objects.length;
    ed.setTool(new SchPasteTool(ed, snip!));
    ed.tool.pointerMove!(at(mil(3000), mil(2000)));
    ed.tool.pointerDown!(at(mil(3000), mil(2000)));
    expect(target.objects.length).toBe(n0 + snip!.items.length);
    expect(target.objects.filter((o) => o.kind === 'component').length).toBe(2);
    // Its lower left grid point is where the cursor was
    const landed = schItemsBounds(target.records.slice(n0 + 1).map((r) => ({ bag: r.bag! })))!;
    expect(landed.minX).toBeGreaterThanOrEqual(mil(3000));
    expect(landed.minX - mil(3000)).toBeLessThan(mil(100));
    // Fonts: every text in the font it had in the demo
    const was = sheetFonts(src), now = sheetFonts(target);
    expect(now.length).toBeGreaterThan(before.length);
    const placed = target.records.slice(n0 + 1);
    clip.items.forEach((it, k) => {
      if (!it.bag.has('FONTID')) return;
      expect(sameFont(was[it.bag.int('FONTID') - 1]!, now[placed[k]!.bag!.int('FONTID') - 1]!)).toBe(true);
    });
    ed.undo.undo();
    expect(target.objects.length).toBe(n0);
    expect(sheetFonts(target)).toEqual(before);
  });

  it('a paste into the sheet copied from changes no font', () => {
    const doc = readSchDoc(demoSchDoc(), 'Demo.SchDoc');
    const ed = new SchEditor(doc);
    const fonts = sheetFonts(doc), n0 = doc.objects.length;
    const c = schClipOf(doc, picked, { x: 0, y: 0 })!;
    ed.setTool(new SchPasteTool(ed, c));
    ed.tool.pointerDown!(at(mil(500), mil(500)));
    expect(sheetFonts(doc)).toEqual(fonts);
    doc.records.slice(n0 + 1).forEach((r, k) => { if (r.bag!.has('FONTID')) expect(r.bag!.int('FONTID')).toBe(c.items[k]!.bag.int('FONTID')); });
  });
});

describe('snippets (26.242): a piece of a board kept as a document and placed again', () => {
  const src = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
  const comps = src.components.map((c, i) => ({ i, d: c.designator })).filter((c) => c.d === 'C1' || c.d === 'U1');
  const free = src.prims.filter((p) => (p.kind === 'track' || p.kind === 'via') && !('component' in p && p.component !== NO_NET && src.components[p.component]) && !('polygon' in p && p.polygon !== NO_NET));
  const set = { components: comps.map((c) => c.i), polygons: src.polygons.length ? [0] : [], prims: free };
  const clip = pcbClipOf(src, set, { x: 0, y: 0 });

  it('the demo has what the test needs', () => {
    expect(comps.length).toBe(2);
    expect(free.length).toBeGreaterThan(3);
    expect(src.polygons.length).toBeGreaterThan(0);
    expect(clipNets(clip).size).toBeGreaterThan(1);
  });

  it('everything of a board: its components, its pours, and the free objects that are no pour\'s copper', () => {
    const all = pcbEverything(src);
    expect(all.components.length).toBe(src.components.length);
    expect(all.polygons.length).toBe(src.polygons.length);
    expect(all.prims.every((p) => !('polygon' in p && p.polygon !== NO_NET))).toBe(true);
    expect(all.prims.every((p) => !('component' in p && p.component !== NO_NET && src.components[p.component]))).toBe(true);
    expect(all.prims.length).toBeGreaterThanOrEqual(free.length);
  });

  it('written as Name.PcbDoc: a board just larger than the piece, with its nets by name, its pour poured, read back whole', () => {
    const bytes = pcbSnippetBytes(clip, 'Regulator', src);
    const { doc, clip: back } = readPcbSnippet(bytes, 'Regulator');
    expect(doc.name).toBe('Regulator.PcbDoc');
    expect(doc.components.map((c) => c.designator).sort()).toEqual(['C1', 'U1']);
    expect(doc.polygons.length).toBe(set.polygons.length);
    // The pour is poured there: copper that belongs to it
    expect(doc.prims.some((p) => 'polygon' in p && p.polygon === 0)).toBe(true);
    // The nets it is on, by the names they had
    const names = [...clipNets(clip)].map((n) => clip.nets.get(n)!).sort();
    expect(doc.nets.map((n) => n.name).sort()).toEqual(names);
    expect(pcbSnippetNets(back!)).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
    // The same objects
    expect(back!.components.length).toBe(2);
    expect(back!.records.length).toBe(clip.records.length);
    expect(back!.polygons.length).toBe(clip.polygons.length);
    // …lying as they lay
    const a = clipBounds(clip)!, b = clipBounds(back!)!;
    expect(Math.abs((b.maxX - b.minX) - (a.maxX - a.minX))).toBeLessThanOrEqual(2);
    expect(Math.abs((b.maxY - b.minY) - (a.maxY - a.minY))).toBeLessThanOrEqual(2);
    // …inside the snippet's board
    const xs = doc.board.outline.map((v) => v.x), ys = doc.board.outline.map((v) => v.y);
    expect(b.minX).toBeGreaterThan(Math.min(...xs)); expect(b.maxX).toBeLessThan(Math.max(...xs));
    expect(b.minY).toBeGreaterThan(Math.min(...ys)); expect(b.maxY).toBeLessThan(Math.max(...ys));
    // The reference: one of its components
    expect(doc.components.some((c) => Math.abs(c.at.x - back!.ref.x) < 2 && Math.abs(c.at.y - back!.ref.y) < 2)).toBe(true);
    expect(pcbSnippetSummary(back)).toMatch(/^2 components, \d+ tracks?/);
    // A track keeps its net by name through the file
    const t0 = src.prims.find((p) => p.kind === 'track' && free.includes(p) && p.net !== NO_NET)!;
    const name0 = src.nets[(t0 as { net: number }).net]!.name;
    expect(doc.prims.some((p) => p.kind === 'track' && p.net !== NO_NET && doc.nets[p.net]!.name === name0)).toBe(true);
  });

  it('placed on another board: nets found by name, the pour poured, one undo step', () => {
    const { clip: snip } = readPcbSnippet(pcbSnippetBytes(clip, 'Regulator', src), 'Regulator');
    const target = readPcbDoc(demoPcbDoc(), 'Second.PcbDoc');
    const ed = new PcbEditor(target);
    const c0 = target.components.length, p0 = target.polygons.length, n0 = target.prims.length;
    ed.setTool(new PcbPasteTool(ed, snip!));
    ed.tool.pointerMove!(at(mil(9000), mil(9000)));
    ed.tool.pointerDown!(at(mil(9000), mil(9000)));
    expect(target.components.length).toBe(c0 + 2);
    expect(target.polygons.length).toBe(p0 + snip!.polygons.length);
    // The component it hangs from is where the click was (to the grid)
    const landed = target.components.slice(c0);
    expect(landed.some((c) => Math.abs(c.at.x - mil(9000)) <= mil(5) && Math.abs(c.at.y - mil(9000)) <= mil(5))).toBe(true);
    // A placed track is on the board's own net of that name
    const names = new Set(pcbSnippetNets(snip!));
    const fresh = target.prims.filter((p) => p.kind === 'track' && p.a.x > mil(8000) && p.net !== NO_NET && !('polygon' in p && p.polygon !== NO_NET));
    expect(fresh.length).toBeGreaterThan(0);
    for (const t of fresh) expect(names.has(target.nets[(t as { net: number }).net]!.name)).toBe(true);
    ed.undo.undo();
    expect(target.components.length).toBe(c0);
    expect(target.polygons.length).toBe(p0);
    expect(target.prims.length).toBe(n0);
  });
});

describe('snippets (26.242): names', () => {
  it('a snippet is a file: Name.SchDoc or Name.PcbDoc', () => {
    expect(snippetFileName('Buck 5V', 'sch')).toBe('Buck 5V.SchDoc');
    expect(snippetFileName('Buck 5V', 'pcb')).toBe('Buck 5V.PcbDoc');
    expect(snippetOfFile('Buck 5V.SchDoc')).toEqual({ name: 'Buck 5V', kind: 'sch' });
    expect(snippetOfFile('buck.pcbdoc')).toEqual({ name: 'buck', kind: 'pcb' });
    expect(snippetOfFile('Notes.txt')).toBeNull();
    expect(snippetOfFile('.SchDoc')).toBeNull();
  });
  it('a name that is no file name is refused, with the reason', () => {
    expect(snippetNameFault('Buck 5V')).toBeNull();
    expect(snippetNameFault('  ')).toMatch(/name/);
    expect(snippetNameFault('a/b')).toMatch(/cannot have/);
    expect(snippetNameFault('a:b')).toMatch(/cannot have/);
    expect(snippetNameFault('ends.')).toMatch(/dot or a space/);
    expect(snippetNameFault('x'.repeat(81))).toMatch(/too long/);
  });
});

describe('snippets (26.242): fonts between sheets', () => {
  it('a font the sheet lacks gets the number it will have there, the same font once', () => {
    const src = readSchDoc(demoSchDoc(), 'Demo.SchDoc');
    const all = schClipOf(src, src.objects.filter((o) => o.owner < 0 && o.kind === 'text').map((o) => o.index), { x: 0, y: 0 })!;
    const target = newSchDoc('T.SchDoc');
    const plan = clipFontPlan(target, all);
    const here = sheetFonts(target).length;
    expect(plan.missing.size).toBeGreaterThan(0);
    expect([...plan.missing.keys()].map((id) => plan.map.get(id))).toEqual([...plan.missing.keys()].map((_, k) => here + 1 + k));
    // On its own sheet every font is where it was
    const own = clipFontPlan(src, all);
    expect(own.missing.size).toBe(0);
    for (const [from, to] of own.map) expect(sameFont(sheetFonts(src)[from - 1]!, sheetFonts(src)[to - 1]!)).toBe(true);
  });
});

describe('snippets (26.242): kept in this browser', () => {
  it('a snippet is kept, found whatever the case of its name, renamed and deleted (with no store, for the session)', async () => {
    forgetSnippetsForTest();
    await restoreSnippets();
    expect(snippetFolders.value.map((f) => [f.id, f.builtin, f.state])).toEqual([[BROWSER_FOLDER, true, 'ready']]);
    const bytes = new Uint8Array([1, 2, 3]);
    await saveSnippet(BROWSER_FOLDER, 'Buck', 'sch', bytes);
    await saveSnippet(BROWSER_FOLDER, 'Buck', 'pcb', new Uint8Array([4]));
    await saveSnippet(BROWSER_FOLDER, 'Alpha', 'sch', new Uint8Array([5]));
    const list = snippetFolders.value[0]!.entries;
    expect(list.map((e) => [e.name, e.kind])).toEqual([['Alpha', 'sch'], ['Buck', 'pcb'], ['Buck', 'sch']]);
    const e = findSnippet(BROWSER_FOLDER, 'buck', 'sch')!;
    expect([...await snippetBytes(e)]).toEqual([1, 2, 3]);
    // The same name and kind again replaces it
    await saveSnippet(BROWSER_FOLDER, 'Buck', 'sch', new Uint8Array([9]));
    expect(snippetFolders.value[0]!.entries.length).toBe(3);
    expect([...await snippetBytes(findSnippet(BROWSER_FOLDER, 'Buck', 'sch')!)]).toEqual([9]);
    // Another name: refused when one of that name and kind is there, taken otherwise
    await expect(renameSnippet(findSnippet(BROWSER_FOLDER, 'Buck', 'sch')!, 'Alpha')).rejects.toThrow(/there already/);
    await renameSnippet(findSnippet(BROWSER_FOLDER, 'Buck', 'sch')!, 'Boost');
    expect(findSnippet(BROWSER_FOLDER, 'Buck', 'sch')).toBeUndefined();
    expect([...await snippetBytes(findSnippet(BROWSER_FOLDER, 'Boost', 'sch')!)]).toEqual([9]);
    expect(findSnippet(BROWSER_FOLDER, 'Buck', 'pcb')).toBeDefined();
    await deleteSnippet(findSnippet(BROWSER_FOLDER, 'Boost', 'sch')!);
    expect(snippetFolders.value[0]!.entries.map((x) => x.name)).toEqual(['Alpha', 'Buck']);
    forgetSnippetsForTest();
  });
});

describe('snippets (26.242): on a board that lacks something of it', () => {
  it('nets the board lacks and copper layers its stack lacks are said, one sentence each', () => {
    const src = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    addNet(src, 'ONLY_HERE').apply();
    const only = src.nets.find((n) => n.name === 'ONLY_HERE')!.index;
    const clip = pcbClipOf(src, pcbEverything(src), { x: 0, y: 0 });
    const target = readPcbDoc(demoPcbDoc(), 'Second.PcbDoc');
    expect(boardMisfits(clip, target)).toEqual([]);
    // A track of the copy moved to a net the other board has not
    const t = clip.records.find((r) => r.storage === 'Tracks6')!;
    const moved = { ...clip, records: clip.records.map((r) => (r === t ? { storage: r.storage, rec: retargetNet(r.rec, only) } : r)) };
    const said = boardMisfits(moved, target);
    expect(said.length).toBe(1);
    expect(said[0]).toMatch(/^The net ONLY_HERE is not on this board/);
  });
});

describe('snippets (26.242): where the command and the panel are', () => {
  const has = (list: MenuSpec[], id: string): boolean => list.some((s) => Array.isArray(s) && (s[1] === id || (Array.isArray(s[1]) && has(s[1] as MenuSpec[], id))));
  it('Tools › Convert in the schematic and the board editor, and Snippets in their right-click menus', () => {
    for (const key of ['sch', 'pcb']) {
      const tools = MENUBAR[key]!.find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === '&Tools')!;
      const convert = tools[1].find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === 'Con&vert')!;
      expect(convert[1].some((s) => Array.isArray(s) && s[0] === 'Create Snippet from selected objects' && s[1] === 'tools.createSnippet')).toBe(true);
    }
    for (const key of ['sch', 'pcb_object']) {
      const m = CONTEXT[key] as [string, MenuSpec[]];
      const sub = m[1].find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === 'Snippets')!;
      expect(has(sub[1], 'tools.createSnippet')).toBe(true);
    }
    const cmd = commands.get('tools.createSnippet')!;
    expect(cmd.label).toBe('Create Snippet from selected objects');
    expect(cmd.scopes).toEqual(['sch', 'pcb']);
  });
  it('the Snippets panel is a System panel with a command of its own', () => {
    const p = PANELS.find((x) => x.id === 'snippets')!;
    expect(p.title('sch')).toBe('Snippets');
    expect(p.category('pcb')).toBe('System');
    const keys = PANELS.filter((x) => x.category('sch') === 'System').map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(commands.get('view.panel.snippets')?.label).toBe('Snippets');
  });
  it('the guide has its section, and the table of what the browser keeps names it', () => {
    const sections = GUIDE_CHAPTERS.flatMap((c) => c.sections);
    const s = sections.find((x) => x.id === 'sch-snippets')!;
    const text = JSON.stringify(s.blocks);
    for (const t of ['Create Snippet from selected objects', 'New Schematic Snippet', 'New PCB Snippet', 'This browser', 'Add a Folder', 'Name.SchDoc', 'by name']) expect(text).toContain(t);
    expect(JSON.stringify(sections.find((x) => x.id === 'pcb-selection')!.blocks)).toContain('#sch-snippets');
    const kept = sections.flatMap((x) => x.blocks).flatMap((b) => ('table' in b ? b.table : [])).find((row) => row[0] === 'Snippets');
    expect(kept?.[1]).toContain('Save a Copy');
  });
});
