import { locale } from '../../core/locale';
import { useState } from 'preact/hooks';
import { pourOverOf } from '../../formats/altium/polygonProps';
import { Dialog } from '../Dialog';
import { closeDialog, showDialog } from './index';
import { PolygonDialog } from './Polygon';
import { tick, units } from '../state';
import { netName } from '../../model/pcb';
import type { PcbEditor } from '../../editors/pcb/PcbEditor';
import type { PropertyBag } from '../../formats/altium/props';

/**
 * Tools › Polygon Pours › Polygon Manager: every pour on the board with its layer, net, fill
 * mode and state, listed in pour order; repour, shelve, restore, edit or delete the selected
 * ones, or zoom to them. The pour order is changed here: Move Up, Move Down and Smallest First.
 * Where two pours of different nets overlap, the one higher in the list takes the copper.
 */
export function PolygonManagerDialog({ ed }: { ed: PcbEditor }) {
  void tick.value;
  const [sel, setSel] = useState<Set<number>>(() => new Set(ed.selectedPolygons()));
  const [, setRev] = useState(0);
  const refresh = () => { setRev((n) => n + 1); tick.value++; };
  const polys = ed.doc.polygons;
  const chosen = [...sel].filter((i) => polys[i]);
  const u = units.value;
  const area = (i: number) => {
    const o = polys[i]!.outline;
    const a = Math.abs(o.reduce((s, v, k) => { const n = o[(k + 1) % o.length]!; return s + v.x * n.y - n.x * v.y; }, 0) / 2);
    return u === 'mil' ? `${Math.round(a / 1e8).toLocaleString(locale())} sq mil` : `${(a / 1e8 * 0.00064516).toFixed(2)} sq mm`;
  };
  const copper = new Map<number, number>();
  for (const p of ed.doc.prims) if ('polygon' in p && p.polygon !== 0xffff) copper.set(p.polygon, (copper.get(p.polygon) ?? 0) + 1);
  const mode = (b: PropertyBag) => { const h = b.get('HATCHSTYLE') ?? 'Solid'; return h === 'Solid' ? 'Solid' : h === 'None' ? 'None' : `Hatched (${h.replace('Degree', '°')})`; };
  const pick = (i: number, e: MouseEvent) => {
    const n = new Set(e.ctrlKey || e.metaKey ? sel : []);
    if ((e.ctrlKey || e.metaKey) && n.has(i)) n.delete(i); else n.add(i);
    setSel(n);
    ed.select([...n].map((k) => `poly:${k}`));
  };
  const zoom = () => { ed.select(chosen.map((k) => `poly:${k}`)); ed.fitSelection(); };
  const edit = (i: number) => {
    const p = polys[i]!;
    showDialog(PolygonDialog, { doc: ed.doc, units: u, bag: p.bag, title: `Polygon Pour [${p.name}]`, onOk: (b: PropertyBag) => { ed.updatePolygon(i, b); refresh(); } });
  };
  const order = ed.pourOrder();
  const place = new Map(order.map((i, k) => [i, k]));
  /** The chosen pours one place up or down the order, keeping their own order among themselves. */
  const move = (by: -1 | 1) => {
    const next = [...order], mine = new Set(chosen);
    for (let k = by < 0 ? 1 : next.length - 2; k >= 0 && k < next.length; k -= by) {
      const t = k + by;
      if (mine.has(next[k]!) && !mine.has(next[t]!)) [next[k], next[t]] = [next[t]!, next[k]!];
    }
    ed.setPourOrder(next, by < 0 ? 'Move up the pour order' : 'Move down the pour order');
    refresh();
  };
  const outlineArea = (i: number) => { const o = polys[i]!.outline; return Math.abs(o.reduce((s, v, k) => { const n = o[(k + 1) % o.length]!; return s + v.x * n.y - n.x * v.y; }, 0) / 2); };
  const smallestFirst = () => { ed.setPourOrder([...order].sort((a, b) => outlineArea(a) - outlineArea(b) || place.get(a)! - place.get(b)!), 'Pour order: smallest first'); refresh(); };
  const canUp = chosen.some((i) => { const k = place.get(i)!; return k > 0 && !sel.has(order[k - 1]!); });
  const canDown = chosen.some((i) => { const k = place.get(i)!; return k < order.length - 1 && !sel.has(order[k + 1]!); });
  const del = () => {
    ed.select(chosen.map((k) => `poly:${k}`));
    ed.deleteSelection();
    setSel(new Set());
    refresh();
  };
  return (
    <Dialog title="Polygon Pour Manager" width={900} height={500} onClose={closeDialog} class="polymgr"
      footer={<>
        <button class="btn" disabled={!chosen.length} onClick={() => { ed.repourPolygons(chosen); refresh(); }}>Repour Selected</button>
        <button class="btn" disabled={!polys.length} onClick={() => { ed.repourPolygons(); refresh(); }}>Repour All</button>
        <button class="btn" disabled={!chosen.length} onClick={() => { ed.shelvePolygons(chosen, true); refresh(); }}>Shelve</button>
        <button class="btn" disabled={!chosen.length} onClick={() => { ed.shelvePolygons(chosen, false); refresh(); }}>Restore</button>
        <button class="btn" disabled={chosen.length !== 1} onClick={() => edit(chosen[0]!)}>Properties...</button>
        <button class="btn" disabled={!chosen.length} onClick={del}>Delete</button>
        <button class="btn" disabled={!chosen.length} onClick={zoom}>Zoom Selected</button>
        <span class="spacer" />
        <button class="btn default" onClick={closeDialog}>Close</button>
      </>}>
      <div class="polymgr-order">
        <span class="polymgr-order-label">Pour Order</span>
        <button class="btn" disabled={!canUp} onClick={() => move(-1)}>Move Up</button>
        <button class="btn" disabled={!canDown} onClick={() => move(1)}>Move Down</button>
        <button class="btn" disabled={polys.length < 2} title="The pour with the smallest outline first, the largest last: an island inside a larger pour keeps its copper" onClick={smallestFirst}>Smallest First</button>
        <span class="small muted">Poured from the top of the list down. Where two pours of different nets overlap, the one higher up takes the copper.</span>
      </div>
      <div class="grid" style={{ '--cols': '46px minmax(130px, 1.3fr) 100px 90px 104px 140px 64px 112px 58px' } as Record<string, string>}>
        <div class="grid-row grid-head"><span>Order</span><span>Name</span><span>Layer</span><span>Net</span><span>Fill Mode</span><span>Pour Over</span><span>State</span><span>Area</span><span>Copper</span></div>
        <div class="grid-body">
          {!polys.length && <p class="grid-empty">No polygon pours. Place › Polygon Pour (P, G) adds one.</p>}
          {order.map((i) => polys[i]!).map((p) => (
            <div key={p.index} class={`grid-row${sel.has(p.index) ? ' on' : ''}`} onClick={(e) => pick(p.index, e as unknown as MouseEvent)} onDblClick={() => edit(p.index)}>
              <span>{place.get(p.index)! + 1}</span>
              <span>{p.name}</span>
              <span>{ed.layerLabel(p.layer)}</span>
              <span>{netName(ed.doc, p.net)}</span>
              <span>{mode(p.bag)}</span>
              <span>{({ SameNet: 'All same-net objects', SameNetPolygon: 'Same-net polygons', None: "Don't pour over" } as Record<string, string>)[pourOverOf(p.bag)]}</span>
              <span>{p.bag.bool('SHELVED') ? 'Shelved' : p.bag.bool('LOCKED') ? 'Locked' : 'Poured'}</span>
              <span>{area(p.index)}</span>
              <span>{copper.get(p.index) ?? 0}</span>
            </div>
          ))}
        </div>
      </div>
      <p class="small muted">Click selects (Ctrl+click adds); double-click opens the pour's properties. Shelved pours keep their outline and no copper until restored.</p>
    </Dialog>
  );
}
