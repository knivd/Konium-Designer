/**
 * A script from the library, read through before it is installed (R28). The window shows the
 * whole text that will run, who published it and what it says it does. Install puts it among your
 * scripts (Tools › Scripts), where it runs as any script does: in the sandbox, on a copy of the
 * board or sheet in front, with no network and no files.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { Icon } from '../icons';
import { notify } from '../state';
import { count } from '../../core/words';
import { LibraryError } from '../../platform/libraryService';
import type { AddonEntry } from '../../model/addons';
import { fetchAddon, installScript, installedOf } from '../addons';
import { userScripts } from '../../scripting/store';
import { showScript } from '../scripts';
import { showPanel } from '../dock/store';

const WORKS_ON = { board: 'A board or a footprint', sheet: 'A schematic sheet', both: 'A board or a sheet', '': 'No document: it only prints' } as const;

export function InstallScriptDialog({ entry }: { entry: AddonEntry }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; list: string[] } | null>(null);
  const alive = useRef(true);
  const had = installedOf(entry);
  const mine = had ? userScripts.value.find((s) => s.id === had.id) : undefined;
  // (the installed copy changed here since: installing again puts the library's text in its place)
  const changed = !!mine && text !== null && mine.code !== text && had!.revision === entry.revision;
  useEffect(() => {
    void fetchAddon(entry).then((t) => { if (alive.current) setText(t); }, (e: unknown) => {
      if (alive.current) setError({ text: e instanceof Error ? e.message : String(e), list: e instanceof LibraryError ? e.problems : [] });
    });
    return () => { alive.current = false; };
  }, []);

  const install = () => {
    if (text === null) return;
    const id = installScript(entry, text);
    closeDialog();
    showScript(id);
    showPanel('scripts');
    notify(had ? `${entry.name} is now revision ${entry.revision}, among your scripts.` : `${entry.name} is among your scripts: Run starts it on the document in front.`);
  };
  const newer = !!had && had.revision < entry.revision;
  const label = !had ? 'Install' : newer ? `Update to Revision ${entry.revision}` : 'Install Again';

  return (
    <Dialog title={had ? 'A Script from the Library' : 'Install a Script from the Library'} width={640} onClose={closeDialog} class="pubpart addon-read"
      footer={<>
        <span class="pub-why"><Icon name="partsLocal" size={12} />It runs in the sandbox: no network, no files, and what it changes is undone with Undo.</span>
        <span class="spacer" />
        <button class="btn default kv-cta" disabled={text === null} onClick={install}><Icon name="addonInstall" />{label}</button>
        <button class="btn" onClick={closeDialog}>Cancel</button>
      </>}>
      <div class="pub-part">
        <Icon name="addonScript" size={22} />
        <span class="parts-row-text"><b>{entry.name}</b><span>{entry.summary}</span></span>
        <span class="pub-status ps-confirmed">Revision {entry.revision}</span>
      </div>
      <dl class="parts-facts">
        <dt>Works on</dt><dd>{WORKS_ON[entry.runsOn ?? '']}</dd>
        <dt>Published</dt><dd>by {entry.author || entry.by}{entry.author ? <span class="parts-sub">contributor {entry.by}</span> : null}</dd>
        {had && <><dt>Here</dt><dd>{newer ? `Revision ${had.revision} is among your scripts${mine ? ` as “${mine.name}”` : ''}` : `Installed${mine ? ` as “${mine.name}”` : ''}`}
          {changed && <span class="parts-sub">changed here since: installing again puts the library's text in its place</span>}</dd></>}
      </dl>
      <div class="kv-head"><h4>The script{text !== null ? `, ${count(text.split('\n').length - 1, 'line')}` : ''}</h4></div>
      {error ? <div class="pub-error" role="alert"><p>{error.text}{/[.:!?]$/.test(error.text) ? '' : '.'}</p>{error.list.length > 0 && <ul>{error.list.map((t, i) => <li key={i}>{t}</li>)}</ul>}</div>
        : text === null ? <div class="pub-asking" role="status"><span class="pub-spin" />Fetching the script...</div>
          : <textarea class="addon-code" aria-label="The script's text" readOnly spellcheck={false} wrap="off" value={text} onKeyDown={(e) => e.stopPropagation()} />}
      <p class="kp-note"><Icon name="partsWorld" size={13} /><span>Scripts in the library are published by their authors and checked by nobody else. Read it through: a script can change everything on the board or sheet it is run on, and nothing beyond it.</span></p>
    </Dialog>
  );
}
