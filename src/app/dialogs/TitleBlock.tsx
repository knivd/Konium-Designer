import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog, showDialog } from './index';
import { ColourDialog } from './Pickers';
import { NumberSheetsDialog } from './ProjectDialogs';
import { Tool } from '../panels/kv';
import { notify, projects, type OpenDoc } from '../state';
import { projectSheets } from '../project';
import { pickFile } from '../../platform/fs';
import { css } from '../../render/Scene';
import type { Change } from '../../core/undo';
import { count } from '../../core/words';
import { SHEET_SIZES } from '../../model/schSpecial';
import type { SchDocument } from '../../model/sch';
import { docParam, docParamChange } from '../../model/schParams';
import { templateFileName, templateName, templateOf, templateSheet } from '../../model/schTemplate';
import { CAPS, EM, MIN_CELL, MIN_ROW, TB_FIELDS, TB_LAYOUTS, blockHeight, blockTemplate, drawBlock, fitWidths, innerBox, readBlock, type TbCell, type TitleBlock } from '../../model/titleBlock';
import { newSchDoc } from '../../formats/altium/schdoc';
import { askedNames, blockArea, isReadyFile, keepTemplate, later, onSheets, openTemplate, sheetPicture, templateChanges, windows } from '../templates';

/**
 * Title Block: what a sheet's title block shows, filled in (for this sheet or for every sheet of
 * the project), and the block laid out as a table with its drawing beside it. OK is one undo step
 * on each sheet it changes. TemplateDialog is the same table for a template kept in this browser.
 */

const FONTS = ['Arial', 'Calibri', 'Cambria', 'Courier New', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana'];
const num = (v: string, def: number, lo: number, hi: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v.trim() ? Math.min(hi, Math.max(lo, n)) : def; };
const copy = (b: TitleBlock): TitleBlock => ({ ...b, logo: b.logo ? { ...b.logo } : null, rows: b.rows.map((r) => ({ h: r.h, cells: r.cells.map((c) => ({ ...c })) })) });

/** A number typed: taken when the field is left (or on Enter), so that half a number does not redraw the block. */
function Num({ label, value, min, max, onSet, disabled }: { label: string; value: number; min: number; max: number; onSet: (v: number) => void; disabled?: boolean }) {
  return <input type="number" aria-label={label} value={value} min={min} max={max} disabled={disabled} onChange={(e) => { const t = e.target as HTMLInputElement, v = num(t.value, value, min, max); t.value = String(v); if (v !== value) onSet(v); }} />;
}

/** What a picture's file is, and its shape (null: nothing the browser can show). */
async function shapeOf(bytes: Uint8Array): Promise<number | null> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  try { const i = new Image(); i.src = url; await i.decode(); return i.naturalHeight ? i.naturalWidth / i.naturalHeight : null; } catch { return null; } finally { URL.revokeObjectURL(url); }
}

const SHEET_OF = "=SheetNumber+' of '+SheetTotal";
/** The block's lines, texts and picture; a cell with nothing to show yet says faintly what it is for. */
function Drawn({ b, d, sample }: { b: TitleBlock; d: ReturnType<typeof drawBlock>; sample: (text: string) => string }) {
  const Y = (y: number) => d.box.y0 + d.box.y1 - y;
  const picture = useMemo(() => (b.logo?.bytes ? URL.createObjectURL(new Blob([b.logo.bytes as BlobPart])) : null), [b.logo?.bytes]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  return (
    <g class="tb-drawn">
      {picture && d.picture && <image href={picture} x={d.picture.a.x} y={Y(d.picture.b.y)} width={d.picture.b.x - d.picture.a.x} height={d.picture.b.y - d.picture.a.y} />}
      {d.lines.map(([p, q], i) => <line key={i} x1={p.x} y1={Y(p.y)} x2={q.x} y2={Y(q.y)} stroke={b.line} stroke-width={0.7} />)}
      {d.texts.map((t, i) => { const s = t.label ? t.text : sample(t.text), ghost = !t.label && !s; return <text key={i} class={ghost ? 'tb-ghost' : ''} x={t.at.x} y={Y(t.at.y)} font-size={t.size * EM} font-family={b.font} fill={ghost ? '#8a8f96' : t.label ? b.line : b.ink}>{ghost ? (t.text === SHEET_OF ? '1 of n' : TB_FIELDS.find((f) => f.text === t.text)?.name ?? t.text.slice(1)) : s}</text>; })}
    </g>
  );
}

/** The table and its drawing: a cell chosen in the drawing is edited under it, and the lines between cells and rows can be dragged. */
export function BlockEditor({ doc, value: b, onChange, sample }: { doc: SchDocument; value: TitleBlock; onChange: (b: TitleBlock) => void; sample: (text: string) => string }) {
  const [at, setAt] = useState({ row: 0, cell: 0 });
  const svg = useRef<SVGSVGElement>(null), drag = useRef<{ kind: 'cell' | 'row' | 'logo' | 'left'; row: number; cell: number } | null>(null);
  const d = drawBlock(doc, b), { x0, y0, x1, y1 } = d.box, w = x1 - x0, h = y1 - y0, inner = innerBox(doc), most = inner.x1 - inner.x0;
  const row = Math.min(at.row, b.rows.length - 1), cell = Math.min(at.cell, b.rows[row]!.cells.length - 1), r = b.rows[row]!, c = r.cells[cell]!;
  const edit = (f: (n: TitleBlock) => void) => { const n = copy(b); f(n); onChange(n); };
  const setCell = (p: Partial<TbCell>) => edit((n) => { const q = n.rows[row]!.cells[cell]!; Object.assign(q, p); if (p.size === b.value) delete q.size; });
  // Cells' widths as drawn, so that what is dragged or typed is what is seen
  const side = b.logo ? Math.min(b.logo.w, w - 2 * MIN_CELL) : 0, widths = (n: TitleBlock, i: number) => { const f = fitWidths(n.rows[i]!.cells, w - side); n.rows[i]!.cells.forEach((q, k) => { q.w = f[k]!; }); };
  const kind = TB_FIELDS.some((f) => f.text === c.text) ? c.text : c.text.startsWith('=') ? 'own' : c.text ? 'text' : '';

  const place = (e: PointerEvent) => { const m = svg.current!.getScreenCTM()!.inverse(); return { x: e.clientX * m.a + m.e, y: y0 + y1 - (e.clientY * m.d + m.f) }; };
  const move = (e: PointerEvent) => {
    const g = drag.current; if (!g) return;
    const p = place(e);
    edit((n) => {
      if (g.kind === 'left') { n.w = Math.round(Math.min(most, Math.max(100, x1 - p.x))); n.full = n.w >= most - 2; return; }
      if (g.kind === 'logo') { n.logo!.w = Math.round(Math.min(w - 60, Math.max(20, p.x - x0))); return; }
      if (g.kind === 'row') { const top = y1 - n.rows.slice(0, g.row).reduce((s, q) => s + q.h, 0); n.rows[g.row]!.h = Math.round(Math.min(120, Math.max(MIN_ROW, top - p.y))); return; }
      widths(n, g.row);
      const l = n.rows[g.row]!.cells, from = d.cells.find((q) => q.row === g.row && q.cell === g.cell)!, both = l[g.cell]!.w + l[g.cell + 1]!.w;
      l[g.cell]!.w = Math.round(Math.min(both - MIN_CELL, Math.max(MIN_CELL, p.x - from.x0))); l[g.cell + 1]!.w = both - l[g.cell]!.w;
    });
  };
  const grab = (e: PointerEvent, g: NonNullable<typeof drag.current>) => { e.preventDefault(); e.stopPropagation(); drag.current = g; (e.currentTarget as Element).setPointerCapture(e.pointerId); };
  const grip = (g: NonNullable<typeof drag.current>, x: number, y: number, gw: number, gh: number, up: boolean) => (
    <rect key={`${g.kind}${g.row}.${g.cell}`} class={up ? 'tb-grip-x' : 'tb-grip-y'} x={x} y={y0 + y1 - y - gh} width={gw} height={gh} onPointerDown={(e) => grab(e as unknown as PointerEvent, g)} onPointerMove={(e) => move(e as unknown as PointerEvent)} onPointerUp={() => { drag.current = null; }} />);
  const Y = (y: number) => y0 + y1 - y, tops = b.rows.map((_, i) => y1 - b.rows.slice(0, i + 1).reduce((s, q) => s + q.h, 0));
  const keys = (e: KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }, s = step[e.key];
    if (!s) return;
    e.preventDefault();
    const nr = Math.min(b.rows.length - 1, Math.max(0, row + s[0])); setAt({ row: nr, cell: Math.min(b.rows[nr]!.cells.length - 1, Math.max(0, cell + s[1])) });
  };
  const pickPicture = async () => {
    const f = await pickFile('.png,.jpg,.jpeg,.bmp,.gif,.svg'); if (!f) return;
    const aspect = await shapeOf(f.bytes); if (!aspect) { notify(`${f.name} is not a picture this browser can show`, 'error'); return; }
    if (f.bytes.length > 2_000_000) { notify(`${f.name} is ${(f.bytes.length / 1e6).toFixed(1)} MB: every sheet would carry it. Choose one under 2 MB`, 'error'); return; }
    edit((n) => { n.logo = { w: n.logo?.w ?? Math.round(Math.min(w / 3, Math.max(50, (h - 8) * aspect + 8))), name: f.name, aspect, bytes: f.bytes }; });
  };
  const colour = (label: string, key: 'line' | 'ink') => <label>{label}<button type="button" class="dlg-colour" aria-label={label} onClick={() => showDialog(ColourDialog, { value: b[key], onOk: (v: string) => edit((n) => { n[key] = v; }) })}><span class="swatch" style={{ background: b[key] }} /></button></label>;

  return (
    <div class="tb-edit">
      <div class="tb-draw" tabIndex={0} role="group" aria-label="The title block: arrow keys go from cell to cell" onKeyDown={keys}>
        <svg ref={svg} viewBox={`${x0 - 3} ${y0 - 3} ${w + 6} ${h + 6}`} style={{ background: css(doc.sheet.background) }} role="img" aria-label="How the title block will look">
          {d.cells.map((q) => <rect key={`${q.row}.${q.cell}`} class={`tb-cell${q.row === row && q.cell === cell ? ' on' : ''}`} x={q.x0} y={Y(q.y1)} width={q.x1 - q.x0} height={q.y1 - q.y0} onPointerDown={() => setAt({ row: q.row, cell: q.cell })} />)}
          <Drawn b={b} d={d} sample={sample} />
          {b.rows.flatMap((q, i) => q.cells.slice(0, -1).map((_, k) => { const s = d.cells.find((z) => z.row === i && z.cell === k)!; return grip({ kind: 'cell', row: i, cell: k }, s.x1 - 2, s.y0, 4, s.y1 - s.y0, true); }))}
          {tops.map((y, i) => grip({ kind: 'row', row: i, cell: 0 }, x0 + side, y - 1.5, w - side, 3, false))}
          {b.logo && grip({ kind: 'logo', row: 0, cell: 0 }, x0 + side - 2, y0, 4, h, true)}
          {grip({ kind: 'left', row: 0, cell: 0 }, x0 - 3, y0, 4, h, true)}
        </svg>
      </div>
      <div class="tb-cols">
        <fieldset class="tb-cellform"><legend>Row {row + 1}, cell {cell + 1}</legend>
          <div class="tb-tools">
            <Tool icon="tbCellBefore" label="Add a cell before" disabled={(w - side) / (r.cells.length + 1) < MIN_CELL} onClick={() => edit((n) => { widths(n, row); const l = n.rows[row]!.cells, half = Math.max(MIN_CELL, Math.round(l[cell]!.w / 2)); l[cell]!.w = half; l.splice(cell, 0, { label: '', text: '', w: half }); })} />
            <Tool icon="tbCellAfter" label="Add a cell after" disabled={(w - side) / (r.cells.length + 1) < MIN_CELL} onClick={() => { edit((n) => { widths(n, row); const l = n.rows[row]!.cells, half = Math.max(MIN_CELL, Math.round(l[cell]!.w / 2)); l[cell]!.w = half; l.splice(cell + 1, 0, { label: '', text: '', w: half }); }); setAt({ row, cell: cell + 1 }); }} />
            <Tool icon="tbCellLeft" label="Move the cell left" disabled={!cell} onClick={() => { edit((n) => { const l = n.rows[row]!.cells; l.splice(cell - 1, 0, ...l.splice(cell, 1)); }); setAt({ row, cell: cell - 1 }); }} />
            <Tool icon="tbCellRight" label="Move the cell right" disabled={cell >= r.cells.length - 1} onClick={() => { edit((n) => { const l = n.rows[row]!.cells; l.splice(cell + 1, 0, ...l.splice(cell, 1)); }); setAt({ row, cell: cell + 1 }); }} />
            <Tool icon="tbCellOut" label="Take the cell out" disabled={r.cells.length < 2} onClick={() => { edit((n) => { widths(n, row); const l = n.rows[row]!.cells, [gone] = l.splice(cell, 1); l[Math.max(0, cell - 1)]!.w += gone!.w; }); setAt({ row, cell: Math.max(0, cell - 1) }); }} />
            <span class="tb-gap" />
            <Tool icon="tbRowAbove" label="Add a row above" disabled={b.rows.length > 11} onClick={() => edit((n) => { n.rows.splice(row, 0, { h: 22, cells: [{ label: '', text: '', w: 100 }] }); })} />
            <Tool icon="tbRowBelow" label="Add a row below" disabled={b.rows.length > 11} onClick={() => { edit((n) => { n.rows.splice(row + 1, 0, { h: 22, cells: [{ label: '', text: '', w: 100 }] }); }); setAt({ row: row + 1, cell: 0 }); }} />
            <Tool icon="tbRowUp" label="Move the row up" disabled={!row} onClick={() => { edit((n) => { n.rows.splice(row - 1, 0, ...n.rows.splice(row, 1)); }); setAt({ row: row - 1, cell }); }} />
            <Tool icon="tbRowDown" label="Move the row down" disabled={row >= b.rows.length - 1} onClick={() => { edit((n) => { n.rows.splice(row + 1, 0, ...n.rows.splice(row, 1)); }); setAt({ row: row + 1, cell }); }} />
            <Tool icon="tbRowOut" label="Take the row out" disabled={b.rows.length < 2} onClick={() => { edit((n) => { n.rows.splice(row, 1); }); setAt({ row: Math.max(0, row - 1), cell: 0 }); }} />
          </div>
          <div class="tb-form">
            <label>Shows<select value={kind} onChange={(e) => { const v = (e.target as HTMLSelectElement).value, f = TB_FIELDS.find((q) => q.text === v), was = TB_FIELDS.find((q) => q.text === c.text); setCell({ text: v === 'own' ? '=MyParameter' : v === 'text' ? 'Text' : v, ...(f && (!c.label || c.label === was?.label) ? { label: f.label } : {}) }); }}>
              <option value="">Nothing</option>
              <optgroup label="Filled in">{TB_FIELDS.filter((f) => !f.auto).map((f) => <option key={f.text} value={f.text}>{f.name}</option>)}</optgroup>
              <optgroup label="Known by the program">{TB_FIELDS.filter((f) => f.auto).map((f) => <option key={f.text} value={f.text}>{f.name}</option>)}</optgroup>
              <optgroup label="Your own"><option value="own">Another parameter...</option><option value="text">Fixed text...</option></optgroup>
            </select></label>
            <label>Label<input type="text" value={c.label} onInput={(e) => setCell({ label: (e.target as HTMLInputElement).value.replace(/^=+/, '') })} /></label>
            <label>{kind === 'own' ? 'Parameter' : 'Text'}<input type="text" disabled={kind !== 'own' && kind !== 'text'} value={kind === 'own' ? c.text.slice(1) : kind === 'text' ? c.text : ''} onInput={(e) => { const v = (e.target as HTMLInputElement).value; setCell({ text: kind === 'own' ? `=${v.trimStart() || 'MyParameter'}` : v.replace(/^=+/, '') || ' ' }); }} /></label>
            <label>Text size<Num label="Text size" value={c.size ?? b.value} min={4} max={48} onSet={(v) => setCell({ size: v })} /></label>
            <label>Cell width<Num label="Cell width" value={d.cells.find((q) => q.row === row && q.cell === cell)!.x1 - d.cells.find((q) => q.row === row && q.cell === cell)!.x0} min={MIN_CELL} max={w} disabled={r.cells.length < 2} onSet={(v) => edit((n) => { widths(n, row); const l = n.rows[row]!.cells, o = cell + 1 < l.length ? cell + 1 : cell - 1, both = l[cell]!.w + l[o]!.w; l[cell]!.w = Math.min(v, both - MIN_CELL); l[o]!.w = both - l[cell]!.w; })} /></label>
            <label>Row height<Num label="Row height" value={r.h} min={MIN_ROW} max={120} onSet={(v) => edit((n) => { n.rows[row]!.h = v; })} /></label>
          </div>
        </fieldset>
        <fieldset class="tb-blockform"><legend>The whole block</legend>
          <div class="tb-form">
            <label>Start from<select value="" onChange={(e) => { const l = TB_LAYOUTS.find((q) => q.id === (e.target as HTMLSelectElement).value); (e.target as HTMLSelectElement).value = ''; if (l) { onChange({ ...l.make(), logo: b.logo, font: b.font, line: b.line, ink: b.ink }); setAt({ row: 0, cell: 0 }); } }}>
              <option value="">Choose a ready-made one...</option>{TB_LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select></label>
            <label>Width<Num label="Width" value={w} min={100} max={most} disabled={b.full} onSet={(v) => edit((n) => { n.w = v; })} /></label>
            <label class="tb-tick"><span /><span><input type="checkbox" checked={b.full} onChange={(e) => edit((n) => { n.full = (e.target as HTMLInputElement).checked; if (!n.full) n.w = Math.min(n.w, 400); })} />As wide as the sheet</span></label>
            <label>Font<select value={b.font} onChange={(e) => edit((n) => { n.font = (e.target as HTMLSelectElement).value; })}>{[...new Set([b.font, ...FONTS])].map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
            <label>Label size<Num label="Label size" value={b.label} min={4} max={24} onSet={(v) => edit((n) => { n.label = v; })} /></label>
            <label>Text size<Num label="Text size of the block" value={b.value} min={4} max={48} onSet={(v) => edit((n) => { n.value = v; })} /></label>
            {colour('Lines and labels', 'line')}{colour('Text colour', 'ink')}
            <label>Picture<span class="tb-pic"><button type="button" class="btn" onClick={() => void pickPicture()}>{b.logo ? 'Change...' : 'Choose...'}</button><button type="button" class="btn" disabled={!b.logo} onClick={() => edit((n) => { n.logo = null; })}>None</button></span></label>
          </div>
        </fieldset>
      </div>
      <p class="muted small">Choose a cell in the drawing; drag the lines between cells and rows, or the block's left side. Lengths are in units of 10 mil.{r.h < (b.label + (c.size ?? b.value)) * CAPS + 9 && c.label && c.text ? ' This row is low, so its labels stand beside their texts.' : ''}</p>
    </div>
  );
}

/** What a text shows on the sheet, for the drawing in the window ('' when nothing is filled in). */
function sampler(od: OpenDoc | null, doc: SchDocument, typed: Map<string, string>): (t: string) => string {
  const p = od?.projectId ? projects.value.find((x) => x.id === od.projectId) : undefined, now = new Date();
  const known: Record<string, string> = { DOCUMENTNAME: od?.name ?? '', DOCUMENTFULLPATHANDNAME: od?.path ?? od?.name ?? '', PROJECTNAME: p?.name.replace(/\.prjpcb$/i, '') ?? '', CURRENTDATE: now.toLocaleDateString(), CURRENTTIME: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), SHEETSIZE: doc.sheet.width && SHEET_SIZES[doc.sheet.style] ? SHEET_SIZES[doc.sheet.style]! : '' };
  const one = (name: string) => { const k = name.toUpperCase(); return known[k] ?? typed.get(k) ?? (docParam(doc, name)?.value ?? p?.prj.parameters.get(k) ?? '').replace(/^\*$/, ''); };
  return (t) => {
    if (!t.startsWith('=')) return t;
    if (t === SHEET_OF) { const a = one('SheetNumber'), b = one('SheetTotal'); return a || b ? `${a || '?'} of ${b || '?'}` : ''; }
    return one(t.slice(1));
  };
}

const COMPANY = /^(companyname|organization|address[1-4]|drawnby|checkedby|approvedby|engineer|author|revision|sheettotal)$/i;

export function TitleBlockDialog({ od, tab: tab0 }: { od: OpenDoc; tab?: 'values' | 'layout' }) {
  const doc = od.doc as SchDocument, project = od.projectId ? projects.value.find((x) => x.id === od.projectId) ?? null : null;
  const sheets = useMemo(() => (project ? projectSheets(project).filter((s) => project.prj.documents.some((d) => d.split(/[\\/]/).pop()!.toLowerCase() === s.name.toLowerCase())) : []), [project]);
  const many = sheets.length > 1, has = !!templateOf(doc);
  const [found] = useState(() => (has ? readBlock(doc) : null));
  const [b, setB] = useState<TitleBlock | null>(() => (found && !('why' in found) ? found : null));
  const [changed, setChanged] = useState(false);
  const [tab, setTab] = useState<'values' | 'layout'>(tab0 ?? (has ? 'values' : 'layout'));
  // Every sheet, when they are alike now; a sheet that has another block, or none yet, is changed by itself
  const others = sheets.filter((s) => s.name.toLowerCase() !== od.name.toLowerCase()), mine = templateName(doc).toLowerCase();
  const [everywhere, setEverywhere] = useState(() => many && others.every((s) => templateName(s.doc).toLowerCase() === mine));
  // (a sheet without a block is offered the one the others have, with what they share filled in on this one: the company, the revision)
  const [kin] = useState(() => { if (has) return null; for (const s of others) { const q = templateOf(s.doc) ? readBlock(s.doc) : null; if (q && !('why' in q)) return { file: templateName(s.doc), block: q, values: askedNames(s.doc).filter((n) => n.value && COMPANY.test(n.name)) }; } return null; });
  const [asKin, setAsKin] = useState(false);
  // The fields of the block as it now is, and what is typed for them
  const preview = useMemo(() => (b && changed ? blockTemplate(doc, b, 'x') : null), [b, changed]);
  const asked = (preview ? askedNames(preview).map((n) => ({ ...n, value: (docParam(doc, n.name)?.value ?? '').replace(/^\*$/, '') })) : has ? askedNames(doc) : []);
  const [typed, setTyped] = useState(new Map<string, string>());
  const [all, setAll] = useState(new Map<string, boolean>());
  const shared = (n: string) => all.get(n.toUpperCase()) ?? (many && COMPANY.test(n));
  const set = (n: string, v: string) => { const m = new Map(typed); m.set(n.toUpperCase(), v); setTyped(m); };
  const change = (n: TitleBlock) => { setB(n); setChanged(true); };
  const show = sampler(od, doc, typed);
  // A block drawn freely: the corner of the sheet it stands in, as it is now
  const free = useMemo(() => { const at = b ? null : blockArea(doc); return at && sheetPicture(doc, at); }, [b]);

  const ok = () => {
    closeDialog();
    // (a ready-made one laid out anew is no longer that one: it takes the project's name)
    const had = templateName(doc) || (asKin ? kin!.file : ''), file = had && !(changed && isReadyFile(had)) ? had : templateFileName(project ? `${project.name.replace(/\.prjpcb$/i, '')} Title Block` : 'Title Block'), me = od.name.toLowerCase();
    const values = asked.filter((n) => !n.auto && typed.has(n.name.toUpperCase()));
    const n = onSheets(od, many && (values.some((v) => shared(v.name)) || (changed && everywhere)), 'Title block', (d, name): (Change | null)[] => {
      const here = name.toLowerCase() === me, out: (Change | null)[] = [];
      if (b && changed && (here || everywhere)) out.push(...templateChanges(d, blockTemplate(d, b, file), file));
      // (built when applied: the template's own changes move the records on)
      for (const v of values) if ((here || shared(v.name)) && (docParam(d, v.name)?.value ?? '') !== typed.get(v.name.toUpperCase())) out.push(later(() => docParamChange(d, v.name, typed.get(v.name.toUpperCase())!)));
      return out;
    });
    notify(n ? `Title block: ${count(n, 'sheet')} changed` : 'The title block is as it was');
  };
  const drawing = () => {
    const name = templateName(doc) || 'Title Block', out = b && changed ? blockTemplate(doc, b, templateFileName(name)) : templateSheet(doc, templateFileName(name));
    if (!out) return;
    closeDialog(); openTemplate(name, out, true);
  };
  return (
    <Dialog title={`Title Block of ${od.name}`} width={820} onClose={closeDialog} onAccept={() => { ok(); return false; }} class="titleblock"
      footer={<>
        <button class="btn" onClick={() => { closeDialog(); windows.templates(od); }}>Templates...</button>
        <button class="btn" disabled={!has && !b} title="Open the block on a sheet of its own, to draw on it freely" onClick={drawing}>Edit as a Drawing</button>
        <button class="btn" disabled={!b} title="Keep this block in this browser, for other sheets and projects" onClick={() => showDialog(KeepAsDialog, { name: (templateName(doc) || 'Title Block').replace(/\.schdot$/i, ''), doc: () => blockTemplate(doc, b!, 'x') })}>Keep as a Template...</button>
        <span class="spacer" /><button class="btn default" disabled={!has && !b} onClick={ok}>OK</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="dlg-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'values'} onClick={() => setTab('values')}>Fill In</button>
        <button role="tab" aria-selected={tab === 'layout'} onClick={() => setTab('layout')}>Layout</button>
      </div>
      {tab === 'values' ? (asked.length ? (
        <div class="tb-values">
          {b ? <div class="tb-draw"><Preview doc={doc} b={b} sample={show} /></div> : free && <div class="tb-draw"><img src={free} alt="The title block as it is on the sheet" /></div>}
          <div class={`tb-vrow tb-vhead${many ? '' : ' one'}`}><span>What it is</span><span>What it shows</span>{many && <span>Every sheet</span>}</div>
          {asked.map((n) => (
            <div key={n.name} class={`tb-vrow${many ? '' : ' one'}`}>
              <span title={n.name}>{n.label}</span>
              {n.auto ? <span class="tb-auto">{show(`=${n.name}`) || 'nothing yet'}<small>known by the program</small></span>
                : <input type="text" aria-label={n.label} value={typed.get(n.name.toUpperCase()) ?? n.value} placeholder={(project?.prj.parameters.get(n.name.toUpperCase()) ?? '') || undefined} onInput={(e) => set(n.name, (e.target as HTMLInputElement).value)} />}
              {many && <span class="tb-all">{!n.auto && <input type="checkbox" aria-label={`${n.label}: on every sheet of the project`} checked={shared(n.name)} onChange={(e) => { const m = new Map(all); m.set(n.name.toUpperCase(), (e.target as HTMLInputElement).checked); setAll(m); }} />}</span>}
            </div>))}
          <p class="muted small">{many ? `Ticked under Every sheet: what you type goes to all ${sheets.length} sheets of ${project!.name}. ` : ''}These are the document's parameters (Design › Document Options).</p>
          {many && <button class="btn tb-number" onClick={() => { closeDialog(); showDialog(NumberSheetsDialog, { project: project! }); }}>Number the Sheets...</button>}
        </div>
      ) : <div class="tb-none"><p>{has ? 'The template on this sheet shows none of the document\'s parameters.' : doc.sheet.titleBlock ? 'This sheet has the built-in title block, whose cells can\'t be filled in.' : 'This sheet has no title block.'}</p><button class="btn default" onClick={() => setTab('layout')}>Lay One Out</button></div>)
        : b ? (
          <>
            <BlockEditor doc={doc} value={b} onChange={change} sample={show} />
            {many && <label class="do-check tb-every"><input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere((e.target as HTMLInputElement).checked)} />The same layout on all {sheets.length} sheets of {project!.name} (each drawn for its own size)</label>}
          </>
        ) : (
          <div class="tb-none">
            <p>{found && 'why' in found ? `${templateName(doc)}: ${found.why.charAt(0).toLowerCase()}${found.why.slice(1)}. Edit as a Drawing opens it as it is; a layout chosen here takes its place.` : 'Choose a layout to start from. Everything in it can be changed.'}</p>
            <div class="tb-starts">{kin && <button class="tb-start kin" onClick={() => { setAsKin(true); setTyped(new Map([...kin.values.map((n) => [n.name.toUpperCase(), n.value] as const), ...typed])); setAll(new Map([...kin.values.map((n) => [n.name.toUpperCase(), false] as const), ...all])); change(kin.block); }}><Preview doc={doc} b={kin.block} /><span>As on the other sheets ({kin.file.replace(/\.schdot$/i, '')})</span></button>}{TB_LAYOUTS.map((l) => <button key={l.id} class="tb-start" onClick={() => change(l.make())}><Preview doc={doc} b={l.make()} /><span>{l.name}</span></button>)}</div>
          </div>
        )}
    </Dialog>
  );
}

/** A block drawn as it will look: with what its cells show, or what each is for. */
export function Preview({ doc, b, sample = (t) => (t.startsWith('=') ? '' : t) }: { doc: SchDocument; b: TitleBlock; sample?: (text: string) => string }) {
  const d = drawBlock(doc, b), { x0, y0, x1, y1 } = d.box;
  return (
    <svg class="tb-preview" viewBox={`${x0 - 2} ${y0 - 2} ${x1 - x0 + 4} ${y1 - y0 + 4}`} aria-hidden="true">
      <rect x={x0} y={y0} width={x1 - x0} height={blockHeight(b)} fill={css(doc.sheet.background)} />
      <Drawn b={b} d={d} sample={sample} />
    </svg>
  );
}

/** Keep as a Template: a name for it in this browser's list. */
export function KeepAsDialog({ name: name0, doc, onKept }: { name: string; doc: () => SchDocument; onKept?: (file: string) => void }) {
  const [name, setName] = useState(name0);
  const ok = async () => { if (!name.trim()) return; closeDialog(); const file = await keepTemplate(name, doc()); notify(`${file} is kept in this browser (Design › Templates › Templates...)`); onKept?.(file); };
  return (
    <Dialog title="Keep as a Template" width={420} onClose={closeDialog} onAccept={() => { void ok(); return false; }}
      footer={<><span class="spacer" /><button class="btn default" disabled={!name.trim()} onClick={() => void ok()}>Keep</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="fp-form"><label>Name<input type="text" value={name} autoFocus onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label></div>
    </Dialog>
  );
}

/** A template of its own, by its name, its sheet and its table: a new one, or one kept in this browser. */
export function TemplateDialog({ name: name0 = 'My template', from, onKept }: { name?: string; from?: { doc: SchDocument; block: TitleBlock }; onKept: (file: string) => void }) {
  const [name, setName] = useState(name0.replace(/\.schdot$/i, ''));
  const [size, setSize] = useState(from?.doc.sheet.style ?? 0);
  const [upright, setUpright] = useState(!!from && from.doc.sheet.height > from.doc.sheet.width);
  const [b, setB] = useState<TitleBlock>(() => from?.block ?? TB_LAYOUTS[0]!.make());
  const custom = !!from && !!from.doc.records[1]?.bag?.bool('USECUSTOMSHEET');
  const doc = useMemo(() => { if (custom) return from!.doc; const d = newSchDoc('x', size); if (upright) { d.records[1]!.bag!.set('WORKSPACEORIENTATION', '1'); d.sheet = { ...d.sheet, width: d.sheet.height, height: d.sheet.width }; } return d; }, [size, upright, custom]);
  const ok = async () => { if (!name.trim()) return; closeDialog(); onKept(await keepTemplate(name, blockTemplate(doc, b, templateFileName(name)))); };
  return (
    <Dialog title={from ? `Template ${name0}` : 'New Template'} width={820} onClose={closeDialog} onAccept={() => { void ok(); return false; }} class="titleblock"
      footer={<><button class="btn" onClick={() => { closeDialog(); openTemplate(name, blockTemplate(doc, b, templateFileName(name)), true); }}>Edit as a Drawing</button>
        <span class="spacer" /><button class="btn default" disabled={!name.trim()} onClick={() => void ok()}>OK</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="tb-head">
        <label>Name<input type="text" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
        <label>Sheet<select value={custom ? 'custom' : String(size)} disabled={custom} onChange={(e) => setSize(Number((e.target as HTMLSelectElement).value))}>{custom && <option value="custom">Custom</option>}{SHEET_SIZES.map((s, i) => <option key={s} value={String(i)}>{s}</option>)}</select></label>
        <label>Orientation<select value={upright ? '1' : '0'} disabled={custom} onChange={(e) => setUpright((e.target as HTMLSelectElement).value === '1')}><option value="0">Landscape</option><option value="1">Portrait</option></select></label>
      </div>
      <BlockEditor doc={doc} value={b} onChange={setB} sample={(t) => (t.startsWith('=') ? '' : t)} />
    </Dialog>
  );
}
