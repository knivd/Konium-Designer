/**
 * LTspice's files, both plain text, a record a line: schematics (.asc) and symbols (.asy). Places in
 * units of a sixteenth of its grid, Y down. What each record holds is in docs/FORMATS.md.
 */
export interface Pt { x: number; y: number }
export type LtShape =
  | { kind: 'line'; a: Pt; b: Pt; style: number; wide: boolean }
  | { kind: 'rect' | 'circle'; a: Pt; b: Pt; style: number; wide: boolean }
  /** An arc of the ellipse in the box a, b, from the point `from` to `to`, anticlockwise as seen. */
  | { kind: 'arc'; a: Pt; b: Pt; from: Pt; to: Pt; style: number; wide: boolean }
  | { kind: 'text'; at: Pt; just: string; size: number; text: string }
  /** A run of lines, or (`fill`) a filled shape: in this program's own drawings only. */
  | { kind: 'poly'; pts: Pt[]; fill: boolean };
export interface LtWindow { at: Pt; just: string; size: number }
export interface LtPin { at: Pt; just: string; offset: number; name: string; order: number }
export interface LtSymbol { name: string; type: string; shapes: LtShape[]; pins: LtPin[]; windows: Map<number, LtWindow>; attrs: Map<string, string> }
export interface LtInstance { name: string; at: Pt; orient: string; windows: Map<number, LtWindow>; attrs: Map<string, string> }
export interface LtFlag { at: Pt; name: string; /** A port's direction, where it is one. */ io?: 'In' | 'Out' | 'BiDir' }
export interface LtSheet {
  version: string; size: Pt;
  wires: [Pt, Pt][]; flags: LtFlag[]; symbols: LtInstance[]; taps: [Pt, Pt][]; data: { at: Pt; text: string }[]; shapes: LtShape[];
  /** `!` a directive, `;` words. */
  texts: { at: Pt; just: string; size: number; directive: boolean; text: string }[];
  /** Records of a kind not known, by their first word. */
  unknown: Map<string, number>;
}
export class LtspiceError extends Error {}

/** Its text: UTF-16 with or without a mark (LTspice XVII), UTF-8 (24 on), or the Windows page (IV). */
export function ltText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b.length > 3 && b[1] === 0 && b[3] === 0) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
/** A schematic or a symbol begins with its version, then says which it is (Eagle's and others' .asc files do not). */
export const isLtspiceSheet = (head: string): boolean => /^\ufeff?\s*VERSION\s+4(\.\d+)?\s*[\r\n]+\s*SHEET\s+\d/i.test(head);
export const isLtspiceSymbol = (head: string): boolean => /^\ufeff?\s*VERSION\s+4(\.\d+)?\s*[\r\n]+\s*SYMBOLTYPE\s/i.test(head);

const num = (s: string | undefined): number => { const n = Number(s); return Number.isFinite(n) ? n : 0; };
const pt = (w: string[], i: number): Pt => ({ x: num(w[i]), y: num(w[i + 1]) });
/** The words after the first `n` of a line, as written. */
const after = (line: string, n: number): string => { let s = line.trimStart(); for (let i = 0; i < n; i++) s = s.replace(/^\S+\s?/, ''); return s; };
const clean = (s: string): string => (s.trim() === '""' ? '' : s.trim());

function shapeOf(w: string[]): LtShape | null {
  const wide = /^wide$/i.test(w[1] ?? ''), a = pt(w, 2), b = pt(w, 4);
  switch (w[0]!.toUpperCase()) {
    case 'LINE': return { kind: 'line', a, b, style: num(w[6]), wide };
    case 'RECTANGLE': return { kind: 'rect', a, b, style: num(w[6]), wide };
    case 'CIRCLE': return { kind: 'circle', a, b, style: num(w[6]), wide };
    case 'ARC': return { kind: 'arc', a, b, from: pt(w, 6), to: pt(w, 8), style: num(w[10]), wide };
    default: return null;
  }
}
const windowOf = (w: string[]): LtWindow => ({ at: pt(w, 2), just: w[4] ?? 'Left', size: num(w[5]) });

export function readAsc(text: string): LtSheet {
  if (!isLtspiceSheet(text.slice(0, 400))) throw new LtspiceError('not an LTspice schematic');
  const out: LtSheet = { version: '4', size: { x: 880, y: 680 }, wires: [], flags: [], symbols: [], taps: [], data: [], shapes: [], texts: [], unknown: new Map() };
  let last: LtInstance | null = null;
  const ports: { at: Pt; io: LtFlag['io'] }[] = [];
  for (const raw of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    const w = raw.trim().split(/\s+/), key = (w[0] ?? '').toUpperCase();
    if (!key) continue;
    if (key === 'SYMBOL') {
      // (its name may have blanks in it: the place and the turn are the last three words)
      const n = w.length;
      last = { name: w.slice(1, n - 3).join(' ').replace(/[\\/]+/g, '/'), at: pt(w, n - 3), orient: (w[n - 1] ?? 'R0').toUpperCase(), windows: new Map(), attrs: new Map() };
      out.symbols.push(last);
      continue;
    }
    if (key === 'WINDOW') { last?.windows.set(num(w[1]), windowOf(w)); continue; }
    if (key === 'SYMATTR') { last?.attrs.set((w[1] ?? '').toLowerCase(), clean(after(raw, 2))); continue; }
    switch (key) {
      case 'VERSION': out.version = w[1] ?? '4'; break;
      case 'SHEET': out.size = pt(w, 2); break;
      case 'WIRE': out.wires.push([pt(w, 1), pt(w, 3)]); break;
      case 'FLAG': out.flags.push({ at: pt(w, 1), name: after(raw, 3).trim() }); break;
      case 'IOPIN': ports.push({ at: pt(w, 1), io: /^I/i.test(w[3] ?? '') ? 'In' : /^O/i.test(w[3] ?? '') ? 'Out' : 'BiDir' }); break;
      case 'BUSTAP': out.taps.push([pt(w, 1), pt(w, 3)]); break;
      case 'DATAFLAG': out.data.push({ at: pt(w, 1), text: clean(after(raw, 3)) }); break;
      case 'TEXT': {
        const t = after(raw, 5), mark = t[0];
        out.texts.push({ at: pt(w, 1), just: w[3] ?? 'Left', size: num(w[4]), directive: mark === '!', text: (mark === '!' || mark === ';' ? t.slice(1) : t).replace(/\\n/g, '\n').trimEnd() });
        break;
      }
      default: { const s = shapeOf(w); if (s) out.shapes.push(s.kind === 'arc' ? { ...s, from: s.to, to: s.from } : s); else out.unknown.set(key, (out.unknown.get(key) ?? 0) + 1); }
    }
  }
  for (const p of ports) { const f = out.flags.find((x) => x.at.x === p.at.x && x.at.y === p.at.y); if (f) f.io = p.io; }
  return out;
}

export function readAsy(text: string, name: string): LtSymbol {
  if (!isLtspiceSymbol(text.slice(0, 400))) throw new LtspiceError(`${name}: not an LTspice symbol`);
  const out: LtSymbol = { name, type: 'CELL', shapes: [], pins: [], windows: new Map(), attrs: new Map() };
  for (const raw of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    const w = raw.trim().split(/\s+/);
    switch ((w[0] ?? '').toUpperCase()) {
      case 'SYMBOLTYPE': out.type = (w[1] ?? 'CELL').toUpperCase(); break;
      case 'WINDOW': out.windows.set(num(w[1]), windowOf(w)); break;
      case 'SYMATTR': out.attrs.set((w[1] ?? '').toLowerCase(), clean(after(raw, 2))); break;
      case 'PIN': out.pins.push({ at: pt(w, 1), just: w[3] ?? 'NONE', offset: num(w[4]), name: '', order: 0 }); break;
      case 'PINATTR': { const p = out.pins.at(-1); if (p && /^pinname$/i.test(w[1] ?? '')) p.name = clean(after(raw, 2)); else if (p && /^spiceorder$/i.test(w[1] ?? '')) p.order = num(w[2]); break; }
      case 'TEXT': out.shapes.push({ kind: 'text', at: pt(w, 1), just: w[3] ?? 'Left', size: num(w[4]), text: clean(after(raw, 5)).replace(/\\n/g, '\n') }); break;
      default: { const s = w[0] ? shapeOf(w) : null; if (s) out.shapes.push(s); }
    }
  }
  // (a pin without its place in the netlist takes the next one free)
  const taken = new Set(out.pins.map((p) => p.order).filter(Boolean));
  for (const p of out.pins) if (!p.order) { let k = 1; while (taken.has(k)) k++; p.order = k; taken.add(k); }
  return out;
}

/** A symbol's own place on the sheet, by its turn: R90 a quarter clockwise as seen; M90 turned over left to right, then a quarter anticlockwise. */
export function turned(o: string, p: Pt): Pt {
  const q = Math.round(Number(/\d+/.exec(o)?.[0] ?? 0) / 90) & 3;
  if (/^M/i.test(o)) return q === 1 ? { x: p.y, y: p.x } : q === 2 ? { x: p.x, y: -p.y } : q === 3 ? { x: -p.y, y: -p.x } : { x: -p.x, y: p.y };
  return q === 1 ? { x: -p.y, y: p.x } : q === 2 ? { x: -p.x, y: -p.y } : q === 3 ? { x: p.y, y: -p.x } : { ...p };
}
export const placed = (i: LtInstance, p: Pt): Pt => { const t = turned(i.orient, p); return { x: i.at.x + t.x, y: i.at.y + t.y }; };
