/**
 * The list under a tab that several documents of a kind share: a press goes to a document, with
 * Ctrl or Shift it selects some, the cross closes one, and the right-click menu (docGroups.ts)
 * closes or saves those selected, the others or all of them.
 */
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { cmdClose } from './actions';
import { closeGroupList, groupSelection, KIND_NAMES, selectInGroup } from './docGroups';
import { allWindows, useWin } from './docWindows';
import { ColourIcon, docIcon } from './icons';
import { activeId, isDocDirty, type OpenDoc } from './state';
import { settings } from '../core/settings';

export function DocGroupList({ kind, list, shownId, x, y }: { kind: string; list: OpenDoc[]; shownId: string | null; x: number; y: number }) {
  const here = useWin(), ref = useRef<HTMLDivElement>(null), ids = list.map((d) => d.id), selected = groupSelection.value;
  useEffect(() => {
    const press = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.('.docgroup, .menu-popup, .doctab-group, .dlg')) closeGroupList(); };
    const wins = allWindows();
    for (const w of wins) w.addEventListener('mousedown', press);
    ref.current?.querySelector<HTMLElement>('.docgroup-item.on, .docgroup-item')?.focus();
    return () => { for (const w of wins) { try { w.removeEventListener('mousedown', press); } catch { /* closed */ } } };
  }, []);
  // The whole list on screen
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.left = `${Math.max(2, Math.min(x, here.innerWidth - 2 - el.offsetWidth))}px`;
  });
  const go = (d: OpenDoc) => { activeId.value = d.id; closeGroupList(); };
  const key = (e: KeyboardEvent, d: OpenDoc) => {
    const rows = [...(ref.current?.querySelectorAll<HTMLElement>('.docgroup-item') ?? [])], i = ids.indexOf(d.id);
    const to = e.key === 'ArrowDown' ? Math.min(rows.length - 1, i + 1) : e.key === 'ArrowUp' ? Math.max(0, i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : -1;
    if (to >= 0) { rows[to]?.focus(); if (e.shiftKey) selectInGroup(ids, ids[to]!, 'range'); }
    else if (e.key === 'Enter') go(d);
    else if (e.key === ' ') selectInGroup(ids, d.id, 'toggle');
    else if (e.key === 'Escape') closeGroupList();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') groupSelection.value = new Set(ids);
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  return (
    <div ref={ref} class="docgroup" role="listbox" aria-multiselectable="true" aria-label={KIND_NAMES[kind] ?? kind} style={{ left: `${x}px`, top: `${y}px` }}>
      {list.map((d) => (
        <div key={d.id} class={`docgroup-item${d.id === shownId ? ' on' : ''}${selected.has(d.id) ? ' selected' : ''}`} role="option" aria-selected={selected.has(d.id)} tabIndex={-1} title={d.path ?? d.name}
          data-ctx="docgroup" data-kind={kind} data-doc={d.id}
          onMouseDown={(e) => {
            if (e.button === 1) { e.preventDefault(); if (settings.middleClickCloses) void cmdClose(d); return; }
            if (e.button !== 0 || (e.target as HTMLElement).closest('.doctab-close')) return;
            if (e.ctrlKey || e.metaKey || e.shiftKey) { e.preventDefault(); selectInGroup(ids, d.id, e.shiftKey ? 'range' : 'toggle'); }
          }}
          onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !(e.target as HTMLElement).closest('.doctab-close')) go(d); }}
          onContextMenu={() => { if (!selected.has(d.id)) selectInGroup(ids, d.id, 'only'); }}
          onKeyDown={(e) => key(e as unknown as KeyboardEvent, d)}>
          <ColourIcon name={docIcon(d.name)} size={14} />
          <span class="docgroup-name">{d.name}{isDocDirty(d) ? ' *' : ''}</span>
          <button class="doctab-close" tabIndex={-1} aria-label={`Close ${d.name}`} onClick={(e) => { e.stopPropagation(); void cmdClose(d); }}>×</button>
        </div>
      ))}
      <p class="docgroup-hint">Ctrl or Shift selects. Right-click to close.</p>
    </div>
  );
}
