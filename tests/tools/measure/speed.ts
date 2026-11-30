/**
 * Speed, measured: what the program takes for its heavy steps on the measuring boards
 * (tests/tools/measure/board.ts), each step timed by itself, as computation alone. Nothing is drawn
 * on a screen here: a frame's time on a graphics card is not in these numbers.
 */
import { readPcbDoc, writePcbDoc } from '../../../src/formats/altium/pcbdoc';
import { PcbEditor } from '../../../src/editors/pcb/PcbEditor';
import { runDrc } from '../../../src/model/drc';
import { computePour } from '../../../src/model/pour';
import { buildBoardModel } from '../../../src/render/gl3d/boardModel';
import { defaultGerberSetup, gerberFiles } from '../../../src/formats/gerber/gerber';
import { measureBoard } from './board';

/** The steps, in the order they are printed, each with what is timed. */
export const STEPS = [
  ['save', 'Save', 'the board written as a .PcbDoc file'],
  ['open', 'Open', 'the file read, and the board made ready to draw (its objects, its nets, its first picture)'],
  ['redraw', 'Redraw', 'the picture made again after an edit'],
  ['drc', 'Design rule check', 'every rule checked over the whole board'],
  ['pours', 'Pours', 'every polygon poured again'],
  ['model3d', '3D model', 'the board and its parts as a 3D model'],
  ['gerber', 'Gerber', 'every layer written as a Gerber file'],
] as const;
export type Step = (typeof STEPS)[number][0];

export interface BoardSpeed {
  /** The size asked for, and what the board holds. */
  size: number; objects: number; components: number; nets: number; bytes: number;
  /** What the design rule check found (a measuring board is made clean: 0). */
  violations: number;
  /** Megabytes of memory the open board takes: its objects, its nets and its picture, with the file's bytes apart (where the measuring can tell). */
  heap?: number;
  /** Milliseconds a step, the best of its runs. */
  ms: Record<Step, number>;
  /** Why a board has no numbers: it ran out of memory, or out of the time allowed. */
  failed?: string;
}
export interface Machine { cpu: string; cores: number; node: string; /** Milliseconds for a fixed piece of arithmetic: how fast this machine is, to tell machines apart. */ pace: number }
export interface BuildSpeed { build: string; date: string; machine: Machine; boards: BoardSpeed[] }

/**
 * The best of a step's runs, in milliseconds: run again until about a second and a half is spent (five runs at most), and
 * a step of under five seconds twice at least: one run alone can be caught by the machine's own pauses (a 3D model of
 * 1.4 s was once measured as 2.6 s, and named as slower when it was not).
 */
function best(run: () => void): number {
  let min = Infinity, spent = 0;
  for (let i = 0; i < 5 && (i === 0 || spent < 1500 || (i === 1 && min < 5000)); i++) {
    const t = performance.now();
    run();
    const d = performance.now() - t;
    min = Math.min(min, d); spent += d;
  }
  return Math.round(min * 10) / 10;
}

/** A fixed piece of arithmetic, timed: sorting and square roots, the same on every machine. */
export function pace(): number {
  const work = () => {
    let seed = 12345, sum = 0;
    const a = new Float64Array(400_000);
    for (let i = 0; i < a.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; a[i] = seed; }
    a.sort();
    for (let i = 0; i < 4_000_000; i++) sum += Math.sqrt(a[i % a.length]! + i);
    return sum;
  };
  work();
  return best(work);
}

/** One board measured: made, then each step timed by itself. */
/** The memory in use after a collection, in bytes (only where the process was started so that one can be asked for). */
function heapNow(): number | undefined {
  const g = globalThis as unknown as { gc?: () => void; process?: { memoryUsage?: () => { heapUsed: number } } };
  if (!g.gc || !g.process?.memoryUsage) return undefined;
  g.gc(); g.gc();
  return g.process.memoryUsage().heapUsed;
}

export async function measure(size: number, say: (s: string) => void = () => undefined): Promise<BoardSpeed> {
  let made: ReturnType<typeof measureBoard> | null = measureBoard(size);
  let bytes = writePcbDoc(made);
  const ms = {} as Record<Step, number>;
  const step = (k: Step, run: () => void) => { ms[k] = best(run); say(`  ${k} ${ms[k]} ms`); };
  // (a save with every object written anew, as after edits all over the board)
  step('save', () => { for (const k of made!.streams.keys()) made!.dirty.add(k); bytes = writePcbDoc(made!); });
  made = null;
  let ed: PcbEditor | null = null;
  step('open', () => { ed = null; ed = new PcbEditor(readPcbDoc(bytes, 'Measure.PcbDoc')); ed.scene(); });
  // Memory: of the board opened once. An editor just made is held by the timers it set (its online check), so the ones
  // the timing made are let go first, by letting those timers run. (Until 26.217 the memory was read straight after the
  // timing: a board that opened fast enough to be timed several times was counted that many times over.)
  ed = null;
  await new Promise((r) => setTimeout(r, 400));
  const empty = heapNow();
  ed = new PcbEditor(readPcbDoc(bytes, 'Measure.PcbDoc'));
  (ed as PcbEditor).scene();
  const doc = (ed as PcbEditor).doc;
  const full = heapNow();
  const mem = empty !== undefined && full !== undefined ? full - empty : undefined;
  step('redraw', () => { ed!.invalidate(); ed!.scene(); });
  let violations = 0;
  step('drc', () => { violations = runDrc(doc).violations.length; });
  step('pours', () => { for (const p of doc.polygons) computePour(doc, p); });
  step('model3d', () => { buildBoardModel(doc); });
  step('gerber', () => { gerberFiles(doc, defaultGerberSetup(doc)); });
  return { size, objects: doc.prims.length, components: doc.components.length, nets: doc.nets.length, bytes: bytes.byteLength, violations, ...(mem ? { heap: Math.round(mem / 1e6) } : {}), ms };
}

/** Whether two machines' numbers can be set side by side: the same processor, at about the same pace. */
export const comparable = (a: Machine, b: Machine): boolean => a.cpu === b.cpu && a.cores === b.cores && Math.abs(a.pace - b.pace) <= 0.15 * Math.max(a.pace, b.pace);

/**
 * The steps a build takes longer for than the build before it, on a machine that compares: by half
 * as much again and by 100 ms at least (the same build measured twice on a shared machine differs
 * by up to a third, and a fault of the kind this is for, a time that grows with the square of the
 * board, is many times over).
 */
export function slower(before: BuildSpeed, now: BuildSpeed): { size: number; step: Step; before: number; now: number }[] {
  if (!comparable(before.machine, now.machine)) return [];
  const out: { size: number; step: Step; before: number; now: number }[] = [];
  for (const b of now.boards) {
    const was = before.boards.find((x) => x.size === b.size);
    if (!was) continue;
    if (b.failed || was.failed) continue;
    for (const [k] of STEPS) if (b.ms[k] > was.ms[k] * 1.5 && b.ms[k] - was.ms[k] >= 100) out.push({ size: b.size, step: k, before: was.ms[k], now: b.ms[k] });
  }
  return out;
}
