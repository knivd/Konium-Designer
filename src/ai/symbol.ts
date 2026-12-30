/**
 * A schematic symbol from a variant's pins as read: a rectangle with the pins round it on a 100 mil
 * grid — supplies on top, grounds below, inputs down the left, outputs down the right, the rest
 * by function group to balance the sides, each group together with a gap between groups; a
 * connector's pins in number order down one side (two when there are many). Pin names with an
 * active-low mark get AD's overbar (a backslash after each letter); not-connected pins stay
 * (they are pads of the footprint) at the foot of the right side. The designator prefix is the
 * part's (U, J, Q …), the comment the device, and the footprint, given, linked as AD links it.
 *
 * A symbol in several parts (26.221): a pin may name the part it is drawn in (`part`), as the
 * model gave it or as `autoParts` divides a large package (supplies and grounds in parts of their
 * own, the signal pins by their groups). Each part is a rectangle of its own with its pins round
 * it, laid out as a one-part symbol is; a part of supplies and grounds alone has the supplies
 * down its left and the grounds down its right.
 *
 * The reference point is the middle of the body (26.279), and every pin still ends on the 100 mil
 * grid: the body is an even number of steps each way, and an even row of pins on its top or bottom
 * leaves the step in the middle free. Where the designer asked for a pin's side and place, there
 * it goes.
 */
import type { PinSide, PinsRead, PinType, SymbolPin } from './jobs';
import { SymbolBuilder } from '../formats/synthetic/demoLib';
import type { PropertyBag } from '../formats/altium/props';
import { SR } from '../model/sch';

export type Side = PinSide;
export const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];

/** AD's electrical types: Input 0, I/O 1, Output 2, Open Collector 3, Passive 4, HiZ 5, Open Emitter 6, Power 7. */
const ELECTRICAL: Record<PinType, number> = { input: 0, io: 1, output: 2, oc: 3, passive: 4, hiz: 5, oe: 6, power: 7, ground: 7, nc: 4 };

/** A name with AD's overbar (each letter followed by a backslash). */
export const overbar = (name: string) => [...name].map((c) => `${c}\\`).join('');

/**
 * Pin numbers in their natural order (2 before 10, A2 before A10, B1 after A12). A grid of balls
 * counts its rows A to Y and then AA, AB …: a row of one letter comes before a row of two.
 */
export const byNumber = (a: string, b: string) => {
  const x = /^([A-Za-z]+)(\d+)$/.exec(a), y = /^([A-Za-z]+)(\d+)$/.exec(b);
  if (x && y && x[1]!.length !== y[1]!.length) return x[1]!.length - y[1]!.length;
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
};

/** A diode's cathode by its name (K, CATHODE, YG_K, LED-K …); a transistor's terminals by theirs. */
const CATHODE = /(^|[_\-\s.])(K|KA|CATH|CATHODE)\d*$/i;
const CONTROL = /^(B|G|BASE|GATE)\d*$/i, MAIN = /^(C|D|COLLECTOR|DRAIN)\d*$/i, COMMON = /^(E|S|EMITTER|SOURCE)\d*$/i;

/**
 * Each pin's side: supplies on top, grounds below; a connector's in number order down the left
 * (half on the right when there are more than 24); inputs left, outputs, open and three-state
 * outputs right, not-connected right; the other groups (I/O, passive) each whole on the side with
 * fewer pins. A diode's (an LED's) anodes left and cathodes right; a transistor's base or gate
 * left, collector or drain right, emitter or source below.
 */
export function sidesOf(read: Pick<PinsRead, 'kind' | 'pins'>): Side[] {
  // Where the designer asked for a pin to be, there it is; the others round them
  if (read.pins.some((p) => p.side)) {
    const own = sidesOf({ kind: read.kind, pins: read.pins.map(({ side: _asked, ...p }) => p) });
    return read.pins.map((p, i) => p.side ?? own[i]!);
  }
  // In several parts: each part by itself
  const parts = partsOf(read.pins);
  if (parts.names.length > 1) {
    const out: Side[] = read.pins.map(() => 'left');
    parts.names.forEach((_, k) => {
      const idx = read.pins.map((__, i) => i).filter((i) => parts.of[i] === k);
      const own = idx.map((i) => ({ ...read.pins[i]!, part: undefined }));
      // A part of supplies and grounds alone: supplies down the left, grounds down the right
      const supply = own.every((p) => p.type === 'power' || p.type === 'ground' || p.type === 'nc');
      const sides = supply ? own.map((p): Side => (p.type === 'power' ? 'left' : 'right')) : sidesOf({ kind: read.kind, pins: own });
      idx.forEach((i, j) => { out[i] = sides[j]!; });
    });
    return out;
  }
  const pins = read.pins;
  if (read.kind === 'diode') return pins.map((p) => (CATHODE.test(p.name) || (/cathode/i.test(p.description) && !/anode/i.test(p.description)) ? 'right' : 'left'));
  if (read.kind === 'transistor') {
    return pins.map((p) => (CONTROL.test(p.name) ? 'left' : COMMON.test(p.name) ? 'bottom' : MAIN.test(p.name) ? 'right'
      : p.type === 'input' ? 'left' : p.type === 'ground' ? 'bottom' : 'right'));
  }
  if (read.kind === 'connector' || read.kind === 'passive') {
    const order = pins.map((_, i) => i).sort((a, b) => byNumber(pins[a]!.number, pins[b]!.number));
    const out: Side[] = pins.map(() => 'left');
    if (pins.length > 24) order.forEach((j, k) => { out[j] = k < Math.ceil(order.length / 2) ? 'left' : 'right'; });
    return out;
  }
  const out: Side[] = pins.map((p) => (p.type === 'power' ? 'top' : p.type === 'ground' ? 'bottom' : p.type === 'input' ? 'left'
    : p.type === 'output' || p.type === 'oc' || p.type === 'oe' || p.type === 'hiz' || p.type === 'nc' ? 'right' : 'left'));
  // The rest by group, each group whole, to the lighter side
  const loose = pins.map((_, i) => i).filter((i) => !['power', 'ground', 'input', 'output', 'oc', 'oe', 'hiz', 'nc'].includes(pins[i]!.type));
  const count = (s: Side) => out.filter((x, i) => x === s && !loose.includes(i)).length;
  let left = count('left'), right = count('right');
  const groups = new Map<string, number[]>();
  for (const i of loose) { const g = pins[i]!.group || 'Other'; groups.set(g, [...(groups.get(g) ?? []), i]); }
  for (const list of [...groups.values()].sort((a, b) => b.length - a.length)) {
    const side: Side = left <= right ? 'left' : 'right';
    for (const i of list) out[i] = side;
    if (side === 'left') left += list.length; else right += list.length;
  }
  return out;
}

/** The pins of one side in their order: by group (as they come), then by number; a gap (null) between groups. */
function slots(pins: SymbolPin[], idx: number[], grouped: boolean): (number | null)[] {
  // In the places asked for: by row, a row left out left free (pins given none after them)
  if (idx.some((i) => pins[i]!.row)) {
    const list = [...idx].sort((a, b) => (pins[a]!.row ?? Infinity) - (pins[b]!.row ?? Infinity) || byNumber(pins[a]!.number, pins[b]!.number)), out: (number | null)[] = [];
    let last = 0;
    for (const i of list) { const r = pins[i]!.row ?? last + 1; if (out.length) for (let k = last + 1; k < r && k < last + 11; k++) out.push(null); out.push(i); last = Math.max(last, r); }
    return out;
  }
  if (!grouped) return [...idx].sort((a, b) => byNumber(pins[a]!.number, pins[b]!.number));
  const groups = new Map<string, number[]>();
  for (const i of idx) { const g = pins[i]!.type === 'nc' ? '~nc' : pins[i]!.group || 'Other'; groups.set(g, [...(groups.get(g) ?? []), i]); }
  const out: (number | null)[] = [];
  // Not connected last; the others in the order they first come
  for (const [, list] of [...groups].sort((a, b) => (a[0] === '~nc' ? 1 : 0) - (b[0] === '~nc' ? 1 : 0))) {
    if (out.length) out.push(null);
    out.push(...list.sort((a, b) => byNumber(pins[a]!.number, pins[b]!.number)));
  }
  return out;
}

/**
 * The parts a symbol is drawn in, by its pins' `part`: their names in the order they first come
 * (parts of supplies and grounds alone after the others), and each pin's part. No pin names a
 * part: one part. A pin that names none, among pins that do, goes with the first part.
 */
export function partsOf(pins: SymbolPin[]): { names: string[]; of: number[] } {
  const named = pins.map((p) => (p.part ?? '').trim());
  if (!named.some(Boolean)) return { names: [''], of: pins.map(() => 0) };
  const order: string[] = [];
  for (const n of named) if (n && !order.includes(n)) order.push(n);
  const supply = (name: string) => pins.every((p, i) => named[i] !== name || p.type === 'power' || p.type === 'ground' || p.type === 'nc');
  const names = [...order.filter((n) => !supply(n)), ...order.filter(supply)];
  return { names, of: named.map((n) => Math.max(0, names.indexOf(n))) };
}

/** Pins a part of a large symbol holds at most, and a part of supplies and grounds. */
const PART_PINS = 64, SUPPLY_PINS = 80;

/**
 * A large package divided into parts when nothing else says how: supplies and grounds in parts of
 * their own ("Power", "Power 2" …), each supply or ground group kept whole where it fits; the
 * signal pins by their groups in the order they come, neighbouring groups together while a part
 * stays small, a group too large for one part in several ("Bank 1 (1)", "Bank 1 (2)" …).
 */
export function autoParts(pins: SymbolPin[]): SymbolPin[] {
  const out = pins.map((p) => ({ ...p }));
  const groupsOf = (idx: number[]) => {
    const g = new Map<string, number[]>();
    for (const i of idx) { const k = pins[i]!.group || 'Other'; g.set(k, [...(g.get(k) ?? []), i]); }
    for (const list of g.values()) list.sort((a, b) => byNumber(pins[a]!.number, pins[b]!.number));
    return [...g];
  };
  const all = pins.map((_, i) => i);
  const isSupply = (i: number) => pins[i]!.type === 'power' || pins[i]!.type === 'ground';
  // Supplies and grounds
  let n = 1, room = SUPPLY_PINS;
  const powerName = () => (n === 1 ? 'Power' : `Power ${n}`);
  for (const [, list] of groupsOf(all.filter(isSupply))) {
    let rest = list;
    while (rest.length) {
      if (rest.length > room && room < SUPPLY_PINS) { n++; room = SUPPLY_PINS; }
      const take = rest.slice(0, room);
      for (const i of take) out[i]!.part = powerName();
      room -= take.length; rest = rest.slice(take.length);
      if (!room) { n++; room = SUPPLY_PINS; }
    }
  }
  // Signals: groups together while they fit
  const parts: { names: string[]; pins: number[] }[] = [];
  for (const [name, list] of groupsOf(all.filter((i) => !isSupply(i)))) {
    if (list.length > PART_PINS) {
      const count = Math.ceil(list.length / PART_PINS), size = Math.ceil(list.length / count);
      for (let k = 0; k < count; k++) parts.push({ names: [`${name} (${k + 1})`], pins: list.slice(k * size, (k + 1) * size) });
      continue;
    }
    const last = parts.at(-1);
    if (last && last.pins.length + list.length <= PART_PINS && !/\(\d+\)$/.test(last.names[0]!)) { last.names.push(name); last.pins.push(...list); }
    else parts.push({ names: [name], pins: list });
  }
  const used = new Set<string>();
  for (const part of parts) {
    let name = part.names.join(', ').slice(0, 24);
    for (let k = 2; used.has(name); k++) name = `${part.names[0]!.slice(0, 20)} ${k}`;
    used.add(name);
    for (const i of part.pins) out[i]!.part = name;
  }
  return out;
}

export interface MadeSymbol { libRef: string; description: string; parts: number; bags: PropertyBag[] }

/** The text's width in 10 mil units, about (the default pin font). */
const wide = (s: string) => Math.ceil(s.replace(/\\/g, '').length * 6.5);

/** A body's side, in 10 mil units: an even number of 100 mil steps, so that its half is on the grid too. */
const even = (v: number) => Math.ceil(v / 20) * 20;
/** The pin length the Component Builder starts from (mils). */
export const PIN_LENGTH = 200;

export interface SymbolShape { name: string; description?: string; comment?: string; footprint?: string | null; sides?: Side[]; /** 10 mil units. */ pinLength?: number; /** The body's size at least, 10 mil units: as asked for. */ width?: number; height?: number }

/** The symbol: its body with its middle at the reference point, pins on a 100 mil grid (as long as given), designator, comment and footprint. */
export function buildSymbol(read: Pick<PinsRead, 'kind' | 'prefix' | 'pins'>, o: SymbolShape): MadeSymbol {
  const pins = read.pins;
  const sides = o.sides && o.sides.length === pins.length ? o.sides : sidesOf(read);
  const grouped = read.kind !== 'connector' && read.kind !== 'passive';
  const len = Math.max(0, Math.round(o.pinLength ?? PIN_LENGTH / 10));
  const shown = (p: SymbolPin) => (p.activeLow ? overbar(p.name) : p.name);
  const parts = partsOf(pins), several = parts.names.length > 1;
  const s = new SymbolBuilder(o.name, o.description ?? '', parts.names.length);
  /** One part: its rectangle about the reference point, with its pins round it. How far it reaches, and the first pin on its top and bottom. */
  const draw = (k: number): { w: number; h: number; top: number | null; bottom: number | null } => {
    const at = (side: Side) => slots(pins, pins.map((_, i) => i).filter((i) => parts.of[i] === k && sides[i] === side), grouped);
    const L = at('left'), R = at('right'), T = at('top'), B = at('bottom');
    // Names inside the body: left and right side by side, top and bottom (turned) above each other
    const maxName = (list: (number | null)[]) => Math.max(0, ...list.filter((i): i is number => i !== null).map((i) => wide(shown(pins[i]!))));
    const named = (list: (number | null)[]) => list.some((i) => i !== null && pins[i]!.name !== pins[i]!.number);
    // A row of n pins along the top: with its middle on the reference point's grid line (n even: the step in the middle free)
    const across = (n: number) => (n % 2 ? n + 1 : n + 2) * 10;
    // The turned names at the top and at the bottom reach down past the first (or last) names at the sides: the body is as wide as keeps them apart
    const beside = (list: (number | null)[], end: 1 | -1): number => { if (!named(list)) return 0; const n = Math.ceil((maxName(list) + 4) / 10), reached = [L, R].map((side) => (named(side) ? maxName(end > 0 ? side.slice(0, n) : side.slice(Math.max(0, rows - n))) : 0)), m = Math.max(...reached); return m ? 2 * (m + 8) + across(list.length) - 10 : 0; };
    const rows = Math.max(L.length, R.length, 1);
    const w = even(Math.max(40, beside(T, 1), beside(B, -1), o.width ?? 0, (named(L) ? maxName(L) : 0) + (named(R) ? maxName(R) : 0) + 30, T.length || B.length ? across(Math.max(T.length, B.length)) : 0));
    const h = even(Math.max((rows + 1) * 10, o.height ?? 0, (named(T) ? maxName(T) : 0) + (named(B) ? maxName(B) : 0) + 30));
    s.rect([-w / 2, -h / 2], [w / 2, h / 2], k + 1);
    const pin = (i: number, xy: [number, number], orient: number) => {
      const p = pins[i]!;
      s.pin(p.number, shown(p), xy, orient, len, { part: k + 1, electrical: ELECTRICAL[p.type], showName: p.name !== p.number });
    };
    // Left and right from the top down; top and bottom from the left, about the middle
    L.forEach((i, j) => { if (i !== null) pin(i, [-w / 2, h / 2 - (j + 1) * 10], 2); });
    R.forEach((i, j) => { if (i !== null) pin(i, [w / 2, h / 2 - (j + 1) * 10], 0); });
    const row = (list: (number | null)[], y: number, orient: number): number | null => {
      const n = list.length, x = (j: number) => (n % 2 ? j - (n - 1) / 2 : j < n / 2 ? j - n / 2 : j - n / 2 + 1) * 10;
      list.forEach((i, j) => { if (i !== null) pin(i, [x(j), y], orient); });
      return n ? x(0) : null;
    };
    const top = row(T, h / 2, 1), bottom = row(B, -h / 2, 3);
    return { w, h, top, bottom };
  };
  const drawn = parts.names.map((_, k) => draw(k));
  /** Clear of the pins on a side: a text from the body's left edge that ends before the first of them stands by the body, else beyond their ends. */
  const clear = (text: string, first: (d: (typeof drawn)[number]) => number | null) => (drawn.every((d) => { const x = first(d); return x === null || -d.w / 2 + wide(text) + 4 <= x; }) ? 0 : len);
  const left = -Math.max(...drawn.map((d) => d.w)) / 2, high = Math.max(...drawn.map((d) => d.h)) / 2;
  const prefix = `${read.prefix || 'U'}?`, comment = o.comment ?? o.name;
  if (!several) {
    s.designator(prefix, [left, high + clear(`${prefix}00`, (d) => d.top) + 4]);
    // (where a pin at the bottom is in its way: at the body's corner on the right, clear of what hangs on the pins)
    s.comment(comment, clear(comment, (d) => d.bottom) ? [-left + 6, -high - 12] : [left, -high - 12]);
  } else {
    // The parts share one designator and one comment: both stand above the tallest
    const above = high + clear(comment.length > prefix.length + 2 ? comment : `${prefix}00`, (d) => d.top);
    s.designator(prefix, [left, above + 14]);
    s.comment(comment, [left, above + 4]);
  }
  if (o.footprint) s.footprint(o.footprint, o.description ?? '');
  else s.add({ RECORD: SR.IMPLEMENTATION_LIST, OWNERPARTID: -1 });
  return { libRef: o.name, description: o.description ?? '', parts: parts.names.length, bags: s.bags };
}
