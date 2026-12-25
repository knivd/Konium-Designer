/**
 * The way back from KiCad (26.269; src/formats/kicad/back.ts): a project exported to KiCad's
 * files with itself beside them, changed there, and imported again. What KiCad did not touch
 * comes back as it left, to the byte; what was changed is changed; extruded 3D bodies and filled
 * rectangles both ways.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { demoFiles } from '../src/formats/synthetic/demo';
import { exportKicad } from '../src/formats/kicad/export';
import { importKicad, type ImportResult } from '../src/formats/kicad/project';
import { packed } from '../src/formats/exporters';
import { IMPORTERS } from '../src/formats/importers';
import { L, isList, kid, kids, num, parseSexpr, prop, str, val, writeSexpr, type SList } from '../src/formats/kicad/sexpr';
import { toWNode } from '../src/formats/kicad/kept';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { readSchDoc } from '../src/formats/altium/schdoc';
import { zipDeflated } from '../src/formats/zip';
import { unzipSync } from '../src/formats/inflate';
import { parseStep } from '../src/formats/step/parse';
import { tessellateStep } from '../src/formats/step/tessellate';
import { NO_NET, type PcbBody, type PcbDocument, type PcbFill, type PcbPrim, type PcbText, type PcbTrack } from '../src/model/pcb';
import type { SchDocument, SchObject } from '../src/model/sch';
import { bagOf } from '../src/model/sch';
import { ruleKind, ruleLength } from '../src/formats/altium/rules';
import { UNITS_PER_MM, mil, mm } from '../src/core/units';

type Files = Map<string, Uint8Array>;
const enc = new TextEncoder(), dec = new TextDecoder();
const demo = new Map(demoFiles().filter((f) => /\.(schdoc|pcbdoc|schlib|pcblib|outjob|dblib|prjpcb)$/i.test(f.name)).map((f) => [f.name, f.bytes]));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const sch = (n: string) => ({ name: n, doc: readSchDoc(demo.get(n)!, n) });
let out: Files;
beforeAll(async () => {
  const r = await packed(exportKicad({
    name: 'Demo', sheets: [...demo.keys()].filter((n) => /\.schdoc$/i.test(n)).map(sch), board: readPcbDoc(demo.get('Demo.PcbDoc')!, 'Demo.PcbDoc'),
    own: { project: { name: 'Demo.PrjPcb', bytes: demo.get('Demo.PrjPcb')! }, others: [...demo].filter(([n]) => /\.(schlib|pcblib|outjob|dblib)$/i.test(n)).map(([name, bytes]) => ({ name, bytes })) },
  }));
  out = new Map(r.files.map((f) => [f.path, f.bytes]));
});
const back = (f: Files): Promise<ImportResult> => importKicad([...f].map(([path, bytes]) => ({ path, bytes })));
const docOf = (r: ImportResult, n: string) => r.projects[0]!.documents.find((d) => d.name === n)!.bytes;
const boardOf = (r: ImportResult) => readPcbDoc(docOf(r, 'Demo.PcbDoc'), 'Demo.PcbDoc');
const sheetOf = (r: ImportResult, n: string) => readSchDoc(docOf(r, n), n);
/** The files with one of them changed as KiCad would write it. */
const changed = (path: string, edit: (root: SList) => void, from = out): Files => {
  const root = parseSexpr(dec.decode(from.get(path)!));
  edit(root);
  return new Map([...from, [path, enc.encode(`${writeSexpr(toWNode(root))}\n`)]]);
};
const pcb = (edit: (root: SList) => void, from = out) => changed('Demo/Demo.kicad_pcb', edit, from);
const fp = (root: SList, ref: string) => kids(root, 'footprint').find((f) => str(prop(f, 'Reference'), 1) === ref)!;
const set = (n: SList, k: string, ...v: (string | number)[]) => { const l = kid(n, k); if (l) l.items = v; else n.items.push({ k, items: v }); };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const was = () => readPcbDoc(demo.get('Demo.PcbDoc')!, 'Demo.PcbDoc');
const part = (d: PcbDocument, ref: string) => d.components.findIndex((c) => c.designator === ref);
const of = (d: PcbDocument, i: number): PcbPrim[] => d.prims.filter((p) => 'component' in p && p.component === i);
/** Everything of a board but its order: to tell what is the same. */
const lines = (d: PcbDocument, skip: (p: PcbPrim) => boolean = () => false) => d.prims.filter((p) => !skip(p)).map((p) => JSON.stringify({ ...p, src: 0, net: 'net' in p && p.net !== NO_NET ? d.nets[p.net]?.name : '', component: 'component' in p && p.component !== NO_NET ? d.components[p.component]?.designator : '' })).sort();

describe('the project taken along', () => {
  it('is one file beside KiCad\'s; without it asked for there is none, and the import knows it', async () => {
    expect([...out.keys()].filter((p) => /\.konium$/.test(p))).toEqual(['Demo/Demo.konium']);
    expect(exportKicad({ name: 'Demo', sheets: [sch('Demo.SchDoc')] }).packs).toBeUndefined();
    const kicad = IMPORTERS.find((i) => i.id === 'kicad')!;
    expect(kicad.takes('Demo.konium', '')).toBe(false); expect(kicad.along!.takes('Demo.konium')).toBe(true);
    expect(kicad.list([...out].map(([path, bytes]) => ({ path, bytes }))).map((x) => [x.kind, x.note, x.says])).toEqual([['Project', undefined, 'exported from here: what was changed in KiCad comes back into the project']]);
  });
  it('untouched: every document comes back as it left, to the byte, with those KiCad has no files for', async () => {
    const r = await back(out);
    expect(r.projects.map((p) => p.name)).toEqual(['Demo']);
    const got = [r.projects[0]!.prj, ...r.projects[0]!.documents];
    expect(got.map((d) => d.name).sort()).toEqual([...demo.keys()].sort());
    for (const d of got) expect(same(d.bytes, demo.get(d.name)!), d.name).toBe(true);
    expect(r.messages.filter((m) => m.level !== 'info')).toEqual([]);
  });
  it('without the file: as any KiCad project, the board\'s fill a Fill, its bodies linked models', async () => {
    const f = new Map(out); f.delete('Demo/Demo.konium');
    const r = await back(f), d = boardOf(r), a = was();
    const fills = (x: PcbDocument) => x.prims.filter((p): p is PcbFill => p.kind === 'fill');
    expect(fills(d).length).toBe(1);
    const size = (p: PcbFill) => [Math.abs(p.b.x - p.a.x), Math.abs(p.b.y - p.a.y)].map((v) => Math.round(v / 100));
    expect(size(fills(d)[0]!)).toEqual(size(fills(a)[0]!)); expect(d.nets[fills(d)[0]!.net]!.name).toBe(a.nets[fills(a)[0]!.net]!.name);
    expect(d.prims.filter((p) => p.kind === 'body').map((p) => (p as PcbBody).modelType)).toEqual([1, 1, 1, 1]);   // (one a part, its shapes in one file)
  });
});

describe('a board changed in KiCad', () => {
  it('a part moved and turned takes all it has here with it, its 3D bodies too; nothing else moves', async () => {
    const r = await back(pcb((root) => {
      const f = fp(root, 'U1'), at = kid(f, 'at')!, x = num(at, 0), y = num(at, 1);
      set(f, 'at', x + 5, y - 3, 90);
      // (KiCad writes a pad's and a text's angle with the part's)
      for (const n of f.items) if (isList(n) && ['pad', 'property', 'fp_text'].includes(n.k)) { const a = kid(n, 'at')!; a.items = [num(a, 0), num(a, 1), (num(a, 2) + 90) % 360]; }
    }));
    const a = was(), b = boardOf(r), i = part(a, 'U1'), j = part(b, 'U1');
    const p = a.components[i]!, q = b.components[j]!;
    expect([Math.round(((q.at.x - p.at.x) / UNITS_PER_MM) * 1000), Math.round(((q.at.y - p.at.y) / UNITS_PER_MM) * 1000), q.rotation - p.rotation]).toEqual([5000, 3000, 90]);
    expect(of(b, j).length).toBe(of(a, i).length);
    const turn = (v: { x: number; y: number }) => ({ x: Math.round((q.at.x - (v.y - p.at.y)) / 100), y: Math.round((q.at.y + (v.x - p.at.x)) / 100) });
    const body = (d: PcbDocument, n: number) => of(d, n).filter((x): x is PcbBody => x.kind === 'body');
    expect(body(b, j).map((x) => [x.modelType, x.overall, x.colour])).toEqual(body(a, i).map((x) => [x.modelType, x.overall, x.colour]));
    expect(body(b, j)[0]!.outline.map((v) => `${Math.round(v.x / 100)},${Math.round(v.y / 100)}`).sort()).toEqual(body(a, i)[0]!.outline.map(turn).map((v) => `${v.x},${v.y}`).sort());
    const mine = (d: PcbDocument) => (x: PcbPrim) => 'component' in x && x.component === part(d, 'U1');
    expect(lines(b, mine(b))).toEqual(lines(a, mine(a)));
    expect(r.messages.map((m) => m.message)).toContain('1 part moved, turned or taken to the other side in KiCad');
  });
  it('a track widened, one gone, one drawn, a string set, a pad put on another net: those and no more', async () => {
    let wide = '', gone = '';
    const r = await back(pcb((root) => {
      const t = kids(root, 'segment');
      wide = val(t[0], 'uuid')!; set(t[0]!, 'width', 0.9);
      gone = val(t[2], 'uuid')!; root.items.splice(root.items.indexOf(t[2]!), 1);
      root.items.push({ k: 'segment', items: [{ k: 'start', items: [130, 95] }, { k: 'end', items: [135, 95] }, { k: 'width', items: [0.33] }, { k: 'layer', items: ['B.Cu'] }, { k: 'net', items: [1] }, { k: 'uuid', items: [uuid(1)] }] });
      root.items.push({ k: 'gr_text', items: ['Rev Б', { k: 'at', items: [140, 92] }, { k: 'layer', items: ['F.SilkS'] }, { k: 'uuid', items: [uuid(2)] }, { k: 'effects', items: [{ k: 'font', items: [{ k: 'size', items: [1, 1] }, { k: 'thickness', items: [0.15] }] }, { k: 'justify', items: ['left', 'bottom'] }] }] });
      const pad = kids(fp(root, 'C1'), 'pad')[0]!, gnd = kids(root, 'net').find((n) => str(n, 1) === 'GND')!;
      set(pad, 'net', num(gnd, 0), 'GND');
    }));
    expect(wide && gone).toBeTruthy();
    const a = was(), b = boardOf(r), left = lines(a), now = lines(b);
    const off = left.filter((x) => !now.includes(x)).map((x) => JSON.parse(x) as PcbPrim), on = now.filter((x) => !left.includes(x)).map((x) => JSON.parse(x) as PcbPrim);
    expect(off.map((p) => p.kind).sort()).toEqual(['pad', 'track', 'track']);
    expect(on.map((p) => p.kind).sort()).toEqual(['pad', 'text', 'track', 'track']);
    const tracks = on.filter((p): p is PcbTrack => p.kind === 'track');
    expect(tracks.map((t) => Math.round((t.width / UNITS_PER_MM) * 100) / 100).sort()).toEqual([0.33, 0.9]);
    expect(tracks.find((t) => t.width < mm(0.5))!.layer).toBe(32);
    expect(on.find((p): p is PcbText => p.kind === 'text')!.text).toBe('Rev Б');
    expect((on.find((p) => p.kind === 'pad') as unknown as { net: string; name: string }).net).toBe('GND');
    expect(r.messages.find((m) => m.source === 'Demo.PcbDoc')!.message).toBe('2 objects changed, 2 added, 1 removed in KiCad; the rest as it was');
  });
  it('a part added, one deleted, one renamed; the board shape, a zone, the clearance and a thickness', async () => {
    let f = pcb((root) => {
      const c = fp(root, 'C2'), copy = JSON.parse(JSON.stringify(c)) as SList, at = kid(copy, 'at')!;
      let n = 100;
      const fresh = (l: SList) => { for (const x of l.items) if (isList(x)) { if (x.k === 'uuid') x.items = [uuid(n++)]; else fresh(x); } };
      fresh(copy); at.items = [num(at, 0) + 3, num(at, 1) + 6, num(at, 2)]; prop(copy, 'Reference')!.items[1] = 'C7';
      root.items.push(copy);
      root.items.splice(root.items.indexOf(fp(root, 'J1')), 1);
      prop(fp(root, 'C1'), 'Reference')!.items[1] = 'C8';
      for (const l of kids(root, 'gr_line')) if (val(l, 'layer') === 'Edge.Cuts') for (const k of ['start', 'end']) { const p = kid(l, k)!; if (num(p, 0) > 145) p.items = [num(p, 0) + 4, num(p, 1)]; }
      const z = kids(root, 'zone')[0]!, pts = kid(kids(z, 'polygon')[0]!, 'pts')!, xy = pts.items[0] as SList;
      xy.items = [num(xy, 0) + 0.5, num(xy, 1)];
      const core = kids(kid(kid(root, 'setup'), 'stackup'), 'layer').find((l) => str(l) === 'dielectric 1')!;
      set(core, 'thickness', 0.8);
    });
    const pro = JSON.parse(dec.decode(out.get('Demo/Demo.kicad_pro')!)) as { net_settings: { classes: { name: string; clearance: number }[] } };
    pro.net_settings.classes.find((c) => c.name === 'Default')!.clearance = 0.175;
    f = new Map([...f, ['Demo/Demo.kicad_pro', enc.encode(JSON.stringify(pro))]]);
    const a = was(), r = await back(f), b = boardOf(r);
    expect(b.components.map((c) => c.designator).sort()).toEqual(['C2', 'C7', 'C8', 'U1']);
    expect(of(b, part(b, 'C7')).filter((p) => p.kind === 'pad').length).toBe(2);
    expect(of(b, part(b, 'C8')).filter((p) => p.kind === 'body').length).toBe(of(a, part(a, 'C1')).filter((p) => p.kind === 'body').length);
    const w = (d: PcbDocument) => { const x = d.board.outline.map((v) => v.x); return Math.round((Math.max(...x) - Math.min(...x)) / mm(1) * 100) / 100; };
    expect(w(b) - w(a)).toBeCloseTo(4, 2);
    const corner = (d: PcbDocument) => d.polygons[0]!.outline.map((v) => Math.round(v.x / mm(0.01))).reduce((s, x) => s + x, 0);
    expect(Math.abs(corner(b) - corner(a))).toBe(50);
    expect(b.polygons[0]!.name).toBe(a.polygons[0]!.name); expect(b.polygons.length).toBe(1);
    const gap = (d: PcbDocument) => ruleLength(d.rules.find((x) => ruleKind(x) === 'Clearance')!, 'GAP', '0mil') / mm(1);
    expect(gap(b)).toBeCloseTo(0.175, 3); expect(gap(a)).not.toBeCloseTo(0.175, 3);
    expect(b.rules.length).toBe(a.rules.length);
    expect(r.messages.map((m) => m.message).join('\n')).toMatch(/Thicknesses or materials/);
    // It is a board like any other: saved and read again the same
    expect(lines(readPcbDoc(writePcbDoc(b), 'Demo.PcbDoc'))).toEqual(lines(b));
  });
});

describe('sheets changed in KiCad', () => {
  const MAIN = 'Demo/Demo_2.kicad_sch';
  const sym = (root: SList, ref: string) => kids(root, 'symbol').find((s) => str(prop(s, 'Reference'), 1) === ref)!;
  const comp = (d: SchDocument, ref: string) => d.objects.find((o): o is SchObject & { kind: 'component' } => o.kind === 'component' && d.objects.some((x) => x.kind === 'text' && x.owner === o.index && x.role === 'designator' && x.text === ref))!;
  const text = (d: SchDocument, i: number, name: string) => d.objects.map((o) => bagOf(d, o)).find((b) => b?.int('OWNERINDEX', -1) === i && b.get('NAME') === name)?.get('TEXT');
  it('a value, a footprint, a field; a part moved with its pins and fields, the rest of it as it was', async () => {
    const r = await back(changed(MAIN, (root) => {
      prop(sym(root, 'C1'), 'Value')!.items[1] = '22µF';
      prop(sym(root, 'C2'), 'Footprint')!.items[1] = 'Demo:0603';
      const u = sym(root, 'U1');
      const move = (n: SList) => { const at = kid(n, 'at'); if (at) at.items = [num(at, 0) + 2.54, num(at, 1) - 5.08, ...at.items.slice(2)]; };
      move(u); kids(u, 'property').forEach(move);
      u.items.push({ k: 'property', items: ['Supplier', 'Example', { k: 'at', items: [100, 100, 0] }, { k: 'effects', items: [{ k: 'font', items: [{ k: 'size', items: [1.27, 1.27] }] }, { k: 'hide', items: ['yes'] }] }] });
    }));
    const a = readSchDoc(demo.get('Demo.SchDoc')!, 'Demo.SchDoc'), b = sheetOf(r, 'Demo.SchDoc');
    expect(text(b, comp(b, 'C1').index, 'Comment')).toBe('22µF');
    const models = (d: SchDocument) => d.records.map((x) => x.bag).filter((x) => x?.int('RECORD', -1) === 45).map((x) => x!.get('MODELNAME'));
    expect(models(b).filter((m) => m === '0603').length).toBe(1); expect(models(b).length).toBe(models(a).length);
    const p = comp(a, 'U1'), q = comp(b, 'U1'), d = { x: q.at.x - p.at.x, y: q.at.y - p.at.y };
    expect(d).toEqual({ x: mil(100), y: mil(200) });
    const pins = (x: SchDocument, i: number) => x.objects.filter((o): o is SchObject & { kind: 'pin' } => o.kind === 'pin' && o.owner === i).map((o) => [o.at.x, o.at.y]);
    expect(pins(b, q.index)).toEqual(pins(a, p.index).map(([x, y]) => [x! + d.x, y! + d.y]));
    expect(text(b, q.index, 'Supplier')).toBe('Example');
    expect(bagOf(b, q)!.get('LIBREFERENCE')).toBe(bagOf(a, p)!.get('LIBREFERENCE')); expect(bagOf(b, q)!.get('UNIQUEID')).toBe(bagOf(a, p)!.get('UNIQUEID'));
    // The other sheets to the byte
    for (const n of ['Symbols.SchDoc', 'Child.SchDoc']) expect(same(docOf(r, n), demo.get(n)!), n).toBe(true);
  });
  it('a label renamed, a wire drawn, a part and what joins it deleted, one added; the title block', async () => {
    const r = await back(changed(MAIN, (root) => {
      const l = [...kids(root, 'label'), ...kids(root, 'global_label')].find((x) => str(x) === 'VIN')!;
      l.items[0] = 'VBUS';
      root.items.push({ k: 'wire', items: [{ k: 'pts', items: [{ k: 'xy', items: [50.8, 50.8] }, { k: 'xy', items: [63.5, 50.8] }] }, { k: 'uuid', items: [uuid(7)] }] });
      const c = sym(root, 'C2'), copy = JSON.parse(JSON.stringify(c)) as SList;
      root.items.splice(root.items.indexOf(c), 1);
      let n = 200;
      const fresh = (q: SList) => { for (const x of q.items) if (isList(x)) { if (x.k === 'uuid') x.items = [uuid(n++)]; else fresh(x); } };
      fresh(copy); prop(copy, 'Reference')!.items[1] = 'C5';
      const inst = kid(kid(kid(copy, 'instances'), 'project'), 'path'); if (inst) set(inst, 'reference', 'C5');
      root.items.push(copy);
      const tb = kid(root, 'title_block');
      if (tb) set(tb, 'rev', '7'); else root.items.splice(4, 0, { k: 'title_block', items: [{ k: 'rev', items: ['7'] }] });
    }));
    const a = readSchDoc(demo.get('Demo.SchDoc')!, 'Demo.SchDoc'), b = sheetOf(r, 'Demo.SchDoc');
    const labels = (d: SchDocument) => d.objects.filter((o) => o.kind === 'text' && o.role === 'netlabel').map((o) => (o as { text: string }).text).sort();
    expect(labels(b)).toEqual(labels(a).map((t) => (t === 'VIN' ? 'VBUS' : t)).sort());
    const wires = (d: SchDocument) => d.objects.filter((o) => o.kind === 'wire').length;
    expect(wires(b)).toBe(wires(a) + 1);
    expect(comp(b, 'C2')).toBeUndefined(); expect(comp(b, 'C5')).toBeDefined();
    expect(b.objects.filter((o) => o.kind === 'pin' && o.owner === comp(b, 'C5').index).length).toBe(2);
    expect(b.records.map((x) => x.bag).find((x) => x?.int('RECORD', -1) === 41 && /^revision$/i.test(x.get('NAME') ?? ''))?.get('TEXT')).toBe('7');
    // Every owner an object that is there
    for (const o of b.objects) if (o.owner >= 0) expect(o.owner).toBeLessThan(b.objects.length);
    expect(readSchDoc(docOf(r, 'Demo.SchDoc'), 'x').objects.length).toBe(b.objects.length);
  });
  it('a sheet added in KiCad is one here; a project saved there under another name still finds its way', async () => {
    const root = 'Demo/Demo.kicad_sch';
    let f = changed(root, (t) => {
      t.items.push({ k: 'sheet', items: [{ k: 'at', items: [150, 25.4] }, { k: 'size', items: [30, 20] }, { k: 'uuid', items: [uuid(9)] }, { k: 'property', items: ['Sheetname', 'Extra', { k: 'at', items: [150, 25, 0] }] }, { k: 'property', items: ['Sheetfile', 'Extra.kicad_sch', { k: 'at', items: [150, 46, 0] }] }] });
    });
    f = new Map([...f, ['Demo/Extra.kicad_sch', enc.encode(`(kicad_sch (version 20231120) (generator "eeschema") (uuid "${uuid(10)}") (paper "A4") (lib_symbols) (label "NEW" (at 50.8 50.8 0) (effects (font (size 1.27 1.27))) (uuid "${uuid(11)}")))`)]]);
    const r = await back(f);
    expect(r.projects[0]!.documents.map((d) => d.name)).toContain('Extra.SchDoc');
    expect(dec.decode(r.projects[0]!.prj.bytes)).toMatch(/Extra\.SchDoc/);
    const other = new Map([...f].map(([p, b]) => [p.replace(/Demo\/Demo\.kicad_(pro|sch|pcb)$/, 'Demo/Other.kicad_$1'), b]));
    const q = await back(other);
    expect(q.projects.map((p) => p.name)).toEqual(['Demo']);
    expect(same(docOf(q, 'Demo.PcbDoc'), demo.get('Demo.PcbDoc')!)).toBe(true);
  });
});

describe('a file that isn\'t what it says', () => {
  const pack = async (edit: (n: Record<string, unknown>, all: { name: string; bytes: Uint8Array }[]) => void): Promise<Files> => {
    const all = unzipSync(out.get('Demo/Demo.konium')!), i = all.findIndex((e) => e.name === 'notes.json');
    const n = JSON.parse(dec.decode(all[i]!.bytes)) as Record<string, unknown>;
    edit(n, all);
    all[i] = { name: 'notes.json', bytes: enc.encode(JSON.stringify(n)) };
    return new Map([...out, ['Demo/Demo.konium', await zipDeflated(all)]]);
  };
  it('is passed over, and KiCad\'s files imported alone', async () => {
    const cases: Files[] = [new Map([...out, ['Demo/Demo.konium', enc.encode('not a zip')]]), await pack((n) => { n.konium = 2; }), await pack((n) => { n.sheets = [{ sheet: '../x', file: 1 }]; }),
      await pack((n) => { (n.board as Record<string, unknown>).document = '../../etc/passwd'; }), await pack((_n, all) => { for (const e of all) if (e.name.startsWith('kicad/')) e.bytes = enc.encode('(kicad_pcb)'); })];
    for (const f of cases) {
      const r = await back(f);
      expect(r.projects.length).toBe(1);
      expect(r.projects[0]!.documents.every((d) => !/[\\/]/.test(d.name))).toBe(true);
    }
  });
  it('numbers out of place change nothing they should not', async () => {
    const r = await back(await pack((n) => {
      for (const s of n.sheets as { ids: Record<string, unknown> }[]) for (const k of Object.keys(s.ids)) s.ids[k] = 1e9;
      (n.board as { links: unknown }).links = [{ ids: ['x'], keys: ['C:99', 'Tracks6:12345', '__proto__'] }, { ids: 5 }, null];
    }));
    expect(r.projects.length).toBe(1);
    expect(boardOf(r).components.length).toBe(4);
  });
});

describe('extruded bodies for KiCad', () => {
  it('a part\'s bodies in one STEP file, the same one for parts alike, each the size, height and colour it has here', async () => {
    const files = [...out.keys()].filter((p) => p.startsWith('Demo/3dmodels/')).map((p) => p.slice(14)).sort();
    expect(files).toEqual(['0805_body.step', 'HDR1X2_body.step', 'SOT-223_body.step']);   // (C1 and C2 share theirs)
    const a = was(), m = tessellateStep(parseStep(dec.decode(out.get('Demo/3dmodels/SOT-223_body.step')!)));
    const bodies = of(a, part(a, 'U1')).filter((p): p is PcbBody => p.kind === 'body'), box = (v: number[]) => [Math.min(...v), Math.max(...v)];
    const pos = m.meshes.flatMap((x) => [...x.pos]), axis = (k: number) => box(pos.filter((_, i) => i % 3 === k));
    expect(axis(2)[1]).toBeCloseTo(Math.max(...bodies.map((b) => b.overall)) / UNITS_PER_MM, 3); expect(axis(2)[0]).toBeCloseTo(Math.min(...bodies.map((b) => b.standoff)) / UNITS_PER_MM, 3);
    const w = box(bodies.flatMap((b) => b.outline.map((v) => v.x))); expect(axis(0)[1]! - axis(0)[0]!).toBeCloseTo((w[1]! - w[0]!) / UNITS_PER_MM, 3);
    const colours = new Set(m.meshes.map((x) => x.colour.slice(0, 3).map((c) => Math.round(c * 255)).join())); expect(colours).toEqual(new Set(bodies.map((b) => [b.colour & 255, (b.colour >> 8) & 255, (b.colour >> 16) & 255].join())));
    // The same whenever it is written
    const again = exportKicad({ name: 'Demo', sheets: [], board: a }).files.find((f) => f.path === 'Demo/3dmodels/SOT-223_body.step')!;
    expect(dec.decode(again.bytes)).toBe(dec.decode(out.get('Demo/3dmodels/SOT-223_body.step')!));
    void L;
  });
});
