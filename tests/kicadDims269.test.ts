/**
 * Dimensions between Konium's boards and KiCad's (26.269): out as KiCad's own objects where it has
 * the kind, else as drawings; KiCad's own in as Konium's; and one left alone goes back as it was.
 * The board and the KiCad text are of this program's own making (the text as KiCad 9 writes these
 * objects, checked with KiCad's own reader when it was made).
 */
import { describe, expect, it } from 'vitest';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { convertBoard } from '../src/formats/kicad/board';
import { exportBoard } from '../src/formats/kicad/exportPcb';
import { parseSexpr, isList, kid, kids, type SList } from '../src/formats/kicad/sexpr';
import { mil } from '../src/core/units';
import { dimensionBoard } from './tools/kicad/dimensions';
import { dimensionGeometry, setDimension } from '../src/model/dimensions';

const root = (text: string) => parseSexpr(text) as SList;
const type = (n: SList) => String(kid(n, 'type')?.items[0]);

describe('dimensions and KiCad (26.269)', () => {
  const doc = dimensionBoard(), out = exportBoard({ name: 'Dims', board: doc, footprintLib: 'Dims' }), tree = root(out.text);
  const made = tree.items.filter((n): n is SList => isList(n) && n.k === 'dimension');

  it('out: linear along the page and along its points, radial, leader and centre as KiCad\'s own; the rest drawn, one group each', () => {
    expect(made.map(type)).toEqual(['orthogonal', 'orthogonal', 'aligned', 'radial', 'leader', 'center']);   // (the second radial's leader turns off its radius: drawn)
    const [h, v, a] = made; const num = (n: SList, k: string) => Number(kid(n, k)!.items[0]);
    const pt = (n: SList, i: number) => kids(kid(n, 'pts'), 'xy')[i]!.items.map(Number);
    // Its line 20 mm above the first point (KiCad's page runs down), and 50 mm to the right of it
    expect(num(h!, 'orientation')).toBe(0); expect(num(h!, 'height')).toBeCloseTo(-20, 3);
    expect(num(v!, 'orientation')).toBe(1); expect(num(v!, 'height')).toBeCloseTo(50, 3);
    expect(Math.abs(num(a!, 'height'))).toBeCloseTo(10 / Math.SQRT2, 2);
    expect(pt(h!, 1)[0]! - pt(h!, 0)[0]!).toBeCloseTo(40, 3);
    expect(String(kid(h!, 'gr_text')!.items[0])).toBe('40.00'); expect(String(kid(made[4]!, 'gr_text')!.items[0])).toBe('chamfer');
    const groups = kids(tree, 'group'); expect(groups).toHaveLength(5);
    const ids = new Set([...out.text.matchAll(/\(uuid "?([0-9a-f-]{36})"?\)/g)].map((m) => m[1]));
    for (const g of groups) for (const m of kid(g, 'members')!.items) expect(ids.has(String(m))).toBe(true);
    expect(out.warnings.join(' ')).toContain('kinds KiCad has none for'); expect(out.warnings.join(' ')).not.toContain('left out');
  });

  it('in: each of KiCad\'s own as Konium\'s, measuring the same from the same places', () => {
    const back = readPcbDoc(convertBoard(out.text, { name: 'Back.PcbDoc' }).bytes, 'Back.PcbDoc');
    expect(back.dimensions.map((d) => d.kind)).toEqual([1, 1, 1, 3, 4, 7]);
    const was = [0, 1, 2, 5, 7, 10].map((k) => doc.dimensions[k]!), dx = back.dimensions[0]!.refs[0]!.x - was[0]!.refs[0]!.x, dy = back.dimensions[0]!.refs[0]!.y - was[0]!.refs[0]!.y;
    back.dimensions.forEach((d, k) => {
      const w = was[k]!, near = (a: number, b: number) => expect(Math.abs(a - b), `${k}`).toBeLessThan(30);
      d.refs.forEach((q, i) => { near(q.x - dx, w.refs[i]!.x); near(q.y - dy, w.refs[i]!.y); });
      const g = dimensionGeometry(d), h = dimensionGeometry(w);
      expect(g.texts.map((t) => t.text)).toEqual(h.texts.map((t) => t.text));
      if (g.texts[0]) { near(g.texts[0].at.x - dx, h.texts[0]!.at.x); near(g.texts[0].at.y - dy, h.texts[0]!.at.y); }
      const box = (x: typeof g) => { const ps = x.lines.flatMap((l) => [l.a, l.b]); return [Math.min(...ps.map((p) => p.x)), Math.min(...ps.map((p) => p.y)), Math.max(...ps.map((p) => p.x)), Math.max(...ps.map((p) => p.y))]; };
      const A = box(g), B = box(h); [dx, dy, dx, dy].forEach((o, i) => expect(Math.abs(A[i]! - o - B[i]!), `box ${k} ${i}`).toBeLessThan(mil(1)));
    });
  });

  it('and back to KiCad: one left alone is the object it was, one changed is written anew', () => {
    const back = readPcbDoc(writePcbDoc(readPcbDoc(convertBoard(out.text, { name: 'Back.PcbDoc' }).bytes, 'Back.PcbDoc')), 'Back.PcbDoc');
    const dims = (t: string) => root(t).items.filter((n): n is SList => isList(n) && n.k === 'dimension').map((n) => JSON.stringify({ ...n, items: n.items.filter((x) => !(isList(x) && x.k === 'uuid')).map((x) => (isList(x) && x.k === 'gr_text' ? { ...x, items: x.items.filter((y) => !(isList(y) && y.k === 'uuid')) } : x)) }));
    const again = dims(exportBoard({ name: 'Dims', board: back, footprintLib: 'Dims' }).text);
    expect(again).toEqual(dims(out.text));
    const b = back.dimensions[0]!.bag.clone(); b.set('TEXTPREFIX', 'about '); setDimension(back, 0, b).apply();
    const changed = root(exportBoard({ name: 'Dims', board: back, footprintLib: 'Dims' }).text).items.filter((n): n is SList => isList(n) && n.k === 'dimension');
    expect(String(kid(changed[0]!, 'gr_text')!.items[0])).toBe('about 40.00'); expect(changed.map((n) => String(kid(n, 'uuid')?.items[0])).slice(1)).toEqual(made.map((n) => String(kid(n, 'uuid')?.items[0])).slice(1));
  });
});
