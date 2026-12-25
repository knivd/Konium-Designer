/**
 * The documents behind one tab (Preferences › System › View › Group documents if need): the list
 * that opens under it, the documents selected in it, and what its right-click menu does with them.
 */
import { signal } from '@preact/signals';
import type { AccelNode } from '../core/keymap';
import { cmdClose, cmdSave } from './actions';
import { activeId, isDocDirty, type OpenDoc } from './state';

/** What the documents of a kind are called on their tab. */
export const KIND_NAMES: Record<string, string> = { SchDoc: 'schematics', PcbDoc: 'PCBs', SchLib: 'schematic libraries', PcbLib: 'PCB libraries', OutJob: 'output jobs', BomDoc: 'BOMs', Draftsman: 'drawings', CamDoc: 'CAM documents' };
const titled = (kind: string): string => (KIND_NAMES[kind] ?? 'documents').replace(/(^| )([a-z])/g, (_, s: string, c: string) => s + c.toUpperCase());

/** The open list: its window, its kind and where it hangs. */
export const groupList = signal<{ win: string; kind: string; x: number; y: number } | null>(null);
/** The documents selected in it, by their ids. */
export const groupSelection = signal<ReadonlySet<string>>(new Set());
let anchor: string | null = null;

export function openGroupList(win: string, kind: string, x: number, y: number): void {
  groupSelection.value = new Set(); anchor = null;
  groupList.value = { win, kind, x, y };
}
export function closeGroupList(): void { groupList.value = null; groupSelection.value = new Set(); anchor = null; }

/** A press on a document of the list: with Ctrl it is added or taken out, with Shift everything up to it is selected; alone it is not a selection. */
export function selectInGroup(ids: readonly string[], id: string, how: 'toggle' | 'range' | 'only'): void {
  const now = new Set(how === 'toggle' ? groupSelection.value : []);
  if (how === 'range') {
    const a = Math.max(0, ids.indexOf(anchor ?? activeId.value ?? id)), b = ids.indexOf(id);
    for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) now.add(x);
  } else {
    if (now.has(id)) now.delete(id); else now.add(id);
    anchor = id;
  }
  groupSelection.value = now;
}

/** One after the other: a document whose changes are asked about and not let go stops it, the rest stay open. */
export async function closeDocs(list: readonly OpenDoc[]): Promise<void> { for (const d of list) if (!(await cmdClose(d))) break; }

/** The right-click menu of a group's tab, or of a document in its list. */
export function groupMenu(kind: string, list: readonly OpenDoc[], id?: string): AccelNode | null {
  if (!list.length) return null;
  const picked = list.filter((d) => groupSelection.value.has(d.id)), of = id && !picked.some((d) => d.id === id) ? list.filter((d) => d.id === id) : picked;
  const rest = list.filter((d) => !of.includes(d)), dirty = (of.length ? of : list).filter(isDocDirty), name = titled(kind);
  const it = (label: string, action: () => void, extra: Partial<AccelNode> = {}): AccelNode => ({ key: '', label, action, ...extra });
  const what = of.length === 1 ? of[0]!.name : `${of.length} Selected ${name}`;
  return { key: '', label: name, children: [
    ...(of.length ? [it(`Close ${what}`, () => { void closeDocs(of); }), it(`Close Other ${name}`, () => { void closeDocs(rest); }, { disabled: !rest.length })] : []),
    it(`Close All ${list.length} ${name}`, () => { closeGroupList(); void closeDocs(list); }),
    it(of.length === 1 ? `Save ${of[0]!.name}` : of.length ? `Save ${what}` : `Save All ${name}`, () => { void (async () => { for (const d of dirty) if (!(await cmdSave(d))) break; })(); }, { separatorBefore: true, disabled: !dirty.length }),
    it('Select All', () => { groupSelection.value = new Set(list.map((d) => d.id)); }, { separatorBefore: true, disabled: !groupList.value || picked.length === list.length }),
    { key: '', label: 'Close All Documents', command: 'window.closeAll', separatorBefore: true },
  ] };
}
