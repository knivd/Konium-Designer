/**
 * Tools › Panelise Board (Konium's own): copies of the board in rows and columns as one board to
 * be made, held by tabs with mouse bites or parted by V-cuts, with rails, fiducials and tooling
 * holes (model/panel.ts). The picture shows the panel as it will be made; Make The Panel opens it
 * as a new board, <board>-Panel.PcbDoc, and leaves the board as it is.
 */
import { useMemo, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { Check, LenInput, Row } from './pcbFields';
import { docs, notify, projects, replaceMessages } from '../state';
import { addNewDocument } from '../actions';
import { showPanel } from '../dock/store';
import { settings, updateSettings } from '../../core/settings';
import { toMm } from '../../core/units';
import { readPcbDoc, writePcbDoc } from '../../formats/altium/pcbdoc';
import { PANEL_HOUSES, buildPanel, onCell, panelName, panelPlan, panelSetup, panelSummary, type PanelPlan, type PanelSetup } from '../../model/panel';
import type { PcbEditor } from '../../editors/pcb/PcbEditor';

/**
 * The panel as it will be made: its shape with the slots through it, the boards, and what is added.
 * Drawn in millimetres from the panel's corner: a browser holds an SVG length to about 33 million,
 * which a board's own units pass.
 */
function PanelPicture({ plan, bite, fiducial, tool }: { plan: PanelPlan; bite: number; fiducial: number; tool: number }) {
  const b = plan.box, w = toMm(b.maxX - b.minX), h = toMm(b.maxY - b.minY), m = Math.max(w, h) * 0.04, thin = Math.max(w, h) / 400;
  const X = (x: number) => +toMm(x - b.minX).toFixed(3), Y = (y: number) => +toMm(b.maxY - y).toFixed(3);
  // (an arrow on each board, where some lie the other way round)
  const B = plan.board, cx = (B.minX + B.maxX) / 2, cy = (B.minY + B.maxY) / 2, q = Math.min(B.maxX - B.minX, B.maxY - B.minY) * 0.16;
  const up = [[0, 1.3], [-0.9, -0.1], [-0.3, -0.1], [-0.3, -1.3], [0.3, -1.3], [0.3, -0.1], [0.9, -0.1]].map(([x, y]) => ({ x: cx + x! * q, y: cy + y! * q }));
  const path = (pts: { x: number; y: number }[]): string => `M${pts.map((p) => `${X(p.x)},${Y(p.y)}`).join('L')}Z`;
  return (
    <svg class="pn-picture" role="img" aria-label="The panel as it will be made" viewBox={`${-m} ${-m} ${w + 2 * m} ${h + 2 * m}`} preserveAspectRatio="xMidYMid meet">
      <path class="pn-panel" d={[plan.outline, ...plan.cutouts].map(path).join('')} fill-rule="evenodd" stroke-width={thin} />
      {plan.cells.map((o, i) => <path key={i} class="pn-board" d={path(plan.shape.map((p) => onCell(plan.board, o, p)))} stroke-width={thin} />)}
      {plan.cells.some((o) => o.turned) && plan.cells.map((o, i) => <path key={`u${i}`} class="pn-up" d={path(up.map((p) => onCell(plan.board, o, p)))} />)}
      {plan.bites.map((p, i) => <circle key={`b${i}`} class="pn-hole" cx={X(p.x)} cy={Y(p.y)} r={toMm(bite) / 2} />)}
      {plan.tooling.map((p, i) => <circle key={`t${i}`} class="pn-hole" cx={X(p.x)} cy={Y(p.y)} r={toMm(tool) / 2} />)}
      {plan.fiducials.map((p, i) => <circle key={`f${i}`} class="pn-fiducial" cx={X(p.x)} cy={Y(p.y)} r={toMm(fiducial) / 2} stroke-width={thin} />)}
      {plan.vcuts.map(([p, q], i) => <line key={`v${i}`} class="pn-vcut" x1={X(p.x)} y1={Y(p.y)} x2={X(q.x)} y2={Y(q.y)} stroke-width={thin * 1.5} stroke-dasharray={`${thin * 8} ${thin * 5}`} />)}
    </svg>
  );
}

const kept = (): PanelSetup => {
  try { const v = JSON.parse(settings.pcbPanelSetup || 'null') as Partial<PanelSetup> | null; if (v && typeof v === 'object') return panelSetup(String(v.house ?? 'generic'), v); } catch { /* not a setup: the first house's */ }
  return panelSetup(PANEL_HOUSES[0]!.id);
};

export function PaneliseDialog({ ed }: { ed: PcbEditor }) {
  const [s, setS] = useState<PanelSetup>(kept);
  const set = (over: Partial<PanelSetup>) => setS((was) => ({ ...was, ...over }));
  const plan = useMemo(() => panelPlan(ed.doc, s), [ed.doc, s]);
  const tabs = s.join === 'tabs', ok = plan.outline.length > 0;
  const count = (label: string, value: number, onChange: (n: number) => void) => (
    <Row label={label}><input type="number" class="pd-val" aria-label={label} min={1} max={50} step={1} value={value}
      onKeyDown={(e) => e.stopPropagation()} onChange={(e) => { const v = Math.floor(Number((e.target as HTMLInputElement).value)); if (Number.isFinite(v)) onChange(Math.max(1, Math.min(50, v))); }} /></Row>
  );
  const make = () => {
    updateSettings({ pcbPanelSetup: JSON.stringify(s) });
    // The board is left as it is: the panel is made in a copy of it, read anew from what would be saved
    // (a panel made before keeps its name: this one takes the next)
    const taken = new Set([...docs.value.map((d) => d.name.toLowerCase()), ...projects.value.flatMap((x) => [...x.files.keys()])]);
    let name = panelName(ed.doc.name);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = panelName(ed.doc.name).replace(/\.PcbDoc$/, `${n}.PcbDoc`);
    const od = docs.value.find((d) => d.editor === ed);
    const project = od?.projectId ? projects.value.find((p) => p.id === od.projectId) ?? null : null;
    try {
      const copy = readPcbDoc(writePcbDoc(ed.doc), name);
      const made = buildPanel(copy, s);
      const opened = addNewDocument(name, writePcbDoc(copy), project);
      if (!opened) { notify(`${name} could not be opened`, 'error'); return; }
      replaceMessages('Panelise Board', made.notes.map((message, i) => ({ doc: name, level: i === 0 ? 'info' as const : 'warn' as const, message })));
      if (made.notes.length > 1) showPanel('messages');
      notify(`${name}: ${made.notes[0] ?? 'made'}`);
      closeDialog();
    } catch (e) {
      notify(`The panel could not be made: ${(e as Error).message}`, 'error');
    }
  };

  return (
    <Dialog title="Panelise Board" width={900} onClose={closeDialog} class="panelise"
      footer={<><span class="spacer" /><button class="btn default" disabled={!ok} title="Open the panel as a new board; this board is left as it is" onClick={make}>Make The Panel</button>
        <button class="btn" onClick={closeDialog}>Close</button></>}>
      <div class="pn-cols">
        <div class="pn-fields">
          <fieldset class="pd-group"><legend>Panel</legend>
            <Row label="Board House"><select class="pd-val" aria-label="Board House" value={s.house}
              onChange={(e) => setS(panelSetup((e.target as HTMLSelectElement).value, { columns: s.columns, rows: s.rows, turn: s.turn, join: s.join, railsX: s.railsX ? panelSetup((e.target as HTMLSelectElement).value).railsY : 0 }))}>
              {PANEL_HOUSES.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</select></Row>
            {count('Columns', s.columns, (columns) => set({ columns }))}
            {count('Rows', s.rows, (rows) => set({ rows }))}
            <Row label="Turned By 180°"><select class="pd-val" aria-label="Turned By 180°" title="Boards the other way round: their edges meet alike (a connector over an edge beside another), or a board of an odd shape packs closer" value={s.turn} onChange={(e) => set({ turn: (e.target as HTMLSelectElement).value as PanelSetup['turn'] })}>
              <option value="none">None</option><option value="rows">Every other row</option><option value="columns">Every other column</option><option value="boards">Every other board</option></select></Row>
            <Row label="Boards Held By"><select class="pd-val" aria-label="Boards Held By" value={s.join} onChange={(e) => set({ join: (e.target as HTMLSelectElement).value as PanelSetup['join'] })}>
              <option value="tabs">Tabs with mouse bites</option><option value="vcut">V-cuts</option></select></Row>
            <Row label="Space Between Boards, Across"><LenInput ed={ed} label="Space Between Boards, Across" value={tabs ? s.gapX : 0} min={0} disabled={!tabs} onChange={(gapX) => set({ gapX })} /></Row>
            <Row label="Space Between Boards, Up"><LenInput ed={ed} label="Space Between Boards, Up" value={tabs ? s.gapY : 0} min={0} disabled={!tabs} onChange={(gapY) => set({ gapY })} /></Row>
          </fieldset>
          <fieldset class="pd-group"><legend>Rails</legend>
            <Row label="Top And Bottom"><LenInput ed={ed} label="Rails Top And Bottom" value={s.railsY} min={0} onChange={(railsY) => set({ railsY })} /></Row>
            <Row label="Left And Right"><LenInput ed={ed} label="Rails Left And Right" value={s.railsX} min={0} onChange={(railsX) => set({ railsX })} /></Row>
            <Check label="Fiducials" checked={s.fiducials} onChange={(fiducials) => set({ fiducials })} title="Three copper dots on the rails for the placement machine to find the panel by" />
            <Check label="Tooling Holes" checked={s.tooling} onChange={(tooling) => set({ tooling })} title="Unplated holes in the rails' corners" />
            <Row label="Tooling Hole"><LenInput ed={ed} label="Tooling Hole" value={s.toolingHole} min={1} disabled={!s.tooling} onChange={(toolingHole) => set({ toolingHole })} /></Row>
          </fieldset>
          <fieldset class="pd-group" disabled={!tabs}><legend>Tabs</legend>
            <Row label="Tab Width"><LenInput ed={ed} label="Tab Width" value={s.tabWidth} min={1} disabled={!tabs} onChange={(tabWidth) => set({ tabWidth })} /></Row>
            <Row label="A Tab At Least Every"><LenInput ed={ed} label="A Tab At Least Every" value={s.tabEvery} min={1} disabled={!tabs} onChange={(tabEvery) => set({ tabEvery })} /></Row>
            <Check label="Mouse Bites" checked={s.bites} disabled={!tabs} onChange={(bites) => set({ bites })} title="A row of unplated holes along the board's edge at each tab, to break the board out by" />
            <Row label="Hole"><LenInput ed={ed} label="Mouse Bite Hole" value={s.biteHole} min={1} disabled={!tabs || !s.bites} onChange={(biteHole) => set({ biteHole })} /></Row>
            <Row label="Hole To Hole"><LenInput ed={ed} label="Mouse Bite Hole To Hole" value={s.bitePitch} min={1} disabled={!tabs || !s.bites} onChange={(bitePitch) => set({ bitePitch })} /></Row>
          </fieldset>
        </div>
        <div class="pn-side">
          {ok ? <PanelPicture plan={plan} bite={s.biteHole} fiducial={s.fiducialOpening} tool={s.toolingHole} /> : <div class="pn-picture" />}
          <p class="pn-said" role="status">{ok ? `${panelSummary(s, plan)}.` : ''}</p>
          {plan.notes.length > 0 && <ul class="pn-notes">{plan.notes.map((n, i) => <li key={i}>{n}.</li>)}</ul>}
          <p class="small muted">The panel opens as a new board, {panelName(ed.doc.name)}, with every copy's copper, parts and silkscreen in it: its Gerber, drill and placement files are made as any board's. The figures a house is given are those it publishes; look at its order page before you send the files.</p>
        </div>
      </div>
    </Dialog>
  );
}
