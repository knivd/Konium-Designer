/**
 * P-CAD schematics as SchDocs. A net is one by its name on every sheet, as net labels and ports are here in a
 * project of that scope: each piece of a net gets a label where one is needed to keep it together. A part's
 * kind is a library part, each of its gates a unit; power parts are power ports.
 */
import { toBgr } from '../../model/common';
import { SR } from '../../model/sch';
import { uniqueId } from '../../model/schEdit';
import { joinSchRecords } from '../altium/framing';
import { PropertyBag } from '../altium/props';
import { storageStream } from '../altium/schdoc';
import { writeSchLib } from '../altium/schlib';
import { cfbPut, newEntry, writeCfb } from '../cfb/cfb';
import { uniqueIdFor } from '../kicad/board';
import { COL, Fonts, Records, lengthKeys, orientOf, radius, type Props } from '../kicad/schematic';
import { joinPoints, key, linesAt, onLine, runs, tidy } from '../schWires';
import { barred, MIL, PCAD, PIN_TYPES, type PcComp, type PcDesign, type PcPin, type PcShape, type PcSheet, type PcSymbol, type PcSymbolDef, type PcText, type Pt, withHoles } from './model';

export interface PcadSch {
  program: string; sheets: { name: string; bytes: Uint8Array }[]; library: Uint8Array; warnings: string[]; notes: string[];
  /** The pins of each net, as the file has them. */ expected: Set<string>[]; /** Every pin of every part ("R1.2"). */ pins: Set<string>;
  stats: { sheets: number; parts: number; symbols: number };
}
/** A hundredth of a micrometre → the sheet's units (10 mil). */
const K = 1 / (10 * MIL);
const up = (s: string): string => s.trim().toUpperCase();
const ZERO: Pt = { x: 0, y: 0 }, COS = [1, 0, -1, 0], SIN = [0, 1, 0, -1];
interface Pose { at: Pt; turn: number; flip: boolean }
const HERE: Pose = { at: ZERO, turn: 0, flip: false };
function rot(p: Pt, deg: number): Pt {
  const k = (((deg / 90) % 4) + 4) % 4;
  if (Number.isInteger(k)) return { x: p.x * COS[k]! - p.y * SIN[k]!, y: p.x * SIN[k]! + p.y * COS[k]! };
  const a = (deg * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}
/** Turned over (left to right) first, then turned, then put in its place, as this program has them (P-CAD turns first); and back. */
const put = (p: Pose, q: Pt): Pt => { const r = rot({ x: p.flip ? -q.x : q.x, y: q.y }, p.turn); return { x: p.at.x + r.x, y: p.at.y + r.y }; };
const back = (p: Pose, q: Pt): Pt => { const r = rot({ x: q.x - p.at.x, y: q.y - p.at.y }, -p.turn); return { x: p.flip ? -r.x : r.x, y: r.y }; };
const norm = (a: number): number => ((a % 360) + 360) % 360;
const hot = (p: PcPin): Pt => { const e = rot({ x: p.flip ? -p.length : p.length, y: 0 }, p.turn); return { x: p.at.x + e.x, y: p.at.y + e.y }; };

/** The widths of Arial's letters from the space on, in thousandths of its size. */
const WIDE = '278278355556556889667191333333389584278333278278556556556556556556556556556556278278584584584556'.match(/.{3}/g)!.map(Number).concat([1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]);
/** Lines over what stands between two ~ in a text of so many points, from the text's own place. */
function barsOver(s: string, pt: number, look: Props): [Pt, Pt][] {
  const out: [Pt, Pt][] = [], em = pt * 0.7, wide = (t: string): number => ([...t].reduce((n, c) => n + (WIDE[c.charCodeAt(0) - 32] ?? 556), 0) / 1000) * em, just = Number(look.JUSTIFICATION ?? 0), x0 = (-wide(s.replace(/~/g, '')) * (just % 3)) / 2, y = pt * 0.6 - (pt * 0.5 * Math.floor(just / 3)) / 2;
  let x = x0;
  s.split('~').forEach((t, i) => { const e = x + wide(t); if (i % 2 && t) out.push([{ x, y }, { x: e, y }]); x = e; });
  return look.ORIENTATION ? out.map((l) => l.map((p) => ({ x: -p.y, y: p.x })) as [Pt, Pt]) : out;
}
/** How a text stands here: never upside down. */
function lookOf(t: PcText): Props {
  let a = norm(t.turn), along = t.just & 3, above = t.just >> 2;
  a = Math.round(a / 90) * 90 % 360;
  // (turned over after it was turned, from left to right)
  if (t.flip) { if (a % 180) above = 2 - above; else along = 2 - along; }
  if (a === 180 || a === 270) { a -= 180; along = 2 - along; above = 2 - above; }
  return { ORIENTATION: a === 90 ? 1 : 0, JUSTIFICATION: above * 3 + along };
}
const moved = (d: PcSymbolDef, to: (p: Pt) => Pt, p: Pose): PcSymbolDef => {
  const turn = (a: number): number => norm(p.flip ? 180 - (a - p.turn) : a - p.turn);
  const text = (t: PcText): PcText => ({ ...t, at: to(t.at), turn: norm(t.flip ? t.turn + p.turn : t.turn - p.turn), flip: t.flip !== p.flip });
  return {
    pins: d.pins.map((q) => ({ ...q, at: to(q.at), turn: turn(q.flip ? q.turn + 180 : q.turn), flip: false })),
    shapes: d.shapes.map((s): PcShape => { switch (s.kind) { case 'line': return { ...s, a: to(s.a), b: to(s.b) }; case 'poly': return { ...s, pts: s.pts.map(to) }; case 'arc': return { ...s, at: to(s.at), start: norm(p.flip ? 180 - (s.start + s.sweep - p.turn) : s.start - p.turn) }; case 'ieee': return { ...s, at: to(s.at) }; default: return { ...s, text: text(s.text) }; } }),
  };
};
const near = (n: number): number => Math.round(n / 100);
/** The look of a symbol, to know the same one again. */
const print = (d: PcSymbolDef): string => JSON.stringify([d.pins.map((p) => [p.num, near(p.at.x), near(p.at.y), near(p.length), p.turn, p.edge, p.clock, p.showName, p.showNumber]), d.shapes.map((s) => { switch (s.kind) { case 'line': return ['l', ...[s.a, s.b].map((q) => `${near(q.x)},${near(q.y)}`).sort(), s.width]; case 'poly': return ['p', ...s.pts.map((q) => `${near(q.x)},${near(q.y)}`)]; case 'arc': return ['a', near(s.at.x), near(s.at.y), near(s.r), Math.round(s.start), Math.round(s.sweep)]; case 'ieee': return ['i', s.what, near(s.at.x), near(s.at.y)]; default: return ['t', s.text.text, near(s.text.at.x), near(s.text.at.y), s.text.turn]; } })]);

/** A4 to A0. */
const SIZES: [number, number, number][] = [[0, 1150, 760], [1, 1550, 1110], [2, 2230, 1570], [3, 3150, 2230], [4, 4460, 3150]];
/** The design's particulars, as a sheet here calls them. */
const FIELDS: [string, string][] = [['title', 'Title'], ['author', 'Author'], ['revision', 'Revision'], ['date', 'Date'], ['modified date', 'ModifiedDate'], ['company name', 'CompanyName'], ['drawing number', 'DocumentNumber'], ['drawn by', 'DrawnBy'], ['checked by', 'CheckedBy'], ['approved by', 'ApprovedBy'], ['engineer', 'Engineer']];
/** The marks of IEC 60617 that are lines, a height high; and those that are letters. */
const MARKS: Record<string, [number, number][][]> = {
  amplifier: [[[-0.4, -0.5], [-0.4, 0.5], [0.45, 0], [-0.4, -0.5]]],
  hysteresis: [[[-0.6, -0.5], [0.15, -0.5], [0.15, 0.5]], [[-0.15, -0.5], [-0.15, 0.5], [0.6, 0.5]]],
  astable: [[[-0.75, -0.5], [-0.75, 0.5], [-0.25, 0.5], [-0.25, -0.5], [0.25, -0.5], [0.25, 0.5], [0.75, 0.5], [0.75, -0.5]]],
};
const LETTERS: Record<string, string> = { generator: 'G', adder: 'Σ', multiplier: 'Π', complex: 'Φ' };
/** Words that are not a parameter of the part here: they are its name, its kind and its value. */
const SAID = /^(refdes|type|value|comment)$/i;

/** `padsOf`: a pattern's pads as its library names them, for parts whose pins have other numbers. */
export function convertPcadSch(d: PcDesign, stem: string, footprintLib?: string, padsOf?: (pattern: string) => string[] | undefined): PcadSch {
  const tool = d.tool ?? PCAD;
  const warnings: string[] = [], notes: string[] = [], once = (l: string[], w: string): void => { if (!l.includes(w)) l.push(w); };
  const heightOf = (style: string): number => (d.styles.get(style) ?? [...d.styles.values()][0])?.height ?? 100 * MIL;
  /** Lettering: capitals of a height; a point here has capitals of 5 mil, and its letters are wider set than such programs' own. A True Type style's height is that of a line. */
  const mm = (t: PcText): number => { const st = d.styles.get(t.style), f = st?.font, h = heightOf(t.style) / MIL; return Math.min(20, (f ? (f.height / MIL) * 0.119 : tool.points(h, st?.width ? st.width / MIL : h)) * 0.127); };
  const fontOf = (fonts: Fonts, t: PcText): number => { const f = d.styles.get(t.style)?.font; return fonts.id(mm(t), f?.bold, f?.italic, f?.face || undefined); };

  /* ── the kinds of part, their gates as units ── */
  interface Unit { symbol: string; def: PcSymbolDef; numbers: string[]; names: string[]; types: number[] }
  interface LibPart { ref: string; comp: PcComp; units: Unit[]; hidden: { des: string; net: string; type: number }[]; prefix: string }
  const def = new Map<string, PcSymbolDef>(d.symbols), sheetSymbols = d.sheets.flatMap((s) => s.symbols);
  const poseOf = (s: PcSymbol): Pose => ({ at: s.at, turn: norm(s.flip ? -s.turn : s.turn), flip: s.flip }), own = new Map<PcSymbol, PcSymbolDef>();
  for (const s of sheetSymbols) {
    const p = poseOf(s), o = s.own ? moved(s.own, (q) => back(p, q), p) : def.get(s.name);
    if (o) { own.set(s, o); if (!def.has(s.name)) def.set(s.name, o); }
  }
  const compOf = (s: PcSymbol): PcComp | undefined => d.comps.get(d.insts.get(s.ref)?.comp ?? ''), netIndex = new Map<string, string>();
  for (const n of d.nets) for (const p of n.pins) netIndex.set(p, n.name);
  /** A gate's pins by number: from its kind where that lists them, else as the symbol has them. */
  const unitOf = (s: PcSymbol, comp: PcComp | undefined): Unit => {
    const o = own.get(s) ?? { pins: [], shapes: [] }, mine = comp?.pins.filter((p) => p.part === s.part || (p.part < 0 || p.part > 250)) ?? [];
    const row = (p: PcPin) => mine.find((q) => q.sym === p.num);
    return { symbol: s.name, def: o, numbers: o.pins.map((p) => s.over?.get(p.num)?.number || p.number || row(p)?.des || p.own || String(p.num)), names: o.pins.map((p) => s.over?.get(p.num)?.name || p.name || row(p)?.name || p.ownName || ''), types: o.pins.map((p) => PIN_TYPES[row(p)?.type ?? 0] ?? 4) };
  };
  const lib = new Map<string, LibPart>(), refs = new Set<string>(), libOf = new Map<PcSymbol, { lp: LibPart; unit: number }>(), isPower = (s: PcSymbol): boolean => { const o = own.get(s); return compOf(s)?.kind === 'power' && o?.pins.length === 1; };
  const byRef = new Map<string, PcSymbol[]>();
  sheetSymbols.forEach((s, i) => { if (isPower(s)) return; const k = s.ref ? up(s.ref) : `\0${i}`; byRef.set(k, [...(byRef.get(k) ?? []), s]); });
  for (const list of byRef.values()) {
    const comp = compOf(list[0]!), units: Unit[] = [], total = Math.max(comp?.parts ?? 1, ...list.map((s) => s.part)), at = new Map<PcSymbol, number>();
    for (const s of list) { units[s.part - 1] = unitOf(s, comp); at.set(s, s.part - 1); }
    // (a pin of gate 0 is in no symbol, and joins the net its name says)
    // A gate that is on no sheet: its symbol from another, its pins from the kind of part
    for (let k = 0; k < total; k++) if (!units[k]) {
      const name = comp?.symbols.find((x) => x.part === k + 1)?.name ?? list[0]!.name, o = def.get(name) ?? { pins: [], shapes: [] };
      units[k] = unitOf({ ...list[0]!, name, part: k + 1, own: undefined }, comp);
      const mine = comp?.pins.filter((p) => p.part === k + 1) ?? [];
      units[k] = { symbol: name, def: o, numbers: o.pins.map((p, i) => mine.find((q) => q.sym === p.num)?.des ?? `?${i + 1}`), names: o.pins.map((p) => mine.find((q) => q.sym === p.num)?.name ?? p.name), types: o.pins.map((p) => PIN_TYPES[mine.find((q) => q.sym === p.num)?.type ?? 0] ?? 4) };
    }
    const hidden = (comp?.pins.filter((p) => p.part === 0) ?? []).map((p) => ({ des: p.des, net: netIndex.get(`${list[0]!.ref}-${p.des}`) ?? p.name, type: PIN_TYPES[p.type] ?? 7 }));
    const k = JSON.stringify([comp?.name ?? list[0]!.name, units.map((u) => [u.symbol, u.numbers, print(u.def)]), hidden]);
    let lp = lib.get(k);
    if (!lp) {
      const want = (comp?.name || list[0]!.name || 'Part').trim();
      let ref = want;
      for (let n = 2; refs.has(up(ref)); n++) ref = `${want}_${n}`;
      refs.add(up(ref));
      lp = { ref, comp: comp ?? { name: want, prefix: '', kind: 'normal', parts: 1, pins: [], symbols: [], pattern: '', pads: [], attrs: [] }, units, hidden, prefix: comp?.prefix || /^[A-Za-z]+/.exec(list[0]!.ref)?.[0] || 'U' };
      lib.set(k, lp);
    }
    for (const s of list) libOf.set(s, { lp, unit: at.get(s)! });
  }

  /* ── drawing ── */
  const pen = (w: number): number => (w >= 28 * MIL ? 3 : w >= 15 * MIL ? 2 : 1);
  const sketch = (rr: Records, s: PcShape, P: (q: Pt) => Pt, owner: Props, fonts: Fonts | null, c: { line: number; text: number; fill: number }): void => {
    switch (s.kind) {
      case 'line': rr.points({ RECORD: SR.POLYLINE, ...owner, LINEWIDTH: pen(s.width), COLOR: c.line, ...(s.dash ? { LINESTYLE: s.dash } : {}) }, [P(s.a), P(s.b)]); break;
      case 'poly': if (s.pts.length > 2) rr.points({ RECORD: SR.POLYGON, ...owner, LINEWIDTH: 1, COLOR: c.fill, AREACOLOR: c.fill, ISSOLID: true }, (s.holes ? withHoles(s.pts, s.holes) : s.pts).map(P)); break;
      case 'arc': if (s.sweep >= 360) rr.add({ RECORD: SR.ELLIPSE, ...owner, LINEWIDTH: pen(s.width), COLOR: c.line, AREACOLOR: COL.fill, ISSOLID: false, TRANSPARENT: true, ...radius('RADIUS', s.r * K), ...radius('SECONDARYRADIUS', s.r * K) }, { LOCATION: P(s.at) }); else rr.add({ RECORD: SR.ARC, ...owner, LINEWIDTH: pen(s.width), COLOR: c.line, ...radius('RADIUS', s.r * K), STARTANGLE: norm(s.start), ENDANGLE: norm(s.start + s.sweep) }, { LOCATION: P(s.at) }); break;
      case 'text': case 'field': {
        const at = P(s.text.at), look = lookOf(s.text), lines = s.text.text.trimEnd().split(/\r?\n/), step = (heightOf(s.text.style) * 1.25) * K, v = s.text.just >> 2, lift = v === 0 ? lines.length - 1 : v === 1 ? (lines.length - 1) / 2 : 0;
        lines.forEach((l1, n) => { const l = tool.bars ? l1.replace(/~/g, '') : l1; if (l.trim()) { const o = (lift - n) * step; if (l !== l1) for (const b of barsOver(l1, mm(s.text) / 0.127, look)) rr.points({ RECORD: SR.POLYLINE, ...owner, LINEWIDTH: 0, COLOR: c.text }, b.map((q) => (look.ORIENTATION ? { x: at.x - o + q.x, y: at.y + q.y } : { x: at.x + q.x, y: at.y + o + q.y }))); rr.add({ RECORD: SR.LABEL, ...owner, TEXT: l, FONTID: fonts ? fontOf(fonts, s.text) : 1, COLOR: c.text, ...look }, { LOCATION: look.ORIENTATION ? { x: at.x - o, y: at.y } : { x: at.x, y: at.y + o } }); } });
        break;
      }
      case 'ieee': {
        // A qualifier of IEC 60617, about its point: in lines, or its letter
        const c1 = s.what.toLowerCase(), l = MARKS[c1], h = s.size;
        if (l) for (const run of l) rr.points({ RECORD: SR.POLYLINE, ...owner, LINEWIDTH: 1, COLOR: c.line }, run.map(([x, y]) => P({ x: s.at.x + x * h, y: s.at.y + y * h })));
        else rr.add({ RECORD: SR.LABEL, ...owner, TEXT: LETTERS[c1] ?? s.what, FONTID: fonts ? fonts.id(Math.min(20, (h / MIL / 5) * 0.127)) : 1, COLOR: c.text, ORIENTATION: 0, JUSTIFICATION: 4 }, { LOCATION: P(s.at) });
        break;
      }
    }
  };
  const ink = { line: COL.body, text: COL.body, fill: COL.body }, graphic = { line: COL.graphic, text: toBgr(0x1f5f1f), fill: COL.graphic };
  /** A rectangle drawn in four lines is the body: filled, behind the rest. */
  const bodyOf = (l: PcShape[]): { x0: number; y0: number; x1: number; y1: number; of: Set<PcShape> } | null => {
    const lines = l.filter((s): s is Extract<PcShape, { kind: 'line' }> => s.kind === 'line'), xs = lines.flatMap((s) => [s.a.x, s.b.x]), ys = lines.flatMap((s) => [s.a.y, s.b.y]);
    if (lines.length < 4) return null;
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), of = new Set<PcShape>(), side = (hit: (s: (typeof lines)[number]) => boolean, len: number, along: (s: (typeof lines)[number]) => number): boolean => { let n = 0; for (const s of lines) if (hit(s)) { n += along(s); of.add(s); } return n >= len - 200; };
    const w = (s: (typeof lines)[number]): number => Math.abs(s.a.x - s.b.x), h = (s: (typeof lines)[number]): number => Math.abs(s.a.y - s.b.y), at = (a: number, b: number): boolean => Math.abs(a - b) <= 100;
    return x1 > x0 && y1 > y0 && side((s) => at(s.a.y, y0) && at(s.b.y, y0), x1 - x0, w) && side((s) => at(s.a.y, y1) && at(s.b.y, y1), x1 - x0, w) && side((s) => at(s.a.x, x0) && at(s.b.x, x0), y1 - y0, h) && side((s) => at(s.a.x, x1) && at(s.b.x, x1), y1 - y0, h) ? { x0, y0, x1, y1, of } : null;
  };
  const drawUnit = (rr: Records, u: Unit, P: (q: Pt) => Pt, pose: Pose, owner: Props, fonts: Fonts | null): void => {
    const Q = (q: Pt): Pt => P(put(pose, q)), body = bodyOf(u.def.shapes);
    if (body) { const a = Q({ x: body.x0, y: body.y0 }), b = Q({ x: body.x1, y: body.y1 }), w = Math.max(...[...body.of].map((s) => (s.kind === 'line' ? s.width : 0))); rr.add({ RECORD: SR.RECTANGLE, ...owner, LINEWIDTH: pen(w), COLOR: COL.body, AREACOLOR: COL.fill, ISSOLID: true }, { LOCATION: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, CORNER: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } }); }
    for (const s of u.def.shapes) {
      if (body?.of.has(s)) continue;
      if (s.kind === 'text' || s.kind === 'field') { const t = s.text; sketch(rr, { ...s, text: { ...t, at: put(pose, t.at), turn: norm(t.flip === pose.flip ? t.turn + pose.turn : t.turn - pose.turn), flip: t.flip !== pose.flip } }, P, owner, fonts, ink); continue; }
      if (s.kind === 'arc') { sketch(rr, { ...s, at: put(pose, s.at), start: norm((pose.flip ? 180 - s.start - s.sweep : s.start) + pose.turn) }, P, owner, fonts, ink); continue; }
      sketch(rr, s, Q, owner, fonts, ink);
    }
    u.def.pins.forEach((p, i) => {
      const inner = Q(p.at), end = Q(hot(p)), far = p.length ? end : Q(hot({ ...p, length: 100 * MIL })), name = u.names[i] || u.numbers[i]!;
      rr.add({ RECORD: SR.PIN, ...owner, ELECTRICAL: u.types[i], ...(p.edge ? { SYMBOL_OUTEREDGE: p.edge === 1 ? 1 : p.edge === 2 ? 4 : 17 } : {}), ...(p.clock ? { SYMBOL_INNEREDGE: 3 } : {}), PINCONGLOMERATE: orientOf(inner, far) | (p.showName && u.names[i] ? 8 : 0) | (p.showNumber ? 16 : 0), ...lengthKeys(Math.hypot(end.x - inner.x, end.y - inner.y)), NAME: barred(name), DESIGNATOR: u.numbers[i], COLOR: COL.pin }, { LOCATION: inner });
    });
  };
  const hiddenPins = (rr: Records, lp: LibPart, at: Pt, owner: Props): void => { for (const h of lp.hidden) rr.add({ RECORD: SR.PIN, ...owner, OWNERPARTID: 0, ELECTRICAL: h.type, PINCONGLOMERATE: 1 | 4, PINLENGTH: 0, NAME: h.net, DESIGNATOR: h.des, COLOR: COL.pin, HIDDENNETNAME: h.net }, { LOCATION: at }); };
  const footprintRecords = (rr: Records, owner: number | undefined, at: number, fp: string, comp?: PcComp): void => {
    if (!fp) return;
    const l = rr.add({ RECORD: SR.IMPLEMENTATION_LIST, ...(owner === undefined ? {} : { OWNERINDEX: owner }), OWNERPARTID: -1 });
    const impl = rr.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: l - at, OWNERPARTID: -1, USECOMPONENTLIBRARY: true, DESCRIPTION: '', MODELNAME: fp, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1, MODELDATAFILEENTITY0: fp, MODELDATAFILEKIND0: 'PCBLib', MODELDATAFILE0: footprintLib ?? '', ISCURRENT: true, UNIQUEID: uniqueId() });
    const maps = rr.add({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl - at, OWNERPARTID: -1 }), names = padsOf?.(fp), by = new Map<string, string[]>();
    comp?.pads.forEach((pin, i) => { const pad = names?.[i]; if (pin && pad) by.set(pin, [...(by.get(pin) ?? []), pad]); });
    if ([...by].some(([pin, l]) => l.length > 1 || l[0] !== pin)) for (const [pin, l] of by) rr.add({ RECORD: SR.MAP_DEFINER, OWNERINDEX: maps - at, OWNERPARTID: -1, DESINTF: pin, DESIMPCOUNT: l.length, ...Object.fromEntries(l.map((pad, k) => [`DESIMP${k}`, pad])) });
    rr.add({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl - at, OWNERPARTID: -1 });
  };

  /* ── the sheets ── */
  const placed = new Set<string>();
  // Nets in more pieces than one, and names somebody gave: those the program gives itself are not shown
  const pieces = new Map<string, number>(), own1 = tool.auto;
  const sheets = d.sheets.map((s) => {
    const pinsAt = s.symbols.flatMap((q) => (own.get(q)?.pins ?? []).map((p, i) => ({ s: q, p, i, at: put(poseOf(q), hot(p)), net: q.own?.pins[i]?.net ?? q.nets?.get(p.num) ?? '' })));
    const wires = tidy(around(s, pinsAt.map((p) => ({ at: p.at, net: p.net, to: put(poseOf(p.s), p.p.at) })), () => once(notes, `A wire that runs over the end of a pin or a wire of another net does not join it in ${tool.name}: taken round it here`))), { find, join } = joinPoints();
    for (const [a, b] of wires) join(key(a), key(b));
    const netAt = new Map<string, string>(), on = linesAt(wires), touch = (p: Pt): void => { for (const i of on(p)) join(key(p), key(wires[i]![0])); };
    for (const [a, b] of wires) { touch(a); touch(b); }
    for (const p of pinsAt) touch(p.at);
    for (const w of s.wires) if (!w.bus && w.net) netAt.set(find(key(w.a)), w.net);
    const groups = new Set([...wires.map(([a]) => find(key(a))), ...pinsAt.filter((p) => p.net).map((p) => find(key(p.at)))]);
    for (const p of pinsAt) if (p.net && !netAt.has(find(key(p.at)))) netAt.set(find(key(p.at)), p.net);
    for (const g of groups) { const n = netAt.get(g); if (n) pieces.set(n, (pieces.get(n) ?? 0) + 1); }
    return { s, wires, find, netAt, pinsAt, groups };
  });

  // A port, a supply and a name on a wire do not find each other here: a net that has more than one of them has a name in every piece
  const saidBy = new Map<string, Set<string>>(), say = (net: string, by: string): void => { const l = saidBy.get(net); if (l) l.add(by); else saidBy.set(net, new Set([by])); }, mixed = (net: string): boolean => (saidBy.get(net)?.size ?? 0) > 1;
  for (const { s, find, netAt, groups, pinsAt } of sheets) {
    const ports = new Set(s.ports.filter((p) => shaped(p.type)).map((p) => find(key(p.at)))), power = new Set(pinsAt.filter((p) => isPower(p.s)).map((p) => find(key(p.at))));
    for (const g of groups) { const n = netAt.get(g); if (!n) continue; if (ports.has(g)) say(n, 'port'); if (power.has(g)) say(n, 'supply'); if (!ports.has(g) && !power.has(g)) say(n, 'name'); }
    for (const p of s.ports) if (!shaped(p.type)) say(p.net, 'name');
  }

  const names = new Map<string, string>();
  d.sheets.forEach((s, i) => { const n = d.sheets.length === 1 ? stem : `${stem} ${s.name.replace(/[\\/:*?"<>|]/g, '_') || i + 1}`; let to = n; for (let k = 2; [...names.values()].includes(`${to}.SchDoc`); k++) to = `${n} ${k}`; names.set(s.name, `${to}.SchDoc`); });
  const files = sheets.map(({ s, wires, find, netAt, pinsAt, groups }) => {
    const name = names.get(s.name)!, rr = new Records(), fonts = new Fonts();
    rr.bags.push(PropertyBag.from({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: 0 }), PropertyBag.from({ RECORD: SR.SHEET }));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const see = (p: Pt): void => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); };
    for (const w of s.wires) { see(w.a); see(w.b); }
    for (const p of pinsAt) see(p.at);
    const seeShape = (q: PcShape, P: (p: Pt) => Pt): void => { if (q.kind === 'line') { see(P(q.a)); see(P(q.b)); } else if (q.kind === 'poly') q.pts.forEach((p) => see(P(p))); else if (q.kind === 'arc') { const c = P(q.at); see({ x: c.x - q.r, y: c.y - q.r }); see({ x: c.x + q.r, y: c.y + q.r }); } else if (q.kind !== 'ieee') { const t = q.text, a = P(t.at), l = t.text.length * heightOf(t.style) * 0.7, k = t.just & 3, up1 = Math.round(t.turn / 90) % 2 !== 0; for (const e of [-l * k / 2, l * (1 - k / 2)]) see(up1 ? { x: a.x, y: a.y + e } : { x: a.x + e, y: a.y }); } };
    for (const q of s.shapes) seeShape(q, (p) => p);
    for (const q of s.symbols) for (const h of own.get(q)?.shapes ?? []) seeShape(h, (p) => put(poseOf(q), p));
    if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = d.size.w || 11_000 * MIL; y1 = d.size.h || 8500 * MIL; }
    const frame = bodyOf(s.shapes.filter((q) => q.kind === 'line' && [q.a, q.b].some((p) => p.x <= x0 + 100 || p.x >= x1 - 100 || p.y <= y0 + 100 || p.y >= y1 - 100))) !== null, pad = frame ? 20 : 50;
    const W = Math.ceil(((x1 - x0) * K + 2 * pad) / 10) * 10, H = Math.ceil(((y1 - y0) * K + 2 * pad) / 10) * 10, page = SIZES.find(([, w, h]) => !frame && W <= w && H <= h), w = page?.[1] ?? W, h = page?.[2] ?? H;
    const ox = Math.round((w - (x1 - x0) * K) / 20) * 10 - x0 * K, oy = Math.round((h - (y1 - y0) * K) / 20) * 10 - y0 * K, off = (v: number, o: number): number => o - (((v * K + o) % 10) + 10) % 10;
    const rx = off(s.wires[0]?.a.x ?? 0, ox), ry = off(s.wires[0]?.a.y ?? 0, oy), P = (p: Pt): Pt => ({ x: Math.round((rx + p.x * K) * 1e5) / 1e5, y: Math.round((ry + p.y * K) * 1e5) / 1e5 });

    const small: PcText = { at: ZERO, text: '', turn: 0, flip: false, just: 0, style: d.styles.has('(WireStyle)') ? '(WireStyle)' : '', shown: true };

    /** Which way a supply points: from its pin's end to where it is drawn; one drawn all round it, away from its wire. */
    const standsAt = (o: PcSymbolDef, pin: PcPin, pose: Pose, end: Pt): number => {
      if (pin.length) return orientOf(P(end), P(put(pose, pin.at)));
      const c = centreOf(o), inner = c && Math.hypot(c.x - pin.at.x, c.y - pin.at.y) > 10 * MIL ? put(pose, { x: pin.at.x + (pin.turn === 0 ? -MIL : pin.turn === 180 ? MIL : 0), y: pin.at.y + (pin.turn === 90 ? -MIL : pin.turn === 270 ? MIL : 0) }) : undefined, w = s.wires.find((l) => !l.bus && (key(l.a) === key(end) || key(l.b) === key(end)));
      if (inner) return orientOf(P(end), P(inner));
      return w ? orientOf(P(key(w.a) === key(end) ? w.b : w.a), P(end)) : 1;
    };
    /* parts */
    for (const q of s.symbols) {
      const pose = poseOf(q), o = own.get(q), inst = d.insts.get(q.ref);
      if (!o) { once(warnings, `A symbol that is not in the file: ${q.name}`); continue; }
      if (isPower(q)) {
        const pin = o.pins[0]!, end = put(pose, hot(pin)), net = netAt.get(find(key(end))) || q.own?.pins[0]?.net || pin.name || q.name, shownAs = q.attrs.find((a) => a.shown && /^(type|value)$/i.test(a.name));
        rr.add({ RECORD: SR.POWER_PORT, OWNERPARTID: -1, STYLE: powerStyle(o, /GND|GROUND|EARTH|VSS|^0V|КОРП|ЗЕМЛ|ОБЩ/i.test(net)), SHOWNETNAME: shownAs !== undefined || pin.showName, TEXT: barred(net), ORIENTATION: standsAt(o, pin, pose, end), COLOR: COL.power, FONTID: fontOf(fonts, shownAs ?? { ...small, style: pin.style }), UNIQUEID: uniqueId() }, { LOCATION: P(end) });
        continue;
      }
      placed.add(q.ref || `${s.name} ${key(q.at)}`);
      const { lp, unit } = libOf.get(q)!, at = P(q.at);
      const ci = rr.add({ RECORD: SR.COMPONENT, OWNERPARTID: -1, LIBREFERENCE: lp.ref, PARTCOUNT: lp.units.length + 1, DISPLAYMODECOUNT: 1, CURRENTPARTID: unit + 1, ORIENTATION: Math.round(pose.turn / 90) % 4, ISMIRRORED: q.flip || undefined, AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: lp.ref, SOURCELIBRARYNAME: `${stem}.SchLib`, UNIQUEID: uniqueIdFor(q.ref ? `${tool.key}:${stem}:${q.ref}` : `${tool.key}:${stem}:${s.name}:${key(q.at)}`) }, { LOCATION: at });
      lp.units.forEach((u, k) => drawUnit(rr, k === unit ? { ...u, def: o } : u, P, pose, { OWNERINDEX: ci - 1, OWNERPARTID: k + 1 }, fonts));
      hiddenPins(rr, lp, at, { OWNERINDEX: ci - 1 });
      const none: PcText = { at: q.at, text: '', turn: 0, flip: false, just: 0, style: '', shown: false }, of = (n: RegExp) => q.attrs.find((a) => n.test(a.name)), ref = of(/^refdes$/i), value = of(/^value$/i), type = of(/^type$/i);
      const field = (rec: number, nm: string, text: string, t: PcText): void => { rr.add({ RECORD: rec, OWNERINDEX: ci - 1, OWNERPARTID: -1, NAME: nm, TEXT: text, FONTID: fontOf(fonts, t), COLOR: COL.text, ...lookOf(t), ISHIDDEN: t.shown && text.trim() ? undefined : true }, { LOCATION: P(t.at) }); };
      field(SR.DESIGNATOR, 'Designator', q.ref || `${lp.prefix}?`, ref ?? none);
      const val = value?.text.trim() || inst?.value.trim() || '', shown = val ? value : type;
      field(SR.PARAMETER, 'Comment', val || lp.comp.name || lp.ref, shown ?? none);
      if (val && type?.shown) field(SR.PARAMETER, 'Type', type.text || lp.comp.name || lp.ref, type);
      for (const a of q.attrs) if (!SAID.test(a.name)) field(SR.PARAMETER, a.name, a.text, a);
      footprintRecords(rr, ci - 1, 1, inst?.pattern || lp.comp.pattern, lp.comp);
    }

    /* wires, joints, buses, and names where a net needs one to stay together or somebody named it */
    const keep = new Set([...pinsAt.map((p) => key(p.at)), ...s.ports.map((p) => key(p.at))]);
    for (const l of runs(wires, keep)) rr.points({ RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, l.map(P));
    for (const w1 of s.wires) if (w1.bus) rr.points({ RECORD: SR.BUS, OWNERPARTID: -1, LINEWIDTH: 2, COLOR: COL.bus }, [P(w1.a), P(w1.b)]);
    for (const e of s.entries) rr.add({ RECORD: SR.BUS_ENTRY, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire }, { LOCATION: P(e.a), CORNER: P(e.b) });
    for (const j of s.junctions) rr.add({ RECORD: SR.JUNCTION, OWNERPARTID: -1, COLOR: COL.wire }, { LOCATION: P(j) });
    for (const b of s.blocks ?? []) {
      const a = P({ x: Math.min(b.a.x, b.b.x), y: Math.max(b.a.y, b.b.y) }), c = P({ x: Math.max(b.a.x, b.b.x), y: Math.min(b.a.y, b.b.y) }), child = names.get(b.sheet) ?? '';
      const si = rr.add({ RECORD: SR.SHEET_SYMBOL, OWNERPARTID: -1, ...radius('XSIZE', Math.max(1, c.x - a.x)), ...radius('YSIZE', Math.max(1, a.y - c.y)), LINEWIDTH: 1, COLOR: COL.sheet, AREACOLOR: COL.sheetFill, ISSOLID: true, UNIQUEID: uniqueIdFor(`${tool.key}:${stem}:block:${s.name}:${b.sheet}`) }, { LOCATION: a });
      rr.add({ RECORD: SR.SHEET_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: b.name || b.sheet, FONTID: b.label ? fontOf(fonts, b.label) : 1, COLOR: COL.text, ...(b.label ? lookOf(b.label) : {}) }, { LOCATION: b.label ? P(b.label.at) : { x: a.x, y: a.y + 2 } });
      rr.add({ RECORD: SR.FILE_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: child, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: a.x, y: c.y - 10 } });
      for (const p of b.pins) {
        const q = P(p.at), side = Math.abs(q.x - a.x) < 0.5 ? 0 : Math.abs(q.x - c.x) < 0.5 ? 1 : Math.abs(q.y - a.y) < 0.5 ? 2 : 3, from = (side < 2 ? a.y - q.y : q.x - a.x) / 10, whole = Math.floor(from + 1e-9), part = Math.round((from - whole) * 1e6);
        rr.add({ RECORD: SR.SHEET_ENTRY, OWNERINDEX: si - 1, OWNERPARTID: -1, NAME: barred(p.net), SIDE: side, DISTANCEFROMTOP: whole, ...(part ? { DISTANCEFROMTOP_FRAC1: part } : {}), IOTYPE: 0, STYLE: side < 2 ? 3 : 7, COLOR: COL.sheet, AREACOLOR: COL.portFill, TEXTCOLOR: COL.sheet, TEXTFONTID: 1, UNIQUEID: uniqueId() });
      }
    }
    const labelled = new Set<string>(), ported = new Set<string>(), label = (net: string, at: Pt, look: Props, font: number): void => { rr.add({ RECORD: SR.NET_LABEL, OWNERPARTID: -1, TEXT: barred(net), FONTID: font, COLOR: COL.wire, ...look, UNIQUEID: uniqueId() }, { LOCATION: P(at) }); };
    for (const p of s.ports) {
      if (!p.net) continue;
      const turn = ((Math.round((p.flip ? 180 - p.turn : p.turn) / 90) % 4) + 4) % 4, st = d.styles.has('(PortStyle)') ? '(PortStyle)' : '(WireStyle)', t: PcText = { at: p.at, text: '', flip: false, shown: true, style: st, turn: turn * 90, just: p.type % 2 ? 1 : 0 };
      // With no outline, or its pin upright under its middle: a net label, as P-CAD has the name
      if (!shaped(p.type)) { labelled.add(find(key(p.at))); label(p.net, p.at, lookOf(t), fontOf(fonts, t)); continue; }
      ported.add(find(key(p.at)));
      const tall = heightOf(st) * K, wide = Math.max(30, Math.ceil((p.net.replace(/~/g, '').length * tall * 0.95 + tall * 1.6) / 10) * 10), at = P(p.at);
      rr.add({ RECORD: SR.PORT, OWNERPARTID: -1, NAME: barred(p.net), STYLE: (turn % 2 ? 4 : 0) + (p.type % 8 === 4 ? 1 : p.type % 8 === 6 ? 2 : p.type % 8 === 0 ? 3 : 0), IOTYPE: 0, WIDTH: wide, HEIGHT: Math.max(10, Math.ceil((tall * 1.5) / 10) * 10), ALIGNMENT: 0, COLOR: COL.port, AREACOLOR: COL.portFill, TEXTCOLOR: COL.port, FONTID: fontOf(fonts, t), UNIQUEID: uniqueId() }, { LOCATION: turn === 2 ? { x: at.x - wide, y: at.y } : turn === 3 ? { x: at.x, y: at.y - wide } : at });
    }
    for (const w1 of s.wires) if (w1.label && w1.net) { const g = find(key(w1.a)), t = w1.label; labelled.add(g); if (w1.bus) sketch(rr, { kind: 'text', text: { ...t, text: t.text || w1.net } }, P, { OWNERPARTID: -1 }, fonts, graphic); else label(w1.net, nearest(t.at, w1.a, w1.b), lookOf(t), fontOf(fonts, t)); }
    const powered = new Set(pinsAt.filter((p) => isPower(p.s)).map((p) => find(key(p.at))));
    const wiresOf = new Map<string, [Pt, Pt][]>(), pinOf = new Map<string, Pt>();
    for (const w1 of wires) { const g = find(key(w1[0])), l = wiresOf.get(g); if (l) l.push(w1); else wiresOf.set(g, [w1]); }
    for (const p of pinsAt) { const g = find(key(p.at)); if (!pinOf.has(g)) pinOf.set(g, p.at); }
    for (const g of groups) {
      const net = netAt.get(g);
      if (!net || labelled.has(g) || ((powered.has(g) || ported.has(g)) && !mixed(net)) || (own1.test(net) && (pieces.get(net) ?? 0) < 2)) continue;
      // (on the longest wire that lies flat, past its left end)
      const mine = (wiresOf.get(g) ?? []).sort(([a, b], [c, e]) => Number(c.y === e.y) - Number(a.y === b.y) || Math.hypot(c.x - e.x, c.y - e.y) - Math.hypot(a.x - b.x, a.y - b.y))[0], pin = pinOf.get(g);
      if (mine) { const [a, b] = mine, flat = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y), l = flat ? (a.x < b.x ? a : b) : a.y < b.y ? a : b; label(net, l, { ORIENTATION: flat ? 0 : 1, JUSTIFICATION: 0 }, fontOf(fonts, small)); } else if (pin) label(net, pin, { ORIENTATION: 0, JUSTIFICATION: 0 }, fontOf(fonts, small));
    }
    for (const q of s.shapes) sketch(rr, q, P, { OWNERPARTID: -1 }, fonts, graphic);
    for (const [k, nm] of FIELDS) { const v = d.fields.get(k); if (v) rr.add({ RECORD: SR.PARAMETER, OWNERPARTID: -1, NAME: nm, TEXT: v, FONTID: 1, COLOR: COL.text, ISHIDDEN: true }, { LOCATION: { x: 10, y: 10 } }); }
    // Pins' names and numbers have the document's own font: here the one most pins have
    const styles = new Map<string, number>();
    for (const p of pinsAt) styles.set(p.p.style, (styles.get(p.p.style) ?? 0) + 1);
    const pinStyle = [...styles].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { name, rr, fonts, w, h, page: page?.[0], frame, font: pinStyle === undefined ? 1 : fontOf(fonts, { ...small, style: pinStyle }) };
  });

  const ports = new Set(sheetSymbols.filter(isPower).map((q) => q.ref)), expected = d.nets.map((n) => new Set(n.pins.filter((p) => !ports.has(p.replace(/-[^-]*$/, ''))))).filter((n) => n.size > 1);
  if (d.skipped.size) warnings.push(`Left out, not known here: ${[...d.skipped].map(([k, n]) => `${k} (${n})`).slice(0, 6).join(', ')}`);
  const library = [...lib.values()].map((lp) => {
    const rr = new Records(), P = (p: Pt): Pt => ({ x: Math.round(p.x * K * 1e5) / 1e5, y: Math.round(p.y * K * 1e5) / 1e5 }), text = lp.comp.attrs.find((a) => /^description$/i.test(a.name))?.text ?? '';
    rr.add({ RECORD: SR.COMPONENT, LIBREFERENCE: lp.ref, COMPONENTDESCRIPTION: text || undefined, PARTCOUNT: lp.units.length + 1, DISPLAYMODECOUNT: 1, OWNERPARTID: -1, CURRENTPARTID: 1, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: lp.ref, UNIQUEID: uniqueId() });
    lp.units.forEach((u, k) => drawUnit(rr, u, P, HERE, { OWNERPARTID: k + 1 }, null));
    hiddenPins(rr, lp, ZERO, {});
    rr.add({ RECORD: SR.DESIGNATOR, OWNERPARTID: -1, NAME: 'Designator', TEXT: `${lp.prefix}?`, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: 10 } });
    rr.add({ RECORD: SR.PARAMETER, OWNERPARTID: -1, NAME: 'Comment', TEXT: '*', FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: -10 } });
    footprintRecords(rr, undefined, 0, lp.comp.pattern, lp.comp);
    return { libRef: lp.ref, description: text, parts: lp.units.length, bags: rr.bags };
  });
  const allPins = new Set([...byRef.values()].flatMap((l) => { const { lp } = libOf.get(l[0]!)!; return [...lp.units.flatMap((u) => u.numbers), ...lp.hidden.map((h) => h.des)].map((n) => `${l[0]!.ref}.${n}`); }));
  return {
    program: d.program, pins: allPins,
    sheets: files.map(({ name, rr, fonts, w, h, page, frame, font }) => {
      rr.bags[1] = PropertyBag.from({ RECORD: SR.SHEET, ...fonts.keys(), USEMBCS: true, ISBOC: true, SHEETSTYLE: page ?? 0, ...(page === undefined ? { USECUSTOMSHEET: true } : {}), CUSTOMX: w, CUSTOMY: h, CUSTOMXZONES: 4, CUSTOMYZONES: 4, CUSTOMMARGINWIDTH: 20, BORDERON: !frame, TITLEBLOCKON: false, AREACOLOR: toBgr(0xffffff), SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, HOTSPOTGRIDON: true, HOTSPOTGRIDSIZE: 4, SYSTEMFONT: font });
      rr.bags[0]!.setRaw('WEIGHT', String(rr.bags.length - 1));
      const top = newEntry('Root Entry', 'root');
      cfbPut(top, 'FileHeader', joinSchRecords(rr.bags.map((bag) => ({ kind: 0, data: bag.toBytes(), bag }))));
      cfbPut(top, 'Storage', storageStream([]));
      return { name, bytes: writeCfb(top) };
    }),
    library: writeSchLib(library), warnings, notes, expected, stats: { sheets: files.length, parts: placed.size, symbols: library.length },
  };
}
/** The port shapes with no outline: a net's name on its wire. */
const PORT_BARE = new Set([19, 20, 23, 24]);
/** One whose pin stands upright under its middle is a name too. */
const shaped = (type: number): boolean => !PORT_BARE.has(type) && type % 2 === 0;
/** The wires of a sheet, each taken round the ends of another net it runs over: here they would join it. */
function around(s: PcSheet, pins: { at: Pt; net: string; to: Pt }[], said: () => void): [Pt, Pt][] {
  const wires = s.wires.filter((w) => !w.bus), ends = [...pins, ...wires.flatMap((w) => [[w.a, w.b], [w.b, w.a]].map(([at, o]) => ({ at: at!, net: w.net, to: { x: 2 * at!.x - o!.x, y: 2 * at!.y - o!.y } })))], out: [Pt, Pt][] = [];
  const rows = new Map<string, typeof ends>(), row = (flat: boolean, p: Pt): string => (flat ? `y${p.y}` : `x${p.x}`);
  for (const e of ends) for (const f of [true, false]) { const l = rows.get(row(f, e.at)); if (l) l.push(e); else rows.set(row(f, e.at), [e]); }
  for (const w of wires) {
    const flat = w.a.y === w.b.y, on = new Map<string, (typeof ends)[number]>();
    if (w.net && (flat || w.a.x === w.b.x)) for (const e of rows.get(row(flat, w.a)) ?? []) if (e.net && e.net !== w.net && onLine(e.at, w.a, w.b) && key(e.at) !== key(w.a) && key(e.at) !== key(w.b) && !on.has(key(e.at)) && (flat ? e.to.y !== e.at.y : e.to.x !== e.at.x)) on.set(key(e.at), e);
    let from = w.a;
    const dir = flat ? Math.sign(w.b.x - w.a.x) : Math.sign(w.b.y - w.a.y);
    for (const { at, to } of [...on.values()].sort((p, q) => dir * (flat ? p.at.x - q.at.x : p.at.y - q.at.y))) {
      const by = Math.min(50 * MIL, Math.hypot(to.x - at.x, to.y - at.y) / 2, Math.hypot(at.x - from.x, at.y - from.y) / 2, Math.hypot(w.b.x - at.x, w.b.y - at.y) / 2), side = by * (flat ? Math.sign(to.y - at.y) : Math.sign(to.x - at.x)), P = (along: number, aside: number): Pt => (flat ? { x: at.x + dir * along, y: at.y + aside } : { x: at.x + aside, y: at.y + dir * along });
      out.push([from, P(-by, 0)], [P(-by, 0), P(-by, side)], [P(-by, side), P(by, side)], [P(by, side), P(by, 0)]);
      from = P(by, 0); said();
    }
    out.push([from, w.b]);
  }
  return out;
}
/** The middle of what a symbol draws. */
function centreOf(d: PcSymbolDef): Pt | undefined {
  const xs: number[] = [], ys: number[] = [], see = (p: Pt, r = 0): void => { xs.push(p.x - r, p.x + r); ys.push(p.y - r, p.y + r); };
  for (const s of d.shapes) if (s.kind === 'line') { see(s.a); see(s.b); } else if (s.kind === 'poly') s.pts.forEach((p) => see(p)); else if (s.kind === 'arc') see(s.at, s.r);
  return xs.length ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } : undefined;
}
/** A supply's mark by its drawing: a bar, a stack of bars, an arrow or a triangle, a ring. */
function powerStyle(d: PcSymbolDef, ground: boolean): number {
  const pin = d.pins[0]!, flat = Math.round(pin.turn / 90) % 2 === 0, lines = d.shapes.filter((s): s is Extract<PcShape, { kind: 'line' }> => s.kind === 'line');
  const across = lines.filter((s) => Math.abs(flat ? s.a.x - s.b.x : s.a.y - s.b.y) < 100 && Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y) > 100), slant = lines.filter((s) => Math.abs(s.a.x - s.b.x) > 100 && Math.abs(s.a.y - s.b.y) > 100);
  if (d.shapes.some((s) => s.kind === 'arc' && s.sweep >= 360)) return 0;
  if (across.length > 1) return 4;
  if (slant.length > 1 || d.shapes.some((s) => s.kind === 'poly')) return ground ? (slant.length > 2 ? 6 : 5) : 1;
  return across.length ? 2 : ground ? 4 : 2;
}
function nearest(p: Pt, a: Pt, b: Pt): Pt {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return { x: Math.round(a.x + t * dx), y: Math.round(a.y + t * dy) };
}
