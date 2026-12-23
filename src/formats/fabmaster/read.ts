/**
 * The text Allegro writes of a board for test and assembly programs (Fabmaster output, the cds2f_ files of
 * its cds2f program): lists of records, `!` between their fields. A line of `A` names the
 * fields of the list after it, one of `J` says where it is from and its unit, and each of `S` is a record.
 * It has the parts, the nets of their pins, the pads by layer, the vias and every line, arc, shape and text
 * with its class and subclass; not the constraints.
 *
 * It is read into the board that P-CAD's readers give (formats/pcad/board.ts), lengths in hundredths of a
 * micrometre, Y up.
 */
import { arcOf, ringOf } from '../cadstar/read';
import { PB, newBoard, type PbBoard, type PbItem, type PbPad, type PbPart, type PbShape, type PbStyle } from '../pcad/board';
import type { PcAttr, PcShape, PcText, PcTool, Pt } from '../pcad/model';

export const FABMASTER: PcTool = { name: 'Fabmaster', key: 'fabmaster', auto: /^$/, points: (h) => (h / 5) * 0.76, caps: 1, foot: 0, unnamed: '' };
export const isFabmaster = (head: string): boolean => /^\uFEFF?\s*A!(?=[^\r\n]*\b(REFDES|PIN_NUMBER|GRAPHIC_DATA_NAME|PAD_NAME|VIA_X|SUBCLASS)!)[A-Z0-9_]+!/.test(head);

type Row = Map<string, string>;
interface List { fields: Set<string>; rows: Row[]; unit: number }
const UNITS: Record<string, number> = { mils: 2540, mil: 2540, inches: 2_540_000, inch: 2_540_000, millimeters: 100_000, millimeter: 100_000, mm: 100_000, centimeters: 1_000_000, centimeter: 1_000_000, microns: 100, micron: 100, micrometers: 100 };

/** The file's lists: each its fields' names, and its records by them. */
export function listsOf(text: string): List[] {
  const out: List[] = []; let names: string[] = [], now: List | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('A!')) { names = line.slice(2).split('!').map((s) => s.trim().toUpperCase()).filter((s, i, l) => s || i < l.length - 1); now = { fields: new Set(names), rows: [], unit: out.at(-1)?.unit ?? 2540 }; out.push(now); } else if (!now) continue;
    else if (line.startsWith('J!')) { const u = line.slice(2).split('!').map((s) => UNITS[s.trim().toLowerCase()]).find((s) => s); if (u) now.unit = u; } else if (line.startsWith('S!')) { const v = line.slice(2).split('!'), r: Row = new Map(); names.forEach((n, i) => { if (v[i]) r.set(n, v[i]!); }); now.rows.push(r); }
  }
  return out;
}

const NONE: PbShape = { kind: 'noconnect', w: 0, h: 0 }, INNER = 100, OWN = 300, STEPS = 8;
/** One drawn thing: `ring` is there for a shape's edge (0) and for each of its voids (1 on). */
interface Drawn { cls: string; sub: string; seq: number; ring?: number; ref: string; net: string; pin: string; stack: string; row: Row; kind: string; a: Pt; b: Pt; c: Pt; width: number; ccw: boolean }

export function readFabmaster(text: string): PbBoard {
  const lists = listsOf(text), b = newBoard('Fabmaster'), withFields = (...f: string[]): List[] => lists.filter((l) => f.every((x) => l.fields.has(x)));
  b.tool = FABMASTER;
  if (!lists.some((l) => l.rows.length)) throw new Error('no records in it');
  const get = (r: Row, k: string): string => r.get(k)?.trim() ?? '', len = (r: Row, k: string, u: number): number => { const v = Number.parseFloat(get(r, k)); return Number.isFinite(v) ? Math.round(v * u) : 0; }, real = (r: Row, k: string): number => { const v = Number.parseFloat(get(r, k)); return Number.isFinite(v) ? v : 0; };
  const skip = (what: string): void => { b.skipped.set(what, (b.skipped.get(what) ?? 0) + 1); };

  /* ── layers: the copper in the order the pads list it ── */
  const stacks = withFields('PAD_NAME', 'LAYER', 'PADSHAPE1'), order: string[] = [];
  for (const l of withFields('LAYER_SORT', 'LAYER_SUBCLASS')) for (const r of [...l.rows].sort((p, q) => real(p, 'LAYER_SORT') - real(q, 'LAYER_SORT'))) if (/^YES$/i.test(get(r, 'LAYER_CONDUCTOR')) && !order.includes(get(r, 'LAYER_SUBCLASS').toUpperCase())) order.push(get(r, 'LAYER_SUBCLASS').toUpperCase());
  if (!order.length) for (const l of stacks) for (const r of l.rows) { const n = get(r, 'LAYER').toUpperCase(); if (n && !n.startsWith('~') && n !== 'INTERNAL_PAD_DEF' && !order.includes(n)) order.push(n); }
  if (!order.includes('TOP')) order.unshift('TOP');
  if (!order.includes('BOTTOM')) order.push('BOTTOM');
  const inner = order.filter((n) => n !== 'TOP' && n !== 'BOTTOM'), copperOf = new Map<string, number>([['TOP', PB.TOP], ['BOTTOM', PB.BOTTOM], ...inner.map((n, i): [string, number] => [n, INNER + i])]);
  const own = new Map<string, number>(), named = (name: string): number => { let n = own.get(name); if (n === undefined) { n = OWN + own.size; own.set(name, n); } return n; }, title = (s: string): string => s.toLowerCase().replace(/_/g, ' ').replace(/(^|[ -])([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Dfa|Dxf|Nc|Pcb)\b/g, (m) => m.toUpperCase()).trim();
  const SIDES: Record<string, number> = { SILKSCREEN: PB.TOP_SILK, AUTOSILK: PB.TOP_SILK, SOLDERMASK: PB.TOP_MASK, PASTEMASK: PB.TOP_PASTE, ASSEMBLY: PB.TOP_ASSY };
  const ONE = new Set(['DRAWING FORMAT', 'MANUFACTURING', 'PACKAGE KEEPIN', 'PACKAGE KEEPOUT', 'ROUTE KEEPIN', 'ROUTE KEEPOUT', 'VIA KEEPOUT', 'CONSTRAINT REGION', 'ANALYSIS', 'ANTI ETCH']);
  /** The layer of a class and subclass; a copper one where the class is copper's. */
  const layerFor = (cls: string, sub: string): number => {
    if (cls === 'ETCH' || cls === 'CONDUCTOR') return copperOf.get(sub) ?? named(title(sub));
    const m = /^([A-Z]+)_(TOP|BOTTOM)$/.exec(sub), side = m && SIDES[m[1]!];
    if (side) return m[2] === 'BOTTOM' ? side + 1 : side;
    return named(ONE.has(cls) ? title(cls) : cls === 'BOARD GEOMETRY' ? `Board Geometry/${title(sub)}` : title(sub) || title(cls) || 'Drawing');
  };

  /* ── what is drawn ── */
  const drawn: Drawn[] = [];
  for (const l of withFields('GRAPHIC_DATA_NAME', 'GRAPHIC_DATA_1')) {
    const u = l.unit, stackShape = l.fields.has('PAD_SHAPE_NAME');
    for (const r of l.rows) {
      const kind = get(r, 'GRAPHIC_DATA_NAME').toUpperCase(), [seq, , ring] = get(r, 'RECORD_TAG').split(/\s+/).map(Number), arc = kind === 'ARC';
      drawn.push({
        cls: stackShape ? 'PAD' : get(r, 'CLASS').toUpperCase(), sub: get(r, 'SUBCLASS').toUpperCase(), seq: seq || 0, ...(ring !== undefined && Number.isFinite(ring) ? { ring } : {}), ref: get(r, 'REFDES'), net: get(r, 'NET_NAME'), pin: get(r, 'PIN_NUMBER'), stack: get(r, 'PAD_STACK_NAME'), row: r, kind,
        a: { x: len(r, 'GRAPHIC_DATA_1', u), y: len(r, 'GRAPHIC_DATA_2', u) }, b: { x: len(r, 'GRAPHIC_DATA_3', u), y: len(r, 'GRAPHIC_DATA_4', u) }, c: arc ? { x: len(r, 'GRAPHIC_DATA_5', u), y: len(r, 'GRAPHIC_DATA_6', u) } : { x: 0, y: 0 },
        width: arc ? len(r, 'GRAPHIC_DATA_8', u) : kind === 'LINE' ? len(r, 'GRAPHIC_DATA_5', u) : 0, ccw: /COUNTER/i.test(get(r, 'GRAPHIC_DATA_9')),
      });
    }
  }
  const segment = (d: Drawn): { a: Pt; b: Pt; arc?: { at: Pt; r: number; start: number; sweep: number } } => ({ a: d.a, b: d.b, ...(d.kind === 'ARC' ? { arc: arcOf(d.a, d.b, d.c, d.ccw) } : {}) });
  /** The shapes among them, by their number: the edge and the voids, each a ring of corners. */
  const shapesOf = (list: Drawn[]): { first: Drawn; pts: Pt[]; holes: Pt[][]; radius: number }[] => {
    const by = new Map<string, Drawn[]>();
    for (const d of list) if (d.ring !== undefined && (d.kind === 'LINE' || d.kind === 'ARC')) { const k = `${d.sub}|${d.ref}|${d.pin}|${d.stack}|${d.seq}`; by.set(k, [...(by.get(k) ?? []), d]); }
    return [...by.values()].map((l) => {
      const rings = new Map<number, Drawn[]>();
      for (const d of l) rings.set(d.ring!, [...(rings.get(d.ring!) ?? []), d]);
      return { first: l[0]!, pts: ringOf((rings.get(0) ?? []).map(segment)), holes: [...rings].filter(([k]) => k > 0).map(([, r]) => ringOf(r.map(segment))).filter((h) => h.length > 2), radius: Math.max(0, ...(rings.get(0) ?? []).filter((d) => d.kind === 'ARC').map((d) => Math.hypot(d.a.x - d.c.x, d.a.y - d.c.y))) };
    }).filter((s) => s.pts.length > 2);
  };
  /** A text: its size is in its sixth value: the font's number, 0, height, width, turn, the space between letters, the lines', the pen. */
  const textOf = (d: Drawn, u: number): PcText => {
    const s = get(d.row, 'GRAPHIC_DATA_6').split(/\s+/).map(Number), h = Math.round((s[2] || 50) * u), w = Math.round(((s[3] || 0) + (s[5] || 0)) * u), pen = Math.round((s[7] || 0) * u) || Math.round(h / 10), style = `${h}:${w}:${pen}`, just = get(d.row, 'GRAPHIC_DATA_5').toUpperCase();
    if (!b.styles.has(style)) b.styles.set(style, { height: h, pen, ...(w ? { width: w } : {}) });
    const flip = /^YES$/i.test(get(d.row, 'GRAPHIC_DATA_4')), turn = real(d.row, 'GRAPHIC_DATA_3');
    return { at: d.a, text: d.row.get('GRAPHIC_DATA_7') ?? '', turn: flip ? -turn : turn, flip, just: just === 'CENTER' ? 1 : just === 'RIGHT' ? 2 : 0, style, shown: true };
  };
  const unit = withFields('GRAPHIC_DATA_1')[0]?.unit ?? lists[0]!.unit;
  const rect = (d: Drawn): Pt[] => [d.a, { x: d.b.x, y: d.a.y }, d.b, { x: d.a.x, y: d.b.y }];
  const lines = (p: Pt[], width = 0): PcShape[] => p.map((q, i): PcShape => ({ kind: 'line', a: q, b: p[(i + 1) % p.length]!, width, dash: 0 }));
  /** Something that is not a shape's edge: a line, an arc, a box, a text, a mark. */
  const plainOf = (d: Drawn): PcShape[] => {
    switch (d.kind) {
      case 'LINE': return [{ kind: 'line', a: d.a, b: d.b, width: d.width, dash: 0 }];
      case 'ARC': return [{ kind: 'arc', ...arcOf(d.a, d.b, d.c, d.ccw), width: d.width }];
      case 'TEXT': return [{ kind: 'text', text: textOf(d, unit) }];
      case 'RECTANGLE': case 'FILLED_RECTANGLE': return real(d.row, 'GRAPHIC_DATA_5') || d.kind !== 'RECTANGLE' ? [{ kind: 'poly', pts: rect(d) }] : lines(rect(d));
      default: {
        // A figure by its middle and size
        const w = d.b.x / 2, h = d.b.y / 2, { x, y } = d.a, q = outlineOf(d.kind.replace(/^FIG_/, ''), 2 * w, 2 * h);
        if (d.kind === 'CROSS') return [{ kind: 'line', a: { x: x - w, y }, b: { x: x + w, y }, width: 0, dash: 0 }, { kind: 'line', a: { x, y: y - h }, b: { x, y: y + h }, width: 0, dash: 0 }];
        if (d.kind === 'CIRCLE' && w > 0) return [{ kind: 'arc', at: d.a, r: w, start: 0, sweep: 360, width: 0 }];
        if (!q) { skip(`Drawings of the kind ${title(d.kind)}`); return []; }
        return lines(q.map((p) => ({ x: x + p.x, y: y + p.y })));
      }
    }
  };

  /* ── pads: a shape for each layer, the hole ── */
  const own1 = new Map<string, ReturnType<typeof shapesOf>>(), pinKey = (stack: string, ref: string, pin: string): string => `${stack}|${ref}|${pin}`;
  for (const s of shapesOf(drawn.filter((d) => d.cls === 'PAD'))) { const k = pinKey(s.first.stack, s.first.ref, s.first.pin); (own1.get(k) ?? own1.set(k, []).get(k)!).push(s); }
  interface Stack { rows: Row[]; unit: number }
  const stackOf = new Map<string, Stack>();
  for (const l of stacks) for (const r of l.rows) { const n = get(r, 'PAD_NAME'); (stackOf.get(n) ?? stackOf.set(n, { rows: [], unit: l.unit }).get(n)!).rows.push(r); }
  const LAYERS: Record<string, number> = { '~TSM': PB.TOP_MASK, '~BSM': PB.BOT_MASK, '~TPM': PB.TOP_PASTE, '~BPM': PB.BOT_PASTE };
  /** A stack's own shapes, as one of its pins has them on the board: turned back to the stack's. */
  const customOf = new Map<string, { pts: Pt[]; radius: number }>();
  const learn = (p: PbPad, stack: string, ref: string, pin: string): void => {
    for (const s of own1.get(pinKey(stack, ref, pin)) ?? []) {
      const n = layerFor(/^(TOP|BOTTOM)$/.test(s.first.sub) || copperOf.has(s.first.sub) ? 'ETCH' : 'PAD', s.first.sub), k = `${stack}|${p.flip ? swap(n) : n}`;
      if (customOf.has(k)) continue;
      const g = (-p.turn * Math.PI) / 180;
      customOf.set(k, { radius: s.radius, pts: s.pts.map((q) => { const x = p.flip ? p.at.x - q.x : q.x - p.at.x, y = q.y - p.at.y; return { x: Math.round(x * Math.cos(g) - y * Math.sin(g)), y: Math.round(x * Math.sin(g) + y * Math.cos(g)) }; }) });
    }
  };
  const styleOf = (stack: string, s: Stack | undefined): PbStyle => {
    const at = new Map<number, PbShape>(), u = s?.unit ?? 2540, drill = s?.rows.find((r) => get(r, 'LAYER') === '~DRILL'), dia = drill ? len(drill, 'PADSHAPE1', u) : 0, slotted = /SLOT/i.test(get(drill ?? new Map(), 'APADSHAPE1')), sw = drill && slotted ? len(drill, 'PADWIDTH', u) : 0, sh = drill && slotted ? len(drill, 'PADHGHT', u) : 0, hole = sw > 0 && sh > 0 ? Math.min(sw, sh) : dia; let off: Pt = { x: 0, y: 0 };
    for (const n of [PB.TOP, PB.BOTTOM, PB.TOP_MASK, PB.BOT_MASK, PB.TOP_PASTE, PB.BOT_PASTE, ...inner.map((_, i) => INNER + i)]) at.set(n, NONE);
    const first = s?.rows.find((r) => len(r, 'PADWIDTH', u) > 0 && copperOf.has(get(r, 'LAYER').toUpperCase()));
    if (first && !hole) off = { x: len(first, 'PADXOFF', u), y: len(first, 'PADYOFF', u) };
    for (const r of s?.rows ?? []) {
      const name = get(r, 'LAYER').toUpperCase(), n = copperOf.get(name) ?? LAYERS[name], kind = get(r, 'PADSHAPE1').toUpperCase(), w = len(r, 'PADWIDTH', u), h = len(r, 'PADHGHT', u), mid = { x: len(r, 'PADXOFF', u) - off.x, y: len(r, 'PADYOFF', u) - off.y };
      if (n === undefined || !kind || (!(w > 0 && h > 0) && kind !== 'SHAPE')) continue;
      const custom = customOf.get(`${stack}|${n}`), least = Math.min(w, h), moved = Math.hypot(mid.x, mid.y) > 100, corners = (l: Pt[]): PbShape => ({ kind: 'polygon', w, h, pts: l.map((p) => ({ x: Math.round(p.x + mid.x), y: Math.round(p.y + mid.y) })) });
      let q: PbShape | undefined;
      if (kind === 'CIRCLE') q = { kind: 'ellipse', w, h: w }; else if (kind === 'SQUARE') q = { kind: 'rect', w, h: w }; else if (kind === 'RECTANGLE') q = { kind: 'rect', w, h }; else if (/^OBLONG/.test(kind)) q = { kind: 'oval', w, h };
      else if (kind === 'ROUNDED_RECT') q = { kind: 'rndrect', w, h, corner: Math.min(100, Math.round(((custom?.radius || least / 4) * 200) / least)) };
      if (q && moved) q = corners(outlineOf(kind, w, h, custom?.radius) ?? []);
      if (!q) { const l = custom ? custom.pts.map((p) => ({ x: p.x - off.x, y: p.y - off.y })) : undefined, o = l ? undefined : outlineOf(kind, w, h); if (l) q = { kind: 'polygon', w, h, pts: l }; else if (o) q = corners(o); else { skip(`Pads of the kind ${title(kind)}`); q = w > 0 && h > 0 ? { kind: 'rect', w, h } : NONE; } }
      at.set(n, q);
    }
    const copper = [...copperOf.values()].filter((n) => at.get(n) !== NONE), stack1 = [PB.TOP, ...inner.map((_, i) => INNER + i), PB.BOTTOM], from = stack1.find((n) => copper.includes(n)) ?? PB.TOP, to = [...stack1].reverse().find((n) => copper.includes(n)) ?? PB.BOTTOM;
    return { hole, plated: get(drill ?? new Map(), 'PADSHAPENAME') !== 'N', off, ...(sw !== sh && hole ? { slot: { length: Math.max(sw, sh), turn: sh > sw ? 90 : 0 } } : {}), start: hole ? from : PB.TOP, end: hole ? to : PB.BOTTOM, at, by: {} };
  };

  /* ── parts and their pins ── */
  const netOfPin = new Map<string, string>(), netPins = new Map<string, string[]>();
  for (const l of withFields('NET_NAME', 'REFDES', 'PIN_NUMBER')) if (!l.fields.has('GRAPHIC_DATA_1') && !l.fields.has('PIN_X')) for (const r of l.rows) { const n = get(r, 'NET_NAME'), k = `${get(r, 'REFDES')}.${get(r, 'PIN_NUMBER')}`; if (!n) continue; if (get(r, 'REFDES')) { netOfPin.set(k, n); netPins.set(n, [...(netPins.get(n) ?? []), k]); } else if (!netPins.has(n)) netPins.set(n, []); }
  const parts = new Map<string, PbPart>(), spun = new Map<string, number>();
  for (const l of withFields('REFDES', 'SYM_NAME', 'SYM_X')) for (const r of l.rows) {
    const ref = get(r, 'REFDES');
    if (!ref || parts.has(ref)) continue;
    const flip = /^YES$/i.test(get(r, 'SYM_MIRROR')), turn = real(r, 'SYM_ROTATE');
    spun.set(ref, turn);
    parts.set(ref, { ref, type: get(r, 'COMP_DEVICE_LABEL') || get(r, 'COMP_PART_NUMBER'), value: get(r, 'COMP_VALUE'), pattern: get(r, 'SYM_NAME') || ref, at: { x: len(r, 'SYM_X', l.unit), y: len(r, 'SYM_Y', l.unit) }, turn: flip ? -turn : turn, flip, pads: [], vias: [], items: [], keepouts: [], attrs: [] });
  }
  const pins: { p: PbPad; part?: PbPart }[] = [];
  for (const l of withFields('PIN_X', 'PIN_Y', 'PAD_STACK_NAME')) for (const r of l.rows) {
    const ref = get(r, 'REFDES'), part = parts.get(ref), des = get(r, 'PIN_NUMBER') || get(r, 'PIN_NAME'), flip = part ? part.flip : /^YES$/i.test(get(r, 'SYM_MIRROR')), stack = get(r, 'PAD_STACK_NAME');
    // (its turn in its symbol; one turned over is turned over first)
    const p: PbPad = { des, style: stack, at: { x: len(r, 'PIN_X', l.unit), y: len(r, 'PIN_Y', l.unit) }, turn: real(r, 'PIN_ROTATION') + (flip ? -(spun.get(ref) ?? 0) : spun.get(ref) ?? 0), flip, net: netOfPin.get(`${ref}.${get(r, 'PIN_NUMBER')}`) ?? '' };
    learn(p, stack, ref, get(r, 'PIN_NUMBER'));
    pins.push({ p, ...(part ? { part } : {}) });
    if (part) { p.num = part.pads.length + 1; part.pads.push(p); } else b.pads.push(p);
  }
  for (const { p } of pins) if (!b.padStyles.has(p.style)) b.padStyles.set(p.style, styleOf(p.style, stackOf.get(p.style)));
  for (const l of withFields('VIA_X', 'VIA_Y', 'PAD_STACK_NAME')) for (const r of l.rows) {
    const stack = get(r, 'PAD_STACK_NAME'), net = get(r, 'NET_NAME');
    if (!b.viaStyles.has(stack)) { const s = styleOf(stack, stackOf.get(stack)); b.viaStyles.set(stack, { ...s, by: { signal: [...copperOf.values()].map((n) => s.at.get(n)!).find((q) => q !== NONE) ?? NONE } }); }
    b.vias.push({ style: stack, at: { x: len(r, 'VIA_X', l.unit), y: len(r, 'VIA_Y', l.unit) }, net });
    if (net && !netPins.has(net)) netPins.set(net, []);
  }

  /* ── drawings, copper, edges ── */
  /** A line of no width is the plotter's to choose: 5 mil on the silkscreen, 1 elsewhere. */
  const seen = (layer: number, s: PcShape): PcShape => ((s.kind === 'line' || s.kind === 'arc') && !s.width ? { ...s, width: layer === PB.TOP_SILK || layer === PB.BOT_SILK ? 12_700 : 2540 } : s);
  const put = (d: Drawn, layer: number, s: PcShape, net = ''): void => { const item: PbItem = { layer, net, what: seen(layer, s) }; (parts.get(d.ref)?.items ?? b.items).push(item); };
  const loose = drawn.filter((d) => d.cls !== 'PAD' && d.ring === undefined), shapes = shapesOf(drawn.filter((d) => d.cls !== 'PAD')), isCopper = (c: string): boolean => c === 'ETCH' || c === 'CONDUCTOR';
  const design = shapes.some((s) => s.first.cls === 'BOARD GEOMETRY' && s.first.sub === 'DESIGN_OUTLINE'), edges = shapes.filter((s) => s.first.cls === 'BOARD GEOMETRY' && s.first.sub === (design ? 'DESIGN_OUTLINE' : 'OUTLINE')), SAID = new Map([['REF DES', 'RefDes'], ['COMPONENT VALUE', 'Value'], ['DEVICE TYPE', 'Type']]);
  for (const d of loose) {
    if (d.sub === 'PIN_NUMBER' && d.ref) continue;
    if (d.cls === 'DRC ERROR CLASS' || (d.cls === 'DRAWING FORMAT' && d.sub === 'DRAWING_ORIGIN')) continue;
    const layer = layerFor(d.cls, d.sub), role = d.kind === 'TEXT' ? SAID.get(d.cls) : undefined;
    if (role) {
      // A part's designator, or its value where the text says no part: the nearest that has it
      const t = textOf(d, unit), words = t.text.trim(), near = role === 'RefDes' ? parts.get(words) : [...parts.values()].filter((p) => (role === 'Value' ? p.value : p.type) === words).sort((p, q) => Math.hypot(p.at.x - t.at.x, p.at.y - t.at.y) - Math.hypot(q.at.x - t.at.x, q.at.y - t.at.y))[0];
      if (near) { near.attrs.push({ ...t, name: role, layer } as PcAttr & { layer: number }); continue; }
    }
    if (isCopper(d.cls) && d.net && !netPins.has(d.net)) netPins.set(d.net, []);
    if (!edges.length && d.cls === 'BOARD GEOMETRY' && d.sub === 'OUTLINE' && d.kind !== 'TEXT') { b.edge.push(...plainOf(d)); continue; }
    for (const s of plainOf(d)) { if (s.kind === 'poly' && /KEEPOUT/.test(d.cls)) keep(d, s.pts); else if (s.kind === 'poly' && !filled(layer)) for (const l of lines(s.pts)) put(d, layer, l); else put(d, layer, s, isCopper(d.cls) ? d.net : ''); }
  }
  /** Whether an area is what it covers: copper, silk, mask, paste; elsewhere it is its edge. */
  function filled(layer: number): boolean { return layer < PB.TOP_ASSY || (layer >= INNER && layer < OWN); }
  /** Route keep-outs bar tracks, copper and vias; via keep-outs vias; the others are drawings. */
  function keep(d: Drawn, pts: Pt[]): void {
    const bars = d.cls === 'ROUTE KEEPOUT' ? 7 : d.cls === 'VIA KEEPOUT' ? 1 : 0, layer = d.sub === 'ALL' ? 0 : copperOf.get(d.sub);
    if (bars && layer !== undefined) b.keepouts.push({ layer, pts, bars }); else for (const s of lines(pts)) put(d, layerFor(d.cls, d.sub), s);
  }
  for (const s of edges) { b.edge.push(...edgeOf(drawn.filter((d) => d.cls === s.first.cls && d.sub === s.first.sub && d.seq === s.first.seq && d.ring !== undefined))); }
  function edgeOf(l: Drawn[]): PcShape[] { return l.flatMap((d) => plainOf({ ...d, width: 0 })); }
  const pours = shapes.filter((s) => s.first.cls === 'BOUNDARY' && copperOf.has(s.first.sub)).map((s) => ({ s, layer: copperOf.get(s.first.sub)!, copper: [] as PcShape[], nets: new Map<string, number>(), size: area(s.pts) }));
  for (const s of shapes) {
    const { cls, sub } = s.first;
    if (cls === 'BOUNDARY' || edges.includes(s)) continue;
    if (isCopper(cls)) {
      // Copper a dynamic shape is poured with is in its boundary; else it is a shape of its own
      const layer = layerFor(cls, sub), what: PcShape = { kind: 'poly', pts: s.pts, ...(s.holes.length ? { holes: s.holes } : {}) }, net = s.first.net, home = pours.filter((p) => p.layer === layer && covers(p.s.pts, s.pts)).sort((p, q) => p.size - q.size)[0];
      if (net && !netPins.has(net)) netPins.set(net, []);
      if (home) { home.copper.push(what); home.nets.set(net, (home.nets.get(net) ?? 0) + area(s.pts)); } else put(s.first, layer, what, net);
    } else if (cls === 'BOARD GEOMETRY' && sub === 'CUTOUT') b.edge.push(...edgeOf(drawn.filter((d) => d.cls === cls && d.sub === sub && d.seq === s.first.seq && d.ring !== undefined)));
    else if (/KEEPOUT/.test(cls)) keep(s.first, s.pts);
    else {
      const layer = layerFor(cls, sub);
      // (filled where it is made so: silk, mask and paste; an area elsewhere is its edge)
      if (filled(layer)) put(s.first, layer, { kind: 'poly', pts: s.pts, ...(s.holes.length ? { holes: s.holes } : {}) }); else for (const l of [s.pts, ...s.holes].flatMap((p) => lines(p))) put(s.first, layer, l);
    }
  }
  // (a boundary's voids are cut out of it by hand; those of its copper are worked out)
  pours.forEach((p, i) => { for (const h of p.s.holes) b.cutouts.push({ layer: p.layer, pts: h }); const net = [...p.nets].sort((x, y) => y[1] - x[1])[0]?.[0] ?? ''; b.pours.push({ layer: p.layer, net, pts: p.s.pts, plane: false, width: 5 * 2540, name: `${title(p.s.first.sub)} ${i + 1}`, copper: p.copper }); });

  for (const p of parts.values()) if (p.pads.length || p.items.length) b.parts.push(p);
  for (const [name, l] of netPins) b.nets.push({ name, pins: l });
  if (!b.parts.length && !b.items.length && !b.pads.length) throw new Error('no parts and no drawing in it');
  b.layers.push({ n: PB.TOP, name: 'Top', type: 'signal' }, ...inner.map((n, i) => ({ n: INNER + i, name: n, type: 'signal' as const })), { n: PB.BOTTOM, name: 'Bottom', type: 'signal' });
  for (const [n, name] of [[PB.TOP_ASSY, 'Assembly Top'], [PB.BOT_ASSY, 'Assembly Bottom']] as const) b.layers.push({ n, name, type: 'nonsignal' });
  for (const [name, n] of own) b.layers.push({ n, name, type: 'nonsignal' });
  return b;
}

const swap = (n: number): number => (n === 1 ? 2 : n === 2 ? 1 : n >= 4 && n <= 11 ? (n % 2 ? n - 1 : n + 1) : n);
const area = (p: Pt[]): number => Math.abs(p.reduce((s, a, i) => { const q = p[(i + 1) % p.length]!; return s + a.x * q.y - q.x * a.y; }, 0)) / 2;
/** Whether most corners of a shape are in another, or on its edge. */
function covers(outer: Pt[], shape: Pt[]): boolean {
  let n = 0;
  for (const p of shape) { let c = false, near = false; for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) { const a = outer[i]!, d = outer[j]!, dx = d.x - a.x, dy = d.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; if (Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < 2540) near = true; if ((a.y > p.y) !== (d.y > p.y) && p.x < ((d.x - a.x) * (p.y - a.y)) / (d.y - a.y) + a.x) c = !c; } if (c || near) n++; }
  return n > shape.length * 0.9;
}
/** A figure's corners about its middle. */
function outlineOf(kind: string, w: number, h: number, radius?: number): Pt[] | undefined {
  const x = w / 2, y = h / 2, P = (...l: [number, number][]): Pt[] => l.map(([a, b]) => ({ x: a, y: b })), many = (n: number, from: number): Pt[] => Array.from({ length: n }, (_, i) => { const g = ((from + (360 * i) / n) * Math.PI) / 180; return { x: x * Math.cos(g), y: y * Math.sin(g) }; });
  const rounded = (r: number): Pt[] => ([[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]] as const).flatMap(([sx, sy, g]) => Array.from({ length: STEPS + 1 }, (_, i) => { const d = ((g + (90 * i) / STEPS) * Math.PI) / 180; return { x: sx * (x - r) + r * Math.cos(d), y: sy * (y - r) + r * Math.sin(d) }; }));
  switch (kind) {
    case 'RECTANGLE': return P([x, -y], [x, y], [-x, y], [-x, -y]);
    case 'SQUARE': return P([x, -x], [x, x], [-x, x], [-x, -x]);
    case 'CIRCLE': return many(4 * STEPS, 0);
    case 'OBLONG_X': case 'OBLONG_Y': return rounded(Math.min(x, y));
    case 'ROUNDED_RECT': return rounded(Math.min(radius || Math.min(x, y) / 2, x, y));
    case 'OCTAGON': { const i = x * (Math.SQRT2 - 1), j = y * (Math.SQRT2 - 1); return P([x, -j], [x, j], [i, y], [-i, y], [-x, j], [-x, -j], [-i, -y], [i, -y]); }
    case 'DIAMOND': return P([x, 0], [0, y], [-x, 0], [0, -y]);
    case 'HEXAGON_X': return P([x, 0], [x / 2, y], [-x / 2, y], [-x, 0], [-x / 2, -y], [x / 2, -y]);
    case 'HEXAGON_Y': return P([x, -y / 2], [x, y / 2], [0, y], [-x, y / 2], [-x, -y / 2], [0, -y]);
    case 'TRIANGLE_1': case 'TRIANGLE': return P([x, -y], [0, y], [-x, -y]);
    case 'TRIANGLE_2': return P([-x, y], [0, -y], [x, y]);
    case 'TRIANGLE_3': return P([-x, -y], [x, 0], [-x, y]);
    case 'TRIANGLE_4': return P([x, y], [-x, 0], [x, -y]);
    default: return undefined;
  }
}
