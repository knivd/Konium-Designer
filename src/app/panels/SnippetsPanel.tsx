/**
 * Snippets (View › Workspace Panels › System, R27): pieces of schematic and of board kept under
 * a name and placed again. The list is by folder: the one in this browser, which every browser
 * has, and folders on disk where the browser gives folders, each read and written as the desktop
 * software keeps its local snippets (Name.SchDoc, Name.PcbDoc).
 *
 * The field at the top narrows the list as it is typed in. A snippet chosen is shown below with
 * its picture and what it holds; Place (or a double click on its row) hangs it on the cursor in
 * the schematic or board in front. Tools › Convert › Create Snippet from selected objects, or the
 * first tool of the head, makes a snippet of the selection.
 *
 * A schematic snippet and a board snippet of one name in one folder are a reuse block (R27): one
 * row, whose Place on a schematic marks the parts so that Update PCB Document brings the layout.
 *
 * Built from the pieces Konium Designer's own panels share (Tools › Parts set the manner).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { active, activeScope, notify } from '../state';
import { ColourIcon, Icon } from '../icons';
import { showDialog } from '../dialogs';
import { ConfirmDialog, PromptDialog } from '../dialogs/Confirm';
import { EmptyState, Tool } from './kv';
import { count } from '../../core/words';
import { locale } from '../../core/locale';
import { SchEditor } from '../../editors/sch/SchEditor';
import { PcbEditor } from '../../editors/pcb/PcbEditor';
import { hasFolderAccess, pickImportFiles, saveFileAs } from '../../platform/fs';
import { readPcbDoc } from '../../formats/altium/pcbdoc';
import { readSchDoc } from '../../formats/altium/schdoc';
import { snippetFileName, snippetNameFault, snippetOfFile, type SnippetKind } from '../../model/snippets';
import {
  BROWSER_FOLDER, addSnippetFolder, allowSnippetFolder, deleteSnippet, refreshSnippetFolder, removeSnippetFolder, renameSnippet, restoreSnippets,
  saveSnippet, snippetBytes, snippetFolders, type SnippetEntry, type SnippetFolder,
} from '../../platform/snippetStore';
import { createReuseBlock, createSnippet, lastSnippet, placeSnippet, readSnippet, snippetPicture, type ReadSnippet } from '../snippets';

const KIND: Record<SnippetKind, { name: string; icon: string }> = { sch: { name: 'Schematic snippet', icon: 'schdoc' }, pcb: { name: 'Board snippet', icon: 'pcbdoc' } };

/** Snippet files brought into this browser's folder (from a disk, from the desktop software's folder). */
async function bringFiles(): Promise<void> {
  const files = await pickImportFiles(['.SchDoc', '.PcbDoc'], 'Snippets (schematic and board documents)');
  let kept = 0;
  const refused: string[] = [];
  for (const f of files) {
    const s = snippetOfFile(f.name);
    if (!s) { refused.push(f.name); continue; }
    try {
      // Read once before it is kept: a file that does not read is no snippet
      if (s.kind === 'sch') readSchDoc(f.bytes, f.name); else readPcbDoc(f.bytes, f.name);
      await saveSnippet(BROWSER_FOLDER, s.name, s.kind, f.bytes);
      kept++;
    } catch { refused.push(f.name); }
  }
  if (!files.length) return;
  if (refused.length) notify(kept ? `${count(kept, 'snippet')} kept in this browser. Not kept, as they could not be read: ${refused.join(', ')}.` : `Not kept, as they could not be read: ${refused.join(', ')}.`, 'error');
  else notify(`${count(kept, 'snippet')} kept in this browser.`);
}

async function addFolder(): Promise<void> {
  try {
    const id = await addSnippetFolder();
    if (id) notify(`${id} added: its snippets are listed, and new ones can be saved to it.`);
  } catch (e) { notify((e as Error).message, 'error'); }
}

function FolderHead({ f, shown, all }: { f: SnippetFolder; shown: number; all: number }) {
  return (
    <li class="snip-folder" role="presentation">
      <ColourIcon name={f.builtin ? 'folder' : 'folderOpen'} />
      <span class="snip-folder-name" title={f.builtin ? 'Kept in this browser: every browser has this folder' : `The folder ${f.name} on disk`}>{f.name}</span>
      {f.state === 'ready' && <span class="parts-count">{shown === all ? all : `${shown} of ${all}`}</span>}
      {f.state === 'reading' && <span class="muted small">reading…</span>}
      {!f.builtin && (
        <span class="parts-tools">
          {f.state === 'ask' && <Tool icon="snipAllow" label="Allow This Folder" title="The browser wants a click before it reads this folder again: allow it" onClick={() => void allowSnippetFolder(f.id).then((ok) => { if (!ok) notify(`The browser did not allow ${f.name}.`, 'error'); })} />}
          {f.state === 'ready' && <Tool icon="partsRefresh" label="Read the Folder Again" title="Read the folder again: files added or taken away outside Konium Designer" onClick={() => void refreshSnippetFolder(f.id)} />}
          <Tool icon="snipFolderOff" label="Take the Folder Off the List" title="Take this folder off the list. Its files stay where they are" onClick={() => void removeSnippetFolder(f.id)} />
        </span>
      )}
    </li>
  );
}

/** A row of the list: a snippet, or the two snippets of one name that are a reuse block. */
interface Row { key: string; folder: string; path: string; name: string; sch?: SnippetEntry; pcb?: SnippetEntry }
const rowKey = (e: { folder: string; path: string; name: string }) => `${e.folder}\n${e.path}\n${e.name.toLowerCase()}`;
function rowsOf(entries: SnippetEntry[]): Row[] {
  const by = new Map<string, Row>();
  for (const e of entries) {
    const k = rowKey(e);
    let r = by.get(k);
    if (!r) { r = { key: k, folder: e.folder, path: e.path, name: e.name }; by.set(k, r); }
    r[e.kind] = e;
  }
  return [...by.values()];
}
const halves = (r: Row): SnippetEntry[] => [r.sch, r.pcb].filter((e): e is SnippetEntry => !!e);
const kindOf = (r: Row): string => (r.sch && r.pcb ? 'Reuse block' : KIND[r.sch ? 'sch' : 'pcb'].name);
const filesOf = (r: Row): string => halves(r).map((e) => snippetFileName(e.name, e.kind)).join(' and ');

export function SnippetsPanel() {
  const folders = snippetFolders.value;
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState('');
  const [info, setInfo] = useState<{ key: string; sch?: ReadSnippet; pcb?: ReadSnippet; error?: string } | null>(null);
  useEffect(() => { void restoreSnippets(); }, []);
  // The one just made or placed is the one shown (its row: the key without the kind)
  const last = lastSnippet.value;
  useEffect(() => { if (last) setOpen(last.slice(0, last.lastIndexOf('\n'))); }, [last]);

  // The document in front decides what Place can do (read here so the panel follows it)
  void activeScope.value;
  const ed = active.value?.editor;
  const front: SnippetKind | null = ed instanceof SchEditor && !ed.libraryMode ? 'sch' : ed instanceof PcbEditor && ed.scope === 'pcb' ? 'pcb' : null;

  const words = typed.trim().toLowerCase();
  const matches = (r: Row) => !words || `${r.path}/${r.name}`.toLowerCase().includes(words);
  const rowsIn = new Map(folders.map((f) => [f.id, rowsOf(f.entries)]));
  const shownIn = new Map(folders.map((f) => [f.id, (rowsIn.get(f.id) ?? []).filter(matches)]));
  const total = [...rowsIn.values()].reduce((n, l) => n + l.length, 0);
  const shown = [...shownIn.values()].reduce((n, l) => n + l.length, 0);
  const sel = folders.flatMap((f) => shownIn.get(f.id) ?? []).find((r) => r.key === open) ?? null;
  const selKey = sel ? `${sel.key}\n${sel.sch?.modified ?? ''}\n${sel.pcb?.modified ?? ''}` : '';
  useEffect(() => {
    if (!sel) { setInfo(null); return undefined; }
    let alive = true;
    Promise.all([sel.sch ? readSnippet(sel.sch) : undefined, sel.pcb ? readSnippet(sel.pcb) : undefined])
      .then(([sch, pcb]) => { if (alive) setInfo({ key: selKey, sch, pcb }); }, (e: Error) => { if (alive) setInfo({ key: selKey, error: e.message }); });
    return () => { alive = false; };
  }, [selKey]);
  const got = info && info.key === selKey ? info : null;
  const block = !!(sel?.sch && sel.pcb);
  // What Place takes: the half that suits the document in front; of a block with nothing suitable in front, its circuit
  const half: SnippetEntry | null = sel ? (front && sel[front]) || sel.sch || sel.pcb || null : null;
  const read = half && got ? got[half.kind] : undefined;
  const picture = useMemo(() => (read ? snippetPicture(read) : null), [read]);
  const folderOf = (r: Row) => folders.find((f) => f.id === r.folder);
  const onlyBrowser = folders.length === 1;
  const canPlace = !!sel && !!front && !!sel[front];

  const place = (r: Row) => { const e = front ? r[front] : undefined; if (e) void placeSnippet(e, !!(r.sch && r.pcb)); else void placeSnippet((r.sch ?? r.pcb)!); };
  const rename = (r: Row) => showDialog(PromptDialog, {
    title: r.sch && r.pcb ? 'Rename Reuse Block' : 'Rename Snippet', fields: [{ label: 'Name', value: r.name }],
    onOk: ([to]: string[]) => {
      const name = (to ?? '').trim(), fault = snippetNameFault(name);
      if (fault) { notify(fault, 'error'); return; }
      void (async () => { for (const e of halves(r)) await renameSnippet(e, name); })().then(() => { setOpen(rowKey({ ...r, name })); if (name !== r.name) notify(`${r.name} is now ${name}.`); },
        (err: Error) => notify(`Not renamed: ${err.message}`, 'error'));
    },
  });
  const saveCopy = async (r: Row) => {
    try { for (const e of halves(r)) await saveFileAs(snippetFileName(e.name, e.kind), await snippetBytes(e)); } catch (err) { notify(`Not saved: ${(err as Error).message}`, 'error'); }
  };
  const remove = (r: Row) => {
    const f = folderOf(r), files = filesOf(r);
    showDialog(ConfirmDialog, {
      title: r.sch && r.pcb ? 'Delete Reuse Block' : 'Delete Snippet', message: f?.builtin ? `Delete ${files} from this browser?` : `Delete ${files} from the folder ${f?.name ?? ''}?`,
      detail: f?.builtin ? 'It is kept nowhere else unless a copy was saved.' : r.sch && r.pcb ? 'Its files are deleted from the disk.' : 'Its file is deleted from the disk.', yes: 'Delete', no: 'Cancel',
      onYes: () => void (async () => { for (const e of halves(r)) await deleteSnippet(e); })().then(() => { setOpen(''); notify(`${files} deleted.`); }, (err: Error) => notify(`Not deleted: ${err.message}`, 'error')),
    });
  };

  return (
    <section class="panel docked parts-panel snippets-panel" aria-label="Snippets">
      <div class="parts-search">
        <Icon name="partsSearch" />
        <input type="text" value={typed} placeholder="Search the snippets" aria-label="Search the snippets" spellcheck={false}
          onInput={(e) => setTyped((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setTyped(''); }} />
        {typed && <button type="button" class="ex-icon-btn" aria-label="Clear" title="Clear" onClick={() => setTyped('')}><Icon name="close" size={12} /></button>}
      </div>

      <div class="parts-head">
        <span class="parts-head-title">Snippets</span>
        {total > 0 && <span class="parts-count">{words && shown !== total ? `${shown} of ${total}` : total}</span>}
        <span class="parts-tools">
          <Tool icon="snipNew" label="Create Snippet from the Selection" title="Make a snippet of what is selected in the schematic or board in front…" onClick={createSnippet} />
          <Tool icon="snipBlock" label="Create Reuse Block from the Selection" title="Make a reuse block of the circuit selected in the schematic in front: the circuit with its layout on the project's board…" onClick={createReuseBlock} />
          <Tool icon="snipFolderAdd" label="Add a Folder" disabled={!hasFolderAccess()}
            title={hasFolderAccess() ? 'Add a folder on disk: its snippets are listed, and new ones can be saved to it. A folder of the desktop software\'s local snippets can be added as it is…' : 'This browser gives a page no folders: snippets are kept in the browser, and come in and go out as files'}
            onClick={() => void addFolder()} />
          <Tool icon="partsFileIn" label="Add Snippet Files" title="Bring schematic or board documents into this browser's folder as snippets…" onClick={() => void bringFiles()} />
        </span>
      </div>

      {total === 0 && onlyBrowser ? (
        <EmptyState icon="snipNew" title="No snippets yet"
          action={<>
            <button type="button" class="btn" onClick={createSnippet}><Icon name="snipNew" />Create from the Selection…</button>
            <button type="button" class="btn" onClick={() => void bringFiles()}><Icon name="partsFileIn" />Add Snippet Files…</button>
          </>}>
          A snippet is a piece of a schematic or of a board, kept under a name and placed again in any project. Select the piece, then choose Tools › Convert › Create Snippet from selected objects.
        </EmptyState>
      ) : (
        <ul class="parts-list snip-list" role="listbox" aria-label="Snippets by folder">
          {folders.map((f) => {
            const list = shownIn.get(f.id) ?? [], all = rowsIn.get(f.id) ?? [];
            return [
              <FolderHead key={`f:${f.id}`} f={f} shown={list.length} all={all.length} />,
              ...list.map((r) => (
                <li key={r.key} role="option" aria-selected={sel === r} class={`parts-row snip-row${sel?.key === r.key ? ' sel' : ''}`} onClick={() => setOpen(r.key)} onDblClick={() => { setOpen(r.key); place(r); }}>
                  {r.sch && r.pcb ? <Icon name="snipBlock" /> : <ColourIcon name={KIND[r.sch ? 'sch' : 'pcb'].icon} />}
                  <span class="parts-row-text"><b>{r.name}</b><span>{[r.sch && r.pcb ? 'Reuse block · circuit and layout' : kindOf(r), r.path].filter(Boolean).join(' · ')}</span></span>
                </li>
              )),
              f.state === 'ask' ? <li key={`a:${f.id}`} class="parts-none">The browser wants a click before it reads this folder again: use the padlock at the right of its name.</li>
                : f.state === 'ready' && !list.length ? <li key={`n:${f.id}`} class="parts-none">{all.length ? 'None here matches.' : 'No snippets here yet.'}</li> : null,
            ];
          })}
        </ul>
      )}

      {sel && (
        <div class="parts-card">
          <div class="parts-card-head">
            <b title={filesOf(sel)}>{sel.name}</b>
            <span class="parts-tools">
              <Tool icon="snipRename" label="Rename" title="Give it another name…" onClick={() => rename(sel)} />
              <Tool icon="partsFileOut" label="Save a Copy" title={block ? 'Save a copy of its two files, for another computer…' : 'Save a copy as a file, for another computer or the desktop software…'} onClick={() => void saveCopy(sel)} />
              <Tool icon="partsRemove" label="Delete" title="Delete it…" onClick={() => remove(sel)} />
            </span>
          </div>
          <div class="snip-picture" style={picture && picture !== 'large' ? { background: picture.ground } : undefined}>
            {picture && picture !== 'large' ? <img src={picture.src} alt={`${sel.name}, drawn small`} />
              : <span class="muted small">{got?.error ? 'It could not be read.' : picture === 'large' ? 'Too much in it to draw small.' : read ? 'Nothing to draw.' : 'Reading…'}</span>}
          </div>
          <dl class="parts-facts">
            <dt>Kind</dt><dd>{kindOf(sel)}<span class="parts-sub">{filesOf(sel)}</span></dd>
            {got?.error ? <><dt>Holds</dt><dd>{got.error}</dd></> : <>
              {sel.sch && <><dt>{block ? 'Circuit' : 'Holds'}</dt><dd>{got?.sch ? got.sch.summary : 'Reading…'}</dd></>}
              {sel.pcb && <><dt>{block ? 'Layout' : 'Holds'}</dt><dd>{got?.pcb ? got.pcb.summary : 'Reading…'}</dd></>}
            </>}
            {got?.pcb && got.pcb.nets.length > 0 && <><dt>Nets</dt><dd>{got.pcb.nets.slice(0, 8).join(', ')}{got.pcb.nets.length > 8 ? ` and ${got.pcb.nets.length - 8} more` : ''}
              <span class="parts-sub">{block ? 'in the design it is placed in, the nets its pads have there' : 'found by name on the board it is placed on'}</span></dd></>}
            <dt>Kept in</dt><dd>{folderOf(sel)?.name ?? ''}{sel.path ? ` › ${sel.path}` : ''}
              {(half?.modified ?? 0) > 0 && <span class="parts-sub">written {new Date(half!.modified).toLocaleDateString(locale())}</span>}</dd>
          </dl>
          <div class="parts-do snip-do">
            <button type="button" class="btn default parts-cta parts-place" disabled={!canPlace || !read}
              title={!canPlace ? (sel.sch && sel.pcb ? 'Bring a schematic in front to place its circuit (or a board, to place its layout alone)' : sel.sch ? 'Bring a schematic in front to place it' : 'Bring a board in front to place it')
                : block && front === 'sch' ? 'Its circuit follows the cursor in the schematic in front. Design › Update PCB Document then brings its layout onto the board'
                  : block ? 'Its layout alone follows the cursor on the board in front, as a board snippet does: fresh parts, not linked to a schematic'
                    : 'It follows the cursor in the document in front: click places it, Space turns it, Esc ends'}
              onClick={() => place(sel)}><Icon name="partsPlace" />Place</button>
          </div>
        </div>
      )}

      <p class="parts-note"><Icon name="partsLocal" size={13} /><span>A snippet is a schematic or board document holding the piece alone (Name.SchDoc, Name.PcbDoc), which is how the desktop software keeps its local snippets. Two of one name are a reuse block: a circuit with its layout. Nothing here leaves the computer.</span></p>
    </section>
  );
}
