/**
 * 26.281: a circuit block made from a datasheet. The job's answer becomes data; the program holds its words against the pages,
 * finds what is wrong with it, draws it, and uses it in a design as it uses its own blocks. The model here is a stand-in.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { handle, resetModelCache, type AiEnv } from '../cloudflare/ai/src/handler';
import { StoreLogic, type Sql } from '../cloudflare/ai/src/store';
import { BLOCK, valueOf, type BlockInput } from '../src/ai/blockJob';
import { runJob, type ServiceConfig } from '../src/ai/client';
import { DESIGN } from '../src/ai/designJob';
import { JOBS } from '../src/ai/jobs';
import { MADE, MADE_BLOCKS } from '../src/design/made';
import { BLOCKS, blockOf } from '../src/design/blocks';
import { catalogue, ownCatalogue } from '../src/design/catalogue';
import { compose, type Ask } from '../src/design/compose';
import { capacitorFor, dataFaults, type BlockData } from '../src/design/data';
import { ends, symbolOf } from '../src/design/draw';
import { EXAMPLE_ANSWER, EXAMPLE_PAGES } from '../src/design/ownExample';
import { blockFile, blockId, makeBlock, pinsOf, proven, readBlockFile, says, tryBlock, unfit, useOwnBlocks, withParts, OWN_FORMAT, type AskedBlock, type MadeBlock, type OwnBlock } from '../src/design/own';
import { blockLibrary } from '../src/design/library';
import { loadBlockParts } from '../src/design/parts';
import { buyOf } from '../src/design/numbers';
import { readPcbLib } from '../src/formats/altium/pcblib';
import { examplePart } from '../src/model/partExample';

const part = examplePart('26.281'), pins = pinsOf(part);
const input: BlockInput = { mpn: part.record.mpn, maker: part.record.maker, description: part.record.description, pins, wish: '', title: 'KD-EX1833', pageCount: 2, pages: EXAMPLE_PAGES, previous: '', faults: [] };
type Answer = typeof EXAMPLE_ANSWER;
const answer = (change: (a: Answer) => void = () => undefined): Answer => { const a = structuredClone(EXAMPLE_ANSWER); change(a); return a; };
/** A stand-in for the model: its answers one after the other, and what it was asked. */
const model = (...l: unknown[]) => { const asked: BlockInput[] = []; return { asked, ask: (i: BlockInput): Promise<AskedBlock> => { asked.push(i); return Promise.resolve({ value: BLOCK.check(l[Math.min(asked.length, l.length) - 1], i), usage: { in: 9000, out: 2500, cost: 0.03 }, model: 'stand-in' }); } }; };
const make = (...l: unknown[]): Promise<MadeBlock & { asked: BlockInput[] }> => { const m = model(...l); return makeBlock(input, { id: 'own-kdex1833so8', url: '', all: EXAMPLE_PAGES, ask: m.ask }).then((r) => ({ ...r, asked: m.asked })); };
const kept = (m: MadeBlock): OwnBlock => ({ format: OWN_FORMAT, data: m.data!, facts: m.facts, sheet: { title: 'KD-EX1833', url: '', sha256: '', pages: 2 }, made: { at: '2026-12-30T10:00:00.000Z', app: '26.281', model: m.model }, part });

beforeAll(async () => { await loadBlockParts(); });
afterEach(async () => { await useOwnBlocks([]); });

describe('the program\'s own blocks kept as data', () => {
  it.each(MADE.map((d) => [d.id, d] as const))('%s: every pin accounted for, nothing wrong, and what it says is from somewhere', (_, d) => {
    const named = [...ends(symbolOf(d.part)).keys()].map((number) => ({ number, name: '' })); expect(dataFaults(d, named)).toEqual([]);
    for (const x of [...d.supplies, ...d.signals, ...d.ties, ...d.parts, ...d.open, ...(d.straps ?? []), ...d.mind]) { expect(x.from, JSON.stringify(x)).toMatch(/^(rule|[a-z0-9]+, .+)$/); for (const f of x.from.split(/;\s*/).filter((y) => y !== 'rule')) expect(Object.keys(d.sources)).toContain(f.split(',')[0]); }
    for (const p of d.parts) expect(p.what === 'resistor' || !!buyOf(capacitorFor(p.value, Math.max(...d.supplies.map((s) => s.max)) * 1.5, p)), `${d.id} ${p.ref} can be bought`).toBe(true);
  });
  it.each(MADE.map((d) => [d.id, d] as const))('%s: tried by itself, as a block from a datasheet is, it has no fault (its nets wait there for other blocks)', (_, d) => {
    expect(tryBlock(d, [...ends(symbolOf(d.part)).keys()].map((number) => ({ number, name: '' }))).faults).toEqual([]);
  });
  it('stand in the catalogue beside the others, a run of alike nets said once', () => {
    expect(BLOCKS.length).toBe(31 + MADE_BLOCKS.length); const t = catalogue();
    expect(t).toContain('PWM0 to PWM15 (out, may stay unused)'); expect(t).toContain('P00 to P07 (in/out, may stay unused), P10 to P17 (in/out, may stay unused)'); expect(t).toContain('sensor-air: Measures the air\'s pressure'); expect(t.length).toBeLessThan(30000);
  });
  it.each(MADE.map((d) => [d.id, d] as const))('%s: in a design with a microcontroller it holds together', (id, d) => {
    const rail = d.supplies[0]!.net, nets: Record<string, string> = {}, wires: string[] = []; let io = 10;
    for (const s of d.signals) { if (s.kind === 'line') wires.push(s.net); else if (!s.wants || s.spare || s.loose) continue; else if (s.net === 'I2C_SDA') nets.IO8 = s.net; else if (s.net === 'I2C_SCL') nets.IO9 = s.net; else nets[`IO${io++}`] = s.net; }
    const asks: Ask[] = [{ block: 'usb-c' }, ...(rail === 'BAT' ? [{ block: 'charger-li', values: { charge: 0.1 } }] : []), { block: 'buck-5v', nets: { VIN: 'VBUS' } }, { block: 'mcu-esp32-s3', nets: { USB_DP: 'USB_DP', USB_DN: 'USB_DN', ...nets } }, { block: id, values: d.i2c?.pull ? { pullups: true } : {} }, ...(d.i2c && !d.i2c.pull ? [{ block: 'i2c-memory', values: { pullups: true } }] : []), ...(wires.length ? [{ block: 'header', values: { kind: 'screw terminals', pins: `${wires.join(' ')} GND` } }] : [])];
    expect(compose(asks).faults).toEqual([]);
  });
  it('two on one bus need two addresses, and a choice gives the second one', () => {
    const asks = (second: Record<string, unknown>): Ask[] => [{ block: 'usb-c' }, { block: 'buck-5v', nets: { VIN: 'VBUS' } }, { block: 'mcu-esp32-s3', nets: { USB_DP: 'USB_DP', USB_DN: 'USB_DN', IO8: 'I2C_SDA', IO9: 'I2C_SCL' } }, { block: 'sensor-air', title: 'Inside', values: { pullups: true } }, { block: 'sensor-air', title: 'Outside', values: second }];
    expect(compose(asks({})).faults.join(' ')).toMatch(/same I2C address, 0x76/); expect(compose(asks({ sdo: 'high' })).faults).toEqual([]);
  });
});

describe('an answer becomes a block', () => {
  it('values are read as people write them, and nothing else is', () => {
    expect([['capacitor', '100nF'], ['capacitor', '4.7 µF'], ['capacitor', '0,1uF'], ['capacitor', '47 pF'], ['resistor', '10k'], ['resistor', '4k7'], ['resistor', '120 Ohm'], ['resistor', '1M'], ['resistor', '4.7 kΩ'], ['resistor', '0R1']].map(([w, v]) => valueOf(w!, v))).toEqual([1e-7, 4.7e-6, 1e-7, 4.7e-11, 10000, 4700, 120, 1e6, 4700, 0.1]);
    for (const v of ['', 'some', '10-20k', 'X7R', null]) expect(valueOf('capacitor', v)).toBeNaN();
  });
  it('the example: drawn, checked, each fact on the page it names', async () => {
    await withParts([part]); const m = await make(answer());
    expect([m.cannot, m.tried.faults, m.rounds]).toEqual(['', [], 1]); expect(m.tried.file).not.toBeNull(); expect(m.data!.id).toBe('own-kdex1833so8');
    expect(m.facts.filter((f) => f.standing !== 'found').map((f) => [f.standing, f.page])).toEqual([['chosen', 0]]); expect(m.facts.length).toBeGreaterThan(10);
    expect(m.data!.parts.map((p) => [p.ref, p.value])).toEqual([['C1', 1e-6], ['C2', 2.2e-6], ['R1', 47000]]);
  });
  it('what is wrong goes back, by pin and part, and the best answer stays', async () => {
    await withParts([part]);
    const m = await make(answer((a) => { a.ties = a.ties.filter((t) => t.pin !== '5'); a.parts.shift(); }), answer());
    expect(m.rounds).toBe(2); expect(m.tried.faults).toEqual([]); expect(m.asked[1]!.faults.join(' ')).toMatch(/pin 5 \(EN\) is not accounted for/); expect(m.asked[1]!.faults.join(' ')).toMatch(/VIN has no capacitor to ground/); expect(m.asked[1]!.previous).toContain('POWER_GOOD');
    expect(BLOCK.messages(m.asked[1]!)[1]!.content).toContain('What the program found wrong with it:');
    // One that gets no better is given back with what is wrong
    const bad = await make(answer((a) => { a.open[0]!.pin = '99'; })); expect(bad.rounds).toBe(2); expect(bad.tried.faults.join(' ')).toMatch(/There is no pin 99/); expect(bad.tried.file).toBeNull();
  });
  it.each<[string, (a: Answer) => void, RegExp]>([
    ['a pin given twice', (a) => { a.ground.push('3'); }, /pin 3 \(NC\) is given twice/],
    ['a net of one end', (a) => { a.parts.push({ ref: 'C9', what: 'capacitor', value: '1uF', a: 'NOWHERE', b: 'GND', near: '1', why: '', page: 0, words: '' }); }, /NOWHERE has one end only/],
    ['a range the wrong way round', (a) => { a.supplies[0]!.min = 7; }, /is no range a supply can have/],
    ['more from a regulator than it is fed', (a) => { a.gives[0]!.volts = 12; }, /can't give 12 V from at most 6 V/],
    ['a part with both ends on one net', (a) => { a.parts[0]!.b = 'VIN'; }, /C1 has both ends on VIN/],
    ['a value that is none', (a) => { a.parts[0]!.value = 'a small one'; }, /C1: NaN is no value/],
    ['a supply by a name of its own', (a) => { a.supplies[0]!.net = 'POWER'; a.gives[0]!.of = 'POWER'; a.ties[1]!.to = 'POWER'; a.parts[0]!.a = 'POWER'; }, /"POWER" can't be a supply's name/],
  ])('finds %s', async (_, change, says) => { await withParts([part]); const d = BLOCK.check(answer(change), input).data!; expect(tryBlock({ ...d, id: 'own-x', part: input.mpn, sources: { sheet: { title: 'K, X', url: '' } } } as BlockData, pins).faults.join('\n')).toMatch(says); });
  it('I2C: the address within seven bits, the lines by their names, the pull-ups left to the program', () => {
    const d = structuredClone(MADE.find((x) => x.id === 'sensor-air')!), p = [...ends(symbolOf(d.part)).keys()].map((number) => ({ number, name: '' }));
    d.i2c!.address = 0xec; expect(dataFaults(d, p).join(' ')).toMatch(/goes from 0x08 to 0x77/); d.i2c!.address = 0x76;
    d.parts.push({ ref: 'R1', what: 'resistor', value: 4700, a: '3V3', b: 'I2C_SDA', why: '', from: 'rule' }); expect(dataFaults(d, p).join(' ')).toMatch(/R1 is a pull-up of the I2C bus/);
  });
  it('a chip it is not for is refused with the reason, and nothing is made up', async () => {
    await withParts([part]); const m = await make({ cannot: 'It needs an inductor: a switching converter is not for this.' }); expect([m.cannot, m.data]).toEqual(['It needs an inductor: a switching converter is not for this.', null]);
    expect(() => BLOCK.check({}, input)).toThrow(/no block and no reason/);
  });
});

describe('the words held against the pages', () => {
  const page = 'Table 1: Parameter Symbol Min Typ Max Unit\nSupply Voltage Internal Domains   VDD   1.71   1.8   3.6   V\nPeak current IDD,P 714 µA';
  it('found as they stand, through line ends, odd spaces and signs; and not when a figure differs', () => {
    expect(says(page, 'Supply Voltage Internal Domains VDD 1.71 1.8 3.6 V')).toBe(true); expect(says(page, 'peak current idd,p 714 uA')).toBe(true);
    expect(says(page, 'Operating temperature -40 to 85')).toBe(false); expect(says(page, '')).toBe(false); expect(says(page, 'VDD 5.5')).toBe(false);
  });
  it('on another page, nowhere, or a choice of its own: each is said', () => {
    const l = proven([{ what: 'a', page: 1, words: 'Peak current' }, { what: 'b', page: 2, words: 'Peak current IDD,P 714' }, { what: 'c', page: 1, words: 'thermal pad soldered to ground' }, { what: 'd', page: 0, words: '' }], [{ page: 1, text: page }, { page: 2, text: 'Ordering' }]);
    expect(l.map((f) => [f.standing, f.on])).toEqual([['found', undefined], ['elsewhere', 1], ['missing', undefined], ['chosen', undefined]]);
  });
});

describe('a kept block in a design', () => {
  it('is there by its name, is told to the model, feeds and is fed like the others, and says what it is', async () => {
    await withParts([part]); const o = kept(await make(answer())); await useOwnBlocks([o]);
    expect(blockOf(o.data.id)!.title).toBe('3.3 V, 300 mA, linear, with power good'); expect(ownCatalogue(16000)).toMatch(/^own-kdex1833so8: Makes a quiet 3\.3 V[\s\S]+3V3 \(gives 3\.23 to 3\.37 V\)/); expect(ownCatalogue(100)).toBe('');
    expect((DESIGN.messages({ brief: 'x', answers: [], previous: '', faults: [], change: '', own: ownCatalogue(16000) })[0]!.content as string)).toContain('The user\'s own blocks'); expect((DESIGN.messages({ brief: 'x', answers: [], previous: '', faults: [], change: '' })[0]!.content as string)).not.toContain('The user\'s own blocks');
    const c = compose([{ block: 'usb-c', values: { data: false } }, { block: o.data.id, nets: { VIN: 'VBUS' } }, { block: 'lamp' }]); expect(c.faults).toEqual([]);
    expect(c.rails.find((r) => r.net === '3V3')!.gives.mean).toBeCloseTo(0.3); expect(new TextDecoder('latin1').decode(c.file!)).toContain('not one of the program');
    // The footprints that go beside the sheet have the part's own
    expect(readPcbLib(blockLibrary(c.file!, 'X.PcbLib'), 'X.PcbLib').footprints.map((f) => f.name)).toContain(part.record.package.footprint);
    // Too hot: refused with the figures
    expect(compose([{ block: 'dc-in', values: { v: 5 } }, { block: o.data.id, nets: { VIN: '5V' } }, { block: 'header', values: { pins: '3V3 GND', feeds: '3V3', amps: 0.6 } }]).faults.join(' ')).toMatch(/It gives 300 mA at most, and the load peaks at 60\d mA/);
    await useOwnBlocks([]); expect(blockOf(o.data.id)).toBeUndefined(); expect(compose([{ block: o.data.id }]).faults.join(' ')).toMatch(/There is no block/);
  });
  it('goes into a file and comes back the same; a file that is none, or doesn\'t fit, is refused', async () => {
    await withParts([part]); const o = kept(await make(answer())), bytes = blockFile(o), back = await readBlockFile(bytes);
    expect(back.data).toEqual(o.data); expect(back.facts).toEqual(o.facts); expect(back.part.record.mpn).toBe(o.part.record.mpn);
    await expect(readBlockFile(new Uint8Array([1, 2, 3]))).rejects.toThrow(/Not a block file/);
    await expect(readBlockFile(blockFile({ ...o, data: { ...o.data, part: 'ANOTHER' } }))).rejects.toThrow(/don't belong together/); await expect(readBlockFile(blockFile({ ...o, data: { ...o.data, id: '<b>x</b>' } }))).rejects.toThrow(/don't belong together/);
    await expect(readBlockFile(blockFile({ ...o, format: 9 }))).rejects.toThrow(/later Konium Designer/);
  });
  it('an id of its own, and a word on parts that won\'t do', () => {
    expect(blockId('KD-EX1833-SO8')).toBe('own-kdex1833so8'); expect(blockId('KD-EX1833-SO8', ['own-kdex1833so8'])).toBe('own-kdex1833so8-2'); expect(unfit(part)).toBe('');
  });
});

describe('the Konium service', () => {
  const sqlite = (): Sql => {
    const { DatabaseSync } = (globalThis as unknown as { process: { getBuiltinModule(m: string): unknown } }).process.getBuiltinModule('node:sqlite') as
      { DatabaseSync: new (p: string) => { prepare(q: string): { all(...b: unknown[]): Record<string, unknown>[] } } };
    const db = new DatabaseSync(':memory:'); return { exec: (q, ...b) => { const rows = db.prepare(q).all(...b); return { toArray: () => rows }; } };
  };
  it('runs every job there is, a block\'s too: the datasheet\'s pages and the pins go to the model, a job token is taken, and the answer comes back checked', async () => {
    resetModelCache(); let sent = '';
    const listed = { id: '~google/gemini-flash-latest', name: 'Google: Flash Latest', created: 1_800_000_000, pricing: { prompt: '0.0000015', completion: '0.0000075' }, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, supported_parameters: ['response_format'], context_length: 1_000_000 };
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/models')) return new Response(JSON.stringify({ data: [listed] }));
      sent = String(init!.body); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(EXAMPLE_ANSWER) } }], usage: { prompt_tokens: 9000, completion_tokens: 1200, cost: 0.02 } }));
    }) as typeof fetch;
    const env = { OPENROUTER_KEY: 'k', IP_SALT: 's', JOBS_PER_DAY: '25', DAILY_BUDGET_USD: '1', DEFAULT_MODEL: listed.id, MAX_PRICE_IN: '6', MAX_PRICE_OUT: '25' } as never as AiEnv, store = new StoreLogic(sqlite());
    const ask = (path: string, body?: unknown) => handle(new Request(`https://konium.app/api/ai${path}`, { method: body ? 'POST' : 'GET', headers: { origin: 'https://konium.app', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, store, fetchFn);
    const cfg = await (await ask('/config')).json() as ServiceConfig;
    expect(Object.keys(JOBS).filter((k) => !cfg.jobs!.includes(k as never))).toEqual([]);
    const res = await ask('/job', { job: 'block', input }), got = await res.json() as { answer: { cannot: string; facts: unknown[]; data: { title: string } }; allowance: { left: number } };
    expect(res.status).toBe(200); expect(got.answer.cannot).toBe(''); expect(got.answer.data.title).toBe(EXAMPLE_ANSWER.title); expect(got.answer.facts.length).toBeGreaterThan(5); expect(got.allowance.left).toBe(24);
    expect(sent).toContain('KD-EX1833-SO8'); expect(sent).toContain(EXAMPLE_PAGES[1]!.text.slice(0, 30));
    expect((await ask('/job', { job: 'block', input: 'x' })).status).toBe(400);
    // The whole way: the app asks the service, which checks the answer, and the app checks it again. What comes out is what one check makes of it
    const before = globalThis.fetch; globalThis.fetch = ((url: string, init?: RequestInit) => ask(String(url).replace(/^.*\/api\/ai/, ''), init?.body ? JSON.parse(String(init.body)) : undefined)) as typeof fetch;
    try { const cfg0 = { aiMode: 'konium', aiProvider: 'openrouter', aiCustomBase: '', aiLocalBase: '', aiModels: {}, aiShareCache: false } as never; expect((await runJob(BLOCK, input, { mode: 'konium', cfg: cfg0 })).value).toEqual(BLOCK.check(EXAMPLE_ANSWER, input)); } finally { globalThis.fetch = before; }
  });
});

describe('an answer checked twice', () => {
  it('is what it was after the first time: a block, one with faults, and a refusal', () => {
    for (const a of [EXAMPLE_ANSWER, answer((x) => { x.ground = []; }), { cannot: 'It needs an inductor.' }]) { const once = BLOCK.check(a, input); expect(BLOCK.check(JSON.parse(JSON.stringify(once)), input)).toEqual(once); }
    expect(() => BLOCK.check({}, input)).toThrow('it holds no block');
  });
});
