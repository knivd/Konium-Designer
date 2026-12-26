import { useEffect, useMemo, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog, showDialog } from './index';
import { ConfirmDialog } from './Confirm';
import { KeepAsDialog, Preview, TemplateDialog, TitleBlockDialog } from './TitleBlock';
import { activeId, projects, type OpenDoc } from '../state';
import { activeProject, projectSheets } from '../project';
import { openSheet } from '../hierarchy';
import { settings } from '../../core/settings';
import { SHEET_SIZES } from '../../model/schSpecial';
import type { SchDocument } from '../../model/sch';
import { templateName, templateOf, templateSheet } from '../../model/schTemplate';
import { readBlock } from '../../model/titleBlock';
import { newSchDoc } from '../../formats/altium/schdoc';
import { applyItem, blockArea, exportTemplate, forgetTemplate, importTemplate, itemFile, loadMyTemplates, myTemplates, openTemplate, sheetPicture, templateItems, useForNew, windows, type TemplateItem } from '../templates';

/** Design › Templates › Templates...: every template there is to use, with its picture, and what can be done with it. */
export function TemplatesDialog({ od }: { od: OpenDoc | null }) {
  useEffect(() => { void loadMyTemplates(); }, []);
  const mine = myTemplates.value, doc = (od?.doc as SchDocument | undefined) ?? useMemo(() => newSchDoc('x'), []);
  const project = od?.projectId ? projects.value.find((p) => p.id === od.projectId) ?? null : activeProject(), sheets = project ? projectSheets(project).length : 0;
  const items = useMemo(() => templateItems(project), [mine, project]);
  const now = od ? templateName(doc) : '';
  const [key, setKey] = useState(() => items.find((i) => now && itemFile(i).toLowerCase() === now.toLowerCase())?.key ?? items[0]!.key);
  const [, again] = useState(0);
  const it = items.find((i) => i.key === key) ?? items[0]!;
  const tpl = useMemo(() => { try { return it.make(doc); } catch (e) { return (e as Error).message; } }, [it, doc]);
  const picture = useMemo(() => (typeof tpl === 'string' ? null : sheetPicture(tpl)), [tpl]);
  const table = useMemo(() => (typeof tpl === 'string' ? null : readBlock(tpl)), [tpl]);
  // The title block by itself, large enough to read
  const near = useMemo(() => { const at = typeof tpl === 'string' || (table && !('why' in table)) ? null : blockArea(tpl); return at && typeof tpl !== 'string' ? sheetPicture(tpl, at) : null; }, [tpl, table]);
  const usedForNew = settings.useTemplates && settings.templateName.toLowerCase() === itemFile(it).toLowerCase();
  const edit = () => {
    if (typeof tpl === 'string') return;
    if (it.where === 'project') { closeDialog(); const o = openSheet(it.name, project, true); if (o) activeId.value = o.id; return; }
    const free = table && !('why' in table) ? table : null;
    // A ready-made one becomes one of your own; what is not a table opens as a drawing
    if (free) showDialog(TemplateDialog, { name: it.where === 'ready' ? `My ${it.name.toLowerCase()}` : it.name, from: { doc: tpl, block: free }, onKept: (f: string) => { if (it.where === 'mine' && f.toLowerCase() !== it.name.toLowerCase()) void forgetTemplate(it.name); setKey(`mine:${f.toLowerCase()}`); } });
    else { closeDialog(); openTemplate(it.name, tpl, false); }
  };
  const group = (where: TemplateItem['where'], title: string, none: string) => {
    const l = items.filter((i) => i.where === where);
    return (
      <>
        <li class="tpl-group" role="presentation">{title}</li>
        {l.map((i) => <li key={i.key} role="option" aria-selected={i.key === it.key} class={i.key === it.key ? 'on' : ''} onClick={() => setKey(i.key)} onDblClick={edit}>{i.name.replace(/\.schdot$/i, '')}{now && itemFile(i).toLowerCase() === now.toLowerCase() && <small>on this sheet</small>}</li>)}
        {!l.length && <li class="tpl-none" role="presentation">{none}</li>}
      </>
    );
  };
  const move = (e: KeyboardEvent) => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!d) return; e.preventDefault(); const k = items.findIndex((i) => i.key === it.key); setKey(items[Math.min(items.length - 1, Math.max(0, k + d))]!.key); };
  const size = typeof tpl === 'string' ? '' : tpl.records[1]?.bag?.bool('USECUSTOMSHEET') ? 'a custom size' : SHEET_SIZES[tpl.sheet.style] ?? '';
  return (
    <Dialog title="Templates" width={900} onClose={closeDialog} class="templates"
      footer={<>
        {od && <button class="btn" onClick={() => { closeDialog(); windows.titleBlock(od); }}>Title Block of {od.name}...</button>}
        <span class="spacer" /><button class="btn" onClick={closeDialog}>Close</button></>}>
      <div class="tpl-cols">
        <ul class="tpl-list" role="listbox" aria-label="Templates" tabIndex={0} onKeyDown={move}>
          {group('ready', 'Ready-made', '')}
          {group('mine', 'My templates (this browser)', 'None yet: New..., or Edit... a ready-made one')}
          {project && group('project', project.name, 'No .SchDot files in the project')}
        </ul>
        <div class="tpl-pics">
          <div class="tpl-picture">{picture ? <img src={picture} alt={`${it.name}, as it looks on a sheet`} /> : <p>{typeof tpl === 'string' ? `${it.name} can't be read: ${tpl}` : 'No picture'}</p>}</div>
          <div class="tpl-block">{table && !('why' in table) && typeof tpl !== 'string' ? <Preview doc={tpl} b={table} /> : near ? <img src={near} alt="Its title block" /> : <p class="muted">No title block</p>}</div>
        </div>
        <div class="tpl-under">
          <button class="btn" onClick={() => showDialog(TemplateDialog, { onKept: (f: string) => setKey(`mine:${f.toLowerCase()}`) })}>New...</button>
          <button class="btn" onClick={() => void importTemplate().then((f) => { if (f) setKey(`mine:${f.toLowerCase()}`); })}>Add a File...</button>
          <button class="btn" disabled={!od || !templateOf(doc)} title="Keep the template that is on this sheet" onClick={() => showDialog(KeepAsDialog, { name: now.replace(/\.schdot$/i, ''), doc: () => templateSheet(doc, now)!, onKept: (f: string) => setKey(`mine:${f.toLowerCase()}`) })}>Keep This Sheet's...</button>
        </div>
        <div class="tpl-right">
          <p class="muted small">{it.where === 'ready' ? `Drawn for each sheet's own size (here ${size}).` : `Drawn for ${size}: a sheet takes that size with it.`}{table && 'why' in table ? ` ${table.why}, so Edit... opens it on a sheet of its own.` : ''}</p>
          <div class="tpl-do">
            <button class="btn default" disabled={!od || !picture} onClick={() => { applyItem(od!, it, false); again((n) => n + 1); }}>Apply to This Sheet</button>
            <button class="btn" disabled={!od || !picture || sheets < 2} onClick={() => { applyItem(od!, it, true); again((n) => n + 1); }}>Apply to All {sheets > 1 ? `${sheets} ` : ''}Sheets</button>
            <button class="btn" disabled={!picture} onClick={edit}>Edit...</button>
            <button class="btn" disabled={!picture} onClick={() => void exportTemplate(it, doc)}>Save as a File...</button>
            <button class="btn" disabled={it.where !== 'mine'} onClick={() => showDialog(ConfirmDialog, { title: 'Take Out a Template', message: `Take ${it.name} out of this browser's list? Sheets that use it keep it.`, onYes: () => { void forgetTemplate(it.name); } })}>Take Out</button>
          </div>
          <label class="do-check"><input type="checkbox" checked={usedForNew} disabled={!picture} onChange={(e) => { useForNew((e.target as HTMLInputElement).checked ? it : null, doc); again((n) => n + 1); }} />New schematics start from this one</label>
        </div>
      </div>
    </Dialog>
  );
}

windows.titleBlock = (od, tab) => showDialog(TitleBlockDialog, { od, tab });
windows.templates = (od) => showDialog(TemplatesDialog, { od });
