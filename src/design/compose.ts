/**
 * A design made of circuit blocks. What is asked for (which blocks, their choices, which nets are joined) is a plain list, from a
 * person or a model; everything else is worked out and checked here before a sheet is drawn: the volts and amperes of every rail,
 * by which the blocks set their own values; whether each supply has one source that can carry its loads; whether a
 * microcontroller's pins can do what is joined to them; whether anything is left hanging. What is wrong is said in whole
 * sentences, for whoever made the list to put right.
 */
import { SchBuilder } from '../formats/synthetic/schBuilder';
import { newEntry, cfbPut, writeCfb } from '../formats/cfb/cfb';
import { binToBytes } from '../formats/text';
import { amps, defaults, isSupply, load, volts, type Amps, type Block, type Circuit, type Port, type Values, type Why } from './block';
import { blockOf } from './blocks';
import { compiled, differences, footprintFaults, wanted } from './check';
import { drawFramed, framed, padsFor, partValue, say, settled, sheetHead } from './draw';

/** A sheet's bytes. */
export const schFile = (b: SchBuilder): Uint8Array => { const root = newEntry('Root Entry', 'root'); cfbPut(root, 'FileHeader', b.bytes()); cfbPut(root, 'Storage', binToBytes('\x15\0\0\0|HEADER=Icon storage\0')); return writeCfb(root); };

/** One block as it is asked for. */
export interface Ask { block: string; title?: string; values?: Record<string, unknown>; /** The block's net → the design's. */ nets?: Record<string, string>; why?: string }
/** A supply that comes from elsewhere (tests; a design that is only a part of a board). */
export interface Feed { net: string; volts: [number, number]; amps: Amps; who: string; surge?: number }
export interface Rail { net: string; volts: [number, number]; who: string; takes: Amps; gives: Amps; to: string[] }
export interface Placed { ask: Ask; block: Block; title: string; values: Values; parts: { ref: string; /** Its name in the block. */ own: string; /** Its number, or '' for one bought by its value. */ is: string; value: string; why: Why }[] }
export interface Composed {
  /** The sheet, or null where the list is too wrong to draw. */
  file: Uint8Array | null;
  size: [number, number];
  /** What is wrong and must be put right. */
  faults: string[];
  /** What isn't wrong and isn't safe either: a person decides. */
  heed: string[];
  /** What to know about the blocks used, block by block. */
  mind: { who: string; what: Why[] }[];
  rails: Rail[];
  placed: Placed[];
  nets: number; parts: number;
}
interface Made { /** The block's nets that were given a name. */ given: Set<string>; ask: Ask; block: Block; title: string; values: Values; c: Circuit; ports: (Port & { own: string })[]; net: (n: string) => string }

const NET = /^[A-Z][A-Z0-9_+-]{0,23}$|^\d+V\d*(_[A-Z0-9]+)?$/;
const said = (v: unknown): string => String(v).trim();

/** The choices asked for, made sound: unknown ones, words where a number belongs and numbers out of range are said and left at the usual. */
function sound(b: Block, raw: Record<string, unknown> | undefined, who: string, faults: string[]): Values {
  const out: Values = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const p = b.params.find((x) => x.name === k);
    if (!p) { faults.push(`${who}: ${b.id} has no value "${k}" (it has ${b.params.filter((x) => !x.auto).map((x) => x.name).join(', ') || 'none'}).`); continue; }
    if (p.auto || v === null || v === undefined) continue;
    if (typeof p.default === 'boolean') { out[k] = v === true || said(v).toLowerCase() === 'true'; continue; }
    if (p.choices) { const hit = p.choices.find((c) => String(c).toLowerCase() === said(v).toLowerCase()); if (hit === undefined) faults.push(`${who}: "${k}" is one of ${p.choices.join(', ')}, not ${said(v)}.`); else out[k] = hit; continue; }
    if (typeof p.default === 'number') {
      const n = Number(v); if (!Number.isFinite(n)) { faults.push(`${who}: "${k}" is a number${p.unit ? ` in ${p.unit}` : ''}, not "${said(v)}".`); continue; }
      if ((p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) { faults.push(`${who}: "${k}" goes from ${p.min} to ${p.max}${p.unit ? ` ${p.unit}` : ''}, and ${n} is asked for.`); continue; }
      out[k] = n; continue;
    }
    out[k] = said(v).slice(0, 400);
  }
  return out;
}

/** The free pins that nothing is joined to (a microcontroller's own, and of any other block those that may stay open: a sensor's data line on one pin is no spare pin): their labels go, and each is marked as open. */
function trimmed(c: Circuit, spare: (p: Port) => boolean): Circuit {
  const ports = c.ports.filter((p) => c.nets[p.net]?.length === 1 && spare(p)), idle = ports.map((p) => p.net); if (!idle.length) return c;
  return { ...c, nets: Object.fromEntries(Object.entries(c.nets).filter(([n]) => !idle.includes(n))), labels: c.labels.filter(([n]) => !idle.includes(n)), ports: c.ports.filter((p) => !idle.includes(p.net)),
    open: { ...c.open, ...Object.fromEntries(ports.map((p) => [c.nets[p.net]![0]!, p.spare ?? { text: 'Not used in this design', from: 'rule' }])) } };
}

/**
 * A block's net by its usual name where one of its choices has given it another: the catalogue writes a button's net BUTTON and
 * a converter's 5V, and with the choice "net: BTN_1" or "vout: 3.3" they are BTN_1 and 3V3. A list that names both means one
 * net. The net's own name now; '' where nothing is left to rename; null where the block has no such net under any name.
 */
function usual(b: Block, c: Circuit, k: string, to: string): string | null {
  if (k in c.nets) return k;
  if (to in c.nets) return '';
  let was: Circuit; try { was = b.make(defaults(b, {})); } catch { return null; }
  const p = was.ports.find((x) => x.net === k); if (!p) return null;
  const now = c.ports.filter((x) => x.kind === p.kind && !was.ports.some((y) => y.net === x.net));
  return now.length === 1 ? now[0]!.net : null;
}

/** What each rail's loads take; a converter takes what it gives in its turn. */
function taking(made: Made[]): (net: string, without?: Made) => Amps {
  const loads = made.flatMap((m) => m.ports.filter((p) => p.kind === 'supply in').map((p) => ({ m, p })));
  const of = (net: string, without: Made | undefined, seen: string[]): Amps => seen.includes(net) ? load(0) : loads.filter((l) => l.p.net === net && l.m !== without).reduce<Amps>((a, { m, p }) => {
    const t = p.through ? of(m.net(p.through.net), without, [...seen, net]) : null, k = p.through?.times ?? 1, own = p.amps ?? load(0), q = t ? load(t.mean * k + own.mean, (p.through!.peaks === false ? t.mean : t.peak) * k + own.peak) : own;
    return load(a.mean + q.mean, a.peak + q.peak);
  }, load(0));
  return (net, without) => of(net, without, []);
}

/** The peripherals a set of wishes can go to: every wish of one block on one microcontroller must meet at one of them. */
function homes(wishes: { want: string; can: string[] }[]): Set<string> | null {
  let left: Set<string> | null = null as Set<string> | null;
  for (const { want, can } of wishes) {
    if (can.includes('any')) continue;
    const [family, role] = want.split('.'), here = new Set(can.flatMap((f) => { const m = /^([a-z]*[a-z])(\d*)\.(\w+)$/.exec(f.replace('i2c', 'iic').replace('i2s', 'iis')); if (!m) return []; const fam = m[1]!.replace('iic', 'i2c').replace('iis', 'i2s').replace('usart', 'uart'); return fam === family && m[3] === role ? [`${fam}${m[2]}`] : []; }));
    const so: string[] | null = left ? [...left] : null; left = so ? new Set(so.filter((h) => here.has(h))) : here;
  }
  return left;
}

export function compose(asks: Ask[], opt: { feeds?: Feed[]; width?: number; /** The highest number each letter of a designator has where the sheet is to go: its parts are numbered on from there. */ after?: Record<string, number>; /** A line at the foot of the sheet. */ foot?: string } = {}): Composed {
  const faults: string[] = [], heed: string[] = [], feeds = opt.feeds ?? [], width = opt.width ?? 1700;
  const none = (): Composed => ({ file: null, size: [0, 0], faults, heed, mind: [], rails: [], placed: [], nets: 0, parts: 0 });

  // Which blocks, their choices, their nets
  const uses = asks.flatMap((ask) => {
    const block = blockOf(said(ask.block)); if (!block) { faults.push(`There is no block "${said(ask.block)}".`); return []; }
    const title = said(ask.title ?? '').slice(0, 60) || block.title, values = defaults(block, sound(block, ask.values, title, faults)), nets: Record<string, string> = {};
    for (const [k, v] of Object.entries(ask.nets ?? {})) { const n = said(v).toUpperCase().replace(/\s+/g, '_'); if (!n) continue; if (!NET.test(n)) { faults.push(`${title}: "${said(v)}" can't be a net's name (capitals, digits and _).`); continue; } nets[said(k)] = n; }
    return [{ ask, block, title, values, nets }];
  });
  if (!uses.length) { faults.push('Nothing was asked for.'); return none(); }

  // The circuits, until the values that come from the design have settled
  let made: Made[] = [];
  const build = (): boolean => {
    made = [];
    for (const u of uses) {
      let c: Circuit; try { c = u.block.make(u.values); } catch { faults.push(...u.block.refuse(u.values).map((r) => `${u.title}: ${r.text}`)); return false; }
      const nets: Record<string, string> = {};
      for (const [k, to] of Object.entries(u.nets)) { const own = usual(u.block, c, k, to); if (own) { nets[own] ??= to; continue; } if (own === '') continue; const m = `${u.title}: ${u.block.id} has no net "${k}" (it has ${c.ports.map((p) => p.net).slice(0, 60).join(', ')}).`; if (!faults.includes(m)) faults.push(m); }
      const net = (n: string): string => nets[n] ?? n, t = u.block.functions ? trimmed(c, (p) => p.kind === 'both' && !(p.net in nets)) : c; made.push({ given: new Set(Object.keys(nets)), ask: u.ask, block: u.block, title: u.title, values: u.values, c: t, net, ports: t.ports.map((p) => ({ ...p, own: p.net, net: net(p.net) })) });
    }
    // An input that may stay open, and that nothing else is joined to (one that was given a name was meant to be used: said below)
    const on = new Map<string, number>(); for (const m of made) for (const p of m.ports) on.set(p.net, (on.get(p.net) ?? 0) + 1);
    made = made.map((m) => { if (!m.c.ports.some((p) => p.spare)) return m; const t = trimmed(m.c, (p) => !!p.spare && !m.given.has(p.net) && on.get(m.net(p.net)) === 1); return { ...m, c: t, ports: m.ports.filter((p) => t.ports.some((q) => q.net === p.own)) }; });
    return true;
  };
  const sourceOf = (net: string): { volts: [number, number]; amps: Amps; who: string; surge?: number }[] => [...made.flatMap((m) => m.ports.filter((p) => p.kind === 'supply out' && p.net === net).map((p) => ({ volts: p.volts ?? [0, 0] as [number, number], amps: p.amps ?? load(Infinity), who: m.title, surge: p.surge }))), ...feeds.filter((f) => f.net === net)];
  for (let round = 0; round < 8; round++) {
    if (!build()) return none();
    const take = taking(made); let changed = false;
    uses.forEach((u, i) => { for (const p of u.block.params) {
      if (!p.auto) continue;
      const own = p.auto.net === 'OUT' ? made[i]!.ports.find((x) => x.kind === 'supply out')?.own ?? '' : p.auto.net.startsWith('@') ? String(u.values[p.auto.net.slice(1)]) : p.auto.net, net = made[i]!.net(own), src = sourceOf(net)[0], w = p.auto.what;
      const v = w === 'mean' ? take(net).mean : w === 'peak' ? take(net).peak : !src ? null : w === 'low' ? src.volts[0] : w === 'high' ? src.volts[1] : w === 'middle' ? (src.volts[0] + src.volts[1]) / 2 : src.amps.mean - take(net, made[i]).mean;
      if (v === null || !Number.isFinite(v)) continue;
      const r = Math.round(v * 1000) / 1000; if (Math.abs(r - Number(u.values[p.name])) > 0.0015) { u.values[p.name] = r; changed = true; }
    } });
    if (!changed) break;
  }
  if (!build()) return none();

  // What the blocks themselves refuse, and those that nobody but their user has looked at
  for (const m of made) for (const r of m.block.refuse(m.values)) faults.push(`${m.title}: ${r.text}`);
  for (const m of made) if (m.block.own) heed.push(`${m.title} is a block made from a datasheet, not one of the program's own: compare its circuit with the datasheet before you have it made.`);

  // The supplies: one source a rail, its volts inside what every load takes, its amperes enough for them all
  const take = taking(made), rails: Rail[] = [], names = [...new Set(made.flatMap((m) => m.ports.filter((p) => p.kind === 'supply in' || p.kind === 'supply out').map((p) => p.net)))];
  for (const n of names) {
    const src = sourceOf(n), l = made.flatMap((m) => m.ports.filter((p) => p.kind === 'supply in' && p.net === n).map((p) => ({ ...p, who: m.title }))), have = names.filter((x) => sourceOf(x).length).join(', ');
    if (!src.length) { faults.push(`${n} has no source: ${l.map((p) => p.who).join(', ')} ${l.length === 1 ? 'needs' : 'need'} it. The rails with a source are ${have || 'none'}.`); continue; }
    if (src.length > 1) { faults.push(`${n} has more than one source: ${src.map((s) => s.who).join(' and ')}. Give one of them a rail of its own name.`); continue; }
    const s = src[0]!, need = take(n); rails.push({ net: n, volts: s.volts, who: s.who, takes: need, gives: s.amps, to: l.map((p) => p.who) });
    if (need.mean > s.amps.mean * 1.0001) faults.push(`${n}: its loads take ${amps(need.mean)} on average, and ${s.who} gives ${amps(s.amps.mean)}.`);
    if (need.peak > s.amps.peak * 1.0001) faults.push(`${n}: its loads take ${amps(need.peak)} at their peak, and ${s.who} gives ${amps(s.amps.peak)}.`);
    for (const p of l) {
      if (p.asks && p.asks > s.amps.peak) faults.push(`${n}: ${p.who} asks for a source of ${amps(p.asks)}, and ${s.who} gives ${amps(s.amps.peak)}.`);
      if (p.volts && (s.volts[0] < p.volts[0] - 1e-6 || s.volts[1] > p.volts[1] + 1e-6)) faults.push(`${n}: ${p.who} takes ${volts(p.volts[0])} to ${volts(p.volts[1])}, and ${n} is ${volts(s.volts[0])} to ${volts(s.volts[1])}.`);
      if (s.surge && p.stands && s.surge > p.stands) (p.instead ? faults : heed).push(`A spike may lift ${n} to ${s.surge} V, and ${p.who} stands ${p.stands} V.${p.instead ? ` Take ${p.instead} there.` : ''}`);
    }
  }

  // The signals: something at both ends, one output on a net, and pins that can do what is joined to them
  const signal = made.flatMap((m) => m.ports.filter((p) => !['supply in', 'supply out', 'ground'].includes(p.kind)).map((p) => ({ m, p })));
  for (const n of new Set(signal.map((x) => x.p.net))) {
    const on = signal.filter((x) => x.p.net === n), outs = on.filter((x) => x.p.kind === 'output');
    if (isSupply(n)) { faults.push(`${on.map((x) => `${x.m.title}'s ${x.p.own}`).join(', ')}: ${n} is a supply's name, not a signal's.`); continue; }
    if (outs.length > 1) faults.push(`${n} has two outputs on it: ${outs.map((x) => x.m.title).join(' and ')}. Give each its own net.`);
    const twice = on.find((x, i) => on.some((y, k) => k < i && y.m.block === x.m.block && y.p.own === x.p.own && x.p.kind !== 'line' && !x.m.block.i2c)); if (twice) faults.push(`${n} is joined to ${twice.m.block.id} twice: give each block its own nets.`);
    if (on.length === 1 && !on[0]!.p.loose) { const { m, p } = on[0]!; faults.push(m.block.functions ? `${m.title}: ${p.own} is joined to ${n}, and nothing else is.` : p.spare ? `${m.title}: its ${p.own} is named ${n}, and nothing else uses ${n}: what is to be measured there has no way in. Lead ${n} out on a header or a terminal, or join a block to it; where the input isn't needed, leave its name out.` : p.kind === 'line' ? `${m.title}: ${n} leads nowhere. It needs a header, a terminal or another block that uses the net ${n}.` : `${m.title}: ${n} is joined to nothing else. Name it in another block's nets${made.some((x) => x.block.functions) ? ', as a pin of the microcontroller' : ''}.`); }
  }
  for (const mcu of made.filter((m) => m.block.functions)) {
    const can = mcu.block.functions!(mcu.values), pinOf = (n: string): string | undefined => mcu.ports.find((p) => p.net === n && p.kind === 'both')?.own, taken: { who: string; home: Set<string>; nets: string }[] = [];
    for (const m of made) {
      if (m === mcu) continue;
      const wishes = m.ports.flatMap((p) => { const pin = p.wants ? pinOf(p.net) : undefined; return pin ? [{ want: p.wants!, pin, net: p.net, can: can[pin] ?? [] }] : []; }), buses = wishes.filter((w) => !['pin', 'adc', 'uart.de'].includes(w.want));
      for (const w of wishes) {
        if (mcu.block.careful?.[w.pin]) heed.push(`${m.title} is on ${w.pin}: ${mcu.block.careful[w.pin]}.`);
        const ok = w.can.includes('any') ? !/^(adc|usb)/.test(w.want) || w.can.includes(w.want) : w.want === 'pin' ? w.can.includes('pin') || w.can.length > 0 : w.want === 'adc' ? w.can.includes('adc') : w.want === 'uart.de' ? true : homes([w])!.size > 0;
        if (!ok) { const good = Object.entries(can).filter(([, f]) => (w.want === 'adc' ? f.includes('adc') : (f.includes('any') && !/^usb/.test(w.want)) || (homes([{ want: w.want, can: f }])?.size ?? 0) > 0)).map(([p]) => p); faults.push(`${m.title}: ${w.pin} of ${mcu.title} can't be ${w.want}. ${good.length ? `${good.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, 12).join(', ')} can.` : 'No pin of it can.'}`); }
      }
      const home = homes(buses); if (!home || !buses.length) continue;
      if (!home.size && buses.every((w) => homes([w])?.size !== 0)) faults.push(`${m.title}: ${buses.map((w) => `${w.pin} (${w.want})`).join(' and ')} belong to different ports of ${mcu.title}. Take the pins of one.`);
      const nets = buses.map((w) => w.net).sort().join(' '); if (home.size && !taken.some((t) => t.nets === nets)) taken.push({ who: m.title, home, nets });
    }
    // Every bus a port of its own
    const settle = (i: number, used: Set<string>): boolean => i === taken.length || [...taken[i]!.home].some((h) => !used.has(h) && settle(i + 1, new Set([...used, h])));
    if (!settle(0, new Set())) faults.push(`${taken.map((t) => t.who).join(', ')}: ${mcu.title} has not enough ports on the pins they were given. Move one to other pins.`);
  }
  const i2c = made.flatMap((m) => (m.block.i2c ? [{ m, at: m.block.i2c(m.values) }] : []));
  for (const n of new Set(i2c.map((x) => x.m.net(x.at.net)))) {
    const on = i2c.filter((x) => x.m.net(x.at.net) === n), pulls = on.filter((x) => x.at.pulls).length;
    if (pulls !== 1) faults.push(pulls ? `${n} has ${pulls} pairs of pull-ups: one block of the bus keeps them, the others have "pullups" false.` : `${n} has no pull-ups: one block of the bus has "pullups" true.`);
    for (const a of new Set(on.map((x) => x.at.address))) { const same = on.filter((x) => x.at.address === a); if (same.length > 1) faults.push(`${same.map((x) => x.m.title).join(' and ')} have the same I2C address, 0x${a.toString(16)}. ${((x) => (x ? `Give ${x.m.title} its other address (its value "${x.p.name}").` : 'They need buses of their own.'))(same.flatMap((m) => m.m.block.params.filter((p) => p.name === 'at' || p.name === 'second').map((p) => ({ m: m.m, p })))[0])}`); }
  }

  // The parts numbered through, the frames packed, the sheet drawn and read again
  const count = new Map(Object.entries(opt.after ?? {})), want = new Map<string, Set<string>>(), open = new Set<string>(), pins: string[] = [], placed: Placed[] = [];
  const ready = made.map((m, k) => {
    const laid = settled(m.c, m.net);
    const refs = new Map(m.c.parts.map((p) => { const l = /^\D+/.exec(p.ref)![0], n = (count.get(l) ?? 0) + 1; count.set(l, n); return [p.ref, `${l}${n}`]; })), outside = new Set(m.c.ports.map((p) => p.net)), again = made.filter((x) => x.block === m.block).length > 1;
    // A net inside a block that nobody outside knows keeps to itself
    const net = (n: string): string => (outside.has(n) ? m.net(n) : laid.labels.some(([l]) => l === n) && (again || made.some((x) => x !== m && n in x.c.nets && !x.ports.some((p) => p.own === n))) ? `${n}_${k + 1}` : n), ref = (r: string): string => refs.get(r)!, c = { ...laid, notes: m.c.notes.map((n) => n.replace(/\b([A-Z]+\d+)\b/g, (r) => refs.get(r) ?? r)) };
    placed.push({ ask: m.ask, block: m.block, title: m.title, values: m.values, parts: m.c.parts.map((p) => ({ ref: ref(p.ref), own: p.ref, is: typeof p.is === 'string' ? p.is : '', value: typeof p.is === 'string' ? '' : partValue(p.is), why: p.why })) });
    return { m, c, k, net, ref, f: framed(c, m.title, { net, ref }) };
  });
  // Rows from the top left. The first of a row says how high it is; a smaller one goes under the one before it while there is room
  const at: [number, number][] = []; let x = 20, y = 0, row = 0, right = 0, col = { x: 20, w: 0, used: 0 };
  ready.forEach(({ f }, k) => {
    if (col.used && col.used + 20 + f.h <= row && col.x + f.w <= width) { at[k] = [col.x, y + col.used + 20]; col.used += 20 + f.h; col.w = Math.max(col.w, f.w); }
    else { if (col.used && col.x + col.w + 20 + f.w > width) { y += row + 20; row = 0; x = 20; } else if (col.used) x = col.x + col.w + 20; at[k] = [x, y]; col = { x, w: f.w, used: f.h }; row = Math.max(row, f.h); }
    right = Math.max(right, col.x + col.w + 20);
  });
  const h = y + row + (opt.foot ? 60 : 40), sheet = new SchBuilder(); sheet.add(sheetHead(right, h)); if (opt.foot) say(sheet, opt.foot, 20, 16, 2);
  try {
    for (const { m, c, k, net, ref, f } of ready) {
      const d = drawFramed(sheet, c, m.title, [at[k]![0], h - 20 - at[k]![1] - f.h], { net, ref }), named = (p: string) => { const [r, ...q] = p.split('.'); return `${ref(r!)}.${q.join('.')}`; };
      pins.push(...[...d.pins.keys()].map(named)); for (const o of Object.keys(c.open)) open.add(named(o));
      for (const [n, s] of wanted(c, ref, net)) { const known = c.ports.some((p) => net(p.net) === n) || c.labels.some(([l]) => net(l) === n), key = known ? n : `${n} (${k + 1})`; want.set(key, new Set([...(want.get(key) ?? []), ...s])); }
    }
  } catch (e) { faults.push(e instanceof Error ? e.message : String(e)); return { ...none(), rails, placed }; }
  const bytes = schFile(sheet), p = compiled(bytes, 'Sheet.SchDoc'), clear = !faults.length;
  // (with faults of its own the list says enough: what the sheet shows of them would only be said twice)
  if (clear) faults.push(...differences(want, open, pins, p), ...footprintFaults(p, padsFor), ...p.messages.filter((q) => q.level === 'error').map((q) => `${q.message}.`));
  const mind = [...new Set(made.map((m) => m.block))].filter((b) => b.mind.length).map((b) => { const of = made.filter((m) => m.block === b); return { who: of.length > 3 ? `${b.title} (${of.length})` : of.map((m) => m.title).join(', '), what: b.mind }; });
  return { file: bytes, size: [right, h], faults: [...new Set(faults)], heed: [...new Set(heed)], mind, rails, placed, nets: want.size, parts: p.components.length };
}
