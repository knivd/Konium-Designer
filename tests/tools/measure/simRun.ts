/**
 * The SPICE simulator measured against ngspice: each of Konium's own measuring circuits
 * (simCircuits.ts) run by both, and the signals set side by side (simCompare.ts).
 *
 * The reference is ngspice itself, compiled to WebAssembly (the eecircuit-engine package, MIT,
 * a development dependency used for nothing else), run here in Node with the same netlist text.
 */
import { Simulation } from 'eecircuit-engine';
import { readNetlist } from '../../../src/sim/netlist';
import { Simulator } from '../../../src/sim/engine';
import { SIM_CIRCUITS, netlistOf, type SimCircuit, type SimRun } from './simCircuits';
import { compareAc, compareDc, compareOp, compareOsc, compareTran, signalNodes, type SimScore, type Wave } from './simCompare';

/**
 * The reference is the yardstick, so it is run a thousand times tighter than it comes (RELTOL 1e-6 for 1e-3, and its
 * other tolerances with it): what is left between the two is then Konium's own error, run as it comes.
 */
export const REFERENCE_OPTIONS = '.options reltol=1e-6 vntol=1e-9 abstol=1e-13 chgtol=1e-16';

type Vectors = { x: number[]; of: Map<string, { re: number[]; im?: number[] }> };

/** Konium's answer: every node's voltage and every source's current, by lower-case name (v(node), i(source)). */
function konium(text: string): Vectors {
  const ckt = readNetlist(text, { title: true });
  if (ckt.errors.length) throw new Error(`the netlist was not taken: ${ckt.errors.map((e) => e.message).join('; ')}`);
  const p = new Simulator(ckt).run()[0];
  if (!p) throw new Error('no answer');
  const of = new Map<string, { re: number[]; im?: number[] }>();
  for (const v of p.vectors) {
    const cur = /^(.*)#branch$/.exec(v.name);
    if (!cur && /\[/.test(v.name)) continue;
    of.set(cur ? `i(${cur[1]!.toLowerCase()})` : `v(${v.name.toLowerCase()})`, { re: Array.from(v.re), im: v.im ? Array.from(v.im) : undefined });
  }
  return { x: p.x ? Array.from(p.x.values) : [0], of };
}

interface RefData { name: string; type: string; values: number[] | { real: number; img: number }[] }
/** The reference's answer, in the same shape. */
async function reference(sim: Simulation, text: string): Promise<Vectors> {
  sim.setNetList(text);
  const r = await sim.runSim() as unknown as { numPoints: number; dataType: 'real' | 'complex'; data: RefData[] };
  const err = sim.getError().filter((e) => /error|fatal|singular|abort/i.test(e) && !/^warning/i.test(e));
  if (!r?.data?.length || !r.numPoints) throw new Error(`the reference gave no answer${err.length ? `: ${err.slice(0, 3).join(' | ')}` : ''}`);
  const of = new Map<string, { re: number[]; im?: number[] }>();
  let x: number[] = [0];
  r.data.forEach((d, i) => {
    const vals = d.values as (number | { real: number; img: number })[];
    const re = vals.map((v) => (typeof v === 'number' ? v : v.real)), im = r.dataType === 'complex' ? vals.map((v) => (typeof v === 'number' ? 0 : v.img)) : undefined;
    // (the first is what is swept: time, frequency, a source's value)
    if (i === 0 && /^(time|frequency|.*sweep\)?)$/i.test(d.name)) { x = re; return; }
    of.set(d.name.toLowerCase().replace(/^([^()]+)#branch$/, 'i($1)'), { re, im });
  });
  return { x, of };
}

/** A signal out of a simulator's answer: a node against ground or against another, or a source's current. */
function wave(v: Vectors, signal: string): Wave | null {
  const s = signalNodes(signal);
  const get = (n: string) => (n === '0' || n === 'gnd' ? { re: v.x.map(() => 0), im: undefined as number[] | undefined } : v.of.get(n));
  const a = s.current ? get(`i(${s.current})`) : s.plus ? get(`v(${s.plus})`) : undefined;
  if (!a) return null;
  if (!s.minus) return { x: v.x, re: a.re, im: a.im };
  const b = get(`v(${s.minus})`);
  if (!b) return null;
  return { x: v.x, re: a.re.map((y, i) => y - b.re[i]!), im: a.im && b.im ? a.im.map((y, i) => y - b.im![i]!) : a.im };
}

export interface SimRunTime { circuit: string; card: string; konium: number; reference: number }
export interface SimResults {
  /** The reference simulator, as it names itself. */
  reference: string;
  circuits: { name: string; what: string; parts: string }[];
  scores: SimScore[];
  /** A run that gave no numbers, with why. */
  failed: { circuit: string; card: string; why: string }[];
  times: SimRunTime[];
}

function scoreOf(c: SimCircuit, run: SimRun, signal: string, got: Wave, ref: Wave): SimScore {
  const kind = /^\.(\w+)/.exec(run.card)![1]!.toLowerCase();
  if (kind === 'op') return compareOp(c.name, run.card, signal, got.re[0]!, ref.re[0]!);
  if (kind === 'dc') return compareDc(c.name, run.card, signal, got, ref);
  if (kind === 'ac') return compareAc(c.name, run.card, signal, got, ref);
  if (run.oscillates) return compareOsc(c.name, run.card, signal, got, ref, run.oscillates.from);
  return compareTran(c.name, run.card, signal, got, ref, readNetlist(`*\n${run.card}\n.end`, { title: true }).analyses.flatMap((a) => (a.kind === 'tran' ? [a.tstep] : []))[0] ?? 0);
}

export async function simScores(say: (s: string) => void = () => undefined, only?: string): Promise<SimResults> {
  const sim = new Simulation();
  await sim.start();
  const info = sim.getInitInfo();
  const out: SimResults = { reference: (/ngspice-[\d.]+/i.exec(info) ?? ['ngspice'])[0]!, circuits: [], scores: [], failed: [], times: [] };
  for (const c of SIM_CIRCUITS) {
    if (only && !c.name.toLowerCase().includes(only.toLowerCase())) continue;
    out.circuits.push({ name: c.name, what: c.what, parts: c.parts });
    for (const run of c.runs) {
      const text = netlistOf(c, run);
      try {
        const t0 = performance.now();
        const k = konium(text);
        const t1 = performance.now();
        const r = await reference(sim, text.replace(/\n\.end\n$/, `\n${REFERENCE_OPTIONS}\n.end\n`));
        const t2 = performance.now();
        out.times.push({ circuit: c.name, card: run.card, konium: Math.round(t1 - t0), reference: Math.round(t2 - t1) });
        // An answer that stops short is no answer: a sweep or a transient is compared only where both went to its end
        const ends = (v: Vectors) => v.x[v.x.length - 1]!;
        if (k.x.length !== 1 || r.x.length !== 1) {
          const far = Math.max(Math.abs(ends(k)), Math.abs(ends(r)));
          if (Math.abs(ends(k) - ends(r)) > 1e-6 * far) throw new Error(`${Math.abs(ends(k)) < Math.abs(ends(r)) ? 'Konium' : 'the reference'} stopped at ${Math.min(Math.abs(ends(k)), Math.abs(ends(r))).toPrecision(4)} of ${far.toPrecision(4)}`);
        }
        for (const signal of run.signals) {
          const a = wave(k, signal), b = wave(r, signal);
          if (!a || !b) { out.failed.push({ circuit: c.name, card: run.card, why: `${signal} is not in ${!a ? 'Konium\'s' : 'the reference\'s'} answer` }); continue; }
          const s = scoreOf(c, run, signal, a, b);
          out.scores.push(s);
          say(`  ${s.ok ? 'within' : 'OUTSIDE'} | ${c.name} | ${run.card} | ${signal} | ${s.points} points | ${s.measures.map((m) => `${m.what} ${m.worst} ${m.unit} (limit ${m.limit})${m.at !== undefined && m.worst ? ` at ${m.at.toPrecision(4)}` : ''}`).join(', ')}`);
        }
      } catch (e) {
        out.failed.push({ circuit: c.name, card: run.card, why: String(e instanceof Error ? e.message : e).slice(0, 300) });
        say(`  NO NUMBERS | ${c.name} | ${run.card} | ${out.failed.at(-1)!.why}`);
      }
    }
  }
  return out;
}
