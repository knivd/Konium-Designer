import { useEffect, useMemo, useState } from 'preact/hooks';
import { settings } from '../../core/settings';
import { signal } from '@preact/signals';
import { Grid } from '../Dialog';
import { active, notify, tick } from '../state';
import { availableLibraries, installLibraries, installedLibs, SymbolPreview } from '../dialogs/PlacePart';
import { placeComponent, placePart } from '../placeCommands';
import { SchEditor } from '../../editors/sch/SchEditor';
import { partLetter, SR } from '../../model/sch';
import { partRecords, symbolFootprint } from '../../model/schPlace';
import type { LibSymbol, SchLibrary } from '../../formats/altium/schlib';
import type { Footprint } from '../../formats/altium/pcblib';
import { availablePcbLibraries } from '../eco';
import { showDialog } from '../dialogs';
import { PlaceComponentDialog } from '../dialogs/PlaceComponent';
import { FootprintPreview } from '../dialogs/FootprintPreview';
import { PcbEditor } from '../../editors/pcb/PcbEditor';
import { PcbLibEditor } from '../../editors/pcb/PcbLibEditor';
import { dbLibContexts, dbLibData, defaultsOf, recordFootprint, recordSymbol, tableOf, type DbLibCtx, type DbLibData } from '../dbLib';
import { dbPartRecords, recordKey, recordModels } from '../../model/dbLibParts';
import { chooseDbLibFolder } from '../dbLibActions';
import { applyChoice, findPart, wordsFind, type PartChoice } from '../../model/partSearch';
import { installedPcbLibs } from '../dialogs/PlacePart';
import { saveFileAs } from '../../platform/fs';
import { Icon } from '../icons';
import { featureOn } from '../../core/release';
import { isStarterLibrary } from '../../model/starter/library';
import { STARTER_PCB_LIB } from '../../model/starter/symbols';
import { STARTER_BY, starterKey, starterNumber } from '../../model/starter/published';
import { libraryNote, partPageUrl } from '../../platform/libraryService';
import { partAsked } from '../worldLibrary';
import { STATUS_NAMES, standingText, type LibraryEntry } from '../../model/worldLibrary';
import { showPanel } from '../dock/store';

/**
 * Libraries panel (System › Libraries), Altium's way to place parts: pick a library (or all of
 * them), filter with a mask, see the symbol and its models, Place (or double-click) puts it on
 * the schematic under the cursor. PCB libraries list their footprints (with a preview): Place
 * puts one on the board through Place Component. Libraries... adds .SchLib / .PcbLib / .IntLib
 * files for this session. A database library lists each of its tables (Library/Table), their
 * records as parts: the key, description and footprint, the symbol its record names previewed.
 */

const ALL = '(All Libraries)';
const libSel = signal<string>('');
const maskSel = signal('');

/** A component of a schematic library, a footprint of a PCB library, or a record of a database library's table. */
type DbRow = { kind: 'db'; name: string; lib: { name: string }; ctx: DbLibCtx; data: DbLibData; table: string; columns: string[]; row: Record<string, string>; description: string; footprint: string };
type Row = { kind: 'sym'; name: string; sym: LibSymbol; lib: SchLibrary; choice?: PartChoice } | { kind: 'fp'; name: string; fp: Footprint; lib: { name: string } } | DbRow;
/** A database library's table as the panel names it. */
const tableLabel = (lib: string, table: string) => `${lib}/${table}`;

/** Tools › Find Component: every library, the mask field focused (after the panel shows). */
export function focusLibrarySearch(): void {
  libSel.value = ALL;
  setTimeout(() => (document.getElementById('lib-mask') as HTMLInputElement | null)?.focus(), 60);
}

/**
 * Where the starter footprints stand in the parts library, as it said when asked in this session. They are published there by
 * Konium Designer and stand as any part does: unverified until people have checked them. Nothing is asked before a press.
 */
const starterNotes = signal<Record<string, LibraryEntry | 'asking' | 'none' | { error: string }>>({});
async function askStanding(footprint: string): Promise<void> {
  starterNotes.value = { ...starterNotes.value, [footprint]: 'asking' };
  let got: LibraryEntry | 'none' | { error: string };
  // (the number is Konium Designer's own: a part under it from anybody else is not this footprint)
  try { const entry = (await libraryNote(starterNumber(footprint)))?.entry; got = entry && entry.by === STARTER_BY ? entry : 'none'; } catch (e) { got = { error: e instanceof Error ? e.message : String(e) }; }
  starterNotes.value = { ...starterNotes.value, [footprint]: got };
}
function StarterStanding({ footprint }: { footprint: string }) {
  const note = starterNotes.value[footprint];
  const entry = note && typeof note === 'object' && 'key' in note ? note : null;
  return (
    <p class="lib-standing small" aria-label="The footprint's standing">
      {entry
        ? <><span class={`pub-status ps-${entry.status}`}>{STATUS_NAMES[entry.status]}</span> Footprint {footprint}, published by Konium Designer: {standingText(entry)}.{' '}</>
        : <>Footprint {footprint} is published by Konium Designer from its maker's sheet, and is unverified until people have checked it against that sheet.{' '}
          {note === 'asking' ? 'Asking the parts library... ' : note === 'none' ? 'The parts library does not have it yet. ' : note && 'error' in note ? `${note.error.replace(/\.$/, '')}. ` : ''}</>}
      {!entry && note !== 'asking' && <><a href="#" title="Ask the parts library where this footprint stands now: its number is all that is sent" onClick={(e) => { e.preventDefault(); void askStanding(footprint); }}>Where it stands</a>{' · '}</>}
      <a href="#" title="Fetch it from the parts library onto your shelf, where Review compares it with its sheet" onClick={(e) => { e.preventDefault(); partAsked.value = starterNumber(footprint); showPanel('parts'); }}>Review it</a>{' · '}
      <a href={partPageUrl(starterKey(footprint))} target="_blank" rel="noopener noreferrer" title="Its page in the parts library: where it stands now and who has checked it">Its page</a>
    </p>
  );
}

export function LibrariesPanel() {
  void tick.value;
  void installedLibs.value;
  const libs = availableLibraries();
  const pcbLibs = availablePcbLibraries();
  const dbLibs = dbLibContexts();
  const dbTables = dbLibs.flatMap((ctx) => ctx.doc().tables.filter((t) => t.enabled).map((t) => ({ ctx, table: t.name, label: tableLabel(ctx.name, t.name) })));
  const names = [...libs.map((l) => l.name), ...pcbLibs.map((l) => l.name), ...dbTables.map((t) => t.label)];
  const name = libSel.value && (libSel.value === ALL || names.includes(libSel.value)) ? libSel.value : names[0] ?? '';
  const [ref, setRef] = useState('');
  // System › View › Auto show symbol and model previews off: drawn only on asking
  const [peek, setPeek] = useState<string | null>(null);
  const [part, setPart] = useState(1);
  // A footprint model clicked in the list of models is the one the part is placed with (until the words change)
  const [picked, setPicked] = useState<{ key: string; model: number } | null>(null);
  const rows = useMemo<Row[]>(() => {
    const re = (() => { try { return new RegExp(maskSel.value.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'), 'i'); } catch { return /.*/; } })();
    // A mask with a star or a question mark is a mask, as it ever was; anything else is words: each found in the name or the
    // description, or, for a part, naming a package it comes in or reading as its value ("10k 0603", "npn sot-223")
    const masked = /[*?]/.test(maskSel.value);
    const hit = (a: string, b: string) => !maskSel.value || (masked ? re.test(a) || re.test(b) : wordsFind(maskSel.value, `${a} ${b}`));
    const sym = (name === ALL ? libs : libs.filter((l) => l.name === name)).flatMap((lib) => lib.symbols.flatMap((s): Row[] => {
      if (masked || !maskSel.value) return hit(s.libRef, s.description) ? [{ kind: 'sym', name: s.libRef, sym: s, lib }] : [];
      const choice = findPart(maskSel.value, s, lib.name);
      return choice ? [{ kind: 'sym', name: s.libRef, sym: s, lib, ...(choice.model !== undefined || choice.value !== undefined ? { choice } : {}) }] : [];
    }));
    const fps = (name === ALL ? pcbLibs : pcbLibs.filter((l) => l.name === name))
      .flatMap((lib) => lib.footprints.filter((f) => hit(f.name, f.description)).map((fp): Row => ({ kind: 'fp', name: fp.name, fp, lib })));
    const recs: Row[] = [];
    for (const t of name === ALL ? dbTables : dbTables.filter((x) => x.label === name)) {
      const data = dbLibData(t.ctx);
      const def = tableOf(t.ctx.doc(), t.table);
      const table = data === 'loading' || !def ? undefined : data.tables.find((d) => d.name.toLowerCase() === t.table.toLowerCase());
      if (data === 'loading' || !def || !table) continue;
      for (const r of table.rows) {
        const key = recordKey(def, table.columns, r);
        const m = recordModels(def, table.columns, r);
        if (!key || !hit(key, m.description)) continue;
        recs.push({ kind: 'db', name: key, lib: { name: t.label }, ctx: t.ctx, data, table: def.name, columns: table.columns, row: r, description: m.description, footprint: m.footprints[0]?.ref ?? '' });
      }
    }
    return [...sym, ...fps, ...recs];
  }, [libs.map((l) => `${l.name}:${l.symbols.length}`).join('|'), pcbLibs.map((l) => `${l.name}:${l.footprints.length}`).join('|'), dbTables.map((t) => t.label).join('|'), name, maskSel.value, tick.value]);
  const dbSel = dbTables.find((t) => t.label === name);
  const dbState = dbSel ? dbLibData(dbSel.ctx) : null;
  const dbNote = dbState === 'loading' ? `Reading ${dbSel!.ctx.name}'s database...` : dbState && dbState.error ? `${dbSel!.ctx.name}: ${dbState.error}` : dbState && !dbState.tables.some((d) => d.name.toLowerCase() === dbSel!.table.toLowerCase()) ? `${dbSel!.ctx.name}: its database has no table ${dbSel!.table}` : '';
  const sel = rows.find((r) => `${r.kind}:${r.lib.name}:${r.name}` === ref) ?? rows[0];
  const fpOnly = name !== ALL && pcbLibs.some((l) => l.name === name);
  const keyOf = (r: Row) => `${r.kind}:${r.lib.name}:${r.name}`;
  const dbRec = sel?.kind === 'db' ? (() => { const def = tableOf(sel.ctx.doc(), sel.table)!; const m = recordModels(def, sel.columns, sel.row); return { def, m, symbol: m.libRef ? recordSymbol(sel.data, m.libPath, m.libRef, libs) : null }; })() : null;
  // What is placed with the part: the footprint model clicked, else the one the words chose, else the part's own
  const fpModels = (r: Row) => (r.kind === 'sym' ? r.sym.bags.filter((b) => b.int('RECORD') === SR.IMPLEMENTATION && (b.get('MODELTYPE') ?? '').toUpperCase() === 'PCBLIB') : []);
  const choiceOf = (r: Row | undefined): PartChoice | undefined => {
    if (r?.kind !== 'sym') return undefined;
    const m = picked && picked.key === keyOf(r) ? fpModels(r)[picked.model] : undefined;
    return m ? { ...r.choice, model: picked!.model, footprint: m.get('MODELNAME') ?? '' } : r.choice;
  };
  const selChoice = choiceOf(sel);
  type Model = { name: string; type: string; fp?: number; current?: boolean };
  const models: Model[] = sel?.kind === 'db' ? [{ name: dbRec!.m.libRef || '(no symbol)', type: dbRec!.symbol ? 'Symbol' : 'Symbol (not found)' },
    ...dbRec!.m.footprints.map((f) => ({ name: f.ref, type: recordFootprint(sel.data, f.path, f.ref) ? 'Footprint' : 'Footprint (not found)' }))]
    : sel?.kind === 'sym' ? (() => {
      let k = 0;
      return sel.sym.bags.filter((b) => b.int('RECORD') === SR.IMPLEMENTATION).map((b): Model => {
        if ((b.get('MODELTYPE') ?? '').toUpperCase() !== 'PCBLIB') return { name: b.get('MODELNAME') ?? '', type: b.get('MODELTYPE') ?? '' };
        const fp = k++;
        return { name: b.get('MODELNAME') ?? '', type: 'Footprint', fp, current: selChoice?.model !== undefined ? fp === selChoice.model : b.get('ISCURRENT') === 'T' };
      });
    })()
    : sel ? [{ name: sel.fp.name, type: 'Footprint' }, ...sel.fp.prims.filter((p) => p.kind === 'body').map((p) => ({ name: (p as { modelName: string }).modelName || (p as { identifier: string }).identifier || '3D body', type: '3D Model' }))] : [];
  const place = (r = sel) => {
    if (!r) return;
    const ed = active.value?.editor;
    if (r.kind === 'fp') {
      // A footprint goes onto a board, through Place Component with it chosen
      if (!(ed instanceof PcbEditor) || ed instanceof PcbLibEditor) { notify('Open a PCB document to place footprints on', 'error'); return; }
      showDialog(PlaceComponentDialog, { footprints: [{ library: r.lib.name, footprint: r.fp }], initial: r.fp.name, onPlace: placeComponent });
      return;
    }
    if (!(ed instanceof SchEditor) || ed.libraryMode) { notify('Open a schematic sheet to place parts on', 'error'); return; }
    if (r.kind === 'db') {
      const def = tableOf(r.ctx.doc(), r.table);
      const m = def ? recordModels(def, r.columns, r.row) : null;
      const found = m?.libRef ? recordSymbol(r.data, m.libPath, m.libRef, libs) : null;
      if (!def || !found) { notify(`${r.name}: its symbol ${m?.libRef || '(none named)'}${m?.libPath ? ` in ${m.libPath}` : ''} wasn't found`, 'error'); return; }
      placePart({ items: dbPartRecords(found.sym, r.ctx.name, def, r.columns, r.row, defaultsOf(r.ctx.doc()), Math.min(part, found.sym.parts)), symbol: found.sym, library: r.ctx.name });
      (document.querySelector('.viewport') as HTMLElement | null)?.focus();
      return;
    }
    // (what the words chose goes with it: that package the one in use, that value typed in)
    const items = partRecords(r.sym, r.lib.name, Math.min(part, r.sym.parts));
    applyChoice(items, choiceOf(r));
    placePart({ items, symbol: r.sym, library: r.lib.name });
    (document.querySelector('.viewport') as HTMLElement | null)?.focus();
  };
  // A library that is installed for the session, or made by the program, saved as the file it is
  const file = name === ALL ? undefined : [...installedLibs.value, ...installedPcbLibs.value].find((f) => f.name === name);
  const chosen = selChoice ? [selChoice.value, selChoice.footprint].filter(Boolean).join(', ') : '';
  // A footprint of the starter library stands in the parts library as any part does: published by Konium Designer, unverified until checked
  const starterFp = !featureOn('starterLibrary') || !sel ? '' : sel.kind === 'fp' ? (sel.lib.name === STARTER_PCB_LIB ? sel.fp.name : '')
    : sel.kind === 'sym' && isStarterLibrary(sel.lib.name) ? selChoice?.footprint ?? symbolFootprint(sel.sym.bags) : '';
  // The model in use stays in view in the list of models
  const inUse = models.findIndex((m) => m.current);
  useEffect(() => { (document.querySelector('.lib-models .grid-row.on') as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' }); }, [sel ? keyOf(sel) : '', inUse]);
  return (
    <section class="panel libraries" aria-label="Libraries">
      <div class="lib-buttons">
        <button class="btn" onClick={async () => { const n = await installLibraries(); if (n) libSel.value = n; }}>Libraries...</button>
        <button class="btn" onClick={() => { libSel.value = ALL; (document.getElementById('lib-mask') as HTMLInputElement | null)?.focus(); }}>Search...</button>
        <button class="btn default" disabled={!sel} onClick={() => place()} title={sel ? `Place ${sel.name}${chosen ? ` (${chosen})` : ''}` : ''}>Place {sel ? sel.name : ''}{chosen ? ` (${chosen})` : ''}</button>
      </div>
      <div class="lib-pick">
        <select value={name} aria-label="Library" onChange={(e) => { libSel.value = (e.target as HTMLSelectElement).value; setRef(''); setPart(1); }}>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
          {names.length > 1 && <option value={ALL}>{ALL}</option>}
        </select>
        {file && <button type="button" class="ex-icon-btn" aria-label="Save the Library as a File" title={`Save ${file.name} as a file`} onClick={() => void saveFileAs(file.name, file.bytes).catch((e) => notify(e instanceof Error ? e.message : String(e), 'error'))}><Icon name="save" size={14} /></button>}
      </div>
      <input id="lib-mask" class="lib-mask" type="search" placeholder="Name, value, package: 10k 0603" title="Words find a part by its name, its value and a package it comes in; a mask with * or ? is a mask" value={maskSel.value} aria-label="Mask" onInput={(e) => { maskSel.value = (e.target as HTMLInputElement).value; setPicked(null); }} onKeyDown={(e) => e.stopPropagation()} />
      <div class="lib-list">
        <Grid
          cols={[
            { label: fpOnly ? 'Footprint Name' : 'Component Name', width: 'minmax(110px, 1fr)', get: (r: Row) => r.name },
            ...(name === ALL ? [{ label: 'Library', width: 'minmax(80px, 0.8fr)', get: (r: Row) => r.lib.name }] : []),
            { label: 'Description', width: 'minmax(100px, 1.3fr)', get: (r: Row) => (r.kind === 'sym' ? r.sym.description : r.kind === 'db' ? r.description : r.fp.description) },
            fpOnly ? { label: 'Pads', width: '48px', align: 'right' as const, get: (r: Row) => (r.kind === 'fp' ? r.fp.prims.filter((p) => p.kind === 'pad').length : '') }
              : { label: 'Footprint', width: 'minmax(70px, 0.7fr)', get: (r: Row) => (r.kind === 'sym' ? choiceOf(r)?.footprint ?? symbolFootprint(r.sym.bags) : r.kind === 'db' ? r.footprint : r.name) },
          ]}
          rows={rows} sel={sel ? rows.indexOf(sel) : null}
          onSel={(i) => { const r = rows[i]; if (r) { setRef(keyOf(r)); setPart(1); } }}
          onOpen={(i) => { const r = rows[i]; if (r) { setRef(keyOf(r)); place(r); } }}
          empty={dbNote || (names.length ? 'No components match.' : 'No libraries: add a .SchLib, .PcbLib or .DbLib with Libraries...')} />
      </div>
      {dbSel && dbState !== 'loading' && dbState?.error && (!dbSel.ctx.project || !dbSel.ctx.project.dir) && <div class="lib-buttons"><button class="btn" onClick={() => void chooseDbLibFolder(dbSel.ctx)}>Choose Folder...</button></div>}
      <p class="lib-count muted small">{rows.length} {fpOnly ? 'footprint' : 'component'}{rows.length === 1 ? '' : 's'}</p>
      <div class="lib-preview">{sel && !settings.autoPreviews && peek !== keyOf(sel) ? <button class="btn" onClick={() => setPeek(keyOf(sel))}>Preview</button> : sel?.kind === 'sym' ? <SymbolPreview bags={sel.sym.bags} part={Math.min(part, sel.sym.parts)} />
        : sel?.kind === 'db' ? (dbRec?.symbol ? <SymbolPreview bags={dbRec.symbol.sym.bags} part={Math.min(part, dbRec.symbol.sym.parts)} /> : <p class="muted small">Symbol {dbRec?.m.libRef || '(none named)'} not found</p>)
        : sel ? <FootprintPreview prims={sel.fp.prims} size={180} /> : null}</div>
      {(() => { const parts = sel?.kind === 'sym' ? sel.sym.parts : sel?.kind === 'db' ? dbRec?.symbol?.sym.parts ?? 1 : 1; return parts > 1 && (
        <div class="lib-parts">{Array.from({ length: parts }, (_, i) => <button key={i} class={`btn${part === i + 1 ? ' on' : ''}`} onClick={() => setPart(i + 1)}>Part {partLetter(i + 1)}</button>)}</div>
      ); })()}
      <div class="lib-models">
        <Grid cols={[{ label: 'Model Name', get: (m: Model) => m.name }, { label: 'Model Type', width: '90px', get: (m) => m.type }]} rows={models} empty="No models."
          sel={inUse < 0 ? null : inUse} onSel={(i) => { const m = models[i]; if (sel?.kind === 'sym' && m?.fp !== undefined) setPicked({ key: keyOf(sel), model: m.fp }); }} />
      </div>
      {starterFp && <StarterStanding footprint={starterFp} />}
    </section>
  );
}
