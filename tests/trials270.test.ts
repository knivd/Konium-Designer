/**
 * 26.270, from the trials: file selectors start where the last one was, whatever the browser keeps;
 * the documents behind a shared tab are closed one, some or all at once; a text on a board is a
 * text for as long as it can be read; the example boards have no rule violations of their own.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { isDraft } from '../src/render/TextLayer';
import { DEFAULTS, fromStored } from '../src/core/settings';
import { routingSampleDoc } from '../src/formats/synthetic/routingSample';
import { runDrc } from '../src/model/drc';
import { textInk } from '../src/model/textShapes';
import type { PcbText } from '../src/model/pcb';
import { closeGroupList, groupMenu, groupSelection, openGroupList, selectInGroup } from '../src/app/docGroups';
import { openFiles, pickFolder, pickImportFiles, pickSaveHandle, requestProjectFolder, setDefaultStartIn } from '../src/platform/fs';
import type { OpenDoc } from '../src/app/state';

type Asked = { startIn?: unknown; id?: string };
const g = globalThis as unknown as Record<string, unknown>;

describe('file selectors start where the last one was', () => {
  const file = (name: string) => ({ kind: 'file', name, getFile: async () => ({ name, arrayBuffer: async () => new ArrayBuffer(0) }) });
  let asked: Asked[] = [], next: unknown;
  beforeEach(() => {
    asked = []; setDefaultStartIn(() => undefined);
    g.showOpenFilePicker = async (o: Asked) => { asked.push(o); if (!next) throw new DOMException('closed', 'AbortError'); return [next]; };
    g.showSaveFilePicker = async (o: Asked) => { asked.push(o); if (!next) throw new DOMException('closed', 'AbortError'); return next; };
    g.showDirectoryPicker = async (o: Asked) => { asked.push(o); if (!next) throw new DOMException('closed', 'AbortError'); return next; };
  });
  const last = () => asked.at(-1)!;

  it('opening, saving, importing and a project\'s folder share one place; one closed without choosing changes nothing', async () => {
    const a = file('A.PcbDoc'), b = file('B.SchDoc'), c = file('C.zip'), dir = { kind: 'directory', name: 'Project' };
    next = a; await openFiles();
    next = null; await openFiles(); expect(last().startIn).toBe(a);
    next = b; await pickImportFiles(['.brd'], 'Boards'); expect(last().startIn).toBe(a);
    next = c; await pickSaveHandle('C.zip'); expect(last().startIn).toBe(b);
    next = dir; await requestProjectFolder(); expect(last()).toMatchObject({ startIn: c, id: 'konium-project-folder' });
    next = null; await openFiles(); expect(last().startIn).toBe(dir);
  });
  it('a place given goes first, then Document Path; the folders of models keep a place of their own', async () => {
    const own = { kind: 'directory', name: 'Own' }, models = { kind: 'directory', name: 'Models' }, doc = file('D.PcbDoc');
    next = models; await pickFolder('models', 'read');
    next = doc; await openFiles();
    next = null; await expect(pickFolder('models', 'read')).rejects.toThrow('closed'); expect(last()).toMatchObject({ startIn: models, id: 'konium-models' });
    await requestProjectFolder(own as never); expect(last().startIn).toBe(own);
    setDefaultStartIn(() => 'desktop'); await openFiles(); expect(last().startIn).toBe('desktop');
  });
  it('a place the browser refuses is left out and forgotten: the selector opens all the same, with its filters', async () => {
    const gone = file('Gone.PcbDoc'), found = file('Found.PcbDoc'); next = gone; await openFiles(); next = found;
    const picker = g.showOpenFilePicker as (o: Asked) => Promise<unknown>; g.showOpenFilePicker = async (o: Asked) => { if (o.startIn === gone) { asked.push(o); throw new TypeError('not of the type'); } return picker(o); };
    expect((await openFiles()).map((f) => f.name)).toEqual(['Found.PcbDoc']); expect(asked.slice(-2).map((o) => [o.startIn, 'types' in o])).toEqual([[gone, true], [undefined, true]]);
    next = null; await openFiles(); expect(last().startIn).toBe(found);
  });
});

describe('the documents behind a shared tab', () => {
  const doc = (n: number): OpenDoc => ({ id: `d${n}`, name: `Sheet${n}.SchDoc`, doc: { kind: 'SchDoc' } }) as unknown as OpenDoc;
  const list = [1, 2, 3, 4, 5].map(doc), ids = list.map((d) => d.id);
  const labels = (id?: string) => groupMenu('SchDoc', list, id)!.children!.map((c) => c.label);
  beforeEach(() => closeGroupList());

  it('Ctrl adds and takes out, Shift selects up to the one pressed', () => {
    openGroupList('', 'SchDoc', 0, 0);
    selectInGroup(ids, 'd2', 'toggle'); selectInGroup(ids, 'd4', 'toggle'); expect([...groupSelection.value]).toEqual(['d2', 'd4']);
    selectInGroup(ids, 'd2', 'toggle'); expect([...groupSelection.value]).toEqual(['d4']);
    selectInGroup(ids, 'd4', 'only'); selectInGroup(ids, 'd2', 'range'); expect([...groupSelection.value]).toEqual(['d2', 'd3', 'd4']);
  });
  it('the menu names what it closes: one, those selected, the others, all of them', () => {
    expect(labels()).toEqual(['Close All 5 Schematics', 'Save All Schematics', 'Select All', 'Close All Documents']);
    openGroupList('', 'SchDoc', 0, 0);
    expect(labels('d3').slice(0, 3)).toEqual(['Close Sheet3.SchDoc', 'Close Other Schematics', 'Close All 5 Schematics']);
    selectInGroup(ids, 'd1', 'toggle'); selectInGroup(ids, 'd2', 'toggle');
    expect(labels('d1').slice(0, 2)).toEqual(['Close 2 Selected Schematics', 'Close Other Schematics']);
    expect(labels('d5')[0]).toBe('Close Sheet5.SchDoc');
  });
});

describe('texts on a board', () => {
  it('are texts however far out the view is; boxes below a size only for who chooses one', () => {
    const t = { size: 14, draftSize: 10, draftPx: DEFAULTS.pcbDraftStrings } as Parameters<typeof isDraft>[0];
    expect(DEFAULTS.pcbDraftStrings).toBe(0); expect(isDraft(t, 0.001)).toBe(false);
    expect(isDraft({ ...t, draftPx: 4 }, 0.39)).toBe(true); expect(isDraft({ ...t, draftPx: 4 }, 0.41)).toBe(false);
  });
  it('the earlier defaults are brought up to date, a value chosen since is kept', () => {
    for (const [rev, was, now] of [[5, 11, 0], [6, 4, 0], [5, 20, 20], [7, 4, 4], [7, 11, 11]] as const) expect(fromStored({ settingsRev: rev, pcbDraftStrings: was }).pcbDraftStrings).toBe(now);
  });
});

describe('the example board', () => {
  it('has nothing for the design rule check to say but what is not routed yet, and a designator by every part', async () => {
    const d = await routingSampleDoc();
    expect([...new Set(runDrc(d).violations.map((v) => v.kind))]).toEqual(['UnRoutedNet']);
    const des = d.prims.filter((p): p is PcbText => p.kind === 'text' && p.isDesignator);
    expect(des.map((t) => t.text).sort()).toEqual(d.components.map((c) => c.designator).sort());
    expect(des.every((t) => textInk(t, d) && t.rotation === 0)).toBe(true);
  });
});
