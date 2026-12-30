/**
 * A circuit block kept as data: one chip, what stands about it and what each pin is for, with the place each fact is from.
 * Blocks of the program's own (made.ts) and blocks made from a datasheet (src/ai/blockJob.ts) are kept this way. Nothing here
 * is drawn: arrange.ts lays the drawing out from the chip's symbol, and layoutFor says what stands by which pin on the board.
 */
import { amps, load, num, ohms, volts, type Block, type BlockPart, type Circuit, type Param, type Passive, type Port, type Values, type Why } from './block';
import type { BlockLayout } from './layout';

export interface DataSupply { net: string; pins: string[]; min: number; max: number; /** Amperes. */ mean: number; peak: number; about: string; from: string }
/** What a linear regulator gives: from the supply `of`, `drop` volts below it at the least, `ja` degrees a watt. */
export interface DataGive { net: string; pins: string[]; volts: number; /** Per cent either way. */ tol: number; amps: number; of: string; drop: number; ja: number; about: string; from: string }
export type SignalKind = 'input' | 'output' | 'both' | 'line';
export interface DataSignal { net: string; pins: string[]; kind: SignalKind; /** What the microcontroller's pin must be able to do. */ wants?: string; about: string; /** May stay open when nothing is joined to it: why. */ spare?: string; /** Nothing has to be joined to it. */ loose?: boolean; from: string }
/** A pin tied for good to a supply or to ground, or left open. */
export interface DataTie { pin: string; to: string; why: string; from: string }
/** A pin that a choice ties: an address, a mode. `add`: how much higher the block's I2C address is with it. */
export interface DataStrap { name: string; label: string; pin: string; choices: { is: string; to: string; add?: number }[]; from: string }
export interface DataPart {
  ref: string; what: 'capacitor' | 'resistor' | 'ferrite'; /** Farads or ohms (a ferrite: ohms at 100 MHz). */ value: number;
  volts?: number; diel?: string; tol?: string; pkg?: string;
  /** The nets of its two ends, and the chip's pin it stands by. */ a: string; b: string; near?: string; why: string; from: string;
}
export interface BlockData {
  id: string; title: string; does: string;
  /** The chip, by its number in the library; its designator is U1. */
  part: string; what: string;
  sources: Record<string, { title: string; url: string }>;
  supplies: DataSupply[]; gives?: DataGive[]; ground: string[]; signals: DataSignal[]; ties: DataTie[]; straps?: DataStrap[]; parts: DataPart[]; open: DataTie[];
  /** On an I2C bus: its lowest address (straps add to it) and its fastest clock. The pull-ups are the program's to add, to the rail `pull` (none: the block has no rail of the bus's). */
  i2c?: { address: number; khz?: number; pull?: string };
  /** It feels heat, or gives it off. */ heat?: 'feels' | 'hot';
  mind: Why[]; notes?: string[];
}

const RULE = 'rule', w = (text: string, from: string): Why => ({ text, from });
const SUPPLY = /^(\d+V\d*|VBUS|VIN|VSYS|BAT)$/;
const PULLS: Param[] = [{ name: 'pullups', label: 'The bus\'s pull-ups are here', default: false }, { name: 'khz', label: 'Bus speed', unit: 'kHz', default: 100, choices: [100, 400] }];
const I2C = { title: 'NXP, UM10204, I2C-bus specification', url: '' };

/** A capacitor's size, dielectric and volts, as it is bought: what is small and common for its value. */
export function capacitorFor(c: number, over: number, p: Pick<DataPart, 'pkg' | 'diel'> = {}): Passive {
  const v = Math.max(over, 1), diel = p.diel ?? (c < 1.05e-9 ? 'C0G' : c > 5e-6 ? 'X5R' : 'X7R');
  const [pkg, has] = c < 0.15e-6 ? ['0603', 50] : c < 1.5e-6 ? (v <= 16 ? ['0603', 16] : ['0805', 50]) : c < 5e-6 ? ['0805', 25] : c < 15e-6 ? ['1206', 50] : c < 30e-6 ? ['0805', 25] : ['1210', 16];
  return { c, volts: Math.max(has as number, v), diel, pkg: p.pkg ?? (pkg as string) };
}

/** What is wrong with a block as data, in whole sentences: each names the pin or the part. `pins`: the chip's, from its symbol. */
export function dataFaults(d: BlockData, pins: { number: string; name: string; type?: string }[]): string[] {
  const out: string[] = [], name = new Map(pins.map((p) => [p.number, p.name])), said = (p: string): string => `pin ${p}${name.get(p) ? ` (${name.get(p)})` : ''}`;
  const uses = new Map<string, string[]>(), put = (p: string, to: string): void => { uses.set(p, [...(uses.get(p) ?? []), to]); };
  for (const s of d.supplies) for (const p of s.pins) put(p, s.net);
  for (const g of d.gives ?? []) for (const p of g.pins) put(p, g.net);
  for (const p of d.ground) put(p, 'GND');
  for (const s of d.signals) for (const p of s.pins) put(p, s.net);
  for (const t of d.ties) put(t.pin, t.to);
  for (const s of d.straps ?? []) put(s.pin, `the choice "${s.label}"`);
  for (const o of d.open) put(o.pin, 'left open');
  for (const [p, to] of uses) { if (!name.has(p)) out.push(`There is no pin ${p} on ${d.part}: it was given to ${to[0]}. Its pins are ${pins.slice(0, 80).map((x) => `${x.number} ${x.name}`).join(', ')}.`); if (to.length > 1) out.push(`${said(p)} is given twice: to ${to.join(' and to ')}.`); }
  for (const p of pins) if (!uses.has(p.number)) out.push(`${said(p.number)} is not accounted for: say what it is joined to, or that it stays open and where the datasheet says so.`);
  // The supplies and what is made of them
  const rails = new Set([...d.supplies.map((s) => s.net), ...(d.gives ?? []).map((g) => g.net)]), signals = new Set(d.signals.map((s) => s.net)), known = (n: string): boolean => rails.has(n) || n === 'GND';
  if (!d.supplies.length) out.push('It has no supply: name the pins it is fed at, with the volts they take.');
  if (!d.ground.length) out.push('It has no ground pin.');
  for (const n of rails) if (!SUPPLY.test(n)) out.push(`"${n}" can't be a supply's name: it is named by its volts (3V3, 5V, 1V8), or VIN, VSYS or BAT.`);
  for (const s of d.supplies) { if (!(s.min > 0 && s.max > s.min && s.max <= 60)) out.push(`${s.net}: ${s.min} to ${s.max} V is no range a supply can have here (more than 0, at most 60 V, the least first).`); else { const v = nominal(s.net); if (v && (v < s.min || v > s.max)) out.push(`${s.net} is not within the ${s.min} to ${s.max} V its pins take.`); } if (!(s.mean >= 0 && s.peak >= s.mean && s.peak < 10)) out.push(`${s.net}: it takes ${s.mean} A on average and ${s.peak} A at the peak: the peak can't be below the average.`); }
  for (const g of d.gives ?? []) { const s = d.supplies.find((x) => x.net === g.of); if (!s) out.push(`${g.net} is made from "${g.of}", which is none of its supplies.`); else if (g.volts >= s.max) out.push(`${g.net}: a linear regulator can't give ${g.volts} V from at most ${s.max} V.`); if (!(g.amps > 0 && g.ja > 0 && g.drop >= 0)) out.push(`${g.net}: say what it gives at the most, its least drop and its degrees a watt.`); }
  // The parts about it: two different nets each, all of them known
  const inner = new Set<string>(); for (const p of d.parts) for (const n of [p.a, p.b]) if (!known(n) && !signals.has(n)) inner.add(n);
  const onPin = new Set([...d.ties.map((t) => t.to)]), refs = new Set<string>();
  for (const p of d.parts) {
    if (refs.has(p.ref)) out.push(`${p.ref} is there twice.`); refs.add(p.ref);
    if (p.a === p.b) out.push(`${p.ref} has both ends on ${p.a}.`);
    if (p.what === 'capacitor' ? !(p.value >= 1e-13 && p.value <= 1e-3) : !(p.value >= 0.001 && p.value <= 1e8)) out.push(`${p.ref}: ${p.value} is no value for a ${p.what} (farads for a capacitor, ohms for a resistor).`);
    if (p.near && !name.has(p.near)) out.push(`${p.ref} is to stand by pin ${p.near}, which ${d.part} doesn't have.`);
  }
  for (const t of [...d.ties, ...(d.straps ?? []).flatMap((s) => s.choices.map((c) => ({ pin: s.pin, to: c.to })))]) if (!known(t.to) && !signals.has(t.to) && t.to !== 'open' && !inner.has(t.to)) out.push(`${said(t.pin)} is tied to ${t.to}, which is no net of the block.`);
  for (const n of inner) { const ends = d.parts.filter((p) => p.a === n || p.b === n).length + (onPin.has(n) ? d.ties.filter((t) => t.to === n).length : 0); if (ends < 2) out.push(`${n} has one end only: ${d.parts.filter((p) => p.a === n || p.b === n).map((p) => p.ref).join(', ')} leads nowhere there.`); }
  for (const n of [...signals, ...inner]) { if (!/^[A-Z][A-Z0-9_]{0,23}$/.test(n)) out.push(`"${n}" can't be a net's name (capitals, digits and _, at most 24).`); else if (known(n)) out.push(`${n} is a supply and a signal at once.`); }
  if (signals.size !== d.signals.length) out.push('Two signals have one name.');
  // What nearly every chip asks for
  for (const s of d.supplies) if (!d.parts.some((p) => p.what === 'capacitor' && [p.a, p.b].includes(s.net) && [p.a, p.b].includes('GND'))) out.push(`${s.net} has no capacitor to ground at ${s.pins.map(said).join(', ')}.`);
  for (const g of d.gives ?? []) if (!d.parts.some((p) => p.what === 'capacitor' && [p.a, p.b].includes(g.net) && [p.a, p.b].includes('GND'))) out.push(`${g.net} has no capacitor to ground: a regulator needs one at its output.`);
  if (d.i2c) for (const [n, want] of [['I2C_SCL', 'i2c.scl'], ['I2C_SDA', 'i2c.sda']] as const) { const s = d.signals.find((x) => x.net === n); if (!s) out.push(`It is on an I2C bus: the line ${n} is missing (its name is ${n}).`); else if (s.wants !== want) out.push(`${n} has to want ${want}.`); for (const p of d.parts) if (p.what === 'resistor' && [p.a, p.b].includes(n)) out.push(`${p.ref} is a pull-up of the I2C bus: those are the program's to add, once for the whole bus.`); }
  if (d.i2c && [d.i2c.address, d.i2c.address + (d.straps ?? []).reduce((a, s) => a + Math.max(0, ...s.choices.map((c) => c.add ?? 0)), 0)].some((a) => !(Number.isInteger(a) && a >= 8 && a <= 0x77))) out.push('An I2C address goes from 0x08 to 0x77 (seven bits, without the bit for reading).');
  if (d.i2c?.pull && !rails.has(d.i2c.pull)) out.push(`The bus's pull-ups can't go to ${d.i2c.pull}, which is none of its supplies.`);
  for (const s of d.straps ?? []) if (s.choices.length < 2) out.push(`The choice "${s.label}" needs two sides at least.`);
  return out;
}
/** A rail's volts by its name: 3V3, 5V, 1V8 (0 for one that has none). */
export const nominal = (n: string): number => { const m = /^(\d+)V(\d*)/.exec(n); return m ? Number(`${m[1]}.${m[2] || 0}`) : 0; };

/** The choices a strap's first side stands for: named after what it is, so that the list of a design reads well. */
const params = (d: BlockData): Param[] => [
  ...(d.i2c?.pull ? PULLS.map((p) => (p.name === 'khz' && (d.i2c!.khz ?? 400) < 400 ? { ...p, choices: [100] } : p)) : []),
  ...(d.straps ?? []).map((s): Param => ({ name: s.name, label: s.label, default: s.choices[0]!.is, choices: s.choices.map((c) => c.is) })),
  ...(d.gives ?? []).flatMap((g): Param[] => [{ name: 'vin', label: 'Input, at most', unit: 'V', default: nominal(g.of) || g.volts + 1.5, auto: { net: g.of, what: 'high' } }, { name: 'vinMin', label: 'Input, at least', unit: 'V', default: (nominal(g.of) || g.volts + 1.5) * 0.95, auto: { net: g.of, what: 'low' } },
    { name: 'peak', label: 'Load, peak', unit: 'A', default: Math.min(0.1, g.amps), auto: { net: g.net, what: 'peak' } }, { name: 'mean', label: 'Load, on average', unit: 'A', default: Math.min(0.05, g.amps), auto: { net: g.net, what: 'mean' } }, { name: 'ta', label: 'Air about it, at most', unit: 'C', default: 40 }]),
];
const picked = (d: BlockData, v: Values): { pin: string; to: string; add?: number; is: string }[] => (d.straps ?? []).map((s) => ({ pin: s.pin, ...(s.choices.find((c) => c.is === String(v[s.name])) ?? s.choices[0]!) }));
export const addressOf = (d: BlockData, v: Values): number => picked(d, v).reduce((a, s) => a + (s.add ?? 0), d.i2c?.address ?? 0);

/** The block a design is made of, from its data. */
export function blockFrom(d: BlockData): Block {
  const src = Object.keys(d.sources)[0] ?? RULE, sources = d.i2c ? { ...d.sources, i2c: I2C } : d.sources;
  const mind = [...d.mind, ...(d.i2c ? [w('One pair of pull-ups for a whole bus: a second device on it has none of its own.', 'i2c')] : [])];
  return {
    id: d.id, title: d.title, does: d.does, sources, params: params(d), mind, ...(d.id.startsWith('own-') ? { own: true } : {}),
    ...(d.i2c ? { i2c: (v: Values) => ({ net: 'I2C_SDA', address: addressOf(d, v), pulls: !!v.pullups }) } : {}),
    refuse: (v) => (d.gives ?? []).flatMap((g) => {
      const out: Why[] = [], vin = num(v, 'vin'), low = num(v, 'vinMin'), peak = num(v, 'peak'), mean = num(v, 'mean'), top = d.supplies.find((s) => s.net === g.of)!, need = g.volts * (1 + g.tol / 100) + g.drop, most = (125 - num(v, 'ta')) / (g.ja * Math.max(vin - g.volts, 0.01));
      if (vin > top.max) out.push(w(`It takes ${volts(top.max)} at most, and the input can reach ${volts(vin)}.`, top.from));
      if (peak > g.amps) out.push(w(`It gives ${amps(g.amps)} at most, and the load peaks at ${amps(peak)}.`, g.from));
      if (low < need) out.push(w(`It needs ${volts(need)} at its input to hold ${volts(g.volts)}, and the input can fall to ${volts(low)}.`, g.from));
      if (mean > most) out.push(w(`At ${amps(mean)} it turns ${((vin - g.volts) * mean).toFixed(2)} W into heat, and its chip would pass 125 degrees: ${amps(most)} is the most from ${volts(vin)} in air of ${num(v, 'ta')} degrees.`, g.from));
      return out;
    }),
    make: (v) => circuitOf(d, v, src),
    layout: (_v, refs) => layoutFor(d, refs),
  };
}

function circuitOf(d: BlockData, v: Values, src: string): Circuit {
  const nets: Record<string, string[]> = {}, open: Record<string, Why> = {}, still: Record<string, Why> = {}, join = (n: string, p: string): void => { (nets[n] ??= []).push(p); };
  for (const s of d.supplies) for (const p of s.pins) join(s.net, `U1.${p}`);
  for (const g of d.gives ?? []) for (const p of g.pins) join(g.net, `U1.${p}`);
  for (const p of d.ground) join('GND', `U1.${p}`);
  for (const s of d.signals) for (const p of s.pins) join(s.net, `U1.${p}`);
  for (const o of d.open) open[`U1.${o.pin}`] = w(o.why, o.from);
  const straps = picked(d, v);
  for (const t of d.ties) join(t.to, `U1.${t.pin}`);
  for (const s of straps) { if (s.to === 'open') open[`U1.${s.pin}`] = w(`Open: ${s.is}`, d.straps!.find((x) => x.pin === s.pin)!.from); else join(s.to, `U1.${s.pin}`); }
  const parts: BlockPart[] = [{ ref: 'U1', is: d.part, why: w(d.what, src), at: [0, 0] }];
  const top = (n: string): number => d.supplies.find((s) => s.net === n)?.max ?? d.gives?.find((g) => g.net === n)?.volts ?? Math.max(...d.supplies.map((s) => s.max));
  for (const p of d.parts) {
    const over = Math.min(1e3, p.volts ?? Math.max(...[p.a, p.b].filter((n) => n !== 'GND').map(top)) * 1.5);
    parts.push({ ref: p.ref, is: p.what === 'capacitor' ? capacitorFor(p.value, over, p) : p.what === 'resistor' ? { r: p.value, ...(p.tol ? { tol: p.tol } : {}), ...(p.pkg ? { pkg: p.pkg } : {}) } : { bead: p.value, ...(p.pkg ? { pkg: p.pkg } : {}) }, why: w(p.why, p.from), at: [0, 0, 0] });
    join(p.a, `${p.ref}.1`); join(p.b, `${p.ref}.2`);
  }
  if (d.i2c?.pull && v.pullups) {
    const r = num(v, 'khz') === 400 ? 2200 : 4700, n = (k: number): string => `R${Math.max(0, ...d.parts.flatMap((p) => (/^R\d+$/.test(p.ref) ? [Number(p.ref.slice(1))] : []))) + k}`;
    for (const [k, net, why] of [[1, 'I2C_SCL', `${ohms(r)}Ohm for ${num(v, 'khz')} kHz on a short bus`], [2, 'I2C_SDA', 'The same on the data line']] as const) { parts.push({ ref: n(k), is: { r }, why: w(why, 'i2c'), at: [0, 0, 0] }); join(d.i2c.pull!, `${n(k)}.1`); join(net, `${n(k)}.2`); }
  }
  // A net inside the block that no output drives, as it should be (a bypass, a divider, a filter): told to the rules check there
  const outside = new Set([...d.supplies, ...(d.gives ?? []), ...d.signals].map((x) => x.net)); outside.add('GND');
  for (const [n, pins] of Object.entries(nets)) if (!outside.has(n)) { const at = pins.find((p) => !p.startsWith('U1.')) ?? pins[0]!; still[at] = w('Nothing drives it: it is the chip\'s own', RULE); }
  const ports: Port[] = [
    ...d.supplies.map((s): Port => { const g = d.gives?.find((x) => x.of === s.net); return { net: s.net, kind: 'supply in', about: s.about, volts: [s.min, s.max], ...(g ? { through: { net: g.net, times: 1 } } : {}), amps: load(s.mean, s.peak) }; }),
    ...(d.gives ?? []).map((g): Port => ({ net: g.net, kind: 'supply out', about: g.about, volts: [g.volts * (1 - g.tol / 100), g.volts * (1 + g.tol / 100)], amps: load(g.amps) })),
    { net: 'GND', kind: 'ground', about: 'Ground' },
    ...d.signals.map((s): Port => ({ net: s.net, kind: s.kind, about: s.about, ...(s.wants ? { wants: s.wants } : {}), ...(s.loose ? { loose: true } : {}), ...(s.spare ? { spare: w(s.spare, s.from) } : {}) })),
  ];
  const at = straps.filter((s) => !d.straps!.find((x) => x.pin === s.pin)!.choices.some((c) => c.add !== undefined)).map((s) => `${d.straps!.find((x) => x.pin === s.pin)!.label}: ${s.is}.`);
  return { parts, nets, open, still, ports, wires: [], power: [], labels: [], notes: [...(d.i2c ? [`Address 0x${addressOf(d, v).toString(16)}.${at.length ? ` ${at.join(' ')}` : ''}`] : at.length ? [at.join(' ')] : []), ...(d.notes ?? [])], free: true };
}

/** What stands by which pin on the board, the small capacitors closest. */
function layoutFor(d: BlockData, refs: Set<string>): BlockLayout {
  const pinOf = (n: string): string | undefined => d.supplies.find((s) => s.net === n)?.pins[0] ?? d.gives?.find((g) => g.net === n)?.pins[0] ?? d.signals.find((s) => s.net === n)?.pins[0] ?? d.ties.find((t) => t.to === n)?.pin;
  const near = d.parts.filter((p) => refs.has(p.ref)).flatMap((p): [string, string, number][] => { const pin = p.near ?? pinOf(p.a === 'GND' ? p.b : p.a) ?? pinOf(p.b); return pin ? [[p.ref, `U1.${pin}`, p.what === 'capacitor' ? (p.value < 0.5e-6 ? 2 : p.value < 5e-6 ? 3 : 4.5) : 5]] : []; }).sort((a, b) => a[2] - b[2]);
  const pulls = [...refs].filter((r) => /^R\d+$/.test(r) && !d.parts.some((p) => p.ref === r)).map((r, k): [string, string, number] => [r, `U1.${pinOf(k ? 'I2C_SDA' : 'I2C_SCL') ?? d.ground[0]}`, 6]);
  return { main: 'U1', near: [...near, ...pulls], ...(d.heat === 'feels' ? { feels: 'U1' } : d.heat === 'hot' ? { hot: 'U1' } : {}) };
}
