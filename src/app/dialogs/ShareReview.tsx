/**
 * File › Share for Review: which of the project's documents go, a word to the reviewers, how long
 * they are kept; then the link to give them. Links lists what was shared from this browser and what
 * was opened here, with everything their owner can do. File › Open Shared Design takes a link and
 * shows what it leads to before it is opened. The work is in app/shares.ts.
 */
import { useEffect, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { Icon } from '../icons';
import { closeDialog, showDialog } from './index';
import { ConfirmDialog } from './Confirm';
import { EmptyState, Tool } from '../panels/kv';
import { showPanel } from '../dock/store';
import { active, notify, projects, type Project } from '../state';
import { count } from '../../core/words';
import { locale } from '../../core/locale';
import { OFFLINE_NOTE, mayConnect } from '../../platform/network';
import { SHARE_MB, ShareError } from '../../platform/shareService';
import { readShareKey } from '../../share/link';
import { endShare, fetchDesign, forgetShare, keepLonger, keptShares, openArrived, projectAround, replaceShare, setWriterName, shareLink, shareProject, shareable, sharesTick, writer, type Arrived, type Kept } from '../shares';

export const sizeWords = (n: number): string => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const dayWords = (ms: number): string => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
const DAYS: [number, string][] = [[7, 'A week'], [30, '30 days'], [90, '90 days']];
/** The link, to give to somebody. */
export async function copyLink(key: string): Promise<void> {
  try { await navigator.clipboard.writeText(shareLink(key)); notify('The link is copied: whoever has it can open the design'); } catch { notify('The browser refused clipboard access: copy the link from its field', 'error'); }
}

export function ShareReviewDialog({ project, links = false }: { project: Project | null; links?: boolean }) {
  void sharesTick.value;
  const [round, setRound] = useState<Project | null>(null), given = round ?? project;
  // (a multi-board or harness project is made of other projects: each of those is shared by itself)
  const p = given && projects.value.includes(given) && /\.prjpcb$/i.test(given.name) ? given : null, alone = !given && /\.(schdoc|pcbdoc)$/i.test(active.value?.name ?? '') ? active.value : null, all = p ? shareable(p) : [];
  const [tab, setTab] = useState<'share' | 'links'>(links ? 'links' : 'share');
  const [off, setOff] = useState<Set<string>>(() => new Set(all.filter((d) => !d.usual).map((d) => d.name)));
  const [name, setName] = useState(writer().name), [note, setNote] = useState(''), [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [made, setMade] = useState<Kept | null>(null);
  const goes = all.filter((d) => !off.has(d.name)), list = keptShares(), offline = !mayConnect('share');
  const share = async () => {
    if (!p || !goes.length || busy) return;
    setBusy(true); setError(''); setWriterName(name);
    try { setMade(await shareProject(p, { names: goes.map((d) => d.name), days, note: note.trim().slice(0, 2000) })); showPanel('comments'); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <Dialog title="Share for Review" width={560} onClose={closeDialog} onAccept={() => { if (tab === 'share' && !made) void share(); return false; }} class="sharereview"
      footer={tab === 'share' && p && !made
        ? <><span class="muted small" role="status">{busy ? 'Sealing and sending…' : `${count(goes.length, 'document')}, ${sizeWords(goes.reduce((n, d) => n + d.bytes, 0))} before packing (${SHARE_MB} MB packed at most)`}</span><span class="spacer" />
          <button class="btn default" disabled={busy || !goes.length || offline} onClick={() => void share()}>Share</button><button class="btn" onClick={closeDialog}>Cancel</button></>
        : <><span class="spacer" /><button class="btn default" onClick={closeDialog}>Close</button></>}>
      <div class="dlg-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'share'} onClick={() => setTab('share')}>Share</button>
        <button role="tab" aria-selected={tab === 'links'} onClick={() => setTab('links')}>{`Links (${list.length})`}</button>
      </div>
      {tab === 'share' ? (!p
        ? <EmptyState icon="shareLink" title={given ? 'Not a PCB project' : alone ? `${alone.name} is in no project` : 'No project in front'}
          action={alone && <button class="btn default" onClick={() => { const n = projectAround(alone); setOff(new Set()); setRound(n); }}>Make a Project of It</button>}>
          {given ? 'It is made of other projects: open the one to share, and share that.' : alone ? 'A project goes behind the link. One is made round this document, in memory: save it or not, as you like.' : 'Open the project to share, or bring one of its documents to the front.'}</EmptyState>
        : made ? <Shared s={made} /> : (
          <div class="sr-form">
            <fieldset class="pd-group"><legend>What Goes: {p.name}</legend>
              <div class="sr-docs">
                {all.map((d) => <label key={d.name}><input type="checkbox" checked={!off.has(d.name)} onChange={() => { const n = new Set(off); if (n.has(d.name)) n.delete(d.name); else n.add(d.name); setOff(n); }} /><span title={d.name}>{d.name}</span><span class="muted">{sizeWords(d.bytes)}</span></label>)}
                {!all.length && <p class="muted">The project has no documents here.</p>}
              </div>
              <p class="muted small">As they are in the program now, unsaved changes included.</p>
            </fieldset>
            <fieldset class="pd-group sr-fields"><legend>For the Reviewers</legend>
              <label><span>Your name</span><input type="text" maxLength={60} value={name} placeholder="As they know you" onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
              <label class="top"><span>A word to them</span><textarea rows={3} maxLength={2000} value={note} placeholder="What to look at first" onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} /></label>
              <label><span>Kept for</span><select value={days} onChange={(e) => setDays(Number((e.target as HTMLSelectElement).value))}>{DAYS.map(([n, w]) => <option key={n} value={n}>{w}</option>)}</select></label>
            </fieldset>
            <p class="sr-warn"><Icon name="orderLook" /><span><b>Whoever has the link has the files</b>: they can open these documents, keep them and comment, with no account. The documents are sealed in this browser before they are sent, and the key is in the link alone, so konium.app keeps what it can't read. You can stop the link at any time; what somebody has opened by then stays with them.</span></p>
            {(error || offline) && <p class="sr-error" role="alert">{error || OFFLINE_NOTE}</p>}
          </div>))
        : <Links list={list} />}
    </Dialog>
  );
}

function Shared({ s }: { s: Kept }) {
  return (
    <div class="sr-form">
      <p><b>{s.project} is shared until {dayWords(s.until)}.</b> Give this link to whoever is to look at it:</p>
      <div class="sr-link"><input type="text" readOnly aria-label="Link" value={shareLink(s.key)} onFocus={(e) => (e.target as HTMLInputElement).select()} /><button class="btn default" onClick={() => void copyLink(s.key)}><Icon name="partsCopy" />Copy</button></div>
      <p class="muted">Their comments come into the Comments panel, which is open now, and stand as numbered pins on the sheets and the board. When you have changed the design, <b>Send What Is Here Now</b> under Links puts the new version behind the same link.</p>
    </div>
  );
}

function Links({ list }: { list: Kept[] }) {
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const run = async (s: Kept, what: () => Promise<string>) => { if (busy) return; setBusy(s.key); setError(''); try { notify(await what()); } catch (e) { setError(`${s.project}: ${(e as Error).message}`); } setBusy(''); };
  const projectOf = (s: Kept): Project | undefined => projects.value.find((p) => p.name.toLowerCase() === s.project.toLowerCase());
  const row = (s: Kept) => (
    <li key={s.key} class="sr-share">
      <div><b>{s.project}</b><span class="muted small">{`${s.owner ? '' : s.by ? `From ${s.by}. ` : ''}${count(s.docs.length, 'document')}, ${s.owner ? 'shared' : 'opened'} ${dayWords(s.made)}, kept until ${dayWords(s.until)}${s.version > 1 ? `, version ${s.version}` : ''}`}</span></div>
      <span class="sr-tools">
        <Tool icon="partsCopy" label="Copy the link" onClick={() => void copyLink(s.key)} />
        {s.owner ? <>
          <Tool icon="shareAgain" label="Send What Is Here Now" title={projectOf(s) ? 'Send What Is Here Now: the project as it stands takes the place of what was shared, under the same link; the comments stay' : 'Open the project first to send a newer version of it'} disabled={!!busy || !projectOf(s)} onClick={() => void run(s, async () => { const k = await replaceShare(projectOf(s)!, s); return `${s.project}: version ${k.version} is behind the link now`; })} />
          <Tool icon="shareLonger" label="Keep it 30 days from now" disabled={!!busy} onClick={() => void run(s, async () => `${s.project} is kept until ${dayWords((await keepLonger(s, 30)).until)}`)} />
          <Tool icon="partsRemove" label="Stop Sharing..." title="Stop Sharing: the design and its comments are deleted at konium.app" disabled={!!busy} onClick={() => showDialog(ConfirmDialog, { title: 'Stop Sharing', message: `Stop sharing ${s.project}?`, detail: 'The link opens nothing any more, and the design and its comments are deleted at konium.app. What somebody has opened stays with them.', yes: 'Stop Sharing', no: 'Keep It',
            onYes: () => { void endShare(s).then(() => notify(`${s.project} is no longer shared`), (e: Error) => notify(`${s.project}: ${e.message}`, 'error')); showDialog(ShareReviewDialog, { project: projects.value.find((p) => p.id === active.value?.projectId) ?? null, links: true }); } })} />
        </> : <>
          <Tool icon="open" label="Open it" disabled={!!busy} onClick={() => showDialog(OpenSharedDialog, { link: shareLink(s.key) })} />
          <Tool icon="partsRemove" label="Forget the link here" onClick={() => forgetShare(s.key)} />
        </>}
      </span>
    </li>
  );
  const mine = list.filter((s) => s.owner), theirs = list.filter((s) => !s.owner);
  return (
    <div class="sr-links">
      {!list.length && <EmptyState icon="shareLink" title="No links">What you share from this browser, and the shared designs you open in it, are listed here until their time is up.</EmptyState>}
      {mine.length > 0 && <fieldset class="pd-group"><legend>Shared from Here</legend><ul>{mine.map(row)}</ul></fieldset>}
      {theirs.length > 0 && <fieldset class="pd-group"><legend>Opened Here</legend><ul>{theirs.map(row)}</ul></fieldset>}
      {list.length > 0 && <p class="muted small">The links are kept in this browser alone. One you have shared can be stopped only from here.</p>}
      {(busy || error) && <p class={error ? 'sr-error' : 'muted'} role="status">{error || 'One moment…'}</p>}
    </div>
  );
}

/** File › Open Shared Design, and a link the program was opened with: what it leads to, then Open. */
export function OpenSharedDialog({ link = '' }: { link?: string }) {
  const [text, setText] = useState(link), [busy, setBusy] = useState(false), [error, setError] = useState(''), [got, setGot] = useState<Arrived | null>(null);
  const key = readShareKey(text);
  const look = async () => {
    if (busy) return;
    if (!key) { setError('That is not a link to a shared design: it ends in #share= and 32 letters and digits'); return; }
    setBusy(true); setError('');
    try { setGot(await fetchDesign(key)); } catch (e) { setError(e instanceof ShareError && e.gone ? 'There is no design behind this link: its time is up, or whoever shared it has stopped it.' : (e as Error).message); }
    setBusy(false);
  };
  useEffect(() => { if (link) void look(); }, []);
  const open = () => { if (!got) return; closeDialog(); const p = openArrived(got); showPanel('comments'); if (!p) notify('Opened. There is no project among its files, so its comments are not shown', 'error'); };
  return (
    <Dialog title="Open Shared Design" width={520} onClose={closeDialog} onAccept={() => { if (got) open(); else void look(); return false; }} class="sharereview"
      footer={<><span class="muted small" role="status">{busy ? 'Fetching and opening the seal…' : ''}</span><span class="spacer" />
        {got ? <button class="btn default" onClick={open}>Open</button> : <button class="btn default" disabled={busy || !text.trim()} onClick={() => void look()}>Look</button>}
        <button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="sr-form">
        {!got && <fieldset class="pd-group sr-fields"><legend>The Link You Were Given</legend>
          <label><span>Link</span><input type="text" value={text} placeholder="https://konium.app/app/#share=..." onInput={(e) => { setText((e.target as HTMLInputElement).value); setError(''); }} /></label></fieldset>}
        {got && <>
          <p><b>{got.note.project || got.files[0]!.name}</b>{got.note.by ? `, shared by ${got.note.by}` : ''}{got.note.made ? ` on ${dayWords(got.note.made)}` : ''}. It is kept until {dayWords(got.until)}{got.notes ? ` and has ${count(got.notes, 'note')} on it` : ''}.</p>
          {got.note.note && <blockquote class="sr-note">{got.note.note}</blockquote>}
          <fieldset class="pd-group"><legend>{count(got.files.length, 'File')}</legend>
            <div class="sr-docs plain">{got.files.map((f) => <div key={f.name}><span title={f.name}>{f.name}</span><span class="muted">{sizeWords(f.bytes.length)}</span></div>)}</div></fieldset>
          <p class="muted small">It opens as a project in memory: nothing is written to this computer until you save it. The name above is what the sender typed; nobody has checked it.</p>
        </>}
        {error && <p class="sr-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
