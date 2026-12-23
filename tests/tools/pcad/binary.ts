/**
 * This project's own writer of what the samples hold as P-CAD's binary files: records in blocks, each block
 * packed as PKWARE's library has it. Only for the tests: what a record holds is as the reader found it.
 */
import { bytes1251, type SDesign, type SText, type XY } from './samples';

/* ── packing ── */
function codes(runs: number[]): { code: number; len: number }[] {
  const lens = runs.flatMap((r) => Array<number>((r >> 4) + 1).fill(r & 15)), out: { code: number; len: number }[] = lens.map((len) => ({ code: 0, len }));
  let c = 0;
  for (let l = 1; l < 16; l++) { lens.forEach((x, i) => { if (x === l) out[i]!.code = c++; }); c <<= 1; }
  return out;
}
const LENGTH = codes([2, 35, 36, 53, 38, 23]), DISTANCE = codes([2, 20, 53, 230, 247, 151, 248]);
const BASE = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264], MORE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];
export function implode(d: Uint8Array): Uint8Array {
  const out: number[] = [0, 4];
  let cur = 0, n = 0;
  const bit = (b: number): void => { cur |= b << n; if (++n === 8) { out.push(cur); cur = 0; n = 0; } }, bits = (v: number, k: number): void => { for (let i = 0; i < k; i++) bit((v >> i) & 1); };
  const code = ({ code: c, len }: { code: number; len: number }): void => { for (let i = len - 1; i >= 0; i--) bit(((c >> i) & 1) ^ 1); };
  const back = (len: number, dist: number): void => { const s = BASE.reduce((best, b, i) => (len >= b && len < b + (1 << MORE[i]!) ? i : best), 0), k = len === 2 ? 2 : 4; bit(1); code(LENGTH[s]!); bits(len - BASE[s]!, MORE[s]!); code(DISTANCE[(dist - 1) >> k]!); bits((dist - 1) & ((1 << k) - 1), k); };
  const at = new Map<number, number>();
  for (let i = 0; i < d.length;) {
    const h = i + 2 < d.length ? d[i]! | (d[i + 1]! << 8) | (d[i + 2]! << 16) : -1, was = at.get(h);
    if (h >= 0) at.set(h, i);
    let len = 0;
    if (was !== undefined && i - was <= 1024) while (len < 500 && i + len < d.length && d[was + len] === d[i + len]) len++;
    if (len >= 3) { back(len, i - was!); i += len; } else { bit(0); bits(d[i]!, 8); i++; }
  }
  bit(1); code(LENGTH[15]!); bits(255, 8);
  if (n) out.push(cur);
  return Uint8Array.from(out);
}

/* ── records ── */
const MIL = 2540;
export class Bytes {
  l: number[] = [];
  u8(...v: number[]): this { this.l.push(...v.map((x) => x & 255)); return this; }
  u16(...v: number[]): this { for (const x of v) this.u8(x, x >> 8); return this; }
  i32(...v: number[]): this { for (const x of v) this.u8(x, x >> 8, x >> 16, x >> 24); return this; }
  str(s: string): this { this.l.push(...bytes1251(s), 0); return this; }
}
/** Records into packed blocks, the first with the program's name: a record is never parted between two. */
export function packRecords(title: string, kind: string, recs: number[][], block: number): Uint8Array {
  const blocks: number[][] = [[...bytes1251(`;${title}`), 5, 0, ...bytes1251(kind), 0]], out: number[] = [];
  for (const r of recs) { if (blocks.at(-1)!.length + r.length + 3 > block) { blocks.at(-1)!.push(0xff, 0, 0); blocks.push([]); } blocks.at(-1)!.push(...r); }
  blocks.at(-1)!.push(0xff, 0, 0);
  for (const b of blocks) { const z = implode(Uint8Array.from(b)); out.push(0x49, 0x49, 2, 4, 0, 1, z.length & 255, z.length >> 8, ...z); }
  return Uint8Array.from(out);
}
/** `block`: how much one block holds: P-CAD's hold 32,767 bytes, a small one tries the joints. */
export function asBinary(d: SDesign, title = 'P-CAD 2004 Schematic V18.04.6156', block = 32_767): Uint8Array {
  const recs: number[][] = [], rec = (op: number, f?: (b: Bytes) => void): void => { const b = new Bytes(); f?.(b); recs.push([op, b.l.length & 255, b.l.length >> 8, ...b.l]); };
  const m = (v: number): number => Math.round(v * MIL), pt = (p: XY): void => rec(4, (b) => b.i32(m(p[0]), m(p[1]))), section = (n: number): void => rec(0xfd, (b) => b.u16(n)), end = (): void => rec(0);
  let id = 1;
  const foot = (sheet: number, o: { net?: number; hidden?: boolean; flip?: boolean } = {}): void => { rec(2, (b) => b.u16(o.net ?? 0).u8(0, o.hidden ? 0 : 1, o.flip ? 1 : 0).i32(id++).u8(0, 0, 0).u16(sheet)); rec(3, (b) => b.i32(0, 0, 0, 0)); };
  const styleOf = new Map(d.styles.map((s, i) => [s.name, i])), netAt = new Map(Object.keys(d.nets).map((n, i) => [n, i + 1]));
  for (const b of d.sheets.flatMap((s) => s.buses)) if (!netAt.has(b.net)) netAt.set(b.net, netAt.size + 1);
  const words = (t: SText, sheet: number, hidden = false): void => { rec(0x0e, (b) => b.str(t.words).u16((t.turn ?? 0) * 10, t.just ?? 0, styleOf.get(t.style ?? '(Default)') ?? 0).u8(1, 0)); pt(t.at); foot(sheet, { hidden, flip: t.flip }); };
  const line = (a: XY, b1: XY, sheet: number): void => { rec(8, (b) => b.i32(m(10)).u8(0x50, 0)); pt(a); pt(b1); foot(sheet); };
  const arc = (a: [XY, XY, XY], sheet: number): void => { rec(0x0a, (b) => b.i32(m(10))); rec(5, (b) => b.u16(0, 3)); a.forEach(pt); foot(sheet); };
  const poly = (a: XY[], sheet: number): void => { rec(0x0b); rec(5, (b) => b.u16(0, a.length)); a.forEach(pt); foot(sheet); };

  section(100);
  rec(0x2d, (b) => b.u8(1, 2, 0)); rec(3, (b) => b.i32(m(d.size[1]), 0, 0, m(d.size[0])));
  // (the sheets stand in the file the other way about: their order is told apart)
  rec(0x53, (b) => { b.u16(0, 0); d.sheets.forEach((_, i) => b.u16(i + 1, i + 1)); });
  rec(0x2e, (b) => b.u16(0).u8(0).str('MultiLayerSheet').u8(1, 1));
  [...d.sheets].reverse().forEach((s, i) => rec(0x2e, (b) => b.u16(d.sheets.length - i).u8(0).str(s.name).u8(1, 1)));
  end();
  section(200);
  d.styles.forEach((s, i) => {
    rec(0x16, (b) => b.u8(s.font ? 1 : 0, s.font ? 1 : 0)); rec(0x29, (b) => b.u16(3, 3).str('QUALITY').i32(m(s.height), m(10)));
    if (s.font) rec(0x59, (b) => b.u16(4, 1).str(s.font!).i32(m(s.height), m(10)).u16(700, 0));
    rec(0x1e, (b) => b.str('')); rec(0x1d, (b) => b.u16(i).str(s.name));
  });
  end();
  section(300);
  const refAt = new Map<string, number>();
  for (const [ref, name] of new Map(d.sheets.flatMap((h) => h.parts).map((x) => [x.ref, x.comp]))) {
    const c = d.comps.find((x) => x.name === name)!;
    rec(0x41, (b) => b.str(c.name).u8(0));
    rec(0x0c, (b) => b.u8(1, 0x41, 1).str('own').u8(0, 0).u16(c.pins.length).str(c.prefix).u8(0, c.power ? 1 : 0, 0).str('OWN.LIB').i32(c.parts));
    for (const y of c.symbols) { rec(0x81, (b) => b.u16(1)); rec(0x82, (b) => b.str(y)); }
    refAt.set(ref, refAt.size + 1); rec(0x1d, (b) => b.u16(refAt.get(ref)!).str(ref));
    for (const [des, pin, part, sym, type] of c.pins) rec(0x17, (b) => b.str(des).str(pin).u8(part, sym, 0, 0, 1, type, 0, 1, 0, 0, 0, 1, 0));
    if (c.pattern) { rec(0x1d, (b) => b.u16(0).str(c.pattern)); rec(0x7f, (b) => b.u16(c.pins.length)); c.pins.forEach((_, i) => rec(0x80, (b) => b.u16(i))); }
    rec(0x1f);
    for (const [k, v] of [['Value', d.values[ref] ?? ''], ['Description', c.about ?? '']] as const) if (v) { rec(0x0f, (b) => b.str(k).u16(0)); words({ at: [0, 0], words: v }, 0, true); }
    end(); end(); end();
  }
  section(600);
  for (const [n, i] of netAt) { rec(0x22); rec(0x1d, (b) => b.u16(i).str(n)); rec(0x1f); end(); }
  section(700);
  rec(0x71); end(); end();
  Object.entries(d.fields).forEach(([k, v], i) => rec(0x78, (b) => b.u8(65 + i, 0x1f).str(k).str(v)));
  section(800);
  d.sheets.forEach((h, si) => {
    const on = si + 1;
    for (const x of h.parts) {
      const c = d.comps.find((q) => q.name === x.comp)!, name = c.symbols[x.part - 1]!, y = d.symbols[name]!, T = x.turn ?? 0, k = T / 90, cos = [1, 0, -1, 0][k]!, sin = [0, 1, 0, -1][k]!;
      // Turned, then turned over from left to right
      const P = ([px, py]: XY): XY => { const qx = px * cos - py * sin, qy = px * sin + py * cos; return [x.at[0] + (x.flip ? -qx : qx), x.at[1] + qy]; };
      const of = (t: Omit<SText, 'words'>, w: string): SText => ({ ...t, words: w, at: P(t.at), turn: ((t.turn ?? 0) + T) % 360, flip: !!t.flip !== !!x.flip });
      rec(0x1c, (b) => b.str(name).u16(refAt.get(x.ref)!, T * 10).str('0').u8(0).i32(x.part)); pt(x.at); foot(on, { flip: x.flip }); end();
      for (const p of y.pins) {
        const row = c.pins.find((q) => q[2] === x.part && q[3] === p.num)!, net = Object.entries(d.nets).find(([, l]) => l.includes(`${x.ref}-${row[0]}`))?.[0] ?? '', at = P(p.at), turn = (x.flip ? 180 - (p.turn + T) + 720 : p.turn + T) % 360;
        rec(0x2c, (b) => b.u16(p.num).i32(m(p.length)).u16(0, p.dot ? 1 : 0, p.clock ? 1 : 0, 0, c.pins.indexOf(row), turn * 10).u8(1, p.show ? 1 : 0).str(row[0]));
        pt(at); words({ at, words: row[0] }, on); words({ at, words: row[1] }, on, !p.show); foot(on, { net: netAt.get(net) ?? 0 });
      }
      end();
      for (const l of y.lines) line(P(l[0]), P(l[1]), on);
      // (a turned over arc runs the other way)
      for (const a of y.arcs ?? []) { const [c1, s1, e1] = a.map(P) as [XY, XY, XY]; arc(x.flip ? [c1, e1, s1] : [c1, s1, e1], on); }
      for (const a of y.polys ?? []) poly(a.map(P), on);
      for (const t of y.texts ?? []) words(of(t, t.words), on);
      end();
      rec(0x1f);
      for (const a of y.attrs) { rec(0x0f, (b) => b.str(a.name).u16(0)); words(of(a, a.name === 'RefDes' ? x.ref : a.name === 'Type' ? x.comp : d.values[x.ref] ?? ''), on, !a.shown); }
      end(); end();
    }
    for (const w of [...h.wires.map((q) => ({ ...q, bus: false })), ...h.buses.map((q) => ({ ...q, bus: true, name: undefined }))]) w.pts.slice(1).forEach((b1, k) => { const shown = !!w.name && k === 0; rec(w.bus ? 0x43 : 0x42, (b) => b.u8(shown ? 1 : 0)); rec(8, (b) => b.i32(m(10)).u8(0, 0)); pt(w.pts[k]!); pt(b1); words(shown ? w.name! : { at: b1, words: w.net }, on, !shown); foot(on, { net: netAt.get(w.net)! }); });
    for (const j of h.joints) { rec(0x2f); pt(j); foot(on); }
    for (const e of h.entries) { rec(0x40, (b) => b.u16(e.turn * 10, netAt.get(e.bus)!)); pt(e.at); foot(on, { net: netAt.get(e.net)! }); }
    for (const q of h.ports) { rec(0x4b, (b) => b.u16(netAt.get(q.net)!, q.type, (q.turn ?? 0) * 10).u8(0, 0)); pt(q.at); foot(on, { net: netAt.get(q.net)! }); }
    for (const l of h.lines) line(l[0], l[1], on);
    for (const a of h.arcs) arc(a, on);
    for (const a of h.polys) poly(a, on);
    for (const t of h.texts) words(t, on);
  });
  end();
  section(900); rec(0x3d, (b) => b.u8(0));

  return packRecords(title, 'Binary (Rev 5)', recs, block);
}
