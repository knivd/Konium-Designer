/**
 * 26.217: a board read from KiCad is written back where it was on KiCad's page, and on the page it
 * had. Until then the way back centred it anew on a page chosen by its size, to whole millimetres:
 * a board that was not centred came back somewhere else, and one that was could come back a
 * millimetre off (found by the round trips R23 scores). A board of Konium's own is centred as before.
 */
import { describe, expect, it } from 'vitest';
import { importKicad } from '../src/formats/kicad/project';
import { exportKicad } from '../src/formats/kicad/export';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { parseSexpr, kid, num, str, type SList } from '../src/formats/kicad/sexpr';
import type { PcbDocument } from '../src/model/pcb';
import { PCB, PRO, SCH } from './fixtures/kicadMini';

const enc = (s: string) => new TextEncoder().encode(s);
const td = new TextDecoder();
async function read(pcb: string): Promise<PcbDocument> {
  const r = await importKicad([{ path: 'mini/mini.kicad_pro', bytes: enc(PRO) }, { path: 'mini/mini.kicad_sch', bytes: enc(SCH) }, { path: 'mini/mini.kicad_pcb', bytes: enc(pcb) }]);
  // (saved and opened again on the way, as a project would be)
  return readPcbDoc(writePcbDoc(readPcbDoc(r.projects[0]!.documents.find((d) => d.name === 'mini.PcbDoc')!.bytes, 'mini.PcbDoc')), 'mini.PcbDoc');
}
const out = (doc: PcbDocument) => parseSexpr(td.decode(exportKicad({ name: 'mini', sheets: [], board: doc }).files.find((f) => f.path.endsWith('.kicad_pcb'))!.bytes));
const lists = (n: SList, k: string) => n.items.filter((x): x is SList => typeof x === 'object' && x !== null && 'k' in x && x.k === k);
/** Where a board's things are: its footprints, its tracks' starts, its vias and the corner of its edge. */
const places = (pcb: SList) => [
  ...lists(pcb, 'footprint').map((f) => `fp ${num(kid(f, 'at'), 0)} ${num(kid(f, 'at'), 1)}`),
  ...lists(pcb, 'segment').map((s) => `seg ${num(kid(s, 'start'), 0)} ${num(kid(s, 'start'), 1)}`),
  ...lists(pcb, 'via').map((v) => `via ${num(kid(v, 'at'), 0)} ${num(kid(v, 'at'), 1)}`),
].sort();
const paper = (pcb: SList) => kid(pcb, 'paper')!.items.map(String).join(' ');

describe('a board read from KiCad goes back where it was on its page (26.217)', () => {
  it('on the page it had, whatever that was: a larger sheet, one stood on end, one of a size of its own', async () => {
    for (const page of ['(paper "A4")', '(paper "A3")', '(paper "A4" portrait)', '(paper "User" 500 300)', '(paper "USLetter")']) {
      const src = PCB.replace('(paper "A4")', page);
      expect(src).toContain(page);
      const back = out(await read(src));
      expect(paper(back), page).toBe(paper(parseSexpr(src)));
      expect(places(back), page).toEqual(places(parseSexpr(src)));
    }
  });

  it('a board that is nowhere near the middle of its page stays there, to the last hundredth of a micron', async () => {
    // Everything 37.123 mm to the right and 11.5 mm up, on an A3 sheet (what is inside a footprint is placed from the footprint)
    const by = (_m: string, k: string, x: string, y: string) => `(${k} ${+(Number(x) + 37.123).toFixed(5)} ${+(Number(y) - 11.5).toFixed(5)}`;
    const moved = PCB.replace('(paper "A4")', '(paper "A3")').split('\n').map((line) =>
      (/^ \(footprint/.test(line) ? line.replace(/\((at) (-?[\d.]+) (-?[\d.]+)/, by)
        : /^ \((gr_|segment|via|arc|zone)|^   \((polygon|filled_polygon)/.test(line) ? line.replace(/\((at|start|mid|end|center|xy) (-?[\d.]+) (-?[\d.]+)/g, by) : line)).join('\n');
    expect(places(parseSexpr(moved))).not.toEqual(places(parseSexpr(PCB)));
    const a = parseSexpr(moved), back = out(await read(moved));
    expect(places(back)).toEqual(places(a));
    expect(places(a)).toContain('via 159.623 68.5');
    expect(paper(back)).toBe('A3');
  });

  it('moved in Konium, it goes back moved by as much', async () => {
    const doc = await read(PCB);
    const d = 3_937_008; // 10 mm
    for (const p of doc.prims) for (const k of ['at', 'a', 'b', 'c'] as const) { const v = (p as unknown as Record<string, { x: number; y: number } | undefined>)[k]; if (v) v.x += d; }
    for (const c of doc.components) c.at.x += d;
    const a = lists(parseSexpr(PCB), 'via')[0]!, b = lists(out(doc), 'via')[0]!;
    expect(num(kid(b, 'at'), 0) - num(kid(a, 'at'), 0)).toBeCloseTo(10, 4);
    expect(num(kid(b, 'at'), 1)).toBe(num(kid(a, 'at'), 1));
  });

  it('a board of Konium\'s own is centred on a page that fits it, its origin on whole millimetres', () => {
    const pcb = out(readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc'));
    expect(str(kid(pcb, 'paper'), 0)).toBe('A4');
    const aux = kid(kid(pcb, 'setup'), 'aux_axis_origin')!;
    expect([Number.isInteger(num(aux, 0)), Number.isInteger(num(aux, 1))]).toEqual([true, true]);
  });
});
