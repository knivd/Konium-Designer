import { beforeEach, describe, expect, it } from 'vitest';
import { CONTEXT, type MenuSpec } from '../src/app/menus/ad17.gen';
import '../src/app/menus';
import { commands } from '../src/core/commands';
import '../src/app/commands';
import { deviceFolders, deviceSheetFile, deviceSheetSaved, isDeviceSheet } from '../src/app/deviceSheets';
import { projects, type Project } from '../src/app/state';
import { PAGES } from '../src/app/settingsSchema';
import { GUIDE_CHAPTERS } from '../src/help/guide';

const bytes = (...b: number[]) => new Uint8Array(b);
/** As much of a project as a device sheet's copy needs: its list of documents and the files it holds. */
const project = (id: string, documents: string[], files: [string, Uint8Array][]): Project =>
  ({ id, name: `${id}.PrjPcb`, prj: { documents }, files: new Map(files.map(([n, b]) => [n.toLowerCase(), { name: n, bytes: b }])) } as unknown as Project);

describe('device sheets (26.244): changed in their folder', () => {
  beforeEach(() => {
    deviceFolders.value = [
      { name: 'Blocks', state: 'ready', files: [{ name: 'Filter.SchDoc', bytes: bytes(1) }, { name: 'Supply.SchDoc', bytes: bytes(2) }] },
      { name: 'Later', state: 'ask', files: [] },
    ];
    projects.value = [];
  });

  it('a sheet of the folders is a device sheet, found by its name whatever its case', () => {
    expect(isDeviceSheet('filter.schdoc')).toBe(true);
    expect(isDeviceSheet('Other.SchDoc')).toBe(false);
    expect(deviceSheetFile('SUPPLY.SCHDOC')?.name).toBe('Supply.SchDoc');
  });

  it('saved, the folder\'s copy and the copy each open project holds follow; a project\'s own sheet of that name does not', async () => {
    const uses = project('A', ['Top.SchDoc'], [['Top.SchDoc', bytes(9)], ['Filter.SchDoc', bytes(1)]]);
    const own = project('B', ['Top.SchDoc', 'Filter.SchDoc'], [['Top.SchDoc', bytes(9)], ['Filter.SchDoc', bytes(7)]]);
    const none = project('C', ['Top.SchDoc'], [['Top.SchDoc', bytes(9)]]);
    projects.value = [uses, own, none];
    expect(await deviceSheetSaved('Filter.SchDoc', bytes(5, 5))).toBe(true);
    expect([...deviceSheetFile('Filter.SchDoc')!.bytes]).toEqual([5, 5]);
    expect([...deviceSheetFile('Supply.SchDoc')!.bytes]).toEqual([2]);
    expect([...uses.files.get('filter.schdoc')!.bytes]).toEqual([5, 5]);
    // (its own document, listed in its project file: not the device sheet)
    expect([...own.files.get('filter.schdoc')!.bytes]).toEqual([7]);
    expect(none.files.has('filter.schdoc')).toBe(false);
    // The folder waiting for a click is left as it is
    expect(deviceFolders.value.find((f) => f.name === 'Later')?.state).toBe('ask');
  });

  it('a document that is no device sheet changes nothing', async () => {
    const p = project('A', ['Top.SchDoc'], [['Top.SchDoc', bytes(9)]]);
    projects.value = [p];
    expect(await deviceSheetSaved('Top.SchDoc', bytes(4))).toBe(false);
    expect([...p.files.get('top.schdoc')!.bytes]).toEqual([9]);
    expect([...deviceSheetFile('Filter.SchDoc')!.bytes]).toEqual([1]);
  });
});

describe('device sheets (26.244): where the command, the option and the words are', () => {
  it('Sheet Symbol Actions has Edit Device Sheet after Open SubSheet', () => {
    const actions = ((CONTEXT.sch as [string, MenuSpec[]])[1].find((s): s is [string, MenuSpec[]] => Array.isArray(s) && s[0] === '&Sheet Symbol Actions')!)[1];
    const names = actions.map((s) => (Array.isArray(s) ? s[1] : ''));
    expect(names.indexOf('sch.editDeviceSheetWithContext')).toBe(names.indexOf('ad:Sch:MoveDownHierarchySheetSymbolWithContext') + 1);
    expect(commands.get('sch.editDeviceSheetWithContext')?.label).toBe('Edit Device Sheet');
    expect(commands.get('sch.editDeviceSheet')?.label).toBe('Edit Device Sheet');
  });
  it('the option is named as the desktop software names it: read-only in projects', () => {
    const page = PAGES.find((p) => p.id === 'sch-devsheets')!;
    const field = page.sections.flatMap((s) => s.fields).find((f) => f.key === 'schDeviceReadOnly')!;
    expect(field.label).toBe('Make Device Sheets in Projects Read-Only');
  });
  it('the guide says how a device sheet is changed', () => {
    const text = JSON.stringify(GUIDE_CHAPTERS);
    for (const t of ['Changing a device sheet', 'Sheet Symbol Actions › Edit Device Sheet', 'Make Device Sheets in Projects Read-Only', 'Read Again']) expect(text).toContain(t);
    expect(text).not.toContain('need adding again in a later session');
  });
});
