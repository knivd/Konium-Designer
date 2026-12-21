import { useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { snippetFileName, snippetNameFault } from '../../model/snippets';
import { BROWSER_FOLDER, findSnippet, snippetFolders } from '../../platform/snippetStore';
import { keepSnippet, type SnippetSource } from '../snippets';

/** The folder the last snippet went to: the next one is offered the same. */
let lastFolder = BROWSER_FOLDER;

/**
 * Tools › Convert › Create Snippet from selected objects: New Schematic Snippet or New PCB
 * Snippet, as the desktop software names the window. The name (the file's: Name.SchDoc or
 * Name.PcbDoc) and the folder it is saved to; what the selection holds is said under them.
 */
export function NewSnippetDialog({ source }: { source: SnippetSource }) {
  const folders = snippetFolders.value.filter((f) => f.state === 'ready');
  const [name, setName] = useState('');
  const [folder, setFolder] = useState(folders.some((f) => f.id === lastFolder) ? lastFolder : BROWSER_FOLDER);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const n = name.trim();
  const fault = snippetNameFault(name);
  const into = folders.find((f) => f.id === folder) ?? folders[0];
  const there = !fault && into ? findSnippet(into.id, n, source.kind) ?? (source.layout ? findSnippet(into.id, n, 'pcb') : undefined) : undefined;
  const block = source.layout;
  const ok = async () => {
    setTried(true);
    if (fault || !into || busy) return;
    setBusy(true);
    const kept = await keepSnippet(source, n, into.id, into.name);
    setBusy(false);
    if (kept) { lastFolder = into.id; closeDialog(); }
  };
  const file = snippetFileName(n || 'Name', source.kind);
  return (
    <Dialog title={block ? 'New Reuse Block' : source.kind === 'sch' ? 'New Schematic Snippet' : 'New PCB Snippet'} width={block ? 520 : 460} onClose={closeDialog} onAccept={() => { void ok(); return false; }} class="newsnippet"
      footer={<><span class="spacer" /><button class="btn default" disabled={busy || (tried && !!fault)} onClick={() => void ok()}>Create</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="np-fields">
        <label class="np-row"><span>Name</span>
          <input id="snip-name" autoFocus value={name} maxLength={80} onInput={(e) => setName((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); void ok(); } else if (e.key === 'Escape') closeDialog(); }} />
        </label>
        <label class="np-row"><span>Save to</span>
          <select id="snip-folder" value={into?.id} onChange={(e) => setFolder((e.target as HTMLSelectElement).value)}>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        {tried && fault ? <p class="error-text small" role="alert">{fault}</p>
          : block ? <>
            <p class="muted small">{there ? `A snippet named ${n} is in ${into!.name} already: Create replaces it.` : `Saved as ${file} and ${snippetFileName(n || 'Name', 'pcb')} in ${into?.name ?? 'this browser'}.`} The circuit holds {source.summary}.</p>
            <p class="muted small">{block.how === 'selection'
              ? `Its layout, from ${block.board}: ${block.summary}. The copper is what is selected on the board.`
              : `Its layout, from ${block.board}: ${block.summary}. The copper is that of the nets only these parts are on, and of the nets they share with the rest of the board what joins these parts or lies among them. Select the copper on the board first to choose it yourself.`}</p>
            {block.missing.length > 0 && <p class="error-text small">{block.missing.length === 1 ? `${block.missing[0]} is not on the board: it will come as an ordinary component where the block is placed.` : `${block.missing.join(', ')} are not on the board: they will come as ordinary components where the block is placed.`}</p>}
          </>
            : there ? <p class="muted small">{file} is in {into!.name} already: Create replaces it. The selection holds {source.summary}.</p>
              : <p class="muted small">Saved as {file} in {into?.name ?? 'this browser'}. The selection holds {source.summary}.</p>}
      </div>
    </Dialog>
  );
}
