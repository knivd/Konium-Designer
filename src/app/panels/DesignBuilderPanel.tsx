/**
 * Prompt to Gerbers (Project › Prompt to Gerbers, a button beside Live Simulation, a box on the Home page): what somebody wants, in their own words, to a
 * schematic, a board and the files a board house asks for. The model chosen picks circuit blocks and joins them
 * (src/ai/designJob.ts); the program works out every value, checks the whole and draws the sheet (src/design), then places and
 * routes a board by what the blocks know of their layout, and checks it as Ready to Order does. Its questions are answered here;
 * the result says what it is made of and why, what each supply gives and takes, what was assumed, and what the blocks can't do.
 * What was asked and made stays while the panel is closed.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { Icon } from '../icons';
import { AiOff, AiSettings, SectionHead, Tool } from './kv';
import { openMenuAt } from '../MenuBar';
import { currentProjectId, projects, tick, type Project } from '../state';
import { dockPanel, showPanel } from '../dock/store';
import { changedIn, makeTheBoard, openDesign, orderVerdict, roomIn, writeTheFiles, type BoardAsk, type BoardDone, type Opened } from '../designRun';
import { showDialog } from '../dialogs';
import { remindToCheck } from '../dialogs/CheckResult';
import { ConfirmDialog } from '../dialogs/Confirm';
import { ModelOptions, modelName } from './aiModels';
import { FAB_HOUSES } from '../../model/fabSets';
import type { RouteJob } from '../../model/autoroute';
import { settings, updateSettings } from '../../core/settings';
import { count } from '../../core/words';
import { DESIGN, MAX_OWN, type DesignInput } from '../../ai/designJob';
import { shownId } from '../../ai/models';
import { AiError, NOT_YET, allowanceNote, destination, estimateCost, estimateTokens, jobModel, listModels, modelFor, withJobModel, money, runJob, serviceConfig, serviceRuns, type ModelInfo, type ServiceConfig } from '../../ai/client';
import type { Built } from '../../design/run';
import type { Placed } from '../../design/compose';
import { readable, sourceOf, type Values } from '../../design/block';
import { keepBlock, ownBlocks, readyParts, removeBlock, restoreBlocks } from '../ownBlocks';
import { blockFromDatasheet, showBlock } from '../dialogs/BlockBuilder';

interface State { brief: string; answers: { ask: string; answer: string }[]; /** What was asked last: answers to its questions go with the same. */ asked?: DesignInput; built: Built | null; ms: number; /** Made by hand from a list of the program's own, not by a model. */ example?: string; /** …and the line at the foot of its sheet. */ foot?: string; /** Where the sheet was opened. */ opened?: Opened; board?: BoardDone }
const state = signal<State>({ brief: '', answers: [], built: null, ms: 0 });
/** For tests and scripts of the page. */
export const designBuilderState = (): State => state.value;
/** What a list of blocks usually comes to (tokens, with the model's thinking) [est]. */
const TYPICAL_OUT = 7000;
/** The board asked for, and whether to go on to it by itself. Kept between designs of this session. */
const asked = signal<{ on: boolean; w: string; h: string; layers: BoardAsk['layers']; holes: boolean; house: string }>({ on: true, w: '', h: '', layers: 0, holes: true, house: FAB_HOUSES[0]!.id });
/** The project a design is to go into: its id, or none for a project of its own. */
const target = signal('');
/** Steps on when somebody comes from a menu, a button or the Home page: the box for the words takes the focus. */
const called = signal(0);
/** The panel, for a project (a design goes into that one) and with what somebody has written already. */
export function promptToGerbers(o: { project?: Project | null; brief?: string } = {}): void {
  if (o.project) { currentProjectId.value = o.project.id; target.value = o.project.id; }
  if (o.brief?.trim()) state.value = { ...state.value, brief: o.brief.trim() };
  dockPanel('designBuilder'); called.value++;
}
const took = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`; };
const volts = ([a, b]: [number, number]) => (Math.abs(a - b) < 0.005 ? a.toFixed(2) : `${a.toFixed(2)} to ${b.toFixed(2)}`);
const ma = (a: number) => (a === Infinity ? '' : a < 1 ? `${Math.round(a * 1000)} mA` : `${a.toFixed(2)} A`);
const start = (brief: string, answers: State['answers']): DesignInput => ({ brief, answers, previous: '', faults: [], change: '' });

/** The choices a block was made with that are not the usual ones. */
function chosen(p: Placed): string {
  const show = (k: string, v: Values[string]) => { const q = p.block.params.find((x) => x.name === k)!; return typeof v === 'boolean' ? `${q.label}: ${v ? 'yes' : 'no'}` : `${q.label}: ${v}${q.unit ? ` ${q.unit}` : ''}`; };
  return p.block.params.filter((q) => !q.auto && p.values[q.name] !== q.default && p.values[q.name] !== '').map((q) => show(q.name, p.values[q.name]!)).join('. ');
}

/** Resistors, capacitors and coils drawn as Preferences › Data Management › Starter Library says. */
async function asPreferred(): Promise<void> { (await import('../../design/draw')).drawIn(settings.starterSymbols); }

export async function openBuilderExample(name?: string): Promise<void> {
  const [{ EXAMPLES, EXAMPLE_FOOT }, { compose }, { loadBlockParts }] = await Promise.all([import('../../design/examples'), import('../../design/compose'), import('../../design/parts'), asPreferred()]);
  const e = EXAMPLES.find((x) => x.name === name) ?? EXAMPLES[0]!, since = Date.now(); await loadBlockParts();
  const made = compose(e.asks, { foot: EXAMPLE_FOOT });
  state.value = { brief: e.brief, answers: [], ms: Date.now() - since, example: e.name, foot: EXAMPLE_FOOT, built: { answer: { reply: '', questions: [], cannot: '', name: e.name, board: { w: 0, h: 0 }, assumed: [], missing: [], uses: e.asks }, made, model: '', usage: { in: 0, out: 0, cost: null }, rounds: 0, put: [] } };
}

/** What came of the board, what the check says that isn't plainly well, and the files. */
function BoardLines({ d, house, busy }: { d: BoardDone; house: string; busy: boolean }) {
  const r = d.order, end = r && orderVerdict(r.rows, r.looked), label = FAB_HOUSES.find((h) => h.id === (r?.setup.house ?? house))!.label, whole = !d.open && !d.left.length;
  return <>
    <p class="small">{`${d.board}: ${d.w} × ${d.h} mm, ${d.layers === 4 ? 'four' : 'two'} layers, ${count(d.parts, 'part')}. ${whole ? `Every connection is routed, with ${count(d.vias, 'via')}` : d.left.length ? `No room was found for ${d.left.join(', ')}` : `${count(d.open, 'connection')} left to route by hand`}, in ${took(d.ms)}${d.tries > 1 ? ` and ${d.tries} tries` : ''}.`}{d.unnamed.length > 0 && ` There was no room for the ${d.unnamed.length === 1 ? 'name' : 'names'} of ${d.unnamed.join(', ')} on it.`}</p>
    {end && <p class={`sb-end ${end.stops ? 'stop' : end.looks ? 'look' : 'pass'}`} role="status"><Icon name={end.stops ? 'orderStop' : end.looks ? 'orderLook' : 'orderPass'} size={16} /><span>{end.says}</span></p>}
    {r && <ul class="sb-order">{r.rows.filter((x) => x.state !== 'pass').map((x) => <li key={x.id} class={x.state}><b>{x.title}.</b> {x.says}</li>)}</ul>}
    {r && end && <div class="lp-run"><button class={`btn${end.stops ? '' : ' default'}`} disabled={busy || end.stops > 0} title={end.stops ? 'Something has to be put right first' : `${r.files.map((x) => x.name).join(', ')} and the report`} onClick={() => void writeTheFiles(r, label)}><Icon name="getDownload" />Write the Files</button>
      <button type="button" class="lp-more lp-link" onClick={() => showPanel('readyToOrder')}>Each check in Ready to Order<Icon name="kpGo" size={12} /></button></div>}
  </>;
}

export function DesignBuilderPanel() {
  void tick.value;
  const mode = settings.aiMode, s = state.value, b = s.built;
  const [brief, setBrief] = useState(s.brief), [change, setChange] = useState(''), [replies, setReplies] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<{ since: number; what: string } | null>(null), [error, setError] = useState(''), [open, setOpen] = useState<Set<number>>(new Set());
  const [info, setInfo] = useState<{ models: ModelInfo[]; def?: string; runs: boolean; allowance?: ServiceConfig['allowance'] }>({ models: [], runs: true }), [, setBeat] = useState(0);
  const stop = useRef<AbortController | null>(null), job = useRef<RouteJob | null>(null), front = projects.value.find((p) => p.id === currentProjectId.value) ?? null, goal = projects.value.find((p) => p.id === target.value) ?? null, room = goal && roomIn(goal);
  const filePick = useRef<HTMLInputElement>(null);
  /** A block's file: looked over as one just made is, and kept. */
  const openBlock = async (f: File): Promise<void> => { setError(''); try { const own = await import('../../design/own'), o = await own.readBlockFile(new Uint8Array(await f.arrayBuffer())); await readyParts(o.part); const t = own.tryBlock(o.data, own.pinsOf(o.part)); if (t.faults.length) throw new Error(`${f.name} can't be used: ${t.faults[0]}`); await keepBlock(o); showBlock(o); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } };
  const top = useRef<HTMLElement>(null), words = useRef<HTMLTextAreaElement>(null), first = useRef(true);
  useEffect(() => { void restoreBlocks(); }, []);
  // A project with nothing drawn in it is one a design is meant for
  useEffect(() => { if (!busy && (!goal || room === 'empty') && front && roomIn(front) === 'empty') target.value = front.id; }, [front?.id]);
  useEffect(() => { setBrief(s.brief); }, [s.brief]);
  useEffect(() => { if (called.value) setTimeout(() => words.current?.focus(), 60); }, [called.value]);
  useEffect(() => { setBrief(s.brief); setReplies({}); setOpen(new Set()); if (!first.current && top.current) top.current.scrollTop = 0; first.current = false; }, [b]);
  useEffect(() => {
    if (mode === 'off') return;
    let live = true;
    if (mode === 'konium') void serviceConfig().then((c) => { if (live) setInfo({ runs: serviceRuns(c, 'design'), allowance: c.allowance, def: c.defaults.model, models: [...c.models, ...(c.words ?? [])].sort((x, y) => (x.priceOut ?? 0) - (y.priceOut ?? 0)) }); }).catch(() => undefined);
    else void listModels(mode).then((ms) => { if (live) setInfo({ runs: true, models: ms }); }).catch(() => undefined);
    return () => { live = false; };
  }, [mode]);
  useEffect(() => { if (!busy) return; const t = setInterval(() => setBeat((n) => n + 1), 1000); return () => clearInterval(t); }, [!!busy]);

  /** Where it goes: into the project chosen. What was made there before and changed by hand since isn't replaced without a word. */
  const place = (then: (into: Project | null, sure: boolean) => void): void => {
    const names = goal ? changedIn(goal) : []; if (!goal || !names.length) { then(goal, false); return; }
    // (The way that loses nothing is the one Enter takes)
    showDialog(ConfirmDialog, { title: 'Replace the Design', message: `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} in ${goal.name} ${names.length === 1 ? 'has' : 'have'} been changed since. Make the new design in a project of its own, or replace ${names.length === 1 ? 'it' : 'them'}?`, detail: 'Replace takes out of the project what was made there before, with the changes. New Project leaves it as it is.', yes: 'New Project', no: 'Replace', onYes: () => { target.value = ''; then(null, true); }, onNo: () => then(goal, true) });
  };
  // The model for these jobs: its own choice, else the one for every job
  const list0 = info.models, stood = jobModel('design', mode), own = stood && (!list0.length || list0.some((m) => m.id === stood)) ? stood : '', general = modelFor(mode), model = list0.find((m) => m.id === (own || general || info.def));
  const pick = <div class="lp-row with-tool"><label for="sb-model">Model</label><select id="sb-model" value={own} disabled={!!busy} onChange={(e) => updateSettings({ aiModels: withJobModel(settings.aiModels, mode, 'design', (e.currentTarget as HTMLSelectElement).value) })}>
    <ModelOptions list={info.models} value={own} mode={mode} drawings={false} first={general ? `As in Preferences (${modelName(info.models, general)})` : mode === 'konium' ? `Default${info.def ? ` (${modelName(info.models, info.def)})` : ''}` : '(choose one)'} />
  </select><AiSettings disabled={!!busy} /></div>;
  const ready = info.runs && (mode === 'konium' || !!(own || general));
  const run = async (input: DesignInput, into: Project | null = null, sure = false) => {
    const since = Date.now(); stop.current = new AbortController(); setError(''); setBusy({ since, what: 'Choosing the blocks' });
    try {
      await asPreferred(); await restoreBlocks(); const [{ buildDesign }, { ownCatalogue }] = await Promise.all([import('../../design/run'), import('../../design/catalogue')]), signal = stop.current.signal, mine = ownCatalogue(MAX_OWN);
      const built = await buildDesign(mine ? { ...input, own: mine } : input, (i) => runJob(DESIGN, i, { signal, ...(own ? { model: own } : {}) }), (what) => setBusy({ since, what }));
      // A change that can't be made is said beside the design as it was
      const kept = input.change && built.answer.cannot && b?.made ? { ...b, answer: { ...b.answer, cannot: built.answer.cannot } } : null;
      state.value = { ...(kept ? s : {}), brief: input.brief, answers: input.answers, asked: input, built: kept ?? built, ms: kept ? s.ms : Date.now() - since }; if (!kept) setChange('');
      const size = built.answer.board; if (size.w) asked.value = { ...asked.value, w: String(size.w), h: String(size.h) };
      if (asked.value.on && !kept && whole(built)) { stop.current = null; await makeBoardOf(built, await openIt(built, into && !sure && changedIn(into).length ? null : into), since); }
      if (!kept && built.made?.file) remindToCheck('design');
      if (mode === 'konium') void serviceConfig().then((c) => setInfo((i) => ({ ...i, allowance: c.allowance }))).catch(() => undefined);
    } catch (e) { if (!stop.current?.signal.aborted) setError(e instanceof AiError || e instanceof Error ? e.message : String(e)); }
    stop.current = null; setBusy(null);
  };
  const ask = (i: DesignInput) => (asked.value.on ? place((into, sure) => void run(i, into, sure)) : void run(i));
  const again = async () => { const { listOf } = await import('../../design/run'); ask({ ...start(s.brief, s.answers), previous: listOf(b!.answer), change: change.trim() }); };
  const goOn = () => { const last = s.asked ?? start(s.brief, []); ask({ ...last, answers: [...last.answers, ...b!.answer.questions.map((q, i) => ({ ask: q.ask, answer: (replies[i] ?? '').trim() }))] }); };
  const example = async (name: string) => { setError(''); try { await openBuilderExample(name); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } };
  // The designs in the source, by what they are
  const examples = async (e: MouseEvent) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(), { EXAMPLES } = await import('../../design/examples'); openMenuAt({ key: '', label: '', children: EXAMPLES.map((x) => ({ key: '', label: x.name, action: () => void example(x.name) })) }, b.left, b.bottom + 2); };

  /** Nothing wrong, nothing missing and nothing to decide first: the run goes on to the board by itself. */
  const whole = (x: Built) => !!x.made?.file && !x.made.faults.length && !x.answer.missing.length;
  const openIt = async (x: Built, into: Project | null): Promise<Opened | null> => { const at = await openDesign(x.answer, x.made!, into, state.value.foot); if (at) state.value = { ...state.value, opened: at, board: undefined }; return at; };
  const makeBoardOf = async (x: Built, at: Opened | null, since = Date.now()): Promise<void> => {
    if (!at?.alone) return;
    const q = asked.value, w = Number(q.w), h = Number(q.h), ask: BoardAsk = { size: w > 0 && h > 0 ? [w, h] : null, holes: q.holes, layers: q.layers, house: q.house }, j: RouteJob = { cancelled: false, paused: false };
    job.current = j; setError(''); setBusy({ since, what: 'Making the board' });
    try { const board = await makeTheBoard(at, x.made!, ask, j, (what) => setBusy({ since, what })); state.value = { ...state.value, board }; }
    catch (e) { if (!j.cancelled) setError(e instanceof Error ? e.message : String(e)); }
    job.current = null; setBusy(null);
  };
  const failed = (e: unknown) => { setError(e instanceof Error ? e.message : String(e)); setBusy(null); };
  const openSheet = () => place((into) => void openIt(b!, into).catch(failed));
  // The board of the sheet that is open where it is to go, as it stands; else of the design, opened there first
  const there = s.opened && projects.value.some((p) => p.id === s.opened!.project) && (!goal || goal.id === s.opened.project) ? s.opened : null;
  const makeBoard = () => { if (there?.alone) void makeBoardOf(b!, there).catch(failed); else place((into) => void openIt(b!, into).then((at) => makeBoardOf(b!, at)).catch(failed)); };
  /** The project it goes into, where there is one to choose. */
  const choices = [...new Set([goal, front])].filter((p): p is Project => !!p);
  const where = choices.length > 0 && <>
    <div class="lp-row"><label for="sb-into">Put it in</label><select id="sb-into" value={goal?.id ?? ''} disabled={!!busy} onChange={(e) => { target.value = (e.currentTarget as HTMLSelectElement).value; }}><option value="">A new project</option>{choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
    {room === 'made' && !busy && <p class="small muted">It takes the place of the design made there before.</p>}
    {room === 'taken' && <p class="small muted">It has sheets of its own. The new one goes beside them, its parts numbered on from theirs, and joins them by GND, 3V3 and other nets of one name. The board is then yours to update: Design › Update PCB Document.</p>}
  </>;

  const input = start(brief.trim() || ' ', []), who = model?.name ?? shownId(own || general);
  const cost = mode === 'off' ? '' : mode === 'local' ? 'Free: it runs on your model.' : mode === 'konium' ? `${allowanceNote(info.allowance, model)}, for each time it is asked.` : `Estimated cost: ${money(estimateCost(estimateTokens(DESIGN.messages({ ...input, brief: brief.trim() || 'x' })), TYPICAL_OUT, model))} each time it is asked, up to four times when its list needs correcting.`;
  const a = b?.answer, m = b?.made;
  const list = (title: string, rows: string[], cls = '') => rows.length > 0 && <><h4>{title}</h4><ul class={`lp-list ${cls}`}>{rows.map((r) => <li key={r} class="small">{readable(r)}</li>)}</ul></>;
  return (
    <section ref={top} class="panel docked layout-planner dsbuilder" aria-label="Prompt to Gerbers">
      {mode === 'off' ? <>
        <AiOff sends="Nothing is sent anywhere until you ask for a schematic, and the panel says what it will send first." />
        {where}
        <div class="lp-run"><button class="btn" title="Designs made from the same blocks without a model: open one, then make its board" onClick={(e) => void examples(e)}><Icon name="partsExample" />Show an Example</button></div>
      </> : <>
        <textarea ref={words} class="lp-brief sb-brief" aria-label="What do you want to build?" placeholder="What do you want to build? Say what it does, what powers it and what is joined to it. (e.g. A Wi-Fi watering controller with two 12 V valves of 0.8 A and three soil moisture sensors, from a 12 V adapter)" value={brief} disabled={!!busy}
          onInput={(e) => setBrief((e.currentTarget as HTMLTextAreaElement).value)} onKeyDown={(e) => e.stopPropagation()} />
        {pick}
        {where}
        <p class="kp-note"><Icon name="kpSend" size={13} /><span>Sends what you write here to {destination()}, and nothing of your projects. {cost}</span></p>
        {!info.runs && <p class="small ai-error">{NOT_YET}.</p>}
        {info.runs && !ready && <p class="small ai-error">Choose a model first.</p>}
        <label class="lp-check"><input type="checkbox" checked={asked.value.on} disabled={!!busy} onChange={(e) => { asked.value = { ...asked.value, on: (e.currentTarget as HTMLInputElement).checked }; }} /> Go on to the board and its files when the circuit is right</label>
        <div class="lp-run">
          <button class="btn default" disabled={!!busy || !ready || !brief.trim()} onClick={() => ask(start(brief.trim(), []))}><Icon name="sbBuild" />{b && !s.example ? 'Start Again' : 'Make the Design'}</button>
          {!b && !busy && <button class="btn" title="Designs made from the same blocks without a model: open one, then make its board" onClick={(e) => void examples(e)}><Icon name="partsExample" />Show an Example</button>}
          {busy && <button type="button" class="ex-icon-btn" aria-label="Stop" title="Stop" onClick={() => { stop.current?.abort(); if (job.current) job.current.cancelled = true; }}><Icon name="kpStop" /></button>}
          {busy && <span class="lp-busy" role="status">{busy.what}{who && stop.current ? ` with ${who}` : ''}… {took(Date.now() - busy.since)}</span>}
        </div>
      </>}
      {error && <p class="small ai-error" role="alert">{error}</p>}

      {a && a.questions.length > 0 && <div class="lp-card" role="group" aria-label="Questions">
        <SectionHead title={a.questions.length === 1 ? 'One question first' : `${count(a.questions.length, 'question')} first`} />
        {a.reply && <p class="small">{a.reply}</p>}
        {a.questions.map((q, i) => <div class="sb-question" key={q.ask}>
          <b id={`sb-q${i}`}>{q.ask}</b>{q.why && <span class="muted small">{q.why}</span>}
          <div class="sb-choices">{q.choices.map((c) => <button key={c} type="button" class={`sb-choice${replies[i] === c ? ' on' : ''}`} aria-pressed={replies[i] === c} disabled={!!busy} onClick={() => setReplies({ ...replies, [i]: c })}>{c}</button>)}</div>
          <input type="text" aria-labelledby={`sb-q${i}`} placeholder="or in your own words" value={q.choices.includes(replies[i] ?? '') ? '' : replies[i] ?? ''} disabled={!!busy} onInput={(e) => setReplies({ ...replies, [i]: (e.currentTarget as HTMLInputElement).value })} onKeyDown={(e) => e.stopPropagation()} />
        </div>)}
        <div class="lp-run"><button class="btn default" disabled={!!busy || !ready} title="A question left open is decided for you, and said so" onClick={goOn}><Icon name="sbBuild" />Go On</button></div>
      </div>}

      {a?.cannot && <div class="lp-card sb-cannot" role="status"><SectionHead title="Not as asked" /><p class="small">{a.cannot}</p></div>}

      {a && m && <div class="lp-plan">
        <div class="lp-card">
          <SectionHead title={a.name} />
          {a.reply && <p class="small">{a.reply}</p>}
          <p class="lp-meta">{count(m.placed.length, 'block')}, {count(m.parts, 'part')}, {count(m.nets, 'net')}. {s.example ? 'An example, made without a model.' : `Chosen by ${modelName(info.models, b.model) || 'the model'} in ${took(s.ms)}${b.rounds > 1 ? `, ${b.rounds} rounds` : ''}${b.usage.in ? ` (${b.usage.in.toLocaleString('en-GB')} tokens in, ${b.usage.out.toLocaleString('en-GB')} out${b.usage.cost ? `, ${money(b.usage.cost)}` : ''})` : ''}.`}</p>
          {m.faults.length > 0 ? <div class="sb-faults" role="alert"><b>{`Still wrong${b.rounds > 1 ? ` after ${b.rounds} rounds` : ''}: put ${m.faults.length === 1 ? 'it' : 'them'} right on the sheet, or say below what to change.`}</b><ul>{m.faults.map((f) => <li key={f}>{readable(f)}</li>)}</ul></div>
            : <p class="small sb-ok"><Icon name="orderPass" />Checked: every pin accounted for, every supply reckoned, and no errors from the rules check.</p>}
          {!m.faults.length && <p class="small sb-ok sb-read"><Icon name="sbMind" />{s.example ? 'This is an example to learn from and build on. Please check that it suits your own needs before you have it made.' : 'Please read it through before you have it made: the checks can\'t tell whether it suits your own needs.'}</p>}
          {m.file && <>
            <div class="lp-run"><button class={`btn${m.faults.length || s.opened ? '' : ' default'}`} disabled={!!busy} title="The sheet, with a library of the footprints its parts have" onClick={openSheet}><Icon name="sbOpen" />{s.opened ? 'Open Another Copy' : 'Open the Schematic'}</button></div>
          </>}
        </div>

        {m.file && (there ? there.alone : room !== 'taken') && <div class="lp-card">
          <SectionHead title="Board" />
          {s.board ? <BoardLines d={s.board} house={asked.value.house} busy={!!busy} /> : <p class="small muted">Placed and routed by the blocks' own layouts, with ground on both sides, then checked against the board house's limits. No model is asked.</p>}
          <div class="lp-row"><label for="sb-w">Size, mm</label><span class="sb-size"><input id="sb-w" type="text" inputMode="numeric" placeholder="as small" aria-label="Width in mm" value={asked.value.w} disabled={!!busy} onInput={(e) => { asked.value = { ...asked.value, w: (e.currentTarget as HTMLInputElement).value }; }} onKeyDown={(e) => e.stopPropagation()} /><span>×</span><input type="text" inputMode="numeric" placeholder="as fits" aria-label="Height in mm" value={asked.value.h} disabled={!!busy} onInput={(e) => { asked.value = { ...asked.value, h: (e.currentTarget as HTMLInputElement).value }; }} onKeyDown={(e) => e.stopPropagation()} /></span></div>
          <div class="lp-row"><label for="sb-layers">Copper layers</label><select id="sb-layers" value={asked.value.layers} disabled={!!busy} onChange={(e) => { asked.value = { ...asked.value, layers: Number((e.currentTarget as HTMLSelectElement).value) as BoardAsk['layers'] }; }}><option value={0}>Two, or four if needed</option><option value={2}>Two</option><option value={4}>Four</option></select></div>
          <div class="lp-row"><label for="sb-house">Board house</label><select id="sb-house" value={asked.value.house} disabled={!!busy} onChange={(e) => { asked.value = { ...asked.value, house: (e.currentTarget as HTMLSelectElement).value }; }}>{FAB_HOUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
          <label class="lp-check"><input type="checkbox" checked={asked.value.holes} disabled={!!busy} onChange={(e) => { asked.value = { ...asked.value, holes: (e.currentTarget as HTMLInputElement).checked }; }} /> A hole for an M3 screw in each corner</label>
          <div class="lp-run"><button class={`btn${s.board || m.faults.length ? '' : ' default'}`} disabled={!!busy || m.faults.length > 0} title={m.faults.length ? 'Put right what is wrong with the circuit first' : 'From the schematic as it stands in its project'} onClick={() => void makeBoard()}><Icon name="kpBoard" />{s.board ? 'Make It Again' : 'Make the Board'}</button></div>
        </div>}

        {list('To decide', m.heed, 'sb-heed')}
        {a.missing.length > 0 && <><h4>Not in it: add it yourself</h4><ul class="lp-list sb-heed">{a.missing.map((x) => <li key={x.what} class="small"><b>{x.what}.</b> {x.why}</li>)}</ul><div class="lp-run"><button class="btn" disabled={!!busy} title="Where a chip does it: its circuit from its datasheet, as a block of your own. Then ask for the design again" onClick={() => blockFromDatasheet()}><Icon name="sbChip" />Block From a Datasheet...</button></div></>}
        {list('Assumed', a.assumed)}

        {mode !== 'off' && <><h4>Change it</h4>
          <textarea class="lp-brief" aria-label="What to change" placeholder="What should change? (e.g. RS-485 instead of CAN; a third valve; power from USB-C)" value={change} disabled={!!busy} onInput={(e) => setChange((e.currentTarget as HTMLTextAreaElement).value)} onKeyDown={(e) => e.stopPropagation()} />
          <div class="lp-run"><button class="btn" disabled={!!busy || !ready || !change.trim()} title="Sends the list of blocks back with what you want changed. A sheet that is open already stays as it is" onClick={() => void again()}><Icon name="kpAgain" />Change It</button></div></>}

        {m.rails.length > 0 && <><h4>Supplies</h4>
          <table class="sb-rails"><thead><tr><th>Rail</th><th class="n">Volts</th><th class="n">Average</th><th class="n">Peak</th></tr></thead>
            <tbody>{m.rails.map((r) => <tr key={r.net} title={`${r.net} is from ${r.who}, for ${r.to.join(', ') || 'nothing yet'}`}><td>{r.net}</td><td class="n">{volts(r.volts)}</td><td class="n">{ma(r.takes.mean)}{r.gives.mean !== Infinity && <span>{`of ${ma(r.gives.mean)}`}</span>}</td><td class="n">{ma(r.takes.peak)}{r.gives.peak !== Infinity && <span>{`of ${ma(r.gives.peak)}`}</span>}</td></tr>)}</tbody></table></>}

        <h4>Blocks</h4>
        {m.placed.map((p, k) => { const shown = open.has(k), what = chosen(p); return (
          <div class="lp-group" key={k}>
            <div class="lp-head"><b class="lp-name sb-name">{p.title}{p.block.own && <span class="sb-yours" title="One of your own, made from a datasheet">yours</span>}</b>
              <button type="button" class="lp-more" aria-expanded={shown} aria-label={`${p.title}: its parts`} title={shown ? 'Hide its parts' : 'Show its parts and where their values are from'} onClick={() => { const n = new Set(open); if (shown) n.delete(k); else n.add(k); setOpen(n); }}><Icon name="kpMore" size={14} /></button></div>
            <p class="small muted">{p.block.title === p.title ? p.block.does : `${p.block.title}.`}{what ? ` ${what}.` : ''}</p>
            {p.ask.why && <p class="small">{p.ask.why}</p>}
            {shown && <dl class="sb-parts">{p.parts.map((q) => <><dt>{q.ref}</dt><dd><b>{q.is || q.value}.</b> {readable(q.why.text)}{/[.!]$/.test(q.why.text) ? '' : '.'} <span class="muted">{sourceOf(p.block, q.why.from) ? `From ${sourceOf(p.block, q.why.from)}.` : "A rule of the program's own."}</span></dd></>)}
              {Object.values(p.block.sources).some((q) => q.url) && <><dt /><dd class="sb-sheets">{Object.values(p.block.sources).filter((q) => q.url).map((q) => <a key={q.url} class="parts-link" href={q.url} target="_blank" rel="noopener noreferrer" title={q.url}>{q.title}<Icon name="partsLink" size={12} /></a>)}</dd></>}</dl>}
          </div>); })}
        {m.mind.length > 0 && <><h4>Good to know</h4><ul class="lp-list">{m.mind.map((x) => <li key={x.who} class="small"><b>{x.who}</b><ul class="sb-mind">{x.what.map((y) => <li key={y.text}>{readable(y.text)}</li>)}</ul></li>)}</ul></>}
      </div>}

      <div class="sb-own">
        <SectionHead title="Your blocks"><Tool icon="fileOpen" label="Open a Block File" title="A block saved as a file by you or somebody else" disabled={!!busy} onClick={() => filePick.current?.click()} /></SectionHead>
        {ownBlocks.value.length === 0 ? <p class="small muted">For a chip that none of the program's own blocks has: its circuit, made from its datasheet and compared by you. Designs then use it like the others.</p>
          : <ul class="sb-mine">{ownBlocks.value.map((o) => <li key={o.data.id}><button type="button" class="linkish" title={`${readable(o.data.does)} Click to look at it`} disabled={!!busy} onClick={() => showBlock(o)}>{o.data.title}</button><span class="small muted">{o.part.record.mpn}</span><Tool icon="partsRemove" label={`Remove ${o.data.title}`} disabled={!!busy} onClick={() => showDialog(ConfirmDialog, { title: 'Remove the Block', message: `Remove ${o.data.title} (${o.part.record.mpn}) from your blocks?`, detail: 'Sheets that were made with it stay as they are. Save it as a file first if you may want it again.', yes: 'Remove', no: 'Keep It', onYes: () => { void removeBlock(o.data.id); } })} /></li>)}</ul>}
        <input ref={filePick} type="file" accept=".kblock" hidden onChange={(e) => { const i = e.currentTarget as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) void openBlock(f); }} />
        <div class="lp-run"><button class="btn" disabled={!!busy} title="Its part number and its datasheet in, its circuit out" onClick={() => blockFromDatasheet()}><Icon name="sbChip" />Block From a Datasheet...</button></div>
      </div>
    </section>
  );
}
