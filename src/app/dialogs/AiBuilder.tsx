import { ModelOptions } from '../panels/aiModels';
import { AiSettings, AskedList, openAiSettings } from '../panels/kv';
import { locale } from '../../core/locale';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { remindToCheck } from './CheckResult';
import { active, docs, notify, showPrefs, tick } from '../state';
import { settings, updateSettings } from '../../core/settings';
import { followSuccessors, shownId } from '../../ai/models';
import { LARGE_PART, LOCATE, MAX_ASK, PACKAGE, PINS, REVIEW, SURVEY, packageKey, variantFor, type PackageInput, type PinsInput, type PinsRead, type Region, type PackageRead, type PageText, type Picture, type Survey, type SurveyInput, type Variant } from '../../ai/jobs';
import { TEXT_BUDGET, allText, hasText, openDatasheet, packagePages, pickPages, surveyPictures, type Crop, type Datasheet } from '../../ai/datasheet';
import { measureLand, type Grey, type Measured } from '../../ai/snap';
import { answerOf, footprintPicture, overlayPicture } from '../../ai/review';
import type { Seg } from '../../ai/vector';
import { allowanceNote, 
  AiError, NOT_YET, destination, estimateCost, estimateTokens, listModels, modelFor, money, runJob, serviceConfig, serviceRuns, shareAccepted, withModel,
  type JobResult, type ModelInfo, type ServiceConfig,
} from '../../ai/client';
import { PackageReview, draftFootprint, newDraft, padNames, reviewChecks, usePrims, useDrafts, type Draft, type Review } from './AiPackage';
import { SymbolReview, draftSymbol, newSymbolDraft, shapeOf, symbolChecks, type SymbolDraft } from './AiSymbol';
import { PcbLibEditor } from '../../editors/pcb/PcbLibEditor';
import { writePcbLib } from '../../formats/altium/pcblib';
import { SchLibEditor } from '../../editors/sch/SchLibEditor';
import { writeSchLib } from '../../formats/altium/schlib';
import { addNewDocument, freshName } from '../actions';
import { newDocTarget } from '../workspace';
import { Icon } from '../icons';
import { featureOn } from '../../core/release';
import { APP_VERSION } from '../../platform/distribution';
import { canSearch, findSheet } from '../../ai/partSheets';
import { buildSymbol } from '../../ai/symbol';
import { countedPins, pinSteps, readAllPins, tableRunsOn } from '../../ai/pinsRead';
import { makePart, partName } from '../../model/partPackage';
import { keepPart } from '../partShelf';

/** A step of a footprint's job, done: what came of it, and how long it took (ms). */
interface Done { text: string; ms: number }
/**
 * A variant's footprint job: waiting its turn, under way (the step, in full and short, since when,
 * and the steps done), done, or failed.
 */
type ReadState<T = PackageRead> = { state: 'queued' } | { state: 'reading'; step: string; short: string; since: number; done: Done[] }
  | { state: 'error'; error: string; done: Done[] } | { state: 'ready'; result: JobResult<T>; done: Done[] };
/** What the open variant shows: its footprint or its symbol. */
type View = 'footprint' | 'symbol';
/** How many of a variant's part numbers are shown before the rest is folded away. */
const FEW = 4;
/** Words of a page with a pin table or pin diagram, for a variant whose survey gave none. */
const PIN_WORDS = /\bpin(-| )?(configuration|description|assignment|function|definition|map|out)s?\b|\bpinouts?\b|\bterminal (configuration|function)s?\b|\bball (map|assignment)s?\b/i;

/** A time taken: 8 s, 1 min 05 s. */
const took = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`; };
/** The steps done, each with its time. */
const Steps = ({ done }: { done: Done[] }) => (done.length ? <ol class="ai-steps small">{done.map((d, i) => <li key={i}>✓ {d.text} <span class="muted">{took(d.ms)}</span></li>)}</ol> : null);

/**
 * Pictures: whole pages for the survey and for finding the drawings; a drawing found, enlarged
 * (its longer side), for reading it; the land pattern for measuring its pads, larger still; a whole
 * page when the drawings weren't found [est: about 150 dpi on A4].
 */
const SURVEY_PX = 1000, LOCATE_PX = 1200, CROP_PX = 1600, MEASURE_PX = 2400, DRAWING_PX = 2000, PER_PAGE = 12_000;
const LABEL: Record<Region['kind'], string> = { land: 'the recommended land pattern, enlarged', outline: 'the package outline drawing, enlarged', table: 'the dimension table, enlarged' };
/** A region found, with a margin for dimension figures it may have cut (3 % of the page each side). */
const widen = (b: Crop): Crop => ({ x0: Math.max(0, b.x0 - 0.03), y0: Math.max(0, b.y0 - 0.03), x1: Math.min(1, b.x1 + 0.03), y1: Math.min(1, b.y1 + 0.03) });
/** A page's text, cut short when it is very long. */
const clip = (t: PageText): PageText => (t.text.length > PER_PAGE ? { ...t, text: `${t.text.slice(0, PER_PAGE)} …` } : t);

/**
 * Tools › Component Builder: a datasheet in, footprints and symbols out. The datasheet read in the browser
 * (its text, and which pages are drawings), surveyed by the AI (every orderable variant, its
 * package, pins, lead form, body and pitch, its pinout, and the pages of its drawing, land pattern
 * and pin table); a tick for each footprint and symbol wanted (the part number given pre-ticks its own
 * variant's) and what the designer wants of them, said beforehand; then in one go, Create Selected.
 * A footprint: its drawings found on their pages (a small job), sent
 * enlarged with the pages' text and read (the dimensions, and the datasheet's land pattern when it
 * draws one), the land pattern's pads measured in the drawing itself (on its own lines when it is a
 * vector drawing), the footprint made — the datasheet's pads, or worked out by IPC-7351B — shown
 * back to the model with the drawing and put right until it matches (Preferences › System › AI:
 * how many rounds), reviewed beside the page (another model a click away) and added to a PCB
 * library. A symbol: the variant's pin table read (its pages' text, and pictures of them),
 * the pins laid round a body (supplies on top, grounds below, inputs left, outputs right; a
 * connector's in number order), checked against its footprint's pads, reviewed (names, types,
 * sides) and added to a schematic library, linked to the footprint. Variants with the same pinout
 * share one reading. A footprint comes with its 3D body (model/packageBody.ts).
 */
/** Instructions as a part of a shared reading's key: another wish is another reading. */
const askKey = (ask: string): string => {
  const t = ask.trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) >>> 0;
  return t ? `-j${h.toString(16)}` : '';
};

export function AiBuilderDialog({ part }: { part?: string }) {
  const mode = settings.aiMode;
  const fileRef = useRef<HTMLInputElement>(null);
  const surveyShared = useRef(false);
  const [sheet, setSheet] = useState<Datasheet | null>(null);
  const [pages, setPages] = useState<PageText[] | null>(null);
  const [partNumber, setPartNumber] = useState(part ?? '');
  /** The datasheet's address, when it was found from the part number (a file given by hand has none). */
  const [where, setWhere] = useState('');
  // What is accepted is shared for the next reader only when the datasheet came from the web (its address is known):
  // a file opened from this computer may be one that is not public, and nothing read from it is kept anywhere
  const share = (kind: Parameters<typeof shareAccepted>[0], key: string, value: unknown) => { if (where) void shareAccepted(kind, key, value); };
  /** Variants kept as parts on the shelf, by the part number they went under. */
  const [kept, setKept] = useState<Map<number, string>>(new Map());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<JobResult<Survey> | null>(null);
  /** What is ticked to be made: a variant's footprint, its symbol. */
  const [want, setWant] = useState<Record<View, Set<number>>>({ footprint: new Set(), symbol: new Set() }), [whole, setWhole] = useState<Set<number>>(new Set());
  const [models, setModels] = useState<{ list: ModelInfo[]; defaults: ServiceConfig['defaults']; jobs?: ServiceConfig['jobs']; allowance?: ServiceConfig['allowance']; loaded?: boolean }>({ list: [], defaults: {} });
  const [preview, setPreview] = useState<{ page: number; url: string } | null>(null);
  const [reads, setReads] = useState<Map<number, ReadState>>(new Map());
  const [added, setAdded] = useState<Map<number, string>>(new Map());
  const [open, setOpen] = useState<number | null>(null), shown = useRef<{ k: number | null; view: View; ready: boolean } | null>(null);
  // Symbols: opened from a schematic library, the builder shows them first
  const [view, setView] = useState<View>(() => (active.value?.editor instanceof SchLibEditor ? 'symbol' : 'footprint'));
  const [pinReads, setPinReads] = useState<Map<number, ReadState<PinsRead>>>(new Map());
  const [symAdded, setSymAdded] = useState<Map<number, string>>(new Map());
  const [symDrafts, setSymDrafts] = useState<Map<number, SymbolDraft>>(new Map());
  const putSym = (k: number, d: SymbolDraft) => setSymDrafts((m) => new Map(m).set(k, d));
  // The pin tables read so far (a variant with the same pinout takes its twin's)
  const pinsRead = useRef(new Map<number, JobResult<PinsRead>>());
  // What the designer asks of the symbol, in their words (the pins job gets it with the pin table)
  const [pinAsk, setPinAsk] = useState('');
  // …and of the footprint (the package job gets it with the drawings); and what each reading was sent with
  const [fpAsk, setFpAsk] = useState('');
  const asked = useRef({ pins: new Map<number, string>(), package: new Map<number, string>() });
  const schLibs = docs.value.filter((d) => d.editor instanceof SchLibEditor);
  const [schTarget, setSchTarget] = useState<string>(() => (active.value?.editor instanceof SchLibEditor ? active.value.id : schLibs[0]?.id ?? 'new'));
  /** Everything read from the datasheet before, gone (another datasheet, or read again). */
  const forget = () => { setReads(new Map()); setAdded(new Map()); setOpen(null); reset(); setPinReads(new Map()); setSymAdded(new Map()); setSymDrafts(new Map()); pinsRead.current = new Map(); asked.current = { pins: new Map(), package: new Map() }; };
  // The model every job here runs on: Preferences › System › AI's choice, chosen here too
  const [chosen, setChosen] = useState(() => modelFor(mode));
  const choose = (id: string) => { updateSettings({ aiModels: withModel(settings.aiModels, mode, id) }); setChosen(id); };
  const { drafts, put, reset } = useDrafts();
  /** The footprints as they stand now, for a job begun before they were made. */
  const latest = useRef(drafts); latest.current = drafts;
  const libs = docs.value.filter((d) => d.editor instanceof PcbLibEditor);
  const [target, setTarget] = useState<string>(() => (active.value?.editor instanceof PcbLibEditor ? active.value.id : libs[0]?.id ?? 'new'));

  // Datasheets opened here stay open while the dialog is (a job may still be reading one), and close with it
  const opened = useRef<Datasheet[]>([]);
  const current = useRef<Datasheet | null>(null);
  useEffect(() => () => { for (const d of opened.current) d.close(); }, []);
  // While anything is under way, its time counts up every second
  const busyAt = useRef(0);
  const [, setTick] = useState(0);
  useEffect(() => { if (busy) busyAt.current = Date.now(); }, [busy]);
  useEffect(() => {
    if (!busy && ![...reads.values(), ...pinReads.values()].some((r) => r.state === 'reading')) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [reads, pinReads, busy]);
  // The AI settings may have been changed over this window (its own button opens them): the choice there is the choice here
  const inPrefs = showPrefs.value;
  useEffect(() => { if (!inPrefs) setChosen(modelFor(mode)); }, [inPrefs, mode]);
  // The models to choose from, with their prices for the estimates (own key: OpenRouter's list; the service: its own; a local server's)
  useEffect(() => {
    if (mode === 'off' || inPrefs) return;
    let live = true;
    (mode === 'konium' ? serviceConfig().then((c) => ({ list: c.models, defaults: c.defaults, jobs: c.jobs, allowance: c.allowance, loaded: true })) : listModels(mode).then((list) => ({ list, defaults: {} })))
      .then((m) => {
        if (!live) return;
        setModels(m);
        // A chosen model no longer offered: its successor chosen instead, quietly
        const moved = followSuccessors(settings.aiModels, mode, m.list, mode === 'konium');
        if (moved) { updateSettings({ aiModels: moved }); setChosen(modelFor(mode)); }
      }).catch(() => { /* no estimate */ });
    return () => { live = false; };
  }, [mode, inPrefs]);
  // One model does every job: the one chosen, else the service's default
  // The service's default (a service before 26.078 names one for each of text and drawings)
  const defaultId = models.defaults.model || models.defaults.vision;
  const modelInfo = () => { const id = modelFor(mode) || defaultId; return models.list.find((m) => m.id === id); };
  /** A model as shown: its name when listed, else its id (an alias's without its ~). */
  const nameOf = (id: string | undefined) => (id ? models.list.find((m) => m.id === id)?.name ?? shownId(id) : '');
  // Pictures need a model that takes them: the service has one; with a key or a local model, one chosen for drawings
  const canSee = mode === 'konium' || !!modelFor(mode);
  // A Konium service deployed before drawings were read doesn't take the job
  const drawingsOk = mode !== 'konium' || !models.loaded || serviceRuns(models, 'package');
  // Nor, before 26.083, the pin tables
  const pinsOk = mode !== 'konium' || !models.loaded || serviceRuns(models, 'pins');

  const open1 = async (f: File) => {
    setError(''); setResult(null); setWant({ footprint: new Set(), symbol: new Set() }); setPreview(null); forget(); setWhere(''); setKept(new Map());
    setBusy(`Reading ${f.name}…`);
    try {
      const d = await openDatasheet(new Uint8Array(await f.arrayBuffer()), f.name);
      opened.current.push(d); current.current = d;
      const text = await allText(d);
      setSheet(d); setPages(text);
      if (!hasText(text) && !text.some((p) => p.drawing)) setError('This PDF has (almost) no text — a scan? Reading scanned pages as pictures comes in a later build.');
    } catch (e) { setError((e as Error).message); setSheet(null); setPages(null); }
    setBusy('');
  };

  /** The part number's datasheet found on the web and fetched (R21): the builder then goes on as with a file. */
  const findIt = async () => {
    const mpn = partNumber.trim();
    if (!mpn) return;
    setError(''); setResult(null); setWant({ footprint: new Set(), symbol: new Set() }); setPreview(null); forget(); setWhere(''); setKept(new Map());
    setBusy(`Looking for ${mpn}'s datasheet…`);
    try {
      // (kept for the session by its part number, as the Design Adviser keeps it: not closed with this window)
      const ps = await findSheet(mpn, { onStep: (s) => setBusy(`${mpn}: ${s}…`) });
      current.current = ps.sheet;
      setSheet(ps.sheet); setPages(ps.pages); setWhere(ps.source === 'file' ? '' : ps.where);
      if (!hasText(ps.pages) && !ps.pages.some((p) => p.drawing)) setError('This PDF has (almost) no text — a scan? Reading scanned pages as pictures comes in a later build.');
    } catch (e) { setError((e as Error).message); setSheet(null); setPages(null); }
    setBusy('');
  };

  const surveyPics = useMemo(() => (pages && canSee ? surveyPictures(pages) : []), [pages, canSee]);
  const input: SurveyInput | null = useMemo(() => {
    if (!sheet || !pages || mode === 'off') return null;
    // The part number isn't sent: it picks its variant from the answer here
    return { pages: pickPages(pages, TEXT_BUDGET[mode]), pageCount: sheet.pageCount };
  }, [sheet, pages, mode]);
  const surveyTokens = input ? estimateTokens(SURVEY.messages(input)) + surveyPics.length * 1500 : 0;

  const survey = async (fresh = false) => {
    if (!input || !sheet) return;
    setError(''); setBusy('Reading the datasheet…');
    try {
      const pictures: Picture[] = [];
      for (const n of surveyPics) pictures.push({ page: n, url: await sheet.picture(n, SURVEY_PX, 'image/jpeg') });
      const r = await runJob(SURVEY, pictures.length ? { ...input, pictures } : input, { cacheKey: sheet.fingerprint, fresh });
      setResult(r); forget();
      const own = partNumber.trim() ? variantFor(r.value, partNumber) : -1;
      const mine = own >= 0 ? [own] : r.value.variants.length === 1 ? [0] : []; setWant({ footprint: new Set(mine), symbol: new Set(mine) });
      surveyShared.current = !!r.cached;
    } catch (e) { setError(e instanceof AiError || e instanceof Error ? e.message : String(e)); }
    setBusy('');
  };

  const show = async (page: number, keep = false) => {
    if (!sheet) return;
    if (preview?.page === page && !keep) { setPreview(null); return; }
    try { setPreview({ page, url: await sheet.picture(page, 1100) }); } catch (e) { setError((e as Error).message); }
  };

  const v = result?.value;
  const byPage = useMemo(() => new Map((pages ?? []).map((p) => [p.page, p])), [pages]);
  /** A variant's drawing job: the pages whose text goes, and those sent as pictures. */
  const plan = (k: number) => {
    const x = v!.variants[k]!;
    const others = v!.variants.filter((o) => o.package !== x.package).flatMap((o) => [...o.drawingPages, ...o.landPatternPages]);
    const list = packagePages(pages ?? [], x.drawingPages, x.landPatternPages, others);
    const pics = canSee ? list.filter((n) => byPage.get(n)?.drawing || x.drawingPages.includes(n) || x.landPatternPages.includes(n)).slice(0, 4) : [];
    // Where to look for the drawings: those pages, and the drawing pages beside them — every drawing page of a short
    // datasheet (a survey's page numbers can be wrong when the pages have no text of their own)
    const drawn = (pages ?? []).filter((q) => q.drawing).map((q) => q.page);
    const more = sheet && sheet.pageCount <= 12 ? drawn : drawn.filter((n) => list.some((m) => Math.abs(m - n) <= 1));
    const find = canSee ? [...new Set([...pics, ...more])].slice(0, 6).sort((a, b) => a - b) : [];
    return { pages: list, pictures: pics, find };
  };
  // Finding the drawings first (a small job) when the service or model can: then enlarged pictures of them
  const locating = canSee && (mode !== 'konium' || !models.loaded || serviceRuns(models, 'locate'));
  const planTokens = (k: number) => {
    const p = plan(k);
    const read = estimateTokens(PACKAGE.messages({ device: v!.device, variant: v!.variants[k]!, pages: p.pages.map((n) => byPage.get(n)!), pictures: [], pageCount: sheet!.pageCount }));
    return read + (locating && p.find.length ? 500 + p.find.length * 1000 + Math.min(3, p.find.length + 1) * 1600 : p.pictures.length * 1600);
  };

  /** Something has been made: it is opened, unless something made before it is being looked at. */
  const arrived = (k: number, to: View, page?: number) => { const at = shown.current; if (at && at.k !== null && !(at.k === k && at.view === to) && at.ready) return; setOpen(k); setView(to); if (page) void show(page, true); };

  const readDrawing = async (k: number, fresh = false, model?: string): Promise<boolean> => {
    if (!sheet || !v) return false;
    const x = v.variants[k]!;
    // Each step shown as it goes (the variant's row and the panel), and what came of each with its time
    const done: Done[] = [];
    let since = Date.now();
    const step = (text: string, short: string) => { since = Date.now(); setReads((m) => new Map(m).set(k, { state: 'reading', step: text, short, since, done: [...done] })); };
    const finish = (text: string) => { done.push({ text, ms: Date.now() - since }); };
    const who = nameOf(model || modelFor(mode) || defaultId);
    try {
      const p = plan(k);
      const pictures: Picture[] = [];
      let land: Region | null = null;
      const textPages = new Set(p.pages);
      if (p.find.length && locating) {
        // 1. Where on its pages the drawings are (a whole page holds them too small to read)
        step(`Finding the drawings on page${p.find.length === 1 ? '' : 's'} ${p.find.join(', ')}…`, 'finding the drawings');
        try {
          const pages = await Promise.all(p.find.map(async (n) => ({ page: n, url: await sheet.picture(n, LOCATE_PX, 'image/jpeg') })));
          const found = await runJob(LOCATE, { device: v.device, variant: { package: x.package, pins: x.pins }, pictures: pages });
          const order: Region['kind'][] = ['land', 'outline', 'table'];
          const regions = [...found.value.regions].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).slice(0, 4);
          for (const r of regions) pictures.push({ page: r.page, url: await sheet.picture(r.page, CROP_PX, 'image/jpeg', widen(r.box)), label: LABEL[r.kind] });
          land = regions.find((r) => r.kind === 'land') ?? null;
          for (const r of regions) textPages.add(r.page);
          finish(regions.length ? `Found ${regions.map((r) => `the ${r.kind === 'land' ? 'land pattern' : r.kind === 'outline' ? 'outline drawing' : 'dimension table'} on page ${r.page}`).join(', ')}` : 'No drawings found: whole pages sent');
        } catch (e) { finish(`The drawings weren't found (${e instanceof Error ? e.message : String(e)}): whole pages sent`); }
      }
      if (!pictures.length) for (const n of p.pictures) pictures.push({ page: n, url: await sheet.picture(n, DRAWING_PX, 'image/jpeg') });
      // 2. The drawings read
      step(`${pictures.some((q) => q.label) ? 'Reading the drawings found' : 'Reading the drawings'}${who ? ` with ${who}` : ''}…`, 'reading');
      const ask = fpAsk.trim().slice(0, MAX_ASK), own = ask ? { instructions: ask } : {};
      asked.current.package.set(k, ask);
      const job: PackageInput = {
        device: v.device,
        variant: { partNumbers: x.partNumbers, package: x.package, pins: x.pins, leadForm: x.leadForm, body: x.body, pitch: x.pitch, thermalPad: x.thermalPad },
        pages: [...textPages].sort((a, b) => a - b).map((n) => clip(byPage.get(n)!)), pictures, pageCount: sheet.pageCount, ...own,
      };
      const r = await runJob(PACKAGE, job, { cacheKey: packageCacheKey(k, ask), fresh: fresh || !!model, ...(model ? { model } : {}) });
      finish(r.cached ? 'Read before, by others (accepted)' : `Read by ${nameOf(r.model) || 'the model'}: ${r.value.land.length ? `${r.value.land.length} pads` : 'the dimensions'}`);
      // 3. Its pads measured in the land pattern's drawing (their places; the AI's reading gives which pads and their sizes)
      let read = r.value, measured: Measured | null = null;
      let drawing: { grey: Grey; segs: Seg[] } | null = null;
      const measure = (rd: PackageRead) => { try { return drawing && rd.land.length ? measureLand(rd, drawing.grey, { segs: drawing.segs }) : null; } catch { return null; } };
      if (land && read.land.length) {
        step('Measuring the pads in the drawing…', 'measuring');
        try {
          // The drawing's own lines too, when it is a vector drawing: its pads' exact edges
          const segs = await sheet.segments(land.page, MEASURE_PX, widen(land.box)).catch(() => []);
          drawing = { grey: await sheet.grey(land.page, MEASURE_PX, widen(land.box)), segs };
        } catch { /* as read */ }
        measured = measure(read);
        finish(measured ? `Measured ${measured.moved} of ${measured.total} pads in the drawing${measured.vector ? ', on its lines' : ''}` : 'Not measured: no row of pads at the pitch read in the drawing');
      }
      // 4. The footprint shown back to the model with the drawing (its pads over the drawing too, when measured), put right
      // until it finds nothing more or the rounds run out (not one someone already accepted)
      let review: Review | null = null, fixed = 0;
      const rounds = settings.aiReviewRounds, landPic = pictures.find((q) => q.label === LABEL.land) ?? pictures[0];
      if (rounds > 0 && landPic && read.land.length && !r.cached && canSee && (mode !== 'konium' || serviceRuns(models, 'review'))) {
        for (let round = 1; round <= rounds; round++) {
          if (current.current !== sheet) return false;
          step(`Checking the footprint against the drawing with ${who || 'the model'}: round ${round} of up to ${rounds}…`, `checking ${round}/${rounds}`);
          const shown = (measured?.read ?? read).land;
          try {
            const pics: Picture[] = [{ ...landPic, label: landPic.label === LABEL.land ? 'the datasheet\'s land pattern' : 'the datasheet\'s page' }, { page: landPic.page, url: await footprintPicture(shown), label: 'the footprint as made, drawn to scale' }];
            if (measured && landPic.label === LABEL.land) pics.push({ page: landPic.page, url: await overlayPicture(landPic.url, shown, measured), label: 'the footprint\'s pads (red) over the datasheet\'s drawing' });
            const rv = await runJob(REVIEW, { device: v.device, variant: { package: x.package, pins: x.pins }, land: answerOf(shown), dimensions: read.dimensions, ...own, measured: !!measured, round, pictures: pics }, model ? { model } : {});
            review = { rounds: round, ok: rv.value.ok, problems: rv.value.problems, fixed, unchecked: false };
            finish(rv.value.ok ? `Check ${round}: it matches the drawing` : `Check ${round}: ${rv.value.land ? 'put right' : 'found'} — ${rv.value.problems.join('; ') || 'no reason given'}`);
            if (rv.value.ok || !rv.value.land) break;
            // Put right: measured again on the drawing
            read = { ...read, land: rv.value.land, dimensions: rv.value.dimensions.length ? rv.value.dimensions : read.dimensions };
            fixed++;
            review = { ...review, fixed, unchecked: true };
            measured = measure(read);
          } catch (e) {
            review = { rounds: round, ok: false, problems: [`The check couldn't be done: ${e instanceof Error ? e.message : String(e)}`], fixed, unchecked: false };
            finish(`Check ${round}: couldn't be done`);
            break;
          }
        }
      }
      // Another datasheet opened meanwhile: this one's answer is no longer wanted
      if (current.current !== sheet) return false;
      setReads((m) => new Map(m).set(k, { state: 'ready', result: r, done }));
      const fd: Draft = { ...newDraft(x, read, measured), review };
      put(k, fd);
      linkFootprint(k, nameOfFootprint(fd));
      if (mode === 'konium') void serviceConfig().then((c) => setModels((m) => ({ ...m, allowance: c.allowance }))).catch(() => { /* as it was */ });
      arrived(k, 'footprint', land?.page ?? r.value.pages[0] ?? x.landPatternPages[0] ?? x.drawingPages[0]); return true;
    } catch (e) {
      setReads((m) => new Map(m).set(k, { state: 'error', error: e instanceof Error ? e.message : String(e), done }));
      arrived(k, 'footprint');
    }
    return false;
  };
  /* Symbols */
  /** A footprint draft's name as it stands. */
  const nameOfFootprint = (d: Draft) => ((d.name ?? draftFootprint(d).built?.fp.name) || '').trim();
  /** A variant's symbol, made before its footprint was named, links the footprint. */
  const linkFootprint = (k: number, name: string) => { if (name) setSymDrafts((m) => { const d = m.get(k); return d && !d.footprint.trim() ? new Map(m).set(k, { ...d, footprint: name }) : m; }); };
  /** The symbol's name: the part number given, when it is this variant's; else the variant's first; else the device. */
  const symbolName = (k: number) => {
    const x = v!.variants[k]!;
    const own = partNumber.trim() && variantFor(v!, partNumber) === k ? partNumber.trim() : '';
    return (own || x.partNumbers[0] || v!.device || 'Component').slice(0, 60);
  };
  /** The exact part number a variant is kept under: the one given, when it is this variant's; else the variant's first. */
  const partNo = (k: number) => {
    const x = v!.variants[k]!;
    return (partNumber.trim() && variantFor(v!, partNumber) === k ? partNumber.trim() : x.partNumbers[0] ?? '').slice(0, 80);
  };
  const symbolDescription = (k: number) => [v!.description || v!.device, v!.variants[k]!.package].filter(Boolean).join(', ').slice(0, 250);
  /** A variant's pin-table job: the pages whose text goes (its pin table's, else those that look like one), and those sent as pictures. */
  const pinPlan = (k: number) => {
    const x = v!.variants[k]!;
    let list = x.pinTablePages.filter((n) => byPage.has(n));
    if (!list.length) list = (pages ?? []).filter((q) => PIN_WORDS.test(q.text)).map((q) => q.page).slice(0, 3);
    // A long table runs on past the pages named for it (a grid of balls over many pages): those pages too
    list = tableRunsOn(list, pages ?? [], x.pins).filter((n) => byPage.has(n));
    // Read a few pages at a time: one answer cannot hold a long table (ai/pinsRead.ts)
    const steps = pinSteps(list, canSee ? list.slice(0, 3) : []);
    return { pages: steps.flatMap((st) => st.pages), pictures: steps[0]!.pictures, steps };
  };
  /** What every answer of a variant's pins job is asked with: the part, what the designer asks, brevity for a large part. */
  const pinsBase = (k: number) => {
    const x = v!.variants[k]!;
    return { device: v!.device, variant: { partNumbers: x.partNumbers, package: x.package, pins: x.pins, pinout: x.pinout, leadForm: x.leadForm }, pageCount: sheet!.pageCount,
      ...(pinAsk.trim() ? { instructions: pinAsk.trim().slice(0, MAX_ASK) } : {}), ...(x.pins > LARGE_PART ? { brief: true } : {}) };
  };
  const pinsInput = (k: number, list: number[], pictures: Picture[]): PinsInput => ({ ...pinsBase(k), pages: list.map((n) => clip(byPage.get(n)!)), pictures });
  /** The tokens of a variant's pins job: every step's pages, the first step's pictures. */
  const pinTokens = (k: number) => { const p = pinPlan(k); return p.steps.reduce((sum, st) => sum + estimateTokens(PINS.messages(pinsInput(k, st.pages, []))), 0) + p.pictures.length * 1600; };
  /** The shared reading's key for a variant's package, what is asked of the footprint in it. */
  const packageCacheKey = (k: number, ask: string) => `${sheet!.fingerprint}:${packageKey(v!.variants[k]!)}${askKey(ask)}`.slice(0, 64 + 1 + 80);
  /** The shared reading's key for a variant's pins: what is asked of the symbol is part of it (another division is another reading). */
  const pinsKey = (k: number) => {
    const x = v!.variants[k]!;
    return `${sheet!.fingerprint}:${packageKey(x)}-${x.pinout}${askKey(asked.current.pins.get(k) ?? pinAsk)}`.slice(0, 64 + 1 + 80);
  };
  /** The variant read already whose pins this one shares (the same pinout, pin count and thermal pad, and the same instructions), else −1. */
  const twinOf = (k: number) => {
    const x = v!.variants[k]!;
    return v!.variants.findIndex((o, j) => j !== k && pinsRead.current.has(j) && (asked.current.pins.get(j) ?? '') === pinAsk.trim().slice(0, MAX_ASK) && o.pinout === x.pinout && o.pins === x.pins && o.thermalPad === x.thermalPad);
  };
  const variantName = (k: number) => v!.variants[k]!.partNumbers[0] || v!.variants[k]!.package;

  const readPins = async (k: number, fresh = false): Promise<boolean> => {
    if (!sheet || !v) return false;
    const x = v.variants[k]!;
    const done: Done[] = [];
    let since = Date.now();
    asked.current.pins.set(k, pinAsk.trim().slice(0, MAX_ASK));
    const step = (text: string, short: string) => { since = Date.now(); setPinReads((m) => new Map(m).set(k, { state: 'reading', step: text, short, since, done: [...done] })); };
    const finish = (text: string) => { done.push({ text, ms: Date.now() - since }); };
    const who = nameOf(modelFor(mode) || defaultId);
    try {
      const twin = fresh ? -1 : twinOf(k);
      let r: JobResult<PinsRead>;
      if (twin >= 0) {
        r = pinsRead.current.get(twin)!;
        done.push({ text: `The same pinout as ${variantName(twin)}: its pins`, ms: 0 });
      } else {
        const p = pinPlan(k), first = p.steps[0]!;
        step(`Reading the pin table${first.pages.length ? ` on page${first.pages.length === 1 ? '' : 's'} ${first.pages.join(', ')}` : ''}${who ? ` with ${who}` : ''}…`, 'reading the pins');
        const pictures: Picture[] = [];
        for (const n of p.pictures) pictures.push({ page: n, url: await sheet.picture(n, DRAWING_PX, 'image/jpeg') });
        // Step by step, each answer asked only for what the ones before left (the first may come from the shared readings)
        const got = await readAllPins(pinsBase(k), p.steps.map((st, j) => ({ pages: st.pages.map((n) => clip(byPage.get(n)!)), pictures: j === 0 ? pictures : [] })),
          (input, isFirst) => runJob(PINS, input, isFirst ? { cacheKey: pinsKey(k), fresh } : {}),
          (text) => step(text, 'reading the pins'));
        r = { value: got.read, usage: got.usage, model: got.model, ...(got.cached ? { cached: got.cached } : {}) };
        const n = got.read.pins.length, counted = countedPins(got.read.pins);
        finish(got.cached ? 'Read before, by others (accepted)'
          : `Read by ${nameOf(got.model) || 'the model'}: ${n} pin${n === 1 ? '' : 's'}${got.answers > 1 ? ` in ${got.answers} answers${got.cut ? ` (${got.cut} cut off at ${got.cut === 1 ? 'its' : 'their'} length and gone on from)` : ''}` : ''}${x.pins && counted < x.pins ? `; ${x.pins - counted} of the package's ${x.pins} still missing` : ''}`);
      }
      // Another datasheet opened meanwhile: this one's answer is no longer wanted
      if (current.current !== sheet) return false;
      pinsRead.current.set(k, r);
      setPinReads((m) => new Map(m).set(k, { state: 'ready', result: r, done }));
      const fd = latest.current.get(k);
      putSym(k, newSymbolDraft(r.value, symbolName(k), symbolDescription(k), fd ? nameOfFootprint(fd) : ''));
      if (mode === 'konium' && twin < 0) void serviceConfig().then((c) => setModels((m) => ({ ...m, allowance: c.allowance }))).catch(() => { /* as it was */ });
      arrived(k, 'symbol', r.value.pages[0] ?? x.pinTablePages[0]); return true;
    } catch (e) {
      setPinReads((m) => new Map(m).set(k, { state: 'error', error: e instanceof Error ? e.message : String(e), done }));
      arrived(k, 'symbol');
    }
    return false;
  };
  /** Everything ticked, in one go: the footprints one after another, and the symbols beside them. */
  const createTicked = async () => {
    const f = drawingsOk ? toMake('footprint') : [], y = pinsOk ? toMake('symbol') : [];
    setWant({ footprint: new Set(), symbol: new Set() });
    if (f.length || y.length) { setOpen((f[0] ?? y[0])!); setView(f.length ? 'footprint' : 'symbol'); }
    setReads((m) => { const n = new Map(m); for (const k of f) n.set(k, { state: 'queued' }); return n; });
    setPinReads((m) => { const n = new Map(m); for (const k of y) n.set(k, { state: 'queued' }); return n; });
    let some = false; await Promise.all([(async () => { for (const k of f) some = await readDrawing(k) || some; })(), (async () => { for (const k of y) some = await readPins(k) || some; })()]);
    if (some) remindToCheck('component');
  };

  const anew = (what: Promise<boolean>) => void what.then((ok) => { if (ok) remindToCheck('component'); });
  const draft = open !== null ? drafts.get(open) : undefined;
  const made = useMemo(() => (draft ? draftFootprint(draft) : null), [draft]);
  const prims = usePrims(made?.built?.records);
  const symDraft = open !== null ? symDrafts.get(open) : undefined;
  const symMade = useMemo(() => (symDraft ? draftSymbol(symDraft) : null), [symDraft]);
  // Its pins against its footprint's pads, when it has one
  const fpPads = useMemo(() => (made?.built ? padNames(made.built.records) : null), [made]);

  const addToLibrary = () => {
    if (open === null || !draft || !made?.built || !v || !sheet) return;
    const x = v.variants[open]!;
    const { fp, records } = made.built;
    const name = (draft.name ?? fp.name).trim() || fp.name;
    const height = `${(fp.height / 0.0254).toFixed(2)}mil`;
    const from = draft.source === 'datasheet' ? `land pattern from the datasheet${draft.read.pages.length ? ` (page ${draft.read.pages.join(', ')})` : ''}` : fp.description || 'pads by IPC-7351B';
    const description = `${[v.maker, v.device, x.package].filter(Boolean).join(' ')}: ${from}`.slice(0, 250);
    const lib = libs.find((d) => d.id === target);
    let libName = '';
    if (lib?.editor instanceof PcbLibEditor) {
      lib.editor.insertFootprint(name, description, height, records);
      libName = lib.name;
    } else {
      libName = freshName('PcbLib', 'PcbLib');
      const od = addNewDocument(libName, writePcbLib([{ name, description, height, records }], libName), newDocTarget());
      if (od) { setTarget(od.id); libName = od.name; }
    }
    setAdded((m) => new Map(m).set(open, libName));
    linkFootprint(open, name);
    // What the designer used, for the next reader of this datasheet (the survey once, with its first footprint)
    if (!surveyShared.current && result) { surveyShared.current = true; share('survey', sheet.fingerprint, result.value); }
    share('package', packageCacheKey(open, asked.current.package.get(open) ?? ''), draft.read);
    notify(`${name} added to ${libName}`);
  };

  /** The open variant kept as a part (R21): its symbol under the part number, linked to its footprint, with what it was read from. */
  const keepAsPart = () => {
    if (open === null || !draft || !made?.built || !symDraft || !v || !sheet) return;
    const x = v.variants[open]!, mpn = partNo(open);
    if (!mpn) return;
    const { fp, records } = made.built;
    const fpName = (draft.name ?? fp.name).trim() || fp.name;
    const from = draft.source === 'datasheet' ? `land pattern from the datasheet${draft.read.pages.length ? ` (page ${draft.read.pages.join(', ')})` : ''}` : fp.description || 'pads by IPC-7351B';
    const symbol = buildSymbol(symDraft.read, shapeOf(symDraft, { name: partName(mpn), footprint: fpName }));
    const pkg = makePart({
      mpn, maker: v.maker, device: v.device, description: symDraft.description || symbolDescription(open), packageName: x.package, from: draft.source === 'datasheet' ? 'datasheet' : 'ipc', symbol,
      footprint: { name: fpName, description: `${[v.maker, v.device, x.package].filter(Boolean).join(' ')}: ${from}`.slice(0, 250), height: `${(fp.height / 0.0254).toFixed(2)}mil`, records },
      pins: symDraft.read.pins.map((p) => ({ number: p.number, name: p.name, type: p.type })),
      datasheet: { url: where, title: sheet.title ?? '', sha256: sheet.fingerprint, pages: sheet.pageCount, pinPages: symDraft.read.pages, packagePages: draft.read.pages },
      app: APP_VERSION, by: 'the Component Builder',
    });
    const had = keepPart(pkg);
    setKept((m) => new Map(m).set(open, mpn));
    // What the designer used, for the next reader of this datasheet (as Add to Library and Add Symbol share it)
    if (!surveyShared.current && result) { surveyShared.current = true; share('survey', sheet.fingerprint, result.value); }
    share('package', packageCacheKey(open, asked.current.package.get(open) ?? ''), draft.read);
    share('pins', pinsKey(open), symDraft.read);
    notify(had ? `${mpn} was on your shelf: replaced (Tools › Parts)` : `${mpn} kept on your shelf (Tools › Parts)`);
  };

  const addSymbol = () => {
    if (open === null || !symDraft || !symMade || !v || !sheet) return;
    const lib = schLibs.find((d) => d.id === schTarget);
    let libName = '', name = symMade.libRef;
    if (lib?.editor instanceof SchLibEditor) {
      const [a] = lib.editor.insertSymbols([{ ...symMade, storage: '' }], `Add ${symMade.libRef}`);
      libName = lib.name; name = a?.libRef ?? name;
      tick.value++;
    } else {
      libName = freshName('SchLib', 'SchLib');
      const od = addNewDocument(libName, writeSchLib([symMade]), newDocTarget());
      if (od) { setSchTarget(od.id); libName = od.name; }
    }
    setSymAdded((m) => new Map(m).set(open, libName));
    if (!surveyShared.current && result) { surveyShared.current = true; share('survey', sheet.fingerprint, result.value); }
    share('pins', pinsKey(open), symDraft.read);
    notify(`${name} added to ${libName}${name === symMade.libRef ? '' : ` (${symMade.libRef} was taken)`}`);
  };

  if (mode === 'off') {
    return (
      <Dialog title="Component Builder" width={560} height={260} onClose={closeDialog} class="ai-builder"
        footer={<><span class="spacer" /><button class="btn default" onClick={openAiSettings}>AI Settings...</button><button class="btn" onClick={closeDialog}>Close</button></>}>
        <p>AI is off. Choose how Konium Designer reaches a model (the Konium service, your own key, or a model on your computer) in Preferences › System › AI.</p>
        <p class="small muted">Nothing is sent anywhere until you start a job, and each job shows what it will send first.</p>
      </Dialog>
    );
  }

  const pageLinks = (list: number[]) => list.length
    ? list.map((n, i) => <span key={n}>{i ? ', ' : ''}<a href="#" class={preview?.page === n ? 'on' : ''} onClick={(e) => { e.preventDefault(); void show(n); }}>{n}</a></span>)
    : <span class="muted">—</span>;
  // Rounds of the model checking the footprint it made (each a job; the service counts them apart)
  const checks = canSee && (mode !== 'konium' || serviceRuns(models, 'review')) ? settings.aiReviewRounds : 0;
  const cost = (tokens: number, maxOut: number, rounds = 0) => {
    const also = rounds ? `, and up to ${rounds} round${rounds === 1 ? '' : 's'} of checking the footprint` : '';
    if (mode === 'local') return `Free: it runs on your model${also}.`;
    const m = modelInfo();
    // A round: the land pattern and three pictures in, a land pattern out [est]
    const round = estimateCost(6000, 4000, m);
    if (mode !== 'konium') return `Estimated cost: ${money(estimateCost(tokens, maxOut, m))}${rounds && round !== null ? `, and up to ${money(rounds * round)} for checking it` : ''}.`;
    return `${allowanceNote(models.allowance, m)}${also}; none if someone already read it and sharing is on.${m ? ` Read by ${m.name}.` : ''}`;
  };
  const usage = (r: JobResult<unknown>) => `Read by ${r.cached ? `others before you (accepted by ${r.cached.acceptedBy})` : nameOf(r.model) || 'the service'}${r.usage.in ? ` · ${r.usage.in.toLocaleString(locale())} tokens in, ${r.usage.out.toLocaleString(locale())} out${r.usage.cost ? ` · ${money(r.usage.cost)}` : ''}` : ''}.`;
  /** A variant's footprint or symbol, as it stands: a link that opens it. */
  const status = (k: number, to: View) => {
    const s: ReadState<unknown> | undefined = to === 'footprint' ? reads.get(k) : pinReads.get(k), a = (to === 'footprint' ? added : symAdded).get(k);
    const go = (e: Event) => { e.preventDefault(); setOpen(k); setView(to); };
    if (a) return <a href="#" onClick={go}>added to {a}</a>;
    const box = <input type="checkbox" aria-label={`${to === 'footprint' ? 'Footprint' : 'Symbol'} of ${variantName(k)}`} title={`Make its ${to}`} checked={want[to].has(k)} disabled={working || !(to === 'footprint' ? drawingsOk : pinsOk)} onChange={(e) => wish(to, [k], (e.target as HTMLInputElement).checked)} />;
    if (!s) return box;
    if (s.state === 'queued') return <span class="muted">waiting its turn</span>;
    if (s.state === 'reading') return <a href="#" class="muted" onClick={go}>{s.short}… {took(Date.now() - s.since)}</a>;
    if (s.state === 'error') return <span class="ai-again">{box}<a href="#" class="ai-error" onClick={go}>failed</a></span>;
    return <a href="#" onClick={go}>review</a>;
  };
  // The models that take pictures (or might: a local server may not say), with their prices
  const seeing = models.list.filter((m) => m.vision !== false && (m.vision || m.visionGuess || mode === 'local'));
  // A job under way keeps its model: the choice is locked until every job has finished
  const working = !!busy || [...reads.values(), ...pinReads.values()].some((r) => r.state === 'reading' || r.state === 'queued');
  const canFind = featureOn('partsLibrary') && !working && !!partNumber.trim() && canSearch();
  const findHint = canSearch() ? 'Find its datasheet: the part number goes to the AI service, which looks for the maker\'s datasheet on the web; the PDF is then fetched through the Konium service'
    : 'Finding a datasheet on the web needs the Konium service or an OpenRouter key (Preferences › System › AI)';

  const picker = (
    <>
      <label for="ai-model">Model</label>
      <span class="ai-part">
      <select id="ai-model" aria-label="Model" value={chosen} disabled={working} title={working ? 'Locked while a job is under way' : undefined} onChange={(e) => choose((e.target as HTMLSelectElement).value)}>
        <ModelOptions list={seeing} value={chosen} mode={mode} first={mode === 'konium' ? `Default${defaultId ? ` (${nameOf(defaultId)})` : ''}` : '(choose one)'} />
      </select>
      <AiSettings disabled={working} />
      </span>
    </>
  );
  // Another go, on the model chosen above (another one there first, if wanted)
  const retry = (again: () => void, said: preact.ComponentChildren) => (
    <div class="ai-row ai-retry small">
      <span class="ai-said">{said}</span>
      <button class="btn" disabled={working} title={`Read it again${nameOf(chosen || defaultId) ? ` with ${nameOf(chosen || defaultId)}` : ''} (another model, or other instructions: give them above)`} onClick={again}>Read Again</button>
    </div>
  );
  /** The ticked ones that can be made now: not those made already, nor those under way. */
  const toMake = (of: View): number[] => { const m: Map<number, ReadState<unknown>> = of === 'footprint' ? reads : pinReads; return [...want[of]].filter((k) => { const st = m.get(k)?.state; return st !== 'ready' && st !== 'reading' && st !== 'queued'; }).sort((a, b) => a - b); };
  const wish = (of: View, ks: number[], on: boolean) => setWant((w) => { const n = new Set(w[of]); for (const k of ks) if (on) n.add(k); else n.delete(k); return { ...w, [of]: n }; });
  /** A column's own box: every variant's that isn't made yet. */
  const all = (of: View) => { const m: Map<number, ReadState<unknown>> = of === 'footprint' ? reads : pinReads, free = (v?.variants ?? []).map((_, k) => k).filter((k) => !m.get(k) || m.get(k)!.state === 'error'), on = free.filter((k) => want[of].has(k)).length; return <label class="ai-col"><input type="checkbox" aria-label={`Every ${of}`} title={`Every variant's ${of}`} disabled={working || !free.length} checked={!!free.length && on === free.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < free.length; }} onChange={() => wish(of, free, on < free.length)} />{of === 'footprint' ? 'Footprint' : 'Symbol'}</label>; };
  const nFoot = v && drawingsOk ? toMake('footprint') : [], nSym = v && pinsOk ? toMake('symbol') : [];
  // Symbols that need a job of their own: a pinout read already, or by one ticked before it, is not read again
  const symJobs = nSym.filter((k, i) => twinOf(k) < 0 && !nSym.slice(0, i).some((j) => { const a = v!.variants[j]!, b = v!.variants[k]!; return a.pinout === b.pinout && a.pins === b.pins && a.thermalPad === b.thermalPad; }));
  const listed = (l: number[]) => `page${l.length === 1 ? '' : 's'} ${l.join(', ')}`;
  const making = [nFoot.length && (() => { const at = [...new Set(nFoot.flatMap((k) => plan(k).pages))].sort((a, b) => a - b); return `${nFoot.length === 1 ? 'a footprint' : `${nFoot.length} footprints`} (${at.length ? `the drawings on ${listed(at)}` : 'by the package\'s name: the datasheet has no drawing'})`; })(),
    nSym.length && (() => { const at = [...new Set(symJobs.flatMap((k) => pinPlan(k).pages))].sort((a, b) => a - b), long = symJobs.reduce((n, k) => n + pinPlan(k).steps.length, 0); return `${nSym.length === 1 ? 'a symbol' : `${nSym.length} symbols`} (${!symJobs.length ? 'pins read already' : at.length ? `the pin table on ${listed(at)}${long > symJobs.length ? `, in ${long} steps` : ''}` : 'no pin table was found: the pins its kind of part has'})`; })()].filter(Boolean).join(' and ');
  const sum = (() => {
    const f = nFoot.map(planTokens), y = symJobs.map(pinTokens), tokens = [...f, ...y].reduce((a, b) => a + b, 0), m = modelInfo(), n = nFoot.length + symJobs.length;
    if (mode === 'local') return { tokens, cost: 'Free: it runs on your model.' };
    if (mode === 'konium') return { tokens, cost: `${allowanceNote(models.allowance, m)} for ${n > 1 ? `each of ${n} readings` : 'the reading'}${checks && nFoot.length ? `, and for each round of checking a footprint (up to ${checks})` : ''}; none if someone already read it and sharing is on.` };
    const all = [...nFoot.map((k) => estimateCost(planTokens(k), PACKAGE.maxTokens, m)), ...symJobs.map((k) => estimateCost(pinTokens(k), PINS.maxTokens * pinPlan(k).steps.length, m))], round = estimateCost(6000, 4000, m);
    return { tokens, cost: `Estimated cost: ${money(all.some((c) => c === null) ? null : all.reduce<number>((a, b) => a + (b ?? 0), 0))}${checks && nFoot.length && round !== null ? `, and up to ${money(nFoot.length * checks * round)} for checking the footprint${nFoot.length === 1 ? '' : 's'}` : ''}.` };
  })();
  const openState = open !== null ? reads.get(open) : undefined;
  const symState = open !== null ? pinReads.get(open) : undefined;
  shown.current = { k: open, view, ready: (view === 'footprint' ? openState : symState)?.state === 'ready' };
  const symChecks = symDraft && open !== null && v ? symbolChecks(symDraft, v.variants[open]!, fpPads) : [];
  /** What the designer asks of the footprint or the symbol: goes to the model with the drawings or the pin table (and again with Read Again). */
  const askOf = (of: View) => (of === 'symbol'
    ? [pinAsk, setPinAsk, 'Optional: inputs on the left, VCC on top, pins 100 mil long', 'In your own words, what the symbol should be: which side pins are on and in what order, their names, groups and types, how long they are, the size of the body, how many parts and what goes in each. A large package is put in several parts without being asked. They go with the first reading: nothing has to be made twice']
    : [fpAsk, setFpAsk, 'Optional: rounded pads, the density level Most, nine thermal vias of 0.3 mm', 'In your own words, what the footprint should be: the datasheet\'s pads or IPC\'s, the density level, the pads\' shape, sizes and names, pads to add or leave out, its name. They go with the first reading: nothing has to be made twice'] as const) as readonly [string, (t: string) => void, string, string];
  /** How a job went: its steps, under way, failed or done. */
  const progress = (st: ReadState<unknown> | undefined) => (<>
    {st?.state === 'queued' && <p class="ai-busy">Waiting its turn: footprints are made one after another, and so are symbols.</p>}
    {st?.state === 'reading' && <div class="ai-busy"><Steps done={st.done} /><p>{st.step} <span class="muted">{took(Date.now() - st.since)}</span></p></div>}
    {st?.state === 'error' && <><Steps done={st.done} /><p class="ai-error">{st.error}</p></>}
  </>);
  const how = (st: { done: Done[] }) => (st.done.length > 0
    ? <details class="ai-how small"><summary>How it went: {st.done.length} step{st.done.length === 1 ? '' : 's'}, {took(st.done.reduce((t, d) => t + d.ms, 0))}</summary><Steps done={st.done} /></details> : null);

  return (
    <Dialog title="Component Builder" width={1180} height={760} onClose={closeDialog} class="ai-builder"
      footer={<>
        {result && <span class="small muted">{usage(result)} Check against the datasheet.</span>}
        <span class="spacer" />
        {v && <button class="btn default" disabled={!nFoot.length && !nSym.length} onClick={() => void createTicked()} title={nFoot.length || nSym.length ? `Makes ${making}` : 'Tick what to make in the Footprint and Symbol columns'}>Create Selected{nFoot.length + nSym.length ? ` (${nFoot.length + nSym.length})` : ''}</button>}
        <button class="btn" onClick={closeDialog}>Close</button>
      </>}>
      <div class="ai-builder-body">
        <div class="ai-builder-main">
          <div class="ai-top">
            <button class="btn" disabled={working} onClick={() => fileRef.current?.click()}>Datasheet (PDF)…</button>
            <input ref={fileRef} type="file" accept=".pdf,application/pdf" style={{ display: 'none' }} onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void open1(f); (e.target as HTMLInputElement).value = ''; }} />
            <span class="ai-file">{sheet ? `${sheet.name} — ${sheet.pageCount} page${sheet.pageCount === 1 ? '' : 's'}${sheet.title ? ` — ${sheet.title}` : ''}` : <span class="muted">or drop a PDF here</span>}</span>
            <label for="ai-part">Part number</label>
            {/* The part number, and (R21) the way from it to its datasheet: one cell, so the rows keep their two columns */}
            <span class="ai-part">
              <input id="ai-part" type="text" placeholder="the one you'll use (optional)" value={partNumber} onInput={(e) => setPartNumber((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && canFind) void findIt(); }} />
              {featureOn('partsLibrary') && <button type="button" class="ex-icon-btn" aria-label="Find Its Datasheet" disabled={!canFind} onClick={() => void findIt()} title={findHint}><Icon name="partsSearch" /></button>}
            </span>
            {picker}
            <label for="ai-ask-footprint">Instructions</label>
            <div class="ai-asks">{(['footprint', 'symbol'] as const).map((of) => { const [value, put, hint, tip] = askOf(of); return (
              <label key={of} title={tip}><span class="small">For the {of}</span><textarea id={`ai-ask-${of}`} rows={2} aria-label={`What you want of the ${of}`} value={value} maxLength={MAX_ASK} placeholder={hint} disabled={working} onInput={(e) => put((e.target as HTMLTextAreaElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>); })}</div>
          </div>
          <div class="ai-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) void open1(f); }}>
            {featureOn('partsLibrary') && !sheet && !busy && partNumber.trim() && (
              <div class="ai-find">
                <Icon name="partsSearch" size={24} />
                <p>Find the datasheet of <b>{partNumber.trim()}</b> on the web</p>
                <p class="small muted">{canSearch() ? 'The part number goes to the AI service, which looks for the maker\'s datasheet; the PDF is then fetched through the Konium service.' : findHint}</p>
                <button type="button" class="btn default" disabled={!canFind} onClick={() => void findIt()}>Find Its Datasheet</button>
                <p class="small muted">or drop its PDF here</p>
              </div>
            )}
            {input && !result && (
              <div class="ai-send">
                <p>Sends the text of {input.pages.length === sheet!.pageCount ? `all ${sheet!.pageCount} pages` : `${input.pages.length} of ${sheet!.pageCount} pages (those about ordering, packages and pins)`}{surveyPics.length ? `, and pictures of page${surveyPics.length === 1 ? '' : 's'} ${surveyPics.join(', ')} (drawings with little text)` : ''} — about {surveyTokens.toLocaleString(locale())} tokens — to {destination()}{modelInfo() ? `, model ${modelInfo()!.name}` : modelFor(mode) ? `, model ${shownId(modelFor(mode))}` : ''}.</p>
                <p class="small muted">{cost(surveyTokens, SURVEY.maxTokens)}</p>
                <button class="btn default" disabled={!!busy} onClick={() => void survey()}>Read the Datasheet</button>
              </div>
            )}
            {busy && <p class="ai-busy">{busy} <span class="muted">{took(Date.now() - busyAt.current)}</span></p>}
            {error && <p class="ai-error">{error}</p>}
            {v && (
              <>
                <p><b>{v.maker} {v.device}</b>{v.description ? ` — ${v.description}` : ''}{result?.cached && <> · <a href="#" onClick={(e) => { e.preventDefault(); void survey(true); }}>Read it again with AI</a></>}</p>
                <table class="ai-variants">
                  <thead><tr><th>Part numbers</th><th>Package</th><th>Pins</th><th>Leads</th><th>Body (mm)</th><th>Pitch</th><th>Pinout</th><th>Drawing</th><th>Land pattern</th><th>Pin table</th><th>{all('footprint')}</th><th>{all('symbol')}</th></tr></thead>
                  <tbody>{v.variants.map((x: Variant, k) => (
                    <tr key={k} class={open === k ? 'on' : ''}>
                      <td title={x.partNumbers.join(', ')}>{(whole.has(k) ? x.partNumbers : x.partNumbers.slice(0, FEW)).join(', ') || <span class="muted">—</span>}{x.partNumbers.length > FEW && <> <button type="button" class="linkish" onClick={() => setWhole((m) => { const n = new Set(m); if (n.has(k)) n.delete(k); else n.add(k); return n; })}>{whole.has(k) ? 'fewer' : `and ${x.partNumbers.length - FEW} more`}</button></>}</td>
                      <td>{x.package}{x.thermalPad ? ' (thermal pad)' : ''}</td>
                      <td>{x.pins || '?'}</td>
                      <td>{x.leadForm}</td>
                      <td><span class="ai-size">{x.body.length ?? '?'} × {x.body.width ?? '?'}</span> <span class="ai-size">× {x.body.height ?? '?'}</span></td>
                      <td>{x.pitch ?? '—'}</td>
                      <td>{x.pinout}</td>
                      <td>{pageLinks(x.drawingPages)}</td>
                      <td>{pageLinks(x.landPatternPages)}</td>
                      <td>{pageLinks(x.pinTablePages)}</td>
                      <td class="ai-make">{status(k, 'footprint')}</td>
                      <td class="ai-make">{status(k, 'symbol')}</td>
                    </tr>))}
                  </tbody>
                </table>
                {making
                  ? <div class="ai-send ai-sum">
                    <p>Create Selected makes {making}: about {sum.tokens.toLocaleString(locale())} tokens to {destination()}, with your instructions.</p>
                    {!canSee && nFoot.length > 0 && <p class="small ai-error">No model for reading drawings is chosen (Preferences › System › AI): only the pages' text goes.</p>}
                    <p class="small muted">{sum.cost}</p>
                  </div>
                  : <p class="small muted">Tick what to make in the Footprint and Symbol columns; click a page number to see the page. Each is yours to check and change before it goes into a library. A footprint comes with its 3D body.</p>}
                {(!drawingsOk || !pinsOk) && <p class="small ai-error">{NOT_YET}.</p>}
              </>
            )}
            {v && open !== null && v.variants[open] && (
              <div class="ai-package">
                <div class="ai-head">
                  <h4>{v.variants[open]!.package}{v.variants[open]!.partNumbers.length ? ` — ${v.variants[open]!.partNumbers.slice(0, 3).join(', ')}` : ''}</h4>
                  <div class="out-tabs" role="tablist">
                    <button role="tab" aria-selected={view === 'footprint'} class={view === 'footprint' ? 'on' : ''} onClick={() => setView('footprint')}>Footprint</button>
                    <button role="tab" aria-selected={view === 'symbol'} class={view === 'symbol' ? 'on' : ''} onClick={() => setView('symbol')}>Symbol</button>
                  </div>
                </div>
                {featureOn('partsLibrary') && (
                  <div class="ai-keep">
                    <Icon name="part" />
                    <span class="small">{kept.has(open) ? <>Kept on your shelf as <b>{kept.get(open)}</b> (Tools › Parts).</>
                      : !partNo(open) ? 'A part needs its exact part number: type it above.'
                      : made?.built && symDraft ? <>As <b>{partNo(open)}</b>: its symbol and its footprint with the datasheet's pages, on your shelf (Tools › Parts).</>
                      : <>A part is this variant's footprint and its symbol together: with {made?.built ? 'its symbol' : symDraft ? 'its footprint' : 'both'} made too, it is kept as <b>{partNo(open)}</b>.</>}</span>
                    <button type="button" class={`btn${made?.built && symDraft && partNo(open) && !kept.has(open) ? ' default' : ''}`} disabled={!made?.built || !symDraft || !partNo(open)} onClick={keepAsPart}>Keep as a Part</button>
                  </div>
                )}
                {view === 'footprint' && <>
                {!openState && <p class="small muted">Its footprint isn't made yet: tick it in the table and click Create Selected.</p>}
                {progress(openState)}
                {openState?.state === 'error' && retry(() => anew(readDrawing(open, true)), 'Another model may do better: choose it above.')}
                {openState?.state === 'ready' && draft && (
                  <>
                    <AskedList asked={draft.original.asked} sent={asked.current.package.get(open) ?? ''} now={fpAsk} />
                    {retry(() => anew(readDrawing(open, true)), <span class="muted">{usage(openState.result)} Pages read: {pageLinks(draft.read.pages)}.</span>)}
                    {how(openState)}
                    <PackageReview draft={draft} onChange={(d) => put(open, d)} prims={prims} checks={[...reviewChecks(draft), ...(made?.built?.checks ?? [])]} error={made?.error} name={made?.built?.fp.name ?? ''} />
                    <div class="ai-row ai-add">
                      {made?.built?.checks.some((c) => c.level === 'error') && <span class="small ai-error">Look at the checks first.</span>}
                      <label>Into <select aria-label="Library" value={libs.some((d) => d.id === target) ? target : 'new'} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
                        {libs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                        <option value="new">New PCB library</option>
                      </select></label>
                      <button class="btn default" disabled={!made?.built || !(draft.name ?? made.built.fp.name).trim()} onClick={addToLibrary}>Add to Library</button>
                    </div>
                  </>
                )}
                </>}
                {view === 'symbol' && <>
                {!symState && <p class="small muted">Its symbol isn't made yet: tick it in the table and click Create Selected.</p>}
                {progress(symState)}
                {symState?.state === 'error' && retry(() => anew(readPins(open, true)), 'Another model may do better: choose it above.')}
                {symState?.state === 'ready' && symDraft && (
                  <>
                    <AskedList asked={symDraft.read.asked} sent={asked.current.pins.get(open) ?? ''} now={pinAsk} />
                    {retry(() => anew(readPins(open, true)), <span class="muted">{usage(symState.result)} Pages read: {pageLinks(symDraft.read.pages)}.</span>)}
                    {how(symState)}
                    <SymbolReview draft={symDraft} onChange={(d) => putSym(open, d)} checks={symChecks} />
                    <div class="ai-row ai-add">
                      {symChecks.some((c) => c.level === 'error') && <span class="small ai-error">Look at the checks first.</span>}
                      <label>Into <select aria-label="Schematic library" value={schLibs.some((d) => d.id === schTarget) ? schTarget : 'new'} onChange={(e) => setSchTarget((e.target as HTMLSelectElement).value)}>
                        {schLibs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                        <option value="new">New schematic library</option>
                      </select></label>
                      <button class="btn default" disabled={!symDraft.name.trim() || !symDraft.read.pins.length} onClick={addSymbol}>Add to Library</button>
                    </div>
                  </>
                )}
                </>}
              </div>
            )}
          </div>
        </div>
        {preview && <div class="ai-preview"><div class="small muted">Page {preview.page}</div><img src={preview.url} alt={`Datasheet page ${preview.page}`} /></div>}
      </div>
    </Dialog>
  );
}
