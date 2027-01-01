/** The connections of read pages, worked out from the reading alone: to compare with the drawn documents' own netlist, and with what a PDF says of itself. */
import type { Vec2 } from '../core/geom';
import { boxOf, Places, Sets, toSeg } from './shape';
import type { PageRead } from './types';

const T = 0.7;
export interface ReadNet { names: Set<string>; pins: { part: string; pin: string; page: number; at: Vec2 }[] }

/** The names a bus's name stands for (`D[0..7]`), or null. */
export function membersOf(name: string): string[] | null {
  const m = /^(.*?)\[(\d+)(?:\.\.|:|-)(\d+)\](.*)$/.exec(name); if (!m) return null; const a = +m[2]!, b = +m[3]!; if (Math.abs(a - b) > 1023) return null; return Array.from({ length: Math.abs(a - b) + 1 }, (_, k) => `${m[1]}${a <= b ? a + k : a - k}${m[4]}`);
}

/** Which page each box for another sheet stands for: by its file's or its own name in that page's title block. All of them found, or none is used. */
export function tieSheets(pages: PageRead[]): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim(), all = pages.flatMap((p) => p.sheets.map((s) => ({ p, s }))); if (!all.length) return false;
  const left = new Set(pages.map((p) => p.page)), said = new Map(pages.map((p) => [p.page, p.frame.map(flat)]));
  for (const { p, s } of all) {
    const name = flat(s.name), file = flat(s.file).replace(/^file:\s*/, '').replace(/^.*[\\/]/, ''), hit = (words: string[], w: string) => w.length > 1 && words.some((t) => t === w || t.endsWith(`/${w}/`) || t.endsWith(`: ${w}`) || t.endsWith(`/${w}`) || t.endsWith(`\\${w}`));
    const free = pages.filter((q) => q !== p && left.has(q.page)), both = free.find((q) => hit(said.get(q.page)!, name) && (!file || hit(said.get(q.page)!, file))), one = both ?? free.find((q) => hit(said.get(q.page)!, file) || hit(said.get(q.page)!, name)); if (!one) { for (const x of all) delete x.s.child; return false; } s.child = one.page; left.delete(one.page);
  }
  return true;
}

/** A page's wires, two pieces of one line that meet on a wire across them, with no dot there, made into one: they cross it. */
function through(p: PageRead): { a: Vec2; b: Vec2 }[] {
  const ws = p.wires.filter((w) => !w.bus).map((w) => ({ a: w.a, b: w.b })), cell = (q: Vec2) => `${Math.round(q.x / 4)},${Math.round(q.y / 4)}`, near = (q: Vec2) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${Math.round(q.x / 4) + i},${Math.round(q.y / 4) + j}`)), ends = new Map<string, Set<(typeof ws)[number]>>(), put = (w: (typeof ws)[number]) => { for (const e of [w.a, w.b]) { const k = cell(e); ends.set(k, (ends.get(k) ?? new Set()).add(w)); } }, gone = new Set<(typeof ws)[number]>(), at = new Places<(typeof ws)[number]>(10); for (const w of ws) { put(w); at.add(boxOf([w.a, w.b]), w); }
  const way = (w: { a: Vec2; b: Vec2 }) => (Math.abs(w.a.y - w.b.y) < 0.01 * Math.abs(w.a.x - w.b.x) + 0.3 ? 'h' : Math.abs(w.a.x - w.b.x) < 0.01 * Math.abs(w.a.y - w.b.y) + 0.3 ? 'v' : ''), same = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) <= T;
  for (const w0 of ws) { if (gone.has(w0)) continue; for (let more = true; more;) { more = false; const d = way(w0); if (!d) break;
    for (const e of ['a', 'b'] as const) { const q = w0[e]; if (p.dots.some((o) => same(o, q))) continue; const o = near(q).flatMap((k) => [...(ends.get(k) ?? [])]).find((x) => x !== w0 && !gone.has(x) && way(x) === d && (same(x.a, q) || same(x.b, q)) && !same(same(x.a, q) ? x.b : x.a, w0[e === 'a' ? 'b' : 'a'])); if (!o) continue; const far = same(o.a, q) ? o.b : o.a, back = w0[e === 'a' ? 'b' : 'a']; if (d === 'h' ? (far.x - q.x) * (back.x - q.x) > 0 : (far.y - q.y) * (back.y - q.y) > 0) continue;
      if (![...at.at(q, 1)].some((x) => x !== w0 && x !== o && !gone.has(x) && way(x) && way(x) !== d && toSeg(q, [x.a, x.b]) <= T && !same(x.a, q) && !same(x.b, q))) continue; gone.add(o); w0[e] = far; put(w0); more = true; } } }
  return ws.filter((w) => !gone.has(w));
}

/** Names lie as the desktop software's automatic scope has it: where ports (or sheets' entries) join the sheets, a net label is its own sheet's. */
export function netsOf(pages: PageRead[], labelsLocal = pages.some((p) => p.ports.length || p.sheets.length)): ReadNet[] {
  const tied = tieSheets(pages), under = new Set(pages.flatMap((p) => p.sheets.map((s) => s.child)));
  const nodes: { keys: string[]; name?: string; pin?: ReadNet['pins'][number] }[] = [], pairs: [number, number][] = [], byKey = new Map<string, number>();
  const node = (n: (typeof nodes)[number]) => { const i = nodes.push(n) - 1; for (const k of n.keys) { const h = byKey.get(k); if (h === undefined) byKey.set(k, i); else pairs.push([i, h]); } return i; };
  const portKeys = (page: number, name: string, boxed: boolean) => (tied && !boxed && under.has(page) ? [`${page}|${name}`, `up${page}|${name}`] : [`${page}|${name}`, `*|${name}`]);
  const entryKeys = (page: number, name: string, child?: number) => (tied && child !== undefined ? [`up${child}|${name}`] : [`${page}|${name}`, `*|${name}`]);
  for (const p of pages) {
    const labelKeys = (name: string) => (labelsLocal ? [`${p.page}|${name}`] : [`${p.page}|${name}`, `*|${name}`]);
    const places = new Places<{ a: Vec2; b: Vec2; n: number }>(10), ws = through(p).map((w) => ({ ...w, n: node({ keys: [] }) }));
    for (const w of ws) places.add(boxOf([w.a, w.b]), w);
    const on = (q: Vec2) => [...places.at(q, 1)].filter((w) => toSeg(q, [w.a, w.b]) <= T);
    for (const w of ws) for (const e of [w.a, w.b]) for (const o of on(e)) if (o !== w) pairs.push([w.n, o.n]);
    for (const d of p.dots) { const l = on(d); for (const o of l) pairs.push([l[0]!.n, o.n]); }
    const points: { at: Vec2; n: number }[] = [];
    const point = (q: Vec2, n: number) => { for (const w of on(q)) pairs.push([n, w.n]); for (const o of points) if (Math.hypot(o.at.x - q.x, o.at.y - q.y) <= 2 * T) pairs.push([n, o.n]); points.push({ at: q, n }); };
    p.parts.forEach((part, k) => part.pins.forEach((q, i) => point(q.at, node({ keys: [], pin: { part: part.designator || `?${p.page}.${k}`, pin: q.number || `#${i + 1}`, page: p.page, at: q.at } }))));
    for (const w of p.powers) point(w.at, node({ keys: [`${p.page}|${w.name}`, `*|${w.name}`], name: w.name }));
    for (const w of p.ports) if (!membersOf(w.name)) point(w.at, node({ keys: portKeys(p.page, w.name, w.boxed), name: w.name }));
    for (const s of p.sheets) for (const e of s.entries) if (!membersOf(e.name)) point(e.at, node({ keys: entryKeys(p.page, e.name, s.child), name: e.name }));
    for (const w of p.labels) if (!membersOf(w.text.text)) point(w.at, node({ keys: labelKeys(w.text.text), name: w.text.text }));
    // Buses: what stands on one is the same, line by line
    const bs = p.wires.filter((w) => w.bus); if (!bs.length) continue; const sets = new Sets(bs.length), onBus = (q: Vec2) => bs.findIndex((w) => toSeg(q, [w.a, w.b]) <= 1.5);
    bs.forEach((w, i) => bs.forEach((o, j) => { if (j !== i && (toSeg(w.a, [o.a, o.b]) <= T || toSeg(w.b, [o.a, o.b]) <= T)) sets.join(i, j); }));
    const first = new Map<number, string[][]>(), stands = (q: Vec2, name: string, keys: (n: string) => string[]) => { const m = membersOf(name), b = m ? onBus(q) : -1; if (!m || b < 0) return; const r = sets.find(b); const ks = m.map((n) => { const k = keys(n); node({ keys: k }); return k[0]!; }); const l = first.get(r); if (!l) { first.set(r, [ks]); return; } if (l[0]!.length !== ks.length) return; l[0]!.forEach((k, i) => { if (ks[i]) node({ keys: [k, ks[i]!] }); }); };
    for (const w of p.labels) stands(w.at, w.text.text, labelKeys); for (const w of p.ports) stands(w.at, w.name, (n) => portKeys(p.page, n, w.boxed)); for (const s of p.sheets) for (const e of s.entries) stands(e.at, e.name, (n) => entryKeys(p.page, n, s.child));
  }
  const sets = new Sets(nodes.length); for (const [a, b] of pairs) sets.join(a, b);
  const out = new Map<number, ReadNet>(); nodes.forEach((n, i) => { const r = sets.find(i); let o = out.get(r); if (!o) out.set(r, o = { names: new Set(), pins: [] }); if (n.name) o.names.add(n.name); if (n.pin) o.pins.push(n.pin); });
  return [...out.values()].filter((n) => n.pins.length);
}
