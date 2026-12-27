/**
 * The Design Builder (R35, src/design): every block in all its variants is the circuit it says; the blocks refuse what their
 * parts can't do; a list of blocks becomes a sheet without a fault, or says in words what is wrong; the model's answer is made
 * sound before it is used, and a list with faults goes back until it holds together.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SchBuilder } from '../src/formats/synthetic/schBuilder';
import { readPcbDoc } from '../src/formats/altium/pcbdoc';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { newPcbDocBytes } from '../src/formats/altium/newBoard';
import { UndoStack } from '../src/core/undo';
import { itemChange, planPcbUpdate, type FootprintFinder } from '../src/model/pcbEco';
import { defaults, isSupply, readable, sourceOf, type Block, type Values } from '../src/design/block';
import { BLOCKS, VARIANTS, blockOf } from '../src/design/blocks';
import { catalogue } from '../src/design/catalogue';
import { compiled, differences, footprintFaults, lookJoined, wanted } from '../src/design/check';
import { compose, schFile, type Ask, type Composed } from '../src/design/compose';
import { drawFramed, drawIn, framed, padsFor, sheetHead } from '../src/design/draw';
import { EXAMPLES } from '../src/design/examples';
import { blockLibrary } from '../src/design/library';
import { loadBlockParts } from '../src/design/parts';
import { CORRECTIONS, buildDesign, type Asked } from '../src/design/run';
import { DESIGN, type DesignAnswer, type DesignInput } from '../src/ai/designJob';
import { JOBS } from '../src/ai/jobs';

beforeAll(async () => { await loadBlockParts(); });

describe('the blocks', () => {
  const drawn = (b: Block, v: Values): string[] => {
    const c = b.make(v), f = framed(c, b.title), B = new SchBuilder(); B.add(sheetHead(f.w + 40, f.h + 40));
    const d = drawFramed(B, c, b.title, [20, 20]), bytes = schFile(B), p = compiled(bytes, `${b.id}.SchDoc`);
    return [...b.refuse(v).map((r) => r.text), ...differences(wanted(c), new Set(Object.keys(c.open)), d.pins.keys(), p), ...footprintFaults(p, padsFor), ...lookJoined(bytes, `${b.id}.SchDoc`, p), ...p.messages.filter((m) => m.level === 'error' && !/only one pin|single pin|floating/i.test(m.message)).map((m) => m.message)];
  };
  it.each(BLOCKS.map((b) => [b.id, b] as const))('%s: drawn, read again and held against what it says, in every variant', (_, b) => {
    for (const v of VARIANTS[b.id] ?? [{}]) expect(drawn(b, defaults(b, v)), JSON.stringify(v)).toEqual([]);
  });
  it('both ways of drawing resistors and capacitors keep every net', () => {
    try { drawIn('american'); for (const id of ['usb-c', 'buck-28v', 'bus-can']) { const b = blockOf(id)!; expect(drawn(b, defaults(b)), id).toEqual([]); } } finally { drawIn('european'); }
  });
  it('every value says why, and from where: a rule, or a place in a datasheet the block names', () => {
    for (const b of BLOCKS) for (const v of VARIANTS[b.id] ?? [{}]) {
      const c = b.make(defaults(b, v));
      for (const w of [...c.parts.map((p) => p.why), ...b.mind, ...Object.values(c.open)]) {
        expect(w.text, `${b.id}: a reason`).toMatch(/\w{3}/); expect(w.text).not.toMatch(/[–—]/);
        for (const x of w.from.split(/;\s*/)) { const id = x.split(/,\s*/)[0]!; expect(id === 'rule' || id in b.sources || /^(ISO|TIA)-?\s?\d|^worked out$/.test(id), `${b.id}: ${w.from}`).toBe(true); }
      }
      for (const n of c.labels.map(([l]) => l)) expect(isSupply(n), `${b.id}: ${n} is a supply, drawn as a label`).toBe(false);
    }
    const b = blockOf('buck-28v')!; expect(sourceOf(b, 'tps54202, 7.2.3.1')).toBe('TPS54202, 7.2.3.1'); expect(sourceOf(b, 'tps54202, table 7-2 and equation 10; srn6045ta')).toBe('TPS54202, table 7-2 and equation 10; SRN6045TA series'); expect(sourceOf(b, 'rule')).toBe('');
    expect(readable('0.1 uF, 10uH and 5.1 kOhm or 120 Ohm; output, 2 up')).toBe('0.1 µF, 10µH and 5.1 kΩ or 120 Ω; output, 2 up');
  });
  it.each([
    ['ldo-3v3', { vin: 12 }, true], ['ldo-3v3', { vin: 5, peak: 0.5, mean: 0.4 }, true], ['ldo-3v3', { vin: 5, peak: 0.45, mean: 0.15 }, false], ['ldo-3v3', { vin: 4.2, vinMin: 3.3, peak: 0.4, mean: 0.1 }, true], ['ldo-3v3', { peak: 0.8 }, true],
    ['buck-28v', { vin: 36 }, true], ['buck-28v', { vin: 26.4, vinMin: 10.8, vout: 5, iout: 2 }, false], ['buck-28v', { vinMin: 12, vout: 12 }, true], ['buck-28v', { iout: 3 }, true], ['buck-28v', { vout: 9 }, true],
    ['charger-li', { charge: 0.5, avail: 0.5 }, true], ['charger-li', { charge: 0.4, avail: 0.5 }, false], ['charger-li', { charge: 1.5, avail: 3 }, true],
    ['out-low-side', { vload: 24, iload: 0.5 }, false], ['out-low-side', { vload: 26.2, iload: 1 }, false], ['out-low-side', { vload: 26.2, iload: 1.5 }, true], ['out-low-side', { vload: 13, iload: 2 }, false], ['out-low-side', { vload: 13, iload: 3 }, true], ['out-low-side', { vload: 48 }, true], ['out-low-side', { vload: 24, iload: 5 }, true],
  ] as [string, Values, boolean][])('%s with %j is refused: %s', (id, v, no) => {
    const b = blockOf(id)!, r = b.refuse(defaults(b, v)); expect(r.length > 0, r.map((x) => x.text).join(' ')).toBe(no); for (const x of r) expect(x.text).toMatch(/[.]$/);
  });
});

const parts = (c: Composed) => compiled(c.file!, 'Sheet.SchDoc');
const altered = (k: number, change: (a: Ask[]) => void): string => { const a = JSON.parse(JSON.stringify(EXAMPLES[k]!.asks)) as Ask[]; change(a); return compose(a).faults.join('\n'); };

describe('a design from blocks', () => {
  it.each(EXAMPLES.map((e, k) => [e.name, k] as const))('%s: no fault, no error from the rules check, and every net named once', (_, k) => {
    const c = compose(EXAMPLES[k]!.asks); expect(c.faults).toEqual([]); expect(c.file).not.toBeNull();
    const p = parts(c); expect(p.components.length).toBe(c.parts); expect(new Set(p.components.map((x) => x.designator)).size).toBe(c.parts);
    expect(p.messages.filter((m) => m.level === 'error')).toEqual([]);
    for (const r of c.rails) { expect(r.takes.mean, r.net).toBeLessThanOrEqual(r.gives.mean); expect(r.volts[0], r.net).toBeGreaterThan(0); }
  });
  it('the blocks take their values from the design: a converter knows its loads, and an input what its converters draw', () => {
    const c = compose(EXAMPLES[3]!.asks), rail = (n: string) => c.rails.find((r) => r.net === n)!;
    expect(c.rails.map((r) => r.net)).toEqual(['12V', '3V3']); expect(rail('12V').takes.mean).toBeGreaterThan(1.6); expect(rail('12V').takes.mean).toBeLessThan(1.8); expect(rail('3V3').who).toMatch(/3\.3 V|Step-down/);
  });
  it('a valve on 24 V has the transistor and the diode that stand a spike of 42 V, one on 12 V the smaller ones; a spike nothing here stands is put to a person', () => {
    const of = (k: number, title: string) => compose(EXAMPLES[k]!.asks).placed.find((p) => p.title === title)!.parts.map((p) => p.is).filter(Boolean);
    expect(of(1, 'Valve')).toEqual(['AO3422', 'MBRS360T3G']); expect(of(3, 'Valve 1')).toEqual(['AO3400A', 'MBRA340T3G']); expect(EXAMPLES.filter((e) => e.name !== 'Light Strip').flatMap((e) => compose(e.asks).heed)).toEqual([]); // (that one is on a 5 V adapter)
    expect(compose([{ block: 'dc-in', values: { v: 5 } }, { block: 'buck-5v', nets: { VIN: '5V' }, title: 'Converter' }, { block: 'lamp' }]).heed.join(' ')).toMatch(/A spike may lift 5V to 9\.2 V, and Converter stands 6 V/);
  });
  it('beside other sheets its parts go on from their numbers', () => {
    const d = parts(compose(EXAMPLES[0]!.asks, { after: { R: 12, U: 3 } })).components.map((x) => x.designator);
    expect(d).toContain('R13'); expect(d).not.toContain('R12'); expect(d).toContain('U4'); expect(d).toContain('C1');
  });
  it('Update PCB brings every part and net over, from the library that goes with the sheet', () => {
    for (const e of EXAMPLES) {
      const c = compose(e.asks), p = parts(c), lib = readPcbLib(blockLibrary(c.file!, 'Sheet.PcbLib'), 'Sheet.PcbLib'), doc = readPcbDoc(newPcbDocBytes('Board.PcbDoc'), 'Board.PcbDoc'), u = new UndoStack();
      const find: FootprintFinder = (n) => { const f = lib.footprints.find((x) => x.name.toLowerCase() === n.toLowerCase()); return f ? { library: lib.name, footprint: f } : undefined; };
      u.transact('update', (t) => { for (const i of planPcbUpdate(p, doc, find)) t.add(itemChange(doc, i, find)); });
      expect(doc.components.length, e.name).toBe(c.parts); expect(doc.nets.length, e.name).toBe(c.nets); expect(planPcbUpdate(p, doc, find), e.name).toEqual([]);
    }
  }, 60000);
  it.each<[string, number, (a: Ask[]) => void, RegExp]>([
    ['a regulator on a rail it can\'t stand', 2, (a) => { a[2] = { block: 'ldo-3v3', nets: { VIN: '12V' } }; }, /ldo|LDO|3\.3 V|12V/],
    ['CAN on pins without it', 1, (a) => { a[4]!.nets = { PB0: 'CAN_RX', PA12: 'CAN_TX', PA2: 'UART_TX', PB11: 'UART_RX', PA1: 'RS485_DE', PC13: 'OUT_ON' }; }, /PB0 of .* can't be can\.rx/],
    ['a bus that leaves by no connector', 1, (a) => { a.splice(6, 1); }, /leads nowhere|nothing else/],
    ['a rail without a source', 0, (a) => { a.splice(1, 1); }, /3V3 has no source/],
    ['a rail with two', 0, (a) => { a.push({ block: 'ldo-3v3', nets: { VIN: 'VBUS' } }); }, /3V3 has more than one source/],
    ['one net for two valves', 3, (a) => { a[10]!.nets!.OUT_ON = 'VALVE_1'; }, /VALVE_1 is joined to out-low-side twice/],
    ['a value, a block and a net that are not there', 0, (a) => { a.push({ block: 'sensor-sht40', values: { foo: 1 } }, { block: 'relay' }, { block: 'lamp', nets: { ZZ: 'X' } }); }, /has no value "foo"[\s\S]*There is no block "relay"[\s\S]*has no net "ZZ"/],
    ['a 28 V converter where spikes reach 42 V', 1, (a) => { a[1]!.block = 'buck-28v'; }, /Take buck-40v there/],
    ['a sensor on a pin that measures nothing', 3, (a) => { delete a[3]!.nets!.IO4; a[3]!.nets!.IO47 = 'MOISTURE_3'; }, /IO47 of .* can't be adc/],
    ['nothing', 3, (a) => { a.length = 0; }, /Nothing was asked for/],
  ])('%s is a fault, said in words', (_, k, change, says) => expect(altered(k, change)).toMatch(says));
});

describe('the model\'s part', () => {
  const input: DesignInput = { brief: 'A thermometer on USB', answers: [], previous: '', faults: [], change: '' };
  it('gets the brief and the catalogue, and nothing else: every block with its values, nets and what they lead to', () => {
    const [sys, user] = DESIGN.messages(input) as unknown as [{ content: string }, { content: string }];
    expect(sys.content).toContain(catalogue()); for (const b of BLOCKS) expect(sys.content).toContain(b.id); expect(user.content).toBe('What the user wants:\nA thermometer on USB');
    const next = DESIGN.messages({ ...input, answers: [{ ask: 'How many?', answer: '' }], previous: '{"uses":[]}', faults: ['3V3 has no source.'], change: 'Two of them' })[1]!.content as string;
    for (const x of ['(left open: assume what is usual)', 'Your list so far', '3V3 has no source.', 'Two of them']) expect(next).toContain(x);
    expect(() => DESIGN.messages({ ...input, brief: ' ' })).toThrow(); expect(JOBS.design).toBe(DESIGN);
  });
  it('answers in blocks, questions or a reason; anything else is made sound or refused', () => {
    const a = DESIGN.check({ name: '../../etc: "x"', uses: [{ block: 'header', values: { pins: ['3V3', 'GND'], bad: { a: 1 } }, nets: { A: 1, B: {} } }, 'x', { title: 'no block' }], questions: [{ ask: 'ignored', choices: [] }] }, input) as DesignAnswer;
    expect(a.uses).toEqual([{ block: 'header', title: '', values: { pins: '3V3 GND' }, nets: { A: '1' }, why: '' }]); expect(a.name).toBe('etc x'); expect(a.questions).toEqual([]);
    expect((DESIGN.check({ cannot: 'Mains.', uses: [{ block: 'lamp' }] }, input) as DesignAnswer).uses).toEqual([]);
    for (const x of [{}, null, [], { uses: [] }, 'text']) expect(() => DESIGN.check(x, input)).toThrow();
  });
  const answer = (uses: Ask[], more: Partial<DesignAnswer> = {}): Asked => ({ value: { reply: '', questions: [], cannot: '', name: 'X', board: { w: 0, h: 0 }, assumed: [], missing: [], uses, ...more }, usage: { in: 10, out: 5, cost: 0.01 }, model: 'stand-in' });
  const good = EXAMPLES[0]!.asks, bad = good.filter((_, i) => i !== 1), worse = good.slice(2);
  it('a list with faults goes back with them until it holds together', async () => {
    const seen: DesignInput[] = [], say: string[] = [], given = [bad, good];
    const r = await buildDesign(input, async (i) => { seen.push(i); return answer(given.shift()!); }, (x) => say.push(x));
    expect(r.made!.faults).toEqual([]); expect(r.rounds).toBe(2); expect(r.usage).toEqual({ in: 20, out: 10, cost: 0.02 }); expect(seen[1]!.faults.join()).toMatch(/3V3 has no source/); expect(JSON.parse(seen[1]!.previous).uses.length).toBe(bad.length); expect(say).toContain('Checking and drawing');
  });
  it('the same faults twice end it, a few rounds at most, and the best list is kept', async () => {
    let n = 0; const same = await buildDesign(input, async () => { n++; return answer(bad); }); expect(n).toBe(2); expect(same.made!.faults.length).toBeGreaterThan(0);
    n = 0; const lists = [bad, worse, bad, worse, good]; const r = await buildDesign(input, async () => answer(lists[n++]!)); expect(n).toBe(CORRECTIONS + 1); expect(r.made!.faults.length).toBe(compose(bad).faults.length); expect(r.rounds).toBe(CORRECTIONS + 1);
  });
  it('questions and a refusal end it with nothing drawn', async () => {
    const q = await buildDesign(input, async () => answer([], { questions: [{ ask: 'How is it powered?', choices: ['USB-C'], why: '' }] })); expect(q.made).toBeNull(); expect(q.answer.questions.length).toBe(1);
    const no = await buildDesign(input, async () => answer([], { cannot: 'Mains.' })); expect(no.made).toBeNull(); expect(no.answer.cannot).toBe('Mains.');
  });
});
