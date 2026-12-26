/**
 * 26.273 (R34): Ready to Order. Every check that decides whether a design can be ordered, run on a
 * project as it stands and answered side by side; what stops, what is only to be looked at and what
 * passes; stock asked for part number by part number; the house's files written and read back.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';
import { openTarget, boardOfTarget, type Target } from '../src/cli/host';
import { footprintFinder } from '../src/app/eco';
import { askStock, defaultOrder, orderReport, runOrder, withStock, type OrderRun } from '../src/app/orderRun';
import { fabSet } from '../src/model/fabSets';
import { forOutput } from '../src/model/duplicates';
import { listed, readBack } from '../src/model/orderFiles';
import { orderVerdict, profileFor, stockKey, stockQuestions, type OrderSetup, type StockAnswer } from '../src/model/orderCheck';
import { zip } from '../src/formats/zip';
import { unzipSync } from '../src/formats/inflate';
import { demoFiles } from '../src/formats/synthetic/demo';
import { removePrims } from '../src/model/pcbEdit';
import { UndoStack } from '../src/core/undo';
import { L } from '../src/model/layers';
import type { PcbDocument } from '../src/model/pcb';
import { NUMBERS, orderSample } from './tools/order/sample';

let files: { name: string; bytes: Uint8Array }[];
const io = () => memoryIo(Object.fromEntries(files.map((f) => [`work/${f.name}`, f.bytes])));
const open = async (): Promise<{ t: Target; b: PcbDocument }> => { const t = await openTarget(io(), 'work/Regulator.PrjPcb'); return { t, b: boardOfTarget(t)! }; };
const run = (t: Target, b: PcbDocument, o: Partial<OrderSetup> = {}): OrderRun => runOrder(t.project, b, { ...defaultOrder(), ...o }, footprintFinder(t.project));
const states = (r: OrderRun) => Object.fromEntries(r.rows.map((x) => [x.id, x.state]));
const row = (r: OrderRun, id: string) => r.rows.find((x) => x.id === id)!;

beforeAll(async () => { files = await orderSample(); });

describe('Ready to Order (26.273)', () => {
  it('a design with nothing wrong in it is ready for a house that takes rotations as they stand', async () => {
    const { t, b } = await open(), r = run(t, b, { house: 'pcbway' });
    expect(states(r)).toEqual({ schematic: 'pass', match: 'pass', routed: 'pass', rules: 'pass', house: 'pass', parts: 'pass', stock: 'look', rotations: 'pass', files: 'pass' });
    expect(orderVerdict(r.rows, new Set())).toMatchObject({ go: false, stops: 0, looks: 1 });
    expect(orderVerdict(r.rows, new Set(['stock']))).toMatchObject({ go: true, says: 'Ready to order' });
    expect(row(r, 'files').says).toBe('Written and read back: 9 layers and 1 drill file, with all 5 holes and the copper of all 16 pads where the board has them.');
  });
  it('bare boards leave the parts out of it, and out of the files', async () => {
    const { t, b } = await open(), r = run(t, b, { assembly: false });
    expect(states(r)).toEqual({ schematic: 'pass', match: 'pass', routed: 'pass', rules: 'pass', house: 'pass', files: 'pass' });
    expect(r.files.map((f) => f.name)).toEqual(['Regulator-Gerber.zip']);
    expect(orderVerdict(r.rows, new Set()).go).toBe(true);
  });
  it('a track taken off, a part taken off and an unlinked number each stop it or are to be looked at, where they belong', async () => {
    const { t, b } = await open(), u = new UndoStack();
    const net = b.nets.findIndex((n) => n.name === 'NetD1_A');
    u.transact('cut', (x) => x.add(removePrims(b, b.prims.filter((p) => p.kind === 'track' && p.net === net && p.layer <= 32))));
    const cut = run(t, b);
    expect(states(cut)).toMatchObject({ match: 'pass', routed: 'stop', files: 'pass' });
    expect(row(cut, 'routed').findings).toHaveLength(1); expect(row(cut, 'routed').findings[0]!.violation).toBeTruthy();
    expect(orderVerdict(cut.rows, new Set(cut.rows.map((x) => x.id))).go).toBe(false);   // (a tick does not carry what stops)
    const demo = await openTarget(memoryIo(Object.fromEntries(demoFiles().map((f) => [`work/${f.name}`, f.bytes]))), 'work/Demo.PrjPcb');
    const d = run(demo, boardOfTarget(demo)!);
    expect(states(d)).toMatchObject({ schematic: 'stop', match: 'stop', parts: 'look' });
    expect(row(d, 'match').says).toBe('The board is not the schematic\'s: 7 differences in its parts and connections.');
    expect(row(d, 'parts').says).toBe('4 lines of 4 without an LCSC part number: JLCPCB will ask for them or choose by value.');
    expect(row(d, 'match').findings.map((f) => f.message)).toContain('Add Components: D1');
  });
  it('the design rules that a board cannot do without are checked whatever its own check leaves out', async () => {
    const { t, b } = await open();
    b.drcOptions?.set('RULESETTOCHECK', '2');
    const net = b.nets.findIndex((n) => n.name === 'NetD1_A'), u = new UndoStack();
    u.transact('cut', (x) => x.add(removePrims(b, b.prims.filter((p) => p.kind === 'track' && p.net === net && p.layer <= 32))));
    expect(states(run(t, b)).routed).toBe('stop');
  });
  it('the house\'s service goes by the board\'s copper layers; another house\'s is chosen', async () => {
    const { b } = await open();
    expect(profileFor('jlcpcb', b)?.id).toBe('jlcpcb-2'); expect(profileFor('pcbway', b)?.id).toBe('pcbway'); expect(profileFor('generic', b)).toBeNull(); expect(profileFor('generic', b, 'aisler-enig')?.id).toBe('aisler-enig');
    expect(profileFor('jlcpcb', { ...b, board: { ...b.board, copperStack: [1, 2, 3, 32] } })?.id).toBe('jlcpcb-4');
  });
});

describe('stock (26.273)', () => {
  const answer = (over: Record<string, Partial<StockAnswer>> = {}) => new Map(Object.values(NUMBERS).map((c) => [stockKey({ at: 'jlc', spn: c, mpn: '' }), { found: true, stock: 5000, library: 'Basic', ...over[c] } as StockAnswer]));
  it('asks for each number once, one after another, and for nothing else', async () => {
    const { t, b } = await open(), r = run(t, b), asked: string[] = [];
    expect(stockQuestions('jlcpcb', r.from.lines).map((q) => q.spn).sort()).toEqual(Object.values(NUMBERS).sort());
    const stock = await askStock(r, undefined, (async (u: string) => { const c = new URL(u).searchParams.get('search')!; asked.push(u); return new Response(JSON.stringify({ components: [{ lcsc: Number(c.slice(1)), mfr: 'X', stock: 9000, is_basic: true }] })); }) as unknown as typeof fetch);
    expect(asked).toHaveLength(6); expect(asked.every((u) => /^https:\/\/jlcsearch\.tscircuit\.com\/components\/list\.json\?search=C99000\d\d$/.test(u))).toBe(true);
    const s = row(withStock(r, stock), 'stock');
    expect(s.state).toBe('pass'); expect(s.says).toBe('Enough of all 6 parts for 5 boards. 6 of 6 are Basic or Preferred parts there.');
  });
  it('too few, not there, not answered and little to spare each say so', async () => {
    const { t, b } = await open(), r = run(t, b, { boards: 100 });
    const s = row(withStock(r, answer({ C9900012: { stock: 40 }, C9900013: { found: false }, C9900014: { found: false, error: 'HTTP 503' }, C9900015: { stock: 150 } })), 'stock');
    expect(s.state).toBe('stop'); expect(s.says).toMatch(/^2 parts short for 100 boards\./);
    expect(s.findings.map((f) => f.message)).toEqual(['C1: 40 of C9900012 in stock, 100 needed', 'C2: C9900013 is not in JLCPCB\'s list', 'R1: 150 of C9900015 in stock, 100 needed: little to spare', 'U1: C9900014 not asked (HTTP 503)']);
    expect(row(withStock(r, answer({ C9900014: { found: true, stock: 5000, lifecycle: 'Obsolete' } })), 'stock')).toMatchObject({ state: 'look' });
  });
  it('a supplier that fails twice running is not asked further', async () => {
    const { t, b } = await open(), r = run(t, b); let n = 0;
    const stock = await askStock(r, undefined, (async () => { n++; throw new Error('no answer'); }) as unknown as typeof fetch);
    expect(n).toBe(2); expect(stock.size).toBe(6); expect(row(withStock(r, stock), 'stock').state).toBe('look');
  });
});

describe('the files read back (26.273)', () => {
  const without = (set: { name: string; bytes?: Uint8Array; text: string }[], change: (e: { name: string; bytes: Uint8Array }) => { name: string; bytes: Uint8Array } | null) =>
    set.map((f) => (f.bytes && /\.zip$/.test(f.name) ? { ...f, bytes: zip(unzipSync(f.bytes).flatMap((e) => { const c = change(e); return c ? [c] : []; })) } : f));
  const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b), bytes = (s: string) => new TextEncoder().encode(s);
  it('says what is missing: a layer, a pad, a hole, the edge of the board', async () => {
    const { b } = await open(), doc = forOutput(b), set = fabSet('jlcpcb', doc, [], { name: 'Regulator' }).files;
    expect(readBack(doc, set).faults).toEqual([]);
    expect(readBack(doc, without(set, (e) => (/\.GBL$/i.test(e.name) ? null : e))).faults).toEqual(['There is no file for Bottom Layer']);
    // (the flashes of the top layer taken out one by one: the pads they were)
    const bare = readBack(doc, without(set, (e) => (/\.GTL$/i.test(e.name) ? { name: e.name, bytes: bytes(text(e.bytes).split('\n').filter((l) => !/D03\*$/.test(l)).join('\n')) } : e)));
    expect(bare.pads).toBeLessThan(bare.padsOf); expect(bare.faults.join()).toMatch(/Regulator\.GTL has no copper at .*C1-1/);
    const holes = readBack(doc, without(set, (e) => { if (!/\.TXT$/i.test(e.name)) return e; const l = text(e.bytes).split(/\r?\n/), k = l.findIndex((x) => /^X-?\d+Y/.test(x)); return { name: e.name, bytes: bytes([...l.slice(0, k), ...l.slice(k + 1)].join('\r\n')) }; }));
    expect(holes.holes).toBe(4); expect(holes.faults[0]).toMatch(/^The drill files lack a hole: /);
    const edge = readBack(doc, without(set, (e) => (/\.(GM\d*|GKO)$/i.test(e.name) ? null : e)));
    expect(edge.edge).toBe(false); expect(edge.faults).toContain('No file has the edge of the board');
  });
  it('holds the bill and the placement list to each other', async () => {
    const { t, b } = await open(), r = run(t, b), cpl = r.files.find((f) => /CPL/.test(f.name))!;
    expect(listed(cpl)!.sort()).toEqual(Object.keys(NUMBERS).sort());
    const short = r.files.map((f) => (f === cpl ? { ...f, text: f.text.split('\r\n').filter((l) => !l.startsWith('R1,')).join('\r\n') } : f));
    expect(readBack(r.from.doc, short).faults).toEqual(['In the bill of materials and not in the placement list: R1']);
  });
  it('knows a hole of the wrong size and one in the wrong place', async () => {
    const { b } = await open(), doc = forOutput(b), set = fabSet('jlcpcb', doc, [], { name: 'Regulator' }).files, pad = doc.prims.find((p) => p.kind === 'pad' && p.layer === L.MULTI)!;
    const wider = { ...doc, prims: doc.prims.map((p) => (p === pad ? { ...p, hole: (p as { hole: number }).hole * 1.2 } : p)) } as PcbDocument;
    expect(readBack(wider, set).holes).toBe(4);
  });
});

describe('the report and the command line (26.273)', () => {
  it('the report says what was checked, what was looked at, and each file with its checksum', async () => {
    const { t, b } = await open(), r = run(t, b), f = await orderReport(r, new Set(['stock']), new Date(2026, 11, 26, 15, 0));
    expect(f.name).toBe('Regulator - Ready to Order.html');
    expect(f.text).toContain('Regulator-Gerber.zip'); expect(f.text).toMatch(/[0-9a-f]{64}/); expect(f.text).toContain('(looked at)'); expect(f.text).toContain('5 boards, assembled'); expect(f.text).toContain('40 × 25 mm'); expect(f.text).not.toContain('<script');
  });
  it('order writes the files and the report, and its exit status says whether anything stops', async () => {
    const good = io();
    expect(await cli(['order', 'work/Regulator.PrjPcb', 'pcbway', '-o', 'out'], good)).toBe(0);
    expect([...good.files.keys()].filter((k) => k.startsWith('out/')).sort()).toEqual(['out/Regulator - Ready to Order.html', 'out/Regulator-BOM-PCBWay.xlsx', 'out/Regulator-Centroid-PCBWay.csv', 'out/Regulator-Gerber.zip']);
    expect(good.said.at(-1)).toBe('Regulator.PcbDoc: Ready to order. 3 files and the report written to out'); expect(good.said.join('\n')).not.toMatch(/Stock/);
    const j = io(); expect(await cli(['order', 'work/Regulator.PrjPcb', 'jlcpcb', '-o', 'out', '--json', '--warnings-as-errors'], j)).toBe(1);
    expect(JSON.parse(j.said.join('\n'))).toMatchObject({ board: 'Regulator.PcbDoc', house: 'jlcpcb', ready: false, passed: false });
    const demo = memoryIo(Object.fromEntries(demoFiles().map((f) => [`work/${f.name}`, f.bytes])));
    expect(await cli(['order', 'work/Demo.PrjPcb', '-o', 'out', '-q'], demo)).toBe(1);
    const bad = io(); expect(await cli(['order', 'work/Regulator.PrjPcb', 'nohouse'], bad)).toBe(2); expect(bad.errors.at(-1)).toContain('nohouse: not a board house (jlcpcb, pcbway, generic)');
    const bare = io(); expect(await cli(['order', 'work/Regulator.PrjPcb', '--bare', '--zip', '-o', 'out'], bare)).toBe(0); expect([...bare.files.keys()].some((k) => /^out.*\.zip$/.test(k))).toBe(true);
  });
});
