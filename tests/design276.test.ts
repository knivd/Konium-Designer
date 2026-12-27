/**
 * The circuit blocks from 18 to 31 (R35, 26.276): a cell and USB together, the RP2040, motors, lights, sound, and what hangs on a
 * bus of two wires. The designs they are tried in are the later ones of src/design/examples.ts. And what they needed of the rest: a spare input
 * left open, headers turned the way their pins ask, ground pins straight in to a chip's pad, supply pins to their capacitors first.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { distToSegment } from '../src/core/geom';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { L } from '../src/model/layers';
import { NO_NET, type PcbDocument } from '../src/model/pcb';
import { addNet, addPads, replaceRules } from '../src/model/pcbEdit';
import { fanout, smdPads } from '../src/model/autoroute';
import { toUnits } from '../src/model/layoutPlan';
import type { FootprintFinder } from '../src/model/pcbEco';
import { boardRules, makeBoard, type BoardMade } from '../src/design/board';
import { BLOCKS, blockOf } from '../src/design/blocks';
import { defaults } from '../src/design/block';
import { compiled } from '../src/design/check';
import { compose, type Ask, type Composed } from '../src/design/compose';
import { blockLibrary } from '../src/design/library';
import { loadBlockParts } from '../src/design/parts';
import { picoFunctions } from '../src/design/pico';
import { SWITCHED } from '../src/design/more';
import { EXAMPLES } from '../src/design/examples';

const MORE = EXAMPLES.slice(4);
beforeAll(async () => { await loadBlockParts(); });
const asked = (name: string): Ask[] => structuredClone(MORE.find((e) => e.name === name)!.asks);
/** The nets of the drawn sheet by pin ("U3.9"), as the program itself reads it. */
const pins = (c: Composed): Map<string, string> => new Map(compiled(c.file!, 'Sheet.SchDoc').nets.flatMap((n) => n.pins.map((p) => [`${p.designator}.${p.pin}`, n.name] as [string, string])));
const refs = (c: Composed, block: string, k = 0) => new Map(c.placed.filter((p) => p.block.id === block)[k]!.parts.map((p) => [p.own, p.ref]));
const board = async (c: Composed, name: string, placeOnly = false): Promise<BoardMade> => {
  const lib = readPcbLib(blockLibrary(c.file!, 'Sheet.PcbLib'), 'Sheet.PcbLib'), find: FootprintFinder = (n) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === n.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
  const job = { cancelled: false, paused: false }; return makeBoard(c, compiled(c.file!, 'Sheet.SchDoc'), find, name, { job, tries: placeOnly ? 1 : undefined, say: (t) => { if (placeOnly && t.startsWith('Routing')) job.cancelled = true; } });
};
const pad = (doc: PcbDocument, ref: string, name: string) => doc.prims.find((p) => p.kind === 'pad' && p.component !== NO_NET && doc.components[p.component]!.designator === ref && p.name === name)! as Extract<PcbDocument['prims'][number], { kind: 'pad' }>;

describe('the blocks from 18 on', () => {
  it('there are thirty-one, each named once', () => { expect(BLOCKS.length).toBe(31); expect(new Set(BLOCKS.map((b) => b.id)).size).toBe(31); expect(new Set(BLOCKS.map((b) => b.title)).size).toBe(31); });
  it.each(MORE.map((e) => [e.name, e] as const))('%s holds together', (_, e) => { const c = compose(e.asks); expect(c.faults).toEqual([]); expect(c.parts).toBeGreaterThan(15); });
  it('each is in one of those designs at least', () => {
    const used = new Set(MORE.flatMap((e) => e.asks.map((a) => a.block))); expect(['power-share', 'boost-5v', 'mcu-rp2040', 'usb-serial', 'motor-bridge', 'stepper', 'led-strip', 'speaker-amp', 'i2c-clock', 'i2c-memory', 'i2c-thermometer', 'i2c-analogue', 'supply-meter', 'switch-in'].filter((b) => !used.has(b))).toEqual([]);
  });
  it('say no to what they are not made for, and why', () => {
    const no = (id: string, v: Record<string, unknown>) => { const b = blockOf(id)!; return b.refuse(defaults(b, v as never)).map((r) => `${r.text} [${r.from}]`).join(' '); };
    expect(no('stepper', { amps: 2.2 })).toMatch(/0\.5 to 1\.5 A/); expect(no('stepper', { amps: 1.2 })).toBe('');
    expect(no('led-strip', { lights: 100 })).toMatch(/own supply/); expect(no('led-strip', { lights: 100, feed: 'own supply' })).toBe('');
    expect(no('supply-meter', { amps: 10 })).toMatch(/4 A/); expect(no('power-share', { peak: 2 })).toMatch(/1\.5 A/); expect(no('motor-bridge', { mean: 3 })).not.toBe('');
  });
  it('the RP2040\'s pins do what its datasheet\'s table of functions says', () => {
    const has = (n: number, f: string) => picoFunctions(n).includes(f);
    for (const [n, f] of [[0, 'uart0.tx'], [1, 'uart0.rx'], [4, 'uart1.tx'], [5, 'uart1.rx'], [12, 'uart0.tx'], [28, 'uart0.tx'], [0, 'i2c0.sda'], [1, 'i2c0.scl'], [2, 'i2c1.sda'], [3, 'i2c1.scl'], [26, 'i2c1.sda'], [26, 'adc'], [29, 'adc']] as const) expect(has(n, f), `GPIO${n} ${f}`).toBe(true);
    expect(has(25, 'adc')).toBe(false); expect(has(2, 'uart0.tx')).toBe(false);
  });
  it('a switch of 5, 12 or 24 V is surely on and surely off at any of the three microcontrollers, and the pin stays inside its supply', () => {
    for (const [v, d] of Object.entries(SWITCHED)) for (const r of [0.99, 1.01]) {
      const at = (u: number) => (u * d.under * r) / (d.under * r + d.over * (2 - r)); expect(at(d.on), v).toBeGreaterThan(0.75 * 3.3 * 1.05); expect(at(d.off), v).toBeLessThan(0.25 * 3.3 * 0.95);
      expect(d.on).toBeLessThan(Number(v) * 0.85); // (a supply 15% low still counts)
    }
  });
  it('two at one I2C address: which value to change is said', () => {
    const a = asked('Data Logger'); a.push({ block: 'i2c-analogue', values: { khz: 400 }, nets: { AIN0: 'LEVEL' } }, { block: 'header', title: 'Level', values: { pins: 'LEVEL GND' } });
    expect(compose(a).faults.join(' ')).toMatch(/0x48\. Give .* its other address \(its value "(at|second)"\)/); a.at(-2)!.values!.at = 1; expect(compose(a).faults).toEqual([]);
  });
  it('what USB gives is asked for on average where the cell helps out at a peak, and at the peak where nothing does', () => {
    const c = compose(asked('Sensor on a Cell')), r = c.rails.find((x) => x.net === 'VBUS')!; expect(r.takes.peak).toBeLessThanOrEqual(0.5);
    const a = asked('Sensor on a Cell').filter((x) => !['charger-li', 'power-share'].includes(x.block)); a.find((x) => x.block === 'buck-5v')!.nets = { VIN: 'VBUS' }; delete a.find((x) => x.block === 'mcu-esp32-s3')!.nets!.IO1;
    const d = compose(a).rails.find((x) => x.net === 'VBUS'); expect(d ? d.takes.peak : 1).toBeGreaterThan(d ? d.takes.mean : 0);
  });
});

describe('what is on the sheet', () => {
  it('a sensor that leaves the pull-ups to another keeps both its lines', () => {
    const c = compose([...asked('Data Logger'), { block: 'sensor-sht40', values: { pullups: false, khz: 400 } }]); expect(c.faults).toEqual([]);
    const of = pins(c), u = refs(c, 'sensor-sht40').get('U1')!; expect([of.get(`${u}.1`), of.get(`${u}.2`)].sort()).toEqual(['I2C_SCL', 'I2C_SDA']);
  });
  it('an analogue input nobody uses stays open and is marked so; the others are joined', () => {
    const a = asked('Data Logger').filter((x) => x.block !== 'i2c-thermometer'); a.push({ block: 'i2c-analogue', values: { khz: 400 }, nets: { AIN0: 'LEVEL' } }, { block: 'header', title: 'Level', values: { pins: '3V3 LEVEL GND' } });
    const c = compose(a); expect(c.faults).toEqual([]); const of = pins(c), u = refs(c, 'i2c-analogue').get('U1')!;
    expect(of.get(`${u}.4`)).toBe('LEVEL'); for (const p of [5, 6, 7]) expect(of.get(`${u}.${p}`) ?? '').not.toMatch(/AIN|LEVEL/);
  });
});

describe('what their boards needed', () => {
  it('a header is turned so that its connections do not cross; the pins of the chip that are its ground go straight in to its pad; a supply pin goes to its capacitor first', async () => {
    const c = compose(asked('RP2040 Board')); expect(c.faults).toEqual([]); const { doc, left } = await board(c, 'RP2040.PcbDoc', true); expect(left).toEqual([]);
    // The connections of each header with the chip, as straight lines: how many cross
    const u = refs(c, 'mcu-rp2040').get('U1')!, crossings = (ref: string): number => {
      const lines = doc.prims.flatMap((p) => { if (p.kind !== 'pad' || p.component === NO_NET || doc.components[p.component]!.designator !== ref || !/^GPIO/.test(doc.nets[p.net]?.name ?? '')) return []; const q = doc.prims.find((x) => x.kind === 'pad' && x.net === p.net && x.component !== NO_NET && doc.components[x.component]!.designator === u); return q && q.kind === 'pad' ? [[p.at, q.at] as const] : []; });
      const side = (a: { x: number; y: number }, b: typeof a, d: typeof a) => Math.sign((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x)); expect(lines.length).toBe(15);
      return lines.reduce((n, [a, b], i) => n + lines.slice(i + 1).filter(([p, q]) => side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0).length, 0);
    };
    const [one, two] = [refs(c, 'header', 0).get('J1')!, refs(c, 'header', 1).get('J1')!]; expect(crossings(one) + crossings(two)).toBe(0); // (89 as they stood first)
    const tracks = doc.prims.filter((p) => p.kind === 'track' && p.net !== NO_NET && p.layer === L.TOP) as Extract<PcbDocument['prims'][number], { kind: 'track' }>[], from = (name: string) => { const p = pad(doc, u, name); return tracks.filter((t) => t.a.x === p.at.x && t.a.y === p.at.y); };
    expect(from('19').length).toBe(1); // TESTEN, to the ground pad
    expect(['1', '10', '22', '33', '42', '49'].filter((p) => !from(p).length).length).toBeLessThanOrEqual(1);
  }, 60000);
  it('ground pins of half a millimetre\'s pitch get their vias too, with a track as wide as the pin', () => {
    const doc = readPcbDoc(newPcbDocBytes('Fan.PcbDoc'), 'Fan.PcbDoc'), run = (c: { apply(): void }) => c.apply(); run(replaceRules(doc, boardRules(doc)) as never); for (const n of ['GND', 'A', 'B']) run(addNet(doc, n) as never);
    const net = (n: string) => doc.nets.findIndex((x) => x.name === n), at = (x: number, y: number) => ({ x: toUnits(30 + x), y: toUnits(30 + y) });
    run(addPads(doc, ['A', 'GND', 'B'].map((n, k) => ({ name: String(k + 1), layer: L.TOP, at: at(0, 0.5 * k), w: toUnits(1.4), h: toUnits(0.27), shape: 'rect' as const, hole: 0, net: net(n) }))) as never);
    const f = fanout(doc, smdPads(doc, (p) => p.net === net('GND'))); expect(f.failed).toEqual([]); expect(f.vias.length).toBe(1);
  });
  it('copper keeps a quarter of a millimetre from a connector\'s bare peg holes; a via of the fanout keeps off the board\'s edge', async () => {
    const { doc, faults, unnamed } = await board(compose([{ block: 'usb-c', values: { data: false } }, { block: 'ldo-3v3', nets: { VIN: 'VBUS' } }, { block: 'lamp', values: { net: '3V3' } }]), 'Pegs.PcbDoc'); expect(faults.map((v) => v.message)).toEqual([]); expect(unnamed).toEqual([]);
    const pegs = doc.prims.filter((p) => p.kind === 'pad' && p.component !== NO_NET && p.hole > 0 && !p.plated) as Extract<PcbDocument['prims'][number], { kind: 'pad' }>[]; expect(pegs.length).toBe(2);
    for (const g of pegs) for (const p of doc.prims) {
      if (p.kind === 'via') expect(Math.hypot(p.at.x - g.at.x, p.at.y - g.at.y) - p.diameter / 2 - g.hole / 2).toBeGreaterThan(toUnits(0.249));
      if (p.kind === 'track' && p.net !== NO_NET && (p.layer === L.TOP || p.layer === L.BOTTOM)) expect(distToSegment(g.at, p.a, p.b) - p.width / 2 - g.hole / 2).toBeGreaterThan(toUnits(0.249));
    }
  }, 60000);
  it.each(['Serial Adapter', 'Data Logger', 'Light Strip'])('%s comes out whole and clean', async (name) => {
    const m = await board(compose(asked(name)), `${name}.PcbDoc`); expect(m.left).toEqual([]); expect(m.open).toBe(0); expect(m.faults.map((v) => v.message)).toEqual([]);
  }, 240000);
});
