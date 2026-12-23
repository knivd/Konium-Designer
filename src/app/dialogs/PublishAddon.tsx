/**
 * Publish to the Library (R28): a script of yours, a component library, or a colour theme, given to everyone. The
 * window is Publish to the World Library's (a part's) in every way that can be the same: what
 * goes and what does not, the sign-in by a mailed link, the name to show, the agreement that it
 * is given to the public domain, and the press that sends it. What is asked for beside those is
 * its name and a line saying what it does.
 *
 * Nothing is sent before a press: opening the window asks the service only whether it is there.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { Icon } from '../icons';
import { notify } from '../state';
import { EmptyState } from '../panels/kv';
import { LibrarySignIn, SignOutTool } from './LibrarySignIn';
import { webLink } from '../../core/webLink';
import { count } from '../../core/words';
import { OFFLINE_NOTE, mayConnect } from '../../platform/network';
import { APP_VERSION } from '../../platform/distribution';
import { LibraryError, libraryConfig, whoAmI, type LibraryConfig } from '../../platform/libraryService';
import { addonProblems, publishAddon, type LibraryFile, type PublishedAddon, type Publishing } from '../../platform/addonService';
import { LICENCE_NAME, LICENCE_URL, MAX_NOTE, shownName } from '../../model/worldLibrary';
import { KIND_NAMES, LIBRARY_ORDER, MAX_ADDON_NAME, addonKey, contentText, readTheme, scriptRunsOn, type AddonKind, type LibraryPart } from '../../model/addons';
import { librarySession, syncSession } from '../worldLibrary';
import { catalogue, notePublished, readCatalogue } from '../addons';
import { themeCount } from '../themes';
import { chosenFile, holdsWords, libraryChoices } from '../addonLibraries';

const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const WORKS_ON = { board: 'works on a board or a footprint', sheet: 'works on a schematic sheet', both: 'works on a board and on a sheet', '': 'changes nothing in a document' } as const;

export function PublishAddonDialog({ kind, name: firstName = '', text = '', id = '' }: {
  kind: AddonKind;
  /** The script's or the theme's name here: what its name in the library starts as. */
  name?: string;
  /** The script's text, or the theme's file. (A component library's files are chosen in the window.) */
  text?: string;
  /** Which script or theme of yours this is (so that it is known as the published one afterwards). */
  id?: string;
}) {
  const session = librarySession.value;
  const word = KIND_NAMES[kind].one.toLowerCase();
  const [config, setConfig] = useState<LibraryConfig | null | 'asking'>('asking');
  const [name, setName] = useState(firstName.slice(0, MAX_ADDON_NAME));
  const [summary, setSummary] = useState('');
  const [author, setAuthor] = useState(session?.user.name ?? '');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; list: string[] } | null>(null);
  const [done, setDone] = useState<PublishedAddon | null>(null);
  const alive = useRef(true);
  // A component library: its symbols and its footprints, each chosen among the libraries in reach
  const offered = useMemo(() => ({ sch: kind === 'library' ? libraryChoices('sch') : [], pcb: kind === 'library' ? libraryChoices('pcb') : [] }), []);
  const [picks, setPicks] = useState<Record<LibraryPart, string>>({ sch: '', pcb: '' });
  const files = useMemo(() => {
    const out: LibraryFile[] = [], bad: string[] = [];
    for (const part of LIBRARY_ORDER) {
      const c = offered[part].find((x) => x.name === picks[part]);
      if (c) { try { out.push(chosenFile(c)); } catch (e) { bad.push(e instanceof Error ? e.message : String(e)); } }
    }
    return { out, bad };
  }, [picks]);
  const pick = (part: LibraryPart, value: string) => {
    setError(null);
    const base = value.replace(/\.[a-z]+$/i, '');
    // (the other half goes with it when there is one of the same name, and the name is offered as the add-on's)
    const other: LibraryPart = part === 'sch' ? 'pcb' : 'sch', twin = offered[other].find((x) => x.name.replace(/\.[a-z]+$/i, '').toLowerCase() === base.toLowerCase());
    setPicks((p) => ({ ...p, [part]: value, ...(value && twin && !p[other] ? { [other]: twin.name } : {}) }));
    if (value) setName((n) => n || base.slice(0, MAX_ADDON_NAME));
  };
  const publishing: Publishing = kind === 'library' ? { kind, name, summary, files: files.out } : { kind, name, summary, text };
  const problems = useMemo(() => [...files.bad, ...addonProblems(publishing)], [kind, name, summary, text, files]);
  const goes = useMemo(() => (kind === 'library' ? '' : contentText(kind, text, name)), [kind, text, name]);
  const goesSize = useMemo(() => new TextEncoder().encode(goes).byteLength, [goes]);
  const fail = (e: unknown) => { syncSession(); setError({ text: e instanceof Error ? e.message : String(e), list: e instanceof LibraryError ? e.problems : [] }); };

  const askConfig = (again = false) => {
    setConfig('asking');
    void libraryConfig(fetch, again).then((c) => { if (alive.current) setConfig(c); });
  };
  useEffect(() => {
    askConfig();
    // (a pass kept from an earlier day: the service says whether it still takes it, and under which name)
    if (session) void whoAmI().then((u) => { if (!alive.current) return; syncSession(); if (u?.name) setAuthor((n) => n || u.name); }).catch(() => { /* asked again when publishing */ });
    return () => { alive.current = false; };
  }, []);

  const publish = async () => {
    setBusy(true); setError(null);
    try {
      const p = await publishAddon(publishing, { agreed, author: shownName(author), app: APP_VERSION });
      if (!alive.current) return;
      notePublished(p.entry, kind === 'library' ? files.out.map((x) => x.called).join('\n') : id);
      setDone(p);
      notify(p.unchanged ? `${p.entry.name} is in the library as it is already` : `${p.entry.name} is in the library`);
      if (catalogue.value.state !== 'idle') void readCatalogue();
    } catch (e) { if (alive.current) fail(e); }
    if (alive.current) setBusy(false);
  };

  const off = !mayConnect('library');
  const ready = config !== 'asking' && !!config?.ready && config.addons;
  const can = ready && !!session && agreed && !problems.length && !busy;
  const steps: { name: string; done: boolean; stop?: boolean }[] = [
    { name: problems.length ? (kind === 'library' ? 'Choose and name it' : 'Name it and say what it does') : kind === 'library' ? 'Chosen and named' : 'Named and described', done: !problems.length },
    { name: session ? 'Signed in' : 'Sign in', done: !!session },
    { name: agreed ? 'Given to the public domain' : 'Give it to the public domain', done: agreed },
    { name: 'Publish', done: false },
  ];
  const now = steps.findIndex((s) => !s.done);
  const why = problems.length ? (kind === 'library' && !files.out.length ? 'First: choose the library (step 1)' : 'First: its name and what it does (step 1)') : !session ? 'Next: sign in (step 2)' : !agreed ? 'Next: tick the agreement (step 3)' : '';
  const key = addonKey(name);
  const theme = kind === 'theme' ? readTheme(text).theme : null;
  const lines = kind === 'script' ? goes.split('\n').length - 1 : 0;

  return (
    <Dialog title={`Publish a ${KIND_NAMES[kind].title} to the Library`} width={540} onClose={closeDialog} class="pubpart pubaddon"
      footer={done ? <><span class="spacer" /><button class="btn default" onClick={closeDialog}>Close</button></> : <>
        {ready && !off && !can && why && !busy && <span class="pub-why"><Icon name="chevronRight" size={12} />{why}</span>}
        <span class="spacer" />
        <button class="btn default kv-cta" disabled={!can} title={why} onClick={() => void publish()}><Icon name="partsPublish" />{busy ? 'Publishing...' : 'Publish'}</button>
        <button class="btn" disabled={busy} onClick={closeDialog}>Cancel</button>
      </>}>
      <div class="pub-part">
        <Icon name={kind === 'script' ? 'addonScript' : kind === 'library' ? 'addonLibrary' : 'addonTheme'} size={22} />
        <span class="parts-row-text"><b>{done ? done.entry.name : name || firstName || 'Your component library'}</b><span>{kind === 'script' ? `A script that ${WORKS_ON[scriptRunsOn(goes)]}` : kind === 'library' ? (files.out.length ? `A component library of ${holdsWords(files.out.find((x) => x.part === 'sch')?.holds ?? 0, files.out.find((x) => x.part === 'pcb')?.holds ?? 0)}` : 'Symbols, footprints, or both') : `A colour theme of ${count(theme ? themeCount(theme) : 0, 'colour')}`}</span></span>
        {done && <span class="pub-status ps-confirmed">Revision {done.entry.revision}</span>}
      </div>

      {done ? (
        <div class="pub-done" role="status">
          <span class="parts-mark pm-note"><Icon name="partsOk" size={28} /></span>
          <b>{done.entry.name} is in the library{done.unchanged ? ' as it is already' : done.entry.revision > 1 ? `, revision ${done.entry.revision}` : ''}</b>
          <span>Anyone who opens Tools › Add-ons finds it in the list from now on, and can install it. Publish it again from here when you have changed it: those who have it are offered the new revision.</span>
          {webLink(done.url) && <a class="parts-link" href={webLink(done.url)} target="_blank" rel="noopener noreferrer">See it in the library's repository<Icon name="partsLink" size={12} /></a>}
        </div>
      ) : off ? (
        <EmptyState icon="partsWorld" title="Network activity is off">{OFFLINE_NOTE}.</EmptyState>
      ) : config === 'asking' ? (
        <div class="pub-asking" role="status"><span class="pub-spin" />Asking the library...</div>
      ) : !ready ? (
        <EmptyState icon="partsWorld" title={config ? 'The library takes no add-ons yet' : 'The library can\'t be reached'}
          action={<button class="btn" onClick={() => askConfig(true)}><Icon name="partsWorld" />Try Again</button>}>
          {config ? `The Konium service has not been given its add-ons yet. Your ${word} stays in this browser, and goes out as a file meanwhile.` : `Either there is no connection, or the service is not there. Your ${word} stays in this browser, and goes out as a file meanwhile.`}
        </EmptyState>
      ) : (<>
        <ol class="pub-steps" aria-label="The steps to a published add-on">
          {steps.map((s, i) => <li key={i} class={s.done ? 'done' : s.stop ? 'stop' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>
            <span class="pub-step-n">{s.done ? <Icon name="partsOk" size={11} /> : i + 1}</span><span>{s.name}</span></li>)}
        </ol>

        <div class="kv-head"><h4><span class="pub-n">1</span>What it is</h4></div>
        <div class="pub-form">
          {kind === 'library' && LIBRARY_ORDER.map((part) => [
            <label key={`l${part}`} for={`addon-${part}`}>{part === 'sch' ? 'Symbols' : 'Footprints'}</label>,
            <select key={`s${part}`} id={`addon-${part}`} value={picks[part]} disabled={busy || !offered[part].length} onChange={(e) => pick(part, (e.target as HTMLSelectElement).value)}>
              <option value="">{offered[part].length ? 'none' : `no ${part === 'sch' ? 'symbol' : 'footprint'} library is open, in the project or installed`}</option>
              {offered[part].map((c) => <option key={c.name} value={c.name}>{c.name} ({c.from === 'open' ? 'open' : c.from === 'installed' ? 'installed' : `in ${c.from}`})</option>)}
            </select>])}
          <label for="addon-name">Name</label>
          <input id="addon-name" type="text" value={name} maxLength={MAX_ADDON_NAME} disabled={busy} onInput={(e) => { setName((e.target as HTMLInputElement).value); setError(null); }} />
          <label for="addon-summary">What it does</label>
          <input id="addon-summary" type="text" value={summary} maxLength={MAX_NOTE} disabled={busy} placeholder="in a line, for the library's list" onInput={(e) => { setSummary((e.target as HTMLInputElement).value); setError(null); }} />
        </div>
        <ul class="pub-goes">
          {kind === 'library' ? files.out.map((x) => (
            <li key={x.part}><Icon name={x.part === 'sch' ? 'partsSymbol' : 'partsFootprint'} /><span>{x.called}<small>{count(x.holds, x.part === 'sch' ? 'symbol' : 'footprint')}{x.part === 'pcb' ? ', with their 3D bodies' : ''}</small></span><em>{size(x.bytes.byteLength)}</em></li>))
            : kind === 'script'
            ? <li><Icon name="addonScript" /><span>The script's text<small>{count(lines, 'line')}; it runs for others where it runs for you, in the sandbox</small></span><em>{size(goesSize)}</em></li>
            : <li><Icon name="addonTheme" /><span>The theme's colours<small>{count(theme ? Object.keys(theme.layers).length : 0, 'board layer')} and {count(theme ? Object.keys(theme.colours).length : 0, 'other colour')}</small></span><em>{size(goesSize)}</em></li>}
          <li><Icon name="partsLink" /><span>Its address in the library<small>{key ? `addons/${kind}/${key}` : 'made from its name'}</small></span><em /></li>
        </ul>
        <p class="kp-note"><Icon name="partsLocal" size={13} /><span>Nothing of your designs goes, and nothing else of this computer.{kind === 'script' ? ' Read the script through first: what is in its text is published with it.' : kind === 'library' ? ' The whole library goes, every symbol and footprint in it with its parameters.' : ''}</span></p>
        {problems.length > 0 && (files.bad.length > 0 || summary || (name !== firstName && kind !== 'library')) && <ul class="parts-checks">{problems.map((t, i) => <li key={i} class="pm-error"><Icon name="warn" size={14} /><span>{t}</span></li>)}</ul>}

        <div class="kv-head"><h4><span class="pub-n">2</span>Who publishes</h4>
          <span class="kv-tools"><SignOutTool disabled={busy} onOut={() => setError(null)} /></span>
        </div>
        <div class="pub-form">
          <LibrarySignIn canMail={config.signIn} disabled={busy} onError={(e) => (e ? fail(e) : setError(null))} onSession={(u) => setAuthor((n) => n || u.user.name)} />
          <label for="pub-name">Shown as</label>
          <input id="pub-name" type="text" value={author} maxLength={40} placeholder={session ? `your number, ${session.user.id}` : 'your contributor number'} onInput={(e) => setAuthor((e.target as HTMLInputElement).value)} />
        </div>
        <p class="kp-note"><Icon name="partsMail" size={13} /><span>{config.signIn
          ? 'No password: a link is mailed to you, and this window shows a code to type on the page the link opens. The address is kept by the library to sign you in and to reach you about what you published, and is never published. Beside the add-on stands the name above, or your contributor number.'
          : 'The library can\'t mail sign-in links yet: publishing opens when it can.'}</span></p>

        <div class="kv-head"><h4><span class="pub-n">3</span>The agreement</h4></div>
        <label class="pub-agree">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed((e.target as HTMLInputElement).checked)} />
          <span>I {kind === 'library' ? 'drew' : kind === 'theme' ? 'made' : 'wrote'} this {word}, or may give it away, and I give it to the public domain under <a class="parts-link" href={LICENCE_URL} target="_blank" rel="noopener noreferrer">{LICENCE_NAME}<Icon name="partsLink" size={12} /></a>: anyone may use it, change it and pass it on, for any purpose, without asking and without naming me.</span>
        </label>
        <p class="kp-note"><Icon name="partsWorld" size={13} /><span>{kind === 'library' ? 'A library that came with another program, or from a maker of parts, is not yours to give away unless its owner says so. ' : ''}Once published it is in the library's public repository, where its history stays. Only you can publish it again under this name.</span></p>
        {error && <div class="pub-error" role="alert"><p>{error.text}{/[.:!?]$/.test(error.text) ? '' : '.'}</p>{error.list.length > 0 && <ul>{error.list.map((t, i) => <li key={i}>{t}</li>)}</ul>}</div>}
      </>)}
    </Dialog>
  );
}
