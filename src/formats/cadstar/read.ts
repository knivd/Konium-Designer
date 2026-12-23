/**
 * CADSTAR's archives (.csa a schematic, .cpa a board or its parts) as a tree of nodes, and what the two have
 * alike: codes, texts, shapes, parts. They are text in brackets, in Windows' Western letters. Lengths are in
 * hundredths of a micrometre, Y up; angles in thousandths of a degree (tenths before archive 9), anticlockwise.
 */
import type { PcComp, PcShape, PcText, PcTextStyle, Pt } from '../pcad/model';

export interface CsNode { name: string; args: string[]; kids: CsNode[] }

const SPACE = /\s/, ESC: Record<string, string> = { n: '\n', r: '\r', t: '\t' };
/** The archive's tree: what is outside its first bracket is not looked at. */
export function parseCadstar(text: string): CsNode {
  const top: CsNode = { name: '', args: [], kids: [] }, stack = [top], n = text.length;
  let i = 0;
  const take = (v: string, quoted: boolean): void => { const t = stack.at(-1)!; if (stack.length === 1) return; if (!t.name && !quoted) t.name = v.toUpperCase(); else t.args.push(v); };
  while (i < n) {
    const c = text[i]!;
    if (c === '(') { const x: CsNode = { name: '', args: [], kids: [] }; stack.at(-1)!.kids.push(x); stack.push(x); if (stack.length > 200) throw new Error('its brackets go too deep'); i++; }
    else if (c === ')') { if (stack.length > 1) stack.pop(); i++; if (stack.length === 1) break; }
    else if (c === '"') {
      let s = '', j = i + 1;
      for (; j < n && text[j] !== '"'; j++) { if (text[j] === '\\' && j + 1 < n) { j++; s += ESC[text[j]!] ?? text[j]!; } else s += text[j]!; }
      take(s, true); i = j + 1;
    } else if (SPACE.test(c)) i++;
    else { let j = i; while (j < n && !SPACE.test(text[j]!) && text[j] !== '(' && text[j] !== ')' && text[j] !== '"') j++; take(text.slice(i, j), false); i = j; }
  }
  const root = top.kids[0];
  if (!root) throw new Error('nothing in it');
  if (stack.length > 1) throw new Error('it ends in the middle: the file is not whole');
  return root;
}
export const all = (x: CsNode | undefined, ...names: string[]): CsNode[] => (x ? x.kids.filter((k) => names.includes(k.name)) : []);
export const one = (x: CsNode | undefined, name: string): CsNode | undefined => x?.kids.find((k) => k.name === name);
export const has = (x: CsNode | undefined, name: string): boolean => one(x, name) !== undefined;
export const num = (x: CsNode | undefined, i = 0, d = 0): number => { const v = Number(x?.args[i]); return x?.args[i] !== undefined && Number.isFinite(v) ? v : d; };
export const word = (x: CsNode | undefined, i = 0): string => x?.args[i] ?? '';
export const ptOf = (x: CsNode | undefined): Pt => { const p = x?.name === 'PT' ? x : one(x, 'PT'); return { x: num(p), y: num(p, 1) }; };

/** Where a text's point is on it, as model.ts counts it. */
const ALIGN: Record<string, number> = { BOTTOMLEFT: 0, BOTTOMCENTER: 1, BOTTOMRIGHT: 2, CENTERLEFT: 4, CENTERCENTER: 5, CENTERRIGHT: 6, TOPLEFT: 8, TOPCENTER: 9, TOPRIGHT: 10 };
/** What a field in a text stands for, where the archive has not its words: <@DISTANCE6.15@> has. */
const FIELD = /<@(DESIGN[ _]TITLE|SHORT[ _]JOBNAME|LONG[ _]JOBNAME|NUM_OF_SHEETS|SHEET_NUMBER|SHEET[ _]?NAME|VARIANT[ _]NAME|VARIANT[ _]DESCRIPTION|REG[ _]USER|COMPANY[ _]NAME|CURRENT[ _]USER|MACHINE[ _]NAME|DATE|TIME|FROM[ _]FILE|DISTANCE|UNITS SHORT|UNITS ABBREV|UNITS FULL|HYPERLINK)?([^@]*)@>/g;
const DASHES: Record<string, number> = { DASH: 1, DOT: 2, DASHDOT: 3, DASHDOTDOT: 3 };

export class Archive {
  readonly version: number; readonly program: string; readonly styles = new Map<string, PcTextStyle>(); readonly lines = new Map<string, { width: number; dash: number }>(); readonly attrs = new Map<string, string>(); readonly parts = new Map<string, PcComp>();
  /** Symbols' or footprints' definitions by their ids. */ readonly defs = new Map<string, CsNode>();
  readonly codes: CsNode | undefined; readonly settings: CsNode | undefined; readonly skipped = new Map<string, number>(); /** Texts' own tilt a unit of the archive is. */ private readonly deg: number; private readonly gap: number; private readonly bars: boolean; private readonly hatches = new Map<string, CsNode>();
  constructor(readonly root: CsNode) {
    const head = one(root, 'HEADER'), as = one(root, 'ASSIGNMENTS');
    this.version = num(one(head, 'FORMAT'), 2, 21);
    this.deg = this.version < 9 ? 0.1 : 0.001;
    this.program = /Version ([\d.]+)/i.exec(word(one(head, 'GENERATOR')))?.[1]?.replace(/^(\d+\.\d+).*/, 'CADSTAR $1') ?? 'CADSTAR';
    this.codes = one(as, 'CODEDEFS'); this.settings = one(as, 'SETTINGS') ?? one(as, 'TECHNOLOGY');
    this.gap = num(one(this.settings, 'INTERLINEGAP'), 0, 50) / 100; this.bars = has(this.settings, 'ALLOWBARTEXT');
    for (const c of all(this.codes, 'LINECODE')) this.lines.set(word(c), { width: num(c, 2), dash: DASHES[word(one(c, 'STYLE'))] ?? 0 });
    for (const c of all(this.codes, 'HATCHCODE')) this.hatches.set(word(c), c);
    for (const c of all(this.codes, 'ATTRNAME')) this.attrs.set(word(c), word(c, 1));
    for (const c of all(this.codes, 'TEXTCODE')) {
      const f = one(c, 'FONT'), height = num(c, 3), face = word(f);
      // (a letter's box is 24 high; the program's own letters are lines, others the system's)
      this.styles.set(word(c), { height, pen: num(c, 2), width: num(c, 4) || height, ...(face && !/^CADSTAR$/i.test(face) ? { font: { face, height, bold: num(f, 1, 400) >= 600, italic: has(f, 'ITALIC') } } : {}) });
    }
    for (const d of all(one(root, 'LIBRARY'), 'SYMDEF')) this.defs.set(word(d), d);
    for (const p of all(one(root, 'PARTS'), 'PART')) this.parts.set(word(p), this.partOf(p));
  }
  angle(x: CsNode | undefined): number { return num(one(x, 'ORIENT')) * this.deg; }
  skip(what: string): void { this.skipped.set(what, (this.skipped.get(what) ?? 0) + 1); }
  /** Words with their fields' values in them, and bars over letters as ~ has them. */
  words(s: string): string { const t = s.replace(/\r\n?/g, '\n').replace(FIELD, (_, _name: string | undefined, v: string) => v); return this.bars ? this.barred(t) : t; }
  barred(s: string): string { return this.bars ? s.replace(/'/g, '~') : s; }
  /** The texts of a node that has a place: more than one where its lines go down from the first. */
  texts(x: CsNode, text: string, style: string): PcText[] {
    const al = ALIGN[word(one(x, 'ALIGN'))], flip = has(x, 'MIRROR'), turn = this.angle(x) * (flip ? -1 : 1), t: PcText = { at: ptOf(x), text: this.words(text).replace(/\n+$/, ''), turn, flip, just: al ?? 0, style, shown: true };
    const l = t.text.split('\n');
    if (al !== undefined || l.length < 2) return [t];
    // Not aligned: its point is at the left of the first line's foot
    const a = (this.angle(x) * Math.PI) / 180, step = (this.styles.get(style)?.height ?? 0) * (1 + this.gap);
    return l.map((s, i) => ({ ...t, text: s, at: { x: Math.round(t.at.x + Math.sin(a) * step * i), y: Math.round(t.at.y - Math.cos(a) * step * i) } })).filter((q) => q.text.trim());
  }
  /** A part's kind. */
  private partOf(p: CsNode): PcComp {
    const d = one(p, 'PARTDEFINITION'), gates = all(d, 'GATEDEFINITION'), at = new Map(gates.map((g, i) => [word(g), i + 1])), attrs = [...all(p, 'ATTR'), ...all(d, 'ATTR')].map((a) => ({ name: this.attrs.get(word(a)) ?? word(a), text: word(a, 1) })), of = (n: string): string => attrs.find((a) => a.name === n)?.text ?? '', alt = of('(PartDefinitionAlternateName)');
    return {
      name: word(p, 1) || word(d), prefix: of('(PartDefinitionNameStem)').trim(), kind: 'normal', parts: Math.max(1, gates.length),
      pins: all(d, 'PARTDEFINITIONPIN').map((q) => { const t = one(q, 'PINTERM'), signal = word(one(q, 'PINSIGNAL')); return { des: word(one(q, 'PINNAME')) || word(one(q, 'PINIDENTIFIER')) || word(q), name: t ? this.barred(word(one(q, 'PINLABEL'))) : signal, part: t ? at.get(word(t)) ?? 1 : 0, sym: num(t, 1), type: TYPES[word(one(q, 'PINTYPE'))] ?? (t ? 1 : 10) }; }),
      symbols: gates.map((g, i) => ({ part: i + 1, name: nameOf(word(g, 1), word(g, 2)) })), pattern: nameOf(of('(PartDefinitionReferenceName)'), alt), pads: [],
      attrs: [...(of('(PartDescription)') ? [{ name: 'Description', text: of('(PartDescription)') }] : []), ...attrs.filter((a) => !a.name.startsWith('('))].map((a) => ({ ...a, at: { x: 0, y: 0 }, turn: 0, flip: false, just: 0, style: '', shown: false })),
    };
  }
  /** An outline's corners, its arcs in steps, or in pieces: lines and arcs. */
  path(s: CsNode): { a: Pt; b: Pt; arc?: { at: Pt; r: number; start: number; sweep: number } }[] {
    const out: { a: Pt; b: Pt; arc?: { at: Pt; r: number; start: number; sweep: number } }[] = [];
    let last: Pt | undefined;
    for (const k of s.kids) {
      if (k.name === 'PT') { const p = ptOf(k); if (last && (p.x !== last.x || p.y !== last.y)) out.push({ a: last, b: p }); last = p; continue; }
      const m = /^(A?CW)(ARC|SEMI)$/.exec(k.name);
      if (!m || !last) continue;
      const pts = all(k, 'PT').map(ptOf), end = pts.at(-1)!, c = m[2] === 'ARC' ? pts[0]! : { x: (last.x + end.x) / 2, y: (last.y + end.y) / 2 };
      if (!end || (m[2] === 'ARC' && pts.length < 2)) continue;
      out.push({ a: last, b: end, arc: arcOf(last, end, c, m[1] === 'ACW') });
      last = end;
    }
    // (a line that goes nowhere is a dot)
    if (!out.length && last && all(s, 'PT').length > 1) out.push({ a: last, b: last });
    return out;
  }
  ring(s: CsNode): Pt[] { return ringOf(this.path(s)); }
  /** A figure as it is drawn: its lines, or what it fills. */
  shape(s: CsNode, width: number, dash = 0): PcShape[] {
    const line = (x: CsNode): PcShape[] => round(this.path(x)).map((p): PcShape => (p.arc ? { kind: 'arc', ...p.arc, width } : { kind: 'line', a: p.a, b: p.b, width, dash })), holes = all(s, 'CUTOUT');
    if (s.name === 'OPENSHAPE' || s.name === 'OUTLINE') return [...line(s), ...holes.flatMap(line)];
    const r = this.ring(s), h = holes.map((x) => this.ring(x)).filter((x) => x.length > 2);
    if (s.name === 'HATCHED') return [...line(s), ...holes.flatMap(line), ...this.hatch(this.hatches.get(word(s)), [r, ...h])];
    return r.length > 2 ? [{ kind: 'poly', pts: r, ...(h.length ? { holes: h } : {}) }] : [];
  }
  /** The lines a hatched shape is filled with. */
  private hatch(code: CsNode | undefined, rings: Pt[][]): PcShape[] {
    const out: PcShape[] = [];
    for (const q of all(code, 'HATCH')) {
      const step = num(q), width = num(q, 1), a = (this.angle(q) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), to = (p: Pt): Pt => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s }), from = (p: Pt): Pt => ({ x: Math.round(p.x * c - p.y * s), y: Math.round(p.x * s + p.y * c) }), r = rings.map((l) => l.map(to)), ys = r.flatMap((l) => l.map((p) => p.y));
      if (step <= 0 || !ys.length) continue;
      const lo = Math.min(...ys), hi = Math.max(...ys);
      if ((hi - lo) / step > 2000) continue;
      for (let y = Math.ceil(lo / step) * step; y < hi; y += step) {
        const xs = r.flatMap((l) => l.flatMap((p, i) => { const e = l[(i + 1) % l.length]!; return p.y > y !== e.y > y ? [p.x + ((e.x - p.x) * (y - p.y)) / (e.y - p.y)] : []; })).sort((m, n) => m - n);
        for (let i = 0; i + 1 < xs.length; i += 2) out.push({ kind: 'line', a: from({ x: xs[i]!, y }), b: from({ x: xs[i + 1]!, y }), width, dash: 0 });
      }
    }
    return out;
  }
}
/** Two halves of a circle are one. */
function round(l: ReturnType<Archive['path']>): ReturnType<Archive['path']> {
  const [p, q] = l;
  return l.length === 2 && p!.arc && q!.arc && p!.arc.at.x === q!.arc.at.x && p!.arc.at.y === q!.arc.at.y && Math.abs(p!.arc.sweep + q!.arc.sweep - 360) < 0.01 && p!.a.x === q!.b.x && p!.a.y === q!.b.y ? [{ ...p!, b: p!.a, arc: { ...p!.arc, sweep: 360 } }] : l;
}
/** A symbol's or a footprint's name: what it is called, and which of its kinds. */
export const nameOf = (name: string, alternate: string): string => (alternate.trim() ? `${name.trim()} (${alternate.trim()})` : name.trim());
/** Pins' types, as model.ts counts them. */
const TYPES: Record<string, number> = { UNCOMMITTED: 1, INPUT: 2, OUTPUT_OR: 5, OUTPUT_NOT_OR: 3, OUTPUT_NOT_NORM_OR: 3, POWER: 10, GROUND: 10, TRISTATE_BIDIR: 4, TRISTATE_INPUT: 2, TRISTATE_DRIVER: 9 };

export function arcOf(a: Pt, b: Pt, c: Pt, acw: boolean): { at: Pt; r: number; start: number; sweep: number } {
  const ang = (p: Pt): number => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI, [s, e] = acw ? [ang(a), ang(b)] : [ang(b), ang(a)], w = (((e - s) % 360) + 360) % 360;
  return { at: c, r: Math.hypot(a.x - c.x, a.y - c.y), start: s, sweep: w < 1e-6 ? 360 : w };
}
export function ringOf(path: { a: Pt; b: Pt; arc?: { at: Pt; r: number; start: number; sweep: number } }[]): Pt[] {
  const out: Pt[] = [];
  for (const { a, b, arc } of path) {
    out.push(a);
    if (!arc) continue;
    const n = Math.max(2, Math.ceil(arc.sweep / 7.5)), first = arc.start + arc.sweep, up = Math.hypot(arc.at.x + arc.r * Math.cos((arc.start * Math.PI) / 180) - a.x, arc.at.y + arc.r * Math.sin((arc.start * Math.PI) / 180) - a.y) <= Math.hypot(arc.at.x + arc.r * Math.cos((first * Math.PI) / 180) - a.x, arc.at.y + arc.r * Math.sin((first * Math.PI) / 180) - a.y);
    for (let i = 1; i < n; i++) { const d = ((up ? arc.start + (arc.sweep * i) / n : first - (arc.sweep * i) / n) * Math.PI) / 180; out.push({ x: Math.round(arc.at.x + arc.r * Math.cos(d)), y: Math.round(arc.at.y + arc.r * Math.sin(d)) }); }
    if (path.at(-1)!.b === b) out.push(b);
  }
  const p = path.at(-1), f = out[0];
  if (p && !p.arc) out.push(p.b);
  if (f && out.length > 1 && f.x === out.at(-1)!.x && f.y === out.at(-1)!.y) out.pop();
  return out;
}

/** Where a symbol, a part or a drawing lies: made larger, turned over from left to right, turned, and put in its place. */
export interface Lie { from: Pt; at: Pt; turn: number; flip: boolean; scale: number }
export const lieOf = (a: Archive, x: CsNode, def: CsNode | undefined): Lie => { const s = one(x, 'SCALE'); return { from: ptOf(def), at: ptOf(x), turn: a.angle(x), flip: has(x, 'MIRROR'), scale: num(s, 0, 1) / (num(s, 1, 1) || 1) }; };
export function laid(l: Lie, p: Pt): Pt {
  const x = (l.flip ? l.from.x - p.x : p.x - l.from.x) * l.scale, y = (p.y - l.from.y) * l.scale, k = l.turn / 90, a = (l.turn * Math.PI) / 180, [c, s] = Number.isInteger(k) ? [[1, 0, -1, 0][((k % 4) + 4) % 4]!, [0, 1, 0, -1][((k % 4) + 4) % 4]!] : [Math.cos(a), Math.sin(a)];
  return { x: Math.round(l.at.x + x * c - y * s), y: Math.round(l.at.y + x * s + y * c) };
}
/** A text's own turn (before it is turned over) with what it is in. */
export const laidText = <T extends PcText>(l: Lie, t: T): T => { const flip = t.flip !== l.flip; return { ...t, at: laid(l, t.at), turn: flip ? t.turn - l.turn : t.turn + l.turn, flip }; };
export function laidShape(l: Lie, s: PcShape): PcShape {
  switch (s.kind) {
    case 'line': return { ...s, a: laid(l, s.a), b: laid(l, s.b) };
    case 'poly': return { ...s, pts: s.pts.map((p) => laid(l, p)), ...(s.holes ? { holes: s.holes.map((h) => h.map((p) => laid(l, p))) } : {}) };
    case 'arc': return { ...s, at: laid(l, s.at), r: s.r * l.scale, start: (l.flip ? 180 - s.start - s.sweep : s.start) + l.turn };
    case 'ieee': return { ...s, at: laid(l, s.at) };
    default: return { ...s, text: laidText(l, s.text) };
  }
}
