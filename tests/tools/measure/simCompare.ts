/**
 * Two simulators' answers to one circuit, set side by side (simRun.ts runs them). What is asked
 * of each kind of analysis, and the limits a difference is held to, are here, in one place:
 *
 *  - Operating point: each value against the reference's, as a part of that value.
 *  - DC sweep: point by point, as a part of the largest value the signal takes in the sweep.
 *  - AC: at each frequency the gain in decibels and the phase in degrees (frequencies where the
 *    signal is more than 120 dB below its peak are left out: there both are rounding).
 *  - Transient: the signal read at the reference's own time points, as a part of the signal's
 *    swing. A point counts as met when the reference's value lies within what the signal does one
 *    printing step either side of that moment: two simulators choose their own time steps, and an
 *    edge a few nanoseconds apart is not a difference in the answer.
 *  - An oscillator starts by itself, so its phase is its own: its frequency and its swing are
 *    compared, over the time after it has settled.
 */
export interface Wave { x: number[]; re: number[]; im?: number[] }
export type SimKind = 'op' | 'dc' | 'ac' | 'tran' | 'osc';
export interface Measure { what: string; worst: number; unit: '%' | 'dB' | '°'; limit: number; /** Where the worst is (a sweep's value, a frequency, a time). */ at?: number }
export interface SimScore { circuit: string; card: string; signal: string; kind: SimKind; points: number; measures: Measure[]; ok: boolean }

/** The limits, as they are stated with the numbers. */
export const LIMITS = { op: 0.01, dc: 0.01, acDb: 0.01, acDeg: 0.1, tran: 1, oscFreq: 0.5, oscSwing: 1 } as const;
/** Values smaller than this are compared as if they were this large (a volt-like or an ampere-like signal): a part of nearly nothing means nothing. */
export const FLOOR = { v: 1e-3, i: 1e-6 } as const;
const floorOf = (signal: string) => (/^i\(/i.test(signal) ? FLOOR.i : FLOOR.v);

/** y(x) read at one place by a straight line between its neighbours (x ascending; held at the ends). */
export function interp(x: number[], y: number[], at: number): number {
  const n = x.length;
  if (!n) return NaN;
  if (at <= x[0]!) return y[0]!;
  if (at >= x[n - 1]!) return y[n - 1]!;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x[m]! <= at) lo = m; else hi = m; }
  const d = x[hi]! - x[lo]!;
  return d > 0 ? y[lo]! + ((y[hi]! - y[lo]!) * (at - x[lo]!)) / d : y[hi]!;
}

/** The least and the most y takes between two places (its points there, and its ends by interpolation). */
export function band(x: number[], y: number[], from: number, to: number): [number, number] {
  let a = interp(x, y, from), b = a;
  const e = interp(x, y, to);
  a = Math.min(a, e); b = Math.max(b, e);
  let lo = 0, hi = x.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (x[m]! < from) lo = m + 1; else hi = m; }
  for (let i = lo; i < x.length && x[i]! <= to; i++) { a = Math.min(a, y[i]!); b = Math.max(b, y[i]!); }
  return [a, b];
}

const worstOf = (what: string, unit: Measure['unit'], limit: number): Measure => ({ what, worst: 0, unit, limit });
const take = (m: Measure, v: number, at?: number) => { if (!(Math.abs(v) <= Math.abs(m.worst))) { m.worst = v; m.at = at; } };
const done = (circuit: string, card: string, signal: string, kind: SimKind, points: number, measures: Measure[]): SimScore =>
  ({ circuit, card, signal, kind, points, measures: measures.map((m) => ({ ...m, worst: Number.isFinite(m.worst) ? Number(Math.abs(m.worst).toPrecision(3)) : Infinity })), ok: measures.every((m) => Math.abs(m.worst) <= m.limit) });

/** An operating point: one value against one. */
export function compareOp(circuit: string, card: string, signal: string, got: number, ref: number): SimScore {
  const m = worstOf('value', '%', LIMITS.op);
  take(m, (100 * (got - ref)) / Math.max(Math.abs(ref), floorOf(signal)));
  return done(circuit, card, signal, 'op', 1, [m]);
}

/** A DC sweep. Both simulators step the same values; a sweep within a sweep is one curve after another, taken point by point. */
export function compareDc(circuit: string, card: string, signal: string, got: Wave, ref: Wave): SimScore {
  const m = worstOf('value', '%', LIMITS.dc);
  const scale = Math.max(...ref.re.map(Math.abs), floorOf(signal));
  const same = got.x.length === ref.x.length;
  ref.x.forEach((x, i) => take(m, (100 * ((same ? got.re[i]! : interp(got.x, got.re, x)) - ref.re[i]!)) / scale, x));
  if (!same && ref.x.some((x, i) => i > 0 && x < ref.x[i - 1]!)) m.worst = Infinity;   // (a nested sweep of another length cannot be read across)
  return done(circuit, card, signal, 'dc', ref.x.length, [m]);
}

const db = (re: number, im: number) => 20 * Math.log10(Math.hypot(re, im));
const deg = (re: number, im: number) => (Math.atan2(im, re) * 180) / Math.PI;
const turn = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** An AC sweep: gain and phase at the reference's frequencies. */
export function compareAc(circuit: string, card: string, signal: string, got: Wave, ref: Wave): SimScore {
  const g = worstOf('gain', 'dB', LIMITS.acDb), p = worstOf('phase', '°', LIMITS.acDeg);
  const peak = Math.max(...ref.re.map((r, i) => db(r, ref.im![i]!)));
  const lx = got.x.map(Math.log10);
  let n = 0;
  ref.x.forEach((f, i) => {
    const r = ref.re[i]!, q = ref.im![i]!;
    if (db(r, q) < peak - 120) return;
    const same = got.x.length === ref.x.length && Math.abs(got.x[i]! - f) <= 1e-6 * f;
    const a = same ? got.re[i]! : interp(lx, got.re, Math.log10(f)), b = same ? got.im![i]! : interp(lx, got.im!, Math.log10(f));
    take(g, db(a, b) - db(r, q), f);
    take(p, turn(deg(a, b) - deg(r, q)), f);
    n++;
  });
  return done(circuit, card, signal, 'ac', n, [g, p]);
}

/** A transient: the signal at the reference's time points, within one printing step either side. */
export function compareTran(circuit: string, card: string, signal: string, got: Wave, ref: Wave, step: number): SimScore {
  const m = worstOf('value', '%', LIMITS.tran);
  const swing = Math.max(Math.max(...ref.re) - Math.min(...ref.re), floorOf(signal));
  ref.x.forEach((t, i) => {
    const [lo, hi] = band(got.x, got.re, t - step, t + step), v = ref.re[i]!;
    take(m, (100 * (v < lo ? lo - v : v > hi ? v - hi : 0)) / swing, t);
  });
  return done(circuit, card, signal, 'tran', ref.x.length, [m]);
}

/** A wave's frequency and swing from a time on: by its rising crossings of the level halfway between its least and its most. */
export function oscillation(w: Wave, from: number): { freq: number; swing: number; cycles: number } {
  let lo = Infinity, hi = -Infinity;
  w.x.forEach((t, i) => { if (t >= from) { lo = Math.min(lo, w.re[i]!); hi = Math.max(hi, w.re[i]!); } });
  const mid = (lo + hi) / 2, at: number[] = [];
  for (let i = 1; i < w.x.length; i++) {
    if (w.x[i - 1]! < from) continue;
    const a = w.re[i - 1]!, b = w.re[i]!;
    if (a < mid && b >= mid) at.push(w.x[i - 1]! + ((w.x[i]! - w.x[i - 1]!) * (mid - a)) / (b - a));
  }
  const cycles = at.length - 1;
  return { freq: cycles > 0 ? cycles / (at[cycles]! - at[0]!) : 0, swing: hi - lo, cycles: Math.max(cycles, 0) };
}

/** An oscillator: its frequency and its swing. */
export function compareOsc(circuit: string, card: string, signal: string, got: Wave, ref: Wave, from: number): SimScore {
  const a = oscillation(got, from), b = oscillation(ref, from);
  const f = worstOf('frequency', '%', LIMITS.oscFreq), s = worstOf('swing', '%', LIMITS.oscSwing);
  // (a reference that does not swing through three cycles is no oscillator to compare with)
  take(f, b.cycles >= 3 && a.cycles >= 3 ? (100 * (a.freq - b.freq)) / b.freq : Infinity);
  take(s, b.swing > 0 ? (100 * (a.swing - b.swing)) / b.swing : Infinity);
  return done(circuit, card, signal, 'osc', ref.x.filter((t) => t >= from).length, [f, s]);
}

/** A signal's two ends: v(a) is a against ground, v(a,b) is a against b, i(v1) is a source's current. */
export function signalNodes(signal: string): { current?: string; plus?: string; minus?: string } {
  const m = /^([vi])\(([^,)]+)(?:,([^)]+))?\)$/i.exec(signal.trim());
  if (!m) return {};
  return m[1]!.toLowerCase() === 'i' ? { current: m[2]!.toLowerCase() } : { plus: m[2]!.toLowerCase(), minus: m[3]?.toLowerCase() };
}
