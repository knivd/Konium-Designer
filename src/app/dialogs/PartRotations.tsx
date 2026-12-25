/**
 * File › Assembly Outputs (and Fabrication Outputs) › Part Rotations: how far each footprint's parts
 * are turned in a board house's placement file, from the zero they were drawn at to the zero the
 * house counts from (model/partRotations.ts). A footprint can be given a turn by hand, kept in the
 * board. The picture shows a footprint as it is drawn and as the house has it at 0 degrees, pin 1
 * marked, to be held against the part's tape drawing or the house's own preview.
 */
import { useMemo, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog } from './index';
import { Row } from './pcbFields';
import { count } from '../../core/words';
import { editBoard } from '../../model/pcbBoard';
import { FAB_HOUSES } from '../../model/fabSets';
import { ROTATIONS_KEY, ZEROS, boardRotations, footprintTurns, houseZero, withRotations, type FootprintTurn, type HouseRotations, type ZeroId } from '../../model/partRotations';
import type { PcbEditor } from '../../editors/pcb/PcbEditor';

/** A footprint's pads at a turn, pin 1 filled: one picture of two. */
function Pads({ t, turn, label }: { t: FootprintTurn; turn: number; label: string }) {
  const r = (turn * Math.PI) / 180, cos = Math.round(Math.cos(r) * 1e6) / 1e6, sin = Math.round(Math.sin(r) * 1e6) / 1e6, swap = Math.abs(sin) > 0.5;
  const pads = t.pads.map((p) => ({ name: p.name, x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos, w: swap ? p.h : p.w, h: swap ? p.w : p.h }));
  const reach = Math.max(1, ...pads.map((p) => Math.max(Math.abs(p.x) + p.w / 2, Math.abs(p.y) + p.h / 2))), k = 46 / reach;
  const n = (v: number) => +v.toFixed(2);
  return (
    <figure class="pr-pads">
      <svg viewBox="-50 -50 100 100" role="img" aria-label={label}>
        <path class="pr-axis" d="M-49,0H49M0,-49V49" />
        {pads.map((p, i) => <rect key={i} class={/^(1|A1|K|C|\+)$/i.test(p.name) ? 'pr-pad first' : 'pr-pad'} x={n((p.x - p.w / 2) * k)} y={n((-p.y - p.h / 2) * k)} width={n(p.w * k)} height={n(p.h * k)} />)}
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export function PartRotationsDialog({ ed, house: given }: { ed: PcbEditor; house?: string }) {
  const [house, setHouse] = useState(given ?? FAB_HOUSES[0]!.id);
  const [all, setAll] = useState<Record<string, HouseRotations>>(() => Object.fromEntries(FAB_HOUSES.map((h) => [h.id, boardRotations(ed.doc, h.id)])));
  const h = all[house]!, label = FAB_HOUSES.find((x) => x.id === house)!.label;
  const set = (v: Partial<HouseRotations>) => setAll({ ...all, [house]: { ...h, ...v } });
  const turns = useMemo(() => footprintTurns(ed.doc, h), [ed.doc, h]);
  const own = useMemo(() => new Map(footprintTurns(ed.doc, { zero: h.zero, turns: {} }).map((t) => [t.footprint, t])), [ed.doc, h.zero]);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = turns.find((t) => t.footprint === picked) ?? turns.find((t) => t.turn !== 0) ?? turns[0];
  const unknown = turns.filter((t) => t.from === 'unknown'), turned = turns.filter((t) => t.turn !== 0).reduce((n, t) => n + t.designators.length, 0);
  const pick = (footprint: string, v: string) => { const next = { ...h.turns }; if (v === '') delete next[footprint]; else next[footprint] = Number(v); set({ turns: next }); setPicked(footprint); };
  const keep = () => {
    const was = ed.doc.board.bag?.get(ROTATIONS_KEY) ?? null;
    // Each house's in turn, into one record
    let value: string | null = was;
    const doc = { ...ed.doc, board: { ...ed.doc.board, bag: ed.doc.board.bag?.clone() } };
    for (const x of FAB_HOUSES) { value = withRotations(doc, x.id, all[x.id]!); if (value === null) doc.board.bag?.delete(ROTATIONS_KEY); else doc.board.bag?.set(ROTATIONS_KEY, value); }
    if (value !== was) ed.undo.transact('Part rotations', (tx) => { tx.add(editBoard(ed.doc, (b) => { if (value === null) b.delete(ROTATIONS_KEY); else b.set(ROTATIONS_KEY, value!); })); });
    closeDialog();
  };
  return (
    <Dialog title="Part Rotations" width={900} onClose={closeDialog} onAccept={() => { keep(); return false; }} class="partrotations"
      footer={<><span class="muted small">{`${count(turned, 'part')} turned in ${label === 'Another house' ? 'the placement file' : `${label}'s placement file`}`}</span><span class="spacer" />
        <button class="btn default" onClick={keep}>OK</button><button class="btn" onClick={closeDialog}>Cancel</button></>}>
      <div class="pr-cols">
        <div class="pr-main">
          <fieldset class="pd-group"><legend>Board House</legend>
            <Row label="Files For"><select class="pd-val" aria-label="Files For" value={house} onChange={(e) => { setHouse((e.target as HTMLSelectElement).value); setPicked(null); }}>
              {FAB_HOUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Row>
            <Row label="A Part Is At 0° When"><select class="pd-val" aria-label="A Part Is At 0° When" value={h.zero} onChange={(e) => set({ zero: (e.target as HTMLSelectElement).value as ZeroId })}>
              {ZEROS.map((z) => <option key={z.id} value={z.id}>{z.label}{z.id === houseZero(house) ? ' (usual)' : ''}</option>)}</select></Row>
            <p class="small muted pr-note">{ZEROS.find((z) => z.id === h.zero)!.note}</p>
          </fieldset>
          <fieldset class="pd-group pr-prints"><legend>Footprints</legend>
            <div class="pr-list">
              <table class="pr-table">
                <thead><tr><th scope="col">Footprint</th><th scope="col">Parts</th><th scope="col">Turned By</th><th scope="col">Why</th></tr></thead>
                <tbody>
                  {turns.map((t) => (
                    <tr key={t.footprint} class={`${shown?.footprint === t.footprint ? 'on' : ''}${t.from === 'unknown' ? ' ask' : ''}`} onClick={() => setPicked(t.footprint)}>
                      <td title={t.footprint}>{t.footprint || '(no name)'}</td>
                      <td title={t.designators.join(', ')}>{t.designators.length > 3 ? `${t.designators.slice(0, 2).join(', ')} and ${t.designators.length - 2} more` : t.designators.join(', ')}</td>
                      <td><select aria-label={`Turn of ${t.footprint}`} value={Object.hasOwn(h.turns, t.footprint) ? String(h.turns[t.footprint]) : ''} onClick={(e) => e.stopPropagation()} onChange={(e) => pick(t.footprint, (e.target as HTMLSelectElement).value)}>
                        <option value="">{own.get(t.footprint)?.from === 'unknown' ? 'Not known: 0°' : `As worked out: ${own.get(t.footprint)?.turn ?? 0}°`}</option>
                        {[...new Set([0, 90, 180, 270, ...(Object.hasOwn(h.turns, t.footprint) ? [h.turns[t.footprint]!] : [])])].map((v) => <option key={v} value={String(v)}>{`By hand: ${v}°`}</option>)}</select></td>
                      <td title={t.why}>{t.why}</td>
                    </tr>))}
                  {!turns.length && <tr><td colSpan={4} class="muted">No parts with pads on the board</td></tr>}
                </tbody>
              </table>
            </div>
          </fieldset>
        </div>
        <fieldset class="pd-group pr-side"><legend title={shown?.footprint}>{shown?.footprint || 'Footprint'}</legend>
          {shown && <>
            <Pads t={shown} turn={0} label="As it is drawn" />
            <Pads t={shown} turn={-shown.turn} label="At 0° in the file" />
          </>}
          <p class="small muted">Turns are anticlockwise, seen from the part's own side. Pin 1 is filled.</p>
        </fieldset>
      </div>
      <p class="small muted pr-foot">{unknown.length ? `${count(unknown.length, 'footprint')} (${count(unknown.reduce((n, t) => n + t.ask.length, 0), 'part')}) left as drawn: ${h.zero === 'tape' ? 'look at them in JLCPCB\'s placement preview and set the turn here where one lies wrong.' : 'set the turn here where the house needs another.'}` : 'Every footprint\'s zero is known.'}</p>
    </Dialog>
  );
}
