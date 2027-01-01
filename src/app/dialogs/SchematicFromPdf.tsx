import { useEffect, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { remindToCheck } from './CheckResult';
import { count } from '../../core/words';
import { notify } from '../state';
import { openPdf, redraw, type Redrawing } from '../schematicPdf';
import { hasFolderAccess, pickFileHandle, requestProjectFolder, type PickedFile } from '../../platform/fs';
import type { Opened, PageKind } from '../../schread';

const KINDS: Record<PageKind['kind'], string> = { schematic: 'Schematic', drawing: 'Drawing', picture: 'Scan or picture', outlined: 'Letters as lines', text: 'Text' };
/** What the file selector offers. */
const TYPES = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'];
let lastOut: FileSystemDirectoryHandle | null = null;
/** The pages ticked at first: the schematics; where there is none, the pictures, which may well be some. */
const ticked = (kinds: PageKind[]) => { const s = kinds.filter((k) => k.kind === 'schematic'); return (s.length ? s : kinds.filter((k) => k.kind === 'picture' || k.kind === 'outlined')).map((k) => k.page); };

/** A page, small. */
function Thumb({ pdf, page }: { pdf: Opened; page: number }) {
  const at = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true; const c = at.current!, box = c.parentElement!;
    const seen = new IntersectionObserver((l) => { if (!l.some((x) => x.isIntersecting)) return; seen.disconnect(); void (async () => {
      const ink = pdf.inks.get(page)!.ink, k = Math.min(box.clientWidth / ink.width, box.clientHeight / ink.height) * (window.devicePixelRatio || 1); if (!live || !(k > 0)) return;
      const own = document.createElement('canvas'); own.width = Math.max(1, Math.round(ink.width * k)); own.height = Math.max(1, Math.round(ink.height * k)); await pdf.pdf.draw(page, own, k).catch(() => undefined);
      if (live) { c.width = own.width; c.height = own.height; c.getContext('2d')!.drawImage(own, 0, 0); }
    })(); });
    seen.observe(box); return () => { live = false; seen.disconnect(); };
  }, [pdf, page]);
  return <canvas ref={at} aria-hidden="true" />;
}

/**
 * File › PDF to Schematic: a schematic that somebody published, redrawn as a project. The PDF or the picture, its pages (the schematics among them
 * ticked), how the nets of several sheets join, where the project goes, then Redraw.
 */
export function SchematicFromPdfDialog({ file }: { file?: PickedFile }) {
  const [given, setGiven] = useState<PickedFile | null>(file ?? null), [pdf, setPdf] = useState<Opened | null>(null), [on, setOn] = useState<Set<number>>(new Set());
  const [names, setNames] = useState<'auto' | 'project' | 'sheet'>('auto'), [out, setOut] = useState<FileSystemDirectoryHandle | null>(lastOut);
  const [busy, setBusy] = useState<string | null>(null), [wrong, setWrong] = useState(''); const work = useRef<Redrawing | null>(null), now = useRef<Opened | null>(null);
  useEffect(() => () => { now.current?.pdf.close(); }, []);
  useEffect(() => {
    if (!given) return; let live = true; setPdf(null); setWrong(''); setBusy(`Opening ${given.name}...`);
    openPdf(given.bytes, given.name, (n, of) => { if (live) setBusy(`Looking at page ${n} of ${of}...`); }).then((o) => {
      if (!live) { o.pdf.close(); return; } now.current?.pdf.close(); now.current = o; setPdf(o); setOn(new Set(ticked(o.kinds))); setBusy(null);
    }, (e: Error) => { if (live) { setWrong(e.message); setBusy(null); } });
    return () => { live = false; };
  }, [given]);
  const choose = async () => { try { const f = await pickFileHandle(TYPES, 'PDF or picture', 'konium-schematic-pdf'); if (f) setGiven(f); } catch (e) { notify(`Couldn't read the file: ${(e as Error).message}`, 'error'); } };
  const browse = async () => { try { const d = await requestProjectFolder(out ?? undefined); if (d) { setOut(d); lastOut = d; } } catch (e) { notify(`Couldn't open the folder selector: ${(e as Error).message}`, 'error'); } };
  const pages = [...on].sort((a, b) => a - b), ready = !!pdf && pages.length > 0 && !busy;
  const run = async () => {
    if (!ready || !pdf || !given) return; setBusy('Reading...'); setWrong('');
    try {
      work.current = redraw(pdf, given.bytes, pages, { global: names === 'auto' ? undefined : names === 'project', outDir: out, progress: setBusy }); const r = await work.current.result; closeDialog();
      notify(`${count(r.sheets.length, 'sheet')} redrawn with ${count(r.parts, 'part')}${r.doubts.length ? `; ${count(r.doubts.length, 'thing')} to look at: see Messages` : ''}${r.empty.length ? `. Nothing of a schematic was found on page ${r.empty.join(', ')}, so no sheet was made of ${r.empty.length > 1 ? 'them' : 'it'}` : ''}`, 'ok', r.empty.length ? 12000 : undefined); remindToCheck('schematic');
    } catch (e) { setBusy(null); if ((e as Error).message !== 'Stopped') setWrong((e as Error).message); } finally { work.current = null; }
  };
  const cancel = () => { if (work.current) work.current.stop(); else closeDialog(); };
  const toggle = (n: number) => { const s = new Set(on); if (s.has(n)) s.delete(n); else s.add(n); setOn(s); };
  const none = pdf && !ticked(pdf.kinds).length, scans = !!pdf && pdf.kinds.some((k) => (k.kind === 'picture' || k.kind === 'outlined') && on.has(k.page));
  return (
    <Dialog title="PDF to Schematic" width={820} height={680} onClose={cancel} onAccept={() => { void run(); return false; }} class="schpdf"
      footer={<><span class="muted small" role="status">{busy ?? (pdf ? `${pages.length} of ${count(pdf.kinds.length, 'page')} to redraw` : '')}</span><span class="spacer" />
        <button class="btn default" disabled={!ready} onClick={() => void run()}>Redraw</button><button class="btn" onClick={cancel}>{work.current ? 'Stop' : 'Cancel'}</button></>}>
      <fieldset><legend>Published Schematic</legend>
        <div class="iw-out">
          <input readOnly value={given?.name ?? ''} placeholder="A PDF, a scan or a picture of a page" aria-label="File" />
          <button class="btn" disabled={!!busy} onClick={() => void choose()}>Choose File...</button>
        </div>
        {wrong ? <p class="error-text small">{wrong}</p> : <p class="muted small">Every page becomes a sheet: the parts, wires and names where the page has them, in the colours and font of any other sheet here, with a library of the symbols as they are drawn. It is done on this computer; nothing is sent.</p>}
      </fieldset>
      <fieldset class="schpdf-pages"><legend>Pages</legend>
        {none && <p class="error-text small">No page of it looks like a schematic. Tick a page to try it all the same.</p>}
        {scans && <p class="muted small">A page that is a picture, or whose letters are drawn as lines, is followed line by line and its words are read letter by letter, here too. That takes longer, and a poor picture leaves more to correct: the words that were hard to read are listed in Messages.</p>}
        <div class={`schpdf-grid${pdf?.kinds.length === 1 ? ' one' : ''}`} role="list" aria-label="Pages">
          {pdf ? pdf.kinds.map((k) => (
            <label key={k.page} class={`schpdf-page${on.has(k.page) ? ' on' : ''}`} title={k.title || undefined}>
              <span class="schpdf-thumb"><Thumb pdf={pdf} page={k.page} /></span>
              <span class="schpdf-name"><input type="checkbox" checked={on.has(k.page)} disabled={!!busy} onChange={() => toggle(k.page)} aria-label={`Page ${k.page}`} /><b>{k.page}</b><span class="schpdf-title">{k.title.replace(/\.[^.]+$/, '') || KINDS[k.kind]}</span></span>
            </label>
          )) : <p class="muted small iw-empty">{busy ?? 'Choose a file, or drop one on the window.'}</p>}
        </div>
      </fieldset>
      <fieldset><legend>Project</legend>
        <div class="schpdf-set">
          <label for="schpdf-names">Names of nets</label>
          <select id="schpdf-names" value={names} disabled={!!busy} onChange={(e) => setNames((e.target as HTMLSelectElement).value as typeof names)}>
            <option value="auto">Join as the drawing has it</option><option value="project">Join over all sheets</option><option value="sheet">Join on their own sheet only</option>
          </select>
          <label for="schpdf-out">Output folder</label>
          <div class="iw-out">
            <input id="schpdf-out" readOnly value={out?.name ?? ''} placeholder={hasFolderAccess() ? 'None: kept in Konium Designer until you save' : 'Kept in Konium Designer until you save'} />
            <button class="btn" disabled={!hasFolderAccess() || !!busy} onClick={() => void browse()}>Browse...</button>
            {out && <button class="btn" disabled={!!busy} onClick={() => { setOut(null); lastOut = null; }}>None</button>}
          </div>
        </div>
      </fieldset>
    </Dialog>
  );
}
