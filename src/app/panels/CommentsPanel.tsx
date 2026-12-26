/**
 * Comments (R34): what was written on the design in front, shared for review by a link. New ones are
 * pinned by a click on the sheet or the board; each is answered, resolved or taken back here, and a
 * click on one goes to its place. While the panel shows, what others write comes in every half
 * minute. The work is in app/shares.ts.
 */
import { useEffect, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { Icon } from '../icons';
import { EmptyState, SectionHead, Tool } from './kv';
import { active, currentProjectId, notify, projects, tick, type Project } from '../state';
import { showDialog } from '../dialogs';
import { OpenSharedDialog, ShareReviewDialog, copyLink, dayWords } from '../dialogs/ShareReview';
import { PickTool } from '../../editors/Editor';
import { PcbEditor } from '../../editors/pcb/PcbEditor';
import { saveFileAs } from '../../platform/fs';
import { locale } from '../../core/locale';
import { count } from '../../core/words';
import { TEXT_MOST, reviewText, type Anchor, type Comment } from '../../share/review';
import { addAnswer, addComment, anchorAt, fetchDesign, goToComment, openArrived, pickedComment, pinsTick, refreshReview, reviewOf, setDone, setWriterName, showDone, showPins, takeBack, writer, type Review } from '../shares';

const EVERY = 30_000;
/** The comment being written: where it goes (null: the design as a whole), or that a place is being picked. */
export const draft = signal<{ project: string; at: Anchor | null; text: string } | null>(null);
const whenWords = (ms: number) => new Date(ms).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const whereWords = (a: Anchor | null): string => (!a ? 'The whole design' : `${a.part ?? (a.net ? `Net ${a.net}` : 'A place')} on ${a.doc}`);

export const projectInFront = (): Project | null => { const od = active.value; return projects.value.find((p) => p.id === od?.projectId) ?? (od ? null : projects.value.find((p) => p.id === currentProjectId.value) ?? projects.value[0] ?? null); };
/** A place picked by a click in the document in front, then the words. */
export function startComment(): void {
  const od = active.value, p = projectInFront();
  if (!p || !reviewOf(p)) { notify('This design is not shared: File › Share for Review', 'error'); return; }
  const e = od?.editor;
  if (!od || !e) { draft.value = { project: p.id, at: null, text: draft.value?.text ?? '' }; return; }
  // (a place is picked on the flat board)
  if (e instanceof PcbEditor) e.set3d(false);
  e.setTool(new PickTool(e, 'Comment: click the part, the net or the place it is about (right-click to leave it)', (q) => { draft.value = { project: p.id, at: anchorAt(od, q.raw), text: draft.value?.text ?? '' }; return true; }));
  tick.value++;
}

export function CommentsPanel() {
  void tick.value; void pinsTick.value;
  const p = projectInFront(), r = reviewOf(p);
  // What is new, at once and then every half minute while the panel shows and the window is in sight
  useEffect(() => {
    if (!r) return;
    if (Date.now() - r.asked > EVERY / 2) void refreshReview(r);
    const t = setInterval(() => { if (!r.gone && (typeof document === 'undefined' || document.visibilityState === 'visible')) void refreshReview(r); }, EVERY);
    return () => clearInterval(t);
  }, [r]);
  if (!p || !r) return (
    <div class="panel-body commentspanel">
      <EmptyState icon="shareLink" title={p ? `${p.name} is not shared` : 'No shared design in front'}
        action={<>{p && <button class="btn default" onClick={() => showDialog(ShareReviewDialog, { project: p })}><Icon name="shareLink" />Share for Review...</button>}<button class="btn" onClick={() => showDialog(OpenSharedDialog, { link: '' })}><Icon name="open" />Open Shared Design...</button></>}>
        Share a design by a link, and what others write about it comes in here, pinned to its parts, nets and places.
      </EmptyState>
    </div>
  );
  return <Shown p={p} r={r} />;
}

function Shown({ p, r }: { p: Project; r: Review }) {
  // (the review is one object that changes in place: what tells of it is read here too)
  void pinsTick.value; void tick.value;
  const [name, setName] = useState(writer().name), [sending, setSending] = useState(false);
  const d = draft.value?.project === p.id ? draft.value : null, open = r.list.filter((c) => !c.done), list = showDone.value ? r.list : open, done = r.list.length - open.length;
  const send = async () => {
    if (!d || !d.text.trim() || sending) return;
    setSending(true); setWriterName(name);
    try { pickedComment.value = await addComment(r, d.text.trim(), d.at); draft.value = null; } catch (e) { notify(`The comment was not sent: ${(e as Error).message}`, 'error'); }
    setSending(false);
  };
  const newer = async () => { try { openArrived(await fetchDesign(r.share.key)); notify(`Version ${r.newer} is open beside the one before`); } catch (e) { notify((e as Error).message, 'error'); } };
  const report = () => void saveFileAs(`${p.name.replace(/\.[^.]+$/, '')} - Review.txt`, new TextEncoder().encode(reviewText({ project: p.name, list: r.list, when: new Date(), stamp: whenWords })));
  return (
    <div class="panel-body commentspanel">
      <section aria-label="Shared design">
        <SectionHead title={r.share.project}>
          <Tool icon="partsRefresh" label="Look for new comments" disabled={r.busy} onClick={() => void refreshReview(r)} />
          <Tool icon={showPins.value ? 'encEye' : 'encEyeOff'} label={showPins.value ? 'Hide the pins' : 'Show the pins'} onClick={() => { showPins.value = !showPins.value; pinsTick.value++; }} />
          <Tool icon="anReport" label="Save the comments as a text..." disabled={!r.list.length} onClick={report} />
          <Tool icon="partsCopy" label="Copy the link" onClick={() => void copyLink(r.share.key)} />
          <Tool icon="shareLink" label="Links..." title="Links: send a newer version, keep it longer, stop sharing" onClick={() => showDialog(ShareReviewDialog, { project: p, links: true })} />
        </SectionHead>
        <p class="muted small">{r.gone ? 'It is shared no more: its time is up, or whoever shared it has stopped it.' : `${r.share.owner ? 'Shared by you' : r.share.by ? `Shared by ${r.share.by}` : 'Shared with you'}, kept until ${dayWords(r.share.until)}.`}</p>
        {r.share.note && !r.share.owner && <blockquote class="sr-note">{r.share.note}</blockquote>}
        {r.newer > 0 && !r.gone && !r.share.owner && <p class="cm-newer"><Icon name="orderLook" /><span>There is a newer version of this design.</span><button class="linklike" onClick={() => void newer()}>Open it</button></p>}
        {r.error && !r.gone && <p class="sr-error" role="alert">{r.error}</p>}
      </section>
      {!r.gone && (d ? (
        <section aria-label="New comment" class="cm-new">
          <SectionHead title="New Comment"><Tool icon="partsRemove" label="Leave it" onClick={() => { draft.value = null; }} /></SectionHead>
          <p class="cm-where"><Icon name="cmPin" /><span>{whereWords(d.at)}</span><button class="linklike" onClick={startComment}>Pick another place</button></p>
          <textarea rows={4} maxLength={TEXT_MOST} aria-label="Comment" placeholder="What should be looked at or changed?" autofocus value={d.text} onInput={(e) => { draft.value = { ...d, text: (e.target as HTMLTextAreaElement).value }; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }} />
          <div class="cm-send"><label>Your name <input type="text" maxLength={60} aria-label="Your name" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label><button class="btn default" disabled={sending || !d.text.trim()} onClick={() => void send()}>Send</button></div>
        </section>
      ) : (
        <div class="cm-start"><button class="btn default" onClick={startComment}><Icon name="cmPin" />Pin a Comment</button><button class="btn" onClick={() => { draft.value = { project: p.id, at: null, text: '' }; }}>General Comment</button></div>
      ))}
      <section aria-label="Comments" class="cm-all">
        <div class="cm-head"><h4>{count(open.length, 'open comment')}</h4>{done > 0 && <label><input type="checkbox" checked={showDone.value} onChange={() => { showDone.value = !showDone.value; pinsTick.value++; }} />{`Show ${count(done, 'resolved one')}`}</label>}</div>
        {!list.length && <p class="muted">{r.busy && !r.asked ? 'Asking…' : r.list.length ? 'All are resolved.' : 'Nobody has written anything yet.'}</p>}
        <ul class="cm-list">{list.map((c) => <Row key={c.id} p={p} r={r} c={c} />)}</ul>
      </section>
    </div>
  );
}

function Row({ p, r, c }: { p: Project; r: Review; c: Comment }) {
  const [answering, setAnswering] = useState<string | null>(null), [busy, setBusy] = useState(false), me = writer().who, on = pickedComment.value === c.id;
  const run = async (f: () => Promise<void>) => { if (busy) return; setBusy(true); try { await f(); } catch (e) { notify((e as Error).message, 'error'); } setBusy(false); };
  const answer = () => run(async () => { if (answering?.trim()) { await addAnswer(r, c.id, answering.trim()); setAnswering(null); } });
  return (
    <li class={`cm-item${on ? ' on' : ''}${c.done ? ' done' : ''}`} ref={(el) => { if (on && el && !el.dataset.seen) { el.dataset.seen = '1'; el.scrollIntoView({ block: 'nearest' }); } else if (!on && el) delete el.dataset.seen; }}>
      <button class="cm-go" title={c.at ? 'Go to its place' : undefined} onClick={() => goToComment(p, c)}>
        <span class="cm-no">{c.no}</span>
        <span class="cm-by"><b>{c.by.name || 'Somebody'}</b><span class="muted small">{whenWords(c.when)}</span></span>
        <span class="cm-at small">{whereWords(c.at)}{c.ver && r.share.version && c.ver < r.share.version ? `, on version ${c.ver}` : ''}</span>
      </button>
      <p class="cm-text">{c.text}</p>
      {c.answers.map((a) => <div key={a.id} class="cm-answer"><span class="cm-by"><b>{a.by.name || 'Somebody'}</b><span class="muted small">{whenWords(a.when)}</span></span><p class="cm-text">{a.text}</p>
        {a.by.who === me && !r.gone && <button class="linklike small" disabled={busy} onClick={() => void run(() => takeBack(r, a.id))}>Take back</button>}</div>)}
      {c.done && <p class="muted small">{`Resolved by ${c.done.by.name || 'somebody'}, ${whenWords(c.done.when)}`}</p>}
      {!r.gone && (answering === null ? (
        <div class="cm-acts">
          <button class="linklike" onClick={() => setAnswering('')}>Answer</button>
          <button class="linklike" disabled={busy} onClick={() => void run(() => setDone(r, c.id, !c.done))}>{c.done ? 'Open again' : 'Resolve'}</button>
          {c.by.who === me && <button class="linklike" disabled={busy} onClick={() => void run(() => takeBack(r, c.id))}>Take back</button>}
        </div>
      ) : (
        <div class="cm-reply"><textarea rows={2} maxLength={TEXT_MOST} aria-label={`Answer to comment ${c.no}`} autofocus value={answering} onInput={(e) => setAnswering((e.target as HTMLTextAreaElement).value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void answer(); } if (e.key === 'Escape') { e.stopPropagation(); setAnswering(null); } }} />
          <div class="cm-acts"><button class="btn default" disabled={busy || !answering.trim()} onClick={() => void answer()}>Send</button><button class="btn" onClick={() => setAnswering(null)}>Cancel</button></div></div>
      ))}
    </li>
  );
}
