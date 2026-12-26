/**
 * Boards of gEDA PCB as PcbDocs. The file says no net on its copper: which lines, vias and polygons are on
 * one is worked out here from what touches what, as PCB itself finds it, starting at the pins its netlist
 * names. Its parts say no turn: one is worked out by laying a part over the first of the same footprint. A
 * polygon is joined only by the pins and vias that have a thermal in its layer and by the lines that do not
 * keep off it; the Polygon Connect Style rules here say the same.
 */
import type { Vec2 } from '../../core/geom';
import { formatAltiumLength, mil, UNITS_PER_MM } from '../../core/units';
import { count } from '../../core/words';
import { L, mechLayer, type LayerId } from '../../model/layers';
import type { PolyVertex } from '../../model/pcb';
import { clipPieces } from '../../model/outlineOps';
import { repourMany } from '../../model/pcbEdit';
import { footprintsFromBoard } from '../../model/pcbLib';
import { assemblePcbDoc, applyStackLayers, type StackCopper } from '../altium/assemble';
import { newBoardRecord } from '../altium/board6';
import type { PcbRawRecord } from '../altium/framing';
import { encodeArc, encodePad, encodeRegion, encodeText, encodeTrack, encodeVia, layerToName, writePcbDoc, writeVertices, type PadFields } from '../altium/pcbdoc';
import { put as poke, VIA } from '../altium/pcbLayouts';
import type { FootprintDef } from '../altium/pcblib';
import { altiumFloat } from '../altium/pcbTransform';
import { newPolygonProps, setPourOver } from '../altium/polygonProps';
import { PropertyBag } from '../altium/props';
import { newRule } from '../altium/rules';
import { boardRules, chainLoops, uniqueIdFor } from '../kicad/board';
import type { Pt } from '../schWires';
import { joinCopper, type Copper } from './copper';
import type { GpArc, GpBoard, GpElement, GpFlags, GpLine, GpPin, GpPoly, GpText } from './pcbread';

export interface GedaPcb {
  bytes: Uint8Array; footprints: FootprintDef[]; warnings: string[]; notes: string[]; /** Each part's pads ("R1.2") and their net. */ pins: Map<string, string>;
  stats: { layers: number; parts: number; pads: number; vias: number; tracks: number; zones: number; nets: number };
}
export interface GedaPcbOptions { /** The sheets' name for a net, by its pins ("R1.2") and as the board has it. */ netName?: (pins: string[], own: string) => string | undefined; /** A footprint by its file's name, for how it lies unturned. */ footprint?: (name: string) => GpElement | undefined; fileName?: string; /** The number of layers' groups that are copper even with nothing on them. */ all?: boolean }

const norm = (a: number): number => ((a % 360) + 360) % 360;
const quarter = (q: Pt, k: number): Pt => { switch (((k % 4) + 4) % 4) { case 1: return { x: -q.y, y: q.x }; case 2: return { x: -q.x, y: -q.y }; case 3: return { x: q.y, y: -q.x }; default: return q; } };
const low = (e: GpElement): boolean => e.flags.has.has('onsolder');
/** A part's points, turned back onto the upper side: to lay one over another. */
const pointsOf = (e: GpElement): Pt[][] => {
  const up = (q: Pt): Pt => (low(e) ? { x: q.x, y: -q.y } : q);
  return [...e.pins.map((p) => [up(p)]), ...e.pads.map((p) => [up(p.a), up(p.b)]), ...e.lines.map((l) => [up(l.a), up(l.b)]), ...e.arcs.map((a) => [up(a.at)])];
};
const numbersOf = (e: GpElement): string => [...e.pins.map((p) => `${p.number}/${Math.round(p.size)}`), '|', ...e.pads.map((p) => `${p.number}/${Math.round(p.size)}`), '|', e.lines.length, e.arcs.length].join(',');
/** The quarters turned that lay `ref` over `e`, or null. */
function turnOf(ref: Pt[][], e: Pt[][]): number | null {
  const near = (p: Pt, q: Pt): boolean => Math.abs(p.x - q.x) <= mil(1) && Math.abs(p.y - q.y) <= mil(1);
  if (ref.length !== e.length) return null;
  for (const k of [0, 1, 2, 3]) if (ref.every((l, i) => { const m = l.map((q) => quarter(q, k)), o = e[i]!; return m.length === o.length && (m.length === 1 ? near(m[0]!, o[0]!) : (near(m[0]!, o[0]!) && near(m[1]!, o[1]!)) || (near(m[0]!, o[1]!) && near(m[1]!, o[0]!))); })) return k;
  return null;
}
const commonest = (l: number[]): number | undefined => { const n = new Map<number, number>(); for (const v of l) n.set(v, (n.get(v) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]; };

export function convertGedaPcb(b: GpBoard, stem: string, opts: GedaPcbOptions = {}): GedaPcb {
  const warnings: string[] = [], notes: string[] = [];
  const noteOnce = (w: string): void => { if (!notes.includes(w)) notes.push(w); };

  /* ── layers ── */
  const of = (n: number) => b.layers.find((l) => l.n === n), groupOf = (n: number): number => b.groups.findIndex((g) => g.includes(n));
  const filled = (l: (typeof b.layers)[number]): boolean => l.lines.length + l.arcs.length + l.polys.length + l.texts.length > 0;
  const copperIn = (g: number): typeof b.layers => (b.groups[g] ?? []).flatMap((n) => { const l = of(n); return l && l.type === 'copper' ? [l] : []; });
  const inner = b.groups.map((_, i) => i).filter((i) => i !== b.top && i !== b.bottom && copperIn(i).length > 0 && (opts.all || copperIn(i).some(filled)));
  const order = [b.top, ...inner, b.bottom], here = new Map<number, LayerId>([[b.top, L.TOP], [b.bottom, L.BOTTOM], ...inner.map((g, i): [number, LayerId] => [g, (L.MID1 + i) as LayerId])]);
  const mechNames = new Map<number, string>(), mech = (n: number, name: string): LayerId => { if (!mechNames.has(n)) mechNames.set(n, name); return mechLayer(n) as LayerId; };
  interface On { layer: LayerId; keepout?: boolean; copper?: boolean }
  const silks = b.layers.filter((l) => l.type === 'silk');
  const onOf = (l: (typeof b.layers)[number]): On => {
    const g = groupOf(l.n), lower = g === b.bottom, side = (t: LayerId, u: LayerId): On => ({ layer: lower ? u : t });
    switch (l.type) {
      case 'copper': return { layer: here.get(g) ?? L.TOP, copper: true };
      case 'silk': return { layer: lower || (g !== b.top && l === silks.at(-2)) ? L.BOTTOM_OVERLAY : L.TOP_OVERLAY };
      case 'mask': return side(L.TOP_SOLDER, L.BOTTOM_SOLDER);
      case 'paste': return side(L.TOP_PASTE, L.BOTTOM_PASTE);
      case 'keepout': return { layer: L.KEEPOUT, keepout: true };
      case 'outline': return { layer: mech(1, 'Board Outline') };
      case 'fab': return { layer: mech(2, l.name) };
      case 'assy': return { layer: mech(lower ? 4 : 3, l.name) };
      default: return { layer: mech(Math.min(16, 5 + b.layers.indexOf(l)), l.name) };
    }
  };

  /* ── places: 1000 mil in from the sheet's corner, the board's lower left corner the origin ── */
  const outlined = b.layers.filter((l) => l.type === 'outline' && l.lines.length + l.arcs.length > 0);
  const seen = [...b.elements.flatMap((e) => [e.mark, ...e.pins.map((p) => ({ x: e.mark.x + p.x, y: e.mark.y + p.y })), ...e.pads.map((p) => ({ x: e.mark.x + p.a.x, y: e.mark.y + p.a.y }))]), ...b.vias, ...b.layers.flatMap((l) => [...l.lines.flatMap((q) => [q.a, q.b]), ...l.polys.flatMap((p) => p.pts)])];
  const whole = b.w > 0 && b.h > 0 && b.w < mil(100_000), all = seen.concat(whole && !outlined.length ? [{ x: 0, y: 0 }, { x: b.w, y: -b.h }] : []);
  const low1 = (l: number[]): number => l.reduce((p, q) => Math.min(p, q), Infinity), high = (l: number[]): number => l.reduce((p, q) => Math.max(p, q), -Infinity);
  const ends = outlined.flatMap((l) => l.lines.flatMap((q) => [q.a, q.b])), x0 = all.length ? low1(all.map((q) => q.x)) : 0, y0 = all.length ? low1(all.map((q) => q.y)) : 0;
  const P = (q: Pt): Vec2 => ({ x: Math.round(mil(1000) + q.x - x0), y: Math.round(mil(1000) + q.y - y0) }), len = (v: number): number => Math.max(0, Math.round(v));
  const at = (e: GpElement, q: Pt): Pt => ({ x: e.mark.x + q.x, y: e.mark.y + q.y });

  /* ── what is joined to what ── */
  const every = order.map((_, i) => i), byGroup = new Map(order.map((g, i) => [g, i])), copper: Copper[] = [];
  const refOf = b.elements.map((e) => e.ref.trim()), nameOf = refOf.map((x, i) => x || `NoRef${i + 1}`), pinAt = new Map<string, number[]>(), pinOf = (i: number, n: string): string => `${refOf[i]}-${n}`;
  const span = (from: number, to: number): number[] => {
    if (!from && !to) return every;
    const p = byGroup.get(groupOf(from + 1)), q = byGroup.get(groupOf(to + 1));
    return p === undefined || q === undefined ? every : every.slice(Math.min(p, q), Math.max(p, q) + 1);
  };
  const viaAt: number[] = [], padAt: number[][] = [], pinIx: number[][] = [], lineAt = new Map<object, number>(), polyAt = new Map<object, number>();
  const know = (k: string, i: number): void => { pinAt.set(k, [...(pinAt.get(k) ?? []), i]); };
  b.elements.forEach((e, i) => {
    pinIx.push(e.pins.map((p) => { const c: Copper = { layers: every, pts: [at(e, p)], half: p.flags.has.has('hole') ? 0 : p.size / 2, square: p.flags.has.has('square') || p.flags.shape > 0, therm: p.flags.therm, off: p.gap / 2, hole: p.flags.has.has('hole') }; if (refOf[i]) know(pinOf(i, p.number), copper.length); return copper.push(c) - 1; }));
    padAt.push(e.pads.map((p) => { const c: Copper = { layers: [p.flags.has.has('onsolder') ? every.length - 1 : 0], pts: [at(e, p.a), at(e, p.b)], half: p.size / 2, square: p.flags.has.has('square'), off: p.gap / 2 }; if (refOf[i]) know(pinOf(i, p.number), copper.length); return copper.push(c) - 1; }));
  });
  for (const v of b.vias) viaAt.push(copper.push({ layers: span(v.from, v.to), pts: [v], half: v.flags.has.has('hole') ? 0 : v.size / 2, therm: v.flags.therm, off: v.gap / 2, hole: v.flags.has.has('hole') }) - 1);
  for (const g of order) for (const l of copperIn(g)) {
    const k = [byGroup.get(g)!];
    for (const q of l.lines) lineAt.set(q, copper.push({ layers: k, pts: [q.a, q.b], half: q.width / 2, off: q.flags.has.has('clearline') ? q.gap / 2 : 0 }) - 1);
    for (const q of l.arcs) lineAt.set(q, copper.push({ layers: k, pts: arcPoints(q), half: q.width / 2, off: q.flags.has.has('clearline') ? q.gap / 2 : 0 }) - 1);
    for (const q of l.polys) if (q.pts.length > 2) polyAt.set(q, copper.push({ layers: k, pts: q.pts, half: 0, ring: true, holes: q.holes, index: l.n - 1, off: 0, cleared: q.flags.has.has('clearpoly') }) - 1);
  }

  /* ── nets: the netlist's by their pins; copper that joins pins it does not name gets a name here ── */
  const listed = new Map<string, string>(), styleOf = new Map<string, string>();
  for (const n of b.nets) { if (n.style) styleOf.set(n.name, n.style); for (const p of n.pins) listed.set(p, n.name); }
  const { find, into, apart } = joinCopper(copper, new Map([...pinAt].flatMap(([pin, l]) => { const n = listed.get(pin); return n ? l.map((i): [number, string] => [i, n]) : []; })));
  if (apart) warnings.push(`Polygons of two nets that overlap in ${count(apart, 'place')}: kept apart here, the smaller one poured first`);
  const votes = new Map<number, Map<string, number>>(), pinsIn = new Map<number, Set<string>>();
  for (const [pin, l] of pinAt) for (const i of l) { const r = find(i), net = listed.get(pin); pinsIn.set(r, (pinsIn.get(r) ?? new Set<string>()).add(pin)); if (net) { const v = votes.get(r) ?? new Map<string, number>(); v.set(net, (v.get(net) ?? 0) + 1); votes.set(r, v); } }
  const setNet = new Map<number, string>();
  let made = 0, short = 0;
  for (const [r, pins] of pinsIn) {
    const v = [...(votes.get(r) ?? [])].sort((p, q) => q[1] - p[1]);
    if (v.length > 1) short++;
    if (v.length) setNet.set(r, v[0]![0]); else if (pins.size > 1) { const [ref, n] = [...pins].sort((p, q) => p.localeCompare(q, 'en', { numeric: true }))[0]!.split(/-(?=[^-]*$)/); setNet.set(r, `Net${ref}_${n}`); made++; }
  }
  if (short) warnings.push(`Copper that joins pins of two nets of the netlist in ${count(short, 'place')}: it is on the net of most of its pins there, and Design Rule Check shows the shorts`);
  if (made && b.nets.length) notes.push(`${count(made, 'net')} that the copper joins and the board's netlist has not: named after a pin`);
  if (!b.nets.length && made) notes.push('The board has no netlist: its nets are what its copper joins, named after a pin');
  const pins = new Map<string, string>(), pinsOf = new Map<string, string[]>(), netAt = (i: number): string | undefined => setNet.get(find(i));
  for (const [pin, l] of pinAt) { const net = listed.get(pin) ?? netAt(l[0]!) ?? '', k = pin.replace(/-([^-]*)$/, '.$1'); pins.set(k, net); if (net) pinsOf.set(net, [...(pinsOf.get(net) ?? []), k]); }
  const nets: string[] = [], index = new Map<string, number>(), taken = new Set<string>();
  const netOf = (raw: string | undefined): number | undefined => {
    if (!raw) return undefined;
    const had = index.get(raw);
    if (had !== undefined) return had;
    const plain = opts.netName?.(pinsOf.get(raw) ?? [], raw) || raw;
    let nm = plain;
    for (let k = 2; taken.has(nm.toUpperCase()); k++) nm = `${plain}_${k}`;
    taken.add(nm.toUpperCase());
    index.set(raw, nets.length);
    return nets.push(nm) - 1;
  };
  for (const n of b.nets) if (n.pins.some((p) => pinAt.has(p))) netOf(n.name);

  const comps: PropertyBag[] = [], polygons: PropertyBag[] = [];
  const pads: PcbRawRecord[] = [], tracks: PcbRawRecord[] = [], arcs: PcbRawRecord[] = [], vias: PcbRawRecord[] = [], regions: PcbRawRecord[] = [], texts: PcbRawRecord[] = [];
  const keep = (rec: PcbRawRecord, on: On): PcbRawRecord => { if (on.keepout) rec.subs[0]![2] = 2; return rec; };

  /* ── drawing ── */
  const lineOn = (l: GpLine, on: On, from: Pt = { x: 0, y: 0 }, owner?: number, net?: number): void => {
    const p = P({ x: from.x + l.a.x, y: from.y + l.a.y }), q = P({ x: from.x + l.b.x, y: from.y + l.b.y });
    // (a line of no length is a dot, as wide as it is)
    tracks.push(keep(encodeTrack({ layer: on.layer, a: p, b: p.x === q.x && p.y === q.y ? { x: q.x + 1, y: q.y } : q, width: Math.max(1, len(l.width)), net, component: owner }), on));
  };
  const arcOn = (a: GpArc, on: On, from: Pt = { x: 0, y: 0 }, owner?: number, net?: number): void => {
    if (!a.sweep) return;
    if (Math.abs(a.rx - a.ry) > 100) { const r = arcPoints(a); for (let i = 1; i < r.length; i++) lineOn({ a: r[i - 1]!, b: r[i]!, width: a.width, gap: 0, flags: a.flags }, on, from, owner, net); return; }
    const s = a.sweep < 0 ? a.start + a.sweep : a.start, w = Math.min(360, Math.abs(a.sweep));
    arcs.push(keep(encodeArc({ layer: on.layer, c: P({ x: from.x + a.at.x, y: from.y + a.at.y }), r: len(a.rx), start: norm(s), end: w >= 360 ? norm(s) + 360 : norm(s + w), width: Math.max(1, len(a.width)), net, component: owner }), on));
  };
  /** A text: PCB's own letters are 40 thousandths high at 100 %, their feet 50 under its place, drawn with a pen of 8. */
  const textOn = (t: GpText, text: string, on: On, from: Pt, owner?: number, role?: 'designator' | 'comment'): void => {
    const s = t.scale / 100, lower = t.flags.has.has('onsolder'), foot = quarter({ x: 0, y: -mil(50) * s }, t.dir), q = { x: from.x + t.at.x + foot.x, y: from.y + t.at.y + (lower ? -foot.y : foot.y) };
    texts.push(keep(encodeText({ layer: on.layer, at: P(q), height: Math.max(mil(1), len(mil(40) * s)), text, rotation: norm(lower ? 180 - 90 * t.dir : 90 * t.dir), strokeWidth: Math.max(mil(1), len(mil(8) * s), Math.min(len(b.drc.silk), mil(10))), mirrored: lower, component: owner, isDesignator: role === 'designator', isComment: role === 'comment' }), on));
  };

  /* ── pads: the commonest opening of the mask is the rule's, any other a pad's own ── */
  const open = (size: number, mask: number): number => (mask > 0 ? Math.round((mask - size) / 2) : -len(size));
  const maskGap = commonest(b.elements.flatMap((e) => [...e.pins.filter((p) => p.mask > 0 && !p.flags.has.has('hole')).map((p) => open(p.size, p.mask)), ...e.pads.filter((p) => p.mask > 0).map((p) => open(p.size, p.mask))])) ?? mil(3);
  let nPads = 0;
  const drill = (p: GpPin, q: Pt, net: number | undefined, owner?: number, jumper?: number): void => {
    const hole = len(p.hole), bare = p.flags.has.has('hole') || p.size <= p.hole, f = p.flags;
    if (f.shape > 1 && f.shape < 17) noteOnce('Pads with corners of two kinds are square ones');
    const shape: PadFields['shape'] = f.has.has('octagon') || f.shape === 17 ? 'octagon' : f.has.has('square') ? 'rect' : 'round', w = bare ? hole : len(p.size), gap = open(w, p.mask);
    nPads++;
    pads.push(encodePad({ name: p.number || p.name || '0', layer: L.MULTI, at: P(q), w, h: w, shape: bare ? 'round' : shape, hole: hole || undefined, plated: !bare, net: bare ? undefined : net, component: owner, jumper, solderExpansion: gap === maskGap ? undefined : gap }));
  };

  /* ── the parts ── */
  const lib = new Map<string, { name: string; pts: Pt[][]; numbers: string }[]>(), patterns = new Set<string>(), silk = (lower: boolean): On => ({ layer: lower ? L.BOTTOM_OVERLAY : L.TOP_OVERLAY });
  const placed = (e: GpElement): { pattern: string; turn: number } => {
    const want = e.desc.trim().replace(/\.fp$/i, '').split(/[\\/]/).pop()!.replace(/[|<>:*?"]/g, '_') || e.value.trim() || 'Footprint', key = want.toUpperCase();
    let l = lib.get(key);
    if (!l) { const f = opts.footprint?.(want); lib.set(key, (l = f ? [{ name: want, pts: pointsOf(f), numbers: numbersOf(f) }] : [])); if (f) patterns.add(key); }
    const pts = pointsOf(e), numbers = numbersOf(e);
    for (const r of l) if (r.numbers === numbers) { const k = turnOf(r.pts, pts); if (k !== null) return { pattern: r.name, turn: low(e) ? (4 - k) % 4 : k }; }
    let name = want;
    for (let k = 2; patterns.has(name.toUpperCase()); k++) name = `${want}_${k}`;
    patterns.add(name.toUpperCase());
    l.push({ name, pts, numbers });
    return { pattern: name, turn: 0 };
  };
  b.elements.forEach((e, i) => {
    const { pattern, turn } = placed(e), lower = low(e), ci = comps.length, pos = P(e.mark), ref = nameOf[i]!, named = !!refOf[i] && !e.flags.has.has('hidename');
    comps.push(PropertyBag.from({
      LAYER: lower ? 'BOTTOM' : 'TOP', PATTERN: pattern, SOURCEDESIGNATOR: ref, SOURCEFOOTPRINTLIBRARY: `${stem}.PcbLib`, X: formatAltiumLength(pos.x), Y: formatAltiumLength(pos.y), ROTATION: altiumFloat(turn * 90),
      NAMEON: named && b.shows === 1 ? 'TRUE' : 'FALSE', COMMENTON: b.shows === 0 && e.value && !e.flags.has.has('hidename') ? 'TRUE' : 'FALSE', LOCKED: e.flags.has.has('lock') ? 'TRUE' : 'FALSE', COMPONENTKIND: 0, SOURCELIBREFERENCE: '',
      SOURCEUNIQUEID: refOf[i] ? `\\${uniqueIdFor(`geda:${stem}:${refOf[i]}`)}` : '', FOOTPRINTDESCRIPTION: e.attrs.get('description') ?? '',
    }));
    // Pads of one number are taken for one: their Jumper ID joins them in a part of type Jumper
    const names = [...e.pins, ...e.pads].map((p) => p.number), twice = [...new Set(names.filter((n, k) => n && names.indexOf(n) !== k))], jumper = (n: string): number | undefined => (twice.includes(n) ? twice.indexOf(n) + 1 : undefined);
    const net = (n: string, k: number): number | undefined => netOf((refOf[i] && listed.get(pinOf(i, n))) || netAt(k));
    e.pins.forEach((p, k) => drill(p, at(e, p), net(p.number, pinIx[i]![k]!), ci, jumper(p.number)));
    e.pads.forEach((p, k) => {
      const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y, long = Math.hypot(dx, dy), mid = at(e, { x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 }), w = len(long + p.size), h = len(p.size), gap = open(p.size, p.mask);
      nPads++;
      pads.push(encodePad({ name: p.number || p.name || '0', layer: p.flags.has.has('onsolder') ? L.BOTTOM : L.TOP, at: P(mid), w, h, shape: p.flags.has.has('square') ? 'rect' : 'round', rotation: long ? norm((Math.atan2(dy, dx) * 180) / Math.PI) % 180 : 0, net: net(p.number, padAt[i]![k]!), component: ci, jumper: jumper(p.number), solderExpansion: gap === maskGap ? undefined : gap, pasteExpansion: p.flags.has.has('nopaste') ? -Math.max(w, h) : undefined }));
    });
    for (const l of e.lines) lineOn(l, silk(lower), e.mark, ci);
    for (const a of e.arcs) arcOn(a, silk(lower), e.mark, ci);
    const t = { ...e.text, flags: lower ? { ...e.text.flags, has: new Set([...e.text.flags.has, 'onsolder']) } : e.text.flags };
    textOn(t, ref, silk(t.flags.has.has('onsolder')), e.mark, ci, 'designator');
    textOn(t, e.value || ' ', silk(t.flags.has.has('onsolder')), e.mark, ci, 'comment');
  });

  /* ── vias ── */
  const viaGap = commonest(b.vias.map((v) => open(v.size, v.mask)));
  for (const [i, v] of b.vias.entries()) {
    const net = netOf(netAt(viaAt[i]!));
    if (v.flags.has.has('hole') || v.size <= v.hole) { drill({ ...v, number: '0', flags: v.flags }, v, undefined); continue; }
    if (v.flags.has.has('square') || v.flags.has.has('octagon')) noteOnce('Vias that are not round made round');
    const layers = copper[viaAt[i]!]!.layers, ends = layers.length < every.length ? { layerStart: here.get(order[layers[0]!]!)!, layerEnd: here.get(order[layers.at(-1)!]!)! } : {};
    const rec = encodeVia({ at: P(v), diameter: len(v.size), hole: len(v.hole), net, ...ends }), gap = open(v.size, v.mask), sub = rec.subs[0]!;
    if (gap !== maskGap && sub.length > VIA.maskMode.off) { poke(sub, VIA.maskTop, gap); poke(sub, VIA.maskMode, 2); }
    vias.push(rec);
  }

  /* ── what is drawn on the layers ── */
  const edges: { a: Vec2; b: Vec2; arc?: { c: Vec2; r: number; sa: number; ea: number } }[] = [];
  const edgeOf = (q: GpArc): void => {
    const r = arcPoints(q), lo = q.sweep < 0 ? q.start + q.sweep : q.start;
    if (Math.abs(q.rx - q.ry) > 100) for (let i = 1; i < r.length; i++) edges.push({ a: P(r[i - 1]!), b: P(r[i]!) });
    else edges.push({ a: P(r[0]!), b: P(r.at(-1)!), arc: { c: P(q.at), r: len(q.rx), sa: norm(lo), ea: norm(lo + Math.abs(q.sweep)) } });
  };
  let nTracks = 0;
  for (const l of b.layers) {
    if (l.type === 'copper' && !here.has(groupOf(l.n))) continue;
    const on = onOf(l), out = l.type === 'outline';
    for (const q of l.lines) {
      if (out) { edges.push({ a: P(q.a), b: P(q.b) }); continue; }
      lineOn(q, on, undefined, undefined, on.copper ? netOf(netAt(lineAt.get(q)!)) : undefined);
      if (on.copper) nTracks++;
    }
    for (const q of l.arcs) {
      // (a whole circle is two halves)
      if (out) { for (const h of Math.abs(q.sweep) >= 360 ? [{ ...q, sweep: 180 }, { ...q, start: q.start + 180, sweep: 180 }] : [q]) edgeOf(h); continue; }
      arcOn(q, on, undefined, undefined, on.copper ? netOf(netAt(lineAt.get(q)!)) : undefined);
      if (on.copper) nTracks++;
    }
    for (const t of l.texts) if (t.text.trim()) textOn(t, t.text, on, { x: 0, y: 0 });
  }

  /* ── the board's edge ── */
  const loops = chainLoops(edges, mil(1)).filter((l) => l.length >= 3 || l.some((v) => v.arc)), flat = (l: PolyVertex[]): Vec2[] => l.flatMap((v, i) => (v.arc ? turnPoints(v.arc, v.p, l[(i + 1) % l.length]!.p) : [v.p]));
  const rings = loops.map((l) => ({ l, ring: flat(l) })).map((x) => ({ ...x, area: areaOf(x.ring) })).sort((p, q) => q.area - p.area);
  let outline: PolyVertex[];
  if (rings.length) {
    outline = rings[0]!.l;
    const outside = rings.slice(1).filter((r) => { const yes = inside(r.ring[0]!, rings[0]!.ring); if (yes) regions.push(encodeRegion({ layer: L.MULTI, outline: r.ring, boardCutout: true })); return !yes; });
    if (outside.length) warnings.push(`${count(outside.length, 'closed outline')} outside the largest left out: the board shape is the largest`);
  } else {
    const lo = whole ? P({ x: 0, y: -b.h }) : P({ x: low1(seen.map((q) => q.x)) - mil(100), y: low1(seen.map((q) => q.y)) - mil(100) }), hi = whole ? P({ x: b.w, y: 0 }) : P({ x: high(seen.map((q) => q.x)) + mil(100), y: high(seen.map((q) => q.y)) + mil(100) });
    if (edges.length) { warnings.push('The outline drawn is not closed: the board shape is the size the file gives'); for (const e of edges) if (!e.arc) tracks.push(encodeTrack({ layer: mech(1, 'Board Outline'), a: e.a, b: e.b, width: mil(8) })); }
    outline = [{ p: lo }, { p: { x: hi.x, y: lo.y } }, { p: hi }, { p: { x: lo.x, y: hi.y } }];
  }

  /* ── polygons: those of one lot that overlap are one ── */
  interface Pour { name: string; net?: number; index: number; on: number[]; layer: number; root: number; outline: Vec2[] }
  const pours: Pour[] = [], lots: { layer: LayerId; root: number; polys: { q: GpPoly; n: number }[] }[] = [];
  for (const l of b.layers) {
    const g = groupOf(l.n), on = onOf(l);
    if (l.type === 'copper' && !here.has(g)) continue;
    for (const q of l.polys) {
      if (q.pts.length < 3) continue;
      if (!on.copper || !q.flags.has.has('clearpoly')) { regions.push(keep(encodeRegion({ layer: on.layer, outline: q.pts.map(P), holes: q.holes.map((h) => h.map(P)), net: on.copper ? netOf(netAt(polyAt.get(q)!)) : undefined }), on)); continue; }
      const root = find(polyAt.get(q)!), had = lots.find((x) => x.layer === on.layer && x.root === root);
      if (had) had.polys.push({ q, n: l.n - 1 }); else lots.push({ layer: on.layer, root, polys: [{ q, n: l.n - 1 }] });
    }
  }
  const way = (r: Vec2[], left: boolean): Vec2[] => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]!.x * r[i]!.y - r[i]!.x * r[j]!.y; return a > 0 === left ? r : [...r].reverse(); };
  const cuts: { layer: LayerId; ring: Vec2[]; of: number }[] = [];
  for (const { layer, root, polys } of lots) {
    const net = netOf(setNet.get(root)), pieces = polys.length === 1 ? [{ outline: polys[0]!.q.pts.map(P), holes: polys[0]!.q.holes.map((h) => h.map(P)) }] : clipPieces('union', polys.flatMap(({ q }) => [way(q.pts.map(P), true), ...q.holes.map((h) => way(h.map(P), false))]));
    for (const { outline: ring, holes } of pieces) {
      const i = polygons.length, name = `${net !== undefined ? nets[net] : 'No Net'}_${i + 1}`, bag = newPolygonProps(layerToName(layer), net ?? 0xffff, name, i);
      writeVertices(bag, ring.map((p): PolyVertex => ({ p })));
      // It keeps off its own net's tracks too, unless one of them runs into it
      setPourOver(bag, polys.some(({ q }) => into.has(polyAt.get(q)!)) ? 'SameNet' : 'None');
      for (const [k, v] of Object.entries({ TRACKWIDTH: '1mil', HATCHSTYLE: 'Solid', REMOVENECKS: 'FALSE', REMOVEDEAD: net === undefined || polys.some(({ q }) => q.flags.has.has('fullpoly')) ? 'FALSE' : 'TRUE' })) bag.set(k, v);
      polygons.push(bag);
      pours.push({ index: i, name, net, on: [...new Set(polys.map((x) => x.n))], layer, root, outline: ring });
      for (const h of holes) cuts.push({ layer, ring: h, of: i });
    }
  }
  // A hole that another polygon fills is left by the clearance between the two; any other is a cutout
  for (const c of cuts) if (!pours.some((p) => p.index !== c.of && p.layer === c.layer && (p.outline.some((q) => inside(q, c.ring)) || inside(c.ring[0]!, p.outline) && areaOf(p.outline) < areaOf(pours[c.of]!.outline)))) regions.push(encodeRegion({ layer: c.layer, outline: c.ring, kind: 1 }));
  pours.slice().sort((p, q) => areaOf(p.outline) - areaOf(q.outline) || p.index - q.index).forEach((p, i) => polygons[p.index]!.set('POURINDEX', String(i)));

  /* ── classes and rules ── */
  const mm = (v: number): number => Math.round((v / UNITS_PER_MM) * 10_000) / 10_000, mmS = (v: number): string => `${mm(v)}mm`;
  const wide = b.layers.filter((l) => l.type === 'copper').flatMap((l) => [...l.lines, ...l.arcs].map((q) => q.width)).filter((w) => w > 0), round = b.vias.filter((v) => !v.flags.has.has('hole') && v.size > v.hole), main = b.styles[0], gap = b.drc.gap || mil(8);
  const sizes = (s: GpBoard['styles'][number] | undefined): { trackWidth?: number; viaDiameter?: number; viaDrill?: number } => (s ? { trackWidth: mm(s.width), ...(s.via > s.drill && s.drill > 0 ? { viaDiameter: mm(s.via), viaDrill: mm(s.drill) } : {}) } : {});
  const classed = new Map<string, string[]>();
  for (const [net, s] of styleOf) { const i = index.get(net); if (i !== undefined && b.styles.some((x) => x.name === s)) classed.set(s, [...(classed.get(s) ?? []), nets[i]!]); }
  const least = (l: number[], d: number): number => l.reduce((p, q) => Math.min(p, q), d);
  const { rules, classes } = boardRules({
    clearance: mm(gap), ...sizes(main), minTrack: mm(b.drc.line || least(wide, mil(10))), minVia: mm(least(round.map((v) => v.size), main?.via || mil(40))), minDrill: mm(b.drc.drill || least(round.map((v) => v.hole), main?.drill || mil(20))),
    classes: classed.size > 1 ? [...classed].map(([name, list]) => ({ name, nets: list, ...sizes(b.styles.find((s) => s.name === name)) })) : [],
  }, nets, nets);
  const rule = (kind: string) => rules.find((r) => r.bag.get('RULEKIND') === kind && !/_/.test(r.bag.get('NAME') ?? ''));
  rule('SolderMaskExpansion')?.bag.set('EXPANSION', mmS(maskGap));
  rule('PasteMaskExpansion')?.bag.set('EXPANSION', '0mm');
  if (wide.length) rule('Width')?.bag.set('MAXLIMIT', mmS(Math.max(high(wide), mil(100))));
  if (round.length) rule('RoutingVias')?.bag.set('MAXWIDTH', mmS(Math.max(high(round.map((v) => v.size)), mil(100))));
  const first = [] as typeof rules, add = (kind: string, name: string, one: string, two: string, v: Record<string, string>): void => { const r = newRule(kind, name, first.length + 1); r.bag.set('SCOPE1EXPRESSION', one); r.bag.set('SCOPE2EXPRESSION', two); for (const [k, x] of Object.entries(v)) r.bag.set(k, x); first.push(r); };
  if (pours.length) polygonRules();
  for (const kind of ['Clearance', 'PolygonConnect']) { const n = first.filter((r) => r.bag.get('RULEKIND') === kind); n.forEach((r, i) => r.bag.set('PRIORITY', String(i + 1))); if (n.length) for (const r of rules) if (r.bag.get('RULEKIND') === kind) r.bag.set('PRIORITY', String(Number(r.bag.get('PRIORITY') ?? '1') + n.length)); }
  /** What keeps off a polygon and by how much; what a polygon's own net joins it by. */
  function polygonRules(): void {
    const half = (q: { gap: number }): number => Math.round(q.gap / 2), some = (l: { gap: number }[]): number[] => l.filter((q) => q.gap > 0).map(half);
    const drawn = some(b.layers.filter((l) => l.type === 'copper').flatMap((l) => [...l.lines, ...l.arcs]).filter((q) => q.flags.has.has('clearline'))), holes = some(b.vias), all = b.elements.map((e) => some([...e.pins, ...e.pads]));
    const mostly = commonest([...drawn, ...holes, ...all.flat()]) ?? gap, keepOff = (name: string, scope: string, v: number): void => add('Clearance', `Clearance_Polygon${name}`, 'InPolygon', scope, { GAP: mmS(v), GENERICCLEARANCE: mmS(v) });
    // Parts whose pads keep it off by another distance: a rule for each distance, for as many as a scope can name
    const other = new Map<number, string[]>();
    let mixed = 0;
    all.forEach((l, i) => { const v = commonest(l); if (new Set(l).size > 1) mixed++; if (v !== undefined && v !== mostly) other.set(v, [...(other.get(v) ?? []), nameOf[i]!]); });
    for (const [v, refs] of [...other].sort((p, q) => q[1].length - p[1].length).slice(0, 12)) keepOff(`Parts_${String(mm(v)).replace('.', '_')}mm`, refs.map((r) => `InComponent('${r}')`).join(' or '), v);
    const track = commonest(drawn), via = commonest(holes);
    if (track !== undefined && track !== mostly) keepOff('Tracks', 'IsTrack or IsArc', track);
    // (vias are told apart by their holes: a mounting hole keeps more off)
    const drills = new Map<number, number[]>();
    for (const v of b.vias) if (v.gap > 0) drills.set(v.hole, [...(drills.get(v.hole) ?? []), half(v)]);
    for (const [hole, l] of [...drills].slice(0, 12)) { const v = commonest(l)!; if (new Set(l).size > 1) mixed++; if (v !== (via ?? mostly)) keepOff(`Vias_${String(mm(hole)).replace('.', '_')}mm`, `IsVia and (HoleSize > ${mmS(hole - 1000)}) and (HoleSize < ${mmS(hole + 1000)})`, v); }
    if (via !== undefined && via !== mostly) keepOff('Vias', 'IsVia', via);
    if (mostly !== gap) keepOff('s', 'All', mostly);
    if (mixed || new Set(drawn).size > 1) noteOnce('Objects of one kind that keep polygons off by different distances: the commonest is the rule');
    // How the pins and vias of a polygon's net are joined to it: the commonest way of a kind is its rule, the others are rules for the pins they are of
    const ways = { pin: new Map<number, string[]>(), pad: new Map<number, string[]>(), via: new Map<number, string[]>() }, note = (m: Map<number, string[]>, k: number, v: string): void => { m.set(k, [...(m.get(k) ?? []), v]); };
    const gapsOf = { pin: [] as number[], pad: [] as number[], via: [] as number[] }, thermal = (q: { gap: number; flags: GpFlags }, p: Pour): number => (q.gap > 0 ? p.on.map((n) => q.flags.therm.get(n) ?? 0).find((k) => k > 0) ?? 0 : 3);
    for (const p of pours) {
      if (p.net === undefined) continue;
      const k0 = every.find((k) => here.get(order[k]!) === p.layer)!, on = (i: number, q: Pt): boolean => copper[i]!.layers.includes(k0) && inside(P(q), p.outline);
      b.elements.forEach((e, i) => {
        const name = (n: string): string => `InComponent('${nameOf[i]}') and Name='${n}'`;
        e.pins.forEach((q, k) => { const c = pinIx[i]![k]!; if (!q.flags.has.has('hole') && on(c, at(e, q)) && (find(c) === p.root || netOf(listed.get(pinOf(i, q.number))) === p.net)) { note(ways.pin, thermal(q, p), name(q.number)); if (thermal(q, p) % 3) gapsOf.pin.push(half(q)); } });
        e.pads.forEach((q, k) => { const c = padAt[i]![k]!; if (on(c, at(e, { x: (q.a.x + q.b.x) / 2, y: (q.a.y + q.b.y) / 2 })) && (find(c) === p.root || netOf(listed.get(pinOf(i, q.number))) === p.net)) note(ways.pad, q.gap > 0 ? 0 : 3, name(q.number)); });
      });
      b.vias.forEach((q, i) => { const c = viaAt[i]!; if (on(c, q) && find(c) === p.root) { note(ways.via, thermal(q, p), ''); if (thermal(q, p) % 3) gapsOf.via.push(half(q)); } });
    }
    // (a finger is twice the thermal's scale as wide as the gap round the pin)
    const how = (kind: keyof typeof gapsOf, k: number): Record<string, string> => { const air = commonest(gapsOf[kind]) ?? mostly; return k === 0 ? { CONNECTSTYLE: 'NoConnect' } : k === 3 ? { CONNECTSTYLE: 'Direct' } : { CONNECTSTYLE: 'Relief', AIRGAPWIDTH: mmS(air), RELIEFCONDUCTORWIDTH: mmS(b.thermal * 2 * air), RELIEFENTRIES: '4', POLYGONRELIEFANGLE: k === 2 || k === 5 ? '90 Angle' : '45 Angle' }; };
    const NAME = ['NoConnect', 'Thermal', 'Thermal', 'Direct', 'Thermal', 'Thermal'], same = (kind: keyof typeof gapsOf, p: number, q: number): boolean => JSON.stringify(how(kind, p)) === JSON.stringify(how(kind, q));
    for (const [kind, scope] of [['pin', 'IsThruPad'], ['pad', 'IsSMTPad'], ['via', 'IsVia']] as const) {
      const l = [...ways[kind]].sort((p, q) => q[1].length - p[1].length);
      if (!l.length) continue;
      for (const [k, list] of l.slice(1)) if (!same(kind, k, l[0]![0])) {
        const named = [...new Set(list.filter(Boolean))];
        if (named.length && named.length <= 200) add('PolygonConnect', `PolygonConnect_${NAME[k]}${first.length + 1}`, named.map((q) => `(${q})`).join(' or '), 'InPolygon', how(kind, k)); else noteOnce(`${kind === 'via' ? 'Vias' : 'Pads'} joined to polygons in several ways: the commonest is the rule`);
      }
      add('PolygonConnect', `PolygonConnect_${kind === 'pin' ? 'Pins' : kind === 'pad' ? 'Pads' : 'Vias'}`, scope, 'InPolygon', how(kind, l[0]![0]));
    }
  }

  /* ── the document ── */
  const xs = outline.map((v) => v.p.x), ys = outline.map((v) => v.p.y), file = opts.fileName ?? `${stem}.PcbDoc`;
  const board = newBoardRecord({ fileName: file, origin: { x: Math.min(...xs), y: Math.min(...ys) }, outline, sheet: { x: 0, y: 0, width: Math.max(...xs) + mil(2000), height: Math.max(...ys) + mil(2000) }, mechanical: [...mechNames.keys()] });
  for (const [m, nm] of mechNames) board.set(`LAYER${mechLayer(m)}NAME`, nm);
  const doc = assemblePcbDoc({ board, nets, comps, polygons, pads, tracks, vias, arcs, texts, regions, bodies: [], rules: [...first, ...rules], classes, tell: (t) => { warnings.push(t); } }, file);
  applyStackLayers(doc, order.map((g, i): StackCopper => ({ name: i && i < order.length - 1 ? copperIn(g).find(filled)?.name ?? copperIn(g)[0]?.name : undefined })), []);
  for (const [m, nm] of mechNames) doc.board.layerNames.set(mechLayer(m), nm);
  repourMany(doc, polygons.map((_, i) => i), true).apply();
  if (viaGap === undefined && !ends.length && !whole) noteOnce('The file gives the board no size');
  return { bytes: writePcbDoc(doc), footprints: footprintsFromBoard(doc), warnings, notes, pins, stats: { layers: order.length, parts: comps.length, pads: nPads, vias: vias.length, tracks: nTracks, zones: polygons.length, nets: nets.length } };
}

/** Points along an arc, from its start. */
export function arcPoints(a: GpArc): Pt[] {
  const n = Math.max(2, Math.ceil(Math.abs(a.sweep) / 6));
  return Array.from({ length: n + 1 }, (_, i) => { const t = ((a.start + (a.sweep * i) / n) * Math.PI) / 180; return { x: a.at.x + a.rx * Math.cos(t), y: a.at.y + a.ry * Math.sin(t) }; });
}
/** A piece of an outline that is round, from one of its ends towards the other, that other left out. */
function turnPoints(c: { c: Vec2; r: number; sa: number; ea: number }, from: Vec2, to: Vec2): Vec2[] {
  const w = norm(c.ea - c.sa) || 360, n = Math.max(2, Math.ceil(w / 6)), on = (d: number): Vec2 => ({ x: Math.round(c.c.x + c.r * Math.cos((d * Math.PI) / 180)), y: Math.round(c.c.y + c.r * Math.sin((d * Math.PI) / 180)) }), s = on(c.sa), fwd = Math.hypot(s.x - from.x, s.y - from.y) <= Math.hypot(s.x - to.x, s.y - to.y);
  return [from, ...Array.from({ length: n - 1 }, (_, i) => on(fwd ? c.sa + (w * (i + 1)) / n : c.ea - (w * (i + 1)) / n))];
}
const areaOf = (r: Pt[]): number => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]!.x * r[i]!.y - r[i]!.x * r[j]!.y; return Math.abs(a / 2); };
export const inside = (p: Pt, r: Pt[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i]!, d = r[j]!; if ((a.y > p.y) !== (d.y > p.y) && p.x < ((d.x - a.x) * (p.y - a.y)) / (d.y - a.y) + a.x) c = !c; } return c; };
