/**
 * A CADSTAR board archive (.cpa) as the board pcad/pcb.ts makes documents from. Its layers are told by what
 * they are and the copper layer they go with; a part is turned over from left to right and then turned; its
 * copper is poured into templates, whose rules are taken and whose copper is poured again here.
 */
import { newBoard, other, PB, type PbBoard, type PbItem, type PbPad, type PbPart, type PbShape } from '../pcad/board';
import type { PcAttr, PcShape, PcText, Pt } from '../pcad/model';
import { Archive, all, has, laid, laidShape, lieOf, nameOf, num, one, ptOf, word, type CsNode, type Lie } from './read';
import { CADSTAR, shapeIn } from './sch';

/** Layers of the archive that are not one: all of them, all of copper, all of drawings, none, the part's. */
const EVERY = -1, COPPER = -2, NONE = -3;
const INNER = 100, OWN = 300;
/** How close a pad's copper comes to 45° of the round shapes made of corners. */
const ROUND = 8;

export function readCpa(a: Archive): PbBoard {
  const root = a.root, lay = one(root, 'LAYOUT'), as = one(root, 'ASSIGNMENTS'), b = newBoard(a.program);
  if (root.name !== 'CADSTARPCB') throw new Error('a CADSTAR archive with no board in it');
  b.tool = CADSTAR;
  for (const [k, v] of a.styles) b.styles.set(k, v);
  b.skipped = a.skipped;
  const title = word(one(one(root, 'HEADER'), 'JOBTITLE')).replace(/\s+/g, ' ').trim();
  if (title) b.fields.set('title', title);

  /* ── layers ── */
  const defs = all(one(as, 'LAYERDEFS'), 'LAYER'), copper = defs.flatMap((l) => { const k = one(l, 'ELEC') ?? one(l, 'POWER'); return k ? [{ id: word(l), name: word(l, 1), p: num(k), plane: k.name === 'POWER' }] : []; }).sort((p, q) => p.p - q.p), max = Math.max(num(one(a.settings, 'MAXPHYSLAYER')), copper.at(-1)?.p ?? 0), low = copper[0]?.p ?? 1;
  const swap = new Map(all(one(as, 'LAYERDEFS'), 'SWAPPAIR').map((s) => [word(s), word(s, 1)])), byId = new Map(defs.map((l) => [word(l), l])), numbers = new Map<string, number>(), used = new Set<number>();
  copper.forEach((l, i) => numbers.set(l.id, i === 0 ? PB.TOP : i === copper.length - 1 && l.p === max ? PB.BOTTOM : INNER + i));
  if (copper.length === 1 && copper[0]!.p !== low) numbers.set(copper[0]!.id, PB.BOTTOM);
  const kindOf = (l: CsNode | undefined): string => { const s = word(one(l, 'LASUBTYP')).replace('LAYERSUBTYPE_', ''), n = word(l, 1).toLowerCase(); return s || (/silk/.test(n) ? 'SILKSCREEN' : /paste/.test(n) ? 'PASTE' : /solder|resist|mask/.test(n) ? 'SOLDERRESIST' : /assembl/.test(n) ? 'ASSEMBLY' : ''); };
  const SIDES: Record<string, number> = { SILKSCREEN: PB.TOP_SILK, SOLDERRESIST: PB.TOP_MASK, PASTE: PB.TOP_PASTE, ASSEMBLY: PB.TOP_ASSY };
  defs.forEach((l, i) => {
    const id = word(l), non = one(l, 'NONELEC');
    if (numbers.has(id)) return;
    if (has(l, 'ALLLAYER')) numbers.set(id, EVERY); else if (has(l, 'ALLELEC')) numbers.set(id, COPPER); else if (['ALLDOC', 'NOLAYER', 'ASSCOMPCOPP', 'JUMPERLAYER', 'CONSTRUCTION'].some((k) => has(l, k))) numbers.set(id, NONE);
    else {
      const p = num(non), k = non && (p === low || p === max) ? SIDES[kindOf(l) || kindOf(byId.get(swap.get(id) ?? ''))] : undefined, n = k === undefined ? OWN + i : p === max && max !== low ? k + 1 : k;
      // (one of each kind on a side; another of it is a drawing)
      numbers.set(id, k !== undefined && [...numbers.values()].includes(n) ? OWN + i : n);
    }
  });
  const layerOf = (id: string): number => numbers.get(id) ?? NONE, turned = (n: number, id: string): number => { const s = swap.get(id); return s !== undefined ? layerOf(s) : n < INNER && n > 0 ? other(n) : n; };
  const planes = copper.filter((l) => l.plane), nets = lay ? all(lay, 'NET') : [], nameOfNet = new Map(nets.map((n) => [word(n), a.barred(word(one(n, 'SIGNAME'))) || `$${num(one(n, 'SIGNUM'))}`])), netOf = (id: string): string => nameOfNet.get(id) ?? '';
  const put = (item: PbItem, to: PbItem[]): void => { if (item.layer === COPPER) { for (const l of copper) { const n = numbers.get(l.id)!; used.add(n); to.push({ ...item, layer: n }); } return; } if (item.layer <= 0) return; used.add(item.layer); to.push(item); };

  /** Distances between classes of nets, by the ids of those that are a class. */
  const pairsOf = all(a.codes, 'SPCCLASSSPACE').filter((c) => layerOf(c.args.at(-2) ?? '') === EVERY).map((c) => ({ ids: c.args.slice(0, -2), gap: num(c, c.args.length - 1) }));

  /* ── pads and vias ── */
  const codes = (name: string): Map<string, CsNode> => new Map(all(a.codes, name).map((c) => [word(c), c])), padCodes = codes('PADCODE'), viaCodes = codes('VIACODE'), pairs = codes('LAYERPAIR'), coppers = codes('COPPERCODE'), routes = codes('ROUTECODE'), KINDS = ['ANNULUS', 'BULLET', 'ROUND', 'DIAMOND', 'FINGER', 'OCTAGON', 'RECTANGLE', 'ROUNDED', 'SQUARE'];
  const lookIn = (c: CsNode | undefined): CsNode | undefined => c?.kids.find((k) => KINDS.includes(k.name));
  interface Copper { kind: string; w: number; h: number; /** Its middle from the pad's own point, as it is turned. */ off: number; turn: number; corner?: number; pts?: Pt[] }
  const copperOf = (k: CsNode | undefined): Copper | undefined => {
    if (!k) return undefined;
    const s = num(k), long = k.name === 'BULLET' || k.name === 'FINGER' || k.name === 'RECTANGLE' || k.name === 'ROUNDED', l = long ? num(k, 1) : 0, r = long ? num(k, 2) : 0, w = s + l + r, off = (r - l) / 2, turn = a.angle(k), box = { w, h: s, off, turn };
    switch (k.name) {
      case 'FINGER': return { kind: 'oval', ...box };
      case 'RECTANGLE': case 'SQUARE': return { kind: 'rect', ...box };
      case 'ROUNDED': { const q = num(k, 3), least = Math.min(w, s); return { kind: 'rndrect', ...box, corner: least ? Math.min(100, Math.round((q * 200) / least)) : 0 }; }
      // (round on the left)
      case 'BULLET': return { kind: 'polygon', ...box, pts: [{ x: w / 2, y: -s / 2 }, { x: w / 2, y: s / 2 }, ...Array.from({ length: 2 * ROUND + 1 }, (_, i) => { const g = Math.PI / 2 + (Math.PI * i) / (2 * ROUND); return { x: s / 2 - w / 2 + (s / 2) * Math.cos(g), y: (s / 2) * Math.sin(g) }; })] };
      case 'OCTAGON': { const e = s / 2, i = e * (Math.SQRT2 - 1); return { kind: 'polygon', ...box, pts: [[e, -i], [e, i], [i, e], [-i, e], [-e, i], [-e, -i], [-i, -e], [i, -e]].map(([x, y]) => ({ x: x!, y: y! })) }; }
      case 'DIAMOND': { const e = s / Math.SQRT2; return { kind: 'polygon', w: 2 * e, h: 2 * e, off, turn, pts: [{ x: e, y: 0 }, { x: 0, y: e }, { x: -e, y: 0 }, { x: 0, y: -e }] }; }
      default: return { kind: 'ellipse', ...box };
    }
  };
  const spin = (p: Pt, deg: number): Pt => { const g = (deg * Math.PI) / 180; return { x: p.x * Math.cos(g) - p.y * Math.sin(g), y: p.x * Math.sin(g) + p.y * Math.cos(g) }; }, made = new Map<string, number>();
  /** A pad's style on a side (1, 2, or 0 through the board), and how far its shape is turned in it. */
  const padStyle = (code: string, side: number): { style: string; turn: number } => {
    const key = `${code}:${side}`, had = made.get(key), c = padCodes.get(code), base = copperOf(lookIn(c));
    if (had !== undefined) return { style: key, turn: had };
    const drill = one(c, 'DRILL'), hole = side || !drill ? 0 : num(drill), length = num(one(c, 'DRILLLENGTH') ?? one(drill, 'DRILLLENGTH')), at = new Map<number, PbShape>(), shift = { x: num(one(c, 'DRILLXOFFSET') ?? one(drill, 'DRILLXOFFSET')), y: num(one(c, 'DRILLYOFFSET') ?? one(drill, 'DRILLYOFFSET')) }, turn = base?.turn ?? 0;
    // About its hole, or about its own middle; a shape that has not its middle at the hole is given by its corners
    const shape = (q: Copper): PbShape => {
      const mid = { x: q.off - (hole ? shift.x : 0), y: -(hole ? shift.y : 0) }, away = Math.hypot(mid.x, mid.y) > 100, odd = q.turn !== turn && q.turn % 180 !== turn % 180;
      if (!q.pts && !(hole && away) && !odd) return { kind: q.kind, w: q.w, h: q.h, ...(q.corner !== undefined ? { corner: q.corner } : {}) };
      const own = q.pts ?? cornersOf(q);
      return { kind: 'polygon', w: q.w, h: q.h, pts: own.map((p) => { const r = spin({ x: p.x + mid.x, y: p.y + mid.y }, q.turn - turn); return { x: Math.round(r.x), y: Math.round(r.y) }; }) };
    };
    const every = base && base.w > 0 && base.h > 0 ? shape(base) : { kind: 'noconnect', w: 0, h: 0 }, tops = side !== 2, bots = side !== 1;
    for (const [n, on] of [[PB.TOP, tops], [PB.BOTTOM, bots], [PB.TOP_MASK, tops], [PB.BOT_MASK, bots], [PB.TOP_PASTE, tops], [PB.BOT_PASTE, bots]] as const) at.set(n, on ? every : { kind: 'noconnect', w: 0, h: 0 });
    for (const l of copper) { const n = numbers.get(l.id)!; if (n >= INNER) at.set(n, side ? { kind: 'noconnect', w: 0, h: 0 } : every); }
    for (const r of all(c, 'PADREASSIGN')) {
      const n = layerOf(word(r)), q = copperOf(lookIn(r));
      if (n > 0 && n < OWN && q && (n >= INNER ? !side : n % 2 ? bots && (n !== PB.TOP || tops) || n === PB.TOP && tops : n === PB.BOTTOM ? bots : tops)) at.set(n, q.w > 0 && q.h > 0 ? shape(q) : { kind: 'noconnect', w: 0, h: 0 });
    }
    const off = !hole && base && !base.pts ? { x: base.off, y: 0 } : { x: 0, y: 0 };
    b.padStyles.set(key, { hole, plated: !(has(drill, 'NONPLATED') || has(c, 'NONPLATED')), off, start: PB.TOP, end: PB.BOTTOM, at, by: {}, ...(hole && length > 0 ? { slot: { length: hole + length, turn: num(one(c, 'DRILLORIENTATION') ?? one(drill, 'DRILLORIENTATION')) / 1000 - turn } } : {}) });
    made.set(key, turn);
    return { style: key, turn };
  };
  const physical = (p: number): number => { const l = copper.find((q) => q.p === p); return l ? numbers.get(l.id)! : p <= low ? PB.TOP : PB.BOTTOM; };
  const viaStyle = (code: string, pair: string): string => {
    const key = `${code}:${pair}`;
    if (b.viaStyles.has(key)) return key;
    const c = viaCodes.get(code), q = copperOf(lookIn(c)), p = pairs.get(pair), shape: PbShape = { kind: 'ellipse', w: q?.w ?? 0, h: q?.h ?? 0 }, bare: PbShape = { kind: 'noconnect', w: 0, h: 0 }, at = new Map<number, PbShape>([[PB.TOP, shape], [PB.BOTTOM, shape], [PB.TOP_MASK, bare], [PB.BOT_MASK, bare]]);
    for (const r of all(c, 'VIAREASSIGN')) { const n = layerOf(word(r)), s = copperOf(lookIn(r)); if (n > 0 && n < OWN && s) at.set(n, s.w > 0 ? { kind: 'ellipse', w: s.w, h: s.h } : { kind: 'noconnect', w: 0, h: 0 }); }
    b.viaStyles.set(key, { hole: num(one(c, 'DRILL')), plated: true, off: { x: 0, y: 0 }, start: p ? physical(num(p, 2, low)) : PB.TOP, end: p ? physical(num(p, 3, max)) : PB.BOTTOM, at, by: { signal: shape } });
    return key;
  };

  /* ── what is drawn: figures, texts, dimensions, in a definition or on the board ── */
  const lineOf = (id: string): { width: number; dash: number } => a.lines.get(id) ?? { width: 0, dash: 0 }, wide = (id: string): number => num(coppers.get(id), 2);
  interface Drawn { layer: string; shapes: PcShape[]; rule: string }
  const drawnIn = (d: CsNode): Drawn[] => d.kids.flatMap((k): Drawn[] => {
    const rule = word(one(k, 'SWAPRULE'));
    if (k.name === 'FIGURE') { const s = shapeIn(k), l = lineOf(word(k, 1)); return s ? [{ layer: word(k, 2), shapes: solid(a.shape(s, l.width, l.dash), l.width), rule }] : []; }
    if (k.name === 'TEXT') return [{ layer: word(k, 3), shapes: a.texts(k, word(k, 1), word(k, 2)).map((text): PcShape => ({ kind: 'text', text })), rule }];
    if (k.name === 'DIMENSIONS') return k.kids.filter((x) => /DIM$/.test(x.name)).map((x) => ({ layer: word(x), shapes: dimension(x), rule: '' }));
    return [];
  });
  /** A dimension as its lines, arrows and words. */
  const dimension = (x: CsNode): PcShape[] => {
    const out: PcShape[] = [], arrow = one(x, 'DIMARROW'), main = one(x, 'LINEARLINE') ?? one(x, 'LEADERLINE') ?? one(x, 'ANGULARLINE'), ext = one(x, 'EXTLINE'), t = one(x, 'TEXT'), w = lineOf(word(main)).width, line = (p: Pt, q: Pt, width = w): void => { if (p.x !== q.x || p.y !== q.y) out.push({ kind: 'line', a: p, b: q, width, dash: 0 }); };
    const [p, q, c] = all(main, 'PT').map(ptOf), head = num(arrow), tip = (at: Pt, dir: number): void => { for (const g of [num(one(arrow, 'ARROWANGLEA')), -num(one(arrow, 'ARROWANGLEB'))]) line(at, { x: Math.round(at.x + head * Math.cos(dir + (g / 1000 / 180) * Math.PI)), y: Math.round(at.y + head * Math.sin(dir + (g / 1000 / 180) * Math.PI)) }); };
    if (p && q) {
      if (main!.name === 'ANGULARLINE' && c) { const d = (e: Pt): number => (Math.atan2(e.y - c.y, e.x - c.x) * 180) / Math.PI; out.push({ kind: 'arc', at: c, r: Math.hypot(p.x - c.x, p.y - c.y), start: d(p), sweep: (((d(q) - d(p)) % 360) + 360) % 360, width: w }); } else {
        const dir = Math.atan2(q.y - p.y, q.x - p.x), outside = /EXTERNAL/.test(word(one(main, 'DIMLINETYPE')));
        line(p, q); tip(p, outside ? dir + Math.PI : dir); if (main!.name === 'LINEARLINE') tip(q, outside ? dir : dir + Math.PI);
      }
    }
    const [e, f] = all(ext, 'PT').map(ptOf), wx = lineOf(word(ext)).width;
    if (p && q && e) { line(e, p, wx); if (f) line(f, q, wx); }
    if (t) for (const text of a.texts(t, word(t, 1), word(t, 2))) out.push({ kind: 'text', text });
    return out;
  };
  /** What a figure fills is as much larger all round as half its pen. */
  const solid = (l: PcShape[], pen: number): PcShape[] => l.map((s) => (s.kind === 'poly' && pen > 0 ? { ...s, pen } : s));

  /* ── the parts ── */
  const library = !lay, comps = lay ? all(lay, 'COMP').filter((c) => { const v = one(c, 'VCOMPMASTER'); return !v || word(v) === word(c); }) : [], padNet = new Map<string, string>(), partOf = new Map<string, PbPart>(), shown = visible(root);
  for (const n of nets) for (const p of all(n, 'PIN')) padNet.set(`${word(p, 1)}:${num(p, 2)}`, netOf(word(n)));
  const partPins = new Map(all(one(root, 'PARTS'), 'PART').map((p) => [word(p), all(one(p, 'PARTDEFINITION'), 'PARTDEFINITIONPIN')]));
  const footprint = (def: CsNode, lie: Lie, id: string, partId: string, over: Map<number, CsNode>): Pick<PbPart, 'pads' | 'vias' | 'items' | 'keepouts'> => {
    const out = { pads: [] as PbPad[], vias: [], items: [] as PbItem[], keepouts: [] as PbPart['keepouts'] }, pads = all(def, 'PAD'), pins = partPins.get(partId) ?? [], sameCount = pins.length === pads.length, flipOf = (n: number, layer: string): number => (lie.flip ? turned(n, layer) : n);
    pads.forEach((p, i) => {
      const n = num(p), ex = over.get(n), code = word(one(ex, 'PADCODEREF')) || word(p, 1), sd = word(one(ex, 'SIDE')) || word(p, 2), side = /TOP|MIN/i.test(sd) ? 1 : /BOT|MAX/i.test(sd) ? 2 : 0, own = word(one(p, 'PADIDENTIFIER')), { style, turn } = padStyle(code, side);
      // A part's pin is the pad of its identifier, or of its number
      const pin = pins.find((q) => own !== '' && word(one(q, 'PINIDENTIFIER')) === own) ?? (sameCount || !own ? pins.find((q) => num(q) === n) : undefined), des = has(p, 'PCBONLYPAD') ? '' : pin ? word(one(pin, 'PINNAME')) || word(one(pin, 'PINIDENTIFIER')) || word(pin) : own || String(n), o = a.angle(ex && has(ex, 'ORIENT') ? ex : p);
      out.pads.push({ num: i + 1, des, style, at: laid(lie, ptOf(p)), turn: turn + o + (lie.flip ? -lie.turn : lie.turn), flip: lie.flip, net: padNet.get(`${id}:${n}`) ?? '' });
    });
    for (const k of drawnIn(def)) { if ((k.rule === 'NO_SWAP' && lie.flip) || (k.rule === 'USE_SWAP_LAYER' && !lie.flip)) continue; const n = flipOf(layerOf(k.layer), k.layer); for (const s of k.shapes) put({ layer: n, net: '', what: laidShape(lie, s) }, out.items); }
    for (const c of all(def, 'COMPCOPPER')) {
      const s = shapeIn(c), n = flipOf(layerOf(word(c, 1)), word(c, 1)), w = wide(word(c)), pads1 = one(c, 'ASSOCPIN')?.args.map(Number) ?? [], under = s && !pads1.length ? new Set(pads.filter((q) => within(ptOf(q), a.ring(s))).map((q) => padNet.get(`${id}:${num(q)}`) ?? '')) : new Set<string>();
      // (copper that says no pad has the net of those on it, where that is one)
      const net = pads1.map((q) => padNet.get(`${id}:${q}`)).find((q) => q) ?? (under.size === 1 ? [...under][0]! : '');
      if (s) for (const q of solid(a.shape(s, w), w)) put({ layer: n, net, what: laidShape(lie, q) }, out.items);
    }
    for (const k of all(def, 'COMPAREA')) { const u = one(k, 'USAGE')?.args ?? [], s = shapeIn(k), bars = barsOf(u); if (s && bars) out.keepouts.push({ layer: Math.max(0, flipOf(layerOf(word(k, 2)), word(k, 2))), pts: a.ring(s).map((q) => laid(lie, q)), bars }); }
    return out;
  };
  const alt = (d: CsNode): string => nameOf(word(d, 1), word(d, 2));
  for (const c of comps) {
    const def = a.defs.get(word(c, 3)), lie = lieOf(a, c, def), partId = word(c, 2), kind = a.parts.get(partId), attrs: PbPart['attrs'] = [], ref = word(c, 1).trim();
    if (!def || has(def, 'STUB')) { a.skip('Parts whose footprint is not in it'); continue; }
    const say = (from: CsNode, name: string, text: string, style: string, layer: string, vis: boolean): void => { const t: PcText = a.texts(from, text, style)[0]!, n = layerOf(layer); if (n > 0) used.add(n); attrs.push({ ...t, text, name, shown: vis && n > 0, layer: Math.max(0, n) } as PcAttr & { layer: number }); };
    for (const t of all(c, 'TEXTLOC')) {
      const what = word(t), layer = word(t, 2);
      if (what === 'COMP_NAME') say(t, 'RefDes', ref, word(t, 1), layer, shown('NAMECOL', layer)); else if (what === 'COMP_NAME2') say(t, 'RefDes', ref, word(t, 1), layer, shown('NAME2COL', layer)); else if (what === 'PART_NAME') say(t, 'Type', kind?.name ?? '', word(t, 1), layer, shown('PARTNAMECOL', layer));
    }
    for (const t of all(c, 'ATTR')) { const l = one(t, 'ATTRLOC'), name = a.attrs.get(word(t)) ?? word(t); if (l && !name.startsWith('(')) say(l, /^value$/i.test(name) ? 'Value' : name, a.words(word(t, 1)), word(l), word(l, 1), shown('', word(l, 1), word(t))); }
    const p: PbPart = { ref, type: kind?.name ?? '', value: all(c, 'ATTR').filter((t) => /^value$/i.test(a.attrs.get(word(t)) ?? '')).map((t) => a.words(word(t, 1)))[0] ?? '', pattern: alt(def), at: lie.at, turn: lie.flip ? -lie.turn : lie.turn, flip: lie.flip, attrs, ...footprint(def, lie, word(c), partId, new Map(all(c, 'PADEXCEPTION').map((e) => [num(e), e]))) };
    b.parts.push(p);
    partOf.set(word(c), p);
  }
  // A library: each footprint on its own
  if (library) for (const d of a.defs.values()) if (!has(d, 'STUB')) b.parts.push({ ref: '', type: '', value: '', pattern: alt(d), at: { x: 0, y: 0 }, turn: 0, flip: false, attrs: [], ...footprint(d, { from: ptOf(d), at: { x: 0, y: 0 }, turn: 0, flip: false, scale: 1 }, '', '', new Map()) });

  /* ── nets: vias, tracks ── */
  for (const n of nets) {
    const net = netOf(word(n)), pins: string[] = [], code = word(one(n, 'NETCODE'));
    for (const p of all(n, 'PIN')) { const q = partOf.get(word(p, 1)), i = all(a.defs.get(word(comps.find((c) => word(c) === word(p, 1)), 3)), 'PAD').findIndex((d) => num(d) === num(p, 2)); if (q && i >= 0) pins.push(`${q.ref}.${q.pads[i]!.des}`); }
    b.nets.push({ name: net, pins });
    for (const v of all(n, 'VIA')) b.vias.push({ style: viaStyle(word(v, 1), word(v, 2)), at: ptOf(v), net });
    for (const c of all(n, 'CONN')) {
      const r = one(c, 'ROUTE');
      if (!r) continue;
      const layer = layerOf(word(r)), usual = num(routes.get(word(c, 2)) ?? routes.get(code), 2, 20_000), path = a.path(r), widths: number[] = [];
      let width = usual, first = true;
      for (const k of r.kids) { if (k.name === 'ROUTEWIDTH') width = num(k); else if (k.name === 'PT' || k.kids.length) { if (first) first = false; else widths.push(width); } }
      // (a corner with no way to it has no track)
      let i = 0, last: Pt | undefined;
      const wide1 = new Map<string, number>();
      for (const k of r.kids) { if (k.name !== 'PT' && !/^A?CW(ARC|SEMI)$/.test(k.name)) continue; const e = k.name === 'PT' ? ptOf(k) : ptOf(all(k, 'PT').at(-1)); if (last) { wide1.set(`${last.x},${last.y},${e.x},${e.y}`, widths[i] ?? usual); i++; } last = e; }
      for (const s of path) { const w = wide1.get(`${s.a.x},${s.a.y},${s.b.x},${s.b.y}`) ?? usual; put({ layer, net, what: s.arc ? { kind: 'arc', ...s.arc, width: w } : { kind: 'line', a: s.a, b: s.b, width: w, dash: 0 } }, b.items); }
    }
  }

  /* ── pours and copper ── */
  if (lay) {
    const reliefs: number[] = [], poured = new Map<string, PcShape[]>();
    for (const c of all(lay, 'COPPER')) { const s = shapeIn(c), w = wide(word(c, 1)), k = word(one(c, 'POURED')); if (k && s) poured.set(k, [...(poured.get(k) ?? []), ...solid(a.shape(s, w), w)]); }
    for (const t of all(lay, 'TEMPLATE')) {
      const s = shapeIn(t), p = one(t, 'POURING'), layer = layerOf(word(t, 4)), none = has(p, 'NOPINRELIEF'), iso = num(p, 4), gap = (k: string): number => spacing(k) + iso;
      if (!s || !p || layer <= 0) continue;
      used.add(layer);
      if (!none) reliefs.push(num(p, 2));
      b.pours.push({ layer, net: netOf(word(t, 3)), pts: a.ring(s), plane: false, width: wide(word(p)) || 25_400, name: word(t, 2), backoff: gap('T_C'), backoffs: { pad: Math.max(gap('P_C'), 0), via: gap('V_C'), edge: spacing('C_B') }, ...(none ? {} : { spoke: wide(word(p, 1)) || 25_400 }), ...(has(p, 'HATCHCODEREF') ? { hatch: true } : {}), viaSolid: has(p, 'NOVIARELIEF'), copper: poured.get(word(t)) ?? [] });
      for (const h of all(s, 'CUTOUT')) b.cutouts.push({ layer, pts: a.ring(h) });
    }
    if (reliefs.length) b.swell.plane = Math.min(...reliefs.filter((v) => v > 0), b.swell.plane || Infinity);
    for (const c of all(lay, 'COPPER')) {
      if (has(c, 'POURED')) continue;
      const s = shapeIn(c), w = wide(word(c, 1)), layer = layerOf(word(c, 2)), net = netOf(word(one(c, 'NETREF')));
      if (s) for (const q of solid(a.shape(s, w), w)) put({ layer, net, what: q }, b.items);
    }
    // A plane has the net of its name
    for (const l of planes) if (![...nameOfNet.values()].includes(l.name)) a.skip(`The net of the plane ${l.name}`);

    /* ── the rest of the board ── */
    for (const x of all(lay, 'BOARD')) { const s = shapeIn(x); if (s) b.edge.push(...a.shape({ ...s, name: 'OUTLINE' }, lineOf(word(x, 1)).width)); }
    for (const k of drawnIn(lay)) for (const what of k.shapes) put({ layer: layerOf(k.layer), net: '', what }, b.items);
    for (const x of all(lay, 'DOCSYMBOL')) {
      const d = a.defs.get(word(x, 1)), at = layerOf(word(x, 2)), lie = lieOf(a, x, d);
      if (d) for (const k of drawnIn(d)) { const n = layerOf(k.layer); for (const s of k.shapes) put({ layer: n === NONE ? at : n, net: '', what: laidShape(lie, s) }, b.items); }
    }
    for (const x of all(lay, 'AREA')) { const s = shapeIn(x), bars = barsOf(one(x, 'USAGE')?.args ?? []), n = layerOf(word(x, 3)); if (s && bars && (n > 0 || n === EVERY || n === COPPER)) b.keepouts.push({ layer: Math.max(0, n), pts: a.ring(s), bars }); }
    if (all(lay, 'DRILLTABLE').length) a.skip('Drill tables');

    /* ── rules ── */
    const groups = new Map<string, string[]>();
    for (const n of nets) { const k = word(one(n, 'NETCODE')); if (routes.has(k)) groups.set(k, [...(groups.get(k) ?? []), netOf(word(n))]); }
    if (groups.size > 1) for (const [k, l] of groups) b.classes.push({ name: word(routes.get(k), 1) || k, nets: l, attrs: new Map([['width', num(routes.get(k), 2)]]) });
    // Classes of distances: one's from everything is its distance from nets of none; pairs of them have their own
    const has1 = new Set<string>(), names = new Map(all(a.codes, 'SPCCLASSNAME').map((c) => [word(c), word(c, 1)]));
    for (const [id, name] of names) { const l = nets.filter((n) => word(one(n, 'SPACINGCLASS')) === id).map((n) => netOf(word(n))), gap = pairsOf.find((p) => p.ids.length === 1 && p.ids[0] === id)?.gap; if (l.length) { has1.add(id); b.classes.push({ name, nets: l, attrs: new Map(gap ? [['clearance', gap]] : []) }); } }
    b.between = pairsOf.filter((p) => p.ids.length === 2 && p.gap > 0 && p.ids.every((i) => has1.has(i))).map((p) => ({ one: names.get(p.ids[0]!)!, two: names.get(p.ids[1]!)!, gap: p.gap }));
  }
  /** How far things keep: nets of no class have a distance of their own in place of the rules for copper, where it is given. */
  function spacing(k: string): number { const own = /_B$|^H_H$/.test(k) ? undefined : pairsOf.find((p) => !p.ids.length)?.gap; if (own) return own; return num(all(a.codes, 'SPACINGCODE').find((c) => word(c) === k), 1); }
  for (const [k, ...l] of [['padtopadclearance', 'P_P', 'S_S', 'P_S'], ['padtolineclearance', 'T_P', 'T_S'], ['linetolineclearance', 'T_T'], ['viatopadclearance', 'P_V', 'V_S'], ['viatoviaclearance', 'V_V'], ['viatolineclearance', 'T_V'], ['boardedgeclearance', 'T_B']] as const) { const v = l.map(spacing).filter((x) => x > 0); if (v.length) b.gaps.set(k, Math.min(...v)); }

  b.layers.push({ n: PB.TOP, name: copper[0]?.name ?? 'Top', type: 'signal' }, ...copper.flatMap((l) => { const n = numbers.get(l.id)!; return n >= INNER ? [{ n, name: l.name, type: l.plane ? 'plane' as const : 'signal' as const, ...(l.plane && [...nameOfNet.values()].includes(l.name) ? { net: l.name } : {}) }] : []; }), { n: PB.BOTTOM, name: copper.length > 1 ? copper.at(-1)!.name : 'Bottom', type: 'signal' });
  for (const l of defs) { const n = layerOf(word(l)); if (n >= PB.TOP_MASK && n < INNER || (n >= OWN && used.has(n))) b.layers.push({ n, name: word(l, 1), type: 'nonsignal' }); }
  return b;
}
const within = (p: Pt, r: Pt[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i]!, d = r[j]!; if ((a.y > p.y) !== (d.y > p.y) && p.x < ((d.x - a.x) * (p.y - a.y)) / (d.y - a.y) + a.x) c = !c; } return c; };
/** What may not be in an area, as this program counts it: 1 vias, 2 tracks, 4 copper. */
const barsOf = (u: string[]): number => (u.includes('NO_TRACKS') ? 6 : 0) | (u.includes('NO_VIAS') ? 1 : 0);
/** A pad's shape by its corners, its round ends in steps. */
function cornersOf(q: { kind: string; w: number; h: number; corner?: number }): Pt[] {
  const w = q.w / 2, h = q.h / 2, r = q.kind === 'rect' ? 0 : q.kind === 'rndrect' ? (Math.min(w, h) * (q.corner ?? 0)) / 100 : Math.min(w, h);
  if (r <= 0) return [{ x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }, { x: -w, y: -h }];
  return ([[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]] as const).flatMap(([sx, sy, g]) => Array.from({ length: ROUND + 1 }, (_, i) => { const d = ((g + (90 * i) / ROUND) * Math.PI) / 180; return { x: sx * (w - r) + r * Math.cos(d), y: sy * (h - r) + r * Math.sin(d) }; }));
}
/** Whether the board's own colours show a kind of text in a layer (an attribute by its id). */
function visible(root: CsNode): (kind: string, layer: string, attr?: string) => boolean {
  const d = one(root, 'DISPLAY'), c = one(one(d, 'PCBITEMCOLORS'), 'COMPCOL'), of = one(d, 'ATTRCOLORS');
  return (kind, layer, attr) => {
    if (attr !== undefined) { const x = all(of, 'ATTRCOL').find((k) => word(k) === attr); return !has(of, 'INVISIBLE') && !has(x ?? one(of, 'DFLTSETTINGS'), 'INVISIBLE'); }
    const k = one(c, kind), ex = all(k, 'LAYEREXC').find((x) => word(x) === layer), def = one(k, 'DFLTSETTINGS');
    return !has(def, 'ALLINVIS') && !has(ex ?? def, 'INVISIBLE');
  };
}
