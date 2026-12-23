/** P-CAD's boards as text: what ascii.ts reads as lists, as a board (P-CAD's own ASCII manual describes them). */
import { all, figure, isNode, one, parsePcad, PcadText, Quoted, says, word, yes, type PNode } from './ascii';
import { lengthOf, newBoard, other, type PbBoard, type PbItem, type PbPad, type PbPart, type PbShape, type PbStyle } from './board';
import { MIL, type PcComp, type PcDesign, type PcShape, type Pt } from './model';

/** On a layer's list, but nothing of the board itself. */
const QUIET = new Set(['layernumref', 'attr', 'connection', 'isvisible', 'fieldsetref', 'titlesheet', 'refpoint', 'infopoint', 'gluepoint', 'pickpoint', 'testpoint', 'dimension', 'fromto', 'room', 'drcerror', 'metafile']);
interface Pattern { pads: (PbPad & { num: number })[]; vias: PbPart['vias']; items: PbItem[]; keepouts: PbPart['keepouts']; words: PNode[] }

/** A shape with rounded edges: each of its points says by how much the edge after it turns. */
export function enhanced(t: PcadText, n: PNode, width: number): PcShape[] {
  const l = all(n, 'polypoint').map((p) => { const [x = 0, y = 0] = t.lengths(p); return { x, y, turn: figure(p, 2) }; });
  return l.flatMap((a, i): PcShape[] => {
    const b = l[(i + 1) % l.length]!, d = Math.hypot(b.x - a.x, b.y - a.y);
    if (!d) return [];
    if (!a.turn) return [{ kind: 'line', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, width, dash: 0 }];
    // The centre is on the line's middle normal, to the left for a turn anticlockwise
    const half = (a.turn * Math.PI) / 360, k = 1 / (2 * Math.tan(half)), at = { x: Math.round((a.x + b.x) / 2 - (b.y - a.y) * k), y: Math.round((a.y + b.y) / 2 + (b.x - a.x) * k) }, from = a.turn > 0 ? a : b;
    return [{ kind: 'arc', at, r: Math.hypot(a.x - at.x, a.y - at.y), start: (Math.atan2(from.y - at.y, from.x - at.x) * 180) / Math.PI, sweep: Math.abs(a.turn), width }];
  });
}
/** The corners of a shape's edges, its arcs in steps. */
export const cornersOf = (l: PcShape[]): Pt[] => l.flatMap((s) => { if (s.kind === 'line') return [s.a]; if (s.kind !== 'arc') return []; const n = Math.max(2, Math.ceil(s.sweep / 6)); return Array.from({ length: n + 1 }, (_, i) => { const a = ((s.start + (s.sweep * i) / n) * Math.PI) / 180; return { x: Math.round(s.at.x + s.r * Math.cos(a)), y: Math.round(s.at.y + s.r * Math.sin(a)) }; }); });

export function readPcadAsciiBoard(text: string): PbBoard { return boardOf(parsePcad(text)); }
/** A board; or, of a library, each of its patterns laid down once with nothing done to it. */
export function boardOf(root: PNode, library = false): PbBoard {
  const t = new PcadText(root), lib = one(root, 'library'), net = one(root, 'netlist'), design = one(root, 'pcbdesign'), head = one(design, 'pcbdesignheader'), program = one(one(root, 'asciiheader'), 'program');
  if (!design && !library) throw new Error(one(root, 'schematicdesign') ? 'a schematic, not a board' : 'no board in it');
  const out = newBoard(`${word(program)} ${word(program, 1)}`.trim() || 'P-CAD'), skip = (what: string): void => { out.skipped.set(what, (out.skipped.get(what) ?? 0) + 1); };
  t.styles(lib, out.styles);
  out.swell = { mask: t.len(head, 'solderswell', out.swell.mask), paste: t.len(head, 'pasteswell'), plane: t.len(head, 'planeswell', out.swell.plane) };
  for (const f of all(one(one(head, 'designinfo'), 'fieldset'), 'fielddef')) if (word(f, 1)) out.fields.set(word(f).toLowerCase(), word(f, 1));
  const gap = (a: PNode): void => { const v = lengthOf(word(a, 1), t.unit), k = word(a).toLowerCase(); if (v !== undefined && /clearance$/.test(k)) out.gaps.set(k, Math.min(out.gaps.get(k) ?? Infinity, v)); };
  all(one(net, 'globalattrs'), 'attr').forEach(gap);

  for (const l of all(design, 'layerdef')) {
    const type = says(l, 'layertype').toLowerCase();
    out.layers.push({ n: figure(one(l, 'layernum')), name: word(l), type: type === 'signal' || type === 'plane' ? type : 'nonsignal', ...(says(l, 'netnameref') ? { net: says(l, 'netnameref') } : {}) });
    all(l, 'attr').forEach(gap);
  }

  /* ── pads, vias, patterns, kinds of part ── */
  const shapeOf = (s: PNode, by: string): PbShape => { const kind = says(s, by).toLowerCase(), pts = one(s, 'shapeoutline'); return { kind, w: t.len(s, 'shapewidth', t.len(s, 'outsidediam')), h: t.len(s, 'shapeheight', t.len(s, 'insidediam')), ...(pts ? { pts: t.pts(pts) } : {}) }; };
  const styles = (def: string, shape: string, by: string, into: Map<string, PbStyle>): void => {
    for (const s of all(lib, def)) {
      const off = t.lengths(one(s, 'holeoffset')), st: PbStyle = { hole: t.len(s, 'holediam'), off: { x: off[0] ?? 0, y: off[1] ?? 0 }, ...(yes(s, 'useglobalswell', true) ? {} : { swell: t.len(s, 'localswell') }), start: figure(one(s, 'startrange'), 0, 1), end: figure(one(s, 'endrange'), 0, 2), plated: yes(s, 'isholeplated', true), at: new Map(), by: {} };
      for (const q of all(s, shape)) { const n = one(q, 'layernumref'), type = says(q, 'layertype').toLowerCase(); if (n) st.at.set(figure(n), shapeOf(q, by)); else if (type === 'signal' || type === 'plane' || type === 'nonsignal') st.by[type] = shapeOf(q, by); }
      into.set(word(s), st);
    }
  };
  styles('padstyledef', 'padshape', 'padshapetype', out.padStyles); styles('viastyledef', 'viashape', 'viashapetype', out.viaStyles);
  const pad = (n: PNode): PbPad & { num: number } => ({ num: figure(one(n, 'padnum')), des: says(n, 'defaultpindes'), style: says(n, 'padstyleref'), at: t.at(n), turn: figure(one(n, 'rotation')), flip: yes(n, 'isflipped'), net: says(n, 'netnameref') });
  const via = (n: PNode): PbPart['vias'][number] => ({ style: says(n, 'viastyleref'), at: t.at(n), net: says(n, 'netnameref') });
  /** What a layer's list holds, as things to draw. */
  const drawn = (n: PNode, layer: number): PbItem[] => {
    if (n.k === 'pcbpoly') return [{ layer, net: says(n, 'netnameref'), what: { kind: 'poly', pts: t.pts(n) } }];
    if (n.k === 'boardoutlineobj') { const e = one(n, 'enhancedpolygon'); return e ? enhanced(t, e, t.len(n, 'boardwidth', t.len(n, 'width', 10 * MIL))).map((what) => ({ layer, net: '', what })) : []; }
    return t.shapes(n).map((what) => ({ layer, net: says(n, 'netnameref'), what: what.kind === 'field' ? { kind: 'text' as const, text: { ...what.text, text: out.fields.get(word(n).toLowerCase()) ?? '' } } : what }));
  };
  const graphics = (g: PNode): Pattern => {
    const m = one(g, 'multilayer'), p: Pattern = { pads: all(m, 'pad').map(pad), vias: all(m, 'via').map(via), items: [], keepouts: all(m, 'polykeepout').map((k) => ({ layer: 0, pts: t.pts(one(k, 'pcbpoly') ?? one(k, 'poly') ?? k) })), words: [] };
    for (const l of all(g, 'layercontents')) { const layer = figure(one(l, 'layernumref')); for (const x of l.items) if (isNode(x)) { if (x.k === 'attr') p.words.push({ ...x, items: [...x.items, { k: 'on', items: [String(layer)] }] }); else if (x.k === 'polykeepout') p.keepouts.push({ layer, pts: t.pts(one(x, 'pcbpoly') ?? one(x, 'poly') ?? x) }); else if (!QUIET.has(x.k)) { const q = drawn(x, layer); if (!q.length) skip(x.k); p.items.push(...q); } } }
    return p;
  };
  const patterns = new Map<string, PNode>(), read = new Map<string, Pattern>();
  for (const p of all(lib, 'patterndef', 'patterndefextended')) { patterns.set(word(p), p); const was = says(p, 'originalname'); if (was && !patterns.has(was)) patterns.set(was, p); }
  /** A pattern's drawing by the name of its graphics: the one asked for, the pattern's own, or its first. */
  const patternOf = (name: string, which: string): Pattern | undefined => {
    const k = `${name}\n${which}`, had = read.get(k), p = patterns.get(name);
    if (had || !p) return had;
    const defs = all(p, 'patterngraphicsdef'), nm = which || says(p, 'patterngraphicsnameref'), g = p.k === 'patterndef' ? p : defs.find((d) => says(d, 'patterngraphicsnamedef') === nm) ?? defs[0], q = g ? graphics(g) : undefined;
    if (q) read.set(k, q);
    return q;
  };
  const comps: PcDesign['comps'] = new Map();
  t.comps(lib, comps);
  const insts = new Map(all(net, 'compinst').map((c) => [word(c), { comp: says(c, 'compref'), value: says(c, 'compvalue') || word(all(c, 'attr').find((a) => /^value$/i.test(word(a))), 1), pattern: says(c, 'patternname') }])), netOf = new Map<string, string>();
  for (const n of all(net, 'net')) { const name = word(n), pins = all(n, 'node').map((q) => `${word(q)}-${word(q, 1)}`); out.nets.push({ name, pins }); for (const p of pins) netOf.set(p, name); }
  const seen = new Set(out.nets.map((n) => n.name)), know = (n: string): string => { if (n && !seen.has(n)) { seen.add(n); out.nets.push({ name: n, pins: [] }); } return n; };
  for (const c of all(net, 'netclass')) out.classes.push({ name: word(c), nets: all(c, 'netnameref').map((n) => word(n)), attrs: new Map(all(c, 'attr').flatMap((a) => { const v = lengthOf(word(a, 1), t.unit); return v === undefined ? [] : [[word(a).toLowerCase(), v] as [string, number]]; })) });

  /* ── the board ── */
  const place = (n: PNode): void => {
    const name = says(n, 'patternref'), ref = says(n, 'refdesref'), inst = insts.get(ref), comp: PcComp | undefined = comps.get(inst?.comp ?? ''), at = t.at(n), turn = figure(one(n, 'rotation')), flip = yes(n, 'isflipped'), which = says(n, 'patterngraphicsnameref'), def = patternOf(name, which);
    if (!def) { skip('a pattern that is not in the file'); return; }
    const rad = (turn * Math.PI) / 180, cos = Math.round(Math.cos(rad) * 1e12) / 1e12, sin = Math.round(Math.sin(rad) * 1e12) / 1e12, P = (q: Pt): Pt => { const x = q.x * cos - q.y * sin, y = q.x * sin + q.y * cos; return { x: Math.round(at.x + (flip ? -x : x)), y: Math.round(at.y + y) }; }, on = (l: number): number => (flip ? other(l) : l);
    const move = (w: PcShape): PcShape => { switch (w.kind) { case 'line': return { ...w, a: P(w.a), b: P(w.b) }; case 'poly': return { ...w, pts: w.pts.map(P) }; case 'arc': return { ...w, at: P(w.at), start: flip ? 180 - (w.start + w.sweep + turn) : w.start + turn }; case 'text': case 'field': return { ...w, text: { ...w.text, at: P(w.text.at), turn: w.text.flip ? w.text.turn - turn : w.text.turn + turn, flip: w.text.flip !== flip } }; default: return { ...w, at: P(w.at) }; } };
    const part: PbPart = { ref, type: inst?.comp ?? '', value: inst?.value ?? '', pattern: name, at, turn, flip, items: def.items.map((i) => ({ ...i, layer: on(i.layer), what: move(i.what) })), keepouts: def.keepouts.map((k) => ({ layer: on(k.layer), pts: k.pts.map(P) })), attrs: [],
      pads: def.pads.map((p) => { const des = comp?.pads[p.num - 1] || p.des || String(p.num); return { num: p.num, des, style: p.style, at: P(p.at), turn: p.turn + turn, flip: p.flip !== flip, net: know(netOf.get(`${ref}-${des}`) ?? p.net) }; }), vias: def.vias.map((v) => ({ ...v, at: P(v.at) })) };
    const said = (k: string, own: string): string => (/^refdes$/i.test(k) ? ref : /^type$/i.test(k) ? part.type || own : /^value$/i.test(k) ? part.value || own : own);
    // The words of the pattern, and those this part has of its own: from the part's point, along the board's axes
    const mine = all(n, 'patterngraphicsref').filter((g) => !which || says(g, 'patterngraphicsnameref') === which || all(n, 'patterngraphicsref').length === 1).flatMap((g) => all(g, 'attr')).concat(all(n, 'attr')), has = new Set(mine.map((a) => word(a).trim().toLowerCase()));
    for (const w of def.words) { const a = t.attr(w); if (!has.has(a.name.toLowerCase())) part.attrs.push({ ...a, at: P(a.at), turn: a.flip ? a.turn - turn : a.turn + turn, flip: a.flip !== flip, text: said(a.name, a.text), layer: on(figure(one(w, 'on'))) }); }
    for (const w of mine) { const a = t.attr(w), was = def.words.find((x) => t.attr(x).name.toLowerCase() === a.name.toLowerCase()); part.attrs.push({ ...a, at: { x: at.x + a.at.x, y: at.y + a.at.y }, text: said(a.name, a.text), layer: on(was ? figure(one(was, 'on')) : 6) }); }
    out.parts.push(part);
  };
  if (library) for (const [name, n] of patterns) if (word(n) === name) { place({ k: 'pattern', items: [{ k: 'patternref', items: [new Quoted(name)] }, { k: 'pt', items: ['0', '0'] }] }); const p = out.parts.at(-1); if (p) p.pattern = says(n, 'originalname') || name; }
  for (const m of all(design, 'multilayer')) for (const n of m.items) {
    if (!isNode(n)) continue;
    if (n.k === 'pattern') place(n);
    else if (n.k === 'pad') { const p = pad(n); out.pads.push({ ...p, des: p.des, net: know(p.net) }); }
    else if (n.k === 'via') { const v = via(n); out.vias.push({ ...v, net: know(v.net) }); }
    else if (n.k === 'polykeepout') { const p = one(n, 'pcbpoly') ?? one(n, 'poly') ?? n; out.keepouts.push({ layer: 0, pts: t.pts(p) }); }
    else if (!QUIET.has(n.k)) { const q = drawn(n, 0); if (!q.length) skip(n.k); out.items.push(...q); }
  }
  for (const l of all(design, 'layercontents')) {
    const layer = figure(one(l, 'layernumref'));
    for (const n of l.items) {
      if (!isNode(n)) continue;
      switch (n.k) {
        case 'copperpour95': case 'copperpour': {
          const o = one(n, 'pouroutline') ?? one(n, 'pcbpoly'), therm = says(n, 'thermaltype').toLowerCase(), pts = o ? t.pts(one(o, 'pcbpoly') ?? o) : [];
          if (pts.length > 2) out.pours.push({ layer, net: know(says(n, 'netnameref')), pts, plane: false, width: t.len(n, 'width', 10 * MIL), ...(yes(n, 'usedesignrules', true) ? {} : { backoff: t.len(n, 'pourbackoff', 10 * MIL) }), ...(therm && therm !== 'notherm' ? { spoke: t.len(n, 'thermalwidth', 10 * MIL) } : {}), hatch: !/^(solidpour)?$/i.test(says(n, 'pourtype')) });
          break;
        }
        case 'planeobj': { const o = one(n, 'planeoutline') ?? one(n, 'pcbpoly'), pts = o ? t.pts(one(o, 'pcbpoly') ?? o) : []; if (pts.length > 2) out.pours.push({ layer, net: know(says(n, 'netnameref')), pts, plane: true, width: t.len(n, 'width', 10 * MIL), hatch: false }); break; }
        case 'polycutout': out.cutouts.push({ layer, pts: t.pts(one(n, 'pcbpoly') ?? one(n, 'poly') ?? n) }); break;
        case 'polykeepout': out.keepouts.push({ layer, pts: t.pts(one(n, 'pcbpoly') ?? one(n, 'poly') ?? n) }); break;
        case 'linekeepout': out.keepouts.push({ layer, pts: t.pts(n) }); break;
        case 'attr': { const q = t.shape(n); if (q?.kind === 'text' && q.text.text.trim()) out.items.push({ layer, net: '', what: q }); break; }
        default: if (!QUIET.has(n.k)) { const q = drawn(n, layer); if (!q.length) skip(n.k); for (const i of q) { know(i.net); out.items.push(i); } }
      }
    }
  }
  return out;
}
