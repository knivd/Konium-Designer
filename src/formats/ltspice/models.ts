/**
 * Stand-ins for what LTspice has built in or keeps in its own folder, where a schematic comes without it:
 * its logic parts, its plain and its universal amplifiers, its timer. Each is this program's own model of
 * what the part is described to do, not LTspice's: the same thresholds, levels, gain and bandwidth.
 */
import { spiceNumber } from '../../sim/num';
import { builtinModel } from '../../sim/library';

/** The amplifier of one pole: inputs inv, noninv, out; its gain and its gain-bandwidth. */
const OPAMP = `.SUBCKT opamp 1 2 3 PARAMS: AOL=100K GBW=10MEG
* An amplifier of one pole by its gain and bandwidth: pins IN- IN+ OUT
G1 0 10 2 1 1m
R1 10 0 {AOL*1k}
C1 10 0 {1m/(6.28318530718*GBW)}
E1 3 0 10 0 1
.ENDS opamp`;
/** Gain, bandwidth, slew rate, limits of the output's voltage and current. */
const UNIVERSAL = (name: string): string => `.SUBCKT ${name} 1 2 3 4 5 PARAMS: AVOL=1MEG GBW=10MEG SLEW=10MEG ILIMIT=25m RAIL=0 VOS=0 RIN=500MEG
* An amplifier by its figures: pins IN+ IN- V+ V- OUT. The first stage charges C1 with no more than the slew
* rate asks; the output stays RAIL inside its supplies and gives no more than ILIMIT (taken from ground, not from them)
RI 1 2 {RIN}
B1 0 10 I={SLEW*100p*tanh(6.28318530718*GBW*(V(1)-V(2)+VOS)/SLEW)}
R1 10 0 {AVOL/(6.28318530718*GBW*100p)}
C1 10 0 100p
B2 10 0 I={0.1*(V(10)-limit(V(10), V(4)+RAIL, V(3)-RAIL))}
B3 0 5 I={ILIMIT*tanh((limit(V(10), V(4)+RAIL, V(3)-RAIL)-V(5))/(1*ILIMIT))}
CO 5 0 10p
.ENDS ${name}`;

/** A file of LTspice's own that a schematic names and did not bring: what stands in for it. `name`: the subcircuit asked for. */
export function standIn(file: string, name: string): string | null {
  const f = file.split(/[\\/]/).pop()!.toLowerCase(), n = name || 'level.2';
  if (f === 'opamp.sub') return OPAMP;
  if (/^universal_?op-?amps?\d*[a-z]?\.(sub|lib)$/.test(f)) return UNIVERSAL(n);
  if (f === 'ne555.sub') return builtinModel('NE555.ckt')?.text ?? null;
  return null;
}

/** LTspice's logic parts, by the eight ends they have: five inputs, the output turned over, the output, the common. */
const LOGIC = new Set(['AND', 'OR', 'XOR', 'BUF', 'SCHMITT', 'SRFLOP', 'DFLOP']);
/**
 * A logic part as a subcircuit of its own: `used` the inputs that are joined to something (the others take no part,
 * as LTspice has it), `words` its own settings (Vhigh=5 Td=10n …). Null: a kind that is not modelled here.
 */
export function logic(kind: string, used: number[], words: string): { name: string; text: string } | null {
  const k = kind.toUpperCase();
  if (!LOGIC.has(k)) return null;
  const set = new Map([...words.matchAll(/([A-Za-z_]\w*)\s*=\s*(\{[^}]*\}|[^\s=]+)/g)].map((m) => [m[1]!.toLowerCase(), m[2]!.replace(/^\{(.*)\}$/, '($1)')]));
  const hi = set.get('vhigh') ?? '1', lo = set.get('vlow') ?? '0', span = `(${hi}-${lo})`, ref = set.get('ref') ?? `(${hi}+${lo})/2`, sec = (n: string) => { const v = spiceNumber(set.get(n) ?? ''); return v > 0 ? v : 0; };
  // Its delay and its edges as one time constant, no shorter than a nanosecond
  const tau = Math.max(1e-9, (sec('td') + sec('trise') / 2) / Math.LN2, sec('tau')), out = spiceNumber(set.get('rout') ?? '') > 0 ? set.get('rout')! : '50', cap = (tau / (spiceNumber(out) || 50)).toPrecision(4);
  const is = (n: number, r = ref): string => `(0.5*(1+tanh(40*((V(${n})-V(8))-(${r}))/${span})))`, not = (x: string) => `(1-${x})`, all = (l: string[], none: string) => (l.length ? l.join('*') : none);
  const inputs = used.filter((n) => n < 6), every = all(inputs.map((n) => is(n)), '0'), any = not(all(inputs.map((n) => not(is(n))), '1'));
  const body: string[] = [];
  let q: string;
  const hold = (node: number, ask: string): string => { body.push(`B${node} ${node} 0 V={${ask}}`, `S${node} 90 ${node + 1} ${node} 0 SM`, `R${node} ${node + 1} 0 1k`); return `V(${node + 1})`; };
  if (k === 'AND') q = every; else if (k === 'OR') q = any; else if (k === 'XOR') q = `(${any}-${every})`; else if (k === 'BUF') q = is(1);
  else if (k === 'SCHMITT') {
    // Over VT + VH it is on, under VT - VH off, between them as it was
    const v = `(V(1)-V(${used.includes(2) ? 2 : 8})-(${set.get('vt') ?? '0.5'}))`, h = `(${set.get('vh') ?? '0'}+1u)`;
    q = hold(10, `0.5+0.25*limit(${v}/${h}, -2, 2)`);
  } else if (k === 'SRFLOP') q = hold(10, `0.5+0.5*${used.includes(1) ? is(1) : '0'}-0.5*${used.includes(2) ? is(2) : '0'}`);
  else {
    // Two latches: the first follows D while the clock is low, the second the first while it is high; PRE and CLR go before both
    const pre = used.includes(4) ? is(4) : '0', clr = used.includes(5) ? is(5) : '0', free = `(1-${pre})*(1-${clr})`, clk = is(3), force = `0.5*(${pre}-${clr})`;
    const master = hold(10, `0.5+${force}+0.5*${free}*(1-${clk})*(2*${used.includes(1) ? is(1) : '0'}-1)`);
    q = hold(20, `0.5+${force}+0.5*${free}*${clk}*(2*${master}-1)`);
  }
  if (body.length) body.unshift('VONE 90 0 1'), body.push('.MODEL SM SW(VT=0.5 VH=0.25 RON=1m ROFF=1G)');
  const name = `LT_${k}`;
  return { name, text: [`* ${k}: an input counts as high over ${ref}, the output is ${hi} or ${lo}`, ...body, `B7 70 8 V={${lo}+${span}*${q}}`, `RO7 70 7 ${out}`, `CO7 7 8 ${cap}`, `B6 60 8 V={${lo}+${span}*(1-${q})}`, `RO6 60 6 ${out}`, `CO6 6 8 ${cap}`].join('\n') };
}
/** A subcircuit of these lines under a name, its ends one to eight. */
export const asSubckt = (name: string, text: string): string => `.SUBCKT ${name} 1 2 3 4 5 6 7 8\n${text}\n.ENDS ${name}`;
