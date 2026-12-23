import { describe, expect, it } from 'vitest';
import { againstSheets } from '../src/formats/boardSheets';
import { importProteus, takesProteus } from '../src/formats/proteus/import';
import { lengthOf, netOfName, readProteusLyt, stylesOf } from '../src/formats/proteus/lyt';
import { convertProteusPcb } from '../src/formats/proteus/pcb';
import { ProteusError } from '../src/formats/proteus/read';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { get, VIA } from '../src/formats/altium/pcbLayouts';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { L } from '../src/model/layers';
import type { PcbDocument, PcbPad, PcbRegion, PcbText, PcbVia } from '../src/model/pcb';
import { repourMany } from '../src/model/pcbEdit';
import { runDrc } from '../src/model/drc';
import { amplifier, timer } from './tools/proteus/samples';
import { lampBoard, writeLyt, type Board } from './tools/proteus/lyt';
import { writeDsn, writeProject } from './tools/proteus/write';

const MIL = 10_000;
const board = (b: Board, version = 230): PcbDocument => readPcbDoc(convertProteusPcb(readProteusLyt(writeLyt(b, version)), 'Lamp').bytes, 'Lamp.PcbDoc');
const at = (d: PcbDocument, p: { x: number; y: number }) => [Math.round((p.x - d.board.origin.x) / MIL), Math.round((p.y - d.board.origin.y) / MIL)];
const pad = (d: PcbDocument, ref: string, name: string) => d.prims.find((p): p is PcbPad => p.kind === 'pad' && (d.components[p.component]?.designator ?? '') === ref && p.name === name)!;
const netName = (d: PcbDocument, i: number) => d.nets[i]?.name ?? '';
const regions = (d: PcbDocument) => d.prims.filter((p): p is PcbRegion => p.kind === 'region');

describe('Proteus boards read (26.250)', () => {
  it('every form of the file, version by version, says the same', () => {
    const all = [200, 205, 214, 217, 221, 226, 230, 247, 107].map((v) => { const b = readProteusLyt(writeLyt(lampBoard(), v)); return { ...b, release: 0, version: 0, stack: [], packages: new Map([...b.packages].map(([k, p]) => [k, { ...p, lists: p.lists.slice(0, 4) }])) }; });
    for (const b of all) expect(b).toEqual(all[0]);
    const b = all[0]!;
    expect([b.parts.length, b.pads.length, b.drawings.length, b.dimensions.length, b.zones.length, b.vias.length, b.tracks.length, b.marks]).toEqual([6, 2, 7, 1, 2, 1, 4, 1]);
    expect(b.classes).toEqual([{ name: 'POWER', trace: 'T30', via: 'V50C' }, { name: 'SIGNAL', trace: 'DEFAULT', via: 'DEFAULT' }]);
    expect(b.clearances[1]).toEqual({ name: 'POWER-TOP', layer: 0, cls: 'POWER', pad: 40_640, padTrace: 40_640, trace: 40_640, graphics: 38_100, edge: 38_100 });
    expect(b.zones[0]!.regions[0]!.holes).toHaveLength(1);
    // A version not seen is tried as each of the forms
    for (const [v, as] of [[211, 214], [218, 217], [203, 200], [240, 230], [250, 247]] as const) { const bytes = writeLyt(lampBoard(), as); bytes[0x14] = v; expect(readProteusLyt(bytes).tracks).toHaveLength(4); }
  });

  it('pad and trace styles, their units and names', () => {
    const { pads, traces } = stylesOf(';PS\nA,B,CPAD,40th,40th,0.5mm,5th,10th,1,0,0\nP,PSMPAD,3,4,0,5th,0,0\n+ 0,0\n+ 1mm,0\n+ 0,500um\nS,STACK,HOLE,30th,0\n+ A\n+ <NONE>\n*\n;TS\nW,1,20th\n*\n');
    expect(pads[0]).toMatchObject({ name: 'A,B', kind: 'round', w: 101_600, hole: 50_000, guard: 12_700, flags: 1 });
    expect(pads[1]).toMatchObject({ kind: 'poly', flags: 4, guard: 12_700, pts: [{ x: 0, y: 0 }, { x: 100_000, y: 0 }, { x: 0, y: 50_000 }] });
    expect(pads[2]).toMatchObject({ hole: 76_200, layers: ['A', ''] });
    expect(traces).toEqual([{ name: 'W,1', width: 50_800 }]);
    expect([lengthOf('0.1in'), lengthOf('12nm'), lengthOf('-3th'), lengthOf('x')]).toEqual([254_000, 1, -7620, 0]);
    expect(netOfName('VCC/VDD=POWER')).toEqual({ name: 'VCC/VDD', cls: 'POWER' });
  });

  it('pads of every kind where the board has them, on their side and with their nets', () => {
    const d = board(lampBoard()), p = (r: string, n: string) => pad(d, r, n);
    expect(p('U1', '1')).toMatchObject({ layer: L.MULTI, hole: 30 * MIL, top: { w: 60 * MIL, h: 60 * MIL, shape: 'rect' } });
    // Rounded by 12 of its 60: 40 % of half its shorter side
    expect(p('U1', '2').top).toMatchObject({ h: 100 * MIL, shape: 'roundrect', cornerPct: 40 });
    expect(p('R1', '2')).toMatchObject({ layer: L.TOP, rotation: 90, hole: 0 });
    // Turned over left to right, then by a quarter: its first pad stands above the second
    expect(p('R2', '1').layer).toBe(L.BOTTOM);
    expect([at(d, p('R2', '1').at), at(d, p('R2', '2').at)]).toEqual([[600, 1140], [600, 1060]]);
    // A slot in a pad that is longer on the outer layers than within
    expect(p('C1', '2')).toMatchObject({ top: { w: 80 * MIL, h: 120 * MIL }, slot: { rotation: 90 } });
    expect(Math.round((p('C1', '2').slot!.length * 25.4) / MIL)).toBe(2000);
    // A hole alone; a spot on the far side without paste
    expect(p('D1', '3')).toMatchObject({ layer: L.MULTI, hole: 30 * MIL, plated: false });
    expect(p('D1', '4').layer).toBe(L.BOTTOM);
    // Pads of a shape of their own have it as regions: copper, mask and paste
    expect(regions(d).filter((r) => r.padShape !== undefined).map((r) => r.layer).sort((a, b) => a - b)).toEqual([L.TOP, L.TOP, L.TOP_PASTE, L.TOP_PASTE, L.TOP_SOLDER, L.TOP_SOLDER]);
    expect([netName(d, p('U1', '4').net), netName(d, p('R1', '1').net), netName(d, p('X9', '2').net)]).toEqual(['VCC/VDD', 'N00004', '']);
    expect(d.prims.filter((q) => q.kind === 'pad' && q.component === 0xffff).map((q) => at(d, (q as PcbPad).at))).toEqual([[200, 100], [2100, 1500]]);
  });

  it('a pad with its copper on one side keeps its hole', () => {
    const b = lampBoard();
    b.pads.push({ at: [1500, 1500], style: 'C-60-30', on: 15, pin: 'B' });
    const q = board(b).prims.find((p): p is PcbPad => p.kind === 'pad' && p.name === 'B')!;
    expect(q).toMatchObject({ layer: L.MULTI, hole: 30 * MIL, top: { w: 30 * MIL }, bot: { w: 60 * MIL } });
  });

  it('vias, tracks, the stack-up and layer names', () => {
    const d = board(lampBoard(2)), vias = d.prims.filter((p): p is PcbVia => p.kind === 'via');
    expect(d.board.copperStack).toEqual([L.TOP, L.MID1, L.MID1 + 1, L.BOTTOM]);
    expect(d.board.layerNames.get(L.MID1)).toBe('Supply');
    expect(vias.map((v) => [v.diameter / MIL, v.hole / MIL, v.layerStart, v.layerEnd])).toEqual([[50, 25, L.TOP, L.BOTTOM], [40, 20, L.TOP, L.MID1]]);
    // The first is of a style that is covered by the mask
    const rec = d.streams.get('Vias6')!.records.map((r) => r.subs[0]!);
    expect(rec.map((r) => get(r, VIA.maskMode) === 2 && get(r, VIA.maskTop) === -50 * MIL)).toEqual([true, false]);
    const wide = d.prims.filter((p) => p.kind === 'track' && p.net !== 0xffff && p.component === 0xffff && p.polygon === 0xffff).map((p) => (p as { width: number }).width / MIL);
    expect([...new Set(wide)].sort((a, b) => a - b)).toEqual([10, 20, 30]);
    // A board of before the stack-up was in the file has the inner layers something is on
    const old = lampBoard(2);
    expect(board(old, 205).board.copperStack).toEqual([L.TOP, L.MID1, L.BOTTOM]);
  });

  it('the edge is the board shape, a closed piece inside it a cut-out', () => {
    const d = board(lampBoard());
    expect(d.board.vertices).toHaveLength(5);
    const arc = d.board.vertices.find((v) => v.arc)!.arc!;
    expect(Math.round(arc.r / MIL)).toBe(100);
    expect(regions(d).filter((r) => r.boardCutout)).toHaveLength(1);
    // An edge in pieces that do not meet is said, and drawn
    const open = lampBoard();
    open.drawings = open.drawings.filter((x) => x.on !== 28);
    open.drawings.push({ on: 28, shape: { line: [[100, 200], [2300, 200]] } });
    const r = convertProteusPcb(readProteusLyt(writeLyt(open)), 'Lamp');
    expect(r.warnings.join('\n')).toMatch(/edge is not closed/);
  });

  it('texts read as Proteus prints them, those of the far side from below', () => {
    const d = board(lampBoard()), texts = d.prims.filter((p): p is PcbText => p.kind === 'text'), t = (s: string) => texts.find((x) => x.text === s)!;
    // Capitals of 0.604 of the height
    expect(Math.round(t('LAMP 1').height / MIL)).toBe(60);
    expect(t('BELOW')).toMatchObject({ layer: L.BOTTOM_OVERLAY, mirrored: true });
    expect(t('R2')).toMatchObject({ layer: L.BOTTOM_OVERLAY, mirrored: true });
    expect([t('10k').hidden, t('KTIM8').hidden]).toEqual([false, true]);
    expect(texts.map((x) => x.text)).toContain('2200th');
  });

  it('zones are pours with their gaps and reliefs, an empty one a cutout', () => {
    const d = board(lampBoard());
    expect(d.polygons).toHaveLength(1);
    const poured = regions(d).filter((r) => r.polygon === 0);
    expect(poured.length).toBeGreaterThan(0);
    expect(regions(d).filter((r) => r.regionKind === 1 && r.layer === L.TOP)).toHaveLength(1);
    const rule = (n: RegExp) => d.rules.filter((r) => n.test(r.bag.get('NAME') ?? '')).map((r) => r.bag);
    expect(rule(/^Clearance_Zones/)[0]!.get('GAP')).toBe('0.3048mm');
    expect(rule(/^Clearance$/)[0]!.get('GAP')).toBe('0.1778mm');
    expect(rule(/^Clearance_Pads$/)[0]!.get('GAP')).toBe('0.254mm');
    expect(rule(/^Clearance_POWER-TOP$/)[0]!.get('SCOPE1EXPRESSION')).toBe("InNetClass('POWER') and OnTopLayer");
    expect(rule(/^PolygonConnect$/)[0]!.get('RELIEFCONDUCTORWIDTH')).toBe('0.381mm');
    expect(rule(/^Width_POWER$/)[0]!.get('PREFEREDWIDTH')).toBe('0.762mm');
    expect(rule(/^SolderMaskExpansion$/)[0]!.get('EXPANSION')).toBe('0.127mm');
    // Nothing of the pour stands inside a gap
    expect(runDrc(d).violations.filter((v) => /Clearance_Zones/.test(JSON.stringify(v)))).toEqual([]);
  });

  it('a footprint library, with heights and bodies, from the packages placed', () => {
    const r = convertProteusPcb(readProteusLyt(writeLyt(lampBoard())), 'Lamp');
    expect(r.footprints.map((f) => f.name).sort()).toEqual(['0805', 'CAP10', 'DIL08', 'LAMP']);
    expect(r.footprints.find((f) => f.name === 'DIL08')).toMatchObject({ description: 'Eight pins in two lines', height: '140mil' });
    expect(readPcbDoc(r.bytes, 'x').prims.filter((p) => p.kind === 'body')).toHaveLength(4);
  });

  it('sheets and board are one project, the nets named as on the sheets', async () => {
    const r = await importProteus([{ path: 'Lamp.pdsprj', bytes: writeProject(timer(), 847, [{ name: 'ROOT.LYT', bytes: writeLyt(lampBoard()) }]) }]);
    const docs = r.projects[0]!.documents, d = readPcbDoc(docs.find((x) => x.name === 'Lamp.PcbDoc')!.bytes, 'x');
    expect(docs.map((x) => x.name)).toEqual(['Lamp.SchDoc', 'Lamp.PcbDoc', 'Lamp.SchLib', 'Lamp.PcbLib']);
    expect(d.nets.map((n) => n.name).filter(Boolean).sort()).toEqual(['GND', 'NetR1_1', 'OUT', 'TRIG', 'VCC/VDD']);
    expect(readPcbLib(docs.find((x) => x.name === 'Lamp.PcbLib')!.bytes, 'x').footprints).toHaveLength(4);
    const say = r.messages.map((m) => `${m.level}: ${m.message}`).join('\n');
    expect(say).toMatch(/info: Its board: 2 copper layers, 6 parts, 22 pads, 1 via/);
    expect(say).toMatch(/1 part on the board only: X9/);
    expect(say).toMatch(/1 part on the sheets only: U2/);
    expect(say).not.toMatch(/another net/);
    // An empty board, as every project has from its start, is not made a document
    const none: Board = { ...lampBoard(), parts: [], pads: [], drawings: [], zones: [], vias: [], tracks: [], dimensions: [], marks: 0 };
    const e = await importProteus([{ path: 'Lamp.pdsprj', bytes: writeProject(timer(), 847, [{ name: 'ROOT.LYT', bytes: writeLyt(none) }]) }]);
    expect(e.projects[0]!.documents.map((x) => x.name)).toEqual(['Lamp.SchDoc', 'Lamp.SchLib']);
  });

  it('a board alone, and a board beside a schematic of its name', async () => {
    expect(takesProteus('a.lyt', 'PCB LAYOUT FILE')).toBe(true);
    expect(takesProteus('a.lyt', 'something else')).toBe(false);
    const lyt = { path: 'work/Lamp.LYT', bytes: writeLyt(lampBoard(), 205) };
    const one = await importProteus([lyt]);
    expect(one.projects[0]!.documents.map((x) => x.name)).toEqual(['Lamp.PcbDoc', 'Lamp.PcbLib']);
    const two = await importProteus([lyt, { path: 'work/Lamp.DSN', bytes: writeDsn(timer(), 750) }, { path: 'work/Amp.DSN', bytes: writeDsn(amplifier(), 750) }]);
    expect(two.projects.map((p) => p.name).sort()).toEqual(['Amp', 'Lamp']);
    expect(two.projects.find((p) => p.name === 'Lamp')!.documents.map((x) => x.name)).toContain('Lamp.PcbDoc');
    // A board of Proteus 7 is said to be one; with a schematic, that is read all the same
    const old = writeLyt(lampBoard(), 200);
    old[0x11] = 750 & 255; old[0x12] = 750 >> 8;
    expect((await importProteus([{ path: 'Old.LYT', bytes: old }])).messages[0]!.message).toMatch(/a board of Proteus 7\.5: open and save it in Proteus 8/);
    const both = await importProteus([{ path: 'Old.LYT', bytes: old }, { path: 'Old.DSN', bytes: writeDsn(timer(), 750) }]);
    expect(both.projects).toHaveLength(1);
    expect(both.messages.some((m) => m.level === 'warn' && /Its board was not read/.test(m.message))).toBe(true);
  });

  it('what differs between board and sheets', () => {
    const b = new Map([['R1.1', 'A'], ['R1.2', 'B'], ['R2.1', 'A'], ['R2.2', 'A'], ['R3.1', '#1'], ['C1.1', ''], ['X.1', 'A']]);
    const s = new Map([['R1.1', 'IN'], ['R1.2', 'GND'], ['R2.1', 'IN'], ['R2.2', 'GND'], ['C1.1', 'IN']]);
    expect(againstSheets(b, s, new Set(['R1', 'R2', 'R3', 'C1', 'C2']))).toEqual(['1 part on the board only: X', '1 part on the sheets only: C2', '2 pads on another net on the board than on the sheets: R2.2, C1.1']);
  });

  it('a damaged board is said to be one, whatever is wrong with it', () => {
    const good = writeLyt(lampBoard(2));
    let seed = 7, bad = 0;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let i = 0; i < 300; i++) {
      const b = good.slice(0, i % 3 ? good.length : rnd(good.length));
      for (let k = 1 + rnd(4); k > 0; k--) b[0x120 + rnd(Math.max(1, b.length - 0x120))] = rnd(256);
      try { readProteusLyt(b); } catch (e) { bad++; if (!(e instanceof ProteusError)) throw e; }
    }
    expect(bad).toBeGreaterThan(50);
  }, 60_000);
});

describe('a pour with its necks removed (26.250)', () => {
  it('keeps its clearance where a neck was cut', () => {
    // A via on the corner of a track takes the point off the copper inside the corner: a piece narrower than the neck,
    // which came back when the copper was grown again
    const b = lampBoard();
    b.tracks = [{ on: 15, style: 'T20', net: 'TRIG', pts: [[1000, 1500], [1000, 1000], [1600, 1000]] }];
    b.padStyles = [...b.padStyles, 'V45,CVIA,45th,45th,20th,5th,20th,0,0,0'];
    b.parts = []; b.vias = [{ at: [1000, 1000], style: 'V45', net: 'TRIG' }]; b.zones = b.zones.slice(0, 1);
    b.pads.push({ at: [1400, 1400], style: 'C-60-30', on: 'all', net: 'GND=POWER' });
    const d = board(b);
    repourMany(d, [0], true).apply();
    expect(regions(d).some((r) => r.polygon === 0)).toBe(true);
    // 22.5 and 12 from the via's middle
    const c = { x: d.board.origin.x + 900 * MIL, y: d.board.origin.y + 800 * MIL }, near = Math.min(...regions(d).filter((r) => r.polygon === 0).flatMap((r) => [...r.outline, ...r.holes.flat()]).map((q) => Math.hypot(q.x - c.x, q.y - c.y)));
    expect(near / MIL).toBeGreaterThan(34.4);
    expect(runDrc(d).violations.filter((v) => /Polygon Region/.test(JSON.stringify(v)))).toEqual([]);
  });
});
