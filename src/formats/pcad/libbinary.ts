/**
 * P-CAD's binary libraries (.lib, "TangoPRO Library V2.0"): a tree of pages of 1,024 bytes, each a heading of 24
 * and up to 4,000 bytes packed as a design's blocks are. Its leaves hold pieces of 250 bytes at most, by a key:
 * what kind (1 a pattern, 4 a symbol, 7 a component; the next two of each its names by number and its numbers by
 * name), which piece of which block, the object's number. An object's blocks hold records as a design's do.
 */
import { foot, kindIn, NOWHERE, Rec, stylesOwn, symbolIn, Walk } from './binary';
import { newBoard, type PbBoard } from './board';
import { explode } from './explode';
import type { PcAttr, PcComp, PcSymbolDef, PcText, PcTextStyle, PcTool } from './model';
import { pageOf } from './model';
import { onBoard } from './pcbbinary';

const PAGE = 1024, NAME = 'TangoPRO Library';
export const isPcadLibrary = (head: string): boolean => head.slice(0, 200).includes(NAME);
export interface PcLibrary { tool?: PcTool; program: string; styles: Map<string, PcTextStyle>; symbols: Map<string, PcSymbolDef & { attrs: PcAttr[] }>; comps: Map<string, PcComp>; /** Its patterns, each a part laid down once with nothing done to it. */ patterns: PbBoard; skipped: Map<string, number> }

/** The library's objects: kind, name and records, in the order of their numbers. */
export function libraryObjects(d: Uint8Array): { kind: number; name: string; blocks: Uint8Array[] }[] {
  const v = new DataView(d.buffer, d.byteOffset, d.length), count = Math.floor(d.length / PAGE) - 1;
  if (count < 1 || !isPcadLibrary(new TextDecoder('windows-1252').decode(d.subarray(0, 200)))) throw new Error('not a P-CAD library');
  const at = (k: number): number => { if (!(k >= 0 && k < count)) throw new Error('its pages are not where they should be'); return (k + 1) * PAGE; }, ascii = new TextDecoder('windows-1252');
  // Down the tree by its first children, then along its leaves
  let page = v.getInt32(12, true);
  for (let deep = 0; v.getUint16(at(page) + 16, true) > 0; deep++) { if (deep > 20) throw new Error('its pages are not where they should be'); page = v.getInt32(at(page), true); }
  const pieces = new Map<string, { kind: number; id: string; l: [block: number, piece: number, data: Uint8Array][] }>(), names = new Map<string, Uint8Array>();
  for (let seen = 0; page >= 0; page = v.getInt32(at(page) + 4, true)) {
    if (seen++ > count) throw new Error('its pages go round in a circle');
    const p = at(page), n = v.getUint16(p + 18, true);
    if (!n) continue;
    const b = explode(d, p + 24, p + PAGE);
    for (let i = 0, q = 0; i < n && q < b.length; i++) {
      const size = b[q]!, e = b.subarray(q + 1, q + 1 + size);
      q += 1 + size;
      if (e.length < 14) continue;
      const kind = e[0]!, id = ascii.decode(e.subarray(6, 14)), k = `${kind} ${id}`;
      if (kind === 1 || kind === 4 || kind === 7) { const o = pieces.get(k) ?? { kind, id, l: [] }; o.l.push([e[2]! | (e[3]! << 8), e[1]! & 127, e.subarray(14)]); pieces.set(k, o); } else if (kind === 2 || kind === 5 || kind === 8) names.set(`${kind - 1} ${id}`, e.subarray(14));
    }
  }
  const page1 = [...names.values()].some((n) => pageOf(n) === 'windows-1251') ? 'windows-1251' : 'windows-1252', td = new TextDecoder(page1);
  return [...pieces].map(([k, o]) => {
    const by = new Map<number, Uint8Array[]>(), nm = names.get(k);
    for (const [block, , x] of o.l.sort((a, b) => a[0] - b[0] || a[1] - b[1])) by.set(block, [...(by.get(block) ?? []), x]);
    return { kind: o.kind, name: nm ? td.decode(nm.subarray(0, Math.max(0, nm.indexOf(0) < 0 ? nm.length : nm.indexOf(0)))) : o.id.replace(/[\0 ]/g, ''), blocks: [...by.values()].map(joined) };
  });
}
const joined = (l: Uint8Array[]): Uint8Array => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let q = 0; for (const x of l) { o.set(x, q); q += x.length; } return o; };
function recordsOf(blocks: Uint8Array[]): Rec[] {
  const l: Rec[] = [], td = new TextDecoder(blocks.some((b) => pageOf(b) === 'windows-1251') ? 'windows-1251' : 'windows-1252');
  for (const d of blocks) for (let p = 0; p + 3 <= d.length;) { const op = d[p]!, n = d[p + 1]! | (d[p + 2]! << 8); if (op === 0xff) break; if (p + 3 + n > d.length) throw new Error('a record runs past its end'); l.push(new Rec(op, d.subarray(p + 3, p + 3 + n), td)); p += 3 + n; }
  return l;
}

export function readPcadLibrary(bytes: Uint8Array): PcLibrary {
  const out: PcLibrary = { program: 'P-CAD library', styles: new Map(), symbols: new Map(), comps: new Map(), patterns: newBoard('P-CAD library'), skipped: new Map() }, skip = (what: string): void => { out.skipped.set(what, (out.skipped.get(what) ?? 0) + 1); };
  out.patterns.skipped = out.skipped;
  for (const { kind, name, blocks } of libraryObjects(bytes)) {
    let styles: string[] = [];
    const text = (r: Rec, w: Walk): PcText => { const t: PcText = { text: r.str(), turn: r.u16() / 10, just: r.u16(), style: styles[r.u16()] ?? '', flip: false, at: w.take(4)?.pt() ?? NOWHERE, shown: true }, f = foot(w); t.shown = f.shown; t.flip = f.flip; return t; };
    try {
      const w = new Walk(recordsOf(blocks));
      if (kind === 4) { const h = w.take(0x1c); if (h) { const q = symbolIn(h, w, text, () => '', skip, (l) => { styles = stylesOwn(l, out.styles); }); /* (its pins' own numbers are for a symbol alone: a component has its own) */ out.symbols.set(name, { shapes: q.own.shapes, pins: q.own.pins.map((p) => ({ ...p, number: '', name: '', own: p.number, ownName: p.name })), attrs: q.attrs.map(plain) }); } }
      else if (kind === 7) { const h = w.take(0x0c); if (h) out.comps.set(name, kindIn(h, w, name, text, -1).comp); }
      else { const n = out.patterns.parts.length; onBoard(w, out.patterns, { styles: [], padNames: [], viaNames: [], kinds: new Map(), netOf: () => '', pinsOf: new Map() }); const p = out.patterns.parts[n]; if (p) { p.pattern = name; p.attrs = p.attrs.map((a) => ({ ...plain(a), layer: a.layer })); } }
    } catch (e) { skip(`${kind === 4 ? 'symbol' : kind === 7 ? 'component' : 'pattern'} ${name}: ${(e as Error).message}`); }
  }
  return out;
}
/** In a library a name stands for itself: {RefDes}. */
const plain = (a: PcAttr): PcAttr => (/^\{.*\}$/.test(a.text.trim()) ? { ...a, text: '' } : a);
