/**
 * One request to the Design Builder from beginning to end: the model is asked, its list is put together and checked, and what
 * is wrong goes back to it, a few times at most. What comes out is a sheet, or its questions, or why it can't be built.
 */
import type { DesignAnswer, DesignInput } from '../ai/designJob';
import { compose, type Composed } from './compose';
import { loadBlockParts } from './parts';

/** How often a list with faults goes back. */
export const CORRECTIONS = 3;
export interface Asked { value: DesignAnswer; usage: { in: number; out: number; cost: number | null }; model: string }
export interface Built {
  answer: DesignAnswer;
  /** The sheet and what was found out about it; null while there are questions, or where it can't be built. */
  made: Composed | null;
  model: string; usage: { in: number; out: number; cost: number | null };
  /** How often the model was asked, and what was wrong each time a list went back. */
  rounds: number; put: string[][];
}
/** The list as the model gets it back. */
export const listOf = (a: DesignAnswer): string => JSON.stringify({ name: a.name, assumed: a.assumed, missing: a.missing, uses: a.uses });

export async function buildDesign(input: DesignInput, ask: (i: DesignInput) => Promise<Asked>, say: (what: string) => void = () => undefined): Promise<Built> {
  await loadBlockParts();
  const usage = { in: 0, out: 0, cost: null as number | null }, put: string[][] = [];
  let next = input, best: Built | null = null, first = '';
  for (let round = 1; ; round++) {
    say(round === 1 ? 'Choosing the blocks' : `Putting ${put.at(-1)!.length === 1 ? 'a fault' : `${put.at(-1)!.length} faults`} right (round ${round})`);
    const r = await ask(next);
    usage.in += r.usage.in; usage.out += r.usage.out; if (r.usage.cost !== null) usage.cost = (usage.cost ?? 0) + r.usage.cost;
    // (what was said of the design stays; what a round of corrections says is about the corrections)
    first ||= r.value.reply;
    const a = { ...r.value, reply: r.value.uses.length ? first : r.value.reply }, here = (made: Composed | null): Built => ({ answer: a, made, model: r.model, usage, rounds: round, put });
    if (!a.uses.length) return best && !a.cannot ? best : here(null);
    say('Checking and drawing');
    const made = compose(a.uses), faults = made.faults.length;
    if (!best || !best.made || faults < best.made.faults.length || (faults === best.made.faults.length && made.file)) best = here(made);
    best.rounds = round;
    if (!faults || round > CORRECTIONS || (put.length && JSON.stringify(put.at(-1)) === JSON.stringify(made.faults))) return best;
    put.push(made.faults);
    next = { ...input, previous: listOf(a), faults: made.faults };
  }
}
