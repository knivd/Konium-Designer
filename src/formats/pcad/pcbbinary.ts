/**
 * P-CAD's binary boards: the records of the schematics (binary.ts) and those of a board. Sections: 100 layers,
 * 200 pad styles, 300 via styles, 400 text styles, 500 kinds of part, 600 the board's settings, 700 net classes,
 * 1100 nets, 1200 the title sheet and particulars, 1300 what is on the board.
 */
import { foot, NOWHERE, sections, shapeOf, stylesOwn, textStyles, Walk, type Foot, type Rec } from './binary';
import { lengthOf, newBoard, PAD_KINDS, type PbBoard, type PbItem, type PbLayer, type PbPad, type PbPart, type PbShape, type PbStyle } from './board';
import { MIL, type PcAttr, type PcText, type Pt } from './model';

/** A count and as many points. */
const ring = (w: Walk): Pt[] => { const c = w.take(5), n = c ? (c.u16(), c.u16()) : 0, pts: Pt[] = []; for (let i = 0; i < n && w.op === 4; i++) pts.push(w.next()!.pt()); return pts; };

/** Styles of pads or vias, told by the record that heads each: their names by index. */
function stylesIn(l: Rec[], head: number, into: Map<string, PbStyle>): string[] {
  const names: string[] = [];
  for (const w = new Walk(l); !w.done();) {
    const h = w.take(head);
    if (!h) { w.i++; continue; }
    const hole = h.i32(), off = h.pt(), all = h.u8() !== 0, own = h.i32(), s: PbStyle = { hole, off, ...(all ? {} : { swell: own }), start: h.u16(), end: h.u16(), plated: h.u8() !== 0 || !hole, at: new Map(), by: {} };
    while (!w.done() && w.op !== 0 && w.op !== head) {
      const r = w.next()!;
      if (r.op === 0x1d) {
        // (a library's patterns each bring their own: one of a name that is another's gets its own)
        const k = r.u16(), n = r.str();
        names[k] = n;
        for (let i = 2; into.has(names[k]!); i++) names[k] = `${n} ${i}`;
        into.set(names[k]!, s);
      }
      if (r.op !== 1) continue;
      const shape: PbShape = { kind: PAD_KINDS[r.u16()] ?? 'ellipse', w: r.i32(), h: r.i32() }, by = r.u16(), n = r.u16();
      // (a shape of its own has its corners after it)
      if (w.op === 5) shape.pts = ring(w);
      if (by === 0 && n) s.at.set(n, shape); else s.by[(['signal', 'plane', 'nonsignal'] as const)[by] ?? 'nonsignal'] = shape;
    }
  }
  return names;
}

/** Texts in the styles there are now, and attributes with their layer. */
function wordsIn(styles: () => string[]): { text: (r: Rec, w: Walk) => PcText; attr: (r: Rec, w: Walk) => (PcAttr & { layer: number }) | null } {
  const text = (r: Rec, w: Walk): PcText => { const t: PcText = { text: r.str(), turn: r.u16() / 10, just: r.u16(), style: styles()[r.u16()] ?? styles()[0] ?? '', flip: false, at: w.take(4)?.pt() ?? NOWHERE, shown: true }, f = foot(w); t.shown = f.shown; t.flip = f.flip; return t; };
  /** A text whose layer matters: its foot is the one before the last record. */
  const layerOf = (w: Walk): number => { const f = w.l[w.i - 2]; return f?.op === 2 ? (f.p = 12, f.u16()) : 0; };
  const attr = (r: Rec, w: Walk): (PcAttr & { layer: number }) | null => { const name = r.str(), t = w.take(0x0e); if (!t) return null; const q = text(t, w); return { name, ...q, layer: layerOf(w) }; };
  return { text, attr };
}

/** What a board's records name by number. */
interface Names { styles: string[]; padNames: string[]; viaNames: string[]; kinds: Map<number, string>; netOf: (k: number) => string; pinsOf: Map<string, string[]> }
/** What is on a board; a library's pattern too, which brings its styles with it. */
export function onBoard(w: Walk, out: PbBoard, names: Names): void {
  let { styles, padNames, viaNames } = names;
  const { kinds, netOf, pinsOf } = names, { text, attr } = wordsIn(() => styles), skip = (what: string): void => { out.skipped.set(what, (out.skipped.get(what) ?? 0) + 1); };
  const pad = (r: Rec): PbPad => { const num = r.u16(), style = padNames[r.u16()] ?? padNames[0] ?? ''; r.u16(); const turn = r.u16() / 10, des = r.str() || (num ? String(num) : ''), at = w.take(4)?.pt() ?? NOWHERE, f = foot(w); return { num, des, style, at, turn, flip: f.flip, net: netOf(f.net) }; };
  const via = (r: Rec): PbPart['vias'][number] => { r.u16(); const style = viaNames[r.u16()] ?? viaNames[0] ?? '', at = w.take(4)?.pt() ?? NOWHERE, f = foot(w); return { style, at, net: netOf(f.net) }; };
  /** What rounds the corners of an area: a record, three points, a count and three more, for each. */
  const corners = (): void => { while (w.take(0x87)) { while (w.op === 4) w.i++; if (w.take(5)) while (w.op === 4) w.i++; } };
  const item = (r: Rec): PbItem | null => { const s = shapeOf(r, w, text); return s && s.foot.shown ? { layer: s.foot.on, net: netOf(s.foot.net), what: s.shape } : null; };
  const isDrawn = (op: number): boolean => op === 8 || op === 0x0a || op === 0x0b || op === 0x0e || op === 0x88;
  /** An area: its outline, what rounds its corners, and the outline that comes of it. */
  const area = (): { pts: Pt[]; foot: Foot } => { w.take(0x86); let pts = ring(w); corners(); if (w.take(0x0b)) { const again = ring(w); if (again.length) pts = again; } return { pts, foot: foot(w) }; };
  const past = (): void => { while (!w.done() && w.op !== 3 && w.op !== 0) w.i++; w.take(3); };
  while (!w.done()) {
    const r = w.next()!;
    if (r.op === 0) continue;
    if (r.op === 6) { out.pads.push(pad(r)); continue; }
    if (r.op === 7) { out.vias.push(via(r)); continue; }
    // (a net's line that is not routed yet)
    if (r.op === 9) { if (w.take(8)) { w.take(4); w.take(4); } foot(w); continue; }
    if (r.op === 0x88) { const a = area(); if (a.foot.shown) out.items.push({ layer: a.foot.on, net: netOf(a.foot.net), what: { kind: 'poly', pts: a.pts } }); continue; }
    if (r.op === 0x13 && w.take(0x88)) { const a = area(); if (a.pts.length > 2) out.keepouts.push({ layer: a.foot.on, pts: a.pts }); continue; }
    if (r.op === 0x0d) {
      const hatch = r.u16() !== 0, width = r.i32(); r.i32();
      const backoff = r.i32(), spokes = r.u16(), spoke = r.i32();
      w.take(0x88);
      const { pts, foot: f } = area();
      if (pts.length > 2) out.pours.push({ layer: f.on, net: netOf(f.net), pts, plane: false, width, backoff, ...(spokes ? { spoke } : {}), hatch });
      // The copper it was poured as last: each piece's outline, its holes, its spokes
      if (w.op === 0x0d && w.l[w.i]!.d.length < 20) { w.i++; w.take(0x4e); while (w.take(0x4f)) for (let k = 0; k < 2; k++) while (!w.done()) if (w.next()!.op === 0) break; w.take(0); }
      continue;
    }
    if (r.op === 0x97) {
      const pattern = r.str(), type = kinds.get(r.u16()) ?? '', turn = r.u16() / 10, at = w.take(4)?.pt() ?? NOWHERE, f = foot(w), part: PbPart = { ref: '', type, value: '', pattern, at, turn, flip: f.flip, pads: [], vias: [], items: [], keepouts: [], attrs: [] };
      // (a library's pattern has the styles of its pads, its vias and its texts here)
      const own = { pads: [] as string[], vias: [] as string[], words: [] as string[] };
      while (!w.done() && (w.op === 0 || w.op === 0x14 || w.op === 0x15 || w.op === 0x16)) {
        const head = w.op, l: Rec[] = [];
        while (!w.done() && w.op !== 0) l.push(w.next()!);
        w.take(0);
        if (head === 0x14) padNames = Object.assign(own.pads, stylesIn(l, 0x14, out.padStyles)); else if (head === 0x15) viaNames = Object.assign(own.vias, stylesIn(l, 0x15, out.viaStyles)); else if (head === 0x16) styles = Object.assign(own.words, stylesOwn(l, out.styles));
      }
      while (w.take(0x95)) {
        w.take(4);
        for (;;) { if (w.op === 6) part.pads.push(pad(w.next()!)); else if (w.op === 7) part.vias.push(via(w.next()!)); else break; }
        w.take(0);
        // (its points: its own, where it is glued, where it is picked; and what is drawn)
        while (!w.done() && w.op !== 0 && w.op !== 0x1f && w.op !== 0x97 && w.op !== 0x95) { const q = w.next()!; if (q.op === 0x10 || q.op === 0x2a || q.op === 0x2b) { w.take(4); foot(w); } else if (q.op === 0x13 && w.take(0x88)) { const a = area(); if (a.pts.length > 2) part.keepouts.push({ layer: a.foot.on, pts: a.pts }); } else if (isDrawn(q.op)) { if (q.op === 0x88) { const a = area(); if (a.foot.shown) part.items.push({ layer: a.foot.on, net: netOf(a.foot.net), what: { kind: 'poly', pts: a.pts } }); } else { const k = item(q); if (k) part.items.push(k); } } else { skip(`record ${q.op} in a pattern`); past(); } }
        w.take(0);
        if (w.take(0x1f)) { while (w.op === 0x0f) { const a = attr(w.next()!, w); if (a) part.attrs.push(a); } w.take(0); }
        while (w.take(0));
      }
      const said = (n: string): string => part.attrs.find((a) => a.name.toLowerCase() === n)?.text ?? '';
      part.ref = said('refdes'); part.value = said('value');
      for (const p of part.pads) if (p.net) pinsOf.get(p.net)?.push(`${part.ref}-${p.des}`);
      out.parts.push(part);
      continue;
    }
    if (r.op === 0x0f || r.op === 0x19) { const a = attr(r, w); if (a?.shown && a.text.trim()) out.items.push({ layer: a.layer, net: '', what: { kind: 'text', text: a } }); continue; }
    if (isDrawn(r.op)) { const q = item(r); if (q) out.items.push(q); continue; }
    skip(`record ${r.op}`); past();
  }
}

export function readPcadBinaryBoard(bytes: Uint8Array): PbBoard {
  const { title, sections: sec } = sections(bytes), get = (n: number): Rec[] => sec.get(n) ?? [], out = newBoard(title);
  if (!/PCB/i.test(title)) throw new Error('a schematic, not a board');
  const styles = textStyles(get(400));
  out.styles = styles.by;
  const { attr } = wordsIn(() => styles);

  /* ── layers: number, kind, name; their order from the top down; clearances ── */
  const place = new Map<number, number>();
  for (const w = new Walk(get(100)); !w.done();) {
    const r = w.next()!;
    if (r.op === 0x53) while (r.p + 4 <= r.d.length) { const n = r.u16(); place.set(n, r.u16()); }
    else if (r.op === 0x1b) { const n = r.u16(), type = r.u16(); r.p = 24; const name = r.str(); if (n) out.layers.push({ n, name, type: (['signal', 'plane', 'nonsignal'] as const)[type] ?? 'nonsignal' } satisfies PbLayer); }
    else if (r.op === 0x0f) { const a = attr(r, w), v = a ? lengthOf(a.text, MIL) : undefined; if (a && v !== undefined) { const k = a.name.toLowerCase(); out.gaps.set(k, Math.min(out.gaps.get(k) ?? Infinity, v)); } }
  }
  out.layers.sort((a, b) => (place.get(a.n) ?? 1e6) - (place.get(b.n) ?? 1e6));

  /* ── pad and via styles ── */
  const padNames = stylesIn(get(200), 0x14, out.padStyles), viaNames = stylesIn(get(300), 0x15, out.viaStyles);

  /* ── kinds of part, the board's swells, nets, particulars ── */
  const kinds = new Map<number, string>();
  for (const w = new Walk(get(500)); !w.done();) if (w.next()!.op === 0x0c) { while (!w.done() && w.op !== 0x1d && w.op !== 0x0c) w.i++; const r = w.take(0x1d); if (r) kinds.set(r.u16(), r.str()); }
  const set = get(600).find((r) => r.op === 0x36);
  if (set) out.swell = { mask: set.i32(), paste: set.i32(), plane: set.i32() };
  const nets = new Map<number, string>(), pinsOf = new Map<string, string[]>(), netOf = (k: number): string => (k ? nets.get(k) ?? '' : '');
  for (const w = new Walk(get(1100)); !w.done();) if (w.next()!.op === 0x22) { const n = w.take(0x1d); if (n) { const k = n.u16(), name = n.str(); nets.set(k, name); pinsOf.set(name, []); } }
  for (const r of get(1200)) if (r.op === 0x78) { const k = r.str().replace(/^.?\x1f/, '').toLowerCase(), v = r.str(); if (k && v) out.fields.set(k, v); }

  onBoard(new Walk(get(1300)), out, { styles, padNames, viaNames, kinds, netOf, pinsOf });
  out.nets = [...pinsOf].map(([name, pins]) => ({ name, pins }));
  return out;
}
