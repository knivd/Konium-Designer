/**
 * A component library from the library, looked into before it is installed (R28, 26.247): its
 * symbols and footprints as the program reads them, each drawn when clicked, who published it
 * and what it says it holds. Install puts its files among the installed libraries, where
 * Place › Part and the Libraries panel find them.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { Icon } from '../icons';
import { notify } from '../state';
import { LibraryError } from '../../platform/libraryService';
import type { LibraryFile } from '../../platform/addonService';
import type { AddonEntry } from '../../model/addons';
import { fetchLibrary, installLibrary, installedOf, newerThanHere } from '../addons';
import { holdsWords, lookInside, type LibraryInside } from '../addonLibraries';
import { SymbolPreview } from './PlacePart';
import { FootprintPreview } from './FootprintPreview';

type Got = { files: LibraryFile[]; inside: LibraryInside };

export function InstallLibraryDialog({ entry }: { entry: AddonEntry }) {
  const [got, setGot] = useState<Got | null>(null);
  const [error, setError] = useState<{ text: string; list: string[] } | null>(null);
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState('');
  const alive = useRef(true);
  const had = installedOf(entry), newer = newerThanHere(entry);
  useEffect(() => {
    void fetchLibrary(entry).then((files) => { if (alive.current) setGot({ files, inside: lookInside(files) }); })
      .catch((e: unknown) => { if (alive.current) setError({ text: e instanceof Error ? e.message : String(e), list: e instanceof LibraryError ? e.problems : [] }); });
    return () => { alive.current = false; };
  }, []);

  const rows = useMemo(() => {
    if (!got) return [];
    const words = typed.trim().toLowerCase(), hit = (a: string, b: string) => !words || `${a} ${b}`.toLowerCase().includes(words);
    return [
      ...got.inside.symbols.filter((s) => hit(s.libRef, s.description)).map((s, i) => ({ id: `s${i}:${s.libRef}`, icon: 'partsSymbol', name: s.libRef, about: s.description, sym: s, fp: undefined })),
      ...got.inside.footprints.filter((f) => hit(f.name, f.description)).map((f, i) => ({ id: `f${i}:${f.name}`, icon: 'partsFootprint', name: f.name, about: f.description, sym: undefined, fp: f })),
    ];
  }, [got, typed]);
  const sel = rows.find((r) => r.id === open) ?? rows[0];
  const total = got ? got.inside.symbols.length + got.inside.footprints.length : 0;

  const install = () => {
    if (!got) return;
    const names = installLibrary(entry, got.files);
    closeDialog();
    notify(`${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} among the installed libraries: Place › Part and the Libraries panel have ${names.length === 1 ? 'it' : 'them'}.`);
  };

  return (
    <Dialog title={had ? 'A Component Library from the Library' : 'Install a Component Library from the Library'} width={640} onClose={closeDialog} class="pubpart addon-read"
      footer={<>
        <span class="spacer" />
        <button class="btn default kv-cta" disabled={!got || !total} onClick={install}><Icon name="addonInstall" />{!had ? 'Install' : newer ? `Update to Revision ${entry.revision}` : 'Install Again'}</button>
        <button class="btn" onClick={closeDialog}>Cancel</button>
      </>}>
      <div class="pub-part">
        <Icon name="addonLibrary" size={22} />
        <span class="parts-row-text"><b>{entry.name}</b><span>{entry.summary}</span></span>
        <span class="pub-status ps-confirmed">Revision {entry.revision}</span>
      </div>
      <dl class="parts-facts">
        <dt>Holds</dt><dd>{got ? holdsWords(got.inside.symbols.length, got.inside.footprints.length) : 'Reading…'}
          <span class="parts-sub">{(entry.files ?? []).map((f) => f.called).join(' and ')}</span></dd>
        <dt>Published</dt><dd>by {entry.author || entry.by}{entry.author ? <span class="parts-sub">contributor {entry.by}</span> : null}</dd>
        {had && <><dt>Here</dt><dd>{newer ? `Revision ${had.revision} is installed; the update takes its place` : 'Installed'}<span class="parts-sub">as {had.id.split('\n').join(' and ')}</span></dd></>}
      </dl>
      {error ? <div class="pub-error" role="alert"><p>{error.text}{/[.:!?]$/.test(error.text) ? '' : '.'}</p>{error.list.length > 0 && <ul>{error.list.map((t, i) => <li key={i}>{t}</li>)}</ul>}</div>
        : !got ? <div class="pub-asking" role="status"><span class="pub-spin" />Fetching the library...</div>
          : <>
            <div class="parts-search">
              <Icon name="partsSearch" />
              <input type="text" value={typed} placeholder="Search in this library" aria-label="Search in this library" spellcheck={false} onInput={(e) => setTyped((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setTyped(''); }} />
              {typed && <span class="parts-count">{rows.length} of {total}</span>}
            </div>
            <div class="addon-inside">
              <ul class="parts-list" role="listbox" aria-label="What the library holds">
                {rows.slice(0, 500).map((r) => (
                  <li key={r.id} role="option" aria-selected={sel?.id === r.id} class={`parts-row${sel?.id === r.id ? ' sel' : ''}`} onClick={() => setOpen(r.id)}>
                    <Icon name={r.icon} /><span class="parts-row-text"><b>{r.name}</b><span>{r.about || (r.sym ? 'Symbol' : 'Footprint')}</span></span>
                  </li>))}
                {rows.length > 500 && <li class="parts-none">and {rows.length - 500} more: search to find one.</li>}
                {!rows.length && <li class="parts-none">{total ? 'Nothing here matches.' : 'The library is empty.'}</li>}
              </ul>
              <div class="addon-peek">{sel?.sym ? <SymbolPreview bags={sel.sym.bags} part={1} /> : sel?.fp ? <FootprintPreview prims={sel.fp.prims} size={230} /> : null}</div>
            </div>
          </>}
      <p class="kp-note"><Icon name="partsWorld" size={13} /><span>Component libraries here are published by their authors and checked by nobody else. Compare a footprint with the part's datasheet before you send a board out with it.</span></p>
    </Dialog>
  );
}
