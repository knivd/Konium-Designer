/**
 * A variant's pins read in as many answers as it takes.
 *
 * One answer has a length it cannot pass, and a pin table can be longer than that: a package of
 * 484 balls is some twenty thousand tokens of pins, and its table runs over many pages. Until
 * 26.221 the pins job was asked once, of the first six pages, and an answer cut off at its length
 * was kept up to its last whole pin with nothing said: such a part came back some twenty pins
 * short, whatever the model.
 *
 * Now the table is read a few pages at a time. After each answer the pins are counted: an answer
 * that was cut off (jobs.ts says so) is asked to go on from what has been read, with the numbers
 * read already given so that only the others come back; the next pages follow until the package's
 * count is reached or the pages run out. What is still missing then is said, in numbers.
 */
import type { JobResult, Usage } from './client';
import type { PageText, Picture, PinsInput, PinsRead, SymbolPin } from './jobs';
import { byNumber } from './symbol';

/** Pages of a pin table sent in one step, and the answers one step may take (each asks only for what the last left). */
export const PAGES_PER_STEP = 4, ANSWERS_PER_STEP = 6;
/** The pages of a pin table that are read at all (a table longer than this is a book). */
export const MOST_PIN_PAGES = 48;

/** Pins that are not counted in a package's pin count: an exposed pad, shield and mounting tabs. */
const EXTRA = /^(EP|SH|SHIELD|MH|MP)\d*$/i;
export const countedPins = (pins: { number: string }[]): number => pins.filter((p) => !EXTRA.test(p.number)).length;

/** The steps a pin table's pages are read in: a few pages each, pictures with the first step alone (a pin diagram is at the table's head). */
export function pinSteps(pages: number[], pictures: number[], perStep = PAGES_PER_STEP): { pages: number[]; pictures: number[] }[] {
  const list = pages.slice(0, MOST_PIN_PAGES);
  if (!list.length) return [{ pages: [], pictures: [] }];
  const out: { pages: number[]; pictures: number[] }[] = [];
  for (let i = 0; i < list.length; i += perStep) out.push({ pages: list.slice(i, i + perStep), pictures: i === 0 ? pictures.filter((n) => list.slice(0, perStep).includes(n)) : [] });
  return out;
}

/**
 * Pages that carry on a pin table past the pages named for it: the pages straight after the last
 * one, for as long as each is full of pin numbers of the kind the table has (A1, AB22 for a grid
 * of balls; a column of numbers otherwise).
 */
export function tableRunsOn(named: number[], pages: PageText[], expected: number): number[] {
  if (!named.length || expected <= 0) return named;
  const byPage = new Map(pages.map((p) => [p.page, p.text]));
  const balls = (t: string) => (t.match(/\b[A-HJ-NP-RT-WY]{1,2}\d{1,2}\b/g) ?? []).length;
  const grid = named.some((n) => balls(byPage.get(n) ?? '') >= 12);
  if (!grid) return named;
  const out = [...named];
  for (let n = Math.max(...named) + 1; out.length < MOST_PIN_PAGES && balls(byPage.get(n) ?? '') >= 12; n++) out.push(n);
  return out;
}

export interface PinsReading {
  read: PinsRead;
  usage: Usage;
  model: string;
  /** How many answers it took, and how many of them were cut off at their length. */
  answers: number; cut: number;
  /** Read before by others and accepted (the first answer came from the shared readings and was whole). */
  cached?: { acceptedBy: number };
}

/** More pins added to those read: a number met already is left as it was. How many were new. */
export function mergePins(all: SymbolPin[], more: SymbolPin[]): number {
  const have = new Set(all.map((p) => p.number.toUpperCase()));
  let added = 0;
  for (const p of more) {
    const k = p.number.toUpperCase();
    if (have.has(k)) continue;
    have.add(k); all.push(p); added++;
  }
  return added;
}

/**
 * The pins of a variant, read step by step. `ask` runs the pins job once (the caller chooses the
 * model, the shared reading's key for the first answer, and shows progress by `say`).
 */
export async function readAllPins(
  base: Omit<PinsInput, 'pages' | 'pictures' | 'have' | 'parts'>,
  steps: { pages: PageText[]; pictures: Picture[] }[],
  ask: (input: PinsInput, first: boolean) => Promise<JobResult<PinsRead>>,
  say: (text: string) => void = () => undefined,
): Promise<PinsReading> {
  const expected = base.variant.pins || 0;
  let read: PinsRead | null = null, model = '', answers = 0, cut = 0, cached: PinsReading['cached'];
  const usage: Usage = { in: 0, out: 0, cost: 0 };
  const add = (u: Usage) => { usage.in += u.in; usage.out += u.out; usage.cost = usage.cost === null || u.cost === null ? null : usage.cost + u.cost; };
  const enough = () => expected > 0 && !!read && countedPins(read.pins) >= expected;
  for (let s = 0; s < steps.length && !enough(); s++) {
    const step = steps[s]!;
    for (let round = 0; round < ANSWERS_PER_STEP; round++) {
      const first = answers === 0;
      const have: SymbolPin[] = (read as PinsRead | null)?.pins ?? [];
      const input: PinsInput = {
        ...base, pages: step.pages, pictures: round === 0 ? step.pictures : [],
        ...(have.length ? { have: have.map((p) => p.number), parts: [...new Set(have.map((p) => p.part ?? '').filter(Boolean))] } : {}),
      };
      if (!first) say(`${have.length}${expected ? ` of ${expected}` : ''} pins so far: ${round ? 'the answer was cut off at its length, asking for the rest' : `reading on, page${step.pages.length === 1 ? '' : 's'} ${step.pages.map((p) => p.page).join(', ')}`}…`);
      const r = await ask(input, first);
      answers++; add(r.usage); model = r.model || model;
      if (first && r.cached) cached = r.cached;
      if (r.value.cut) cut++;
      let added: number;
      if (!read) { read = { ...r.value, pins: [...r.value.pins] }; delete read.cut; added = read.pins.length; }
      else {
        added = mergePins(read.pins, r.value.pins);
        // (what was asked of the symbol as a whole is answered with the first pins)
        read.look ??= r.value.look; read.asked ??= r.value.asked;
        read.pages = [...new Set([...read.pages, ...r.value.pages])].sort((a, b) => a - b);
        if (r.value.notes && !read.notes.includes(r.value.notes)) read.notes = `${read.notes} ${r.value.notes}`.trim().slice(0, 600);
      }
      // This step's pages have given what they hold: the answer was whole, or it brought nothing new
      if (enough() || !r.value.cut || !added) break;
    }
  }
  if (!read) throw new Error('No pins were read');
  read.pins.sort((a, b) => byNumber(a.number, b.number));
  return { read, usage, model, answers, cut, ...(cached && answers === 1 ? { cached } : {}) };
}
