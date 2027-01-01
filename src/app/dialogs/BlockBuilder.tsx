/**
 * Block From a Datasheet (Prompt to Gerbers, and Tools beside the Component Builder): a chip's part number and its datasheet
 * to a circuit block of one's own. The part comes from the shelf or the parts library, the datasheet from a file or the web; the
 * model reads it (src/ai/blockJob.ts), the program checks and draws what it says (src/design/own.ts), and what it took from the
 * datasheet stands beside the drawing, each with its page, to be compared before the block is kept.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog, showDialog } from './index';
import { remindToCheck } from './CheckResult';
import { Icon } from '../icons';
import { AiSettings, openAiSettings } from '../panels/kv';
import { ModelOptions, modelName } from '../panels/aiModels';
import { notify, showPrefs } from '../state';
import { settings, updateSettings } from '../../core/settings';
import { count } from '../../core/words';
import { APP_VERSION } from '../../platform/distribution';
import { saveFileAs } from '../../platform/fs';
import { AiError, NOT_YET, allowanceNote, destination, estimateCost, estimateTokens, jobModel, listModels, modelFor, money, runJob, serviceConfig, serviceRuns, withJobModel, type ModelInfo, type ServiceConfig } from '../../ai/client';
import { BLOCK, type BlockInput } from '../../ai/blockJob';
import { canSearch, findSheet, keepSheet, pagesForCheck } from '../../ai/partSheets';
import { TEXT_BUDGET, hasText, type Datasheet } from '../../ai/datasheet';
import type { PageText, Picture } from '../../ai/jobs';
import { readable } from '../../design/block';
import type { Fact, MadeBlock, OwnBlock, Standing } from '../../design/own';
import { partName, type PartPackage } from '../../model/partPackage';
import { findAnywhere } from '../worldLibrary';
import { keepPart, shelfPart } from '../partShelf';
import { keepBlock, ownBlocks, readyParts } from '../ownBlocks';
import { AiBuilderDialog } from './AiBuilder';

/** What an answer usually comes to, with the model's thinking (tokens) [est]. */
const TYPICAL_OUT = 6000, PICTURE_PX = 1600;
const STANDS: Record<Standing, { icon: string; cls: string; say: (f: Fact) => string }> = {
  found: { icon: 'orderPass', cls: 'pass', say: (f) => `Its words are on page ${f.page}: “${f.words}”` },
  elsewhere: { icon: 'orderLook', cls: 'look', say: (f) => `Its words are on page ${f.on}, not on page ${f.page}: “${f.words}”` },
  missing: { icon: 'orderLook', cls: 'look', say: (f) => (f.words ? `Not found on page ${f.page}: “${f.words}”` : `Page ${f.page} was named without its words`) },
  chosen: { icon: 'sbMind', cls: 'own', say: () => 'Not from the datasheet: a usual choice' },
};
interface Sheet { title: string; url: string; pages: PageText[]; sheet: Datasheet | null }
const took = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`; };

/** A sheet of one block drawn as a picture. */
async function pictureOf(file: Uint8Array): Promise<string> {
  const [{ readSchDoc }, { SchEditor }, { documentSvg }] = await Promise.all([import('../../formats/altium/schdoc'), import('../../editors/sch/SchEditor'), import('../print')]);
  return documentSvg(new SchEditor(readSchDoc(file, 'Block.SchDoc')));
}

export function BlockBuilderDialog({ mpn: first = '', kept }: { mpn?: string; /** A kept block, to look at. */ kept?: OwnBlock }) {
  const mode = settings.aiMode, inPrefs = showPrefs.value;
  const [mpn, setMpn] = useState(kept?.part.record.mpn ?? first), [part, setPart] = useState<PartPackage | null>(kept?.part ?? null), [said, setSaid] = useState(''), [missing, setMissing] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null), [wish, setWish] = useState(''), [busy, setBusy] = useState<{ what: string; since: number } | null>(null), [error, setError] = useState('');
  const [made, setMade] = useState<MadeBlock | null>(null), [svg, setSvg] = useState(''), [view, setView] = useState<{ page: number; url: string; text: string; of: Fact } | null>(null), [agreed, setAgreed] = useState(false), [example, setExample] = useState(false), [, setBeat] = useState(0);
  const [info, setInfo] = useState<{ models: ModelInfo[]; def?: string; runs: boolean; allowance?: ServiceConfig['allowance'] }>({ models: [], runs: true }), stop = useRef<AbortController | null>(null), picker = useRef<HTMLInputElement>(null);
  const fail = (e: unknown) => { if (!stop.current?.signal.aborted) setError(e instanceof AiError || e instanceof Error ? e.message : String(e)); };
  const work = async (what: string, f: () => Promise<void>) => { setError(''); setBusy({ what, since: Date.now() }); try { await f(); } catch (e) { fail(e); } setBusy(null); };
  const step = (what: string) => setBusy((b) => (b ? { ...b, what } : b));
  useEffect(() => { if (!busy) return; const t = setInterval(() => setBeat((n) => n + 1), 1000); return () => clearInterval(t); }, [!!busy]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    if (mode === 'off' || inPrefs || kept) return; let live = true;
    (mode === 'konium' ? serviceConfig().then((c) => ({ runs: serviceRuns(c, 'block'), allowance: c.allowance, def: c.defaults.model, models: c.models })) : listModels(mode).then((models) => ({ runs: true, models }))).then((i) => { if (live) setInfo(i); }).catch(() => undefined);
    return () => { live = false; };
  }, [mode, inPrefs]);
  // A kept block opened again: drawn, with what was read of it
  useEffect(() => { if (kept) void work('Drawing it', async () => { await readyParts(kept.part); const own = await import('../../design/own'); const tried = own.tryBlock(kept.data, own.pinsOf(kept.part)); setMade({ cannot: '', data: kept.data, facts: kept.facts, tried, rounds: 0, put: [], model: kept.made.model, usage: { in: 0, out: 0, cost: null } }); if (tried.file) setSvg(await pictureOf(tried.file)); }); }, []);

  /* ── the part and its datasheet ── */
  const getPart = async (): Promise<PartPackage | null> => {
    const n = mpn.trim(); if (!n) return null; setMissing(false); setSaid('');
    let p = shelfPart(n), from = 'your parts';
    if (!p) { step('Looking in the parts library'); const f = await findAnywhere(n); p = f.found?.part ?? null; from = 'the parts library'; if (!p && f.note) setSaid(f.note); }
    if (!p) { setPart(null); setMissing(true); return null; }
    const no = (await import('../../design/own')).unfit(p); if (no) { setPart(null); setSaid(`${p.record.mpn}: ${no}`); return null; }
    setPart(p); setMpn(p.record.mpn); setSaid(`${p.record.maker ? `${p.record.maker} ` : ''}${p.record.mpn}, ${p.record.package.name}, ${count(p.record.pins.length, 'pin')}, from ${from}.`); return p;
  };
  const online = () => work('Looking for its datasheet', async () => {
    const p = part ?? await getPart(), n = (p?.record.mpn ?? mpn).trim(); if (!n) return;
    const s = await findSheet(n, { url: p?.record.datasheet.url || undefined, maker: p?.record.maker, description: p?.record.description, onStep: (t) => step(t.charAt(0).toUpperCase() + t.slice(1)) });
    setSheet({ title: s.sheet.title || s.sheet.name, url: s.where, pages: s.pages, sheet: s.sheet });
  });
  const fromFile = (f: File) => work('Reading the PDF', async () => { const s = await keepSheet(new Uint8Array(await f.arrayBuffer()), f.name, mpn.trim() || f.name, 'file', ''); setSheet({ title: s.sheet.title || s.sheet.name, url: '', pages: s.pages, sheet: s.sheet }); if (!hasText(s.pages)) throw new Error('This PDF has (almost) no text: a scan can\'t be read here.'); });

  /* ── the job ── */
  const stood = jobModel('block', mode), own = stood && (!info.models.length || info.models.some((m) => m.id === stood)) ? stood : '', general = modelFor(mode), model = info.models.find((m) => m.id === (own || general || info.def)), sees = mode === 'konium' || model?.vision !== false;
  const picked = useMemo(() => (sheet && mode !== 'off' ? pagesForCheck(sheet.pages, Math.min(TEXT_BUDGET[mode], 90_000)) : null), [sheet, mode]);
  const inputOf = async (p: PartPackage, s: Sheet, pages: PageText[], pictures?: Picture[]): Promise<BlockInput> => ({ mpn: p.record.mpn, maker: p.record.maker, description: p.record.description, pins: (await import('../../design/own')).pinsOf(p), wish: wish.trim(), title: s.title, pageCount: s.sheet?.pageCount ?? s.pages.length, pages, ...(pictures?.length ? { pictures } : {}), previous: '', faults: [] });
  const show = async (m: MadeBlock) => { setAgreed(false); setView(null); setMade(m); setSvg(m.tried.file ? await pictureOf(m.tried.file) : ''); return m; };
  const idFor = async (p: PartPackage) => (await import('../../design/own')).blockId(p.record.mpn, ownBlocks.value.map((b) => b.data.id));
  const run = () => work('Reading the datasheet', async () => {
    const p = part ?? await getPart(); if (!p || !sheet || !picked) return;
    stop.current = new AbortController(); const signal = stop.current.signal, { makeBlock } = await import('../../design/own'); await readyParts(p);
    const pictures: Picture[] = []; if (sees && sheet.sheet) for (const n of picked.circuit) pictures.push({ page: n, url: await sheet.sheet.picture(n, PICTURE_PX, 'image/jpeg'), label: 'the application circuit' });
    const m = await show(await makeBlock(await inputOf(p, sheet, picked.pages, pictures), { id: await idFor(p), url: sheet.url, all: sheet.pages, say: step, ask: (i) => runJob(BLOCK, i, { signal, ...(own ? { model: own } : {}) }) })); setExample(false); stop.current = null; if (m.data) remindToCheck('block');
  });
  const tryExample = () => work('Making the example', async () => {
    const [{ examplePart }, { EXAMPLE_ANSWER, EXAMPLE_PAGES }, { makeBlock }] = await Promise.all([import('../../model/partExample'), import('../../design/ownExample'), import('../../design/own')]), p = examplePart(APP_VERSION), s: Sheet = { title: 'KD-EX1833, a made-up datasheet', url: '', pages: EXAMPLE_PAGES, sheet: null };
    await readyParts(p); setPart(p); setMpn(p.record.mpn); setSheet(s); setExample(true); setSaid('A made-up regulator, to show how it goes.');
    await show(await makeBlock(await inputOf(p, s, s.pages), { id: await idFor(p), url: '', all: s.pages, say: step, ask: (i) => Promise.resolve({ value: BLOCK.check(EXAMPLE_ANSWER, i), usage: { in: 0, out: 0, cost: null }, model: '' }) }));
  });
  const cost = !sheet || !picked ? '' : mode === 'local' ? 'Free: it runs on your model.' : mode === 'konium' ? `${allowanceNote(info.allowance, model)}, for each time it is asked.` : `Estimated cost: ${money(estimateCost(estimateTokens([{ role: 'user', content: picked.pages.map((p) => p.text).join('\n') }]) + 2200 + picked.circuit.length * 1500, TYPICAL_OUT, model))} each time it is asked, up to three times when its block needs correcting.`;

  /* ── the result ── */
  const open = async (f: Fact) => {
    const n = f.on ?? f.page; if (!n || view?.of === f) { setView(null); return; }
    const text = sheet?.pages.find((p) => p.page === n)?.text ?? ''; if (sheet?.sheet) await work(`Drawing page ${n}`, async () => setView({ page: n, url: await sheet.sheet!.picture(n, 1200), text, of: f })); else if (text) setView({ page: n, url: '', text, of: f });
  };
  const block = (): OwnBlock => ({ format: 1, data: made!.data!, facts: made!.facts, part: part!, sheet: kept?.sheet ?? { title: sheet?.title ?? '', url: sheet?.url ?? '', sha256: sheet?.sheet?.fingerprint ?? '', pages: sheet?.sheet?.pageCount ?? sheet?.pages.length ?? 0 }, made: kept?.made ?? { at: new Date().toISOString(), app: APP_VERSION, model: modelName(info.models, made!.model) || made!.model } });
  const keep = () => work('Keeping it', async () => { const b = block(); if (!example) keepPart(b.part); await keepBlock(b); notify(`${b.data.title} is kept: Prompt to Gerbers can use it in every design from now on`); closeDialog(); });
  /** Its circuit as a schematic of its own, with its footprints beside it. */
  const place = () => work('Opening it', async () => { const { openSheetOf } = await import('../designRun'); if (await openSheetOf(made!.tried.file!, made!.data!.title)) closeDialog(); });
  const itsSheet = () => (kept!.sheet.url ? work('Getting its datasheet', async () => { const s = await findSheet(kept!.part.record.mpn, { url: kept!.sheet.url, onStep: (t) => step(t.charAt(0).toUpperCase() + t.slice(1)) }); setSheet({ title: s.sheet.title || s.sheet.name, url: s.where, pages: s.pages, sheet: s.sheet }); }) : Promise.resolve(picker.current?.click()));
  const save = () => work('Saving it', async () => { const b = block(), { BLOCK_EXT, blockFile } = await import('../../design/own'); if (await saveFileAs(`${partName(b.part.record.mpn)}${BLOCK_EXT}`, blockFile(b)) !== null) notify(`${b.data.title} saved as a file`); });

  const pdf = <input ref={picker} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const i = e.currentTarget as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) void fromFile(f); }} />;
  if (!made?.data) {
    const ready = !busy && !!mpn.trim() && !!sheet && mode !== 'off' && info.runs && (mode === 'konium' || !!(own || general));
    return (
      <Dialog title="Block From a Datasheet" width={620} class="blockbuilder" onClose={closeDialog}
        footer={<><button class="btn" disabled={!!busy} title="A made-up regulator with its answer ready: no model is asked" onClick={() => void tryExample()}><Icon name="partsExample" />Show an Example</button><span class="spacer" />{busy && <span class="small lp-busy" role="status">{busy.what}… {took(Date.now() - busy.since)}</span>}<button class="btn default" disabled={!ready} onClick={() => void run()}>Make the Block</button><button class="btn" onClick={() => { stop.current?.abort(); closeDialog(); }}>Cancel</button></>}>
        <p class="bb-lead">For a chip none of the program's blocks has: a sensor, a small regulator, a memory, a converter. You get its circuit, with the page each value is from, and compare the two before Prompt to Gerbers may use it.</p>
        <div class="bb-form">
          <label for="bb-mpn">Part number</label><span class="bb-field"><input id="bb-mpn" type="text" autofocus value={mpn} disabled={!!busy} placeholder="As it is ordered, e.g. TMP102AIDRLR" onInput={(e) => { setMpn((e.currentTarget as HTMLInputElement).value); setPart(null); setSaid(''); setMissing(false); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); void work('Looking for the part', async () => { await getPart(); }); } }} /><button class="btn" disabled={!!busy || !mpn.trim()} onClick={() => void work('Looking for the part', async () => { await getPart(); })}>Find</button></span>
          {(said || missing) && <><span /><span class="small bb-said">{missing ? <>It is neither among your parts nor in the parts library. Its symbol and its footprint come first: <button type="button" class="linkish" onClick={() => showDialog(AiBuilderDialog, { part: mpn.trim() })}>make them in the Component Builder</button>, click Keep as a Part there, and come back.</> : said}</span></>}
          <label for="bb-file">Datasheet</label><span class="bb-field"><span class="bb-sheet" title={sheet?.url || undefined}>{sheet ? `${sheet.title}, ${count(sheet.sheet?.pageCount ?? sheet.pages.length, 'page')}` : 'None yet'}</span><button class="btn" id="bb-file" disabled={!!busy} onClick={() => picker.current?.click()}>Open a PDF...</button><button class="btn" disabled={!!busy || !mpn.trim() || !(part?.record.datasheet.url || canSearch())} title={canSearch() ? 'By the address its part has, else looked for on the web by its number' : 'By the address its part has. Looking for one on the web needs the Konium service or an OpenRouter key'} onClick={() => void online()}>Find Online</button></span>
          <label for="bb-wish">What for</label><input id="bb-wish" type="text" value={wish} disabled={!!busy} maxLength={600} placeholder="Leave empty for its usual use (e.g. SPI and not I2C; only the first channel)" onInput={(e) => setWish((e.currentTarget as HTMLInputElement).value)} />
          {mode !== 'off' && <><label for="bb-model">Model</label><span class="bb-field"><select id="bb-model" value={own} disabled={!!busy} onChange={(e) => updateSettings({ aiModels: withJobModel(settings.aiModels, mode, 'block', (e.currentTarget as HTMLSelectElement).value) })}><ModelOptions list={info.models} value={own} mode={mode} first={general ? `As in Preferences (${modelName(info.models, general)})` : mode === 'konium' ? `Default${info.def ? ` (${modelName(info.models, info.def)})` : ''}` : '(choose one)'} /></select><AiSettings disabled={!!busy} /></span></>}
        </div>
        {pdf}
        {mode === 'off' ? <p class="kp-note"><Icon name="kvAiOff" size={13} /><span>AI is off, and a datasheet is read by a model. <button type="button" class="linkish" onClick={openAiSettings}>AI settings</button></span></p>
          : <p class="kp-note"><Icon name="kpSend" size={13} /><span>Sends {picked ? `${count(picked.pages.length, 'page')} of the datasheet${picked.circuit.length && sees ? ` (${count(picked.circuit.length, 'page')} also as ${picked.circuit.length === 1 ? 'a picture' : 'pictures'})` : ''}` : 'the pages of the datasheet that matter'}, the part's pins and what you write here to {destination()}. {cost}</span></p>}
        {!info.runs && <p class="small ai-error">{NOT_YET}.</p>}
        {info.runs && mode !== 'off' && mode !== 'konium' && !(own || general) && <p class="small ai-error">Choose a model first.</p>}
        {made?.cannot && <div class="lp-card sb-cannot" role="status"><b>No block of this one</b><p class="small">{made.cannot}</p></div>}
        {error && <p class="small ai-error" role="alert">{error}</p>}
      </Dialog>
    );
  }
  const d = made.data, bad = made.tried.faults, look = made.facts.filter((f) => f.standing === 'elsewhere' || f.standing === 'missing').length, seen = kept ? !!sheet : true;
  return (
    <Dialog title={kept ? `Your Block: ${d.title}` : 'Block From a Datasheet'} width={1060} height={690} class="blockbuilder" onClose={closeDialog}
      footer={<>{!kept && <button class="btn" disabled={!!busy} onClick={() => { setMade(null); setSvg(''); setView(null); }}>Back</button>}<button class="btn" disabled={!!busy || bad.length > 0} title="As a file, to give to somebody or to keep: with its part and what was read of it" onClick={() => void save()}>Save to a File...</button>{kept && !sheet && <button class="btn" disabled={!!busy} title={kept.sheet.url || `${kept.sheet.title}: a file you gave`} onClick={() => void itsSheet()}>Open Its Datasheet...</button>}<span class="spacer" />{busy && <span class="small lp-busy" role="status">{busy.what}…</span>}
        {!kept && !bad.length && <label class="bb-agree"><input type="checkbox" checked={agreed} disabled={!!busy} onChange={(e) => setAgreed((e.currentTarget as HTMLInputElement).checked)} /> I have compared it with the datasheet</label>}
        {!kept && <button class="btn default" disabled={!!busy || !agreed || bad.length > 0} title={bad.length ? 'Something is wrong with it: see the list' : agreed ? undefined : 'Compare it with the datasheet first, and say so'} onClick={() => void keep()}>Keep the Block</button>}{kept && <button class="btn default" disabled={!!busy || !made.tried.file} title="Its circuit as a schematic, with a library of its footprints" onClick={() => void place()}>Open the Schematic</button>}<button class="btn" onClick={closeDialog}>{kept ? 'Close' : 'Cancel'}</button></>}>
      {pdf}
      <div class="bb-both">
        <div class="bb-left">
          <div class="bb-tabs" role="tablist"><button type="button" role="tab" aria-selected={!view} class={view ? '' : 'on'} onClick={() => setView(null)}>Circuit</button>{view && <button type="button" role="tab" aria-selected class="on">Datasheet, page {view.page}</button>}</div>
          <div class="bb-pane">{view ? view.url ? <img key="page" src={view.url} alt={`Page ${view.page} of the datasheet`} /> : <div key="text" class="bb-text">{view.text}</div> : svg ? <div key="circuit" class="bb-svg" role="img" aria-label={`The circuit: ${d.title}`} ref={(el) => { if (el && el.dataset.of !== svg) { el.dataset.of = svg; el.replaceChildren(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement); } }} /> : <p class="muted small">It can't be drawn while something is wrong with it.</p>}</div>
        </div>
        <div class="bb-right">
          <div class="bb-head"><b>{d.title}</b><span class="small">{readable(d.does)}</span><span class="small muted">{part?.record.mpn}. {d.what}.{made.model && ` Read by ${modelName(info.models, made.model) || made.model}${made.rounds > 1 ? `, ${made.rounds} rounds` : ''}${made.usage.cost ? `, ${money(made.usage.cost)}` : ''}.`}</span></div>
          {bad.length > 0 ? <div class="sb-faults" role="alert"><b>Still wrong: it can't be used like this. Go back, say what matters under What for, or try another model.</b><ul>{bad.slice(0, 12).map((f) => <li key={f}>{readable(f)}</li>)}</ul></div>
            : <p class={`small sb-ok${look ? ' bb-look' : ''}`}><Icon name={look ? 'orderLook' : 'orderPass'} />{look ? `${count(look, 'fact')} of ${made.facts.length} couldn't be found where the model says: look at ${look === 1 ? 'that one' : 'those'} first.` : 'Every pin is accounted for, and every quotation was found on its page.'} Whether it is right for the chip is yours to say.</p>}
          <h4>What it is made from</h4>
          <ul class="bb-facts">{[...made.facts].map((f, k) => ({ f, k })).sort((a, b) => (STANDS[a.f.standing].cls === 'look' ? 0 : 1) - (STANDS[b.f.standing].cls === 'look' ? 0 : 1) || a.k - b.k).map(({ f, k }) => { const s = STANDS[f.standing], n = f.on ?? f.page; return (
            <li key={k} class={`${s.cls}${view?.of === f ? ' on' : ''}`} title={s.say(f)}><Icon name={s.icon} size={14} /><span>{readable(f.what)}{f.words && <q>{f.words}</q>}</span>{n ? <button type="button" class="linkish" disabled={!!busy || !seen || !sheet} title={sheet ? `Show page ${n}` : 'Open its datasheet to see the page'} onClick={() => void open(f)}>page {n}</button> : <span class="muted">a choice</span>}</li>); })}</ul>
          {d.mind.length > 0 && <><h4>Good to know</h4><ul class="sb-mind">{d.mind.map((m) => <li key={m.text} class="small">{readable(m.text)}{m.from !== 'rule' && <span class="muted"> ({m.from.replace(/^sheet, /, '')})</span>}</li>)}</ul></>}
          {error && <p class="small ai-error" role="alert">{error}</p>}
        </div>
      </div>
    </Dialog>
  );
}
/** Opened from a menu, from what a design says it lacks, or on a kept block. */
export const blockFromDatasheet = (mpn = ''): void => showDialog(BlockBuilderDialog, { mpn });
export const showBlock = (b: OwnBlock): void => showDialog(BlockBuilderDialog, { kept: b });
