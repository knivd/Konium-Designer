/**
 * Add-ons (Tools › Add-ons; View › Workspace Panels › System, R28): scripts, component libraries
 * and colour themes that have been published to the library, and the colour themes kept in this
 * browser. The list is read from the library when the panel opens; the field at the top narrows
 * it as it is typed in. One chosen is shown below: a script is read through and installed among
 * your scripts, a component library is looked into and installed among the installed libraries, a
 * colour theme is shown by its colours, installed and applied. One's own is taken out here too.
 *
 * Your own go out from where they are: a script from Tools › Scripts (its Publish), a colour
 * theme from its card here.
 *
 * Built from the pieces Konium Designer's own panels share (Tools › Parts set the manner).
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { notify, tick } from '../state';
import { Icon } from '../icons';
import { showDialog } from '../dialogs';
import { ConfirmDialog, PromptDialog } from '../dialogs/Confirm';
import { InstallScriptDialog } from '../dialogs/InstallScript';
import { InstallLibraryDialog } from '../dialogs/InstallLibrary';
import { PublishAddonDialog } from '../dialogs/PublishAddon';
import { EmptyState, Tool } from './kv';
import { count } from '../../core/words';
import { locale } from '../../core/locale';
import { settings } from '../../core/settings';
import { pickFile, saveFileAs } from '../../platform/fs';
import { layerName } from '../../model/layers';
import { ADDON_KINDS, KIND_NAMES, addonName, readTheme, themeText, type AddonEntry, type AddonKind, type ColourTheme } from '../../model/addons';
import { LICENCE_NAME, LICENCE_URL } from '../../model/worldLibrary';
import { LibraryError } from '../../platform/libraryService';
import { addonAsked, catalogue, dropLibrary, fetchAddon, forgetInstalled, installTheme, installedAddons, installedOf, newerThanHere, readCatalogue, takeOut } from '../addons';
import { holdsWords } from '../addonLibraries';
import { installedLibs, installedPcbLibs } from '../dialogs/PlacePart';
import { librarySession, syncSession } from '../worldLibrary';
import {
  THEME_EXT, applyTheme, coloursInUse, deleteTheme, freeThemeName, keepTheme, keptThemes, ownColours, themeCount, themeFile, themeInUse, type KeptTheme,
} from '../themes';
import { deleteScript, userScripts } from '../../scripting/store';
import { showScript } from '../scripts';
import { showPanel } from '../dock/store';

const ICON: Record<AddonKind, string> = { script: 'addonScript', library: 'addonLibrary', theme: 'addonTheme' };
const WORKS_ON = { board: 'works on a board or a footprint', sheet: 'works on a schematic sheet', both: 'works on a board and on a sheet', '': 'prints only' } as const;
const say = (e: unknown): string => (e instanceof LibraryError && e.problems.length ? `${e.message}: ${e.problems.join('; ')}` : e instanceof Error ? e.message : String(e));
const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const holds = (e: AddonEntry) => holdsWords(e.files?.find((f) => f.part === 'sch')?.holds ?? 0, e.files?.find((f) => f.part === 'pcb')?.holds ?? 0);

/** A theme's colours as a strip: its board layers first, then its others. */
function Swatches({ theme }: { theme: ColourTheme }) {
  const layers = Object.entries(theme.layers).sort(([a], [b]) => Number(a) - Number(b)).map(([k, c]) => ({ title: `${layerName(Number(k))}: ${c}`, c }));
  const others = Object.entries(theme.colours).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, c]) => ({ title: c, c }));
  const all = [...layers, ...others], shown = all.slice(0, 24);
  return (
    <div class="addon-swatches" role="img" aria-label={`${count(all.length, 'colour')}: ${count(layers.length, 'board layer')} and ${count(others.length, 'other')}`}>
      {shown.map((s, i) => <span key={i} title={s.title} style={{ background: s.c }} />)}
      {all.length > shown.length && <small>and {all.length - shown.length} more</small>}
    </div>
  );
}

function keepColours(): void {
  const now = coloursInUse('');
  if (!themeCount(now)) { notify('The colours in use are Konium Designer\'s own: there is nothing to keep as a theme.'); return; }
  showDialog(PromptDialog, {
    title: 'Keep the Colours in Use as a Theme', fields: [{ label: 'Name', value: freeThemeName('My colours') }],
    onOk: ([typed]: string[]) => {
      const name = addonName(typed);
      if (name.length < 3) { notify('A theme\'s name needs three characters at least.', 'error'); return; }
      keepTheme({ ...now, name: freeThemeName(name) });
      notify(`${name} kept: ${count(themeCount(now), 'colour')} that differ from Konium Designer's own.`);
    },
  });
}

async function addThemeFile(): Promise<void> {
  const f = await pickFile('.json');
  if (!f) return;
  const r = readTheme(new TextDecoder().decode(f.bytes));
  if (!r.theme) { notify(`${f.name}: ${r.problems.join('; ')}.`, 'error'); return; }
  const name = freeThemeName(r.theme.name || f.name.replace(/(\.konium-theme)?\.json$/i, '') || 'Theme');
  keepTheme({ ...r.theme, name });
  notify(`${name} kept with your colour themes: Apply puts its colours in use.`);
}

export function AddonsPanel() {
  void tick.value; void installedAddons.value; void userScripts.value; void installedLibs.value; void installedPcbLibs.value;
  const cat = catalogue.value, kept = keptThemes.value;
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(addonAsked.value ? `lib:${addonAsked.value}` : '');
  const [themes, setThemes] = useState<Record<string, ColourTheme | string>>({});
  const [busy, setBusy] = useState('');
  useEffect(() => { if (catalogue.value.state === 'idle') void readCatalogue(); }, []);

  const words = typed.trim().toLowerCase();
  const hit = (...s: string[]) => !words || s.join(' ').toLowerCase().includes(words);
  const inLibrary = (k: AddonKind) => cat.list.filter((e) => e.kind === k);
  const shownOf = (k: AddonKind) => inLibrary(k).filter((e) => hit(e.name, e.summary, e.author, e.by));
  const keptShown = kept.filter((t) => hit(t.theme.name));
  // (opened from an add-on's page: once the list is read, one that is not in it is said to be gone)
  useEffect(() => {
    if (!addonAsked.value || cat.state !== 'ready') return;
    if (!cat.list.some((e) => `${e.kind}/${e.key}` === addonAsked.value)) notify('That add-on is not in the library: it may have been taken out by whoever published it.', 'error');
    addonAsked.value = '';
  }, [cat.state]);
  const total = cat.list.length + kept.length;
  const shown = ADDON_KINDS.reduce((n, k) => n + shownOf(k).length, 0) + keptShown.length;
  const updates = cat.list.filter(newerThanHere).length;
  const selEntry = cat.list.find((e) => `lib:${e.kind}/${e.key}` === open) ?? null;
  const selKept = kept.find((t) => `kept:${t.id}` === open) ?? null;

  // A theme chosen in the library's list is fetched to show its colours (a small file, once for each revision)
  const themeKey = selEntry?.kind === 'theme' ? `${selEntry.key}@${selEntry.sha256}` : '';
  useEffect(() => {
    if (!selEntry || selEntry.kind !== 'theme' || themes[themeKey] !== undefined) return undefined;
    let alive = true;
    void fetchAddon(selEntry).then((text) => { const t = readTheme(text).theme; if (alive) setThemes((m) => ({ ...m, [themeKey]: t ?? 'It could not be read.' })); },
      (e: unknown) => { if (alive) setThemes((m) => ({ ...m, [themeKey]: say(e) })); });
    return () => { alive = false; };
  }, [themeKey]);
  const fetched = themeKey ? themes[themeKey] : undefined;

  const openEntry = (e: AddonEntry) => { if (e.kind === 'library') showDialog(InstallLibraryDialog, { entry: e }); else showDialog(InstallScriptDialog, { entry: e }); };
  const goToScript = (id: string) => { showScript(id); showPanel('scripts'); };
  const takeTheme = async (e: AddonEntry) => {
    setBusy(e.key);
    try {
      const had = installedOf(e);
      installTheme(e, await fetchAddon(e));
      notify(had ? `${e.name} is now revision ${e.revision}, and its colours are in use.` : `${e.name} is with your colour themes, and its colours are in use.`);
    } catch (err) { notify(say(err), 'error'); }
    setBusy('');
  };
  const removeInstalled = (e: AddonEntry) => {
    const had = installedOf(e);
    if (!had) return;
    const mine = e.kind === 'script' ? userScripts.value.find((s) => s.id === had.id)?.name : e.kind === 'theme' ? kept.find((t) => t.id === had.id)?.theme.name : had.id.split('\n').join(' and ');
    showDialog(ConfirmDialog, {
      title: `Remove ${KIND_NAMES[e.kind].title}`, message: `Remove “${mine ?? e.name}” from this browser?`,
      detail: e.kind === 'script' ? 'It goes from your scripts, with anything you changed in it. It stays in the library, to be installed again.'
        : e.kind === 'library' ? 'It goes from the installed libraries. Parts placed from it stay in your designs. It stays in the library, to be installed again.' : 'It goes from your colour themes. The colours in use stay as they are. It stays in the library, to be installed again.',
      yes: 'Remove', no: 'Cancel',
      onYes: () => { if (e.kind === 'script') deleteScript(had.id); else if (e.kind === 'theme') deleteTheme(had.id); else dropLibrary(had); forgetInstalled(e); notify(`${mine ?? e.name} removed from this browser.`); },
    });
  };
  const takeOutMine = (e: AddonEntry) => showDialog(ConfirmDialog, {
    title: `Take a ${KIND_NAMES[e.kind].title} Out of the Library`, message: `Take “${e.name}” out of the library?`,
    detail: 'It leaves the list for everybody. Whoever has installed it keeps their copy, and its history stays in the public repository. The name is then free for anyone.', yes: 'Take It Out', no: 'Cancel',
    onYes: () => { void takeOut(e).then(() => { setOpen(''); notify(`${e.name} is out of the library.`); }, (err: unknown) => { syncSession(); notify(say(err), 'error'); }); },
  });
  const removeKept = (t: KeptTheme) => showDialog(ConfirmDialog, {
    title: 'Delete Colour Theme', message: `Delete the colour theme “${t.theme.name}”?`, detail: 'It is kept in this browser only. The colours in use stay as they are. Save a Copy keeps it as a file first.', yes: 'Delete', no: 'Cancel',
    onYes: () => { deleteTheme(t.id); setOpen(''); notify(`${t.theme.name} deleted.`); },
  });
  const saveKept = async (t: KeptTheme) => {
    const f = themeFile(t.theme);
    try { await saveFileAs(f.name, new TextEncoder().encode(f.text)); } catch (e) { notify(`Not saved: ${say(e)}`, 'error'); }
  };
  const publishKept = (t: KeptTheme) => showDialog(PublishAddonDialog, { kind: 'theme' as const, name: t.theme.name, text: themeText(t.theme), id: t.id });
  const apply = (t: ColourTheme) => { applyTheme(t); notify(`${t.name}: its colours are in use.`); };

  const state = cat.state;
  const note = state === 'off' ? 'Network activity is off, so the library is not asked for its list.' : state === 'error' ? cat.error : '';
  const group = (name: string, n: number, all: number, tools?: ComponentChildren) => (
    <li class="snip-folder" role="presentation">
      <span class="snip-folder-name">{name}</span>
      <span class="parts-count">{n === all ? all : `${n} of ${all}`}</span>
      {tools && <span class="parts-tools">{tools}</span>}
    </li>
  );

  return (
    <section class="panel docked parts-panel addons-panel" aria-label="Add-ons">
      <div class="parts-search">
        <Icon name="partsSearch" />
        <input type="text" value={typed} placeholder="Search the add-ons" aria-label="Search the add-ons" spellcheck={false}
          onInput={(e) => setTyped((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setTyped(''); }} />
        {typed && <button type="button" class="ex-icon-btn" aria-label="Clear" title="Clear" onClick={() => setTyped('')}><Icon name="close" size={12} /></button>}
      </div>

      <div class="parts-head">
        <span class="parts-head-title">Add-ons</span>
        {total > 0 && <span class="parts-count">{words && shown !== total ? `${shown} of ${total}` : total}</span>}
        {updates > 0 && <span class="pub-status ps-company" title="Installed here, and published again since: each is marked Update">{count(updates, 'update')}</span>}
        {state === 'asking' && <span class="muted small" role="status">reading the list…</span>}
        <span class="parts-tools">
          <Tool icon="partsRefresh" label="Read the List Again" title="Read the library's list of add-ons again" disabled={state === 'asking'} onClick={() => void readCatalogue()} />
          <Tool icon="addonOpen" label="Your Scripts" title="Open Tools › Scripts: your scripts are there, and a script's Publish sends it to the library" onClick={() => showPanel('scripts')} />
        </span>
      </div>

      {note && <p class="addon-note" role="status"><Icon name={state === 'off' ? 'partsLocal' : 'warn'} size={14} /><span>{note}{/[.!?]$/.test(note) ? '' : '.'}{cat.list.length ? ' What is listed is from the last time it was read.' : ''}</span></p>}

      <ul class="parts-list snip-list addon-list" role="listbox" aria-label="Add-ons by kind">
        {ADDON_KINDS.map((k) => {
          const all = inLibrary(k), list = shownOf(k);
          return [
            <li key={`g:${k}`} class="snip-folder" role="presentation">
              <span class="snip-folder-name">Published {KIND_NAMES[k].many.toLowerCase()}</span>
              {(all.length > 0 || state === 'ready') && <span class="parts-count">{list.length === all.length ? all.length : `${list.length} of ${all.length}`}</span>}
              {k === 'library' && <span class="parts-tools"><Tool icon="partsPublish" label="Publish a Component Library" title="Give a library of yours to everyone: choose its symbols and footprints among the open, the project's and the installed libraries…" onClick={() => showDialog(PublishAddonDialog, { kind: 'library' as const })} /></span>}
            </li>,
            ...list.map((e) => {
              const had = installedOf(e), id = `lib:${e.kind}/${e.key}`;
              return (
                <li key={id} role="option" aria-selected={open === id} class={`parts-row snip-row${open === id ? ' sel' : ''}`} onClick={() => setOpen(id)}
                  onDblClick={() => { setOpen(id); if (e.kind === 'theme') void takeTheme(e); else openEntry(e); }}>
                  <Icon name={ICON[e.kind]} />
                  <span class="parts-row-text"><b>{e.name}</b><span>{e.summary || `by ${e.author || e.by}`}</span></span>
                  {had && <span class={`pub-status ${newerThanHere(e) ? 'ps-company' : 'ps-proven'}`}>{newerThanHere(e) ? 'Update' : 'Installed'}</span>}
                </li>
              );
            }),
            !list.length ? <li key={`n:${k}`} class="parts-none">{note ? 'Not known until the list is read.' : state === 'asking' || state === 'idle' ? 'Reading the list…' : all.length ? 'None here matches.' : 'None published yet.'}</li> : null,
          ];
        })}
        {group('Colour themes in this browser', keptShown.length, kept.length, <>
          <Tool icon="addonKeep" label="Keep the Colours in Use as a Theme" title="Keep the colours in use (the board layers' and the editors') as a theme of yours…" onClick={keepColours} />
          <Tool icon="partsFileIn" label="Add a Theme File" title={`Bring a colour theme's file (${THEME_EXT}) into this browser…`} onClick={() => void addThemeFile()} />
          <Tool icon="addonOwn" label="Konium Designer's Own Colours" title="Put every colour back to Konium Designer's own. Your themes stay kept" disabled={!themeCount(coloursInUse(''))}
            onClick={() => { ownColours(); notify('Konium Designer\'s own colours are in use.'); }} />
        </>)}
        {keptShown.map((t) => {
          const id = `kept:${t.id}`;
          return (
            <li key={id} role="option" aria-selected={open === id} class={`parts-row snip-row${open === id ? ' sel' : ''}`} onClick={() => setOpen(id)} onDblClick={() => { setOpen(id); apply(t.theme); }}>
              <Icon name="addonTheme" />
              <span class="parts-row-text"><b>{t.theme.name}</b><span>{count(themeCount(t.theme), 'colour')}</span></span>
              {themeInUse(t.theme) && <span class="pub-status ps-proven">In use</span>}
            </li>
          );
        })}
        {!keptShown.length && <li class="parts-none">{kept.length ? 'None here matches.' : 'None yet: the first tool at the right keeps the colours in use as one.'}</li>}
      </ul>

      {selEntry && (() => {
        const e = selEntry, had = installedOf(e), newer = newerThanHere(e), yours = librarySession.value?.user.id === e.by;
        const theme = typeof fetched === 'object' ? fetched : null;
        return (
          <div class="parts-card">
            <div class="parts-card-head">
              <b>{e.name}</b>
              <span class="parts-tools">
                {had && e.kind === 'script' && <Tool icon="addonOpen" label="Open in Scripts" title="Show it in Tools › Scripts, to run or change it" onClick={() => goToScript(had.id)} />}
                {yours && <Tool icon="addonTakeOut" label="Take It Out of the Library" title="You published it: take it out of the library…" onClick={() => takeOutMine(e)} />}
                {had && <Tool icon="partsRemove" label="Remove from This Browser" title="Remove the installed copy from this browser…" onClick={() => removeInstalled(e)} />}
              </span>
            </div>
            {e.kind === 'theme' && (theme ? <Swatches theme={theme} /> : <div class="addon-swatches"><small>{typeof fetched === 'string' ? fetched : 'Fetching its colours…'}</small></div>)}
            <dl class="parts-facts">
              <dt>Kind</dt><dd>{KIND_NAMES[e.kind].one}{e.kind === 'script' && <span class="parts-sub">{WORKS_ON[e.runsOn ?? '']}</span>}{e.kind === 'library' && <span class="parts-sub">{holds(e)}</span>}</dd>
              {e.summary && <><dt>Does</dt><dd>{e.summary}</dd></>}
              <dt>By</dt><dd>{e.author || e.by}{yours ? <span class="parts-sub">you</span> : e.author && <span class="parts-sub">contributor {e.by}</span>}</dd>
              <dt>Revision</dt><dd>{e.revision}<span class="parts-sub">published {new Date(e.published).toLocaleDateString(locale())}, {size(e.size)}</span></dd>
              <dt>Licence</dt><dd><a class="parts-link" href={LICENCE_URL} target="_blank" rel="noopener noreferrer">{LICENCE_NAME}<Icon name="partsLink" size={12} /></a></dd>
              {had && <><dt>Here</dt><dd>{newer ? `Revision ${had.revision} is installed` : 'Installed'}</dd></>}
            </dl>
            <div class="parts-do snip-do">
              {e.kind === 'script'
                ? <button type="button" class="btn default parts-cta" title="Show the script's whole text, to read it through before it is installed" onClick={() => openEntry(e)}>
                    <Icon name="addonRead" />{!had ? 'Read and Install…' : newer ? `Read and Update to Revision ${e.revision}…` : 'Read It Through…'}</button>
                : e.kind === 'library' ? <button type="button" class="btn default parts-cta" title="Show its symbols and footprints, to look at them before it is installed" onClick={() => openEntry(e)}>
                    <Icon name="addonRead" />{!had ? 'Look Inside and Install…' : newer ? `Look Inside and Update to Revision ${e.revision}…` : 'Look Inside…'}</button>
                : <button type="button" class="btn default parts-cta" disabled={busy === e.key || (!!had && !newer && !!theme && themeInUse(theme))}
                    title={had && !newer ? 'Put its colours in use' : 'Keep it with your colour themes and put its colours in use. The colours in use now are not kept unless you keep them as a theme first'}
                    onClick={() => void takeTheme(e)}><Icon name={had && !newer ? 'addonApply' : 'addonInstall'} />{busy === e.key ? 'Fetching…' : !had ? 'Install and Apply' : newer ? `Update to Revision ${e.revision}` : 'Apply'}</button>}
            </div>
          </div>
        );
      })()}

      {selKept && (
        <div class="parts-card">
          <div class="parts-card-head">
            <b>{selKept.theme.name}</b>
            <span class="parts-tools">
              <Tool icon="partsPublish" label="Publish to the Library" title="Give this colour theme to everyone: publish it to the library…" onClick={() => publishKept(selKept)} />
              <Tool icon="partsFileOut" label="Save a Copy" title="Save it as a file, for another computer…" onClick={() => void saveKept(selKept)} />
              <Tool icon="partsRemove" label="Delete" title="Delete it…" onClick={() => removeKept(selKept)} />
            </span>
          </div>
          <Swatches theme={selKept.theme} />
          <dl class="parts-facts">
            <dt>Kind</dt><dd>Colour theme<span class="parts-sub">kept in this browser</span></dd>
            <dt>Changes</dt><dd>{count(Object.keys(selKept.theme.layers).length, 'board layer')} and {count(Object.keys(selKept.theme.colours).length, 'other colour')}
              {selKept.theme.ui && <span class="parts-sub">and switches to the {selKept.theme.ui === 'dark' ? 'dark' : 'classic'} interface{settings.theme === selKept.theme.ui ? ', which is in use' : ''}</span>}</dd>
          </dl>
          <div class="parts-do snip-do">
            <button type="button" class="btn default parts-cta" disabled={themeInUse(selKept.theme)} title="Put its colours in use: every colour it names, and Konium Designer's own for the rest" onClick={() => apply(selKept.theme)}>
              <Icon name="addonApply" />{themeInUse(selKept.theme) ? 'In Use' : 'Apply'}</button>
          </div>
        </div>
      )}

      {total === 0 && state === 'ready' && (
        <EmptyState icon="addonScript" title="No add-ons yet" action={<button type="button" class="btn" onClick={() => showPanel('scripts')}><Icon name="addonOpen" />Your Scripts…</button>}>
          The library has no add-ons yet. A script of yours goes there from Tools › Scripts (its Publish), a component library from the tool beside its heading, a colour theme from its card.
        </EmptyState>
      )}

      <p class="parts-note"><Icon name="partsWorld" size={13} /><span>Add-ons are published by their authors and checked by nobody else. A script runs in the sandbox every script runs in, with no network and no files; a component library is symbols and footprints, a colour theme colours, and nothing more.</span></p>
    </section>
  );
}
