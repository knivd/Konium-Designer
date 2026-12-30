/**
 * Circuit blocks (the Design Builder, in the program Prompt to Gerbers): pieces of circuit that are known to be right, kept as data. The choices a design makes
 * (volts, amps, which end of a bus) are a block's parameters; its values are worked out here, not by whoever asks for the block,
 * be it a person or a model. Every value says where it comes from: a maker's sheet (which one, which place in it) or a rule of
 * Konium's own, and which of the two.
 */
import type { BlockLayout } from './layout';
export type Values = Record<string, number | string | boolean>;
export interface Param {
  name: string; label: string; unit?: string; default: number | string | boolean; min?: number; max?: number; choices?: (number | string)[];
  /**
   * Taken from the design, not asked for: the volts a rail may fall or rise to, what its loads take on average or at the peak, or
   * what its source has to spare. `net` is the block's own name of the rail; `@name` is the net another parameter names.
   */
  auto?: { net: string; what: 'low' | 'high' | 'middle' | 'mean' | 'peak' | 'spare' };
}
/** Where a fact is from: "tlv755p, 5.3", or "rule" for one of Konium's own. */
export interface Why { text: string; from: string }
export type Passive =
  | { r: number; tol?: string; pkg?: string } | { c: number; volts: number; diel?: string; pkg?: string }
  | { led: string; pkg?: string } | { /** A ferrite bead by its ohms at 100 MHz. */ bead: number; pkg?: string } | { symbol: string; pkg?: string; value?: string; /** An aluminium can by its size, and its volts. */ can?: string; volts?: number };
export interface BlockPart { ref: string; /** A part of the library by its number, or one by its value. */ is: string | Passive; why: Why; /** Where it stands: x, y (10 mil), quarter turns, turned over left to right: a chip's box by its top left corner; `pin`: the place is that pin's end. */ at: [number, number, number?, boolean?]; pin?: string; /** The designator's and the value's places, from the part's. */ text?: [number, number, number, number] }
export type PortKind = 'supply in' | 'supply out' | 'ground' | 'input' | 'output' | 'both' | 'line';
/** Amperes on average (what heats a regulator) and at the peak (what it must be able to give). */
export interface Amps { mean: number; peak: number }
export interface Port {
  net: string; kind: PortKind; about: string; volts?: [number, number];
  /** The most it gives (a supply out) or takes (a supply in). */
  amps?: Amps;
  /** What the microcontroller's pin on this net must be able to do: 'can.tx', 'uart.rx', 'i2c.scl', 'adc', 'usb.dp', 'pin' (any). */
  wants?: string;
  /** May stay by itself: a spare output, a serial port nobody uses. */
  loose?: boolean;
  /** Its one pin may stay open when nothing is joined to it, and who says so. */
  spare?: Why;
  /** A supply in: what its maker asks the source to be able to give, whatever it takes. */
  asks?: number;
  /** A supply out: what a spike may lift it to for microseconds. A supply in: what it stands for good. */
  surge?: number; stands?: number;
  /** The block to take instead where spikes go above what this one stands. */
  instead?: string;
  /** A converter's supply in: it takes what `net` gives, times this (`peaks` false: what is above the average comes from elsewhere). */
  through?: { net: string; times: number; peaks?: false };
}
const PLAIN = (mean: number, peak = mean): Amps => ({ mean, peak });
export { PLAIN as load };
/** A drawn circuit: what is joined to what, by the pins' numbers, and how it is drawn. */
export interface Circuit {
  parts: BlockPart[];
  /** Net: its pins ("U1.3"). The truth the drawing is held against. */
  nets: Record<string, string[]>;
  /** Pins that stay open, and why. */
  open: Record<string, Why>;
  /** Pins whose net no output drives, as it should be (a divider, a resistor to ground): told to the rules check there. */
  still?: Record<string, Why>;
  /** Pins joined as their maker says though the rules check knows no better (an unused open-drain output to ground). */
  quiet?: Record<string, Why>;
  ports: Port[];
  /** Wires: a start and moves ("U1.3 L40 y-10 C1.1"): L R U D by so much, x or y to a place, and pins. */
  wires: string[];
  /** Power symbols: net and place (a pin or "x,y"). A ground points down, a supply up; L: to the left. A supply is never a net label: a label and a power symbol of one name are two nets. */
  power: [string, string, ('L' | 'R')?][];
  /** Net labels: net, place (a pin or "x,y"), and the way its stub goes from there. */
  labels: [string, string, ('L' | 'R')?, number?][];
  /** Junctions need no list: the program sets them. What the sheet says beside the circuit. */
  notes: string[];
  /** Not drawn yet: only what is joined to what is known (data.ts), and arrange.ts lays it out from the parts' symbols. */
  free?: boolean;
}
export interface Block {
  id: string; title: string; does: string;
  sources: Record<string, { title: string; url: string }>;
  params: Param[];
  /** What rules these values out, in whole sentences; none: the block can be used. */
  refuse(v: Values): Why[];
  /** What whoever uses it should know. */
  mind: Why[];
  /** A microcontroller: what each of its free pins can do ('usart2.tx', 'i2c1.scl', 'adc'; 'any' for whatever is digital). */
  functions?(v: Values): Record<string, string[]>;
  /** A microcontroller's pins that need care, and why. */
  careful?: Record<string, string>;
  /** On an I2C bus: the net of its data line, its address, and whether it brings the bus's pull-ups. */
  i2c?(v: Values): { net: string; address: number; pulls: boolean };
  make(v: Values): Circuit;
  /** Made from a datasheet by its user, not one of the program's. */
  own?: boolean;
  /** How it is laid out on a board, for a block that is kept as data (the others': layout.ts). */
  layout?(v: Values, refs: Set<string>): BlockLayout;
}

export const num = (v: Values, k: string): number => Number(v[k]);
export const defaults = (b: Block, v: Values = {}): Values => ({ ...Object.fromEntries(b.params.map((p) => [p.name, p.default])), ...v });

/* ── values that can be bought ── */
const E96 = Array.from({ length: 96 }, (_, k) => Math.round(100 * 10 ** (k / 96)) / 100);
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const all = (s: number[], v: number): number[] => { const d = 10 ** Math.floor(Math.log10(v)); return [d / 10, d, d * 10].flatMap((m) => s.map((e) => Number((e * m).toPrecision(4)))); };
/** The nearest value of a series (E96 for one per cent resistors, E24), or the nearest that is not below. */
export const pick = (v: number, series: 'E96' | 'E24' = 'E96', least = false): number => { const l = all(series === 'E96' ? E96 : E24, v).filter((e) => !least || e >= v * 0.9999); return l.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)); };
const shown = (v: number, steps: [number, string][]): string => { const [m, s] = steps.find(([k]) => v >= k * 0.9999) ?? steps.at(-1)!; return `${Number((v / m).toPrecision(4))}${s}`; };
export const ohms = (r: number): string => shown(r, [[1e6, 'M'], [1e3, 'k'], [1, 'R']]).replace(/R$/, '') || '0';
export const farads = (c: number): string => shown(c, [[1e-6, 'u'], [1e-9, 'n'], [1e-12, 'p']]);
export const amps = (a: number): string => (a < 1 ? `${Number((a * 1000).toPrecision(3))} mA` : `${Number(a.toPrecision(3))} A`);
export const volts = (v: number): string => `${Number(v.toPrecision(3))} V`;
/** A rail's name by its volts: 3V3, 5V, 12V. */
export const railName = (v: number): string => (Number.isInteger(v) ? `${v}V` : String(Number(v.toFixed(1))).replace('.', 'V'));

/** Whether a net's name is a supply's or ground's. */
export const isSupply = (n: string): boolean => /^(GND|\d+V\d*(_\w+)?|VBUS|VIN|VLOAD|VSYS|BAT)$/.test(n);
/** Where a value is from, in words: "tps54202, 7.2.3.1" → "TPS54202, 7.2.3.1"; '' for a rule of the program's own. */
export const sourceOf = (b: Block, from: string): string => from.split(/;\s*/).filter((x) => x !== 'rule').map((x) => { const [id, ...rest] = x.split(/,\s*/), t = b.sources[id!]?.title.split(/,\s*/)[1]; return [t ?? id!, ...rest].join(', '); }).join('; ');
/** Units as they are read on a screen: "10 uF" → "10 µF", "5.1 kOhm" → "5.1 kΩ". */
export const readable = (t: string): string => t.replace(/(\d ?)u(?=[FHA]\b)/g, '$1µ').replace(/(\d ?[mkM]?)Ohm\b/g, '$1Ω');
