/**
 * The interactive BOM: one HTML file for the bench. On one side the bill of materials, a line for
 * each value and footprint; on the other the board, front and back. Pointing at a line lights its
 * parts on the board; clicking a part finds its line. Each line can be ticked as sourced and as
 * placed, which the page remembers in the browser it is opened in. Nothing is fetched: the board's
 * drawing and the page's script travel in the file.
 *
 * The drawing is the board's own, made the way its Gerber files are (formats/gerber drawLayer):
 * the pads of each side, its silkscreen, the board's shape, and the tracks for those who want
 * them. The page and its script are Konium Designer's own.
 */
import type { Vec2 } from '../core/geom';
import { ownScriptOnly } from '../core/reportHtml';
import { arcPoints } from '../core/geom';
import { drawLayer, padOutline, type PlotSink } from './gerber/gerber';
import { L, type LayerId } from '../model/layers';
import type { PadStackLayer, PcbDocument } from '../model/pcb';

const K = 10_000; // board units per unit of the page's drawing (mils)
const f = (v: number): string => String(+(v / K).toFixed(1));

/** What is drawn of a layer, as SVG path data: filled shapes, and strokes by their width. y runs down, as SVG's does. */
class PathSink implements PlotSink {
  fill: string[] = [];
  strokes = new Map<string, string[]>();
  box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  private grow(p: Vec2, r = 0): void { const b = this.box; b.minX = Math.min(b.minX, p.x - r); b.minY = Math.min(b.minY, p.y - r); b.maxX = Math.max(b.maxX, p.x + r); b.maxY = Math.max(b.maxY, p.y + r); }
  private pt = (p: Vec2): string => `${f(p.x)},${f(-p.y)}`;
  private stroke(width: number, d: string): void {
    const k = f(Math.max(width, 2 * K));
    let list = this.strokes.get(k);
    if (!list) { list = []; this.strokes.set(k, list); }
    list.push(d);
  }
  line(a: Vec2, b: Vec2, width: number): void { this.grow(a, width / 2); this.grow(b, width / 2); this.stroke(width, `M${this.pt(a)}L${this.pt(b)}`); }
  polyline(pts: Vec2[], width: number): void {
    if (pts.length < 2) return;
    for (const p of pts) this.grow(p, width / 2);
    this.stroke(width, `M${pts.map(this.pt).join('L')}`);
  }
  arc(c: Vec2, r: number, start: number, end: number, width: number): void {
    const sweep = ((end - start) % 360 + 360) % 360 || 360;
    const pts = arcPoints(c, r, r, start, start + sweep, Math.max(8, Math.ceil(sweep / 8)));
    if (sweep >= 359.999) pts.push(pts[0]!);
    this.polyline(pts, width);
  }
  dot(at: Vec2, dia: number): void {
    const r = dia / 2;
    this.grow(at, r);
    this.fill.push(`M${f(at.x - r)},${f(-at.y)}a${f(r)},${f(r)} 0 1,0 ${f(dia)},0a${f(r)},${f(r)} 0 1,0 ${f(-dia)},0Z`);
  }
  pad(at: Vec2, st: PadStackLayer, rotation: number, grow = 0): void {
    const w = st.w + 2 * grow, h = st.h + 2 * grow;
    if (w <= 0 || h <= 0) return;
    if (st.shape === 'round' && w === h) { this.dot(at, w); return; }
    if (st.shape === 'round') {
      const long = Math.max(w, h), short = Math.min(w, h), ang = ((rotation + (w >= h ? 0 : 90)) * Math.PI) / 180;
      const d = { x: (Math.cos(ang) * (long - short)) / 2, y: (Math.sin(ang) * (long - short)) / 2 };
      this.line({ x: at.x - d.x, y: at.y - d.y }, { x: at.x + d.x, y: at.y + d.y }, short);
      return;
    }
    this.region([padOutline(at, { ...st, w, h }, rotation, grow)]);
  }
  regionHoles(outline: Vec2[], holes: Vec2[][]): void { this.region([outline, ...holes]); }
  region(contours: Vec2[][], clear = false): void {
    if (clear) return;
    const d = contours.filter((c) => c.length > 2).map((c) => { for (const p of c) this.grow(p); return `M${c.map(this.pt).join('L')}Z`; }).join('');
    if (d) this.fill.push(d);
  }
  /** Fills as one path's data, strokes as [width, data] pairs. */
  drawn(): { fill: string; strokes: [string, string][] } { return { fill: this.fill.join(''), strokes: [...this.strokes].map(([w, d]) => [w, d.join('')]) }; }
}

export interface IbomLine { refs: string[]; value: string; footprint: string; description: string }
export interface IbomOptions {
  /** The project's or the board's name, for the page's title. */
  title: string;
  /** The BOM's items as the project compiles them (model/bom bomItems): a part's value and description come from its item. A board alone gives its parts' comments. */
  items?: Record<string, string>[];
  /** Designators left out (not fitted in the variant the page is made for). */
  notFitted?: Set<string>;
  variant?: string;
  version: string;
  when?: Date;
}

interface Layer { fill: string; strokes: [string, string][] }
interface Part { ref: string; side: 'F' | 'B'; box: [number, number, number, number]; pads: Layer; pin1: [number, number] | null }
export interface IbomData {
  title: string; board: string; made: string; variant: string;
  /** The drawing's box in mils, y down, and the board's size in mm. */
  box: [number, number, number, number]; size: [number, number];
  outline: string;
  sides: Record<'F' | 'B', { pads: Layer; silk: Layer; tracks: Layer }>;
  parts: Part[];
  /** The lines of the bill: parts of one value and footprint together, by their indices among `parts`. */
  lines: { parts: number[]; value: string; footprint: string; description: string }[];
}

/** A designator's place in the natural order: C2 before C10, and letters before figures of the next. */
function byDesignator(a: string, b: string): number {
  const pa = /^(\D*)(\d*)(.*)$/.exec(a)!, pb = /^(\D*)(\d*)(.*)$/.exec(b)!;
  return pa[1]!.localeCompare(pb[1]!) || Number(pa[2] || 0) - Number(pb[2] || 0) || pa[3]!.localeCompare(pb[3]!);
}

/** What the page shows of a board: its drawing, its parts and the lines of its bill. */
export function ibomData(doc: PcbDocument, o: IbomOptions): IbomData {
  const notes = new Set<string>();
  const sideOf = new Map<number, 'F' | 'B'>(doc.components.map((c) => [c.index, c.layer === L.BOTTOM ? 'B' : 'F']));
  const draw = (layer: LayerId, keep: Parameters<typeof drawLayer>[3]['keep']): PathSink => {
    const sink = new PathSink();
    drawLayer(sink, doc, layer, { outlineOnMech1: false, notes, keep });
    return sink;
  };
  const whole = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const merge = (b: PathSink['box']) => { if (!Number.isFinite(b.minX)) return; whole.minX = Math.min(whole.minX, b.minX); whole.minY = Math.min(whole.minY, b.minY); whole.maxX = Math.max(whole.maxX, b.maxX); whole.maxY = Math.max(whole.maxY, b.maxY); };
  const side = (copper: LayerId, silk: LayerId) => {
    const pads = draw(copper, (p) => p.kind === 'pad'), ink = draw(silk, () => true), tracks = draw(copper, (p) => p.kind === 'track' || p.kind === 'arc' || p.kind === 'via');
    merge(pads.box); merge(ink.box);
    return { pads: pads.drawn(), silk: ink.drawn(), tracks: tracks.drawn() };
  };
  const sides = { F: side(L.TOP, L.TOP_OVERLAY), B: side(L.BOTTOM, L.BOTTOM_OVERLAY) };
  for (const p of doc.board.outline) { whole.minX = Math.min(whole.minX, p.x); whole.minY = Math.min(whole.minY, p.y); whole.maxX = Math.max(whole.maxX, p.x); whole.maxY = Math.max(whole.maxY, p.y); }
  // The board's edge, and the cut-outs through it (a panel's routed slots)
  const ring = (pts: Vec2[]): string => `M${pts.map((p) => `${f(p.x)},${f(-p.y)}`).join('L')}Z`;
  const cuts = doc.prims.filter((p) => p.kind === 'region' && p.boardCutout && p.outline.length >= 3).map((p) => ring((p as { outline: Vec2[] }).outline));
  const outline = doc.board.outline.length > 2 ? ring(doc.board.outline) + cuts.join('') : '';

  // Each part: its pads on its own side (a through-hole part's on both), the box round them, and where its first pad is
  const parts: Part[] = [];
  const fitted = doc.components.filter((c) => c.designator && !o.notFitted?.has(c.designator)).sort((a, b) => byDesignator(a.designator, b.designator));
  for (const c of fitted) {
    const s = sideOf.get(c.index)!;
    const sink = new PathSink();
    drawLayer(sink, doc, s === 'B' ? L.BOTTOM : L.TOP, { outlineOnMech1: false, notes, keep: (p) => p.kind === 'pad' && p.component === c.index });
    if (!Number.isFinite(sink.box.minX)) { const r = 20 * K; sink.box = { minX: c.at.x - r, minY: c.at.y - r, maxX: c.at.x + r, maxY: c.at.y + r }; }
    const first = doc.prims.find((p) => p.kind === 'pad' && p.component === c.index && (p.name === '1' || p.name === 'A1' || p.name === 'A'));
    parts.push({
      ref: c.designator, side: s, pads: sink.drawn(),
      box: [+f(sink.box.minX), +f(-sink.box.maxY), +f(sink.box.maxX), +f(-sink.box.minY)],
      pin1: first && first.kind === 'pad' ? [+f(first.at.x), +f(-first.at.y)] : null,
    });
  }

  // The bill's lines: parts of one value and one footprint together
  const item = new Map((o.items ?? []).map((it) => [it.Designator ?? '', it]));
  const comment = new Map<number, string>();
  for (const p of doc.prims) if (p.kind === 'text' && p.isComment && p.component >= 0) comment.set(p.component, p.text);
  const byRef = new Map(fitted.map((c) => [c.designator, c]));
  const groups = new Map<string, IbomData['lines'][number]>();
  parts.forEach((p, i) => {
    const c = byRef.get(p.ref)!, it = item.get(p.ref);
    const value = (it?.Comment ?? comment.get(c.index) ?? '').trim(), footprint = c.pattern || it?.Footprint || '', description = (it?.Description ?? '').trim();
    const key = `${value}\u0001${footprint}`;
    let g = groups.get(key);
    if (!g) { g = { parts: [], value, footprint, description }; groups.set(key, g); }
    g.parts.push(i);
  });
  const lines = [...groups.values()].sort((a, b) => byDesignator(parts[a.parts[0]!]!.ref, parts[b.parts[0]!]!.ref));

  const m = 60 * K; // a margin round the drawing
  const box: IbomData['box'] = Number.isFinite(whole.minX) ? [+f(whole.minX - m), +f(-whole.maxY - m), +f(whole.maxX + m), +f(-whole.minY + m)] : [0, 0, 1000, 1000];
  const xs = doc.board.outline.map((p) => p.x), ys = doc.board.outline.map((p) => p.y);
  const mm = (a: number[]) => (a.length ? +(((Math.max(...a) - Math.min(...a)) / K) * 0.0254).toFixed(2) : 0);
  const when = o.when ?? new Date();
  return {
    title: o.title, board: doc.name, variant: o.variant ?? '', made: `Konium Designer ${o.version}, ${when.toISOString().slice(0, 10)}`,
    box, size: [mm(xs), mm(ys)], outline, sides, parts, lines,
  };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The page's own style. Light or dark by the reader's setting, or by its button. */
const STYLE = `
:root { --bg: #f4f5f6; --panel: #ffffff; --line: #d3d7db; --text: #1c2126; --muted: #5d6871; --head: #e9ecef; --row: #eef4fb; --pick: #cfe3fa; --board: #ffffff; --edge: #4b5563; --pad: #b0863a; --silk: #5c6770; --track: #c9d3dc; --hot: #e03131; --done: #2f9e44; }
:root.dark { --bg: #14181c; --panel: #1b2026; --line: #323a43; --text: #e3e7ea; --muted: #9aa5ae; --head: #232a31; --row: #222b35; --pick: #24405f; --board: #10151a; --edge: #9aa5ae; --pad: #c9a24d; --silk: #aeb8c0; --track: #2f3944; --hot: #ff6b6b; --done: #51cf66; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { font: 14px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; background: var(--bg); color: var(--text); display: flex; flex-direction: column; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; padding: 8px 14px; background: var(--panel); border-bottom: 1px solid var(--line); }
header h1 { font-size: 17px; margin: 0; }
header .facts { color: var(--muted); font-size: 13px; }
header .grow { flex: 1; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.seg button, .tool { font: inherit; color: var(--text); background: var(--panel); border: 0; padding: 4px 11px; cursor: pointer; }
.seg button + button { border-left: 1px solid var(--line); }
.seg button[aria-pressed="true"] { background: var(--pick); font-weight: 600; }
.tool { border: 1px solid var(--line); border-radius: 6px; }
label.opt { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; }
main { flex: 1; min-height: 0; display: flex; }
#bom { width: 50%; min-width: 520px; display: flex; flex-direction: column; border-right: 1px solid var(--line); background: var(--panel); }
#find { margin: 8px; padding: 6px 9px; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; }
#rows { flex: 1; overflow: auto; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 13px; }
th { position: sticky; top: 0; background: var(--head); text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
td { padding: 5px 8px; border-bottom: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; }
td.n, th.n { text-align: right; }
td.c, th.c { text-align: center; }
th.c { width: 64px; }
th.c + th.c { width: 58px; }
th.no { width: 38px; }
th.q { width: 76px; }
th.val { width: 18%; }
th.fp { width: 25%; }
td small { display: none; color: var(--muted); }
tr.line { cursor: pointer; }
tr.line:hover { background: var(--row); }
tr.line.on { background: var(--pick); }
tr.line.placed td:not(.c) { color: var(--muted); }
tr.line.placed td.refs { text-decoration: line-through; }
#foot { padding: 6px 10px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; display: flex; gap: 14px; flex-wrap: wrap; }
#boards { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.view { flex: 1; min-height: 0; position: relative; background: var(--board); border-bottom: 1px solid var(--line); }
.view:last-child { border-bottom: 0; }
.view svg { position: absolute; left: 0; top: 24px; width: 100%; height: calc(100% - 24px); touch-action: none; }
.view .tag { position: absolute; left: 10px; top: 4px; font-size: 12px; color: var(--muted); pointer-events: none; }
.edge { fill: none; stroke: var(--edge); }
.pads { fill: var(--pad); stroke: var(--pad); }
.silk { fill: var(--silk); stroke: var(--silk); }
.tracks { fill: var(--track); stroke: var(--track); }
.s { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.part { fill: transparent; stroke: none; cursor: pointer; pointer-events: all; }
.lit .pads2 { fill: var(--hot); stroke: var(--hot); }
.lit .box { stroke: var(--hot); }
.lit circle { fill: var(--hot); }
.gone { display: none; }
@media (max-width: 1000px) { main { flex-direction: column; } #bom { width: auto; min-width: 0; max-height: 50%; border-right: 0; border-bottom: 1px solid var(--line); } }
@media (max-width: 600px) { .no, .fp { display: none; } td small { display: block; } header .facts { font-size: 12px; } }
@media print { header .seg, header .tool, header label, #find { display: none; } body { background: #fff; } #rows { overflow: visible; } }
`;

/**
 * The page's script: Konium Designer's own. Its data is the board (ibomData), which lies in the
 * page as a block of JSON that the browser does not run; the bill's ticks are kept in this
 * browser under the board's name. The page's policy lets this script alone run (core/reportHtml).
 */
const SCRIPT = `
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var D = JSON.parse($('data').textContent), NS = 'http://www.w3.org/2000/svg';
  var el = function (name, attrs, parent) { var e = document.createElementNS(NS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  var KEY = 'konium-ibom:' + D.board + ':' + D.title;
  var kept = {}; try { kept = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { kept = {}; }
  var keep = function () { try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch (e) { /* a browser that keeps nothing: the ticks last while the page is open */ } };
  var state = { view: kept.view || (D.parts.some(function (p) { return p.side === 'B'; }) ? 'FB' : 'F'), tracks: !!kept.tracks, dark: kept.dark === undefined ? matchMedia('(prefers-color-scheme: dark)').matches : !!kept.dark, line: -1, find: '' };
  var ticks = kept.ticks || {};
  var idOf = function (l) { return l.value + '|' + l.footprint; };

  // The drawing of one side: its layers, then a group for each part to light and to click
  function layer(parent, cls, data) {
    var g = el('g', { 'class': cls }, parent);
    if (data.fill) el('path', { d: data.fill, 'fill-rule': 'evenodd', stroke: 'none' }, g);
    data.strokes.forEach(function (s) { el('path', { d: s[1], 'class': 's', 'stroke-width': s[0] }, g); });
    return g;
  }
  var views = {};
  function build(side) {
    var host = $('view' + side), svg = el('svg', {}, host), back = side === 'B';
    var w = D.box[2] - D.box[0], h = D.box[3] - D.box[1];
    // The back is seen from the back: mirrored left to right
    var root = el('g', back ? { transform: 'translate(' + (D.box[0] + D.box[2]) + ',0) scale(-1,1)' } : {}, svg);
    if (D.outline) el('path', { d: D.outline, 'class': 'edge', 'stroke-width': Math.max(w, h) / 500 }, root);
    var tracks = layer(root, 'tracks', D.sides[side].tracks);
    layer(root, 'pads', D.sides[side].pads);
    layer(root, 'silk', D.sides[side].silk);
    var parts = el('g', {}, root);
    D.parts.forEach(function (p, i) {
      if (p.side !== side) return;
      var g = el('g', { 'data-i': i }, parts), pad = Math.max(w, h) / 300;
      var lit = layer(g, 'pads2', p.pads); lit.setAttribute('fill', 'none'); lit.setAttribute('stroke', 'none');
      el('rect', { 'class': 'box', x: p.box[0] - pad, y: p.box[1] - pad, width: p.box[2] - p.box[0] + 2 * pad, height: p.box[3] - p.box[1] + 2 * pad, 'stroke-width': pad * 1.2, rx: pad, fill: 'none', stroke: 'none' }, g);
      if (p.pin1) el('circle', { cx: p.pin1[0], cy: p.pin1[1], r: pad * 1.6, fill: 'none' }, g);
      var hit = el('rect', { 'class': 'part', x: p.box[0] - pad, y: p.box[1] - pad, width: p.box[2] - p.box[0] + 2 * pad, height: p.box[3] - p.box[1] + 2 * pad }, g);
      var title = el('title', {}, hit); title.textContent = p.ref;
      p.g = g;
    });
    var v = { svg: svg, tracks: tracks, box: [D.box[0], D.box[1], w, h] };
    var show = function () { svg.setAttribute('viewBox', v.box.join(' ')); };
    show();
    // The wheel zooms about the pointer, a drag moves, a double click shows the whole board again
    var zoom = function (x, y, k) {
      var r = svg.getBoundingClientRect(), s = Math.max(v.box[2] / r.width, v.box[3] / r.height);
      var px = v.box[0] + v.box[2] / 2 + (x - r.left - r.width / 2) * s, py = v.box[1] + v.box[3] / 2 + (y - r.top - r.height / 2) * s;
      var nw = Math.min(w * 1.5, Math.max(w / 60, v.box[2] * k)), kk = nw / v.box[2];
      v.box = [px - (px - v.box[0]) * kk, py - (py - v.box[1]) * kk, nw, v.box[3] * kk];
      show();
    };
    svg.addEventListener('wheel', function (e) { e.preventDefault(); zoom(e.clientX, e.clientY, e.deltaY > 0 ? 1.2 : 1 / 1.2); }, { passive: false });
    // One finger or the mouse drags; two fingers zoom about the point between them
    var drag = null, down = {}, apart = 0;
    var fingers = function () { return Object.keys(down).map(function (k) { return down[k]; }); };
    var spread = function (f) { return Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y); };
    svg.addEventListener('pointerdown', function (e) {
      down[e.pointerId] = { x: e.clientX, y: e.clientY };
      var f = fingers();
      if (f.length === 2) { apart = spread(f); if (drag) drag.moved = true; }
      else drag = { x: e.clientX, y: e.clientY, moved: false };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', function (e) {
      if (!down[e.pointerId]) return;
      down[e.pointerId] = { x: e.clientX, y: e.clientY };
      var f = fingers();
      if (f.length === 2) {
        var d = spread(f);
        if (apart > 0 && d > 0) zoom((f[0].x + f[1].x) / 2, (f[0].y + f[1].y) / 2, apart / d);
        apart = d;
        return;
      }
      if (!drag) return;
      var r = svg.getBoundingClientRect(), s = Math.max(v.box[2] / r.width, v.box[3] / r.height);
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) drag.moved = true;
      v.box[0] -= (e.clientX - drag.x) * s; v.box[1] -= (e.clientY - drag.y) * s; drag.x = e.clientX; drag.y = e.clientY;
      show();
    });
    svg.addEventListener('pointercancel', function (e) { delete down[e.pointerId]; drag = null; });
    svg.addEventListener('pointerup', function (e) {
      delete down[e.pointerId];
      if (fingers().length) { drag = null; return; }
      var moved = drag && drag.moved; drag = null;
      if (moved) return;
      var g = document.elementFromPoint(e.clientX, e.clientY); g = g && g.closest ? g.closest('g[data-i]') : null;
      if (g) pick(lineOf(Number(g.getAttribute('data-i'))), true);
    });
    svg.addEventListener('dblclick', function () { v.box = [D.box[0], D.box[1], w, h]; show(); });
    views[side] = v;
  }

  var lineOf = function (part) { for (var i = 0; i < D.lines.length; i++) if (D.lines[i].parts.indexOf(part) >= 0) return i; return -1; };
  var sidesOf = function (l) { var s = {}; l.parts.forEach(function (i) { s[D.parts[i].side] = true; }); return s; };
  var shown = function (l) { var s = sidesOf(l); return state.view === 'FB' || s[state.view]; };

  // The bill: a row for each line
  var rows = [];
  function table() {
    var body = $('lines'); body.textContent = '';
    rows = D.lines.map(function (l, n) {
      var tr = document.createElement('tr'); tr.className = 'line';
      var t = ticks[idOf(l)] || {};
      var box = function (what, label) {
        var td = document.createElement('td'); td.className = 'c';
        var c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!t[what]; c.setAttribute('aria-label', label + ', ' + (l.value || l.footprint));
        c.addEventListener('click', function (e) { e.stopPropagation(); });
        c.addEventListener('change', function () { var k = idOf(l); ticks[k] = ticks[k] || {}; ticks[k][what] = c.checked; kept.ticks = ticks; keep(); tr.classList.toggle('placed', !!ticks[k].placed); tally(); });
        td.appendChild(c); tr.appendChild(td);
      };
      box('sourced', 'Sourced'); box('placed', 'Placed');
      var cell = function (text, cls) { var td = document.createElement('td'); if (cls) td.className = cls; td.textContent = text; tr.appendChild(td); return td; };
      cell(String(n + 1), 'n no');
      cell(l.parts.map(function (i) { return D.parts[i].ref; }).join(', '), 'refs');
      // (a narrow screen has no room for the footprint's column: it goes under the value there)
      var under = document.createElement('small'); under.textContent = l.footprint; cell(l.value).appendChild(under);
      cell(l.footprint, 'fp'); cell(String(l.parts.length), 'n');
      if (l.description) tr.title = l.description;
      tr.classList.toggle('placed', !!t.placed);
      tr.addEventListener('mouseenter', function () { light(n); });
      tr.addEventListener('mouseleave', function () { light(state.line); });
      tr.addEventListener('click', function () { pick(n === state.line ? -1 : n, false); });
      body.appendChild(tr);
      return tr;
    });
  }
  function light(n) {
    D.parts.forEach(function (p) { if (p.g) p.g.classList.remove('lit'); });
    if (n >= 0) D.lines[n].parts.forEach(function (i) { var p = D.parts[i]; if (p.g) p.g.classList.add('lit'); });
  }
  function pick(n, scroll) {
    state.line = n;
    rows.forEach(function (tr, i) { tr.classList.toggle('on', i === n); });
    light(n);
    if (scroll && n >= 0) rows[n].scrollIntoView({ block: 'nearest' });
  }
  function filter() {
    var q = state.find.toLowerCase(), seen = 0;
    D.lines.forEach(function (l, n) {
      var text = (l.parts.map(function (i) { return D.parts[i].ref; }).join(' ') + ' ' + l.value + ' ' + l.footprint + ' ' + l.description).toLowerCase();
      var ok = shown(l) && (!q || text.indexOf(q) >= 0);
      rows[n].classList.toggle('gone', !ok);
      if (ok) seen++;
    });
    $('count').textContent = seen + ' of ' + D.lines.length + ' lines';
  }
  function tally() {
    var placed = 0, sourced = 0, all = 0;
    D.lines.forEach(function (l) { var t = ticks[idOf(l)] || {}; all += l.parts.length; if (t.placed) placed += l.parts.length; if (t.sourced) sourced += l.parts.length; });
    $('tally').textContent = 'Sourced ' + sourced + ' of ' + all + ' parts, placed ' + placed + ' of ' + all;
  }
  function apply() {
    document.documentElement.classList.toggle('dark', state.dark);
    ['F', 'FB', 'B'].forEach(function (v) { $('v' + v).setAttribute('aria-pressed', String(state.view === v)); });
    $('viewF').classList.toggle('gone', state.view === 'B');
    $('viewB').classList.toggle('gone', state.view === 'F');
    $('tracks').checked = state.tracks;
    ['F', 'B'].forEach(function (s) { views[s].tracks.classList.toggle('gone', !state.tracks); });
    kept.view = state.view; kept.tracks = state.tracks; kept.dark = state.dark; keep();
    filter();
  }

  build('F'); build('B'); table(); tally();
  ['F', 'FB', 'B'].forEach(function (v) { $('v' + v).addEventListener('click', function () { state.view = v; apply(); }); });
  $('tracks').addEventListener('change', function () { state.tracks = $('tracks').checked; apply(); });
  $('dark').addEventListener('click', function () { state.dark = !state.dark; apply(); });
  $('find').addEventListener('input', function () { state.find = $('find').value; filter(); });
  document.addEventListener('keydown', function (e) {
    if (e.target === $('find') && e.key !== 'Escape') return;
    if (e.key === 'Escape') { $('find').value = ''; state.find = ''; filter(); pick(-1, false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    var step = e.key === 'ArrowDown' ? 1 : -1, n = state.line;
    for (var i = 0; i < rows.length; i++) { n = (n + step + rows.length) % rows.length; if (!rows[n].classList.contains('gone')) break; }
    pick(n, true);
  });
  apply();
})();
`;

/** The interactive BOM of a board, as one HTML file. */
export function interactiveBom(doc: PcbDocument, o: IbomOptions): string {
  const d = ibomData(doc, o);
  const fronts = d.parts.filter((p) => p.side === 'F').length;
  // (the data as a block of its own that is not run, with nothing in it that could end the element early)
  const seps = new RegExp(`[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, 'g');
  const json = JSON.stringify(d).replace(/</g, '\\u003c').replace(seps, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">${ownScriptOnly(SCRIPT)}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${esc(d.made)}">
<title>${esc(d.title)}: interactive BOM</title>
<style>${STYLE}</style>
</head>
<body>
<header>
  <h1>${esc(d.title)}</h1>
  <span class="facts">${esc(d.board)}${d.variant ? `, variant ${esc(d.variant)}` : ''}: ${d.size[0]} x ${d.size[1]} mm, ${d.parts.length} parts (${fronts} on the front, ${d.parts.length - fronts} on the back) in ${d.lines.length} lines. ${esc(d.made)}.</span>
  <span class="grow"></span>
  <span class="seg" role="group" aria-label="Sides shown"><button type="button" id="vF">Front</button><button type="button" id="vFB">Both</button><button type="button" id="vB">Back</button></span>
  <label class="opt"><input type="checkbox" id="tracks">Tracks</label>
  <button type="button" class="tool" id="dark">Light or dark</button>
</header>
<main>
  <section id="bom">
    <input id="find" type="search" placeholder="Find a designator, value or footprint" aria-label="Find in the bill">
    <div id="rows"><table>
      <thead><tr><th class="c">Sourced</th><th class="c">Placed</th><th class="n no">#</th><th>Designators</th><th class="val">Value</th><th class="fp">Footprint</th><th class="n q">Quantity</th></tr></thead>
      <tbody id="lines"></tbody>
    </table></div>
    <div id="foot"><span id="count"></span><span id="tally"></span></div>
  </section>
  <section id="boards">
    <div class="view" id="viewF"><span class="tag">Front</span></div>
    <div class="view" id="viewB"><span class="tag">Back, seen from the back</span></div>
  </section>
</main>
<script type="application/json" id="data">${json}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
