/**
 * A board as GenCAD 1.4 (.cad), what test and assembly systems read: the board's edge and cutouts, the pads
 * and what they are on each layer (copper, solder mask, paste), each footprint once from the top with its
 * outline, height and pins, the parts placed, their kinds, the nets with their pins, and the tracks, arcs,
 * vias, planes and free pads of each net; holes with no copper as mechanical ones.
 *
 * Lengths are inches (other units are read by few), Y up, angles anticlockwise, arcs anticlockwise from the
 * first end to the second. A part on the lower side has its shape reflected across its X axis and then turned
 * (MIRRORX), as here, and FLIP, which takes its pads to the other side's layers.
 */
import type { Vec2 } from '../core/geom';
import { L, isPlane, layerName, type LayerId } from '../model/layers';
import { NO_NET, type PadStackLayer, type PcbDocument, type PcbPad, type PcbPrim, type PolyVertex } from '../model/pcb';
import { pcbComment } from '../model/pcbEco';
import { readStack, stackThickness } from '../model/pcbStack';
import { componentHeight } from '../model/drcMore';
import { APP_VERSION } from '../platform/distribution';
import { pasteMask, solderMask } from './gerber/gerber';
import type { ExportProject, ExportResult } from './exporters';
import type { ImportMessage } from './importers';

const INCH = 1e7;
const n = (v: number): string => { const r = Math.round((v / INCH) * 1e6) / 1e6; return String(Object.is(r, -0) ? 0 : r); };
const norm = (a: number): number => ((a % 360) + 360) % 360, deg = (a: number): string => { const r = Math.round(norm(a) * 1e5) / 1e5; return String(r === 360 ? 0 : r); };
/** A name: in quotes, with none inside it, and no end of line. */
const q = (s: string): string => `"${s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ')}"`;
const xy = (p: Vec2): string => `${n(p.x)} ${n(p.y)}`, at = (c: Vec2, r: number, d: number): Vec2 => ({ x: c.x + r * Math.cos((d * Math.PI) / 180), y: c.y + r * Math.sin((d * Math.PI) / 180) });
const line = (a: Vec2, b: Vec2): string => `LINE ${xy(a)} ${xy(b)}`, arc = (c: Vec2, r: number, from: number, to: number): string => (norm(to - from) < 1e-6 ? `CIRCLE ${xy(c)} ${n(r)}` : `ARC ${xy(at(c, r, from))} ${xy(at(c, r, to))} ${xy(c)}`);
const closed = (p: Vec2[]): string[] => p.map((a, i) => line(a, p[(i + 1) % p.length]!));

/** Nothing, as a pad's copper on a layer. */
const some = (s: { w: number; h: number }): boolean => s.w > 0 && s.h > 0;
const free = (i: number): boolean => i < 0 || i === NO_NET || i === 0xffff;

export interface GencadResult { text: string; warnings: string[]; stats: { parts: number; shapes: number; nets: number; tracks: number; vias: number } }

export function exportGencadText(doc: PcbDocument, name: string): GencadResult {
  const tally = new Map<string, number>(), note = (w: string): void => { tally.set(w, (tally.get(w) ?? 0) + 1); };
  const O = doc.board.origin, P = (p: Vec2): Vec2 => ({ x: p.x - O.x, y: p.y - O.y });
  const stack = doc.board.copperStack.length >= 2 ? doc.board.copperStack : [L.TOP, L.BOTTOM], layerAt = (i: number): string => (i === 0 ? 'TOP' : i === stack.length - 1 ? 'BOTTOM' : `INNER${i}`), nameOf = new Map<LayerId, string>(stack.map((l, i) => [l, layerAt(i)]));
  const netName = (i: number): string => (free(i) ? '' : doc.nets[i]?.name ?? '');

  /* ── pads: a shape once, whatever it is on ── */
  const pads = new Map<string, { name: string; text: string[] }>();
  const padOf = (s: PadStackLayer, hole: number): string => {
    const w = s.w, h = s.h, body: string[] = []; let kind = 'POLYGON';
    const corner = s.shape === 'round' ? Math.min(w, h) / 2 : s.shape === 'roundrect' ? ((Math.min(w, h) / 2) * Math.min(100, s.cornerPct)) / 100 : 0;
    if (s.shape === 'round' && Math.abs(w - h) < 2) { kind = 'ROUND'; body.push(`CIRCLE 0 0 ${n(w / 2)}`); } else if (s.shape === 'octagon') { kind = 'OCTAGON'; const c = Math.min(w, h) / 4, x = w / 2, y = h / 2; body.push(...closed([[x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c], [-x + c, -y], [x - c, -y]].map(([a, b]) => ({ x: a!, y: b! })))); } else if (corner < 1) { kind = 'RECTANGULAR'; body.push(`RECTANGLE ${n(-w / 2)} ${n(-h / 2)} ${n(w)} ${n(h)}`); } else {
      if (s.shape === 'round') kind = 'FINGER';
      const x = w / 2 - corner, y = h / 2 - corner;
      ([[x, -y, -90], [x, y, 0], [-x, y, 90], [-x, -y, 180]] as const).forEach(([cx, cy, d], i, l) => { const c = { x: cx, y: cy }, [ex, ey, ed] = l[(i + 1) % 4]!, a = at(c, corner, d + 90), b = at({ x: ex, y: ey }, corner, ed); body.push(arc(c, corner, d, d + 90)); if (Math.hypot(a.x - b.x, a.y - b.y) > 1) body.push(line(a, b)); });
    }
    const key = `${kind} ${n(hole)}\n${body.join('\n')}`, had = pads.get(key);
    if (had) return had.name;
    const made = `P${pads.size + 1}`;
    pads.set(key, { name: made, text: [`PAD ${made} ${kind} ${n(hole)}`, ...body] });
    return made;
  };
  const stacks = new Map<string, { name: string; text: string[] }>();
  const stackOf = (hole: number, on: [string, PadStackLayer][]): string => {
    const body = on.filter(([, s]) => some(s)).map(([l, s]) => `PAD ${padOf(s, hole)} ${l} 0 0`), key = `${n(hole)}\n${body.join('\n')}`, had = stacks.get(key);
    if (had) return had.name;
    const made = `S${stacks.size + 1}`;
    stacks.set(key, { name: made, text: [`PADSTACK ${made} ${n(hole)}`, ...body] });
    return made;
  };
  const grown = (s: PadStackLayer, by: number): PadStackLayer => ({ ...s, w: s.w + 2 * by, h: s.h + 2 * by, ...(s.shape === 'rect' ? {} : { cornerPct: s.cornerPct }) });
  /** A pad as it is on each layer; `flip`: seen from its part's own side. */
  const padStack = (p: PcbPad, flip = false): string => {
    const through = p.layer === L.MULTI, on: [string, PadStackLayer][] = [], turn = (l: string): string => (!flip ? l : l.endsWith('TOP') ? l.replace('TOP', 'BOTTOM') : l.endsWith('BOTTOM') ? l.replace('BOTTOM', 'TOP') : l), gone = (l: LayerId): boolean => !!p.removed && (p.removed & (1 << (l - 1))) !== 0;
    // (the bare hole of a pad with no copper round it)
    const shape = (s: PadStackLayer): PadStackLayer => (through && s.w <= p.hole && s.h <= p.hole ? { ...s, w: 0, h: 0 } : s);
    if (through) stack.forEach((l, i) => { if (!isPlane(l) && !gone(l)) on.push([turn(layerAt(i)), shape(i === 0 ? p.top : i === stack.length - 1 ? p.bot : p.inner?.[l - L.MID1] ?? p.mid)]); }); else on.push([turn(p.layer === L.BOTTOM ? 'BOTTOM' : 'TOP'), p.top]);
    for (const top of [true, false]) {
      if (!through && top !== (p.layer !== L.BOTTOM)) continue;
      const s = through && !top ? p.bot : p.top, m = solderMask(doc, p, top);
      if (m !== null && s.w + 2 * m > 0 && s.h + 2 * m > 0) on.push([turn(top ? 'SOLDERMASK_TOP' : 'SOLDERMASK_BOTTOM'), grown(s, m)]);
      if (!through) { const e = pasteMask(doc, p); if (s.w + 2 * e > 0 && s.h + 2 * e > 0) on.push([turn(top ? 'SOLDERPASTE_TOP' : 'SOLDERPASTE_BOTTOM'), grown(s, e)]); }
    }
    if (p.slot && p.slot.length > p.hole + 1) note('Slots written as holes of their width: GenCAD has no slots');
    return stackOf(p.hole, on);
  };

  /* ── parts: a footprint once for each set of pads it has ── */
  const byPart = new Map<number, number[]>(), nodes = new Map<number, Set<string>>();
  doc.prims.forEach((p, i) => { if ('component' in p && !free(p.component)) (byPart.get(p.component) ?? byPart.set(p.component, []).get(p.component)!).push(i); });
  const shapes = new Map<string, { name: string; text: string[] }>(), used = new Set<string>(), refs = new Set<string>(), components: string[] = [], devices = new Map<string, { name: string; text: string[] }>(), mech: string[] = [];
  let parts = 0;
  const unique = (base: string, taken: Set<string>): string => { let s = base; for (let k = 2; taken.has(s.toLowerCase()); k++) s = `${base}_${k}`; taken.add(s.toLowerCase()); return s; };
  for (const c of doc.components) {
    const list = byPart.get(c.index) ?? [], own = list.map((i) => doc.prims[i]!), flip = c.layer === L.BOTTOM, g = (-c.rotation * Math.PI) / 180, cs = Math.cos(g), sn = Math.sin(g);
    /** From the board to the footprint seen from its own side. */
    const local = (p: Vec2): Vec2 => { const x = p.x - c.at.x, y = p.y - c.at.y, u = x * cs - y * sn, v = x * sn + y * cs; return { x: Math.round(u), y: Math.round(flip ? -v : v) }; }, angle = (a: number): number => (flip ? c.rotation - a : a - c.rotation);
    // (the parts of a design's channels may share a designator: a name is one part's here)
    const ref = unique(c.designator || c.pattern || 'Part', refs), pins: string[] = [], names = new Map<string, number>(); let th = false;
    if (c.designator && ref !== c.designator) note('Parts with the designator of another numbered on');
    for (const p of own) {
      if (p.kind !== 'pad') continue;
      if (p.layer === L.MULTI && p.hole > 0 && !p.plated && p.top.w <= p.hole && p.top.h <= p.hole && !p.name) { mech.push(`HOLE ${xy(P(p.at))} ${n(p.hole)}`); continue; }
      const k = names.get(p.name) ?? 0, pin = p.name || `none${k ? `_${k}` : ''}`;
      names.set(p.name, k + 1);
      if (p.layer === L.MULTI) th = true;
      if (p.shapeKeys?.length) note('Pads of a shape of their own written as the pad inside it');
      pins.push(`PIN ${q(pin)} ${padStack(p, flip)} ${xy(local(p.at))} ${p.layer === L.MULTI ? 'ALL' : (p.layer === L.BOTTOM) === flip ? 'TOP' : 'BOTTOM'} ${deg(angle(p.rotation))} 0`);
      if (p.name && !free(p.net)) (nodes.get(p.net) ?? nodes.set(p.net, new Set()).get(p.net)!).add(`NODE ${q(ref)} ${q(pin)}`);
    }
    const silk = flip ? L.BOTTOM_OVERLAY : L.TOP_OVERLAY, art: string[] = [];
    for (const p of own) {
      if (p.kind === 'track' && p.layer === silk) art.push(line(local(p.a), local(p.b)));
      else if (p.kind === 'arc' && p.layer === silk) art.push(flip ? arc(local(p.c), p.r, angle(p.end), angle(p.start)) : arc(local(p.c), p.r, angle(p.start), angle(p.end)));
    }
    if (!art.length) { const b = own.flatMap((p) => (p.kind === 'pad' ? [[local(p.at), Math.max(p.top.w, p.top.h) / 2] as const] : [])); if (b.length) { const x0 = Math.min(...b.map(([p, r]) => p.x - r)), y0 = Math.min(...b.map(([p, r]) => p.y - r)); art.push(`RECTANGLE ${n(x0)} ${n(y0)} ${n(Math.max(...b.map(([p, r]) => p.x + r)) - x0)} ${n(Math.max(...b.map(([p, r]) => p.y + r)) - y0)}`); } }
    const high = componentHeight(doc, c.index, list), body = [...art, ...(pins.length ? [`INSERT ${th ? 'TH' : 'SMD'}`] : []), ...(high > 0 ? [`HEIGHT ${n(high)}`] : []), ...pins], key = `${c.pattern.toLowerCase()}\n${body.join('\n')}`;
    let shape = shapes.get(key)?.name;
    if (!shape) { shape = unique(c.pattern || c.designator || 'Shape', used); shapes.set(key, { name: shape, text: [`SHAPE ${q(shape)}`, ...body] }); }
    const value = pcbComment(doc, c.index)?.trim() ?? '', part = c.bag.get('SOURCELIBREFERENCE')?.trim() || value || c.pattern, about = c.bag.get('SOURCEDESCRIPTION')?.trim() ?? '', kind = `${part}\n${value}\n${c.pattern}`;
    let device = devices.get(kind)?.name;
    if (!device) { device = `D${devices.size + 1} ${part}`; devices.set(kind, { name: device, text: [`DEVICE ${q(device)}`, `PART ${q(part)}`, ...(value ? [`VALUE ${q(value)}`] : []), `PACKAGE ${q(c.pattern)}`, ...(about ? [`DESC ${q(about)}`] : [])] }); }
    components.push(`COMPONENT ${q(ref)}`, `DEVICE ${q(device)}`, `PLACE ${xy(P(c.at))}`, `LAYER ${flip ? 'BOTTOM' : 'TOP'}`, `ROTATION ${deg(c.rotation)}`, `SHAPE ${q(shape)} ${flip ? 'MIRRORX FLIP' : '0 0'}`);
    parts++;
  }

  /* ── routes: what each net has on each layer ── */
  const widths = new Set<number>(), routes = new Map<number, Map<string, string[]>>(), loose = new Map<number, string[]>(), sets = new Map<string, string>(); let tracks = 0, vias = 0, tests = 0;
  const trackName = (w: number): string => { widths.add(w); return `W${n(w).replace('.', '_')}`; };
  const onLayer = (net: number, layer: string, width: number, s: string): void => { const m = routes.get(net) ?? routes.set(net, new Map()).get(net)!, k = `TRACK ${trackName(width)}\nLAYER ${layer}`; (m.get(k) ?? m.set(k, []).get(k)!).push(s); };
  const other = (net: number, ...s: string[]): void => { (loose.get(net) ?? loose.set(net, []).get(net)!).push(...s); };
  /** Where a via goes: right through, or the layers it joins as a set of their own. */
  const span = (a: LayerId, b: LayerId): string => {
    const i = Math.max(0, stack.indexOf(a)), j = stack.indexOf(b) < 0 ? stack.length - 1 : stack.indexOf(b), [lo, hi] = i < j ? [i, j] : [j, i];
    if (lo === 0 && hi === stack.length - 1) return 'ALL';
    const k = `${lo}-${hi}`;
    if (!sets.has(k)) sets.set(k, `LAYERSET${sets.size + 1}`);
    return sets.get(k)!;
  };
  for (const p of doc.prims) {
    if ('keepout' in p && p.keepout) continue;
    if (p.kind === 'via') {
      const lo = stack.indexOf(p.layerStart), hi = stack.indexOf(p.layerEnd), i0 = Math.max(0, Math.min(lo, hi)), i1 = Math.max(lo, hi) < 0 ? stack.length - 1 : Math.max(lo, hi), round = (d: number): PadStackLayer => ({ w: d, h: d, shape: 'round', cornerPct: 0 }), on: [string, PadStackLayer][] = [];
      stack.forEach((l, i) => { if (i >= i0 && i <= i1 && !isPlane(l) && !(p.removed && p.removed & (1 << (l - 1)))) on.push([layerAt(i), round(p.layerDiameters?.[l - 1] || p.diameter)]); });
      for (const top of [true, false]) { if (top ? i0 > 0 : i1 < stack.length - 1) continue; const m = solderMask(doc, p, top); if (m !== null && p.diameter + 2 * m > 0) on.push([top ? 'SOLDERMASK_TOP' : 'SOLDERMASK_BOTTOM', round(p.diameter + 2 * m)]); }
      other(p.net, `VIA ${stackOf(p.hole, on)} ${xy(P(p.at))} ${span(p.layerStart, p.layerEnd)} ${n(p.hole)} V${++vias}`);
      continue;
    }
    if (p.kind === 'pad') {
      if (!free(p.component)) continue;
      if (p.hole > 0 && !p.plated && p.top.w <= p.hole && p.top.h <= p.hole) mech.push(`HOLE ${xy(P(p.at))} ${n(p.hole)}`); else other(p.net, `TESTPAD ${padStack(p)} ${xy(P(p.at))} ${deg(p.rotation)} 0 TP${++tests}`);
      continue;
    }
    if (p.kind !== 'track' && p.kind !== 'arc' && p.kind !== 'region' && p.kind !== 'fill') continue;
    const layer = nameOf.get(p.layer);
    if (!layer || !free((p as { polygon?: number }).polygon ?? NO_NET)) continue;
    if (p.kind === 'track') { onLayer(p.net, layer, p.width, line(P(p.a), P(p.b))); tracks++; } else if (p.kind === 'arc') { onLayer(p.net, layer, p.width, arc(P(p.c), p.r, p.start, p.end)); tracks++; } else if (p.kind === 'fill') other(p.net, `LAYER ${layer}`, `PLANE A${++tests}`, ...closed(corners(p).map(P)));
    else if (!p.regionKind && !p.boardCutout) { other(p.net, `LAYER ${layer}`, `PLANE A${++tests}`, ...closed(p.outline.map(P))); if (p.holes.length) note('Holes in areas of copper left out: a GenCAD plane is its edge'); }
  }
  let pours = 0;
  for (const g of doc.polygons) { const layer = nameOf.get(g.layer); if (!layer || (g.type && !/^polygon$/i.test(g.type)) || g.outline.length < 3) continue; pours++; other(g.net, `LAYER ${layer}`, `PLANE G${g.index + 1}`, ...closed(g.outline.map(P))); }
  if (pours) note('Polygon pours written as their outlines, not the copper they are poured with');

  /* ── the file ── */
  const vs: PolyVertex[] = doc.board.vertices.length ? doc.board.vertices : doc.board.outline.map((p) => ({ p })), edge = vs.map((v, i) => { const e = vs[(i + 1) % vs.length]!.p; return v.arc ? along(P(v.p), P(e), P(v.arc.c), v.arc) : line(P(v.p), P(e)); });
  const cuts = doc.prims.flatMap((p) => (p.kind === 'region' && p.boardCutout ? [p.outline] : [])), thick = stackThickness(doc.board.bag ? readStack(doc.board.bag, stack) : []), section = (s: string, l: string[]): string[] => [`$${s}`, ...l, `$END${s}`, ''];
  if (!edge.length) note('No board shape: no edge in the file');
  const routed = [...new Set([...routes.keys(), ...loose.keys()])].sort((a, b) => a - b), text = [
    ...section('HEADER', ['GENCAD 1.4', `USER ${q(`Konium Designer ${APP_VERSION}`)}`, `DRAWING ${q(name)}`, 'REVISION "1"', 'UNITS INCH', 'ORIGIN 0 0', 'INTERTRACK 0']),
    ...section('BOARD', [...(thick ? [`THICKNESS ${n(thick)}`] : []), ...edge, ...cuts.flatMap((c, i) => [`CUTOUT C${i + 1}`, ...closed(c.map(P))])]),
    ...section('PADS', [...pads.values()].flatMap((p) => p.text)),
    ...section('PADSTACKS', [...stacks.values()].flatMap((p) => p.text)),
    ...section('ARTWORKS', []),
    ...section('SHAPES', [...shapes.values()].flatMap((p) => p.text)),
    ...section('COMPONENTS', components),
    ...section('DEVICES', [...devices.values()].flatMap((p) => p.text)),
    ...section('SIGNALS', doc.nets.flatMap((x) => [`SIGNAL ${q(x.name)}`, ...(nodes.get(x.index) ?? [])])),
    ...section('TRACKS', [...widths].sort((a, b) => a - b).map((w) => `TRACK ${trackName(w)} ${n(w)}`)),
    ...section('LAYERS', [...stack.map((l, i) => `DEFINE ${layerAt(i)} ${q(doc.board.layerNames.get(l) ?? layerName(l))}`), ...[...sets].flatMap(([k, s]) => { const [a, b] = k.split('-').map(Number); return [`LAYERSET ${s}`, ...stack.flatMap((_, i) => (i >= a! && i <= b! ? [`LAYER ${layerAt(i)}`] : []))]; })]),
    ...section('ROUTES', routed.flatMap((i) => [`ROUTE ${q(netName(i))}`, ...[...(routes.get(i) ?? [])].flatMap(([k, l]) => [k, ...l]), ...(loose.get(i) ?? [])])),
    ...section('MECH', mech),
  ].join('\r\n');
  return { text, warnings: [...tally].map(([k, c]) => (c > 1 ? `${k} (${c})` : k)), stats: { parts, shapes: shapes.size, nets: doc.nets.length, tracks, vias } };
}

/** An edge's arc from one corner to the next, its ends given so that it runs anticlockwise. */
function along(a: Vec2, b: Vec2, c: Vec2, v: { sa: number }): string {
  const from = (Math.atan2(a.y - c.y, a.x - c.x) * 180) / Math.PI, ccw = Math.abs(norm(from - v.sa + 180) - 180) < 0.5, [s, e] = ccw ? [a, b] : [b, a];
  return Math.hypot(a.x - b.x, a.y - b.y) < 1 ? `CIRCLE ${xy(c)} ${n(Math.hypot(a.x - c.x, a.y - c.y))}` : `ARC ${xy(s)} ${xy(e)} ${xy(c)}`;
}
function corners(p: Extract<PcbPrim, { kind: 'fill' }>): Vec2[] {
  const c = { x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 }, w = Math.abs(p.b.x - p.a.x) / 2, h = Math.abs(p.b.y - p.a.y) / 2, r = (p.rotation * Math.PI) / 180;
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({ x: c.x + x! * Math.cos(r) - y! * Math.sin(r), y: c.y + x! * Math.sin(r) + y! * Math.cos(r) }));
}

/** Export Wizard › GenCAD: the board as a .cad. */
export function exportGencad(p: ExportProject): ExportResult {
  const name = p.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'Project', messages: ImportMessage[] = [];
  if (!p.board) return { files: [], messages: [{ level: 'error', source: name, message: 'Nothing to export: a GenCAD file is a board, and the project has none' }] };
  const r = exportGencadText(p.board, name);
  messages.push({ level: 'info', source: name, message: `GenCAD: ${r.stats.parts} components of ${r.stats.shapes} shapes, ${r.stats.nets} nets, ${r.stats.tracks} tracks and ${r.stats.vias} vias` });
  for (const w of r.warnings) messages.push({ level: 'warn', source: name, message: w });
  return { files: [{ path: `${name}/${name}.cad`, bytes: new TextEncoder().encode(r.text) }], messages };
}
