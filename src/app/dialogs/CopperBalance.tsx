/**
 * Tools › Copper Balance (Konium's own): each copper layer's copper as a share of the board, set
 * beside the layer it faces across the middle of the stack, with a map of where each is bare;
 * Balance brings the layer of a pair that falls short up to its partner by a hatched pour of its
 * own (analysis/copperBalance.ts), and Remove Balancing Copper takes those pours off again.
 */
import { useMemo, useState } from 'preact/hooks';
import { Dialog } from '../Dialog';
import { closeDialog, showDialog } from './index';
import { ReportDialog } from './Hierarchy';
import { LenInput, NetSelect, Row } from './pcbFields';
import { docs, projects, tick } from '../state';
import { settings, updateSettings } from '../../core/settings';
import { formatCoord, mil } from '../../core/units';
import { NO_NET } from '../../model/pcb';
import { balanceCopper, balancePolygons, balanceText, copperBalance, removeBalance, shortLayers, type BalanceOptions, type Balanced } from '../../analysis/copperBalance';
import type { PcbEditor } from '../../editors/pcb/PcbEditor';

/** A tile's shade: from the bare board's green to copper, by the share of copper on it. */
const BARE = [31, 61, 43], COPPER = [208, 122, 48];
const shade = (t: number) => `rgb(${BARE.map((b, k) => Math.round(b + (COPPER[k]! - b) * Math.min(1, Math.max(0, t)))).join(',')})`;

/** A layer's map: its tiles from bare (the board's own colour) to full copper. */
function BareMap({ tiles, cols, rows, label }: { tiles: number[]; cols: number; rows: number; label: string }) {
  const w = 132, cell = w / cols, h = cell * rows;
  return (
    <svg class="cb-map" role="img" aria-label={label} width={w} height={Math.round(h)} viewBox={`0 0 ${w} ${h}`}>
      {tiles.map((t, i) => (t < 0 ? null : <rect key={i} x={(i % cols) * cell} y={Math.floor(i / cols) * cell} width={cell + 0.3} height={cell + 0.3} fill={shade(t)} />))}
    </svg>
  );
}

export function CopperBalanceDialog({ ed }: { ed: PcbEditor }) {
  const u = ed.units();
  const [limit, setLimit] = useState(settings.pcbBalanceLimit);
  const [width, setWidth] = useState(settings.pcbBalanceWidth || mil(8));
  const [clearance, setClearance] = useState(settings.pcbBalanceClearance || mil(20));
  const [edge, setEdge] = useState(settings.pcbBalanceEdge || mil(20));
  const [net, setNet] = useState(NO_NET);
  const [said, setSaid] = useState('');
  const report = useMemo(() => copperBalance(ed.doc), [ed.doc, tick.value]);
  const options = (): BalanceOptions => ({ limit: Math.max(0, limit) / 100, width, clearance, edge, net });
  const keep = () => updateSettings({ pcbBalanceLimit: limit, pcbBalanceWidth: width, pcbBalanceClearance: clearance, pcbBalanceEdge: edge });
  const pct = (v: number) => `${(v * 100).toFixed(1)} %`;
  const short = report ? shortLayers(report, Math.max(0, limit) / 100) : [];
  const there = balancePolygons(ed.doc).length;
  const areaText = (a: number) => (u === 'mil' ? `${(a / 1e8 / 1e6).toFixed(3)} sq in` : `${((a / 1e8) * 0.00064516).toFixed(1)} sq mm`);

  const balance = () => {
    keep();
    let done: Balanced | null = null;
    ed.undo.transact('Balance copper', (tx) => { done = balanceCopper(ed.doc, options(), (c) => tx.add(c)); });
    ed.invalidate(); tick.value++;
    const d = done as Balanced | null;
    if (!d || !d.layers.length) { setSaid(d?.replaced ? 'The layers are within the limit without balancing copper: what was there has been taken off.' : 'Every pair of layers is within the limit: nothing was added.'); return; }
    setSaid(d.layers.map((l) => {
      const how = l.solid ? 'a solid pour' : `a hatch of ${formatCoord(width, u)} tracks every ${formatCoord(l.grid, u)}`;
      const off = l.after - l.target;
      // (within a point of its partner: said as reached)
      const beside = Math.abs(off) <= 0.01 ? '' : off < 0
        ? ` of the ${pct(l.target)} its partner has (${l.solid ? 'there is no room for more at these clearances' : 'the hatch is as close as it can be made, its gaps as wide as its tracks'})`
        : `, past the ${pct(l.target)} its partner has (a solid pour comes nearer than the closest hatch)`;
      return `${l.name}: ${pct(l.before)} to ${pct(l.after)}${beside}, by ${how}`;
    }).join('. ') + '.');
  };
  const remove = () => {
    let n = 0;
    ed.undo.transact('Remove balancing copper', (tx) => { n = removeBalance(ed.doc, (c) => tx.add(c)); });
    ed.invalidate(); tick.value++;
    setSaid(n ? `${n} balancing pour${n === 1 ? '' : 's'} taken off, with ${n === 1 ? 'its' : 'their'} Clearance rule.` : 'There is no balancing copper on the board.');
  };
  const asText = () => {
    if (!report) return;
    const od = docs.value.find((d) => d.editor === ed);
    const project = od?.projectId ? projects.value.find((p) => p.id === od.projectId) ?? null : null;
    showDialog(ReportDialog, { title: 'Copper Balance', name: 'Copper Balance.txt', text: balanceText(report, Math.max(0, limit) / 100, areaText), project });
  };

  return (
    <Dialog title="Copper Balance" width={720} onClose={closeDialog} class="copper-balance"
      footer={<><button class="btn" disabled={!report} onClick={asText}>Report...</button><span class="spacer" />
        <button class="btn default" disabled={!report || (!short.length && !there)} title="Bring the layer of each pair that falls short up to its partner, by a hatched pour of its own" onClick={balance}>Balance</button>
        <button class="btn" disabled={!there} title="Take the balancing pours and their Clearance rule off the board" onClick={remove}>Remove Balancing Copper</button>
        <button class="btn" onClick={closeDialog}>Close</button></>}>
      {!report ? <p>The board has no shape to measure the copper against (Design › Board Shape).</p> : (
        <>
          <p class="small muted">Copper as a share of the board's area ({areaText(report.boardArea)}), each layer beside the one it faces across the middle of the stack. A pair that differs by more than the limit bows the board as it cools; the map shows where a layer is bare.</p>
          <table class="wheel-table cb-table">
            <thead><tr><th>Layer</th><th>Copper</th><th>Partner</th><th>Difference</th><th>Within The Limit</th><th>Where It Is Bare</th></tr></thead>
            <tbody>{report.layers.map((l) => {
              const p = l.partner === null ? null : report.layers.find((x) => x.layer === l.partner) ?? null;
              const d = p ? l.share - p.share : 0, over = !!p && Math.abs(d) > Math.max(0, limit) / 100;
              return (
                <tr key={l.layer}>
                  <td>{l.name}</td>
                  <td>{pct(l.share)}{l.balancing > 0.0005 && <span class="small muted"> ({pct(l.balancing)} balancing)</span>}</td>
                  <td>{p ? p.name : 'The middle layer'}</td>
                  <td>{p ? `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}` : ''}</td>
                  <td class={over ? 'cb-over' : ''}>{!p ? '' : !over ? 'Yes' : d < 0 ? 'No: short of its partner' : 'No: its partner is short'}</td>
                  <td><BareMap tiles={l.tiles} cols={report.cols} rows={report.rows} label={`${l.name}: where it is bare`} /></td>
                </tr>
              );
            })}</tbody>
          </table>
          <fieldset class="pd-group"><legend>Balancing Copper</legend>
            <Row label="Limit Between Partners (points)"><input type="number" class="pd-val" aria-label="Limit Between Partners" min={0} max={100} step={1} value={limit}
              onKeyDown={(e) => e.stopPropagation()} onChange={(e) => { const v = Number((e.target as HTMLInputElement).value); if (Number.isFinite(v)) setLimit(Math.max(0, Math.min(100, v))); }} /></Row>
            <Row label="Hatch Track Width"><LenInput ed={ed} label="Hatch Track Width" value={width} min={mil(1)} onChange={setWidth} /></Row>
            <Row label="Clearance To Other Copper"><LenInput ed={ed} label="Clearance To Other Copper" value={clearance} min={0} onChange={setClearance} /></Row>
            <Row label="Clearance To The Board's Edge"><LenInput ed={ed} label="Clearance To The Board's Edge" value={edge} min={0} onChange={setEdge} /></Row>
            <Row label="Net"><NetSelect ed={ed} value={net} onChange={setNet} /></Row>
            <p class="small muted">The balancing copper is a hatched polygon pour over the whole board, named Balance_L1, Balance_L2 and so on by its layer, with a Clearance rule of its own (Balance_Clearance). On No Net it floats; keep it well clear of tracks whose impedance matters, or give it the ground net.</p>
          </fieldset>
          <p class="cb-said" role="status">{said}</p>
        </>
      )}
    </Dialog>
  );
}
