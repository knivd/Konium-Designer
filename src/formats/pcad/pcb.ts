/**
 * P-CAD boards as PcbDocs. Layers are found by their numbers: 1 and 2 the outer copper, 3 the board's edge,
 * 4 to 11 masks, silks, pastes and assembly drawings, the others by what they are. Parts are turned and then
 * turned over there; here a lower part is turned over top to bottom and then turned.
 */
import type { Vec2 } from '../../core/geom';
import { formatAltiumLength, mil } from '../../core/units';
import { count } from '../../core/words';
import { L, mechLayer, type LayerId } from '../../model/layers';
import { PAD_SHAPE_KEY } from '../../model/padShapes';
import type { PolyVertex } from '../../model/pcb';
import { clipPieces, offsetOutline } from '../../model/outlineOps';
import { repourMany } from '../../model/pcbEdit';
import { footprintsFromBoard } from '../../model/pcbLib';
import { assemblePcbDoc, applyStackLayers, type StackCopper } from '../altium/assemble';
import { newBoardRecord } from '../altium/board6';
import type { PcbRawRecord } from '../altium/framing';
import { encodeArc, encodePad, encodeRegion, encodeText, encodeTrack, encodeVia, layerToName, writePcbDoc, writeVertices, type PadFields } from '../altium/pcbdoc';
import { ARC, type Field, FLAG, get, PAD, put as poke, VIA } from '../altium/pcbLayouts';
import type { FootprintDef } from '../altium/pcblib';
import { altiumFloat } from '../altium/pcbTransform';
import { newPolygonProps, setPourOver } from '../altium/polygonProps';
import { PropertyBag } from '../altium/props';
import { newRule } from '../altium/rules';
import { strokeTextWidth } from '../gerber/stroke';
import { boardRules, chainLoops, uniqueIdFor } from '../kicad/board';
import { PB, type PbBoard, type PbItem, type PbKeepout, type PbPad, type PbShape, type PbStyle } from './board';
import { barred, MIL, PCAD, type PcShape, type PcText, type Pt } from './model';

export interface PcadPcb {
  bytes: Uint8Array; footprints: FootprintDef[]; warnings: string[]; notes: string[]; /** Each part's pads ("R1.2") and their net. */ pins: Map<string, string>;
  stats: { layers: number; parts: number; pads: number; vias: number; tracks: number; zones: number; nets: number };
}
export interface PcadPcbOptions { /** The sheets' name for a net, by its pins ("R1.2") and as the board has it. */ netName?: (pins: string[], own: string) => string | undefined; fileName?: string }

/** Hundredths of a micrometre → this program's units, 10,000 to a thousandth of an inch. */
const U = 10_000 / MIL;
const norm = (a: number): number => ((a % 360) + 360) % 360;
const len = (v: number): number => Math.max(0, Math.round(v * U));
const areaOf = (r: Pt[]): number => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]!.x * r[i]!.y - r[i]!.x * r[j]!.y; return Math.abs(a / 2); };
const inside = (p: Pt, r: Pt[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i]!, d = r[j]!; if ((a.y > p.y) !== (d.y > p.y) && p.x < ((d.x - a.x) * (p.y - a.y)) / (d.y - a.y) + a.x) c = !c; } return c; };
const commonest = (l: number[]): number | undefined => { const n = new Map<number, number>(); for (const v of l) n.set(v, (n.get(v) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]; };
interface On { layer: LayerId; keepout?: boolean; copper?: boolean }

export function convertPcadPcb(b: PbBoard, stem: string, opts: PcadPcbOptions = {}): PcadPcb {
  const tool = b.tool ?? PCAD, warnings: string[] = [], notes: string[] = [], once = (l: string[], w: string): void => { if (!l.includes(w)) l.push(w); };

  /* ── layers ── */
  const layerOf = new Map(b.layers.map((l) => [l.n, l])), inner = b.layers.filter((l) => l.type !== 'nonsignal' && l.n !== PB.TOP && l.n !== PB.BOTTOM), pieces = (n: number): boolean => b.pours.some((p) => p.layer === n);
  // A plane of one net is a plane here; one cut into pieces is a signal layer with their polygons
  const asPlane = (n: number): boolean => layerOf.get(n)?.type === 'plane' && !pieces(n), order = [PB.TOP, ...inner.map((l) => l.n), PB.BOTTOM], here = new Map<number, LayerId>([[PB.TOP, L.TOP], [PB.BOTTOM, L.BOTTOM]]);
  let nSig = 0, nPlane = 0;
  for (const l of inner) here.set(l.n, (asPlane(l.n) ? L.PLANE1 + nPlane++ : L.MID1 + nSig++) as LayerId);
  const mechNames = new Map<number, string>(), mech = (n: number, name: string): LayerId => { if (!mechNames.has(n)) mechNames.set(n, name); return mechLayer(n) as LayerId; }, own = b.layers.filter((l) => l.type === 'nonsignal' && l.n > PB.BOT_ASSY).map((l) => l.n);
  const FIXED: Record<number, LayerId> = { [PB.TOP_MASK]: L.TOP_SOLDER, [PB.BOT_MASK]: L.BOTTOM_SOLDER, [PB.TOP_SILK]: L.TOP_OVERLAY, [PB.BOT_SILK]: L.BOTTOM_OVERLAY, [PB.TOP_PASTE]: L.TOP_PASTE, [PB.BOT_PASTE]: L.BOTTOM_PASTE };
  const onOf = (n: number): On => {
    const c = here.get(n), name = layerOf.get(n)?.name ?? '';
    if (c !== undefined) return { layer: c, copper: true };
    if (FIXED[n] !== undefined) return { layer: FIXED[n]! };
    if (n === PB.BOARD) return { layer: mech(1, name || 'Board') };
    if (n === PB.TOP_ASSY || n === PB.BOT_ASSY) return { layer: mech(n === PB.TOP_ASSY ? 3 : 4, name || (n === PB.TOP_ASSY ? 'Top Assy' : 'Bot Assy')) };
    return { layer: mech(Math.min(32, 5 + Math.max(0, own.indexOf(n))), name || `Layer ${n}`) };
  };

  /* ── places: 1000 mil in from the sheet's corner, the board's lower left corner the origin ── */
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, see = (p: Pt): void => { box.x0 = Math.min(box.x0, p.x); box.y0 = Math.min(box.y0, p.y); box.x1 = Math.max(box.x1, p.x); box.y1 = Math.max(box.y1, p.y); };
  const seeShape = (s: PcShape): void => { if (s.kind === 'line') { see(s.a); see(s.b); } else if (s.kind === 'poly') s.pts.forEach(see); else if (s.kind === 'arc') { see({ x: s.at.x - s.r, y: s.at.y - s.r }); see({ x: s.at.x + s.r, y: s.at.y + s.r }); } };
  const rim = [...b.edge, ...b.items.filter((i) => i.layer === PB.BOARD).map((i) => i.what)].filter((s) => s.kind === 'line' || s.kind === 'arc');
  rim.forEach(seeShape);
  if (!Number.isFinite(box.x0)) { for (const i of b.items) seeShape(i.what); for (const p of [...b.pads, ...b.vias, ...b.parts.flatMap((q) => q.pads)]) see(p.at); }
  if (!Number.isFinite(box.x0)) { see({ x: 0, y: 0 }); see({ x: 4000 * MIL, y: 3000 * MIL }); }
  const x0 = box.x0, y0 = box.y0, P = (q: Pt): Vec2 => ({ x: Math.round(mil(1000) + (q.x - x0) * U), y: Math.round(mil(1000) + (q.y - y0) * U) });

  /* ── nets ── */
  const pins = new Map<string, string>(), pinsOf = new Map<string, string[]>();
  for (const c of b.parts) for (const p of c.pads) { const k = `${c.ref}.${p.des}`; if (c.ref && !pins.get(k)) pins.set(k, p.net); if (p.net) pinsOf.set(p.net, [...(pinsOf.get(p.net) ?? []), k]); }
  const nets: string[] = [], index = new Map<string, number>(), taken = new Set<string>();
  const netOf = (raw: string): number | undefined => {
    if (!raw) return undefined;
    const had = index.get(raw);
    if (had !== undefined) return had;
    const plain = opts.netName?.(pinsOf.get(raw) ?? [], raw) || barred(raw);
    let nm = plain;
    for (let k = 2; taken.has(nm.toUpperCase()); k++) nm = `${plain}_${k}`;
    taken.add(nm.toUpperCase());
    index.set(raw, nets.length);
    return nets.push(nm) - 1;
  };
  for (const n of b.nets) if (pinsOf.has(n.name)) netOf(n.name);

  const comps: PropertyBag[] = [], polygons: PropertyBag[] = [];
  const pads: PcbRawRecord[] = [], tracks: PcbRawRecord[] = [], arcs: PcbRawRecord[] = [], vias: PcbRawRecord[] = [], regions: PcbRawRecord[] = [], texts: PcbRawRecord[] = [];
  const keep = (rec: PcbRawRecord, on: On): PcbRawRecord => { if (on.keepout) rec.subs[0]![2] = 2; return rec; };

  /* ── drawing ── */
  const lineAt = (a: Pt, c: Pt, width: number, on: On, owner?: number, net?: number): void => { const p = P(a), q = P(c); tracks.push(keep(encodeTrack({ layer: on.layer, a: p, b: p.x === q.x && p.y === q.y ? { x: q.x + 1, y: q.y } : q, width: Math.max(1, len(width)), net, component: owner }), on)); };
  /** A line of text is its style's height high: a stroke style's capitals are a part of it and stand above its foot (in P-CAD two thirds of it, a fifth above); a True Type one's height is the font's, as here. */
  const textAt = (t: PcText, on: On, owner?: number, role?: 'designator' | 'comment'): void => {
    const st = b.styles.get(t.style) ?? [...b.styles.values()][0] ?? { height: 100 * MIL, pen: 10 * MIL }, tt = st.font, h = Math.max(mil(1), tt ? len(tt.height) : len(st.height * tool.caps)), pitch = tt ? h : len(st.height), pen = Math.max(1000, Math.min(len(st.pen), Math.round(h * 0.4))), lines = t.text.trimEnd().split(/\r?\n/);
    const angle = norm(t.flip ? -t.turn : t.turn), a = (angle * Math.PI) / 180, u = { x: Math.cos(a), y: Math.sin(a) }, dir = t.flip ? -1 : 1, p = P(t.at), block = lines.length * pitch, along = t.just & 3, above = t.just >> 2;
    lines.forEach((line, i) => {
      if (!line.trim() && !(role && i === 0)) return;
      const w = tt ? line.length * h * 0.45 : strokeTextWidth(line, h), back = ((w * along) / 2) * dir, up = (lines.length - 1 - i) * pitch - (block * above) / 2 + pitch * tool.foot;
      texts.push(encodeText({ layer: on.layer, at: { x: Math.round(p.x - back * u.x - up * u.y), y: Math.round(p.y - back * u.y + up * u.x) }, height: h, text: line, rotation: angle, strokeWidth: pen, mirrored: t.flip, component: owner, isDesignator: role === 'designator' && i === 0, isComment: role === 'comment' && i === 0, ...(tt ? { trueType: { name: tt.face, bold: tt.bold, italic: tt.italic } } : {}) }));
    });
  };
  /** Where no copper goes: in one layer of copper, or in all. */
  const keepOut = (k: PbKeepout, owner?: number): void => { const on: On = { layer: here.get(k.layer) ?? L.KEEPOUT, keepout: true }; if (k.pts.length > 2) regions.push(keep(encodeRegion({ layer: on.layer, outline: k.pts.map(P), component: owner, ...(k.bars ? { extra: { KEEPOUTRESTRICTIONS: String(k.bars) } } : {}) }), on)); else if (k.pts.length === 2) lineAt(k.pts[0]!, k.pts[1]!, 10 * MIL, on, owner); };
  /** What a filled shape covers: larger all round than its corners by half the pen of its edge. */
  const solidOf = (s: Extract<PcShape, { kind: 'poly' }>, put: (outline: Vec2[], holes: Vec2[][]) => void): void => { const by = len(s.pen ?? 0) / 2, holes = (s.holes ?? []).flatMap((h) => offsetOutline(h.map(P), -by)); for (const outline of offsetOutline(s.pts.map(P), by)) if (crossing(holes)) for (const p of clipPieces('difference', [outline], holes)) put(p.outline, p.holes); else put(outline, holes); };
  let nTracks = 0;
  const draw = ({ layer, net: raw, what: s }: PbItem, owner?: number): void => {
    const on = onOf(layer), net = on.copper ? netOf(raw) : undefined;
    switch (s.kind) {
      case 'line': lineAt(s.a, s.b, s.width, on, owner, net); if (on.copper) nTracks++; break;
      case 'arc': { if (s.r <= 0) break; const c = P(s.at); arcs.push(encodeArc({ layer: on.layer, c, r: Math.max(1, len(s.r)), start: norm(s.start), end: s.sweep >= 360 ? norm(s.start) + 360 : norm(s.start + s.sweep), width: Math.max(1, len(s.width)), net, component: owner })); if (on.copper) nTracks++; break; }
      case 'poly': if (s.pts.length > 2 && areaOf(s.pts) > 0) solidOf(s, (outline, holes) => regions.push(encodeRegion({ layer: on.layer, outline, ...(holes.length ? { holes } : {}), net, component: owner }))); break;
      case 'text': case 'field': if (s.text.shown && s.text.text.trim()) textAt(s.text, on, owner); break;
      default: break;
    }
  };

  /* ── pads ── */
  const none: PbStyle = { hole: 0, plated: true, off: { x: 0, y: 0 }, start: 1, end: 2, at: new Map([[1, { kind: 'ellipse', w: 60 * MIL, h: 60 * MIL }]]), by: {} };
  const copperOf = (s: PbStyle, n: number): PbShape | null => { const q = s.at.get(n) ?? s.by.signal; return q && q.kind !== 'noconnect' && !q.kind.startsWith('thrm') && q.kind !== 'direct' && (q.pts?.length ? true : q.w > 0 && q.h > 0) ? q : null; };
  const spanOf = (q: PbShape): { w: number; h: number } => { if (!q.pts?.length) return q; const xs = q.pts.map((p) => p.x), ys = q.pts.map((p) => p.y); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
  const plain = (q: PbShape): { w: number; h: number; shape: PadFields['shape'] } => {
    if (q.kind === 'ellipse' && Math.abs(q.w - q.h) > 100) once(notes, 'Elliptical pads made oblong');
    if (q.kind === 'target') once(notes, 'Target pads made round');
    return { w: len(q.w), h: len(q.h), shape: q.kind === 'rect' || q.kind === 'polygon' ? 'rect' : q.kind === 'rndrect' ? 'roundrect' : 'round' };
  };
  /** How far the mask's opening is from the copper, where a style has it other than by the swell: the opening's own shape, or none. */
  const opening = (s: PbStyle, n: number, q: { w: number; h: number }): number | undefined | null => { const m = s.at.get(n); return m ? (m.w > 0 && m.h > 0 ? Math.round(((m.w - q.w) / 2) * U) : null) : s.swell === undefined ? undefined : Math.round(s.swell * U); };
  /** Sides with no opening are covered. */
  const covered = (rec: PcbRawRecord, sub: Uint8Array, fl: Field, top: boolean, bottom: boolean): PcbRawRecord => { const t = (top ? FLAG.tentTop : 0) | (bottom ? FLAG.tentBottom : 0); if (t) poke(sub, fl, (get(sub, fl) ?? 0) | t); return rec; };
  let nPads = 0;
  const padInto = (p: PbPad, owner?: number): void => {
    const s = b.padStyles.get(p.style) ?? none, name = p.des || (tool.unnamed ?? '0'), net = netOf(p.net), turn = norm(p.flip ? -p.turn : p.turn), side = (n: number): number => (p.flip ? (n === 1 ? 2 : n === 2 ? 1 : n) : n);
    if (s === none) once(warnings, 'Pads whose style is not in the file made 60 mil round ones');
    const place = (o: Pt): Pt => { const a = (p.turn * Math.PI) / 180, x = o.x * Math.cos(a) - o.y * Math.sin(a), y = o.x * Math.sin(a) + o.y * Math.cos(a); return { x: p.at.x + (p.flip ? -x : x), y: p.at.y + y }; };
    const at = P(place(s.off)), hole = len(s.hole), top = copperOf(s, side(PB.TOP)), bot = copperOf(s, side(PB.BOTTOM)), mids = inner.filter((l) => l.type === 'signal').map((l) => copperOf(s, l.n)), mid = mids.find((q) => q) ?? null;
    nPads++;
    const slot = s.slot && hole ? { slot: { length: len(s.slot.length), rotation: norm(p.flip ? -s.slot.turn : s.slot.turn) } } : {}, mount = [top, bot, mid].find((q) => q?.kind === 'mthole');
    if (mount) { const d = hole || len(mount.w); pads.push(encodePad({ name, layer: L.MULTI, at, w: d, h: d, shape: 'round', hole: d, plated: false, component: owner })); return; }
    /** Copper of a shape of its own: a small round pad to hold it, its copper and openings as regions that belong to it. */
    const shaped = (q: PbShape, layers: LayerId[], open: number | undefined | null, d0: number): void => {
      const { w, h } = spanOf(q), d = Math.max(mil(2), Math.round(len(Math.min(w, h)) / 3), d0 + 1), ring = q.pts!.map((c) => P(place(c)));
      pads.push(encodePad({ name, layer: layers.length > 1 ? L.MULTI : layers[0]!, at: P(p.at), w: d, h: d, shape: 'round', rotation: turn, hole: d0 || undefined, ...(d0 ? slot : {}), net, component: owner, ...(open === null ? { solderExpansion: -d } : {}) }));
      const mask = open === null ? -Infinity : open ?? Math.round(b.swell.mask * U);
      for (const l of layers) {
        regions.push(encodeRegion({ layer: l, outline: ring, net, component: owner, extra: { [PAD_SHAPE_KEY]: name } }));
        if (l !== L.TOP && l !== L.BOTTOM) continue;
        if (mask > -len(Math.max(w, h))) regions.push(encodeRegion({ layer: l === L.TOP ? L.TOP_SOLDER : L.BOTTOM_SOLDER, outline: grown(ring, mask), component: owner, extra: { [PAD_SHAPE_KEY]: name } }));
        if (!d0) regions.push(encodeRegion({ layer: l === L.TOP ? L.TOP_PASTE : L.BOTTOM_PASTE, outline: ring, component: owner, extra: { [PAD_SHAPE_KEY]: name } }));
      }
    };
    if (!hole) {
      // With no hole: a pad on each side that has copper (an edge connector's finger has both)
      for (const [q, layer, m, z] of [[top, L.TOP, PB.TOP_MASK, PB.TOP_PASTE], [bot, L.BOTTOM, PB.BOT_MASK, PB.BOT_PASTE]] as const) {
        if (!q) continue;
        const at1 = (n: number): number => (p.flip ? (n % 2 ? n - 1 : n + 1) : n), open = opening(s, at1(m), spanOf(q)), paste = s.at.get(at1(z));
        if (q.pts?.length) { shaped(q, [layer], open, 0); continue; }
        const rec = encodePad({ name, layer, at, ...plain(q), ...(q.kind === 'rndrect' ? { cornerPct: q.corner ?? 50 } : {}), rotation: turn, net, component: owner, solderExpansion: open ?? undefined, pasteExpansion: paste ? (paste.w > 0 && paste.h > 0 ? Math.round(((paste.w - q.w) / 2) * U) : -len(Math.max(q.w, q.h))) : undefined });
        pads.push(covered(rec, rec.subs[4]!, PAD.flags1, open === null && layer === L.TOP, open === null && layer === L.BOTTOM));
      }
      if (!top && !bot) once(notes, 'Pads with no copper and no hole left out');
      return;
    }
    const look = top ?? bot ?? mid;
    if (!look) {
      // A bare hole: open in the mask unless the file says that it is not
      const rec = encodePad({ name, layer: L.MULTI, at, w: hole, h: hole, shape: 'round', hole, plated: false, component: owner }), shut = (n: number): boolean => opening(s, n, { w: s.hole, h: s.hole }) === null;
      pads.push(covered(rec, rec.subs[4]!, PAD.flags1, shut(p.flip ? PB.BOT_MASK : PB.TOP_MASK), shut(p.flip ? PB.TOP_MASK : PB.BOT_MASK)));
      return;
    }
    const span = spanOf(look), least1 = { w: Math.max(span.w, s.hole), h: Math.max(span.h, s.hole) }, openTop = opening(s, p.flip ? PB.BOT_MASK : PB.TOP_MASK, least1), openBot = opening(s, p.flip ? PB.TOP_MASK : PB.BOT_MASK, least1), open = openTop ?? openBot;
    if (look.pts?.length) { shaped(look, [L.TOP, ...inner.filter((l) => l.type === 'signal').map((l) => here.get(l.n)!), L.BOTTOM], open, hole); return; }
    const least = (q: PbShape | null): { w: number; h: number; shape: PadFields['shape'] } => { if (!q) return { w: hole, h: hole, shape: 'round' }; const k = plain(q); return { ...k, w: Math.max(k.w, hole), h: Math.max(k.h, hole) }; };
    const t1 = least(top), m1 = mids.length ? least(mid) : t1, b1 = least(bot), same = (x: typeof t1, y: typeof t1): boolean => x.w === y.w && x.h === y.h && x.shape === y.shape, bare = !s.plated || Math.max(look.w, look.h) <= s.hole;
    const rec = encodePad({ name, layer: L.MULTI, at, ...t1, ...(same(t1, m1) && same(t1, b1) ? {} : { mid: m1, bot: b1 }), ...(look.kind === 'rndrect' ? { cornerPct: look.corner ?? 50 } : {}), ...slot, rotation: turn, hole, plated: !bare, net: bare && Math.max(look.w, look.h) <= s.hole ? undefined : net, component: owner, solderExpansion: open ?? undefined });
    pads.push(covered(rec, rec.subs[4]!, PAD.flags1, openTop === null, openBot === null));
  };
  const viaInto = (v: PbBoard['vias'][number]): void => {
    const s = b.viaStyles.get(v.style) ?? b.viaStyles.values().next().value ?? none, q = copperOf(s, PB.TOP) ?? copperOf(s, PB.BOTTOM) ?? { kind: 'ellipse', w: 40 * MIL, h: 40 * MIL };
    if (q.kind !== 'ellipse' && q.kind !== 'oval') once(notes, 'Vias that are not round made round');
    const i = order.indexOf(s.start as never), j = order.indexOf(s.end as never), ends = i >= 0 && j >= 0 && (i > 0 || j < order.length - 1) && i !== j ? { layerStart: here.get(order[Math.min(i, j)]!)!, layerEnd: here.get(order[Math.max(i, j)]!)! } : {}, hole = Math.max(1, len(s.hole)), rec = encodeVia({ at: P(v.at), diameter: Math.max(len(Math.max(q.w, q.h)), hole + 1), hole, net: netOf(v.net), ...ends }), top = opening(s, PB.TOP_MASK, q), bot = opening(s, PB.BOT_MASK, q), open = top ?? bot, sub = rec.subs[0]!;
    covered(rec, sub, VIA.flags1, top === null, bot === null);
    if (typeof open === 'number' && sub.length > VIA.maskMode.off) { poke(sub, VIA.maskTop, open); poke(sub, VIA.maskMode, 2); }
    vias.push(rec);
  };

  /* ── the parts ── */
  b.parts.forEach((c, i) => {
    const ci = comps.length, pos = P(c.at), ref = c.ref || `NoRef${i + 1}`, of = (n: string) => { const l = c.attrs.filter((a) => a.name.toLowerCase() === n); return l.find((a) => a.shown && a.text.trim()) ?? l[0]; };
    const name = of('refdes'), value = of('value'), type = of('type'), val = c.value.trim() && c.value.trim() !== '*' ? c.value.trim() : '', comment = val ? value : type, silk = c.flip ? PB.BOT_SILK : PB.TOP_SILK;
    comps.push(PropertyBag.from({
      LAYER: c.flip ? 'BOTTOM' : 'TOP', PATTERN: c.pattern || 'Footprint', SOURCEDESIGNATOR: ref, SOURCEFOOTPRINTLIBRARY: `${stem}.PcbLib`, X: formatAltiumLength(pos.x), Y: formatAltiumLength(pos.y), ROTATION: altiumFloat(norm(c.flip ? 180 - c.turn : c.turn)),
      NAMEON: name?.shown && c.ref ? 'TRUE' : 'FALSE', COMMENTON: comment?.shown ? 'TRUE' : 'FALSE', LOCKED: 'FALSE', COMPONENTKIND: 0, SOURCELIBREFERENCE: c.type, SOURCEUNIQUEID: c.ref ? `\\${uniqueIdFor(`${tool.key}:${stem}:${c.ref}`)}` : '',
    }));
    c.pads.forEach((p) => padInto(p, ci));
    for (const v of c.vias) viaInto(v);
    for (const it of c.items) draw(it, ci);
    for (const k of c.keepouts) keepOut(k, ci);
    const at = (a: typeof name, text: string): PcText => ({ ...(a ?? { at: c.at, turn: 0, flip: c.flip, just: 0, style: '', shown: false }), text });
    textAt(at(name, ref), onOf(name?.layer || silk), ci, 'designator');
    textAt(at(comment, val || c.type || ' '), onOf(comment?.layer || silk), ci, 'comment');
    for (const a of c.attrs) if (a !== name && a !== comment && a.shown && a.text.trim()) textAt(a, onOf(a.layer || silk), ci);
  });
  for (const p of b.pads) padInto(p);
  for (const v of b.vias) viaInto(v);

  /* ── the board's edge, and what is drawn ── */
  const edges: { a: Vec2; b: Vec2; arc?: { c: Vec2; r: number; sa: number; ea: number } }[] = [], end = (s: Extract<PcShape, { kind: 'arc' }>, d: number): Vec2 => P({ x: s.at.x + s.r * Math.cos((d * Math.PI) / 180), y: s.at.y + s.r * Math.sin((d * Math.PI) / 180) });
  for (const s of rim) {
    if (s.kind === 'line') { edges.push({ a: P(s.a), b: P(s.b) }); continue; }
    if (s.kind !== 'arc') continue;
    // (a whole circle is two halves)
    for (const h of s.sweep >= 360 ? [{ ...s, sweep: 180 }, { ...s, start: s.start + 180, sweep: 180 }] : [s]) edges.push({ a: end(h, h.start), b: end(h, h.start + h.sweep), arc: { c: P(h.at), r: len(h.r), sa: norm(h.start), ea: norm(h.start + h.sweep) } });
  }
  // (lines whose ends their own width covers meet)
  const loops = chainLoops(edges, Math.max(mil(1), Math.min(mil(10), len(Math.max(0, ...rim.map((r) => (r.kind === 'line' || r.kind === 'arc' ? r.width : 0)))) / 2))).filter((l) => l.length >= 3 || l.some((v) => v.arc)), rings = loops.map((l) => ({ l, ring: flatten(l) })).map((x) => ({ ...x, area: areaOf(x.ring) })).sort((p, q) => q.area - p.area);
  let outline: PolyVertex[];
  if (rings.length) {
    outline = rings[0]!.l;
    const outside = rings.slice(1).filter((r) => { const yes = inside(r.ring[0]!, rings[0]!.ring); if (yes) regions.push(encodeRegion({ layer: L.MULTI, outline: r.ring, boardCutout: true })); return !yes; });
    if (outside.length) warnings.push(`${count(outside.length, 'closed outline')} outside the largest left out: the board shape is the largest`);
  } else {
    warnings.push(edges.length ? 'The outline drawn is not closed: the board shape is drawn round the contents' : 'The board has no outline drawn: the board shape is drawn round the contents');
    for (const i of b.items) if (i.layer === PB.BOARD) draw(i);
    const m = edges.length ? 0 : mil(100), lo = P({ x: box.x0, y: box.y0 }), hi = P({ x: box.x1, y: box.y1 });
    outline = [{ p: { x: lo.x - m, y: lo.y - m } }, { p: { x: hi.x + m, y: lo.y - m } }, { p: { x: hi.x + m, y: hi.y + m } }, { p: { x: lo.x - m, y: hi.y + m } }];
  }
  for (const i of b.items) if (i.layer !== PB.BOARD || (i.what.kind !== 'line' && i.what.kind !== 'arc')) draw(i);

  /* ── pours and pieces of planes, cutouts, keep-outs ── */
  interface Pour { index: number; name: string; area: number; backoff?: number; spoke?: number; backoffs?: { pad?: number; via?: number; edge?: number }; viaSolid?: boolean; copper?: PcShape[] }
  const pours: Pour[] = [];
  const pourCopper = (s: PcShape, layer: LayerId, net: number | undefined, polygon: number): void => {
    const w = (v: number): number => Math.max(1, len(v));
    if (s.kind === 'line') tracks.push(encodeTrack({ layer, a: P(s.a), b: P(s.b), width: w(s.width), net, polygon }));
    else if (s.kind === 'arc') { const rec = encodeArc({ layer, c: P(s.at), r: w(s.r), start: norm(s.start), end: s.sweep >= 360 ? norm(s.start) + 360 : norm(s.start + s.sweep), width: w(s.width), net }); poke(rec.subs[0]!, ARC.polygon, polygon); arcs.push(rec); }
    else if (s.kind === 'poly' && s.pts.length > 2) solidOf(s, (outline, holes) => regions.push(encodeRegion({ layer, outline, ...(holes.length ? { holes } : {}), net, polygon })));
  };
  const pourInto = (layer: number, raw: string, ring: PolyVertex[], o: { width: number; backoff?: number; spoke?: number; plane?: boolean; backoffs?: Pour['backoffs']; viaSolid?: boolean; copper?: PcShape[] }): void => {
    const net = netOf(raw), on = here.get(layer);
    if (on === undefined || ring.length < 3) return;
    const i = polygons.length, name = `${net !== undefined ? nets[net] : 'No Net'}_${i + 1}`, bag = newPolygonProps(layerToName(on), net ?? 0xffff, name, i);
    writeVertices(bag, ring);
    setPourOver(bag, 'SameNet');
    for (const [k, v] of Object.entries({ TRACKWIDTH: formatAltiumLength(Math.max(mil(1), len(o.width))), HATCHSTYLE: 'Solid', REMOVENECKS: 'TRUE', NECKWIDTHTHRESHOLD: formatAltiumLength(Math.max(mil(1), len(o.width))), REMOVEDEAD: net === undefined || !b.pads.length && !b.parts.length ? 'FALSE' : 'TRUE' })) bag.set(k, v);
    polygons.push(bag);
    pours.push({ index: i, name, area: areaOf(ring.map((v) => v.p)), backoff: o.backoff, spoke: o.plane ? 15 * MIL : o.spoke, backoffs: o.backoffs, viaSolid: o.viaSolid, copper: o.copper });
    // (the file's own copper: pieces, and the lines that join pads to them)
    for (const s of o.copper ?? []) pourCopper(s, on, net, i);
  };
  for (const p of b.pours) { if (p.hatch) once(notes, 'Hatched copper pours are poured solid'); pourInto(p.layer, p.net, p.pts.map((q): PolyVertex => ({ p: P(q) })), p); }
  for (const l of inner) if (l.type === 'plane') {
    if (asPlane(l.n)) { if (!l.net) once(warnings, `The net of the plane ${l.name} is not known: set it in Layer Stack Manager`); continue; }
    // (the plane's own net has what its pieces leave)
    if (l.net) pourInto(l.n, l.net, outline, { width: 10 * MIL, backoff: b.swell.plane, plane: true });
    once(notes, 'A plane cut into pieces is a signal layer with a polygon for each');
  }
  pours.slice().sort((p, q) => p.area - q.area || p.index - q.index).forEach((p, i) => polygons[p.index]!.set('POURINDEX', String(i)));
  for (const c of b.cutouts) { const on = here.get(c.layer); if (on !== undefined && c.pts.length > 2) regions.push(encodeRegion({ layer: on, outline: c.pts.map(P), kind: 1 })); }
  b.keepouts.forEach((k) => keepOut(k));

  /* ── classes and rules ── */
  const mm = (v: number): number => Math.round(v / 10) / 10_000, mmS = (v: number): string => `${mm(v)}mm`, g = (...n: string[]): number | undefined => { const l = n.flatMap((k) => b.gaps.get(k) ?? []); return l.length ? Math.min(...l) : undefined; };
  const padPad = g('padtopadclearance'), padLine = g('padtolineclearance', 'viatolineclearance'), lineLine = g('linetolineclearance'), all = [padPad, padLine, lineLine, g('viatopadclearance'), g('viatoviaclearance')].filter((v): v is number => v !== undefined && v > 0), gap = all.length ? Math.min(...all) : 12 * MIL;
  const widths = b.items.flatMap((i) => (here.has(i.layer) && (i.what.kind === 'line' || i.what.kind === 'arc') && i.net ? [i.what.width] : [])).filter((w) => w > 0), usual = commonest(widths), low = (l: number[], d: number): number => l.reduce((p, q) => Math.min(p, q), d), high = (l: number[]): number => l.reduce((p, q) => Math.max(p, q), 0);
  const viaSizes = [...new Set(b.vias.map((v) => v.style))].flatMap((n) => { const s = b.viaStyles.get(n), q = s && copperOf(s, PB.TOP); return s && q ? [{ d: Math.max(q.w, q.h), hole: s.hole }] : []; }), mainVia = viaSizes[0];
  const { rules, classes } = boardRules({
    clearance: mm(gap), ...(usual ? { trackWidth: mm(usual) } : {}), ...(mainVia && mainVia.hole > 0 ? { viaDiameter: mm(mainVia.d), viaDrill: mm(mainVia.hole) } : {}), minTrack: mm(low(widths, 10 * MIL)), minVia: mm(low(viaSizes.map((v) => v.d), 40 * MIL)), minDrill: mm(low(viaSizes.map((v) => v.hole).filter((v) => v > 0), 20 * MIL)),
    classes: b.classes.filter((c) => c.nets.length).map((c) => ({ name: c.name, nets: c.nets.flatMap((n) => { const i = index.get(n); return i === undefined ? [] : [nets[i]!]; }), ...(c.attrs.get('width') ? { trackWidth: mm(c.attrs.get('width')!) } : {}) })),
  }, nets, nets);
  const rule = (kind: string) => rules.find((r) => r.bag.get('RULEKIND') === kind && !/_/.test(r.bag.get('NAME') ?? ''));
  rule('SolderMaskExpansion')?.bag.set('EXPANSION', mmS(b.swell.mask));
  rule('PasteMaskExpansion')?.bag.set('EXPANSION', mmS(b.swell.paste));
  if (widths.length) rule('Width')?.bag.set('MAXLIMIT', mmS(Math.max(high(widths), 100 * MIL)));
  if (viaSizes.length) rule('RoutingVias')?.bag.set('MAXWIDTH', mmS(Math.max(high(viaSizes.map((v) => v.d)), 100 * MIL)));
  const edge = g('boardedgeclearance');
  if (edge) { const r = newRule('BoardOutlineClearance', 'BoardOutlineClearance', 1); r.bag.set('GAP', mmS(edge)); r.bag.set('GENERICCLEARANCE', mmS(edge)); rules.push(r); }
  // Before the rest: polygons with a distance of their own, a net class's, and pairs of kinds of object
  const first = [] as typeof rules, add = (kind: string, name: string, one: string, two: string, v: Record<string, string>): void => { const r = newRule(kind, name, first.length + 1); r.bag.set('SCOPE1EXPRESSION', one); r.bag.set('SCOPE2EXPRESSION', two); for (const [k, x] of Object.entries(v)) r.bag.set(k, x); first.push(r); };
  const by = <T>(key: (p: Pour) => T): [T, string[]][] => { const m = new Map<T, string[]>(); for (const p of pours) m.set(key(p), [...(m.get(key(p)) ?? []), p.name]); return [...m].sort((p, q) => q[1].length - p[1].length); }, named = (l: string[]): string => l.map((n) => `InNamedPolygon('${n.replace(/'/g, "''")}')`).join(' or '), tag = (v: number): string => `${String(mm(v)).replace('.', '_')}mm`;
  for (const [v, l] of by((p) => p.backoff)) if (v !== undefined && v !== gap) add('Clearance', `Clearance_Polygons_${tag(v)}`, named(l), 'All', { GAP: mmS(v), GENERICCLEARANCE: mmS(v) });
  // (what is farther from pads or vias than from tracks, before that)
  for (const [k, two] of [['via', 'IsVia'], ['pad', 'IsPad']] as const) for (const [v, l] of by((p) => { const x = p.backoffs?.[k]; return x === undefined || x === (p.backoff ?? gap) ? undefined : x; })) if (v !== undefined) first.unshift(((r) => { r.bag.set('SCOPE1EXPRESSION', named(l)); r.bag.set('SCOPE2EXPRESSION', two); r.bag.set('GAP', mmS(v)); r.bag.set('GENERICCLEARANCE', mmS(v)); return r; })(newRule('Clearance', `Clearance_Polygons_${k === 'pad' ? 'Pads' : 'Vias'}_${tag(v)}`, 1)));
  for (const c of b.classes) { const v = c.attrs.get('clearance'); if (v !== undefined && v !== gap && c.nets.some((n) => index.has(n))) add('Clearance', `Clearance_${c.name}`, `InNetClass('${c.name}')`, 'All', { GAP: mmS(v), GENERICCLEARANCE: mmS(v) }); }
  for (const { one, two, gap: v } of b.between ?? []) add('Clearance', `Clearance_${one}_${two}`, `InNetClass('${one}')`, `InNetClass('${two}')`, { GAP: mmS(v), GENERICCLEARANCE: mmS(v) });
  for (const [v, name, one, two] of [[padPad, 'Pads', 'IsPad', 'IsPad'], [padLine, 'PadsTracks', 'IsPad or IsVia', 'IsTrack or IsArc'], [lineLine, 'Tracks', 'IsTrack or IsArc', 'IsTrack or IsArc']] as const) if (v !== undefined && v !== gap) add('Clearance', `Clearance_${name}`, one, two, { GAP: mmS(v), GENERICCLEARANCE: mmS(v) });
  by((p) => p.spoke).forEach(([v, l], i, every) => {
    const how: Record<string, string> = v === undefined ? { CONNECTSTYLE: 'Direct' } : { CONNECTSTYLE: 'Relief', AIRGAPWIDTH: mmS(b.swell.plane), RELIEFCONDUCTORWIDTH: mmS(v), RELIEFENTRIES: '4' };
    if (!i) { const r = rule('PolygonConnect'); if (r) for (const [k, x] of Object.entries(how)) r.bag.set(k, x); } else if (every.length > 1) add('PolygonConnect', `PolygonConnect_${v === undefined ? 'Solid' : tag(v)}`, 'All', named(l), how);
  });
  const bare = pours.filter((p) => p.viaSolid && p.spoke !== undefined).map((p) => p.name);
  if (bare.length) { add('PolygonConnect', 'PolygonConnect_Vias', 'IsVia', named(bare), { CONNECTSTYLE: 'Direct' }); first.unshift(first.pop()!); }
  for (const [v, l] of by((p) => p.backoffs?.edge)) if (v !== undefined && v > 0 && v !== edge) add('BoardOutlineClearance', `BoardOutlineClearance_${tag(v)}`, named(l), 'All', { GAP: mmS(v), GENERICCLEARANCE: mmS(v) });
  for (const kind of ['Clearance', 'PolygonConnect', 'BoardOutlineClearance']) { const n = first.filter((r) => r.bag.get('RULEKIND') === kind); n.forEach((r, i) => r.bag.set('PRIORITY', String(i + 1))); if (n.length) for (const r of rules) if (r.bag.get('RULEKIND') === kind) r.bag.set('PRIORITY', String(Number(r.bag.get('PRIORITY') ?? '1') + n.length)); }

  /* ── the document ── */
  const xs = outline.map((v) => v.p.x), ys = outline.map((v) => v.p.y), file = opts.fileName ?? `${stem}.PcbDoc`;
  const board = newBoardRecord({ fileName: file, origin: { x: Math.min(...xs), y: Math.min(...ys) }, outline, sheet: { x: 0, y: 0, width: Math.max(...xs) + mil(2000), height: Math.max(...ys) + mil(2000) }, mechanical: [...mechNames.keys()] });
  for (const [m, nm] of mechNames) board.set(`LAYER${mechLayer(m)}NAME`, nm);
  const doc = assemblePcbDoc({ board, nets, comps, polygons, pads, tracks, vias, arcs, texts, regions, bodies: [], rules: [...first, ...rules], classes, tell: (t) => { warnings.push(t); } }, file);
  applyStackLayers(doc, order.map((n): StackCopper => { const l = layerOf.get(n), i = l?.net ? netOf(l.net) : undefined; return { name: n === PB.TOP || n === PB.BOTTOM ? undefined : l?.name, ...(asPlane(n) ? { plane: true, ...(i !== undefined && nets[i] ? { net: nets[i] } : {}) } : {}) }; }), []);
  for (const [m, nm] of mechNames) doc.board.layerNames.set(mechLayer(m), nm);
  repourMany(doc, pours.filter((p) => !p.copper).map((p) => p.index), true).apply();
  const empty = pours.filter((p) => p.copper && !p.copper.length).length;
  if (empty) notes.push(`${count(empty, 'polygon')} that ${empty === 1 ? 'is' : 'are'} not poured in the file ${empty === 1 ? 'is' : 'are'} not poured here`);
  if (b.skipped.size) warnings.push(`Left out, not known here: ${[...b.skipped].map(([k, n]) => `${k} (${n})`).slice(0, 6).join(', ')}`);
  return { bytes: writePcbDoc(doc), footprints: footprintsFromBoard(doc), warnings, notes, pins, stats: { layers: order.length, parts: comps.length, pads: nPads, vias: vias.length, tracks: nTracks, zones: polygons.length, nets: nets.length } };
}

/** Whether any two of some holes may meet, by the boxes round them. */
function crossing(holes: Vec2[][]): boolean {
  const b = holes.map((h) => ({ x0: Math.min(...h.map((p) => p.x)), x1: Math.max(...h.map((p) => p.x)), y0: Math.min(...h.map((p) => p.y)), y1: Math.max(...h.map((p) => p.y)) })).sort((p, q) => p.x0 - q.x0);
  return b.some((p, i) => { for (let k = i + 1; k < b.length && b[k]!.x0 <= p.x1; k++) if (b[k]!.y0 <= p.y1 && b[k]!.y1 >= p.y0) return true; return false; });
}
/** An outline's corners, its round pieces in steps. */
function flatten(l: PolyVertex[]): Vec2[] {
  return l.flatMap((v, i) => {
    if (!v.arc) return [v.p];
    const { c, r, sa, ea } = v.arc, to = l[(i + 1) % l.length]!.p, w = norm(ea - sa) || 360, n = Math.max(2, Math.ceil(w / 6)), on = (d: number): Vec2 => ({ x: Math.round(c.x + r * Math.cos((d * Math.PI) / 180)), y: Math.round(c.y + r * Math.sin((d * Math.PI) / 180)) }), s = on(sa), fwd = Math.hypot(s.x - v.p.x, s.y - v.p.y) <= Math.hypot(s.x - to.x, s.y - to.y);
    return [v.p, ...Array.from({ length: n - 1 }, (_, k) => on(fwd ? sa + (w * (k + 1)) / n : ea - (w * (k + 1)) / n))];
  });
}
/** A ring made larger (or smaller) all round, its corners kept sharp. */
function grown(r: Vec2[], by: number): Vec2[] {
  if (!by) return r;
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]!.x * r[i]!.y - r[i]!.x * r[j]!.y;
  const d = a > 0 ? by : -by, n = r.length, side = (p: Vec2, q: Vec2): Vec2 => { const l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: (q.y - p.y) / l, y: -(q.x - p.x) / l }; };
  return r.map((p, i) => { const u = side(r[(i + n - 1) % n]!, p), v = side(p, r[(i + 1) % n]!), k = 1 + u.x * v.x + u.y * v.y, m = k > 0.2 ? d / k : d; return { x: Math.round(p.x + (u.x + v.x) * m), y: Math.round(p.y + (u.y + v.y) * m) }; });
}
