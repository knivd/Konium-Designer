/**
 * Panelising on the board: copies of a board in rows and columns as one board to be made, held
 * together by tabs with mouse bites or parted by V-cuts, with rails, fiducials and tooling holes.
 *
 * The panel is a board of its own: every copy's copper, silkscreen, pads and parts are real
 * objects in it, so every output (Gerber, drill, pick and place, the interactive BOM, a board
 * house's files) is made from it as from any board. The first copy keeps the board's nets; each
 * further copy has nets of its own, named B2-GND, B3-GND and so on, which stand for the board's
 * net of that name where a rule names one (KONIUMPANELNET), so no connection is asked between
 * boards and each copy is poured, masked and checked as the first.
 *
 * What a house asks for is taken from its own pages, read in December 2026:
 * - JLCPCB. V-cuts: no space between the boards, straight lines that cross the whole panel, a
 *   panel of 70 x 70 mm at least and 475 x 475 mm at most, no more than 25 lines either way, 2 mm
 *   at least between parallel lines (jlcpcb.com/help/article/pcb-panelization). Mouse bites: sets
 *   of 5 to 8 holes of 0.60 mm, 0.35 to 0.4 mm from hole edge to hole edge, on the centreline of
 *   the board's edge or a third into the board, a set every 50 to 60 mm, the boards typically
 *   1.6 or 2 mm apart and 1.2 mm at least (jlcpcb.com/blog/mouse-bite-panelization-guide). Rails
 *   of 5 mm at least, fiducials of 1 mm with a solder mask opening of twice that, three or four of
 *   them (jlcpcb.com/help/article/how-to-add-edge-rails-fiducials-for-pcb-assembly-order);
 *   tooling holes of 2 mm and fiducials 3.85 mm from the panel's edge
 *   (jlcpcb.com/help/article/specifications-for-adding-process-edges-and-positioning-holes).
 * - PCBWay. Tab routes: 1.6 mm between boards, tabs of 2 mm at least, breaking holes of 0.45 mm
 *   at least (0.55 to 0.6 mm as a rule), 0.35 mm at least between holes, five or six to a tab;
 *   V-scoring with 0 mm between boards; fiducials of 1.0 mm with a 1.7 mm solder mask opening in
 *   the middle of the rails, three as a rule; a panel for assembly of 50 x 50 mm at least and
 *   330 x 530 mm at most (pcbway.com/pcb_prototype/Panel_Requirements_for_Assembly.html). Rails
 *   of 3 mm at least, tooling holes of 2 mm, unplated
 *   (pcbway.com/helpcenter/design_instruction/PCB_Panelization__Breakaway_Rails__Fiducial_Marks__Tooling_Holes.html).
 */
import type { Vec2 } from '../core/geom';
import { formatAltiumLength, mm, toMm, type Coord } from '../core/units';
import type { PcbRawRecord } from '../formats/altium/framing';
import { detachedText, encodeRegion, encodeText, readVertices, writeVertices, type PadFields, type TrackFields } from '../formats/altium/pcbdoc';
import { altiumFloat, placement, transformRecord } from '../formats/altium/pcbTransform';
import { L } from './layers';
import { clipPieces } from './outlineOps';
import { PANEL_NET } from './panelNet';
import { NO_NET, type PcbDocument, type PcbPrim } from './pcb';
import { setBoardShape, setOrigin } from './pcbBoard';
import { addObjects, addPads, addPrimRecords, addTracks, ownerOf, removePrims, retarget } from './pcbEdit';
import { removeDimensions } from './dimensions';

export { PANEL_NET, ruleNetName } from './panelNet';

export interface PanelSetup {
  /** The board house whose figures were taken (PANEL_HOUSES): said in the notes, and its limits are checked. */
  house: string;
  columns: number; rows: number;
  /** Boards turned by half: none, every other row or column, or every other board both ways. */
  turn: 'none' | 'rows' | 'columns' | 'boards';
  /** How the boards are held: routed apart and joined by tabs, or scored by V-cuts. */
  join: 'tabs' | 'vcut';
  /** The space routed away between boards, and between a board and a rail (tabs only). */
  gapX: Coord; gapY: Coord;
  /** The rails' widths: left and right, top and bottom (0 for none). */
  railsX: Coord; railsY: Coord;
  tabWidth: Coord;
  /** A tab at least every so far along an edge. */
  tabEvery: Coord;
  /** Mouse bites: a row of unplated holes along the board's edge at each tab. */
  bites: boolean; biteHole: Coord; bitePitch: Coord;
  /** Fiducials on the rails: the copper dot, its solder mask opening, and how far from the panel's edge (0 for the middle of the rail). */
  fiducials: boolean; fiducialCopper: Coord; fiducialOpening: Coord; fiducialFromEdge: Coord;
  /** Tooling holes in the rails' corners, unplated. */
  tooling: boolean; toolingHole: Coord;
}

interface Limits {
  minRail?: number; minGap?: number; minTab?: number; minBite?: number;
  /** [width, height] in mm. */
  minPanel?: [number, number]; maxPanel?: [number, number];
  vcutMinPanel?: [number, number]; vcutMaxPanel?: [number, number]; vcutMaxLines?: number; vcutApart?: number;
}
export interface PanelHouse { id: string; label: string; setup: Partial<PanelSetup>; limits: Limits; source: string }

const BASE: PanelSetup = {
  house: 'generic', columns: 2, rows: 2, turn: 'none', join: 'tabs', gapX: mm(2), gapY: mm(2), railsX: 0, railsY: mm(5),
  tabWidth: mm(5), tabEvery: mm(50), bites: true, biteHole: mm(0.6), bitePitch: mm(1),
  fiducials: true, fiducialCopper: mm(1), fiducialOpening: mm(2), fiducialFromEdge: 0, tooling: true, toolingHole: mm(2),
};
export const PANEL_HOUSES: PanelHouse[] = [
  { id: 'jlcpcb', label: 'JLCPCB', source: 'https://jlcpcb.com/help/article/pcb-panelization',
    setup: { gapX: mm(2), gapY: mm(2), railsY: mm(5), tabWidth: mm(5), tabEvery: mm(55), biteHole: mm(0.6), bitePitch: mm(1), fiducialCopper: mm(1), fiducialOpening: mm(2), fiducialFromEdge: mm(3.85), toolingHole: mm(2) },
    limits: { minRail: 5, minGap: 1.2, vcutMinPanel: [70, 70], vcutMaxPanel: [475, 475], vcutMaxLines: 25, vcutApart: 2 } },
  { id: 'pcbway', label: 'PCBWay', source: 'https://www.pcbway.com/pcb_prototype/Panel_Requirements_for_Assembly.html',
    setup: { gapX: mm(1.6), gapY: mm(1.6), railsY: mm(5), tabWidth: mm(5), tabEvery: mm(50), biteHole: mm(0.6), bitePitch: mm(1), fiducialCopper: mm(1), fiducialOpening: mm(1.7), fiducialFromEdge: 0, toolingHole: mm(2) },
    limits: { minRail: 3, minGap: 1.6, minTab: 2, minBite: 0.45, minPanel: [50, 50], maxPanel: [330, 530] } },
  { id: 'generic', label: 'Another house', source: '', setup: {}, limits: {} },
];
/** A house's panel, to start from. */
export function panelSetup(house = 'generic', over: Partial<PanelSetup> = {}): PanelSetup {
  const h = PANEL_HOUSES.find((x) => x.id === house) ?? PANEL_HOUSES[PANEL_HOUSES.length - 1]!;
  return { ...BASE, ...h.setup, house: h.id, ...over };
}

export interface Box { minX: number; minY: number; maxX: number; maxY: number }
export interface Cell extends Vec2 { turned: boolean }
/** A place on the board, on the copy in this cell: moved there, turned about the middle of the board's box. */
export const onCell = (b: Box, o: Cell, p: Vec2): Vec2 => (o.turned ? { x: b.minX + b.maxX - p.x + o.x, y: b.minY + b.maxY - p.y + o.y } : { x: p.x + o.x, y: p.y + o.y });
export interface PanelPlan {
  /** The board's own box, and its outline. */
  board: Box; shape: Vec2[];
  /** Where each copy goes, from the first (0, 0), and whether it is turned by half in its place. */
  cells: Cell[];
  /** The panel's box. */
  box: Box;
  rails: Vec2[][]; tabs: Vec2[][];
  /** Mouse bite holes, fiducials and tooling holes: their centres. */
  bites: Vec2[]; fiducials: Vec2[]; tooling: Vec2[];
  vcuts: [Vec2, Vec2][];
  /** The panel's shape, and the slots routed through it. */
  outline: Vec2[]; cutouts: Vec2[][];
  notes: string[];
}

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const boxOf = (pts: Vec2[]): Box => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  return { minX, minY, maxX, maxY };
};
function inside(p: Vec2, poly: Vec2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
const area = (pts: Vec2[]): number => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };
const f1 = (c: number): string => toMm(c).toFixed(1).replace(/\.0$/, '');

/** The setup as it is used: whole counts, and the spaces the way of joining allows. */
export function usedSetup(s: PanelSetup): PanelSetup {
  const tabs = s.join === 'tabs';
  return {
    ...s,
    columns: Math.max(1, Math.min(50, Math.floor(s.columns) || 1)), rows: Math.max(1, Math.min(50, Math.floor(s.rows) || 1)),
    gapX: tabs ? Math.max(mm(1), s.gapX) : 0, gapY: tabs ? Math.max(mm(1), s.gapY) : 0,
    railsX: Math.max(0, s.railsX), railsY: Math.max(0, s.railsY),
    tabWidth: Math.max(mm(1), s.tabWidth), tabEvery: Math.max(mm(5), s.tabEvery),
    biteHole: Math.max(mm(0.2), s.biteHole), bitePitch: Math.max(s.biteHole + mm(0.1), s.bitePitch),
  };
}

/**
 * The panel worked out: where the copies, rails, tabs, holes and cuts go, its shape, and what is
 * to be said of it. Nothing is changed.
 */
export function panelPlan(doc: PcbDocument, setup: PanelSetup): PanelPlan {
  const s = usedSetup(setup), notes: string[] = [];
  const shape = doc.board.outline, b = boxOf(shape);
  const W = b.maxX - b.minX, H = b.maxY - b.minY, tabs = s.join === 'tabs';
  const house = PANEL_HOUSES.find((h) => h.id === s.house), who = house && house.id !== 'generic' ? house.label : '';
  const empty: PanelPlan = { board: b, shape, cells: [], box: b, rails: [], tabs: [], bites: [], fiducials: [], tooling: [], vcuts: [], outline: [], cutouts: [], notes };
  if (shape.length < 3 || W <= 0 || H <= 0) { notes.push('The board has no shape to make a panel of (Design › Board Shape)'); return empty; }
  const px = W + s.gapX, py = H + s.gapY;
  const cells: Cell[] = [], half = (c: number, r: number) => (s.turn === 'rows' ? r % 2 : s.turn === 'columns' ? c % 2 : s.turn === 'boards' ? (r + c) % 2 : 0) === 1;
  const cell = (c: number, r: number): Cell => ({ x: c * px, y: r * py, turned: half(c, r) });
  for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.columns; c++) cells.push(cell(c, r));
  // The boards' area, then the rails round it
  const bx1 = b.minX + s.columns * W + (s.columns - 1) * s.gapX, by1 = b.minY + s.rows * H + (s.rows - 1) * s.gapY;
  const box: Box = {
    minX: b.minX - (s.railsX ? s.railsX + s.gapX : 0), maxX: bx1 + (s.railsX ? s.railsX + s.gapX : 0),
    minY: b.minY - (s.railsY ? s.railsY + s.gapY : 0), maxY: by1 + (s.railsY ? s.railsY + s.gapY : 0),
  };
  const rails: Vec2[][] = [];
  if (s.railsY) rails.push(rect(box.minX, box.minY, box.maxX, box.minY + s.railsY), rect(box.minX, box.maxY - s.railsY, box.maxX, box.maxY));
  if (s.railsX) rails.push(rect(box.minX, box.minY, box.minX + s.railsX, box.maxY), rect(box.maxX - s.railsX, box.minY, box.maxX, box.maxY));

  // Tabs: across each space between two boards, and between a board and a rail; mouse bites along the boards' edges
  const tabRects: Vec2[][] = [], bites: Vec2[] = [];
  /** Each tab's box with where the boards it joins lie (to look for parts beside it). */
  const joins: { box: Box; boards: Cell[] }[] = [];
  const over = mm(0.05), probe = mm(0.1);
  let unheld = 0;
  const along = (len: number) => {
    const w = Math.min(s.tabWidth, len / 2), n = len < 3 * s.tabWidth ? 1 : Math.max(2, Math.ceil(len / s.tabEvery));
    return { w, at: Array.from({ length: n }, (_, k) => (len * (k + 0.5)) / n) };
  };
  const row = (w: number): number[] => { const n = Math.max(1, Math.floor((w - s.biteHole) / s.bitePitch) + 1); return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * s.bitePitch); };
  // (turned by half and back again is the same turn: a place on the panel as one on the board)
  const shapeAt = (o: Cell) => (p: Vec2) => inside(o.turned ? { x: b.minX + b.maxX - p.x + o.x, y: b.minY + b.maxY - p.y + o.y } : { x: p.x - o.x, y: p.y - o.y }, shape);
  /** A tab across a space: `a` and `b` are the two sides it joins (a board's test, or null for a rail). */
  const tab = (horizontal: boolean, from: number, to: number, mid: number, w: number, a: ((p: Vec2) => boolean) | null, bb: ((p: Vec2) => boolean) | null, oa?: Cell, ob?: Cell) => {
    const at = (u: number, v: number): Vec2 => (horizontal ? { x: u, y: v } : { x: v, y: u });
    if ((a && !a(at(from - probe, mid))) || (bb && !bb(at(to + probe, mid)))) { unheld++; return; }
    const p0 = at(from - over, mid - w / 2), p1 = at(to + over, mid + w / 2);
    tabRects.push(rect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.max(p0.x, p1.x), Math.max(p0.y, p1.y)));
    joins.push({ box: boxOf([p0, p1]), boards: [oa, ob].filter((o): o is Cell => !!o) });
    if (s.bites) for (const d of row(w)) { if (a) bites.push(at(from, mid + d)); if (bb) bites.push(at(to, mid + d)); }
  };
  if (tabs) {
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.columns; c++) {
      const o = cell(c, r), me = shapeAt(o);
      const x0 = b.minX + o.x, x1 = b.maxX + o.x, y0 = b.minY + o.y, y1 = b.maxY + o.y;
      const v = along(H), h = along(W);
      // To the right: the next board, or the right rail; to the left only the left rail (the board there made the tab)
      const right = cell(c + 1, r), up = cell(c, r + 1);
      if (c + 1 < s.columns) for (const t of v.at) tab(true, x1, x1 + s.gapX, y0 + t, v.w, me, shapeAt(right), o, right);
      else if (s.railsX) for (const t of v.at) tab(true, x1, x1 + s.gapX, y0 + t, v.w, me, null, o);
      if (c === 0 && s.railsX) for (const t of v.at) tab(true, x0 - s.gapX, x0, y0 + t, v.w, null, me, undefined, o);
      if (r + 1 < s.rows) for (const t of h.at) tab(false, y1, y1 + s.gapY, x0 + t, h.w, me, shapeAt(up), o, up);
      else if (s.railsY) for (const t of h.at) tab(false, y1, y1 + s.gapY, x0 + t, h.w, me, null, o);
      if (r === 0 && s.railsY) for (const t of h.at) tab(false, y0 - s.gapY, y0, x0 + t, h.w, null, me, undefined, o);
    }
    if (unheld) notes.push(`${unheld} tab${unheld === 1 ? ' was' : 's were'} left out: the board's edge is set back where ${unheld === 1 ? 'it' : 'they'} would join it`);
    // A part at the edge where a tab is broken off: said, with the way to move the tabs
    const beside = new Set<string>(), near = mm(1);
    const pads = doc.prims.filter((p) => p.kind === 'pad' && p.component !== NO_NET && !!doc.components[p.component]) as { at: Vec2; component: number }[];
    for (const j of joins) for (const o of j.boards) for (const p of pads) {
      const { x, y } = onCell(b, o, p.at);
      if (x > j.box.minX - near && x < j.box.maxX + near && y > j.box.minY - near && y < j.box.maxY + near) beside.add(doc.components[p.component]!.designator);
    }
    if (beside.size) {
      const names = [...beside].sort((p, q) => p.localeCompare(q, 'en', { numeric: true }));
      notes.push(`A tab meets the board's edge beside ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}: a part at the edge can be harmed when the board is broken out there. Another distance between tabs, or another tab width, moves them`);
    }
  }

  // V-cuts: straight across the whole panel at every line between boards, and between the boards and a rail
  const vcuts: [Vec2, Vec2][] = [];
  if (!tabs) {
    const ext = mm(2);
    const xs: number[] = [], ys: number[] = [];
    if (s.railsX) xs.push(b.minX, bx1);
    for (let c = 1; c < s.columns; c++) xs.push(b.minX + c * W);
    if (s.railsY) ys.push(b.minY, by1);
    for (let r = 1; r < s.rows; r++) ys.push(b.minY + r * H);
    for (const x of xs.sort((p, q) => p - q)) vcuts.push([{ x, y: box.minY - ext }, { x, y: box.maxY + ext }]);
    for (const y of ys.sort((p, q) => p - q)) vcuts.push([{ x: box.minX - ext, y }, { x: box.maxX + ext, y }]);
    if (Math.abs(area(shape) - W * H) > W * H * 0.002) notes.push('V-cuts run straight across the panel: this board\'s outline is not a rectangle, and what lies between the boards stays in the panel. Tabs with mouse bites follow any outline');
    const lim = house?.limits ?? {};
    if (lim.vcutMaxLines && (xs.length > lim.vcutMaxLines || ys.length > lim.vcutMaxLines)) notes.push(`${who} takes no more than ${lim.vcutMaxLines} V-cut lines either way: this panel has ${Math.max(xs.length, ys.length)}`);
    if (lim.vcutApart && ((s.railsX && toMm(s.railsX) < lim.vcutApart) || (s.railsY && toMm(s.railsY) < lim.vcutApart) || toMm(Math.min(W, H)) < lim.vcutApart)) notes.push(`${who} asks for ${lim.vcutApart} mm at least between two parallel V-cut lines`);
  }

  // Fiducials and tooling holes: on the top and bottom rails, or the left and right ones when those are all there is
  const fiducials: Vec2[] = [], tooling: Vec2[] = [];
  const across = s.railsY > 0, rail = across ? s.railsY : s.railsX;
  if ((s.fiducials || s.tooling) && !rail) notes.push('Fiducials and tooling holes go on the rails: a panel with no rails has none');
  else if (rail) {
    const lo = across ? box.minX : box.minY, hi = across ? box.maxX : box.maxY, near = across ? box.minY : box.minX, far = across ? box.maxY : box.maxX;
    const at = (u: number, v: number): Vec2 => (across ? { x: u, y: v } : { x: v, y: u });
    const long = hi - lo;
    if (s.tooling) {
      const inset = Math.min(mm(5), long / 6);
      for (const v of [near + rail / 2, far - rail / 2]) tooling.push(at(lo + inset, v), at(hi - inset, v));
      if (s.toolingHole > rail - mm(1)) notes.push(`The tooling holes (${f1(s.toolingHole)} mm) leave less than 0.5 mm of rail beside them: widen the rails`);
    }
    if (s.fiducials) {
      const inset = Math.min(mm(10), long / 3), half = Math.max(s.fiducialOpening, s.fiducialCopper) / 2;
      const off = s.fiducialFromEdge > 0 ? Math.min(Math.max(s.fiducialFromEdge, half), Math.max(half, rail - half)) : rail / 2;
      // Three, not four: the corner without one tells the machine which way round the panel lies
      fiducials.push(at(lo + inset, near + off), at(hi - inset, near + off), at(lo + inset, far - off));
      if (2 * half > rail) notes.push(`The fiducials' solder mask opening (${f1(2 * half)} mm) is wider than the rail (${f1(rail)} mm)`);
    }
  }

  // The panel's shape: the boards, the rails and the tabs as one piece; what is routed away inside it is its cut-outs
  const boards = cells.map((o) => shape.map((p) => onCell(b, o, p)));
  const pieces = clipPieces('union', [...boards, ...rails, ...tabRects]).sort((p, q) => area(q.outline) - area(p.outline));
  const main = pieces[0];
  if (!main) { notes.push('The panel has no shape'); return { ...empty, cells, box }; }
  if (pieces.length > 1) notes.push(`${pieces.length - 1} piece${pieces.length === 2 ? ' is' : 's are'} not held to the panel: ${tabs ? 'add rails, or check that tabs reach every board' : 'the boards do not touch'}`);

  // What the house asks for
  const lim = house?.limits ?? {}, pw = toMm(box.maxX - box.minX), ph = toMm(box.maxY - box.minY);
  const fits = (need: [number, number], least: boolean) => { const [a, c] = [Math.min(pw, ph), Math.max(pw, ph)], [n0, n1] = [Math.min(...need), Math.max(...need)]; return least ? a >= n0 - 1e-6 && c >= n1 - 1e-6 : a <= n0 + 1e-6 && c <= n1 + 1e-6; };
  const size = `${pw.toFixed(1)} x ${ph.toFixed(1)} mm`;
  if (who) {
    for (const [w, name] of [[s.railsX, 'left and right'], [s.railsY, 'top and bottom']] as const) if (w && lim.minRail && toMm(w) < lim.minRail - 1e-6) notes.push(`${who} asks for rails of ${lim.minRail} mm at least: the ${name} rails are ${f1(w)} mm`);
    if (tabs && lim.minGap && toMm(Math.min(s.gapX, s.gapY)) < lim.minGap - 1e-6) notes.push(`${who} asks for ${lim.minGap} mm at least between boards: there is ${f1(Math.min(s.gapX, s.gapY))} mm`);
    if (tabs && lim.minTab && toMm(s.tabWidth) < lim.minTab - 1e-6) notes.push(`${who} asks for tabs of ${lim.minTab} mm at least`);
    if (tabs && s.bites && lim.minBite && toMm(s.biteHole) < lim.minBite - 1e-6) notes.push(`${who} asks for breaking holes of ${lim.minBite} mm at least`);
    if (lim.minPanel && !fits(lim.minPanel, true)) notes.push(`${who} assembles panels of ${lim.minPanel[0]} x ${lim.minPanel[1]} mm at least: this one is ${size}`);
    if (lim.maxPanel && !fits(lim.maxPanel, false)) notes.push(`${who} assembles panels of ${lim.maxPanel[0]} x ${lim.maxPanel[1]} mm at most: this one is ${size}`);
    if (!tabs && lim.vcutMinPanel && !fits(lim.vcutMinPanel, true)) notes.push(`${who} V-cuts panels of ${lim.vcutMinPanel[0]} x ${lim.vcutMinPanel[1]} mm at least: this one is ${size}`);
    if (!tabs && lim.vcutMaxPanel && !fits(lim.vcutMaxPanel, false)) notes.push(`${who} V-cuts panels of ${lim.vcutMaxPanel[0]} x ${lim.vcutMaxPanel[1]} mm at most: this one is ${size}`);
  }
  return { board: b, shape, cells, box, rails, tabs: tabRects, bites, fiducials, tooling, vcuts, outline: main.outline, cutouts: main.holes, notes };
}

/** What the panel is, in a line. */
export function panelSummary(setup: PanelSetup, plan: PanelPlan): string {
  const s = usedSetup(setup), n = plan.cells.length;
  const held = s.join === 'tabs' ? `${plan.tabs.length} tab${plan.tabs.length === 1 ? '' : 's'}${plan.bites.length ? ` with ${plan.bites.length} mouse bite holes` : ''}` : `${plan.vcuts.length} V-cut line${plan.vcuts.length === 1 ? '' : 's'}`;
  const more = [plan.fiducials.length ? `${plan.fiducials.length} fiducials` : '', plan.tooling.length ? `${plan.tooling.length} tooling holes` : ''].filter(Boolean).join(', ');
  const half = plan.cells.filter((c) => c.turned).length;
  return `${n} board${n === 1 ? '' : 's'} (${s.columns} x ${s.rows}${half ? `, ${half} of them turned by 180 degrees` : ''}) of ${f1(plan.board.maxX - plan.board.minX)} x ${f1(plan.board.maxY - plan.board.minY)} mm in a panel of ${f1(plan.box.maxX - plan.box.minX)} x ${f1(plan.box.maxY - plan.box.minY)} mm: ${held}${more ? `, ${more}` : ''}`;
}

type Rec = { storage: string; rec: PcbRawRecord };

/** Whether a free object lies wholly outside the board's box (a legend under the board, a note beside it). */
function outsideBoard(p: PcbPrim, b: Box): boolean {
  const pts: Vec2[] = p.kind === 'track' || p.kind === 'fill' ? [p.a, p.b]
    : p.kind === 'arc' ? [{ x: p.c.x - p.r, y: p.c.y - p.r }, { x: p.c.x + p.r, y: p.c.y + p.r }]
    : p.kind === 'region' || p.kind === 'body' ? p.outline : [p.at];
  if (!pts.length) return false;
  const e = boxOf(pts);
  return e.maxX < b.minX || e.minX > b.maxX || e.maxY < b.minY || e.minY > b.maxY;
}

/**
 * The panel made, in a document that holds the board (a copy of it, read anew: the board itself
 * is not the one to change). The copy becomes the panel; what is to be said comes back.
 */
export function buildPanel(doc: PcbDocument, setup: PanelSetup): { plan: PanelPlan; notes: string[] } {
  const s = usedSetup(setup), plan = panelPlan(doc, s), notes = [...plan.notes];
  if (!plan.outline.length) return { plan, notes };
  // What lies outside the board (a legend under it, a note beside it) would fall on the rails and on the next board,
  // and the board's dimensions measure one board: they stay with the board's own drawing
  const free0 = (p: PcbPrim) => !('component' in p && p.component !== NO_NET && doc.components[p.component]) && !('polygon' in p && p.polygon !== NO_NET);
  const outside = doc.prims.filter((p) => free0(p) && outsideBoard(p, plan.board));
  if (outside.length) removePrims(doc, outside).apply();
  const dims = doc.dimensions.length;
  if (dims) removeDimensions(doc, doc.dimensions.map((_, i) => i)).apply();
  if (outside.length || dims) notes.push(`Left out of the panel, as they belong to the board's own drawing: ${[outside.length ? `${outside.length} object${outside.length === 1 ? '' : 's'} outside the board's outline` : '', dims ? `${dims} dimension${dims === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')}`);
  const nets0 = doc.nets.length, comps0 = doc.components.length, polys0 = doc.polygons.length;
  const copies = plan.cells.length - 1;
  const ownNets = nets0 > 0 && nets0 * (copies + 1) < 60_000;
  if (nets0 > 0 && !ownNets) notes.push('The copies share the board\'s nets: there are too many for each copy to have its own');

  // The board's objects as they stand: free ones (a pour's copper with its pour), each part with what it owns, the pours
  const rec = (p: PcbPrim): Rec => { const r = doc.streams.get(p.src.storage)!.records[p.src.index]!; return { storage: p.src.storage, rec: p.kind === 'text' ? detachedText(r, p.text) : r }; };
  const seen = new Set<string>(), once = (p: PcbPrim) => { const k = `${p.src.storage}:${p.src.index}`; if (seen.has(k)) return false; seen.add(k); return true; };
  const owner = (p: PcbPrim): number => ('component' in p && p.component !== NO_NET && doc.components[p.component] ? p.component : -1);
  const free: { r: Rec; polygon: number }[] = [];
  const owned = new Map<number, Rec[]>();
  for (const p of doc.prims) {
    if (!once(p)) continue;
    const c = owner(p);
    if (c < 0) free.push({ r: rec(p), polygon: 'polygon' in p && p.polygon !== NO_NET && doc.polygons[p.polygon] ? p.polygon : -1 });
    else if (p.kind !== 'body') { const l = owned.get(c) ?? []; l.push(rec(p)); owned.set(c, l); }
  }
  // (bodies straight from their records: one that did not decode as a primitive still goes along)
  for (const body of doc.streams.get('ComponentBodies6')?.records ?? []) { const c = ownerOf(body, 'component'); if (doc.components[c]) { const l = owned.get(c) ?? []; l.push({ storage: 'ComponentBodies6', rec: body }); owned.set(c, l); } }
  const compBags = doc.components.map((c) => c.bag), polyBags = doc.polygons.map((p) => p.bag), netBags = doc.nets.map((n) => ({ name: n.name, bag: n.bag }));

  // Each further copy: its nets, then everything moved to its place
  const add: Parameters<typeof addObjects>[1] = { records: [], components: [], polygons: [] };
  for (let k = 1; k <= copies; k++) {
    const d = plan.cells[k]!, turn = d.turned ? 180 : 0, mid = { x: (plan.board.minX + plan.board.maxX) / 2, y: (plan.board.minY + plan.board.maxY) / 2 }, map = placement(d.turned ? mid : { x: 0, y: 0 }, turn, d);
    if (ownNets) for (const n of netBags) {
      const bag = n.bag.clone(), name = `B${k + 1}-${n.name}`;
      bag.set('NAME', name); bag.set(PANEL_NET, n.name);
      doc.nets.push({ index: doc.nets.length, name, bag });
    }
    const net = (n: number): number => (n === NO_NET || !ownNets ? n : nets0 * k + n);
    const moved = (r: Rec): Rec => ({ storage: r.storage, rec: retarget(transformRecord(r.rec, map, turn, { storage: r.storage }), { net }) });
    for (const f of free) {
      const m = moved(f.r);
      add.records.push(f.polygon < 0 ? m : { storage: m.storage, rec: retarget(m.rec, { polygon: polys0 * k + f.polygon }) });
    }
    for (let c = 0; c < comps0; c++) {
      const bag = compBags[c]!.clone(), x = bag.get('X'), y = bag.get('Y');
      const at = doc.components[c]!.at;
      const to = map(at);
      if (x !== undefined && y !== undefined) { bag.set('X', formatAltiumLength(to.x)); bag.set('Y', formatAltiumLength(to.y)); }
      if (turn) bag.set('ROTATION', altiumFloat((doc.components[c]!.rotation + turn) % 360));
      bag.delete('SOURCEUNIQUEID'); bag.delete('UNIQUEID');
      add.components.push({ bag, records: (owned.get(c) ?? []).map(moved) });
    }
    for (const b0 of polyBags) {
      const bag = b0.clone();
      bag.set('NET', String(net(Number(bag.get('NET') ?? NO_NET))));
      const on = (q: Vec2) => { const m = map(q); return { x: Math.round(m.x), y: Math.round(m.y) }; };
      writeVertices(bag, readVertices(b0).map((v) => ({ p: on(v.p), arc: v.arc ? { c: map(v.arc.c), r: v.arc.r, sa: (v.arc.sa + turn) % 360, ea: (v.arc.ea + turn) % 360 || (v.arc.ea + turn ? 360 : 0) } : undefined })));
      add.polygons.push(bag);
    }
  }
  if (ownNets && copies) doc.dirty.add('Nets6');
  if (copies) addObjects(doc, add).apply();

  // The panel's own: its shape and slots, the mouse bites, fiducials, tooling holes and V-cut lines
  setBoardShape(doc, plan.outline.map((p) => ({ p }))).apply();
  if (plan.cutouts.length) addPrimRecords(doc, plan.cutouts.map((outline) => ({ storage: 'Regions6', rec: encodeRegion({ layer: L.MULTI, outline, boardCutout: true }) }))).apply();
  const pads: PadFields[] = [];
  const hole = (at: Vec2, d: number, name: string): PadFields => ({ name, layer: L.MULTI, at, w: d, h: d, shape: 'round', hole: d, plated: false });
  for (const p of plan.bites) pads.push(hole(p, s.biteHole, ''));
  plan.tooling.forEach((p, i) => pads.push(hole(p, s.toolingHole, `TH${i + 1}`)));
  const bottom = doc.board.copperStack[doc.board.copperStack.length - 1] ?? L.BOTTOM;
  const backToo = doc.components.some((c) => c.layer === bottom);
  const dot = (at: Vec2, layer: number, name: string): PadFields => ({ name, layer, at, w: s.fiducialCopper, h: s.fiducialCopper, shape: 'round',
    solderExpansion: Math.max(0, (s.fiducialOpening - s.fiducialCopper) / 2), pasteExpansion: -s.fiducialCopper / 2 });
  plan.fiducials.forEach((p, i) => { pads.push(dot(p, L.TOP, `FID${i + 1}`)); if (backToo) pads.push(dot(p, bottom, `FID${i + 1}`)); });
  if (pads.length) addPads(doc, pads).apply();
  if (plan.vcuts.length) {
    const lines: TrackFields[] = plan.vcuts.map(([a, b]) => ({ layer: L.MECH1, a, b, width: mm(0.1) }));
    addTracks(doc, lines).apply();
    // Said beside the first line each way, outside the panel
    const texts: Rec[] = [];
    const upright = plan.vcuts.find(([a, b]) => a.x === b.x), level = plan.vcuts.find(([a, b]) => a.y === b.y);
    if (upright) texts.push({ storage: 'Texts6', rec: encodeText({ layer: L.MECH1, at: { x: upright[0].x - mm(4), y: plan.box.maxY + mm(3) }, height: mm(1.5), strokeWidth: mm(0.15), text: 'V-CUT' }) });
    if (level) texts.push({ storage: 'Texts6', rec: encodeText({ layer: L.MECH1, at: { x: plan.box.maxX + mm(3), y: level[0].y - mm(0.75) }, height: mm(1.5), strokeWidth: mm(0.15), text: 'V-CUT' }) });
    if (texts.length) addPrimRecords(doc, texts).apply();
  }
  setOrigin(doc, { x: plan.box.minX, y: plan.box.minY }).apply();
  notes.unshift(panelSummary(s, plan));
  return { plan, notes };
}

/** The panel's file name beside its board's. */
export const panelName = (board: string): string => `${board.replace(/\.pcbdoc$/i, '')}-Panel.PcbDoc`;
