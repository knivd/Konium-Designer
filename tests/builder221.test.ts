/**
 * 26.221: the Component Builder and a large part.
 *
 * A package of 484 balls came back some twenty pins short, whatever the model: the pins job was
 * asked once, of the first six pages of the pin table, and an answer cut off at its length was
 * kept up to its last whole pin with nothing said. The pins are now read step by step (a few pages
 * at a time, an answer that is cut off gone on from), counted against the package, and what is
 * still missing is said. With it: what the designer asks of the symbol in their own words, and a
 * symbol in several parts.
 *
 * No model is called here: the answers are stand-ins that behave as a model's do (a table over
 * several pages, an answer that stops at a length).
 */
import { describe, expect, it } from 'vitest';
import { LARGE_PART, PINS, parseJsonAnswer, type PageText, type PinsInput, type PinsRead, type SymbolPin } from '../src/ai/jobs';
import type { JobResult } from '../src/ai/client';
import { ANSWERS_PER_STEP, PAGES_PER_STEP, countedPins, mergePins, pinSteps, readAllPins, tableRunsOn } from '../src/ai/pinsRead';
import { autoParts, buildSymbol, partsOf, sidesOf } from '../src/ai/symbol';
import { newSymbolDraft, symbolChecks } from '../src/app/dialogs/AiSymbol';
import { SR } from '../src/model/sch';

/** A grid of 22 by 22 balls, numbered as such packages are (no I, O, Q, S, X or Z). */
const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'R', 'T', 'U', 'V', 'W', 'Y', 'AA', 'AB'];
const BALLS: SymbolPin[] = ROWS.flatMap((r, ri) => Array.from({ length: 22 }, (_, c): SymbolPin => {
  const k = ri * 22 + c;
  // A quarter of them supplies and grounds, the rest I/O in eight banks, a few configuration pins
  if (k % 4 === 0) return { number: `${r}${c + 1}`, name: k % 8 === 0 ? 'GND' : k % 16 === 4 ? 'VCCINT' : `VCCIO${(k >> 4) % 8}`, activeLow: false, type: k % 8 === 0 ? 'ground' : 'power', group: k % 8 === 0 ? 'Ground' : k % 16 === 4 ? 'Core supply' : 'I/O supply', description: 'Supply' };
  if (k % 97 === 1) return { number: `${r}${c + 1}`, name: `CFG${k}`, activeLow: false, type: 'input', group: 'Configuration', description: 'Configuration' };
  return { number: `${r}${c + 1}`, name: `IO_B${(k >> 6) % 8}_${k}`, activeLow: false, type: 'io', group: `Bank ${(k >> 6) % 8}`, description: 'User I/O' };
}));
/** The table over six pages, 81 balls a page (the last one shorter), each line "A1 NAME". */
const PER_PAGE = 81;
const TABLE: PageText[] = Array.from({ length: Math.ceil(BALLS.length / PER_PAGE) }, (_, i) => ({ page: 10 + i, text: `Table 4. Ball assignment${i ? ' (continued)' : ''}\n${BALLS.slice(i * PER_PAGE, (i + 1) * PER_PAGE).map((b) => `${b.number} ${b.name}`).join('\n')}` }));
const onPages = (pages: PageText[]) => BALLS.filter((b) => pages.some((p) => p.text.split('\n').some((l) => l.startsWith(`${b.number} `))));
const base = (pins = 484) => ({ device: 'XQ7 484', variant: { partNumbers: ['XQ7-484'], package: 'FBGA-484', pins, pinout: 'A', leadForm: 'ball' as const }, pageCount: 60 });
const result = (value: PinsRead, extra: Partial<JobResult<PinsRead>> = {}): JobResult<PinsRead> => ({ value, usage: { in: 1000, out: 500, cost: 0.01 }, model: 'stand-in', ...extra });
const read = (pins: SymbolPin[], cut = false): PinsRead => ({ kind: 'ic', prefix: 'U', pins, pages: [], notes: '', ...(cut ? { cut: true } : {}) });

/** A stand-in model: the pins on the pages given that are not read already, as many as one answer holds. */
const model = (perAnswer: number, log: PinsInput[] = []) => async (input: PinsInput): Promise<JobResult<PinsRead>> => {
  log.push(input);
  const have = new Set((input.have ?? []).map((n) => n.toUpperCase()));
  const left = onPages(input.pages).filter((b) => !have.has(b.number.toUpperCase()));
  return result({ ...read(left.slice(0, perAnswer), left.length > perAnswer), pages: input.pages.map((p) => p.page) });
};
const steps = (pages: PageText[]) => pinSteps(pages.map((p) => p.page), []).map((st) => ({ pages: st.pages.map((n) => pages.find((p) => p.page === n)!), pictures: [] }));

describe('an answer cut off at its length is said to be (26.221)', () => {
  it('the JSON kept up to its last whole pin carries a mark the pins job reads; a whole answer carries none', () => {
    const whole = '{"kind": "ic", "prefix": "U", "pins": [{"number": "1", "name": "A"}, {"number": "2", "name": "B"}], "pages": [3], "notes": ""}';
    const stopped = '{"kind": "ic", "prefix": "U", "pins": [{"number": "1", "name": "A"}, {"number": "2", "name": "B"}, {"number": "3", "na';
    const input: PinsInput = { ...base(8), pages: [], pictures: [] };
    expect(PINS.check(parseJsonAnswer(whole), input).cut).toBeUndefined();
    const got = PINS.check(parseJsonAnswer(stopped), input);
    expect(got.cut).toBe(true);
    expect(got.pins.map((p) => p.number)).toEqual(['1', '2']);
    // (a whole answer with words after it is whole; the mark does not show in what the answer is)
    expect(PINS.check(parseJsonAnswer(`${whole}\nThat is the table.`), input).cut).toBeUndefined();
    expect(parseJsonAnswer(stopped)).toEqual({ kind: 'ic', prefix: 'U', pins: [{ number: '1', name: 'A' }, { number: '2', name: 'B' }] });
    // The service's own check hands the mark on as a field
    expect(PINS.check({ ...(parseJsonAnswer(whole) as object), cut: true }, input).cut).toBe(true);
  });

  it('the job is told what is read already, what the designer asks, and to be brief; none left is an answer', () => {
    const text = (i: Partial<PinsInput>) => { const m = PINS.messages({ ...base(), pages: TABLE.slice(0, 1), pictures: [], ...i }); const c = m[1]!.content; return typeof c === 'string' ? c : JSON.stringify(c); };
    expect(text({})).not.toMatch(/designer asks|read already|leave every description/);
    const t = text({ instructions: 'four parts by bank and two power parts', have: ['A1', 'A2', 'B7'], parts: ['Bank 0', 'Power'], brief: true });
    expect(t).toContain('The designer asks: four parts by bank and two power parts');
    expect(t).toContain('This is a large part: leave every description empty.');
    expect(t).toContain('Pins read already (3): A1 A2 B7');
    expect(t).toContain('Symbol parts in use: Bank 0, Power.');
    expect(String(PINS.messages({ ...base(), pages: [], pictures: [] })[0]!.content)).toMatch(/part: only when the designer asks/);
    // No pins in an answer: a fault for a first answer, an answer when some are read already
    expect(() => PINS.check({ kind: 'ic', prefix: 'U', pins: [] }, { ...base(), pages: [], pictures: [] })).toThrow(/No pins were read/);
    expect(PINS.check({ kind: 'ic', prefix: 'U', pins: [] }, { ...base(), pages: [], pictures: [], have: ['A1'] }).pins).toEqual([]);
    // A pin's part is kept
    expect(PINS.check({ pins: [{ number: 'A1', name: 'VCC', type: 'power', part: 'Power' }] }, { ...base(), pages: [], pictures: [] }).pins[0]).toMatchObject({ part: 'Power' });
    expect(PINS.version).toBe(2);
  });
});

describe('the pins read step by step (26.221)', () => {
  it('a table\'s pages go a few at a time, pictures with the first step, and a grid of balls is followed past the pages named', () => {
    expect(pinSteps([10, 11, 12, 13, 14, 15], [10, 11, 12])).toEqual([{ pages: [10, 11, 12, 13], pictures: [10, 11, 12] }, { pages: [14, 15], pictures: [] }]);
    expect(pinSteps([7], [7])).toEqual([{ pages: [7], pictures: [7] }]);
    expect(pinSteps([], [])).toEqual([{ pages: [], pictures: [] }]);
    expect(PAGES_PER_STEP).toBe(4);
    // The survey named the table's first two pages; it runs on over four more, and stops at a page of prose
    const all = [...TABLE, { page: 16, text: 'Section 5. Electrical characteristics. The device operates from a core supply of 1.0 V.' }];
    expect(tableRunsOn([10, 11], all, 484)).toEqual([10, 11, 12, 13, 14, 15]);
    // A table of plain numbers is left as it was named
    expect(tableRunsOn([3], [{ page: 3, text: '1 VCC\n2 GND\n3 OUT' }, { page: 4, text: '4 IN' }], 8)).toEqual([3]);
  });

  it('a package of 484 balls comes back whole: the answers that are cut off are gone on from, the pages after the first are read', async () => {
    const log: PinsInput[] = [];
    const said: string[] = [];
    // One answer holds 180 pins; a step of four pages has 324 balls on it
    const got = await readAllPins(base(), steps(TABLE), model(180, log), (t) => said.push(t));
    expect(got.read.pins).toHaveLength(484);
    expect(new Set(got.read.pins.map((p) => p.number)).size).toBe(484);
    expect(countedPins(got.read.pins)).toBe(484);
    // Step 1 (324 balls): 180, then 144; step 2 (160 balls): 160
    expect([got.answers, got.cut]).toEqual([3, 1]);
    expect(log.map((i) => [i.pages.map((p) => p.page).join(), i.have?.length ?? 0])).toEqual([['10,11,12,13', 0], ['10,11,12,13', 180], ['14,15', 324]]);
    expect(said[0]).toMatch(/180 of 484 pins so far: the answer was cut off at its length, asking for the rest/);
    expect(said[1]).toMatch(/324 of 484 pins so far: reading on, pages 14, 15/);
    // In the package's own order, and the usage is the sum
    expect(got.read.pins.slice(0, 3).map((p) => p.number)).toEqual(['A1', 'A2', 'A3']);
    expect(got.read.pins.at(-1)!.number).toBe('AB22');
    expect(got.usage).toEqual({ in: 3000, out: 1500, cost: 0.03 });
    expect(got.read.pages).toEqual([10, 11, 12, 13, 14, 15]);
    expect(got.read.cut).toBeUndefined();
  });

  it('a small part takes one answer, as before, and stops when the count is reached', async () => {
    const log: PinsInput[] = [];
    const small = BALLS.slice(0, 8);
    const got = await readAllPins(base(8), [{ pages: TABLE.slice(0, 1), pictures: [] }, { pages: TABLE.slice(1, 2), pictures: [] }], async (input) => { log.push(input); return result(read(small)); });
    expect([got.read.pins.length, got.answers, got.cut, log.length]).toEqual([8, 1, 0, 1]);
    expect(log[0]!.have).toBeUndefined();
  });

  it('what a reading leaves missing is said in numbers, not handed over as if whole', async () => {
    // A service that has not learnt to go on (it takes no notice of what is read already): the same 460 again
    const stuck = async (input: PinsInput) => result({ ...read(BALLS.slice(0, 460)), pages: input.pages.map((p) => p.page) });
    const got = await readAllPins(base(), steps(TABLE), stuck);
    expect(got.read.pins).toHaveLength(460);
    // (one answer a step: nothing new came, so the step is not asked again)
    expect(got.answers).toBe(2);
    const draft = newSymbolDraft(got.read, 'XQ7-484', 'FPGA');
    const checks = symbolChecks(draft, { pins: 484 }, null);
    expect(checks.find((c) => c.level === 'warning')!.text).toMatch(/^460 of the package's 484 pins were read: 24 are missing\./);
    // A whole reading has no such line
    const whole = await readAllPins(base(), steps(TABLE), model(1000));
    expect(symbolChecks(newSymbolDraft(whole.read, 'XQ7-484', 'FPGA'), { pins: 484 }, null).some((c) => /missing/.test(c.text))).toBe(false);
    // An answer that is cut off again and again is not asked for ever
    let asked = 0;
    const drip = async (input: PinsInput) => { asked++; const have = new Set(input.have ?? []); return result(read(BALLS.filter((b) => !have.has(b.number)).slice(0, 2), true)); };
    await readAllPins(base(), [{ pages: TABLE.slice(0, 1), pictures: [] }], drip);
    expect(asked).toBe(ANSWERS_PER_STEP);
  });

  it('a reading others accepted comes whole in one answer; pins met twice are kept once', async () => {
    const got = await readAllPins(base(), steps(TABLE), async () => result(read(BALLS), { cached: { acceptedBy: 3 } }));
    expect([got.answers, got.cached]).toEqual([1, { acceptedBy: 3 }]);
    const all = BALLS.slice(0, 3).map((p) => ({ ...p }));
    expect(mergePins(all, [{ ...BALLS[1]!, number: 'a2' }, BALLS[5]!])).toBe(1);
    expect(all.map((p) => p.number)).toEqual(['A1', 'A2', 'A3', 'A6']);
    // An exposed pad and shield tabs are not counted against the package
    expect(countedPins([{ number: '1' }, { number: 'EP' }, { number: 'SH1' }, { number: 'MP2' }, { number: '2' }])).toBe(2);
  });
});

describe('a symbol in several parts (26.221)', () => {
  const pinsOf = (bags: ReturnType<typeof buildSymbol>['bags']) => bags.filter((b) => b.int('RECORD', -1) === SR.PIN);
  const rects = (bags: ReturnType<typeof buildSymbol>['bags']) => bags.filter((b) => b.int('RECORD', -1) === SR.RECTANGLE);

  it('a symbol whose pins name no part is one part, drawn as it always was', () => {
    const pins = BALLS.slice(0, 12);
    expect(partsOf(pins)).toEqual({ names: [''], of: pins.map(() => 0) });
    const made = buildSymbol({ kind: 'ic', prefix: 'U', pins }, { name: 'One' });
    expect([made.parts, made.bags[0]!.int('PARTCOUNT'), rects(made.bags).length]).toEqual([1, 2, 1]);
    expect(pinsOf(made.bags).every((b) => b.int('OWNERPARTID') === 1)).toBe(true);
    // (26.279: its body is centred on the reference point)
    const r = rects(made.bags)[0]!;
    expect([r.int('LOCATION.X', 0) + r.int('CORNER.X', 0), r.int('LOCATION.Y', 0) + r.int('CORNER.Y', 0)]).toEqual([0, 0]);
  });

  it('a large package is divided when nothing says how: supplies and grounds in parts of their own, the rest by their groups', () => {
    const divided = autoParts(BALLS);
    const parts = partsOf(divided);
    expect(parts.names.length).toBeGreaterThan(4);
    // Every pin is in a part, and no part is larger than its kind may be
    expect(divided.every((p) => p.part)).toBe(true);
    const sizes = parts.names.map((_, k) => parts.of.filter((x) => x === k).length);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(484);
    const supply = (name: string) => divided.filter((p) => p.part === name).every((p) => p.type === 'power' || p.type === 'ground');
    parts.names.forEach((n, k) => expect(sizes[k], n).toBeLessThanOrEqual(supply(n) ? 80 : 64));
    // The supply parts come after the others, and hold every supply and ground pin
    const firstSupply = parts.names.findIndex(supply);
    expect(parts.names.slice(firstSupply).every(supply)).toBe(true);
    expect(parts.names.slice(0, firstSupply).some(supply)).toBe(false);
    expect(divided.filter((p) => p.type === 'power' || p.type === 'ground').every((p) => /^Power( \d+)?$/.test(p.part!))).toBe(true);
    expect(parts.names.filter((n) => /^Power/.test(n)).length).toBe(Math.ceil(121 / 80));
    // A bank is kept together where it fits
    const bank3 = new Set(divided.filter((p) => p.group === 'Bank 3').map((p) => p.part));
    expect(bank3.size).toBe(1);
    // A new draft of a large part is divided so; a small one is not
    expect(partsOf(newSymbolDraft(read(BALLS), 'X', '').read.pins).names.length).toBe(parts.names.length);
    expect(partsOf(newSymbolDraft(read(BALLS.slice(0, LARGE_PART)), 'X', '').read.pins).names).toEqual(['']);
  });

  it('each part is a rectangle of its own with its pins round it, no two on one place; a supply part has supplies left and grounds right', () => {
    const pins = autoParts(BALLS), parts = partsOf(pins);
    const made = buildSymbol({ kind: 'ic', prefix: 'U', pins }, { name: 'XQ7-484', footprint: 'FBGA-484' });
    expect([made.parts, made.bags[0]!.int('PARTCOUNT')]).toEqual([parts.names.length, parts.names.length + 1]);
    expect(rects(made.bags).map((b) => b.int('OWNERPARTID')).sort((a, b) => a - b)).toEqual(parts.names.map((_, k) => k + 1));
    const drawn = pinsOf(made.bags);
    expect(drawn).toHaveLength(484);
    for (let k = 1; k <= parts.names.length; k++) {
      const mine = drawn.filter((b) => b.int('OWNERPARTID') === k);
      expect(mine.length, parts.names[k - 1]).toBe(parts.of.filter((x) => x === k - 1).length);
      expect(new Set(mine.map((b) => `${b.get('LOCATION.X')},${b.get('LOCATION.Y')}`)).size).toBe(mine.length);
    }
    // (26.279) Every part is centred on the reference point, the designator and comment above the tallest
    expect(rects(made.bags).every((b) => b.int('LOCATION.Y', 0) === -b.int('CORNER.Y', 0) && b.int('LOCATION.X', 0) === -b.int('CORNER.X', 0))).toBe(true);
    const top = Math.max(...rects(made.bags).map((b) => b.int('CORNER.Y', 0)));
    expect(made.bags.find((b) => b.int('RECORD', -1) === SR.DESIGNATOR)!.int('LOCATION.Y', 0)).toBeGreaterThanOrEqual(top);
    const sides = sidesOf({ kind: 'ic', pins });
    pins.forEach((p, i) => { if (/^Power/.test(p.part!)) expect(sides[i]).toBe(p.type === 'power' ? 'left' : 'right'); });
    // The symbol's own text and its footprint belong to every part
    expect(made.bags.filter((b) => b.int('RECORD', -1) === SR.DESIGNATOR).map((b) => b.int('OWNERPARTID'))).toEqual([-1]);
  });

  it('the parts the model gave, as the designer asked for them, are kept: four by bank and two for power', () => {
    // A stand-in answer to "four parts by bank and two power parts"
    const asked = BALLS.map((p): SymbolPin => ({ ...p, part: p.type === 'ground' ? 'Power 2' : p.type === 'power' ? 'Power' : `Banks ${Math.floor(Number(/\d/.exec(p.group)?.[0] ?? 0) / 2) * 2}-${Math.floor(Number(/\d/.exec(p.group)?.[0] ?? 0) / 2) * 2 + 1}` }));
    const draft = newSymbolDraft(read(asked), 'XQ7-484', 'FPGA');
    const parts = partsOf(draft.read.pins);
    expect(parts.names).toEqual(['Banks 0-1', 'Banks 2-3', 'Banks 4-5', 'Banks 6-7', 'Power 2', 'Power']);
    expect(buildSymbol(draft.read, { name: 'XQ7-484', sides: draft.sides }).parts).toBe(6);
    expect(symbolChecks(draft, { pins: 484 }, null).find((c) => c.level === 'note')!.text).toMatch(/^A symbol in 6 parts: A Banks 0-1 \(\d+\), B Banks 2-3/);
    // A pin that names no part among pins that do goes with the first
    expect(partsOf([{ ...asked[1]!, part: 'X' }, { ...asked[2]!, part: undefined }]).of).toEqual([0, 0]);
  });
});
