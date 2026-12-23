/**
 * A CADSTAR schematic archive (.csa) as the drawing pcad/sch.ts makes sheets from. A net is one through the
 * whole design; its wires go between places the archive names (symbols' terminals, joints, ends, places on
 * buses and on blocks), so crossing and touching mean nothing there. A symbol's pins are places on it: the
 * straight line that ends at one is that pin here.
 */
import type { PcDesign, PcPin, PcShape, PcSheet, PcSymbol, PcSymbolDef, PcText, PcTool, Pt } from '../pcad/model';
import { Archive, all, has, laid, laidShape, lieOf, nameOf, num, one, ptOf, word, type CsNode } from './read';

export const CADSTAR: PcTool = { name: 'CADSTAR', key: 'cadstar', auto: /^\$\d+$/, points: (h, w) => Math.min(h, w * 1.15) * 0.167, bars: true, caps: 19 / 24, foot: 5 / 24 };
const SHAPES = ['OPENSHAPE', 'OUTLINE', 'SOLID', 'HATCHED'], same = (a: Pt, b: Pt): boolean => a.x === b.x && a.y === b.y;
export const shapeIn = (x: CsNode): CsNode | undefined => x.kids.find((k) => SHAPES.includes(k.name));

/** What a symbol's or a footprint's definition draws: its figures' node and what they are here. */
export function drawn(a: Archive, d: CsNode): { from: CsNode; shapes: PcShape[] }[] {
  return d.kids.flatMap((k): { from: CsNode; shapes: PcShape[] }[] => {
    if (k.name === 'FIGURE') { const s = shapeIn(k), l = a.lines.get(word(k, 1)); return s ? [{ from: k, shapes: a.shape(s, l?.width ?? 0, l?.dash ?? 0) }] : []; }
    if (k.name === 'TEXT') return [{ from: k, shapes: a.texts(k, word(k, 1), word(k, 2)).map((text): PcShape => ({ kind: 'text', text })) }];
    return [];
  });
}

/** A symbol's drawing and its pins, about its own point. */
export function symbolOf(a: Archive, d: CsNode, scale = 1, numbers = false, names = false): PcSymbolDef {
  const home = { from: ptOf(d), at: { x: 0, y: 0 }, turn: 0, flip: false, scale }, figures = drawn(a, d), ends = all(d, 'TERMINAL').map((t) => ({ id: num(t), at: ptOf(t), turn: a.angle(t) })), taken = new Set<PcShape>();
  const lines = figures.flatMap(({ from, shapes }) => (shapeIn(from)?.name === 'OPENSHAPE' ? shapes.flatMap((s, i) => (s.kind === 'line' && (i === 0 || i === shapes.length - 1) ? [{ s, first: i === 0, last: i === shapes.length - 1 }] : [])) : []));
  const all1 = figures.flatMap((f) => f.shapes), xs = all1.flatMap((s) => (s.kind === 'line' ? [s.a.x, s.b.x] : s.kind === 'poly' ? s.pts.map((p) => p.x) : s.kind === 'arc' ? [s.at.x - s.r, s.at.x + s.r] : [])), ys = all1.flatMap((s) => (s.kind === 'line' ? [s.a.y, s.b.y] : s.kind === 'poly' ? s.pts.map((p) => p.y) : s.kind === 'arc' ? [s.at.y - s.r, s.at.y + s.r] : []));
  const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }, half = { x: Math.max(1, (Math.max(...xs) - Math.min(...xs)) / 2), y: Math.max(1, (Math.max(...ys) - Math.min(...ys)) / 2) };
  const pins = ends.map((t): PcPin => {
    const hit = lines.find(({ s, first, last }) => !taken.has(s) && (s.a.x === s.b.x || s.a.y === s.b.y) && ((first && same(s.a, t.at) && !ends.some((e) => e !== t && same(e.at, s.b))) || (last && same(s.b, t.at) && !ends.some((e) => e !== t && same(e.at, s.a)))));
    const base = { num: t.id, flip: false, edge: 0, clock: false, showNumber: numbers, showName: names, number: '', name: '', style: '', net: '' };
    if (hit) { taken.add(hit.s); const inner = same(hit.s.a, t.at) ? hit.s.b : hit.s.a; return { ...base, at: laid(home, inner), length: (Math.abs(inner.x - t.at.x) + Math.abs(inner.y - t.at.y)) * scale, turn: inner.y === t.at.y ? (t.at.x > inner.x ? 0 : 180) : t.at.y > inner.y ? 90 : 270 }; }
    // With no line to it: it leaves on the side it is nearest to
    const dx = (t.at.x - mid.x) / half.x, dy = (t.at.y - mid.y) / half.y;
    return { ...base, at: laid(home, t.at), length: 0, turn: !xs.length ? t.turn : Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 180) : dy >= 0 ? 90 : 270 };
  });
  return { pins, shapes: all1.filter((s) => !taken.has(s)).map((s) => laidShape(home, s)) };
}
/** The words drawn beside a pin inside its symbol are what it is called: each pin's, where one text alone is its. */
export function namesBeside(a: Archive, d: PcSymbolDef): Map<number, string> {
  const out = new Map<number, string>(), texts = d.shapes.flatMap((s) => (s.kind === 'text' && s.text.text.trim() ? [s.text] : [])), of = new Map<PcText, PcPin[]>(), by = new Map<PcPin, PcText>();
  for (const p of d.pins) {
    const flat = p.turn % 180 === 0;
    let best = Infinity, hit: PcText | undefined;
    for (const t of texts) {
      const st = a.styles.get(t.style), h = st?.height ?? 0, w = t.text.replace(/~/g, '').length * (st?.width || h) * 0.8, up = Math.round(t.turn / 90) % 2 !== 0;
      if (up === flat || t.text.includes('\n')) continue;
      // Its box along and across the pin, from the pin's inner end inwards
      const q = Math.round((((t.turn % 360) + 360) % 360) / 90) % 4, back = q >= 2 ? -1 : 1, along = t.just & 3, above = t.just >> 2, lo = -(w * along) / 2, foot = -(h * above) / 2, rel = { x: t.at.x - p.at.x, y: t.at.y - p.at.y };
      const alongPin = flat ? rel.x : rel.y, across = flat ? rel.y : -rel.x, s = p.turn === 0 || p.turn === 90 ? -1 : 1, from = Math.min(s * (alongPin + back * lo), s * (alongPin + back * (lo + w))), y = across + back * (foot + h * 0.6);
      if (from < -h * 0.6 || from > h * 2.5 || Math.abs(y) > h * 0.75) continue;
      const far = Math.abs(from) + Math.abs(y);
      if (far < best) { best = far; hit = t; }
    }
    if (hit) { by.set(p, hit); of.set(hit, [...(of.get(hit) ?? []), p]); }
  }
  for (const [p, t] of by) if (of.get(t)!.length === 1) out.set(p.num, t.text.trim());
  return out;
}

export function readCsa(a: Archive): PcDesign {
  const s = one(a.root, 'SCHEMATIC');
  if (a.root.name !== 'CADSTARSCM' || !s) throw new Error('a CADSTAR archive with no schematic in it');
  const sheets = new Map<string, PcSheet>(), names = new Set<string>();
  for (const x of all(one(a.root, 'SHEETS'), 'SHEET')) { let n = word(x, 1).trim() || word(x); while (names.has(n)) n = `${n} ${word(x)}`; names.add(n); sheets.set(word(x), { name: n, shapes: [], symbols: [], junctions: [], wires: [], ports: [], entries: [], blocks: [] }); }
  if (!sheets.size) throw new Error('no sheets in it');
  const design: PcDesign = { tool: CADSTAR, kind: 'sch', program: a.program, styles: a.styles, comps: new Map(), insts: new Map(), symbols: new Map(), sheets: [...sheets.values()], size: { w: 0, h: 0 }, fields: new Map(), nets: [], skipped: a.skipped }, hidden = invisible(a.root);
  const title = word(one(one(a.root, 'HEADER'), 'JOBTITLE')).replace(/\s+/g, ' ').trim();
  if (title) design.fields.set('title', title);
  const master = (x: CsNode): boolean => { const v = one(x, 'VSYMMASTER'); return !v || word(v) === word(x); }, symbols = all(s, 'SYMBOL').filter(master);

  /* ── definitions: a pin's number and name are shown where the symbols that are placed show them ── */
  const shows = new Map<string, { n: number; numbers: number; names: number }>();
  for (const q of symbols) { const k = word(q, 1), e = shows.get(k) ?? { n: 0, numbers: 0, names: 0 }; e.n++; if (all(q, 'PINNUM', 'SYMPINNAME').some((p) => has(p, 'ATTRLOC'))) e.numbers++; if (all(q, 'SYMPINLABEL').some((p) => has(p, 'ATTRLOC'))) e.names++; shows.set(k, e); }
  const defName = new Map<string, string>(), scaled = new Map<string, string>(), beside = new Map<string, Map<number, string>>();
  const define = (id: string, scale: number): string => {
    const key = `${id}*${scale}`, had = scaled.get(key), d = a.defs.get(id);
    if (had !== undefined) return had;
    const e = shows.get(id), plain = d ? nameOf(word(d, 1), word(d, 2)) || id : id;
    let name = scale === 1 ? plain : `${plain} x${Math.round(scale * 1000) / 1000}`;
    while (design.symbols.has(name)) name += '_';
    scaled.set(key, name);
    if (d && !has(d, 'STUB')) { const o = symbolOf(a, d, scale, !e || e.numbers * 2 >= e.n, !!e && e.names * 2 >= e.n); design.symbols.set(name, o); beside.set(name, namesBeside(a, o)); }
    return name;
  };
  for (const id of a.defs.keys()) defName.set(id, define(id, 1));

  /* ── parts, supplies, references from sheet to sheet ── */
  for (const [id, c] of a.parts) design.comps.set(id, c);
  const placed = new Map<string, { sheet: string; x: CsNode; q?: PcSymbol; port?: true }>(), refs = new Map<string, string>();
  for (const x of symbols) {
    const id = word(x), sheet = word(x, 2), on = sheets.get(sheet), def = a.defs.get(word(x, 1)), lie = lieOf(a, x, def);
    if (!on) { if (sheet !== 'NO_SHEET') a.skip(`Symbols on a sheet that is not in it`); continue; }
    const comp = one(x, 'COMP'), variant = one(x, 'SYMBOLVARIANT'), partId = word(one(x, 'PARTREF'));
    if (!comp && variant && has(variant, 'SIGNALREF')) { placed.set(id, { sheet, x, port: true }); continue; }
    if (!comp && !variant) { if (def) for (const f of drawn(a, def)) on.shapes.push(...f.shapes.map((q) => laidShape(lie, q))); continue; }
    // (turned over and then turned there; the sheets' maker has it the other way about)
    const name = define(word(x, 1), lie.scale), q: PcSymbol = { name, ref: comp ? word(comp).trim() || id : id, part: 1, at: lie.at, turn: lie.flip ? -lie.turn : lie.turn, flip: lie.flip, attrs: [] };
    placed.set(id, { sheet, x, q });
    on.symbols.push(q);
    if (comp) {
      const kind = design.comps.get(partId), gates = all(one(all(one(a.root, 'PARTS'), 'PART').find((p) => word(p) === partId), 'PARTDEFINITION'), 'GATEDEFINITION').map((g) => word(g)), gate = word(one(x, 'GATE')) || 'A', over = new Map<number, { number?: string; name?: string }>();
      q.part = Math.max(1, gates.indexOf(gate) + 1);
      for (const p of all(x, 'PINNUM', 'SYMPINNAME')) if (word(p, 1)) over.set(num(p), { number: a.barred(word(p, 1)) });
      for (const p of all(x, 'SYMPINLABEL')) if (word(p, 1)) over.set(num(p), { ...over.get(num(p)), name: a.barred(word(p, 1)) });
      // A pin the part does not name has the words that are drawn beside it
      for (const [n, words] of beside.get(name) ?? []) if (!over.get(n)?.name && !kind?.pins.some((p) => p.part === q.part && p.sym === n && p.name)) over.set(n, { ...over.get(n), name: words });
      if (over.size) q.over = over;
      const say = (name1: string, from: CsNode | undefined, text: string, shown = true): void => { const l = one(from, 'ATTRLOC'), t = l ? a.texts(l, text, word(l))[0] : undefined; q.attrs.push({ ...(t ?? { at: q.at, turn: 0, flip: false, just: 0, style: '', shown: false }), text, name: name1, shown: !!t && shown }); }, attrs = all(x, 'ATTR').map((n) => ({ n, name: a.attrs.get(word(n)) ?? word(n), id: word(n) })).filter((e) => !e.name.startsWith('('));
      say('RefDes', comp, q.ref);
      say('Type', one(x, 'PARTREF'), kind?.name ?? '', !has(x, 'PARTNAMENOTVISIBLE') && !hidden.partName);
      const value = attrs.find((e) => /^value$/i.test(e.name));
      for (const e of attrs) say(/^value$/i.test(e.name) ? 'Value' : e.name, e.n, a.words(word(e.n, 1)), !hidden.attrs.has(e.id));
      // (a part of more symbols than one has its particulars once)
      if (!design.insts.has(q.ref) || value) design.insts.set(q.ref, { ref: q.ref, comp: partId, value: value ? a.words(word(value.n, 1)) : '', pattern: kind?.pattern ?? '', attrs: [] });
      const was = refs.get(q.ref);
      if (was !== undefined && was !== partId) a.skip(`Parts of two kinds named ${q.ref}`);
      refs.set(q.ref, partId);
    } else {
      const net = word(variant!.kids[0]), k = `\0${net}`;
      if (!design.comps.has(k)) design.comps.set(k, { name: net || name, prefix: '', kind: 'power', parts: 1, pins: [{ des: '1', name: net, part: 1, sym: num(one(def, 'TERMINAL'), 0, 1), type: 10 }], symbols: [{ part: 1, name }], pattern: '', pads: [], attrs: [] });
      design.insts.set(q.ref, { ref: q.ref, comp: k, value: net, pattern: '', attrs: [] });
    }
  }

  /* ── blocks: a box for another sheet, and on that sheet the places its nets come in ── */
  const blocks = new Map<string, { sheet: string; kind: 'child' | 'parent'; at: Map<number, Pt>; box?: NonNullable<PcSheet['blocks']>[number] }>();
  for (const b of all(s, 'BLOCK')) {
    const child = one(b, 'CHILD'), parent = one(b, 'PARENT'), figure = one(b, 'FIGURE'), at = new Map(all(b, 'TERMINAL').map((t) => [num(t), ptOf(t)]));
    if (child) {
      const sh = figure && shapeIn(figure), sheet = word(figure, 2), on = sheets.get(sheet), to = sheets.get(word(child)), pts = sh ? a.path(sh).flatMap((p) => [p.a, p.b]) : [];
      if (!on || !to || pts.length < 2) { a.skip('Blocks with no box'); continue; }
      const box = { a: { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) }, b: { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) }, sheet: to.name, name: word(one(b, 'BLOCKNAME')) || to.name, ...((n) => { const l = one(n, 'ATTRLOC'), t = l && word(n) ? a.texts(l, word(n), word(l))[0] : undefined; return t ? { label: t } : {}; })(one(b, 'BLOCKNAME')), pins: [] };
      on.blocks!.push(box);
      blocks.set(word(b), { sheet, kind: 'child', at, box });
    } else if (parent) blocks.set(word(b), { sheet: '', kind: 'parent', at });
  }
  /** The nearest place on a box's edge. */
  const edge = (p: Pt, b: { a: Pt; b: Pt }): Pt => { const x = Math.min(Math.max(p.x, b.a.x), b.b.x), y = Math.min(Math.max(p.y, b.a.y), b.b.y), d = [x - b.a.x, b.b.x - x, b.b.y - y, y - b.a.y], k = d.indexOf(Math.min(...d)); return k === 0 ? { x: b.a.x, y } : k === 1 ? { x: b.b.x, y } : k === 2 ? { x, y: b.b.y } : { x, y: b.a.y }; };

  /* ── buses ── */
  const buses = new Map<string, string>();
  for (const b of all(s, 'BUS')) {
    const on = sheets.get(word(b, 2)), sh = shapeIn(b), n = one(b, 'BUSNAME'), loc = one(b, 'SIGLOC') ?? one(n, 'SIGLOC');
    buses.set(word(b), word(b, 2));
    if (!on || !sh) continue;
    const name = a.barred(word(n)), l = a.path(sh), t = loc ? a.texts(loc, name, word(loc))[0] : undefined, near = t ? nearestOf(l, t.at) : 0;
    l.forEach((p, i) => on.wires.push({ a: p.a, b: p.b, bus: true, net: name, width: a.lines.get(word(b, 1))?.width ?? 0, ...(t && i === near ? { label: t } : {}) }));
  }

  /* ── nets ── */
  for (const n of all(s, 'NET')) {
    const name = a.barred(word(one(n, 'SIGNAME'))) || `$${num(one(n, 'SIGNUM'))}`, pins: string[] = [];
    interface Place { at: Pt; sheet: string; loc?: CsNode; /** Its name is said by what it is. */ said?: boolean; joint?: boolean; count: number }
    const places = new Map<string, Place>(), marks = new Map<string, PcSheet['ports'][number]>();
    for (const t of all(n, 'TERM')) {
      const sym = placed.get(word(t, 1)), def = sym && a.defs.get(word(sym.x, 1)), end = all(def, 'TERMINAL').find((e) => num(e) === num(t, 2));
      if (!sym || !end) { a.skip('Net ends at symbols that are not in it'); continue; }
      const lie = lieOf(a, sym.x, def), at = laid(lie, ptOf(end));
      places.set(word(t), { at, sheet: sym.sheet, loc: one(t, 'SIGLOC'), said: sym.port ?? (sym.q && design.insts.get(sym.q.ref)?.value !== undefined && design.comps.get(design.insts.get(sym.q.ref)!.comp)?.kind === 'power'), count: 0 });
      if (sym.port) {
        // It points from its wire to where it is drawn
        const c = drawn(a, def!).flatMap((f) => f.shapes).flatMap((q) => (q.kind === 'line' ? [q.a, q.b] : q.kind === 'poly' ? q.pts : q.kind === 'arc' ? [q.at] : [])).map((q) => laid(lie, q)), far = c.reduce((m, q) => (Math.hypot(q.x - at.x, q.y - at.y) > Math.hypot(m.x - at.x, m.y - at.y) ? q : m), at), dx = far.x - at.x, dy = far.y - at.y, alt = word(def, 2).toLowerCase();
        const port = { at, net: name, type: alt.includes('bi') ? 8 : alt.includes('out') ? 6 : alt.includes('in') ? 4 : 2, turn: Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 180) : dy >= 0 ? 90 : 270, flip: false };
        sheets.get(sym.sheet)!.ports.push(port);
        marks.set(word(t), port);
        continue;
      }
      if (sym.q) {
        (sym.q.nets ??= new Map()).set(num(t, 2), name);
        const isPower = places.get(word(t))!.said;
        if (isPower) { const loc = one(t, 'SIGLOC'), l = loc ? a.texts(loc, name, word(loc))[0] : undefined; sym.q.attrs.push({ ...(l ?? { at, turn: 0, flip: false, just: 0, style: '', shown: false }), text: name, name: 'Type', shown: !!l }); } else pins.push(`${sym.q.ref}-${sym.q.over?.get(num(t, 2))?.number ?? design.comps.get(design.insts.get(sym.q.ref)?.comp ?? '')?.pins.find((p) => p.part === sym.q!.part && p.sym === num(t, 2))?.des ?? num(t, 2)}`);
      }
    }
    for (const j of all(n, 'JPT')) places.set(word(j), { at: ptOf(j), sheet: word(j, 2), loc: one(j, 'SIGLOC'), joint: true, count: 0 });
    for (const j of all(n, 'DANGLER')) places.set(word(j), { at: ptOf(j), sheet: word(j, 2), loc: one(j, 'SIGLOC'), count: 0 });
    for (const j of all(n, 'BUSTERM')) { const [p, q] = all(j, 'PT').map(ptOf), sheet = buses.get(word(j, 1)) ?? ''; if (p && q) { places.set(word(j), { at: q, sheet, loc: one(j, 'SIGLOC'), count: 0 }); if (!same(p, q)) sheets.get(sheet)?.entries.push({ a: p, b: q }); } }
    const edges = new Map<string, { t: Pt; box: NonNullable<PcSheet['blocks']>[number] }>(), doors = new Map<string, Pt>();
    for (const j of all(n, 'BLOCKTERM')) {
      const b = blocks.get(word(j, 1)), t = b?.at.get(num(j, 2));
      if (!b || !t) continue;
      if (b.box) { const e = edge(t, b.box); if (!b.box.pins.some((p) => same(p.at, e))) b.box.pins.push({ at: e, net: name }); edges.set(word(j), { t, box: b.box }); places.set(word(j), { at: e, sheet: b.sheet, said: true, count: 0 }); } else { doors.set(word(j), t); places.set(word(j), { at: t, sheet: '', said: true, count: 0 }); }
    }
    const width = a.lines, wires: { from: string; to: string; i: number; on: PcSheet }[] = [];
    for (const c of all(n, 'CONN')) {
      const [f, t] = [places.get(word(c)), places.get(word(c, 1))], on = sheets.get(word(c, 3));
      if (!on || !f || !t) continue;
      const path = one(c, 'PATH'), mid = path ? path.kids.filter((k) => k.name === 'PT' || k.kids.length).map((k) => (k.name === 'PT' ? ptOf(k) : ptOf(all(k, 'PT').at(-1)))) : [], pts = [...mid];
      // (its corners go from end to end: an end that is on a box's edge takes the place of the block's)
      for (const [end, k] of [[f, word(c)], [t, word(c, 1)]] as const) { const e = edges.get(k); if (e) for (let i = 0; i < pts.length; i++) if (same(pts[i]!, e.t)) pts[i] = end.at; }
      if (!pts.length || !same(pts[0]!, f.at)) pts.unshift(f.at);
      if (pts.length < 2 || !same(pts.at(-1)!, t.at)) pts.push(t.at);
      for (const [end, k] of [[f, word(c)], [t, word(c, 1)]] as const) { end.count++; if (doors.has(k)) end.sheet = word(c, 3); }
      const w = width.get(word(one(c, 'CONLINECODE')))?.width ?? 0;
      pts.forEach((p, i) => { if (i && !same(p, pts[i - 1]!)) { on.wires.push({ a: pts[i - 1]!, b: p, bus: false, net: name, width: w }); wires.push({ from: i === 1 ? word(c) : '', to: i === pts.length - 1 ? word(c, 1) : '', i: on.wires.length - 1, on }); } });
      for (const [k, q, inner] of [[word(c), pts[0]!, pts[1]], [word(c, 1), pts.at(-1)!, pts.at(-2)]] as const) if ((doors.has(k) || marks.has(k)) && inner) {
        // On the block's own sheet: a port, away from its wire
        const dx = q.x - inner.x, dy = q.y - inner.y, mark = marks.get(k);
        if (!dx && !dy) continue;
        if (mark) { mark.turn = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 180) : dy >= 0 ? 90 : 270; continue; }
        doors.delete(k);
        if (!on.ports.some((p) => same(p.at, q) && p.net === name)) on.ports.push({ at: q, net: name, type: 2, turn: Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 180) : dy >= 0 ? 90 : 270, flip: false });
      }
    }
    for (const [k, p] of places) {
      if (p.joint && p.count > 2) sheets.get(p.sheet)?.junctions.push(p.at);
      if (!p.loc || p.said) continue;
      const on = sheets.get(p.sheet), t = a.texts(p.loc, name, word(p.loc))[0], mine = wires.filter((w) => w.on === on && (w.from === k || w.to === k));
      if (!on || !t) continue;
      if (!mine.length) { on.ports.push({ at: p.at, net: name, type: 20, turn: t.turn, flip: false }); continue; }
      const w = mine[nearestOf(mine.map((m) => on.wires[m.i]!), t.at)]!, wire = on.wires[w.i]!;
      if (!wire.label) wire.label = t;
    }
    design.nets.push({ name, pins });
  }

  /* ── drawings ── */
  const draw = (sheet: string, shapes: PcShape[]): void => { for (const on of sheet === 'ALL_SHEETS' ? sheets.values() : [sheets.get(sheet)]) on?.shapes.push(...shapes); };
  for (const x of all(s, 'FIGURE')) { const sh = shapeIn(x), l = a.lines.get(word(x, 1)); if (sh) draw(word(x, 2), a.shape(sh, l?.width ?? 0, l?.dash ?? 0)); }
  for (const x of all(s, 'TEXT')) draw(word(x, 3), a.texts(x, word(x, 1), word(x, 2)).map((text): PcShape => ({ kind: 'text', text })));
  for (const x of all(s, 'DOCSYMBOL')) { const d = a.defs.get(word(x, 1)); if (d) draw(word(x, 2), drawn(a, d).flatMap((f) => f.shapes.map((q) => laidShape(lieOf(a, x, d), q)))); }
  return design;
}
const nearestOf = (l: { a: Pt; b: Pt }[], p: Pt): number => { let best = Infinity, k = 0; l.forEach(({ a, b }, i) => { const dx = b.x - a.x, dy = b.y - a.y, q = dx * dx + dy * dy, t = q ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / q)) : 0, d = Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y); if (d < best) { best = d; k = i; } }); return k; };
/** What the program did not show: parts' names, and attributes by their ids. */
function invisible(root: CsNode): { partName: boolean; attrs: Set<string> } {
  const d = one(root, 'DISPLAY'), c = one(d, 'ATTRCOLORS');
  return { partName: has(one(one(one(d, 'SCMITEMCOLORS'), 'SYMCOL'), 'PARTNAMECOL'), 'INVISIBLE'), attrs: new Set(all(c, 'ATTRCOL').filter((x) => has(x, 'INVISIBLE') || has(c, 'INVISIBLE')).map((x) => word(x))) };
}
