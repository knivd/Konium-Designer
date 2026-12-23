/**
 * The parts of samples.ts and boards.ts as P-CAD's libraries, this project's own: `libraryText` a .lia,
 * `libraryBinary` a .lib of pages (a root and its leaves).
 */
import { Bytes, implode } from './binary';
import { boardText, filterBoard, KINDS } from './boards';
import { asText, bytes1251, filter, type SText, type XY } from './samples';

const inner = (t: string): string[] => { const l = t.split('\r\n'), i = l.findIndex((x) => x.startsWith('(library')); return l.slice(i + 1, l.findIndex((x, k) => k > i && x === ')')); };
export function libraryText(): Uint8Array {
  // The symbols and components of the schematic, the patterns of the board
  const a = inner(asText(filter)), b = inner(boardText()), cut = b.findIndex((x) => x.startsWith('  (compDef'));
  return bytes1251(['ACCEL_ASCII "Filter.lia"', '(asciiHeader (asciiVersion 3 0) (program "P-CAD 2006 Library Executive" "19.02.958") (fileUnits mil))', '(library "Filter"', ...b.slice(0, cut).filter((x) => !x.includes('textStyleDef')), ...a, ')', ''].join('\r\n'));
}

const MIL = 2540, PAGE = 1024;
export function libraryBinary(): Uint8Array {
  const m = (v: number): number => Math.round(v * MIL), objects: { kind: number; name: string; data: number[] }[] = [];
  let recs: number[] = [], id = 1;
  const rec = (op: number, f?: (q: Bytes) => void): void => { const q = new Bytes(); f?.(q); recs.push(op, q.l.length & 255, q.l.length >> 8, ...q.l); }, end = (): void => rec(0);
  const pt = (q: XY): void => rec(4, (k) => k.i32(m(q[0]), m(q[1]))), foot = (layer: number, hidden = false): void => { rec(2, (q) => q.u16(0).u8(0, hidden ? 0 : 1, 0).i32(id++).u8(0, 0, 0).u16(layer)); rec(3, (q) => q.i32(0, 0, 0, 0)); };
  const words = (t: SText, layer: number, hidden = false): void => { rec(0x0e, (q) => q.str(t.words).u16((t.turn ?? 0) * 10, t.just ?? 0, 7).u8(1, 0)); pt(t.at); foot(layer, hidden); };
  const line = (a: XY, c: XY, layer: number): void => { rec(8, (q) => q.i32(m(10)).u8(0, 0)); pt(a); pt(c); foot(layer); }, arc = (a: XY[], layer: number): void => { rec(0x0a, (q) => q.i32(m(10))); rec(5, (q) => q.u16(0, 3)); a.forEach(pt); foot(layer); };
  const ring = (a: XY[]): void => { rec(5, (q) => q.u16(a.length + 5, a.length)); a.forEach(pt); }, attr = (name: string, at: XY, just: number, layer: number, shown: boolean): void => { rec(0x0f, (q) => q.str(name).u16(0, 0)); words({ at, words: `{${name}}`, just }, layer, !shown); };
  const style = (h: number): void => { rec(0x16, (q) => q.u8(0, 0)); rec(0x29, (q) => q.u16(3, 3).str('QUALITY').i32(m(h), m(10))); rec(0x1e, (q) => q.str('')); rec(0x1d, (q) => q.u16(7).str('(Default)')); };
  const done = (kind: number, name: string): void => { objects.push({ kind, name, data: [...recs, 0xff] }); recs = []; };

  for (const [name, y] of Object.entries(filter.symbols)) {
    rec(0x1c, (q) => q.str(name).u16(0, 0).str('0').u8(0).i32(1)); pt([0, 0]); foot(0); style(100); end();
    for (const p of y.pins) { rec(0x2c, (q) => q.u16(p.num).i32(m(p.length)).u16(0, p.dot ? 1 : 0, p.clock ? 1 : 0, 0, 0, p.turn * 10).u8(1, p.show ? 1 : 0).str(String(p.num))); pt(p.at); words({ at: p.at, words: String(p.num) }, 1); words({ at: p.at, words: '' }, 1, true); foot(1); }
    end();
    for (const l of y.lines) line(l[0], l[1], 1);
    for (const a of y.arcs ?? []) arc(a, 1);
    for (const a of y.polys ?? []) { rec(0x0b); ring(a); foot(1); }
    end(); rec(0x1f);
    for (const a of y.attrs) attr(a.name, a.at, a.just ?? 0, 1, a.shown);
    end(); end();
    done(4, name);
  }
  for (const c of filter.comps) {
    rec(0x0c, (q) => q.u8(1, 0x41, 1).str('own').u8(0, 0).u16(c.pins.length).str(c.prefix).u8(0, c.power ? 1 : 0, 0).str('').i32(c.parts));
    for (const y of c.symbols) { rec(0x81, (q) => q.u16(1)); rec(0x82, (q) => q.str(y)); }
    rec(0x1d, (q) => q.u16(1).str(c.name));
    for (const [des, nm, part, sym, type] of c.pins) rec(0x17, (q) => q.str(des).str(nm).u8(part, sym, 0, 0, 1, type));
    if (c.about) { rec(0x1f); rec(0x0f, (q) => q.str('Description').u16(0, 0)); words({ at: [0, 0], words: c.about }, 0, true); end(); }
    end();
    if (c.pattern) { rec(0x7f, (q) => q.u16(c.pins.length)); c.pins.forEach((_, i) => rec(0x80, (q) => q.u16(i))); rec(0x1d, (q) => q.u16(2).str(c.pattern)); }
    end();
    done(7, c.name);
  }
  for (const [name, y] of Object.entries(filterBoard.patterns)) {
    rec(0x97, (q) => q.str(name).u16(0, 0).str('Primary').u8(0).str('Primary').u8(0)); pt([0, 0]); foot(0);
    const used = [...new Set(y.pads.map((p) => p[1]))];
    for (const u of used) { const s = filterBoard.padStyles[u]!; rec(0x14, (q) => q.i32(m(s.hole), 0, 0).u8(1).i32(0).u16(1, 2).u8(1)); rec(0x1e, (q) => q.str('')); rec(0x1d, (q) => q.u16(50 + used.indexOf(u)).str(u)); for (const [l, kind, w, h] of s.shapes) rec(1, (q) => q.u16(KINDS.indexOf(kind)).i32(m(w), m(h)).u16(0, l).i32(0).u8(0)); end(); }
    end(); end(); style(60); end();
    rec(0x95, (q) => q.str('Primary')); pt([0, 0]);
    // (its pads have no names here: their numbers are)
    y.pads.forEach(([, u, at], i) => { rec(6, (q) => q.u16(i + 1, 50 + used.indexOf(u), 0, 0).str('')); pt(at); foot(0); });
    end(); rec(0x10); pt([0, 0]); foot(0, true); rec(0x2a); pt([5, 5]); foot(0, true);
    for (const l of y.lines) line(l[1], l[2], l[0]);
    for (const a of y.arcs ?? []) arc([a[1], a[2], a[3]], a[0]);
    if (name === 'C0603') { rec(0x13); rec(0x88, (q) => q.u16(0)); rec(0x86, (q) => q.i32(0, m(5), 4)); const k: XY[] = [[-8, -15], [8, -15], [8, 15], [-8, 15]]; ring(k); for (const c of k) { rec(0x87, (q) => q.i32(0, m(5)).u8(0)); pt(c); pt(c); pt(c); rec(5, (q) => q.u16(0x7fff, 0, 0x7fff, 0x7fff)); pt([0, 0]); pt([0, 0]); pt([0, 0]); } rec(0x0b); ring(k); foot(1); }
    end(); rec(0x1f);
    for (const a of y.words) attr(a.name, a.at, a.just, a.layer, a.shown);
    end(); end();
    done(1, name);
  }

  // Entries: what kind, which piece (the last marked), which block, the object's number, 236 bytes at most; then the names
  const entries: number[][] = [], num = (n: number): number[] => [...n.toString(16).padStart(7, ' ')].map((c) => c.charCodeAt(0)).concat(0);
  objects.forEach((o, i) => { for (let p = 0, k = 0; p < o.data.length; p += 236, k++) entries.push([o.kind, k | (p + 236 >= o.data.length ? 128 : 0), 1, 0, 0, 0, ...num(i + 1), ...o.data.slice(p, p + 236)]); });
  objects.forEach((o, i) => entries.push([o.kind + 1, 128, 0, 0, 0, 0, ...num(i + 1), ...bytes1251(o.name), 0]));
  // Leaves, as full as a page's 1,000 packed bytes let them be
  const leaves: number[][][] = [[]], pack = (l: number[][]): Uint8Array => implode(Uint8Array.from(l.flatMap((e) => [e.length, ...e])));
  for (const e of entries) { const l = leaves.at(-1)!; if (l.length && pack([...l, e]).length > PAGE - 24) leaves.push([e]); else l.push(e); }
  const pages = leaves.length + 1, out = new Uint8Array((pages + 1) * PAGE), v = new DataView(out.buffer);
  [100, 86, 1, 0, 65, 76, 73, 2, 68, pages, 65, entries.length, 84, pages, 49, -1].forEach((x, i) => v.setInt32(i * 4, x, true));
  out.set(new TextEncoder().encode('TangoPRO Library V2.0'), 0x5c);
  const page = (k: number, a: number, next: number, prev: number, level: number, n: number, z: Uint8Array): void => { const p = (k + 1) * PAGE; [a, next, prev, -1].forEach((x, i) => v.setInt32(p + i * 4, x, true)); [level, n].forEach((x, i) => v.setUint16(p + 16 + i * 2, x, true)); out.set(z, p + 24); };
  page(0, 1, -1, -1, 1, leaves.length - 1, pack(leaves.slice(1).map((l, i) => [...l[0]!.slice(0, 14), i + 2, 0, 0, 0])));
  leaves.forEach((l, i) => page(i + 1, 0, i + 1 < leaves.length ? i + 2 : -1, i || -1, 0, l.length, pack(l)));
  return out;
}
