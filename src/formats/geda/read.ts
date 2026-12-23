/**
 * The schematics (.sch) and symbols (.sym) of gEDA and Lepton EDA: one plain-text format, a line an object,
 * thousandths of an inch, Y up. What each line holds is in docs/FORMATS.md.
 */
import type { Pt } from '../schWires';

export interface GLook { width: number; /** 0 a line, 1 dots, 2 dashes, 3 and 4 both. */ dash: number; /** 0 none, 1 solid, 2 to 4 hatched. */ fill: number }
export interface GText { kind: 'text'; at: Pt; size: number; visible: boolean; /** Of an attribute: 0 name and value, 1 the value, 2 the name. */ show: number; angle: number; /** 0 lower left, 1 middle left, 2 upper left, 3 lower middle … */ align: number; text: string }
export interface GPin { kind: 'pin'; /** Where it joins, and its other end. */ at: Pt; inner: Pt; bus: boolean; attrs: GText[]; /** Which end joins is not said (before 2002). */ old: boolean }
export type GDrawing =
  | ({ kind: 'line'; a: Pt; b: Pt } & GLook) | ({ kind: 'box'; at: Pt; w: number; h: number } & GLook) | ({ kind: 'circle'; at: Pt; r: number } & GLook)
  | ({ kind: 'arc'; at: Pt; r: number; start: number; sweep: number } & GLook) | ({ kind: 'path'; path: string } & GLook)
  | { kind: 'picture'; at: Pt; w: number; h: number; angle: number; mirror: boolean; name: string; data: string };
export interface GNet { kind: 'net'; a: Pt; b: Pt; attrs: GText[] }
export interface GBus { kind: 'bus'; a: Pt; b: Pt; attrs: GText[] }
export interface GPart { kind: 'part'; at: Pt; angle: number; mirror: boolean; symbol: string; attrs: GText[]; /** The symbol, where the schematic has it in itself. */ own?: GObject[] }
export type GObject = GText | GPin | GDrawing | GNet | GBus | GPart;
export class GedaError extends Error {}

export const isGeda = (head: string): boolean => /^v \d{8}( \d+)?[ \t]*\r?\n/.test(head);

/** An attribute's name and value; null: words. */
export function attrOf(t: GText): { name: string; value: string } | null {
  const m = /^([^\s=][^=\n]*?)=(\S[\s\S]*)$/.exec(t.text);
  return m ? { name: m[1]!, value: m[2]! } : null;
}
/** \_ turns a bar over the letters on and off. */
export const barredText = (s: string): string => s.split('\\_').map((t, i) => (i % 2 ? [...t].map((c) => `${c}\\`).join('') : t)).join('').replace(/\\\\/g, '\\');

export function readGeda(text: string): { version: number; objects: GObject[] } {
  if (!isGeda(text)) throw new GedaError('not a schematic or a symbol of gEDA');
  const lines = text.split(/\r?\n/), version = Number(lines[0]!.split(' ')[1]);
  let i = 1;
  const list = (closing: string | null): GObject[] => {
    const out: GObject[] = [];
    while (i < lines.length) {
      const line = lines[i++]!, w = line.trim().split(/\s+/), n = (k: number, d = 0): number => { const v = Number(w[k]); return w[k] !== undefined && Number.isFinite(v) ? v : d; }, p = (k: number): Pt => ({ x: n(k), y: n(k + 1) });
      if (closing && line.startsWith(closing)) return out;
      const look = (k: number, fill = 0): GLook => ({ width: n(k), dash: n(k + 2), fill: fill ? n(fill) : 0 });
      switch (line[0]) {
        case 'v': break;
        case 'C': out.push({ kind: 'part', at: p(1), angle: n(4), mirror: n(5) === 1, symbol: line.trim().replace(/^C(\s+\S+){5}\s+/, ''), attrs: [] }); break;
        case 'N': out.push({ kind: 'net', a: p(1), b: p(3), attrs: [] }); break;
        case 'U': out.push({ kind: 'bus', a: p(1), b: p(3), attrs: [] }); break;
        case 'P': { const a = p(1), b = p(3), second = n(7) === 1; out.push({ kind: 'pin', at: second ? b : a, inner: second ? a : b, bus: n(6) === 1, attrs: [], old: w.length < 8 }); break; }
        case 'L': out.push({ kind: 'line', a: p(1), b: p(3), ...look(6) }); break;
        case 'B': out.push({ kind: 'box', at: p(1), w: n(3), h: n(4), ...look(6, 11) }); break;
        case 'V': out.push({ kind: 'circle', at: p(1), r: n(3), ...look(5, 10) }); break;
        case 'A': out.push({ kind: 'arc', at: p(1), r: n(3), start: n(4), sweep: n(5), ...look(7) }); break;
        case 'H': { const count = n(w.length - 1), path = lines.slice(i, i + count).join(' '); i += count; out.push({ kind: 'path', path, ...look(2, 7) }); break; }
        case 'G': {
          const name = (lines[i++] ?? '').trim();
          let data = '';
          if (n(7) === 1) { while (i < lines.length && lines[i]!.trim() !== '.') data += lines[i++]!.trim(); i++; }
          out.push({ kind: 'picture', at: p(1), w: n(3), h: n(4), angle: n(5), mirror: n(6) === 1, name, data });
          break;
        }
        case 'T': {
          // (before 2000 a text was one line and did not say so; before that it had no place in it for its corner)
          const count = Math.max(1, n(9, 1)), t = lines.slice(i, i + count).join('\n').replace(/[ \t]+$/, '');
          i += count;
          out.push({ kind: 'text', at: p(1), size: n(4, 10), visible: n(5, 1) === 1, show: n(6), angle: n(7), align: n(8), text: t });
          break;
        }
        // Attributes of what is before them; a symbol kept in the schematic
        case '{': { const mine = list('}').filter((o): o is GText => o.kind === 'text'), to = out.at(-1); if (to && 'attrs' in to) to.attrs.push(...mine); break; }
        case '[': { const own = list(']'), to = out.at(-1); if (to?.kind === 'part') to.own = own; break; }
        default: break;
      }
    }
    return out;
  };
  const objects = list(null);
  // A symbol kept in the schematic is there as it stands on the sheet: put back to how a symbol's file has it
  for (const o of objects) if (o.kind === 'part' && o.own) o.own = o.own.map((x) => lifted(x, o));
  return { version, objects };
}

/** What a part's place, turn and side did to an object, undone. */
function lifted(o: GObject, part: GPart): GObject {
  const P = (p: Pt): Pt => { const r = turned({ x: p.x - part.at.x, y: p.y - part.at.y }, -part.angle, false); return { x: part.mirror ? -r.x : r.x, y: r.y }; };
  const text = (t: GText): GText => {
    const angle = (((t.angle - part.angle) % 360) + 360) % 360, along = Math.floor(t.align / 3), above = t.align % 3;
    return { ...t, at: P(t.at), angle, align: !part.mirror ? t.align : angle % 180 ? along * 3 + (2 - above) : (2 - along) * 3 + above };
  };
  switch (o.kind) {
    case 'text': return text(o);
    case 'line': case 'net': case 'bus': return { ...o, a: P(o.a), b: P(o.b), ...('attrs' in o ? { attrs: o.attrs.map(text) } : {}) } as GObject;
    case 'pin': return { ...o, at: P(o.at), inner: P(o.inner), attrs: o.attrs.map(text) };
    case 'box': case 'picture': { const a = P(o.at), b = P({ x: o.at.x + o.w, y: o.at.y + o.h }); return { ...o, at: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; }
    case 'circle': return { ...o, at: P(o.at) };
    case 'arc': { const s = o.start - part.angle; return { ...o, at: P(o.at), start: part.mirror ? 180 - s - o.sweep : s }; }
    case 'path': return { ...o, path: absolute(o.path).replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => { const p = P({ x: Number(x), y: Number(y) }); return `${p.x},${p.y}`; }) };
    default: return o;
  }
}
/** A path with every point counted from the origin. */
function absolute(path: string): string {
  let at: Pt = { x: 0, y: 0 };
  return [...path.matchAll(/([MmLlCcZz])([^MmLlCcZz]*)/g)].map((m) => {
    const c = m[1]!, rel = c === c.toLowerCase(), n = [...m[2]!.matchAll(/-?\d+(?:\.\d+)?/g)].map((v) => Number(v[0])), step = /c/i.test(c) ? 6 : 2, out: string[] = [];
    if (/z/i.test(c)) return 'z';
    for (let i = 0; i + step <= n.length; i += step) { const pts = Array.from({ length: step / 2 }, (_, k): Pt => ({ x: n[i + 2 * k]! + (rel ? at.x : 0), y: n[i + 2 * k + 1]! + (rel ? at.y : 0) })); at = pts.at(-1)!; out.push(...pts.map((p) => `${p.x},${p.y}`)); }
    return `${c.toUpperCase()} ${out.join(' ')}`;
  }).join(' ');
}

/** Turned over left to right first, then turned anticlockwise by quarters. */
export function turned(p: Pt, angle: number, mirror: boolean): Pt {
  const x = mirror ? -p.x : p.x, y = p.y;
  switch (((Math.round(angle / 90) % 4) + 4) % 4) { case 1: return { x: -y, y: x }; case 2: return { x: -x, y: -y }; case 3: return { x: y, y: -x }; default: return { x, y }; }
}
