/**
 * What the command-line tool answers about a design as it stands: its parts, what a pin, a part or a net is joined to, and
 * what differs between two of it. The commands parts, trace and compare print it, and an agent asks for it through the MCP
 * server (mcp.ts).
 *
 * It is taken from the compiled schematic, so that a net is followed over sheets, ports, channels and harnesses as the
 * program follows it; from the board's own pads where there is no schematic, or where the board is asked about.
 *
 * Everything a design says of itself (names, values, comments) is text somebody else may have written: it is given on as
 * one line of plain text each (`clean`), never as more than that.
 */
import { compileOptions, projectSheets } from '../app/project';
import type { Project } from '../app/state';
import { compileProject, ELECTRICAL, type CompiledProject } from '../model/compile';
import { NO_NET, type PcbDocument } from '../model/pcb';
import { DIR_VECTORS, type SchDocument } from '../model/sch';
import { pcbDiff } from '../model/versionDiff';
import { formatCoord } from '../core/units';
import { boardOfTarget, UsageError, type Target } from './host';

export interface Pin { ref: string; pin: string; name: string; type: string }
/** joined: with other pins; alone: on a net with no other pin; closed: marked as not connected; open: on nothing. */
export type PinState = 'joined' | 'alone' | 'closed' | 'open';
export interface PartPin extends Pin { net: string; state: PinState }
export interface Part { ref: string; value: string; part: string; footprint: string; description: string; sheet: string; params: Record<string, string>; uid: string; pins: PartPin[] }
export interface Net { name: string; /** Named by somebody, and not by the program from one of its pins. */ named: boolean; pins: Pin[]; sheets: string[] }
export interface Look { from: 'schematic' | 'board'; parts: Map<string, Part>; nets: Map<string, Net> }

/** A text of a design as one line of plain text. */
export const clean = (s: string, most = 200): string => { const t = s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim(); return t.length > most ? `${t.slice(0, most - 1)}…` : t; };
/** A name without the marks of an overbar (R\S\T\ is RST). */
const plain = (s: string): string => clean(s.replace(/\\/g, ''));
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

const compiledOf = new WeakMap<Project, CompiledProject | null>();
/** The project compiled as Project › Compile does, once. */
export function compiled(t: Target): CompiledProject | null {
  const p = t.project; if (!compiledOf.has(p)) { const sheets = projectSheets(p); compiledOf.set(p, sheets.length ? compileProject(sheets, compileOptions(p)) : null); }
  return compiledOf.get(p) ?? null;
}

function ofSchematic(t: Target, c: CompiledProject): Look {
  const nets = new Map<string, Net>(), on = new Map<string, Net>(), parts = new Map<string, Part>(), sheets = new Map(projectSheets(t.project).map((s) => [s.name, s.doc]));
  const pin = (ref: string, n: string, name: string, el: number): Pin => ({ ref: clean(ref, 40), pin: clean(n, 20), name: plain(name), type: ELECTRICAL[el] ?? '' });
  for (const n of c.nets) {
    if (!n.pins.length) continue;
    const net: Net = { name: plain(n.name), named: !n.auto, pins: n.pins.map((p) => pin(p.designator, p.pin, p.name, p.electrical)).sort((a, b) => byName(a.ref, b.ref) || byName(a.pin, b.pin)), sheets: n.sheets.map((s) => clean(s)) };
    // (two nets of one name are two nets: a second one is told apart by its first pin)
    const key = nets.has(net.name) ? `${net.name} (${net.pins[0]!.ref}.${net.pins[0]!.pin})` : net.name; net.name = key; nets.set(key, net);
    for (const p of net.pins) on.set(`${p.ref}\n${p.pin}`, net);
  }
  /** The places a sheet has No ERC marks at. */
  const marks = new Map<SchDocument, Set<string>>(), marked = (d: SchDocument): Set<string> => marks.get(d) ?? marks.set(d, new Set(d.objects.flatMap((o) => (o.kind === 'noerc' ? [`${o.at.x},${o.at.y}`] : [])))).get(d)!;
  const owned = new Map<SchDocument, Map<number, SchDocument['objects']>>(), ofOwner = (d: SchDocument, i: number): SchDocument['objects'] => {
    let m = owned.get(d); if (!m) { m = new Map(); for (const o of d.objects) if (o.kind === 'pin') m.set(o.owner, [...(m.get(o.owner) ?? []), o]); owned.set(d, m); }
    return m.get(i) ?? [];
  };
  for (const x of c.components) {
    const ref = clean(x.designator, 40), pins = new Map<string, PartPin>();
    for (const r of x.refs) {
      const d = sheets.get(r.sheet), o = d?.objects[r.index]; if (!d || o?.kind !== 'component') continue;
      for (const q of ofOwner(d, o.index)) {
        if (q.kind !== 'pin' || !q.designator || !(q.ownerPartId <= 0 || q.ownerPartId === o.partId) || q.ownerDisplayMode !== o.displayMode) continue;
        const p = pin(ref, q.designator, q.name, q.electrical), net = on.get(`${ref}\n${p.pin}`), v = DIR_VECTORS[q.orient]!, end = `${q.at.x + v.x * q.length},${q.at.y + v.y * q.length}`;
        const state: PinState = net ? (net.pins.length > 1 ? 'joined' : 'alone') : marked(d).has(end) ? 'closed' : 'open', had = pins.get(p.pin);
        if (!had || had.state === 'open') pins.set(p.pin, { ...p, net: net?.name ?? '', state });
      }
    }
    const part: Part = { ref, value: clean(x.comment), part: clean(x.libRef), footprint: clean(x.footprint), description: clean(x.description), sheet: clean(x.sheet), params: Object.fromEntries(Object.entries(x.params).filter(([k, v]) => k !== 'Comment' && v.trim() && !(k === 'Value' && v === x.comment)).map(([k, v]) => [clean(k, 60), clean(v)])), uid: x.uniqueId, pins: [...pins.values()].sort((a, b) => byName(a.pin, b.pin)) };
    // (two parts of one designator: both are said, the second with a mark)
    let key = ref; for (let k = 2; parts.has(key); k++) key = `${ref} (${k})`; parts.set(key, { ...part, ref: key });
  }
  return { from: 'schematic', parts, nets };
}

function ofBoard(b: PcbDocument): Look {
  const nets = new Map<string, Net>(), parts = new Map<string, Part>(), names = b.nets.map((n) => plain(n.name));
  for (const c of b.components) { const ref = clean(c.designator, 40) || `(part ${c.index + 1})`; if (!parts.has(ref)) parts.set(ref, { ref, value: '', part: clean(c.bag.get('SOURCELIBREFERENCE') ?? ''), footprint: clean(c.pattern), description: clean(c.bag.get('SOURCEDESCRIPTION') ?? ''), sheet: '', params: {}, uid: '', pins: [] }); }
  for (const p of b.prims) {
    if (p.kind !== 'pad' || p.component === NO_NET || !p.name) continue;
    const ref = clean(b.components[p.component]?.designator ?? '', 40), part = parts.get(ref), pin: Pin = { ref, pin: clean(p.name, 20), name: '', type: '' }, name = p.net === NO_NET ? '' : names[p.net] ?? '';
    if (part?.pins.some((x) => x.pin === pin.pin)) continue;
    if (name) { const n = nets.get(name) ?? nets.set(name, { name, named: !/^Net[A-Z]+\d+_/i.test(name), pins: [], sheets: [] }).get(name)!; n.pins.push(pin); }
    part?.pins.push({ ...pin, net: name, state: name ? 'joined' : 'open' });
  }
  for (const x of parts.values()) { x.pins.sort((p, q) => byName(p.pin, q.pin)); for (const p of x.pins) if (p.net && nets.get(p.net)!.pins.length < 2) p.state = 'alone'; }
  for (const n of nets.values()) n.pins.sort((p, q) => byName(p.ref, q.ref) || byName(p.pin, q.pin));
  return { from: 'board', parts, nets };
}

const looks = new WeakMap<Project, Partial<Record<Look['from'], Look>>>();
export function lookAt(t: Target, board = false): Look {
  const had = looks.get(t.project) ?? looks.set(t.project, {}).get(t.project)!, c = board ? null : compiled(t);
  if (c) return (had.schematic ??= ofSchematic(t, c));
  const b = boardOfTarget(t); if (!b) throw new UsageError(`${t.project.name}: ${board ? 'no PCB document in it' : 'neither a schematic nor a board in it'}`);
  return (had.board ??= ofBoard(b));
}

/* ─── parts ──────────────────────────────────────────────────────────────────────────── */

const wild = (s: string): RegExp => new RegExp(`^${s.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
/** The parts that hold every word given, in what they are called or said to be; a word with a *, or one that is a designator, is held against designators. */
export function partsLike(l: Look, words: string[]): Part[] {
  const all = [...l.parts.values()].sort((a, b) => byName(a.ref, b.ref));
  const refs = new Set(all.map((p) => p.ref.toLowerCase()));
  return all.filter((p) => words.every((w) => (w.includes('*') || refs.has(w.toLowerCase()) ? wild(w).test(p.ref) : [p.ref, p.value, p.part, p.footprint, p.description, p.sheet, ...Object.values(p.params)].some((x) => x.toLowerCase().includes(w.toLowerCase())))));
}

/* ─── trace ──────────────────────────────────────────────────────────────────────────── */

/** A net reached through a part of two pins that carries a signal on: a resistor, a ferrite, a fuse, a jumper. */
export interface Beyond { by: string; value: string; net: string; pins: Pin[]; more: number; beyond: Beyond[] }
export interface NetSaid { net: string; named: boolean; pins: Pin[]; sheets: string[]; beyond: Beyond[] }
export type Traced = { asked: string } & (
  | { is: 'net'; on: NetSaid }
  | { is: 'pin'; pin: PartPin; value: string; part: string; on: NetSaid | null }
  | { is: 'part'; part: Part; others: Record<string, string[]> }
  | { is: 'nets'; names: string[] }
  | { is: 'nothing'; near: string[] });

const CARRIES = /^(R|RN|L|FB|FL|F|JP|SB|W|NT|SJ|TH|PTC)\d/i;
/** A supply, by its name or by how many pins are on it: it is not gone through, and its pins are counted. */
const MANY = 25, SUPPLY = /^[ADPS]?GND(_|\d|$)|^V(SS|CC|DD|BUS|BAT|SYS|EE|PP|REF)|^[+-]?\d+V\d*(_|$)|^[+-]?\d+(\.\d+)?V(_|$)|^[+-]V/i;
const supply = (n: Net): boolean => n.pins.length > MANY || SUPPLY.test(n.name);
function beyond(l: Look, net: string, depth: number, seen: Set<string>): Beyond[] {
  const n = l.nets.get(net); if (!n || depth < 1 || supply(n)) return [];
  const out: Beyond[] = [];
  for (const p of n.pins) {
    const part = l.parts.get(p.ref); if (!part || part.pins.length !== 2 || !CARRIES.test(p.ref)) continue;
    const to = part.pins.find((x) => x.pin !== p.pin)?.net; if (!to || to === net || seen.has(to)) continue;
    const m = l.nets.get(to)!, rest = m.pins.filter((x) => x.ref !== p.ref), many = rest.length > 6 && supply(m);
    out.push({ by: p.ref, value: part.value, net: to, pins: many ? [] : rest, more: many ? rest.length : 0, beyond: many ? [] : beyond(l, to, depth - 1, new Set([...seen, to])) });
  }
  return out;
}
const said = (l: Look, n: Net, depth: number): NetSaid => ({ net: n.name, named: n.named, pins: n.pins, sheets: n.sheets, beyond: beyond(l, n.name, depth, new Set([n.name])) });

/** What is asked by a word: a net's name, a part (U1), or a pin of one by its number or its name (U1.5, U1-PA3). `net:` or `part:` before it says which. */
export function trace(l: Look, asked: string, depth = 1): Traced[] {
  const m = /^(net|part|pin):(.*)$/i.exec(asked.trim()), only = m?.[1]!.toLowerCase(), q = plain(m ? m[2]! : asked), low = q.toLowerCase();
  if (!q) throw new UsageError('trace: name a net, a part (U1) or a pin of one (U1.5, U1.PA3)');
  const find = <T>(map: Map<string, T>): T | undefined => map.get(q) ?? [...map].find(([k]) => k.toLowerCase() === low)?.[1];
  if (only !== 'net') {
    const part = find(l.parts);
    if (part && only !== 'pin') { const others: Record<string, string[]> = {}; for (const p of part.pins) if (p.net) { const at = l.nets.get(p.net)!.pins.filter((x) => x.ref !== part.ref); others[p.pin] = at.length > MANY ? [`${at.length} pins`] : at.map(pinText); } return [{ asked, is: 'part', part, others }]; }
    if (only !== 'part') {
      // The longest designator the word begins with, then a pin's number or its name (one of the names between strokes will do)
      const at = [...l.parts.values()].filter((p) => low.startsWith(p.ref.toLowerCase()) && /^[.\-:/ ]./.test(q.slice(p.ref.length))).sort((a, b) => b.ref.length - a.ref.length)[0], w = at ? low.slice(at.ref.length + 1).trim() : '';
      if (at) {
        const number = at.pins.filter((p) => p.pin.toLowerCase() === w), name = at.pins.filter((p) => p.name.toLowerCase() === w), one = at.pins.filter((p) => p.name.toLowerCase().split(/[-/ ,()]+/).includes(w)), hit = number.length ? number : name.length ? name : one;
        if (hit.length) return hit.map((pin) => ({ asked, is: 'pin' as const, pin, value: at.value, part: at.part, on: pin.net ? said(l, l.nets.get(pin.net)!, depth) : null }));
        return [{ asked, is: 'nothing', near: at.pins.map((p) => `${p.ref}.${p.pin}${p.name && p.name !== p.pin ? ` ${p.name}` : ''}`).slice(0, 60) }];
      }
    }
  }
  if (!only || only === 'net') {
    if (q.includes('*')) { const re = wild(q), names = [...l.nets.keys()].filter((n) => re.test(n)).sort(byName); if (names.length === 1) return [{ asked, is: 'net', on: said(l, l.nets.get(names[0]!)!, depth) }]; if (names.length) return [{ asked, is: 'nets', names }]; }
    const n = find(l.nets); if (n) return [{ asked, is: 'net', on: said(l, n, depth) }];
  }
  return [{ asked, is: 'nothing', near: [...l.nets.keys(), ...l.parts.keys()].filter((k) => k.toLowerCase().includes(low) || (low.length > 2 && low.includes(k.toLowerCase()) && k.length > 2)).sort(byName).slice(0, 12) }];
}

/** A pin in words: U1.5 (PA3). */
export const pinText = (p: Pin): string => `${p.ref}.${p.pin}${p.name && p.name !== p.pin ? ` (${p.name})` : ''}`;
const STATE: Record<PinState, string> = { joined: '', alone: 'joined to nothing else', closed: 'marked as not connected', open: 'not connected' };
function netLines(n: NetSaid, pre: string, but?: string): string[] {
  const go = (b: Beyond, p: string): string[] => [`${p}through ${b.by}${b.value ? ` ${b.value}` : ''} to ${b.net}: ${b.more ? `${b.more} pins` : b.pins.map(pinText).join(', ') || 'nothing else'}`, ...b.beyond.flatMap((x) => go(x, `${p}  `))];
  return [`${pre}${n.pins.filter((p) => `${p.ref}.${p.pin}` !== but).map(pinText).join(', ') || 'nothing else'}`, ...n.beyond.flatMap((b) => go(b, '  '))];
}
export function traceText(r: Traced): string[] {
  switch (r.is) {
    case 'net': return [`Net ${r.on.net}${r.on.named ? '' : ' (named by the program)'}, ${r.on.pins.length} ${r.on.pins.length === 1 ? 'pin' : 'pins'}${r.on.sheets.length ? `, on ${r.on.sheets.join(', ')}` : ''}`, ...netLines(r.on, '  ')];
    case 'pin': return [`${pinText(r.pin)}${r.pin.type ? `, ${r.pin.type}` : ''}, of ${r.value || r.part || r.pin.ref}: ${r.on ? `net ${r.on.net}${r.on.named ? '' : ' (named by the program)'}` : STATE[r.pin.state]}`, ...(r.on ? netLines(r.on, '  with ', `${r.pin.ref}.${r.pin.pin}`) : [])];
    case 'part': return [`${r.part.ref} ${[r.part.value, r.part.part && r.part.part !== r.part.value ? r.part.part : '', r.part.footprint].filter(Boolean).join(', ')}: ${r.part.pins.length} pins`, ...r.part.pins.map((p) => `  ${p.pin}${p.name && p.name !== p.pin ? ` ${p.name}` : ''}: ${p.net ? `${p.net}, ${r.others[p.pin]!.length ? `with ${r.others[p.pin]!.join(', ')}` : p.state === 'alone' ? STATE.alone : 'with its own pins only'}` : STATE[p.state]}`)];
    case 'nets': return [`${r.names.length} nets like ${r.asked}: ${r.names.join(', ')}`];
    default: return [`${clean(r.asked)}: no such net, part or pin.${r.near.length ? ` There ${r.near.length === 1 ? 'is' : 'are'}: ${r.near.join(', ')}` : ''}`];
  }
}

/* ─── compare ────────────────────────────────────────────────────────────────────────── */

export interface Compared {
  from: Look['from'];
  /** How parts were told to be the same ones: by the id the schematic gives each, or by their designators. */
  by: 'id' | 'designator';
  added: Part[]; removed: Part[]; renumbered: { was: string; now: string }[];
  changed: { ref: string; what: string; was: string; now: string }[];
  netsAdded: string[]; netsRemoved: string[]; netsRenamed: { was: string; now: string }[];
  /** Pins of parts that are in both, and that are on another net now. */
  pins: { ref: string; pin: string; name: string; was: string; now: string }[];
}
export function compareLooks(a: Look, b: Look): Compared {
  if (a.from !== b.from) throw new UsageError(`One of the two has a schematic and the other only a board: compare the boards with --board`);
  const once = (l: Look): Map<string, Part> => { const m = new Map<string, Part | null>(); for (const p of l.parts.values()) if (p.uid) m.set(p.uid, m.has(p.uid) ? null : p); return new Map([...m].filter((x): x is [string, Part] => !!x[1])); };
  const ua = once(a), ub = once(b), shared = [...ua.keys()].filter((k) => ub.has(k)).length, by = shared * 2 >= Math.min(a.parts.size, b.parts.size) && shared > 0 ? 'id' : 'designator';
  /** Each part of the newer one with the one it was. */
  const was = new Map<Part, Part>(), taken = new Set<Part>(), pair = (n: Part, o: Part | undefined): void => { if (o && !taken.has(o) && !was.has(n)) { was.set(n, o); taken.add(o); } };
  if (by === 'id') for (const [k, n] of ub) pair(n, ua.get(k));
  for (const n of b.parts.values()) pair(n, a.parts.get(n.ref));
  const added = [...b.parts.values()].filter((p) => !was.has(p)), removed = [...a.parts.values()].filter((p) => !taken.has(p)), changed: Compared['changed'] = [], renumbered: Compared['renumbered'] = [];
  for (const [n, o] of was) {
    if (n.ref !== o.ref) renumbered.push({ was: o.ref, now: n.ref });
    for (const [what, x, y] of [['value', o.value, n.value], ['part', o.part, n.part], ['footprint', o.footprint, n.footprint], ...[...new Set([...Object.keys(o.params), ...Object.keys(n.params)])].map((k) => [k, o.params[k] ?? '', n.params[k] ?? ''])] as [string, string, string][]) if (x !== y) changed.push({ ref: n.ref, what, was: x, now: y });
  }
  // A net is the one it was where most of its pins are: matched from the most pins in common down, a name kept going first
  const now = new Map<string, string>([...was].map(([n, o]) => [o.ref, n.ref])), key = (r: string, p: string): string => `${r}\n${p}`, at = new Map<string, string>(); for (const n of b.nets.values()) for (const p of n.pins) at.set(key(p.ref, p.pin), n.name);
  const common = new Map<string, number>(); for (const n of a.nets.values()) for (const p of n.pins) { const r = now.get(p.ref), to = r === undefined ? undefined : at.get(key(r, p.pin)); if (to !== undefined) common.set(`${n.name}\n${to}`, (common.get(`${n.name}\n${to}`) ?? 0) + 1); }
  const same = new Map<string, string>(), used = new Set<string>();
  for (const [k] of [...common].sort((x, y) => { const s = ([q]: [string, number]): number => { const [u, v] = q.split('\n'); return u === v ? 1 : 0; }; return s(y) - s(x) || y[1] - x[1]; })) { const [u, v] = k.split('\n') as [string, string]; if (!same.has(u) && !used.has(v)) { same.set(u, v); used.add(v); } }
  // (a net without a part that is in both keeps its name)
  for (const n of a.nets.keys()) if (!same.has(n) && b.nets.has(n) && !used.has(n)) { same.set(n, n); used.add(n); }
  const pins: Compared['pins'] = [];
  for (const [n, o] of was) for (const p of n.pins) {
    const q = o.pins.find((x) => x.pin === p.pin); if (!q || (!q.net && !p.net)) continue;
    if (q.net && same.get(q.net) === p.net) continue;
    pins.push({ ref: n.ref, pin: p.pin, name: p.name, was: q.net, now: p.net });
  }
  const ord = <T extends { ref: string }>(l: T[]): T[] => l.sort((x, y) => byName(x.ref, y.ref));
  return {
    from: a.from, by, added: ord(added), removed: ord(removed), renumbered: renumbered.sort((x, y) => byName(x.was, y.was)), changed: ord(changed), pins: ord(pins),
    netsAdded: [...b.nets.keys()].filter((n) => !used.has(n)).sort(byName), netsRemoved: [...a.nets.keys()].filter((n) => !same.has(n)).sort(byName),
    // (a net the program names itself changes its name with its pins: no news)
    netsRenamed: [...same].filter(([u, v]) => u !== v && (a.nets.get(u)!.named || b.nets.get(v)!.named)).map(([u, v]) => ({ was: u, now: v })).sort((x, y) => byName(x.was, y.was)),
  };
}
export const nothingChanged = (c: Compared): boolean => ![c.added, c.removed, c.renumbered, c.changed, c.netsAdded, c.netsRemoved, c.netsRenamed, c.pins].some((l) => l.length);
export function comparedText(c: Compared): string[] {
  const part = (p: Part): string => `${p.ref} ${[p.value, p.part && p.part !== p.value ? p.part : '', p.footprint].filter(Boolean).join(', ')}`.trim(), l: string[] = [], say = (head: string, lines: string[]): void => { if (lines.length) l.push(`${head} (${lines.length})`, ...lines.map((x) => `  ${x}`)); };
  if (nothingChanged(c)) return [`The same parts, values and nets in both (${c.from}).`];
  say('Parts added', c.added.map(part)); say('Parts removed', c.removed.map(part)); say('Parts with another designator', c.renumbered.map((r) => `${r.was} is ${r.now}`));
  say('Parts changed', c.changed.map((x) => `${x.ref} ${x.what}: ${x.was || '(none)'} to ${x.now || '(none)'}`));
  say('Pins on another net', c.pins.map((p) => `${pinText({ ...p, type: '' })}: ${p.was || '(nothing)'} to ${p.now || '(nothing)'}`));
  say('Nets renamed', c.netsRenamed.map((n) => `${n.was} is ${n.now}`)); say('Nets added', c.netsAdded); say('Nets removed', c.netsRemoved);
  return l;
}

/** What differs on the boards themselves: counted by kind, and in words. */
export function comparedBoards(a: PcbDocument, b: PcbDocument): { added: number; removed: number; changed: number; list: string[] } {
  const d = pcbDiff(a, b, { prim: () => '', poly: () => '' }, (c) => formatCoord(c, 'mm')), n = (k: string): number => d.filter((x) => x.kind === k).length;
  return { added: n('added'), removed: n('removed'), changed: n('changed'), list: d.map((x) => clean(`${x.kind}: ${x.what}${x.detail ? ` (${x.detail})` : ''}`)) };
}
