/**
 * 26.279: the Component Builder's pins of the length asked for, its symbols and footprints centred on their reference point,
 * and what the designer asks in their own words: sent with both jobs, done, and said to be. The green handles that shapes are
 * reshaped by, in symbols, on sheets, in footprints and on boards. And what the first designs a model made showed of Prompt
 * to Gerbers: a net named twice, an input named and led nowhere, a supply that is a range.
 *
 * No model is called: the answers are stand-ins.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec2 } from '../src/core/geom';
import { SCH_UNIT } from '../src/core/units';
import { demoPcbDoc } from '../src/formats/synthetic/demo';
import { PropertyBag } from '../src/formats/altium/props';
import { MAX_ASK, PACKAGE, PINS, type PackageInput, type PinsInput, type PinsRead, type SymbolPin } from '../src/ai/jobs';
import { readAllPins } from '../src/ai/pinsRead';
import { buildFootprint } from '../src/ai/footprint';
import { PIN_LENGTH, buildSymbol } from '../src/ai/symbol';
import { newSymbolDraft, shapeOf } from '../src/app/dialogs/AiSymbol';
import { decodePrim, readPcbDoc } from '../src/formats/altium/pcbdoc';
import { SR, deriveObject } from '../src/model/sch';
import { boxGrips, gripsOf, moveBoxGrip, moveGrip } from '../src/model/schGrips';
import { EDGE, isShaped, moveShapeGrip, shapeGrips, type Shaped } from '../src/model/pcbGrips';
import { compose, type Ask } from '../src/design/compose';
import { EXAMPLES } from '../src/design/examples';
import { loadBlockParts } from '../src/design/parts';

const pin = (number: string, name: string, type: SymbolPin['type'], more: Partial<SymbolPin> = {}): SymbolPin => ({ number, name, type, activeLow: false, group: '', description: '', ...more });
const BUFFER: PinsRead = { kind: 'ic', prefix: 'U', pages: [1], notes: '', pins: [pin('1', 'OE', 'input', { activeLow: true }), pin('2', 'A', 'input'), pin('3', 'GND', 'ground'), pin('4', 'Y', 'hiz'), pin('5', 'VCC', 'power')] };
const rectOf = (made: ReturnType<typeof buildSymbol>, k = 0) => made.bags.filter((b) => b.int('RECORD', -1) === SR.RECTANGLE).map((b, i) => deriveObject(b, i))[k] as Extract<ReturnType<typeof deriveObject>, { kind: 'rect' }>;
const pinsOf = (made: ReturnType<typeof buildSymbol>) => new Map(made.bags.filter((b) => b.int('RECORD', -1) === SR.PIN).map((b, i) => { const o = deriveObject(b, i) as Extract<ReturnType<typeof deriveObject>, { kind: 'pin' }>; return [o.designator, o] as const; }));

describe('a symbol centred on its reference point, its pins as long as asked (26.279)', () => {
  it('its body lies evenly about the reference point, whatever its pins, with every pin on the 100 mil grid', () => {
    for (let n = 2; n <= 41; n++) for (const kind of ['ic', 'connector'] as const) {
      const types: SymbolPin['type'][] = ['input', 'output', 'io', 'power', 'ground'];
      const made = buildSymbol({ kind, prefix: 'U', pins: Array.from({ length: n }, (_, i) => pin(String(i + 1), `P${i}`, types[(i * 7) % 5]!)) }, { name: 'X' });
      const r = rectOf(made);
      expect([r.a.x + r.b.x, r.a.y + r.b.y].map(Math.abs), `${n} ${kind}`).toEqual([0, 0]);
      for (const p of pinsOf(made).values()) expect([p.at.x, p.at.y].map((v) => Math.abs(v % (10 * SCH_UNIT)))).toEqual([0, 0]);
    }
  });
  it('200 mil pins to begin with, and any length asked; the pins move with nothing else', () => {
    const at = (len?: number) => [...pinsOf(buildSymbol(BUFFER, { name: 'X', pinLength: len })).values()];
    expect(PIN_LENGTH).toBe(200);
    expect(at().every((p) => p.length === 20 * SCH_UNIT)).toBe(true);
    for (const len of [10, 15, 30, 40]) expect(at(len).map((p) => [p.designator, p.at.x, p.at.y, p.length])).toEqual(at().map((p) => [p.designator, p.at.x, p.at.y, len * SCH_UNIT]));
  });
  it('a pin goes on the side and in the row the designer asked for; the others keep their places round it', () => {
    const asked = { ...BUFFER, pins: BUFFER.pins.map((p) => (p.name === 'VCC' ? { ...p, side: 'left' as const, row: 1 } : p.name === 'A' ? { ...p, side: 'right' as const } : p)) };
    const free = pinsOf(buildSymbol(BUFFER, { name: 'X' })), held = pinsOf(buildSymbol(asked, { name: 'X' }));
    expect(free.get('5')!.orient).toBe(1);
    expect([held.get('5')!.orient, held.get('2')!.orient]).toEqual([2, 0]);
    // (first from the top of its side)
    expect(held.get('5')!.at.y).toBe(Math.max(...[...held.values()].filter((p) => p.orient === 2).map((p) => p.at.y)));
  });
  it('a draft takes the look the designer asked for, and what it is drawn by', () => {
    const d = newSymbolDraft({ ...BUFFER, look: { name: 'BUF', pinLength: 100, width: 800 } }, 'XB17', 'SOT-553-5');
    expect([d.name, d.pinLength]).toEqual(['BUF', 100]);
    const made = buildSymbol(d.read, shapeOf(d)), r = rectOf(made);
    expect([Math.abs(r.b.x - r.a.x), pinsOf(made).get('1')!.length]).toEqual([80 * SCH_UNIT, 10 * SCH_UNIT]);
  });
});

describe('a footprint centred on its reference point (26.279)', () => {
  const read = (pads: { name: string; x: number; y: number; w: number; h: number }[]) => PACKAGE.check({ family: 'OTHER', pins: pads.length, body: { length: [1.5, 1.7], width: [1.1, 1.3], height: [0.5, 0.6] }, landPattern: { pads: pads.map((p) => ({ ...p, shape: 'rect' })) }, pages: [2] }, { ...PACKAGE.blank, pageCount: 9 } as PackageInput);
  it('the middle of its pads and body is the reference point, wherever the drawing measures from', () => {
    const rows = [0, 1, 2].map((i) => ({ name: String(i + 1), x: 3, y: 2 + i * 0.5, w: 0.45, h: 0.3 })), two = [{ name: '4', x: 4.55, y: 3, w: 0.45, h: 0.3 }, { name: '5', x: 4.55, y: 2, w: 0.45, h: 0.3 }];
    const made = buildFootprint(read([...rows, ...two]), { source: 'datasheet', name: 'X' }), pads = made.fp.pads;
    const xs = pads.flatMap((p) => [p.x - p.w / 2, p.x + p.w / 2]), ys = pads.flatMap((p) => [p.y - p.h / 2, p.y + p.h / 2]);
    expect(Math.abs(Math.min(...xs) + Math.max(...xs))).toBeLessThan(0.02);
    expect(Math.abs(Math.min(...ys) + Math.max(...ys))).toBeLessThan(0.02);
  });
  it('every surface-mount pad has the shape asked for', () => {
    const r = read([{ name: '1', x: -1, y: 0, w: 0.6, h: 0.4 }, { name: '2', x: 1, y: 0, w: 0.6, h: 0.4 }]);
    const shapes = (padShape?: 'round' | 'roundrect' | 'rect') => new Set(buildFootprint(r, { source: 'datasheet', name: 'X', ...(padShape ? { padShape } : {}) }).fp.pads.map((p) => p.shape));
    expect([shapes(), shapes('roundrect'), shapes('round')].map((s) => [...s])).toEqual([['rect'], ['roundrect'], ['round']]);
  });
});

describe('what the designer asks reaches the model, and comes back as done or not (26.279)', () => {
  const text = (m: { role: string; content: unknown }[]) => JSON.stringify(m);
  const pack = (instructions?: string) => PACKAGE.messages({ ...PACKAGE.blank, ...(instructions === undefined ? {} : { instructions }) } as PackageInput);
  const pins = (instructions?: string) => PINS.messages({ ...PINS.blank, ...(instructions === undefined ? {} : { instructions }) } as PinsInput);
  it('both jobs carry it, whole and once, with what an answer can hold of it; without any the job is as it was', () => {
    for (const of of [pack, pins]) {
      expect(text(of('  '))).toBe(text(of()));
      expect(text(of())).not.toMatch(/what the designer wants|"asked\\"|The designer asks: /);
      const said = of('Pins 100 mil long.\nVCC on the left');
      expect(said[1]!.content).toContain('The designer asks: Pins 100 mil long. VCC on the left');
      expect(String(said[0]!.content)).toMatch(/"The designer asks" is what the designer wants/);
      expect(String(said[0]!.content)).toContain('"asked"');
      expect(text(of('x'.repeat(5000))).split('x'.repeat(MAX_ASK)).length).toBe(2);
      expect(text(of('x'.repeat(5000)))).not.toContain('x'.repeat(MAX_ASK + 1));
    }
  });
  it('the answer: lengths, sides, rows and the name in the symbol; the name, the pads and the level in the footprint; nothing that is not one of them', () => {
    const p = PINS.check({ kind: 'ic', prefix: 'U', pins: [{ number: '1', name: 'A', type: 'input', side: 'Right', row: 2 }, { number: '2', name: 'B', type: 'input', side: 'inside', row: -1 }], symbol: { name: 'BUF', pinLength: 104, width: 99999, height: 0 }, asked: [{ ask: 'Pins 100 mil long', done: true, how: 'Set' }, { ask: '', done: true }, 'x'] }, PINS.blank as PinsInput);
    expect(p.pins.map((x) => [x.side, x.row])).toEqual([['right', 2], [undefined, undefined]]);
    expect(p.look).toEqual({ name: 'BUF', pinLength: 100, width: 10_000 });
    expect(p.asked).toEqual([{ ask: 'Pins 100 mil long', done: true, how: 'Set' }]);
    const r = PACKAGE.check({ family: 'OTHER', pins: 2, body: { length: 2, width: 1, height: 1 }, footprint: { name: 'MY-SOT', pads: 'ipc', density: 'Most', padShape: 'round rect' }, asked: [{ ask: 'A 3D model', done: false, how: 'Not from a datasheet' }] }, { ...PACKAGE.blank, pageCount: 9 } as PackageInput);
    expect(r.want).toEqual({ name: 'MY-SOT', pads: 'ipc', density: 'M', padShape: 'roundrect' });
    expect(r.asked![0]).toMatchObject({ done: false });
    expect('want' in PACKAGE.check({ family: 'OTHER', pins: 2, body: { length: 2, width: 1, height: 1 } }, { ...PACKAGE.blank, pageCount: 9 } as PackageInput)).toBe(false);
  });
  it('a table read in several steps keeps what its first answer said of the whole symbol', async () => {
    let n = 0;
    const r = await readAllPins(PINS.blank as PinsInput, [{ pages: [{ page: 1, text: 'a' }], pictures: [] }, { pages: [{ page: 2, text: 'b' }], pictures: [] }], async (i) => ({ value: { kind: 'ic', prefix: 'U', pages: [], notes: '', pins: [pin(String(++n), `P${n}`, 'io'), pin(String(++n), `P${n}`, 'io')], ...(i.have?.length ? {} : { look: { pinLength: 300 }, asked: [{ ask: 'a', done: true, how: '' }] }) }, usage: { in: 1, out: 1, cost: 0 }, model: 'stand-in' }) as never);
    expect([r.read.pins.length, r.read.look, r.read.asked?.length]).toEqual([4, { pinLength: 300 }, 1]);
  });
});

describe('handles on what is drawn (26.279)', () => {
  const U = SCH_UNIT, at = (x: number, y: number): Vec2 => ({ x: x * U, y: y * U });
  const again = (props: Record<string, string>, k: number, p: Vec2) => { const bag = PropertyBag.from(props); return gripsOf(deriveObject(moveGrip(bag, deriveObject(bag, 0), k, p), 0)); };
  it('a box: its corners and the middles of its sides; a corner takes two sides with it, a middle one; never turned over', () => {
    const g = boxGrips(at(0, 0), at(20, 10));
    expect(g).toEqual([at(0, 0), at(20, 0), at(20, 10), at(0, 10), at(10, 0), at(20, 5), at(10, 10), at(0, 5)]);
    expect(moveBoxGrip(at(0, 0), at(20, 10), 2, at(30, 40))).toEqual({ x0: 0, y0: 0, x1: 30 * U, y1: 40 * U });
    expect(moveBoxGrip(at(0, 0), at(20, 10), 5, at(30, 40))).toEqual({ x0: 0, y0: 0, x1: 30 * U, y1: 10 * U });
    expect(moveBoxGrip(at(0, 0), at(20, 10), 5, at(-9, 0))).toEqual({ x0: 0, y0: 0, x1: U, y1: 10 * U });
  });
  it('schematic shapes: a rectangle, a round one, an ellipse, an arc, a line and a polygon, a port and a sheet symbol', () => {
    const box = { 'LOCATION.X': '0', 'LOCATION.Y': '0', 'CORNER.X': '20', 'CORNER.Y': '10' };
    expect(again({ RECORD: '14', ...box }, 0, at(-5, -5))[0]).toEqual(at(-5, -5));
    const round = { RECORD: '10', ...box, CORNERXRADIUS: '3', CORNERYRADIUS: '2' };
    expect(gripsOf(deriveObject(PropertyBag.from(round), 0))).toHaveLength(10);
    expect(again(round, 8, at(5, 10)).slice(8)).toEqual([at(5, 10), at(0, 8)]);
    expect(again(round, 8, at(50, 10))[8]).toEqual(at(10, 10));
    expect(again({ RECORD: '8', 'LOCATION.X': '0', 'LOCATION.Y': '0', RADIUS: '5', SECONDARYRADIUS: '3' }, 0, at(9, 1))).toEqual([at(9, 0), at(0, 3), at(-9, 0), at(0, -3)]);
    expect(again({ RECORD: '12', 'LOCATION.X': '0', 'LOCATION.Y': '0', RADIUS: '10', STARTANGLE: '0', ENDANGLE: '180', LINEWIDTH: '1' }, 1, at(0, 7))[1]).toEqual(at(0, 10));
    expect(again({ RECORD: '13', 'LOCATION.X': '0', 'LOCATION.Y': '0', 'CORNER.X': '5', 'CORNER.Y': '5' }, 1, at(8, 0))).toEqual([at(0, 0), at(8, 0)]);
    expect(again({ RECORD: '7', LOCATIONCOUNT: '3', X1: '0', Y1: '0', X2: '5', Y2: '0', X3: '5', Y3: '5' }, 2, at(9, 9))[2]).toEqual(at(9, 9));
    expect(again({ RECORD: '18', 'LOCATION.X': '0', 'LOCATION.Y': '0', WIDTH: '40', NAME: 'P', STYLE: '3' }, 0, at(10, 5))).toEqual([at(10, 0), at(40, 0)]);
    expect(again({ RECORD: '15', 'LOCATION.X': '0', 'LOCATION.Y': '50', XSIZE: '60', YSIZE: '50' }, 2, at(80, 70)).slice(0, 4)).toEqual([at(0, 0), at(80, 0), at(80, 70), at(0, 70)]);
  });
  it('board shapes: a fill turned, an arc and a region go where they are dragged and come back from their records', () => {
    const doc = readPcbDoc(demoPcbDoc(), 'Demo.PcbDoc');
    const recOf = (p: Shaped) => doc.streams.get(p.src.storage)!.records[p.src.index]!;
    const first = (k: Shaped['kind']) => doc.prims.find((p) => p.kind === k && isShaped(p)) as Shaped;
    const moved = (p: Shaped, k: number, to: Vec2) => { const rec = moveShapeGrip(p, recOf(p), k, to)!, q = decodePrim(p.src.storage, rec, p.src.index, new Map()) as Shaped; return shapeGrips(q, rec); };
    const fill = first('fill') as Extract<Shaped, { kind: 'fill' }>, g = shapeGrips(fill, recOf(fill)), to = { x: g[2]!.at.x + 300_000, y: g[2]!.at.y + 200_000 }, h = moved(fill, 2, to);
    expect(h[2]!.at).toEqual(to);
    expect(h[0]!.at).toEqual(g[0]!.at);
    // Turned by 30 degrees: the corner across stays where it is on the board
    const turned = { ...fill, rotation: 30 }, tg = shapeGrips(turned, recOf(fill)), t2 = { x: tg[2]!.at.x + 300_000, y: tg[2]!.at.y + 100_000 };
    const rec = moveShapeGrip(turned, recOf(fill), 2, t2)!, back = shapeGrips({ ...(decodePrim(fill.src.storage, rec, fill.src.index, new Map()) as typeof fill), rotation: 30 }, rec);
    for (const [k, want] of [[2, t2], [0, tg[0]!.at]] as const) expect(Math.hypot(back[k]!.at.x - want.x, back[k]!.at.y - want.y)).toBeLessThan(3);
    const arc = first('arc') as Extract<Shaped, { kind: 'arc' }>, a = moved(arc, 2, { x: arc.c.x, y: arc.c.y + 2 * arc.r });
    expect(Math.round(Math.hypot(a[0]!.at.x - arc.c.x, a[0]!.at.y - arc.c.y) / 10)).toBe(Math.round(2 * arc.r / 10));
    const region = first('region') ?? first('body');
    if (region) {
      const r = shapeGrips(region, recOf(region)), n = r.filter((x) => !x.hollow).length, q = { x: r[0]!.at.x - 100_000, y: r[0]!.at.y - 100_000 };
      expect(moved(region, 0, q)[0]!.at).toEqual(q);
      const mid = r.find((x) => x.hollow)!;
      expect(moved(region, mid.index, { x: mid.at.x + 50_000, y: mid.at.y + 50_000 }).filter((x) => !x.hollow)).toHaveLength(n + 1);
      expect(mid.index).toBeGreaterThanOrEqual(EDGE);
    }
  });
});

describe('Prompt to Gerbers after its first designs by a model (26.279)', () => {
  beforeAll(async () => { await loadBlockParts(); });
  const example = (name: RegExp): Ask[] => structuredClone(EXAMPLES.find((e) => name.test(e.name))!.asks);
  it('a net named by a value and again by its usual name is one net', () => {
    const plain: Ask[] = [{ block: 'dc-in', values: { v: 24 } }, { block: 'buck-40v', values: { vout: 3.3 }, nets: { VIN: '24V' } }, { block: 'lamp', values: { net: '3V3' } }];
    expect(compose(plain).faults).toEqual([]);
    const twice = structuredClone(plain); twice[1]!.nets = { VIN: '24V', '5V': '3V3' };
    expect(compose(twice).faults).toEqual([]);
    const other = structuredClone(plain); other[1]!.nets = { VIN: '24V', NOWHERE: 'X' };
    expect(compose(other).faults.length).toBeGreaterThan(0);
  });
  it('a supply given as a range is one: its least and its most, with what cannot be said so', () => {
    const c = compose([{ block: 'dc-in', values: { v: 24, low: 12 } }, { block: 'buck-40v', values: { vout: 3.3 }, nets: { VIN: '24V' } }, { block: 'lamp', values: { net: '3V3' } }]);
    expect(c.faults).toEqual([]);
    const [lo, hi] = c.rails.find((r) => r.net === '24V')!.volts;
    expect([lo < 11, hi > 26]).toEqual([true, true]);
    expect(compose([{ block: 'dc-in', values: { v: 24, low: 3 } }]).faults.join(' ')).toMatch(/least is from 7 V/);
  });
  it('no example puts the terminal of a machine\'s supply in a vehicle', () => {
    expect(EXAMPLES.filter((e) => /truck|vehicle|\bcar\b|\bcab\b/i.test(`${e.name} ${e.brief}`) && e.asks.some((a) => a.block === 'dc-in')).map((e) => e.name)).toEqual([]);
    expect(example(/^Machine CAN Node$/).length).toBeGreaterThan(3);
  });
});
