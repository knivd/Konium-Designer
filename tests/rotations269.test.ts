/**
 * 26.269, R33: assembly. A part's turn in a house's placement file, from where its footprint's zero
 * is to where the house's is; boards turned by half in a panel.
 */
import { describe, expect, it } from 'vitest';
import { demoPcbDoc, demoFiles } from '../src/formats/synthetic/demo';
import { readPcbDoc, writePcbDoc } from '../src/formats/altium/pcbdoc';
import { ROTATIONS_KEY, boardRotations, footprintPads, footprintTurns, footprintZero, rotationsFor, tapeZero, withRotations } from '../src/model/partRotations';
import { fabSet } from '../src/model/fabSets';
import { starterPcbLib } from '../src/model/starter/library';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { buildPanel, onCell, panelPlan, panelSetup, panelSummary } from '../src/model/panel';
import { runDrc } from '../src/model/drc';
import { moveComponent } from '../src/model/pcbEdit';
import { editBoard } from '../src/model/pcbBoard';
import type { PcbDocument, PcbPad, PcbRegion } from '../src/model/pcb';
import { L } from '../src/model/layers';
import { mm } from '../src/core/units';
import { cli } from '../src/cli/run';
import { memoryIo } from '../src/cli/io';

const board = () => readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
type Pt = { name: string; x: number; y: number; w: number; h: number };
/** Pads of a package with pin 1 at the upper left: `n` pins down two sides (or round four). */
const dual = (n: number, pitch = mm(1.27), across = mm(5.4)): Pt[] => Array.from({ length: n }, (_, i) => { const half = n / 2, left = i < half, k = left ? i : n - 1 - i; return { name: String(i + 1), x: left ? -across / 2 : across / 2, y: ((half - 1) / 2 - k) * pitch, w: mm(1.5), h: mm(0.6) }; });
const quad = (n: number, pitch = mm(0.5), across = mm(8)): Pt[] => Array.from({ length: n }, (_, i) => {
  const q = n / 4, s = Math.floor(i / q), u = ((q - 1) / 2 - (i % q)) * pitch, long = mm(1.4), wide = mm(0.3);
  return [{ x: -across / 2, y: u, w: long, h: wide }, { x: -u, y: -across / 2, w: wide, h: long }, { x: across / 2, y: -u, w: long, h: wide }, { x: u, y: across / 2, w: wide, h: long }].map((p) => ({ name: String(i + 1), ...p }))[s]!;
});
const sot23: Pt[] = [{ name: '1', x: -mm(1), y: mm(0.95), w: mm(1), h: mm(0.6) }, { name: '2', x: -mm(1), y: -mm(0.95), w: mm(1), h: mm(0.6) }, { name: '3', x: mm(1), y: 0, w: mm(1), h: mm(0.6) }];
const two = (a = '1', b = '2'): Pt[] => [{ name: a, x: -mm(1), y: 0, w: mm(1), h: mm(1.2) }, { name: b, x: mm(1), y: 0, w: mm(1), h: mm(1.2) }];
const turned = (l: Pt[], deg: number): Pt[] => { const c = Math.round(Math.cos((deg * Math.PI) / 180)), s = Math.round(Math.sin((deg * Math.PI) / 180)); return l.map((p) => ({ name: p.name, x: p.x * c - p.y * s, y: p.x * s + p.y * c, w: s ? p.h : p.w, h: s ? p.w : p.h })); };

describe('a footprint\'s zero, from its pads', () => {
  it('any package drawn at any quarter turn', () => {
    const heat = (l: Pt[]): Pt[] => [...l, { name: String(l.length + 1), x: 0, y: 0, w: mm(3), h: mm(3) }];
    for (const [name, pads, plan] of [['SOIC-8', dual(8), 'rows'], ['TSSOP-20 with a heat pad', heat(dual(20, mm(0.65))), 'rows'], ['TQFP-32', quad(32, mm(0.8)), 'quad'], ['a QFN with a heat pad', heat(quad(32)), 'quad'], ['SOT-23', sot23, 'rows'],
      ['SOT-23-5', dual(6, mm(0.95), mm(2.6)).filter((p) => p.name !== '5').map((p) => (p.name === '6' ? { ...p, name: '5' } : p)), 'rows'], ['two pins', two(), 'two'], ['SOP-4', dual(4, mm(2.54), mm(6.4)), 'rows']] as [string, Pt[], string][]) {
      for (const deg of [0, 90, 180, 270]) { const z = footprintZero(turned(pads, deg)); expect([name, deg, z.turn, z.plan]).toEqual([name, deg, deg, plan]); }
    }
  });
  it('pins that are no numbers; a grid of balls; nothing said where the pads do not say', () => {
    expect(footprintZero(two('K', 'A')).turn).toBe(0); expect(footprintZero(two('A', 'K')).turn).toBe(180); expect(footprintZero(two('+', '-')).turn).toBe(0);
    expect(footprintZero(two('X', 'Y')).turn).toBeNull();
    const ball = (r: number, c: number): Pt => ({ name: `${'ABCD'[r]}${c + 1}`, x: (c - 1.5) * mm(0.8), y: (1.5 - r) * mm(0.8), w: mm(0.4), h: mm(0.4) });
    const bga = Array.from({ length: 16 }, (_, i) => ball(Math.floor(i / 4), i % 4));
    for (const deg of [0, 90, 180, 270]) expect(footprintZero(turned(bga, deg)).turn).toBe(deg);
    // A connector's one row, and numbers that run the other way round
    expect(footprintZero(Array.from({ length: 6 }, (_, i) => ({ name: String(i + 1), x: i * mm(2.54), y: 0, w: mm(1.7), h: mm(1.7) }))).turn).toBeNull();
    expect(footprintZero(dual(8).map((p) => ({ ...p, x: -p.x }))).turn).toBeNull();
    expect(footprintZero([]).turn).toBeNull();
  });
  it('what is known of the way packages lie in their tape, and what is not', () => {
    const t = (pads: Pt[], name: string, ref = 'U1') => tapeZero(footprintZero(pads), name, ref);
    expect(t(dual(8), 'SOIC-8')!.zero).toBe(90); expect(t(quad(32, mm(0.8)), 'TQFP-32')!.zero).toBe(90); expect(t(sot23, 'SOT-23', 'Q1')!.zero).toBe(180);
    expect(t(two(), 'CP_EIA-3216-18', 'C1')!.zero).toBe(180); expect(t(two(), '0805', 'C1')!.zero).toBe(0); expect(t(two(), '0402', 'R7')!.zero).toBe(0);
    expect(t(two('K', 'A'), 'LED0603', 'D1')!.zero).toBe(0); expect(t(two(), 'C_1206_3216Metric', 'C1')!.zero).toBe(0); expect(t(dual(6, mm(0.95), mm(2.8)), 'TSOT-23-6', 'U1')!.zero).toBe(180); expect(t(dual(6, mm(0.65), mm(2)), 'SOT-363', 'Q1')!.zero).toBe(180);
    for (const [pads, name, ref] of [[quad(32), 'QFN-32', 'U1'], [dual(8), 'WSON-8', 'U1'], [two(), 'LED0603', 'D1'], [two(), 'MY-CAP', 'C1'], [dual(6, mm(0.95), mm(2.6)), 'SOT-23-6', 'U1'], [dual(6, mm(0.95), mm(2.6)), 'SOT-26', 'U1'], [dual(6, mm(0.95), mm(2.6)), 'SOT95P280X145-6N', 'U1'], [dual(8, mm(0.5), mm(3)), 'VSSOP-8', 'U1'], [dual(4), 'SOP-4', 'U1']] as [Pt[], string, string][]) expect(t(pads, name, ref), name).toBeNull();
  });
});

describe('the starter library\'s own footprints', () => {
  it('its polarised capacitors are turned, its chips are not, its ICs are, and none is taken for another kind', () => {
    const lib = readPcbLib(starterPcbLib().bytes, 'Starter.PcbLib').footprints;
    const say = (name: string, ref: string) => { const f = lib.find((x) => x.name === name)!, z = footprintZero(f.prims.filter((p): p is PcbPad => p.kind === 'pad').map((p) => ({ name: p.name, x: p.at.x, y: p.at.y, w: p.top.w, h: p.top.h }))), t = tapeZero(z, name, ref); return t && z.turn !== null ? (z.turn - t.zero + 360) % 360 : t ? t.as : null; };
    expect(lib.length).toBeGreaterThan(100);
    for (const f of lib) {
      if (/^CAP(MP|AE)/.test(f.name)) expect(say(f.name, 'C1'), f.name).toBe(180);
      if (/^CAPC/.test(f.name)) expect(say(f.name, 'C1'), f.name).toBe(0);
      if (/^(SOIC|TSSOP|SSOP|TQFP|LQFP)-/.test(f.name)) expect(say(f.name, 'U1'), f.name).toBe(270);
      if (/^SOT-2[568]$/.test(f.name)) expect(say(f.name, 'U1'), f.name).toBeNull();
      if (/^SOT-(23|223|89)$/.test(f.name)) expect(say(f.name, 'Q1'), f.name).toBe(180);
    }
  });
});

describe('the turns in a placement file', () => {
  const cpl = (d: PcbDocument, house = 'jlcpcb') => { const r = fabSet(house, d, [], { name: 'Demo' }); const text = r.files.find((f) => /CPL|Centroid|Pick Place/.test(f.name))!.text; return { rows: text.split('\r\n').filter(Boolean).map((l) => l.replace(/"/g, '').split(',')), notes: r.notes }; };
  const rot = (d: PcbDocument, ref: string, house = 'jlcpcb') => { const { rows } = cpl(d, house), head = rows.findIndex((r) => r[0] === 'Designator'), at = rows[head]!.indexOf('Rotation'); return Number(rows.find((r) => r[0] === ref)![at]); };
  it('JLCPCB\'s from the tape, the others as on the board, unless the board says otherwise', () => {
    const d = board(), u = d.components.findIndex((c) => c.designator === 'U1');
    expect(footprintZero(footprintPads(d, u)).turn).toBe(90);   // (the demo's SOT-223 is drawn with its pins below)
    expect(rot(d, 'U1')).toBe(270); expect(rot(d, 'C1')).toBe(0); expect(rot(d, 'U1', 'pcbway')).toBe(0); expect(rot(d, 'U1', 'generic')).toBe(0);
    const notes = cpl(d).notes.join('\n');
    expect(notes).toMatch(/JLCPCB: 1 part turned in the placement list, from the footprint's zero to the way it lies in its tape \(U1\)/);
    expect(notes).toMatch(/left as drawn, the zero not being known \(J1\): look at it in the house's placement preview/);
    // Turned on the board and taken underneath: the part's own turn goes the other way there
    moveComponent(d, u, { x: 0, y: 0 }, 90).apply(); expect(rot(d, 'U1')).toBe(0);
    const b = board(); moveComponent(b, u, { x: 0, y: 0 }, 0, { mirror: true, flip: true }).apply();
    expect(b.components[u]!.layer).toBe(L.BOTTOM);
    expect(footprintZero(footprintPads(b, u)).turn).toBe(90);
    // JLCPCB takes it as seen from below: upright there, only its own turn is left; the others take it from above
    expect(b.components[u]!.rotation).toBe(180); expect(rot(b, 'U1')).toBe(270); expect(rot(b, 'U1', 'pcbway')).toBe(180);
    moveComponent(b, u, { x: 0, y: 0 }, 90).apply(); expect(rot(b, 'U1')).toBe(180);
  });
  it('a footprint that capacitors and a diode share: the diode is asked about, the capacitors have no way round', () => {
    const d = board(); d.components.find((c) => c.designator === 'C2')!.designator = 'D1';
    expect(footprintTurns(d, { zero: 'tape', turns: {} }).find((t) => t.footprint === '0805')).toMatchObject({ designators: ['C1', 'D1'], turn: 0, from: 'unknown', ask: ['D1'], why: 'Not known for D1' });
    expect(cpl(d).notes.join('\n')).toMatch(/left as drawn, the zero not being known \(D1, J1\)/);
  });
  it('a zero and a turn set for a house are kept in the board, and taken from a file as far as they make sense', () => {
    const d = board(), v = withRotations(d, 'pcbway', { zero: 'lower', turns: { 'SOT-223': 45 } })!;
    editBoard(d, (b) => b.set(ROTATIONS_KEY, v)).apply();
    const e = readPcbDoc(writePcbDoc(d), 'Demo.PcbDoc');
    expect(boardRotations(e, 'pcbway')).toEqual({ zero: 'lower', turns: { 'SOT-223': 45 } }); expect(boardRotations(e, 'jlcpcb')).toEqual({ zero: 'tape', turns: {} });
    expect(rot(e, 'U1', 'pcbway')).toBe(45);
    expect(footprintTurns(e, { zero: 'lower', turns: {} }).find((t) => t.footprint === 'SOT-223')).toMatchObject({ turn: 0, from: 'none' });
    expect(footprintTurns(e, { zero: 'upper', turns: {} }).find((t) => t.footprint === 'SOT-223')).toMatchObject({ turn: 90, from: 'found', designators: ['U1'] });
    expect(withRotations(e, 'pcbway', { zero: 'board', turns: {} })).toBeNull();
    for (const bad of ['nonsense', '{"jlcpcb":5}', '{"jlcpcb":{"zero":"x","turns":{"a":"b","c":1e999,"SOT-223":-90}}}']) { editBoard(e, (b) => b.set(ROTATIONS_KEY, bad)).apply(); expect(boardRotations(e, 'jlcpcb').zero).toBe('tape'); }
    expect(boardRotations(e, 'jlcpcb').turns).toEqual({ 'SOT-223': 270 });
    expect(rotationsFor(e, footprintTurns(e, boardRotations(e, 'jlcpcb')))(e.components.findIndex((c) => c.designator === 'U1'))).toBe(270);
  });
});

describe('boards turned by half in a panel', () => {
  it('every other row, column or board; nothing moves but round the middle of its own place', () => {
    const d = board(), turnedIn = (turn: 'rows' | 'columns' | 'boards' | 'none') => panelPlan(d, panelSetup('jlcpcb', { columns: 3, rows: 2, turn })).cells.map((c) => (c.turned ? 1 : 0)).join('');
    expect([turnedIn('none'), turnedIn('rows'), turnedIn('columns'), turnedIn('boards')]).toEqual(['000000', '000111', '010010', '010101']);
    const p = panelPlan(d, panelSetup('jlcpcb', { turn: 'boards' })), b = p.board;
    expect(onCell(b, p.cells[1]!, { x: b.minX, y: b.minY })).toEqual({ x: b.maxX + p.cells[1]!.x, y: b.maxY + p.cells[1]!.y });
    expect(panelSummary(panelSetup('jlcpcb', { turn: 'boards' }), p)).toMatch(/^4 boards \(2 x 2, 2 of them turned by 180 degrees\)/);
  });
  it('the panel made: a turned copy is the board turned, its parts\' rotations and its copper too, and it passes the rules as the board does', () => {
    const src = board(), kinds = (x: PcbDocument) => [...new Set(runDrc(x).violations.map((v) => v.kind))].sort();
    const d = readPcbDoc(writePcbDoc(src), 'Demo-Panel.PcbDoc'), plain = readPcbDoc(writePcbDoc(src), 'Demo-Panel.PcbDoc');
    buildPanel(plain, panelSetup('jlcpcb', { columns: 2, rows: 1 }));
    const { plan } = buildPanel(d, panelSetup('jlcpcb', { columns: 2, rows: 1, turn: 'columns' })), cell = plan.cells[1]!;
    expect(cell.turned).toBe(true);
    const u = d.components.filter((c) => c.designator === 'U1'); expect(u.length).toBe(2);
    expect(u[1]!.rotation).toBe((u[0]!.rotation + 180) % 360);
    const at = onCell(plan.board, cell, u[0]!.at); expect(Math.hypot(u[1]!.at.x - at.x, u[1]!.at.y - at.y)).toBeLessThan(2);
    const pads = (i: number) => d.prims.filter((p): p is PcbPad => p.kind === 'pad' && p.component === u[i]!.index).map((p) => ({ n: p.name, at: p.at }));
    for (const p of pads(0)) { const q = pads(1).find((x) => x.n === p.n)!, w = onCell(plan.board, cell, p.at); expect(Math.hypot(q.at.x - w.x, q.at.y - w.y), p.n).toBeLessThan(3); }
    // Its pour: the definition and the copper
    const [a, z] = d.polygons; const turnedOutline = a!.outline.map((p) => onCell(plan.board, cell, p));
    expect(z!.outline.every((p) => turnedOutline.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 5))).toBe(true);
    const copper = (i: number) => d.prims.filter((p): p is PcbRegion => p.kind === 'region' && p.polygon === i); expect(copper(1).length).toBe(copper(0).length);
    expect(kinds(d)).toEqual(kinds(plain));
    expect(kinds(readPcbDoc(writePcbDoc(d), 'x.PcbDoc'))).toEqual(kinds(d));
  });
  it('from the command line: panel --turn boards', async () => {
    const io = memoryIo(Object.fromEntries(demoFiles().map((f) => [`work/${f.name}`, f.bytes])));
    expect(await cli(['panel', 'work/Demo.PrjPcb', 'jlcpcb', '--turn', 'boards'], io)).toBe(0);
    expect(await cli(['panel', 'work/Demo.PrjPcb', 'jlcpcb', '--turn', 'sideways'], io)).toBe(2);
  });
});

