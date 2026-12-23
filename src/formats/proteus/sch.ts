/**
 * Proteus schematics as SchDocs: a sheet each, with a SchLib of the devices placed (their drawings,
 * pins and packagings as the design keeps them), parts placed, mirrored and turned as drawn, wires,
 * buses, dots as junctions, wire labels as net labels, terminals as ports and power ports,
 * sub-circuits as sheet symbols with their ports as entries, borders, drawings, texts and pictures.
 *
 * The connections are taken from the file, not from the drawing: each pin, dot and terminal names its
 * wire. Names join as Proteus joins them (checked against the nets of boards it made from such
 * designs): a power terminal's name is one net in the whole design, any other name belongs to its
 * sheet, or to all the root sheets together, or to the sub-circuit; a sub-circuit's port joins the net
 * of its name inside. Hidden power pins join the net of their name, VCC and VDD the net VCC/VDD, GND
 * and VSS the net GND. Where the same name is several nets, the sub-circuits' own take its name in
 * front, as on Proteus's boards. Pieces of a net that Konium's objects would leave apart get a label.
 */
import { PropertyBag } from '../altium/props';
import { cfbPut, newEntry, writeCfb } from '../cfb/cfb';
import { joinSchRecords } from '../altium/framing';
import { storageStream } from '../altium/schdoc';
import { writeSchLib } from '../altium/schlib';
import { SR } from '../../model/sch';
import { toBgr } from '../../model/common';
import { uniqueId } from '../../model/schEdit';
import { count } from '../../core/words';
import { COL, Fonts, Records, lengthKeys, orientOf, radius, type Props } from '../kicad/schematic';
import { uniqueIdFor } from '../kicad/board';
import type { PrBlock, PrCircuit, PrDesign, PrDevice, PrItem, PrObject, PrPart, PrPin, PrStyle, PrTerminal, PrText, ProteusCdb, Pt, Turn } from './read';

export interface ProteusSchResult {
  sheets: { name: string; bytes: Uint8Array }[];
  /** Circuits inside parts (a simulator's model of them): sheets of their own, in no project. */
  inner: { name: string; bytes: Uint8Array }[];
  library: Uint8Array;
  warnings: string[];
  /** Net Identifier Scope: 3 Global (no sub-circuits), 2 Hierarchical. */
  scope: number;
  /** Designator → the package Proteus gives the part. */
  footprints: Map<string, string>;
  /** The nets as the file joins them, by their pins ("R1-2"). */
  expected: Set<string>[];
  stats: { sheets: number; parts: number; nets: number; symbols: number };
}

/** 10 nm → the sheet's units (10 mil). */
const U = (v: number) => v / 25_400;
const up = (s: string) => s.trim().toUpperCase();
/** Proteus's $…$ round what has a bar over it (an odd one runs to the end) → a backslash after each letter. */
export const barred = (s: string): string => s.split('$').map((t, i) => (i % 2 ? [...t].map((c) => `${c}\\`).join('') : t)).join('');
/** A pin's name as shown: without the {00} that tells pins of one name apart. */
const pinName = (s: string): string => barred(s.replace(/\{[^}]*\}/g, ''));
const quarter = (deg: number): number => ((Math.round(deg / 90) % 4) + 4) % 4;
const COS = [1, 0, -1, 0], SIN = [0, 1, 0, -1];

/** A placement: mirrored, then turned, then moved. */
interface Place { at: Pt; turn: number; mirror: number }
const HERE: Place = { at: { x: 0, y: 0 }, turn: 0, mirror: 0 };
function put(p: Place, q: Pt): Pt {
  const x = p.mirror & 1 ? -q.x : q.x, y = p.mirror & 2 ? -q.y : q.y, k = p.turn / 90;
  if (Number.isInteger(k)) { const c = COS[quarter(p.turn)]!, s = SIN[quarter(p.turn)]!; return { x: p.at.x + c * x - s * y, y: p.at.y + s * x + c * y }; }
  const a = (p.turn * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.at.x + c * x - s * y, y: p.at.y + s * x + c * y };
}
const placeOf = (o: Pt & Turn): Place => ({ at: { x: o.x, y: o.y }, turn: o.turn, mirror: o.mirror });
/** A box's corners, in order round it: it has a placement of its own. */
const cornersOf = (b: { at: Pt; w: number; h: number } & Turn): Pt[] => [{ x: 0, y: 0 }, { x: b.w, y: 0 }, { x: b.w, y: b.h }, { x: 0, y: b.h }].map((q) => put({ at: b.at, turn: b.turn, mirror: b.mirror }, q));
/** The desktop software's turn and mirror: it mirrors left to right, then turns. */
const adTurn = (p: Turn): { orient: number; mirrored: boolean } => ({ orient: (quarter(p.turn) + (p.mirror & 2 ? 2 : 0)) % 4, mirrored: (p.mirror & 1) !== (p.mirror >> 1 & 1) });

/** How a text reads where it is placed, and which of its corners is at its point. */
function textLook(own: Turn, just: number, p: Place = HERE): Props {
  // From the point to the text's middle, along the text and up it
  let x = just & 2 ? 0 : just & 1 ? -1 : 1, y = just & 8 ? 0 : just & 4 ? -1 : 1;
  if (own.mirror & 1) x = -x;
  if (own.mirror & 2) y = -y;
  const zero = { x: 0, y: 0 };
  const v = put({ at: zero, turn: p.turn, mirror: p.mirror }, put({ at: zero, turn: own.turn, mirror: 0 }, { x, y }));
  const upright = (quarter(own.turn) + quarter(p.turn)) % 2 === 1;
  const h = Math.round(upright ? v.y : v.x), w = Math.round(upright ? -v.x : v.y);
  return { ORIENTATION: upright ? 1 : 0, JUSTIFICATION: (w > 0 ? 0 : w < 0 ? 2 : 1) * 3 + (h > 0 ? 0 : h < 0 ? 2 : 1) };
}
/** Proteus's text height is its line's; its capitals are half of that [est: pin names inside the bodies they were drawn for]. */
const capMm = (h: number): number => Math.max(0.3, Math.abs(h) * 1e-5 * 0.5);

/* ── the packaging of a part: its elements and their pins' numbers ── */

interface Packaging { elements: number; pins: Map<string, string[]> }
/** A device's packaging for a package: `{PIN "A" = 1,4}` of Proteus 7 and 8, or `IP A = 1,4` of the older lists. */
export function packagingOf(text: string, pkg: string): Packaging | null {
  const parts = text.split(/^\{?\*PINOUT\b/im).slice(1);
  if (!parts.length) return null;
  const nameOf = (s: string) => up(/^[^\n}]*/.exec(s)?.[0] ?? '');
  const s = parts.find((x) => pkg && nameOf(x) === up(pkg)) ?? parts[0]!;
  const body = s.replace(/^[^\n]*\n/, '').split(/^\{?\*/m)[0]!;
  const pins = new Map<string, string[]>();
  for (const line of body.split('\n')) {
    const m = /^\{?PIN\s+"([^"]*)"\s*=\s*([^}]*)\}?\s*$/i.exec(line.trim()) ?? /^(?:IP|OP|IO|PP|PS|TS|PU|PD)\s+(\S+)\s*=\s*(.*)$/i.exec(line.trim());
    if (m) pins.set(m[1]!, m[2]!.split(',').map((x) => x.trim()));
  }
  const n = Number(/^\{?ELEMENTS\s*=\s*(\d+)/im.exec(body)?.[1] ?? 0);
  return { elements: Math.min(256, Math.max(1, n, ...[...pins.values()].map((l) => l.length))), pins };
}

/** Properties, a line each: `{NAME=value}` is not shown on the sheet, `NAME=value` is. */
function propsOf(text: string): { name: string; value: string; shown: boolean }[] {
  const out: { name: string; value: string; shown: boolean }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const hidden = /^\s*\{(.*)\}\s*$/.exec(line), t = (hidden?.[1] ?? line).trim(), m = /^([^=\s][^=]*)=(.*)$/.exec(t);
    if (m && !out.some((p) => up(p.name) === up(m[1]!))) out.push({ name: m[1]!.trim(), value: m[2]!.trim(), shown: !hidden });
  }
  return out;
}

/* ── the design's sheets ── */

interface Module { key: string; /** Its name with its parents' before it, for its nets. */ path: string; sheets: Sheet[]; root: boolean }
interface Sheet { id: number; circuit: PrCircuit; module: Module; title: string; file: string; blocks: Map<PrBlock, Module> }

function sheetsOf(d: PrDesign, cdb: ProteusCdb | null, stem: string, warn: (w: string) => void): { sheets: Sheet[]; inner: { ref: string; sheet: Sheet }[] } {
  const taken = new Set<string>();
  const fileOf = (want: string): string => {
    const b = want.replace(/[\\/:*?"<>|;]/g, '_').replace(/\s+/g, ' ').trim() || 'Sheet';
    let f = `${b}.SchDoc`;
    for (let k = 2; taken.has(f.toLowerCase()); k++) f = `${b}_${k}.SchDoc`;
    taken.add(f.toLowerCase());
    return f;
  };
  const sheets: Sheet[] = [], inner: { ref: string; sheet: Sheet }[] = [];
  const add = (circuit: PrCircuit, module: Module, title: string, file: string, id: number): Sheet => { const s: Sheet = { id, circuit, module, title, file, blocks: new Map() }; module.sheets.push(s); return s; };
  if (cdb) {
    const circuits = new Map(d.circuits.map((c) => [c.id, c])), mods = new Map(cdb.modules.map((m) => [m.id, m]));
    const listed = cdb.sheets.filter((s) => circuits.has(s.circuit) && mods.has(s.module));
    const root = cdb.modules.find((m) => m.root), roots = listed.filter((s) => s.module === root?.id).sort((a, b) => a.order - b.order);
    const top: Module = { key: 'R', path: '', sheets: [], root: true };
    for (const s of roots) sheets.push(add(circuits.get(s.circuit)!, top, s.title, fileOf(roots.length === 1 ? stem : `${stem} ${s.title || roots.indexOf(s) + 1}`), s.id));
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i]!;
      for (const m of cdb.modules) {
        if (m.root || m.sheet !== s.id) continue;
        const mine = listed.filter((x) => x.module === m.id).sort((a, b) => a.order - b.order);
        if (!mine.length) continue;
        const block = s.circuit.objects.find((o): o is PrBlock => o.kind === 'block' && o.id === m.object);
        const name = m.name || block?.ref.text || `M${m.id}`, path = s.module.path ? `${s.module.path}_${name}` : name;
        const module: Module = { key: `M${m.id}`, path, sheets: [], root: false };
        for (const x of mine) {
          const file = fileOf(`${stem} ${path}${mine.length > 1 ? ` ${mine.indexOf(x) + 1}` : ''}`), sheet = add(circuits.get(x.circuit)!, module, x.title || name, file, x.id);
          if (block) sheets.push(sheet); else inner.push({ ref: s.circuit.objects.find((o): o is PrPart => o.kind === 'part' && o.id === m.object)?.ref.text ?? name, sheet });
        }
        if (block) s.blocks.set(block, module);
      }
    }
    return { sheets, inner };
  }
  // Version 7: a sub-circuit names its circuit; what none names is a root sheet
  const byName = new Map(d.circuits.map((c) => [up(c.name), c])), child = new Map<PrCircuit, Module>();
  const blocksOf = (c: PrCircuit) => c.objects.filter((o): o is PrBlock => o.kind === 'block');
  const named = new Set(d.circuits.flatMap((c) => blocksOf(c).map((b) => byName.get(up(b.name.text))).filter((x) => x && x !== c)));
  const usable = d.circuits.filter((c) => c.name !== '__DEFAULT__' && !named.has(c)), drawn = usable.filter((c) => c.objects.length), roots = drawn.length ? drawn : usable.slice(0, 1);
  const top: Module = { key: 'R', path: '', sheets: [], root: true };
  roots.forEach((c, i) => sheets.push(add(c, top, '', fileOf(roots.length === 1 ? stem : `${stem} ${i + 1}`), i + 1)));
  for (let i = 0; i < sheets.length; i++) {
    const s = sheets[i]!;
    for (const b of blocksOf(s.circuit)) {
      const c = byName.get(up(b.name.text)), name = b.ref.text || b.name.text;
      if (!c || c === s.circuit || roots.includes(c)) { warn(`Sub-circuit ${name}: its sheet is not in the file`); continue; }
      let m = child.get(c);
      if (!m) {
        m = { key: `C${c.id}`, path: s.module.path ? `${s.module.path}_${name}` : name, sheets: [], root: false };
        child.set(c, m);
        sheets.push(add(c, m, name, fileOf(`${stem} ${b.name.text || name}`), 1000 + c.id));
      }
      s.blocks.set(b, m);
    }
  }
  return { sheets, inner };
}

/* ── one design ── */

class Joined {
  private of = new Map<string, string>();
  find(a: string): string { let r = this.of.get(a); if (r === undefined) { this.of.set(a, a); return a; } while (r !== a) { const n: string = this.of.get(r) ?? r; this.of.set(a, n); a = r; r = n; } return a; }
  join(a: string, b: string): void { const x = this.find(a), y = this.find(b); if (x !== y) this.of.set(x, y); }
  same(a: string, b: string): boolean { return this.find(a) === this.find(b); }
}

/** A part of the library: a device (or several that make one part), a drawing for each of its units. */
interface LibPart { ref: string; units: ({ device: PrDevice; numbers: string[][] } | undefined)[]; footprints: Set<string>; description: string; prefix: string }
/** A part of unlike elements is a device for each: NAME:A, NAME:B. */
const ELEMENT = /:[A-Z]$/i;
const GROUND = /GND|GROUND|EARTH|VSS|CHASSIS/i, SUPPLY = /POWER|VCC|VDD|VEE|SUPPLY|PWR/i;

export function convertProteusSch(d: PrDesign, cdb: ProteusCdb | null, stem: string, info: { footprintLib?: string; fields?: Record<string, string>; /** More packages a part of this device may have, of the same pin numbers. */ packages?: (device: string) => string[] } = {}): ProteusSchResult {
  const warnings: string[] = [];
  const warnOnce = (w: string) => { if (!warnings.includes(w)) warnings.push(w); };
  const { sheets, inner } = sheetsOf(d, cdb, stem, warnOnce);
  if (!sheets.length) throw new Error('there is no sheet in it');
  const hier = sheets.some((s) => !s.module.root), main = sheets.filter((s) => s.module.root);
  /** Several root sheets and sub-circuits: a sheet above them, so that the root sheets' names join. */
  const wrapped = hier && main.length > 1;

  const styleOf = (s: PrStyle): PrStyle => {
    const g = s.name ? d.styles.get(up(s.name)) : undefined;
    if (!g) return s;
    const f = s.follows;
    return { ...s, line: f & 1 ? g.line : s.line, width: f & 2 ? g.width : s.width, colour: f & 4 ? g.colour : s.colour, fill: f & 8 ? g.fill : s.fill, ink: f & 16 ? g.ink : s.ink, paper: f & 32 ? g.paper : s.paper };
  };
  /** Where a symbol of a pin, a terminal or an instrument is joined to: its node's mark, else its own place. */
  const nodeOf = (symbol: string): Pt => {
    for (const it of d.symbols.get(symbol) ?? []) if (it.kind === 'symbol' && it.name === '$MKRNODE') return it.at;
    return { x: 0, y: 0 };
  };
  const hotOf = (o: Place, pin: PrPin): Pt => put(o, put(placeOf(pin), nodeOf(pin.symbol)));

  /* ── the parts: their units, numbers and packages ── */
  const numbers = new Map<string, [string, string][]>(cdb ? cdb.parts.map((p) => [`${p.sheet}|${p.object}`, p.pins]) : d.numbers);
  const split = (ref: string): { base: string; unit: number } => { const m = /^(.*):([A-Z]{1,2})$/i.exec(ref); return m ? { base: m[1]!, unit: [...m[2]!.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 } : { base: ref, unit: 0 }; };
  const packageOf = (p: PrPart): string => propsOf(p.props).find((x) => up(x.name) === 'PACKAGE')?.value ?? '';
  const packaged = (dev: PrDevice, pkg: string): Packaging | null => packagingOf(dev.props, pkg) ?? packagingOf(d.packagings.get(up(dev.name)) ?? d.packagings.get(up(dev.name).replace(ELEMENT, '')) ?? '', pkg);
  /** A unit's numbers for each of its device's pins (several where a pin is on several pads). */
  const numbersOf = (dev: PrDevice, unit: number, pkg: string, own: [string, string][] | undefined): string[][] => {
    const left = new Map<string, string[]>();
    for (const [n, v] of own ?? []) left.set(n, [...(left.get(n) ?? []), v]);
    const pk = packaged(dev, pkg), used = new Set<string>();
    return dev.pins.map((pin, i) => {
      const listed = pk?.pins.get(pin.name), v = left.get(pin.name)?.shift() || listed?.[Math.min(unit, listed.length - 1)] || pin.number;
      const list = (v ?? '').split('/').map((x) => x.trim()).filter(Boolean);
      if (list.length) { list.forEach((x) => used.add(x)); return list; }
      const plain = pin.name.replace(/\$/g, '') || String(i + 1);
      let name = plain;
      for (let k = 2; used.has(name); k++) name = `${plain}_${k}`;
      used.add(name);
      return [name];
    });
  };
  const everyPart = [...sheets, ...inner.map((x) => x.sheet)].flatMap((s) => s.circuit.objects.filter((o): o is PrPart => o.kind === 'part').map((part) => ({ s, part })));
  /** The units of a part drawn in several pieces, by its designator: a device may be another in each. */
  const pieces = new Map<string, Map<number, { device: PrDevice; numbers: string[][] }>>();
  const numbersFor = (s: Sheet, p: PrPart) => numbers.get(cdb ? `${s.id}|${p.id}` : p.ref.text);
  for (const { s, part } of everyPart) {
    const dev = d.devices.get(part.device);
    if (!dev || !part.ref.text) continue;
    const { base, unit } = split(part.ref.text), m = pieces.get(up(base)) ?? new Map<number, { device: PrDevice; numbers: string[][] }>();
    if (!m.has(unit)) m.set(unit, { device: dev, numbers: numbersOf(dev, unit, packageOf(part), numbersFor(s, part)) });
    pieces.set(up(base), m);
  }
  const lib = new Map<string, LibPart>(), libNames = new Set<string>();
  const libFor = (s: Sheet, p: PrPart, dev: PrDevice): { lp: LibPart; unit: number; numbers: string[][] } => {
    const { base, unit } = p.ref.text ? split(p.ref.text) : { base: '', unit: 0 }, pkg = packageOf(p);
    const mine = numbersOf(dev, unit, pkg, numbersFor(s, p)), placed = base ? pieces.get(up(base)) : undefined;
    const several = placed && new Set([...placed.values()].map((x) => x.device)).size > 1 && placed.size > 1;
    const n = Math.max(unit + 1, several ? Math.max(...placed.keys()) + 1 : packaged(dev, pkg)?.elements ?? 1);
    const units: LibPart['units'] = Array.from({ length: n }, (_, u) => (u === unit ? { device: dev, numbers: mine } : several ? placed.get(u) : { device: dev, numbers: numbersOf(dev, u, pkg, undefined) }));
    const key = units.map((u) => (u ? `${u.device.name}\u0001${u.numbers.map((l) => l.join('/')).join(',')}` : '')).join('\u0002');
    let lp = lib.get(key);
    if (!lp) {
      const want = (several ? [...new Set(units.map((u) => u?.device.name.replace(ELEMENT, '')).filter(Boolean))].join('+') : dev.name).replace(/^\$I/, '').trim() || 'Part';
      let ref = want;
      for (let k = 2; libNames.has(up(ref)); k++) ref = `${want}_${k}`;
      libNames.add(up(ref));
      const head = propsOf(dev.props.split(/^\{?\*PINOUT\b/im)[0]!);
      lp = { ref, units, footprints: new Set(), description: head.find((x) => up(x.name) === 'DESC')?.value ?? '', prefix: head.find((x) => up(x.name) === 'PREFIX')?.value || 'U' };
      lib.set(key, lp);
    }
    if (pkg) lp.footprints.add(pkg);
    for (const f of info.packages?.(dev.name) ?? []) lp.footprints.add(f);
    return { lp, unit, numbers: mine };
  };

  /* ── the connections, as the file has them ── */
  const net = new Joined();
  const node = (s: Sheet, k: string | number) => `${s.module.key}#${s.id}#${k}`;
  const nameKey = (scope: string, text: string) => `=${scope}|${up(text)}`;
  const powers = new Set<string>();
  const powerName = (t: PrTerminal): string => t.label.text.trim() || (GROUND.test(t.symbol) ? 'GND' : 'VCC/VDD');
  /** A hidden pin's net: Proteus's own VCC and GND, or its name, or what the part says of it. */
  const railOf = (p: PrPart, pin: PrPin): string | null => {
    const n = pin.name.replace(/\$|\{[^}]*\}/g, '').trim(), said = propsOf(p.props).find((x) => up(x.name) === up(n))?.value;
    if (pin.type !== 7 && !/^(VCC|VDD|VSS|GND|VEE)$/i.test(n)) return null;
    if (said && !/^[-+\d.]+[a-z]*$/i.test(said)) return said;
    return /^(VCC|VDD)$/i.test(n) ? 'VCC/VDD' : /^(GND|VSS)$/i.test(n) ? 'GND' : n || null;
  };
  const isHidden = (p: PrPart, pin: PrPin, i: number) => !pin.drawn && !p.wires[i];
  for (const s of sheets) for (const o of s.circuit.objects) if (o.kind === 'terminal' && o.type === 'power') powers.add(up(powerName(o)));
  for (const { s, part } of everyPart) if (sheets.includes(s)) d.devices.get(part.device)?.pins.forEach((pin, i) => { if (isHidden(part, pin, i)) { const r = railOf(part, pin); if (r) powers.add(up(r)); } });
  /** Whose a name is: the design's (a power terminal's, and the root sheets' of the same name), the root sheets', a sub-circuit's. */
  const scopeOf = (s: Sheet, text: string, power = false): string => (power || (s.module.root && powers.has(up(text))) ? 'G' : s.module.root ? 'R' : s.module.key);
  const isBus = (s: Sheet, w: number) => s.circuit.wires.get(w)?.bus ?? false;
  const portBlock = (s: Sheet, t: PrTerminal): PrBlock | undefined => {
    let best: PrBlock | undefined, least = Infinity;
    for (const b of s.circuit.objects) if (b.kind === 'block') {
      const x1 = Math.min(b.a.x, b.b.x), x2 = Math.max(b.a.x, b.b.x), y1 = Math.min(b.a.y, b.b.y), y2 = Math.max(b.a.y, b.b.y), q = Math.max(x1 - t.x, t.x - x2, 0) + Math.max(y1 - t.y, t.y - y2, 0);
      if (q < least) { least = q; best = b; }
    }
    return least < 254_000 ? best : undefined;
  };
  /** Names used: whose they are, as written first. */
  const names = new Map<string, { scope: string; text: string; module: Module }>();
  const useName = (s: Sheet, n: string, text: string, power = false): string => {
    const scope = scopeOf(s, text, power), k = nameKey(scope, text);
    if (!names.has(k)) names.set(k, { scope, text: text.trim(), module: s.module });
    net.join(n, k);
    return k;
  };
  interface Joint { o: PrObject; at: Pt; node: string; wired: boolean }
  const jointsOf = new Map<Sheet, Joint[]>();
  let touching = 0;
  for (const s of sheets) {
    const joints: Joint[] = [], add = (o: PrObject, at: Pt, k: string, w: number) => { const n = node(s, k); net.find(n); if (w) net.join(n, node(s, w)); joints.push({ o, at, node: n, wired: w !== 0 }); };
    for (const [w, wire] of s.circuit.wires) { net.find(node(s, w)); for (const l of wire.labels) if (l.text.trim() && !l.text.includes('=')) useName(s, node(s, w), l.text); }
    for (const o of s.circuit.objects) {
      if (o.kind === 'part') {
        const dev = d.devices.get(o.device), p = placeOf(o);
        dev?.pins.forEach((pin, i) => {
          if (isHidden(o, pin, i)) { const n = node(s, `${o.at}.${i}`), rail = railOf(o, pin); net.find(n); if (rail) useName(s, n, rail, true); return; }
          add(o, hotOf(p, pin), `${o.at}.${i}`, o.wires[i] ?? 0);
        });
      } else if (o.kind === 'terminal') {
        add(o, put(placeOf(o), nodeOf(o.symbol)), String(o.at), o.wires[0]!);
        const text = o.type === 'power' ? powerName(o) : o.label.text.trim();
        if (o.type === 'port') { const b = portBlock(s, o), m = b && s.blocks.get(b); if (m && text) { const k = nameKey(m.key, text); if (!names.has(k)) names.set(k, { scope: m.key, text, module: m }); net.join(node(s, o.at), k); } }
        else if (text) useName(s, node(s, o.at), text, o.type === 'power');
      } else if (o.kind === 'dot' || o.kind === 'instrument') {
        const wires = o.wires.filter((w) => w && !isBus(s, w));
        for (const w of wires) net.join(node(s, wires[0]!), node(s, w));
        if (wires.length) add(o, { x: o.x, y: o.y }, String(o.at), wires[0]!);
      }
    }
    // Pins and terminals that meet with no wire between them: one net here
    const at = new Map<string, Joint>();
    for (const j of joints) { const k = `${j.at.x},${j.at.y}`, was = at.get(k); if (!was) at.set(k, j); else { if (!net.same(was.node, j.node)) touching++; net.join(was.node, j.node); } }
    jointsOf.set(s, joints);
  }
  if (touching) warnOnce(`${count(touching, 'pin')} that touch${touching === 1 ? 'es' : ''} another, or a terminal, with no wire between: joined here (Proteus joins by wires and names)`);

  /* ── what each name is called: its own text, a sub-circuit's name in front where another net has it ── */
  const called = new Map<string, string>();
  {
    const byText = new Map<string, string[]>();
    for (const [k, n] of names) byText.set(up(n.text), [...(byText.get(up(n.text)) ?? []), k]);
    const spoken = new Set([...byText.keys()]);
    for (const list of byText.values()) {
      const order = (k: string) => { const s = names.get(k)!.scope; return s === 'G' ? 0 : s === 'R' ? 1 : 2 + names.get(k)!.module.path.split('_').length; };
      const first = [...list].sort((a, b) => order(a) - order(b))[0]!;
      const several = new Set(list.map((k) => net.find(k))).size > 1, keeps = order(first) < 2 ? first : undefined;
      for (const k of list) {
        const n = names.get(k)!;
        if (!several || (keeps && net.same(k, keeps))) { called.set(k, n.text); continue; }
        let t = `${n.module.path}_${n.text}`;
        for (let i = 2; spoken.has(up(t)); i++) t = `${n.module.path}_${n.text}_${i}`;
        spoken.add(up(t));
        called.set(k, t);
      }
    }
  }
  const text = (k: string): string => barred(called.get(k) ?? names.get(k)?.text ?? '');
  const keyOf = (s: Sheet, t: string, power = false): string => nameKey(scopeOf(s, t, power), t);

  /* ── what each terminal is drawn as, and where names need another object to join as they do in Proteus ── */
  type Shape = 'power' | 'port' | 'offsheet' | 'label';
  const shapes = new Map<PrTerminal, Shape>(), added = new Map<Sheet, { kind: 'label' | 'offsheet' | 'power' | 'port'; key: string; node: string }[]>();
  /** The names a block's port brings into a sub-circuit: they need a port inside. */
  const entries = new Set<string>();
  for (const s of sheets) for (const o of s.circuit.objects) if (o.kind === 'terminal' && o.type === 'port') { const b = portBlock(s, o), m = b && s.blocks.get(b); if (m) entries.add(nameKey(m.key, o.label.text)); }
  interface Use { s: Sheet; o?: PrTerminal; node: string; key: string }
  const uses = new Map<string, Use[]>();
  const use = (u: Use) => uses.set(u.key, [...(uses.get(u.key) ?? []), u]);
  for (const s of sheets) {
    for (const [w, wire] of s.circuit.wires) if (!wire.bus) for (const l of wire.labels) if (l.text.trim() && !l.text.includes('=')) use({ s, node: node(s, w), key: keyOf(s, l.text) });
    for (const o of s.circuit.objects) if (o.kind === 'terminal' && o.type !== 'port') { const t = o.type === 'power' ? powerName(o) : o.label.text.trim(); if (t) use({ s, o, node: node(s, o.at), key: keyOf(s, t, o.type === 'power') }); }
  }
  const join2 = new Joined();
  const need = (s: Sheet, kind: 'label' | 'offsheet' | 'power' | 'port', key: string, n: string) => {
    const list = added.get(s) ?? [];
    if (list.some((a) => a.kind === kind && a.key === key && net.same(a.node, n) && join2.same(physical(a.node), physical(n)))) return;
    list.push({ kind, key, node: n });
    added.set(s, list);
    tie(s, kind, key, n);
  };
  /** Pieces as drawn, before any name: wires, dots and what stands on them. */
  const drawn = new Joined();
  for (const s of sheets) {
    for (const o of s.circuit.objects) {
      if (o.kind === 'dot' || o.kind === 'instrument') { const l = o.wires.filter((w) => w && !isBus(s, w)); for (const w of l) drawn.join(node(s, o.at), node(s, w)); }
      else if (o.kind === 'terminal' && o.wires[0]) drawn.join(node(s, o.at), node(s, o.wires[0]!));
      else if (o.kind === 'part') o.wires.forEach((w, i) => { if (w) drawn.join(node(s, `${o.at}.${i}`), node(s, w)); });
    }
    const at = new Map<string, string>();
    for (const j of jointsOf.get(s)!) { const k = `${j.at.x},${j.at.y}`, was = at.get(k); if (was) drawn.join(was, j.node); else at.set(k, j.node); }
  }
  const physical = (n: string) => drawn.find(n);
  /** What an object of a kind joins, as the compiler joins them. */
  const tie = (s: Sheet, kind: Shape, key: string, n: string) => {
    const t = up(text(key));
    join2.join(physical(n), kind === 'power' ? `P:${t}` : kind === 'offsheet' ? `X:${s.module.key}:${t}` : kind === 'label' ? (hier ? `L:${s.id}:${t}` : `L:${t}`) : hier ? `O:${s.id}:${up(names.get(key)!.text)}` : `O:${t}`);
  };
  for (const [key, list] of uses) {
    const n = names.get(key)!, terminals = list.filter((u) => u.o), on = new Set(list.map((u) => u.s)), firsts = new Set<Sheet>();
    let port = false;
    for (const u of terminals) {
      const o = u.o!, first = !firsts.has(u.s);
      // Ground and supply symbols stay symbols; a sub-circuit's port and a name that goes from sheet to sheet get a port (or a connector) each, the name's other places a label
      if (n.scope === 'G' || GROUND.test(o.symbol) || (o.type === 'default' && SUPPLY.test(o.symbol))) { shapes.set(o, 'power'); continue; }
      const shape: Shape = entries.has(key) ? (port ? 'label' : 'port') : hier ? (on.size > 1 && first ? 'offsheet' : 'label') : (on.size > 1 && first) || list.length === 1 ? 'port' : 'label';
      port ||= shape === 'port';
      firsts.add(u.s);
      shapes.set(o, shape);
    }
    if (entries.has(key) && !port) { if (terminals.length) shapes.set(terminals[0]!.o!, 'port'); else need(list[0]!.s, 'port', key, list[0]!.node); }
    for (const u of list) tie(u.s, u.o ? shapes.get(u.o)! : 'label', key, u.node);
  }
  // The rail's hidden pins join a power port of its name
  for (const [key, list] of uses) {
    if (list.length < 2 && !powers.has(up(names.get(key)!.text))) continue;
    const n = names.get(key)!, groups = () => { const m = new Map<string, Use[]>(); for (const u of list) { const r = join2.find(physical(u.node)); m.set(r, [...(m.get(r) ?? []), u]); } return [...m.values()]; };
    if (n.scope === 'G') {
      // A power net: what has no power port of its name yet gets one
      for (const g of groups()) if (!g.some((u) => u.o && shapes.get(u.o) === 'power')) need(g[0]!.s, 'power', key, g[0]!.node);
      continue;
    }
    if (groups().length < 2) continue;
    // On one sheet (or in a design without sub-circuits) by labels; from root sheet to root sheet by connectors
    const labelled = (u: Use) => !u.o || shapes.get(u.o) === 'label';
    if (!hier) { for (const g of groups()) if (!g.some(labelled)) need(g[0]!.s, 'label', key, g[0]!.node); continue; }
    for (const s of new Set(list.map((u) => u.s))) {
      const here = new Map<string, Use>();
      for (const u of list) if (u.s === s && !here.has(join2.find(physical(u.node)))) here.set(join2.find(physical(u.node)), u);
      if (here.size > 1) for (const u of here.values()) if (!list.some((x) => labelled(x) && x.s === s && drawn.same(x.node, u.node))) need(s, 'label', key, u.node);
    }
    if (groups().length > 1) for (const s of new Set(list.map((u) => u.s))) if (!list.some((u) => u.s === s && u.o && shapes.get(u.o) === 'offsheet')) need(s, 'offsheet', key, list.find((u) => u.s === s)!.node);
    // (a sheet's connectors and its other objects of the name)
    if (groups().length > 1) for (const g of groups()) for (const s of new Set(g.map((u) => u.s))) need(s, 'label', key, g.find((u) => u.s === s)!.node);
  }

  /* a net that only its sheet entries would name, where they would name two nets alike or it has a name of its own: a label of that */
  if (hier) {
    const named = new Set<string>(), linked = new Map<string, { s: Sheet; node: string; text: string }[]>();
    for (const [key, list] of uses) for (const u of list) if (!u.o || ['label', 'power'].includes(shapes.get(u.o)!)) named.add(net.find(key));
    for (const l of added.values()) for (const a of l) if (a.kind !== 'port') named.add(net.find(a.key));
    for (const s of sheets) for (const o of s.circuit.objects) if (o.kind === 'terminal' && o.type === 'port' && o.label.text.trim()) { const n = net.find(node(s, o.at)); linked.set(n, [...(linked.get(n) ?? []), { s, node: node(s, o.at), text: up(o.label.text) }]); }
    const alone = [...linked].filter(([n]) => !named.has(n)), byEntry = new Map<string, number>();
    const entryName = (l: { text: string }[]) => l.map((x) => x.text).sort((x, y) => x.localeCompare(y, 'en', { numeric: true }))[0]!;
    for (const [, l] of alone) byEntry.set(entryName(l), (byEntry.get(entryName(l)) ?? 0) + 1);
    for (const [n, l] of alone) {
      const mine = [...names].filter(([k]) => net.find(k) === n).sort(([, x], [, y]) => (x.scope === 'R' ? 0 : 1) - (y.scope === 'R' ? 0 : 1) || x.module.path.length - y.module.path.length)[0];
      if (mine && (byEntry.get(entryName(l))! > 1 || up(called.get(mine[0])!) !== entryName(l))) need(l[0]!.s, 'label', mine[0], l[0]!.node);
    }
  }

  /* ── drawing ── */
  interface Ink { rr: Records; fonts: Fonts | null; P: (q: Pt) => Pt; values: (key: string) => string | undefined }
  const lineProps = (st: PrStyle): Props => ({ LINEWIDTH: st.width <= 10_000 ? 0 : st.width <= 55_000 ? 1 : st.width <= 110_000 ? 2 : 3, LINESTYLE: st.line === 1 || st.line === 2 ? st.line : st.line === 3 || st.line === 4 ? 2 : undefined, ...(st.line === 3 || st.line === 4 ? { LINESTYLEEXT: 3 } : {}) });
  const fillProps = (st: PrStyle): Props => { const solid = st.fill === 0; return { COLOR: (st.line === 5 ? st.ink : st.colour) & 0xffffff, AREACOLOR: (solid ? st.ink : 0xffffff) & 0xffffff, ISSOLID: solid, TRANSPARENT: solid ? undefined : true }; };
  const curve = (p: Pt[]): Pt[] => Array.from({ length: 12 }, (_, i) => { const t = (i + 1) / 12, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t; return { x: a * p[0]!.x + b * p[1]!.x + c * p[2]!.x + e * p[3]!.x, y: a * p[0]!.y + b * p[1]!.y + c * p[2]!.y + e * p[3]!.y }; });
  const TITLES: Record<string, string> = { DTITLE: '=Title', AUTHOR: '=Author', AUTH: '=Author', REV: '=Revision', DOC: '=DocumentNumber', DOCNO: '=DocumentNumber', DATE: '=CurrentDate', TIME: '=CurrentTime' };
  const drawItem = (ink: Ink, it: PrItem, p: Place, own: Props, depth = 0): void => {
    const { rr, P } = ink, at = (q: Pt) => P(put(p, q));
    if (it.kind === 'symbol') {
      if (it.name.startsWith('$MKR') || depth > 4) return;
      const inner2 = d.symbols.get(it.name);
      if (!inner2) return;
      const m = p.mirror, turn = p.turn + (m === 1 || m === 2 ? -it.turn : it.turn), q: Place = { at: put(p, it.at), turn, mirror: m ^ it.mirror };
      for (const x of inner2) drawItem(ink, x, q, own, depth + 1);
      return;
    }
    const st = styleOf(it.style);
    if (st.line === 5 && (it.kind === 'line' || it.kind === 'curve')) return;
    const line = { COLOR: st.colour & 0xffffff, ...lineProps(st) };
    if (it.kind === 'line') rr.add({ RECORD: SR.LINE, ...own, ...line }, { LOCATION: at(it.a), CORNER: at(it.b) });
    else if (it.kind === 'box') {
      const c = cornersOf(it).map(at), xs = c.map((q) => q.x), ys = c.map((q) => q.y);
      if (Math.abs((it.turn + p.turn) % 90) > 0.01) rr.points({ RECORD: SR.POLYGON, ...own, ...line, ...fillProps(st) }, c);
      else rr.add({ RECORD: SR.RECTANGLE, ...own, ...line, ...fillProps(st) }, { LOCATION: { x: Math.min(...xs), y: Math.min(...ys) }, CORNER: { x: Math.max(...xs), y: Math.max(...ys) } });
    } else if (it.kind === 'circle') rr.add({ RECORD: SR.ELLIPSE, ...own, ...line, ...fillProps(st), ...radius('RADIUS', U(it.r)), ...radius('SECONDARYRADIUS', U(it.r)) }, { LOCATION: at(it.at) });
    else if (it.kind === 'curve') rr.points({ RECORD: SR.BEZIER, ...own, ...line }, it.pts.map(at));
    else if (it.kind === 'path') {
      const pts: Pt[] = [];
      for (let i = 0; i < it.pts.length; i++) {
        if (it.pts[i]!.how === 2 && pts.length && i + 2 < it.pts.length) { pts.push(...curve([pts[pts.length - 1]!, it.pts[i]!, it.pts[i + 1]!, it.pts[i + 2]!])); i += 2; } else pts.push(it.pts[i]!);
      }
      if (pts.length < 2) return;
      const a = pts[0]!, z = pts[pts.length - 1]!, closed = pts.length > 3 && a.x === z.x && a.y === z.y;
      if (closed) rr.points({ RECORD: SR.POLYGON, ...own, ...line, ...fillProps(st) }, pts.slice(0, -1).map(at));
      else if (st.line !== 5) rr.points({ RECORD: SR.POLYLINE, ...own, ...line }, pts.map(at));
    } else {
      let t = it.text;
      if (/^@\w+$/.test(t.trim())) t = ink.values(up(t).slice(1)) ?? TITLES[up(t).slice(1)] ?? '';
      if (!t.trim()) return;
      const look = textLook(it, it.just, p), q = at(it.at), step = U(Math.abs(it.height)), lines = t.split(/\r?\n/);
      lines.forEach((l, i) => { if (l.trim()) rr.add({ RECORD: SR.LABEL, ...own, TEXT: barred(l), FONTID: ink.fonts?.id(capMm(it.height)) ?? 1, COLOR: st.colour & 0xffffff, ...look }, { LOCATION: look.ORIENTATION ? { x: q.x + i * step, y: q.y } : { x: q.x, y: q.y - i * step } }); });
    }
  };
  /** A device's pins: each at its body's end, pointing to where it is joined; a pin on several pads one for each, on top of each other. */
  const drawPins = (ink: Ink, dev: PrDevice, list: string[][], p: Place, own: Props, rail: (pin: PrPin, i: number) => string | null | undefined): void => {
    dev.pins.forEach((pin, i) => {
      const body = ink.P(put(p, pin)), hot = ink.P(hotOf(p, pin)), len = Math.hypot(hot.x - body.x, hot.y - body.y), r = rail(pin, i), hidden = r !== undefined;
      const sym = up(pin.symbol), dot = /INV|NEG/.test(sym), clock = /CLK/.test(sym), name = pinName(pin.name);
      const orient = len > 0.01 ? orientOf(body, hot) : quarter(pin.turn + p.turn + 180);
      list[i]!.forEach((num, k) => ink.rr.add({ RECORD: SR.PIN, ...own, ELECTRICAL: ELECTRICAL[pin.type] ?? 4, PINCONGLOMERATE: orient | (hidden ? 0x04 : 0) | (pin.nameShown && !k && !hidden ? 0x08 : 0) | (pin.numberShown && !k && !hidden ? 0x10 : 0),
        ...lengthKeys(len), NAME: name, DESIGNATOR: num, COLOR: COL.pin, ...(dot ? { SYMBOL_OUTEREDGE: 1 } : {}), ...(clock ? { SYMBOL_INNEREDGE: 3 } : {}), HIDDENNETNAME: r ? barred(r) : undefined }, { LOCATION: body }));
    });
  };

  const footprints = new Map<string, string>();
  let nParts = 0, nSim = 0, nGraphs = 0, nBus = 0, nRound = 0;
  const footprintRecords = (rr: Records, owner: number | undefined, list: string[], offset: number) => {
    if (!list.length) return;
    const o = owner === undefined ? {} : { OWNERINDEX: owner };
    const l = rr.add({ RECORD: SR.IMPLEMENTATION_LIST, ...o, OWNERPARTID: -1 });
    list.forEach((fp, i) => {
      const impl = rr.add({ RECORD: SR.IMPLEMENTATION, OWNERINDEX: l - offset, OWNERPARTID: -1, USECOMPONENTLIBRARY: true, DESCRIPTION: '', MODELNAME: fp, MODELTYPE: 'PCBLIB',
        DATAFILECOUNT: 1, MODELDATAFILEENTITY0: fp, MODELDATAFILEKIND0: 'PCBLib', MODELDATAFILE0: info.footprintLib ?? '', ISCURRENT: i === 0, UNIQUEID: uniqueId() });
      rr.add({ RECORD: SR.MAP_DEFINER_LIST, OWNERINDEX: impl - offset, OWNERPARTID: -1 });
      rr.add({ RECORD: SR.IMPL_PARAMS, OWNERINDEX: impl - offset, OWNERPARTID: -1 });
    });
  };

  const sheetBytes = (s: Sheet, page: number, joined: boolean): Uint8Array => {
    const c = s.circuit, rr = new Records(), fonts = new Fonts(), images: { name: string; bytes: Uint8Array }[] = [];
    rr.bags.push(PropertyBag.from({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: 0 }), PropertyBag.from({ RECORD: SR.SHEET }));
    // The sheet as large as Proteus's, its middle the origin there; larger where something is drawn outside it
    let hw = Math.max(1, U(c.w) / 2), hh = Math.max(1, U(c.h) / 2);
    const see = (q: Pt) => { hw = Math.max(hw, Math.abs(U(q.x)) + 10); hh = Math.max(hh, Math.abs(U(q.y)) + 10); };
    for (const o of c.objects) { if (o.kind === 'block') { see(o.a); see(o.b); } else see(o); }
    for (const w of c.wires.values()) w.pts.forEach(see);
    // (a note's words, to where they end about: Proteus lets them run over the edge)
    for (const o of c.objects) if (o.kind === 'note' && !quarter(o.look.turn)) { const l = o.text.split(/\r?\n/), long = Math.max(...l.map((x) => x.length)) * o.look.height * 0.5; see({ x: o.look.just & 1 ? o.x - long : o.look.just & 2 ? o.x + long / 2 : o.x + long, y: o.y - l.length * o.look.height }); }
    // The border's margin is outside Proteus's sheet
    hw = Math.ceil(hw / 10) * 10 + 20; hh = Math.ceil(hh / 10) * 10 + 20;
    const P = (q: Pt): Pt => ({ x: Math.round((U(q.x) + hw) * 1000) / 1000, y: Math.round((U(q.y) + hh) * 1000) / 1000 });
    const values = (k: string): string | undefined => ({ STITLE: s.title, SNAME: s.title, PAGE: `${page}/${sheets.length}`, PAGENUM: String(page), PAGECOUNT: String(sheets.length), FILENAME: s.file, PATHNAME: '', DTITLE: info.fields?.Title ? undefined : '', AUTHOR: info.fields?.Author ? undefined : '', AUTH: info.fields?.Author ? undefined : '', REV: info.fields?.Revision ? undefined : '', DOC: info.fields?.DocumentNumber ? undefined : '', DOCNO: info.fields?.DocumentNumber ? undefined : '' } as Record<string, string | undefined>)[k];
    const ink: Ink = { rr, fonts, P, values };
    const top = (props: Props, coords?: Record<string, Pt>) => rr.add({ ...props, OWNERPARTID: -1 }, coords);
    const textAt = (t: PrText): Props => ({ FONTID: fonts.id(capMm(t.height)), COLOR: t.colour & 0xffffff, ...textLook(t, t.just) });
    let border = false, titled = false;

    /* drawings and pictures first: they are under the rest */
    for (const o of c.objects) {
      if (o.kind === 'drawing') {
        if (o.item.kind === 'symbol') { if (/BORDER|FRAME/i.test(o.item.name)) border = true; if (/HEADER|TITLE|BORDER/i.test(o.item.name)) titled = true; }
        drawItem(ink, o.item, placeOf(o), { OWNERPARTID: -1 });
      } else if (o.kind === 'picture') {
        const name = `Picture${images.length + 1}.bmp`, a = P(o), b = P({ x: o.x + o.w, y: o.y + o.h });
        const bmp = bitmap(o.dib);
        if (!bmp) { warnOnce('Pictures of a kind not known left out'); continue; }
        images.push({ name, bytes: bmp });
        top({ RECORD: SR.IMAGE, FILENAME: name, EMBEDIMAGE: true, KEEPASPECT: true, ISSOLID: false, LINEWIDTH: 1, COLOR: COL.graphic }, { LOCATION: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, CORNER: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } });
      } else if (o.kind === 'note') {
        const at = P(o), look = textAt(o.look), step = U(o.look.height);
        o.text.split(/\r?\n/).forEach((l, i) => { if (l.trim()) top({ RECORD: SR.LABEL, TEXT: l, ...look }, { LOCATION: look.ORIENTATION ? { x: at.x + i * step, y: at.y } : { x: at.x, y: at.y - i * step } }); });
      }
    }

    /* parts */
    for (const o of c.objects) {
      if (o.kind !== 'part') continue;
      const dev = d.devices.get(o.device);
      if (!dev) { warnOnce('Parts whose device is not in the file left out'); continue; }
      nParts++;
      const { lp, unit, numbers: mine } = libFor(s, o, dev), { base } = split(o.ref.text), pl = placeOf(o), ad = adTurn(o), props = propsOf(o.props), pkg = packageOf(o);
      if (pkg && base && !o.noPcb) footprints.set(base, pkg);
      const ci = top({ RECORD: SR.COMPONENT, LIBREFERENCE: lp.ref, PARTCOUNT: lp.units.length + 1, DISPLAYMODECOUNT: 1, CURRENTPARTID: unit + 1, ORIENTATION: ad.orient, ISMIRRORED: ad.mirrored || undefined, AREACOLOR: COL.fill, COLOR: COL.body,
        DESIGNITEMID: lp.ref, SOURCELIBRARYNAME: `${stem}.SchLib`, COMPONENTDESCRIPTION: lp.description || undefined, UNIQUEID: uniqueIdFor(`proteus:${stem}:${base || `${s.id}.${o.id}.${o.at}`}`), ...(o.noPcb ? { COMPONENTKIND: 2 } : {}) }, { LOCATION: P(o) });
      lp.units.forEach((u, k) => {
        if (!u) return;
        const own: Props = { OWNERINDEX: ci - 1, OWNERPARTID: k + 1 };
        for (const it of u.device.items) drawItem(ink, it, pl, own);
        // (a unit's own wires say which of its pins are hidden; the others', what the device says)
        drawPins(ink, u.device, k === unit ? mine : u.numbers, pl, own, (pin, i) => (k === unit ? isHidden(o, pin, i) : !pin.drawn) ? railOf(o, pin) : undefined);
      });
      const field = (rec: number, name: string, value: string, t: PrText, shown: boolean, line = 0) => {
        const look = textAt(t), at = P(t), step = line * U(t.height);
        rr.add({ RECORD: rec, OWNERINDEX: ci - 1, OWNERPARTID: -1, NAME: name, TEXT: value, ...look, ISHIDDEN: shown ? undefined : true }, { LOCATION: look.ORIENTATION ? { x: at.x + step, y: at.y } : { x: at.x, y: at.y - step } });
      };
      field(SR.DESIGNATOR, 'Designator', base || `${lp.prefix}?`, o.ref, o.ref.shown && !!base);
      field(SR.PARAMETER, 'Comment', o.value.text || lp.ref, o.value, o.value.shown && !!o.value.text);
      let line = 0;
      for (const q of props) { if (/^(Comment|Designator)$/i.test(q.name)) continue; const shown = q.shown && o.visible.shown && !!q.value; field(SR.PARAMETER, q.name, q.value, o.visible, shown, shown ? line++ : 0); }
      footprintRecords(rr, ci - 1, pkg ? [pkg] : [], 1);
    }

    /* wires, buses, junctions, labels */
    const asDrawn = new Map<number, Pt[]>();
    const ends = joined ? jointsOf.get(s)!.map((j) => ({ at: P(j.at), net: net.find(j.node) })) : [];
    for (const [id, w] of c.wires) {
      const pts = w.bus ? plain(w.pts.map(P)) : round(plain(w.pts.map(P)), joined ? net.find(node(s, id)) : '', ends, () => { nRound++; });
      if (pts.length > 1) rr.points(w.bus ? { RECORD: SR.BUS, OWNERPARTID: -1, LINEWIDTH: 2, COLOR: COL.bus } : { RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, pts);
      asDrawn.set(id, pts);
      if (w.bus) nBus++;
      for (const l of w.labels) {
        if (!l.text.trim()) continue;
        if (l.text.includes('=')) { warnOnce('Net properties on wires (CLASS=… and others) are kept as notes beside them'); top({ RECORD: SR.LABEL, TEXT: l.text, ...textAt(l) }, { LOCATION: P(l) }); continue; }
        top({ RECORD: SR.NET_LABEL, TEXT: joined ? text(keyOf(s, l.text)) : barred(l.text.trim()), ...textAt(l), COLOR: COL.wire, UNIQUEID: uniqueId() }, { LOCATION: nearest(P(l), pts) });
      }
    }
    for (const o of c.objects) if (o.kind === 'dot' && o.wires.filter((w) => w && !isBus(s, w)).length > 2) top({ RECORD: SR.JUNCTION, COLOR: COL.wire }, { LOCATION: P(o) });

    /* terminals: ports, power ports, connectors; pointing where their drawing lies */
    const busy = (q: Pt) => (jointsOf.get(s) ?? []).some((j) => { const a = P(j.at); return Math.abs(a.x - q.x) < 0.5 && Math.abs(a.y - q.y) < 0.5; }) || [...c.wires.values()].some((w) => { const l = w.pts.map(P); return l.some((b, i) => i > 0 && onLine(q, l[i - 1]!, b)); });
    const port = (name: string, at: Pt, orient: number, io: number, font: number) => {
      // A port joins at both of its ends, a terminal at one: its far end clear of what else is there
      const w0 = Math.max(30, Math.ceil((name.replace(/\\/g, '').length * 6 + 14) / 10) * 10), far = (w: number): Pt => ({ x: at.x + COS[orient]! * w, y: at.y + SIN[orient]! * w });
      const w = [w0, w0 + 10, w0 + 20, w0 - 10, w0 + 30, w0 + 40, w0 - 20].find((x) => x >= 20 && !busy(far(x))) ?? w0;
      top({ RECORD: SR.PORT, NAME: name, STYLE: orient % 2 ? 7 : 3, IOTYPE: io, WIDTH: w, HEIGHT: 10, ALIGNMENT: 0, COLOR: COL.port, AREACOLOR: COL.portFill, TEXTCOLOR: COL.port, FONTID: font, UNIQUEID: uniqueId() }, { LOCATION: orient === 2 || orient === 3 ? far(w) : at });
    };
    const power = (name: string, at: Pt, orient: number, symbol: string, shown: boolean, off = false) => {
      const g = `${symbol} ${name}`, style = /EARTH|CHASSIS/i.test(g) ? 6 : GROUND.test(g) ? 4 : /ROUND|CIRC/i.test(symbol) ? 0 : 1;
      top({ RECORD: SR.POWER_PORT, ...(off ? { ISCROSSSHEETCONNECTOR: true } : { STYLE: style }), ORIENTATION: orient, TEXT: name, SHOWNETNAME: shown, COLOR: COL.power, FONTID: 1, UNIQUEID: uniqueId() }, { LOCATION: at });
    };
    /** Where a symbol's drawing lies from its node. */
    const lies = (symbol: string, p: Place, at: Pt): number => {
      const items = d.symbols.get(symbol) ?? [], pts = items.flatMap((it): Pt[] => (it.kind === 'line' ? [it.a, it.b] : it.kind === 'box' ? cornersOf(it) : it.kind === 'circle' ? [it.at] : it.kind === 'curve' || it.kind === 'path' ? it.pts : []));
      if (!pts.length) return 0;
      const m = P(put(p, { x: pts.reduce((n, q) => n + q.x, 0) / pts.length, y: pts.reduce((n, q) => n + q.y, 0) / pts.length }));
      return Math.hypot(m.x - at.x, m.y - at.y) > 0.5 ? orientOf(at, m) : quarter(p.turn + (p.mirror & 1 ? 180 : 0));
    };
    for (const o of c.objects) {
      if (o.kind !== 'terminal' || o.type === 'port') continue;
      const raw = o.type === 'power' ? powerName(o) : o.label.text.trim(), at = P(put(placeOf(o), nodeOf(o.symbol))), dir = lies(o.symbol, placeOf(o), at);
      if (!raw) { warnOnce('Terminals with no name left out'); continue; }
      const key = keyOf(s, raw, o.type === 'power'), shape = shapes.get(o) ?? (o.type === 'power' ? 'power' : 'port'), name = joined ? text(key) : barred(raw);
      if (shape === 'label') { top({ RECORD: SR.NET_LABEL, TEXT: name, FONTID: fonts.id(capMm(o.label.height)), COLOR: COL.wire, ORIENTATION: dir % 2, JUSTIFICATION: dir > 1 ? 2 : 0, UNIQUEID: uniqueId() }, { LOCATION: at }); continue; }
      if (shape === 'port') port(joined && entries.has(key) ? barred(names.get(key)!.text) : name, at, dir, o.type === 'input' ? 2 : o.type === 'output' ? 1 : o.type === 'bidir' ? 3 : 0, fonts.id(capMm(o.label.height)));
      else power(name, at, dir, o.symbol, !(o.type === 'power' && !o.label.text.trim() && GROUND.test(o.symbol)), shape === 'offsheet');
    }
    /* what the names needed besides */
    /** A place on a piece's wires that no other net touches: on its longest stretch, as near its middle as can be. */
    const place = (n: string): { at: Pt; flat: boolean } | undefined => {
      const own = net.find(n), others = ends.filter((e) => e.net !== own), stretches: [Pt, Pt][] = [];
      for (const [id, l] of asDrawn) if (!isBus(s, id) && drawn.same(node(s, id), n)) for (let i = 1; i < l.length; i++) stretches.push([l[i - 1]!, l[i]!]);
      const long = ([p, q]: [Pt, Pt]) => Math.hypot(q.x - p.x, q.y - p.y);
      for (const [p, q] of stretches.sort((x, y) => long(y) - long(x))) for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
        const flat = p.y === q.y, on = nearest({ x: Math.round((p.x + (q.x - p.x) * t) / 5) * 5, y: Math.round((p.y + (q.y - p.y) * t) / 5) * 5 }, [p, q]);
        if (others.some((e) => Math.hypot(e.at.x - on.x, e.at.y - on.y) < 1) || [...asDrawn].some(([id, l]) => net.find(node(s, id)) !== own && l.some((b, i) => i > 0 && onLine(on, l[i - 1]!, b)))) continue;
        return { at: on, flat };
      }
      const j = (jointsOf.get(s) ?? []).find((x) => drawn.same(x.node, n));
      return j && { at: P(j.at), flat: true };
    };
    for (const a of joined ? added.get(s) ?? [] : []) {
      const found = place(a.node);
      if (!found) continue;
      const { at: on, flat } = found;
      if (a.kind === 'label') top({ RECORD: SR.NET_LABEL, TEXT: text(a.key), FONTID: 1, COLOR: COL.wire, ORIENTATION: flat ? 0 : 1, UNIQUEID: uniqueId() }, { LOCATION: on });
      else if (a.kind === 'port') port(barred(names.get(a.key)!.text), on, flat ? 1 : 0, 0, 1);
      else power(text(a.key), on, flat ? 1 : 0, '', true, a.kind === 'offsheet');
      warnOnce('Names Proteus joins across a sheet’s objects of different kinds: labels and connectors added where they are needed');
    }

    /* sub-circuits: sheet symbols, their ports as entries */
    for (const o of c.objects) {
      if (o.kind !== 'block') continue;
      const a = P(o.a), b = P(o.b), xa = Math.min(a.x, b.x), xb = Math.max(a.x, b.x), ya = Math.min(a.y, b.y), yb = Math.max(a.y, b.y), m = s.blocks.get(o);
      const si = top({ RECORD: SR.SHEET_SYMBOL, XSIZE: Math.max(10, Math.round(xb - xa)), YSIZE: Math.max(10, Math.round(yb - ya)), LINEWIDTH: 1, COLOR: COL.sheet, AREACOLOR: COL.sheetFill, ISSOLID: true, UNIQUEID: uniqueIdFor(`proteus:${stem}:block:${s.id}:${o.id}`) }, { LOCATION: { x: xa, y: yb } });
      const files = m?.sheets.map((x) => x.file).join(';') ?? '';
      top({ RECORD: SR.SHEET_NAME, OWNERINDEX: si - 1, TEXT: o.ref.text || o.name.text, ...textAt(o.ref) }, { LOCATION: P(o.ref) });
      top({ RECORD: SR.FILE_NAME, OWNERINDEX: si - 1, TEXT: files, ...textAt(o.name), ISHIDDEN: undefined }, { LOCATION: P(o.name) });
      for (const t of c.objects) {
        if (t.kind !== 'terminal' || t.type !== 'port' || portBlock(s, t) !== o || !t.label.text.trim()) continue;
        const q = P(t), dl = Math.abs(q.x - xa), dr = Math.abs(q.x - xb), dt = Math.abs(q.y - yb), db = Math.abs(q.y - ya), least = Math.min(dl, dr, dt, db), side = least === dl ? 0 : least === dr ? 1 : least === dt ? 2 : 3;
        const dist = Math.max(0, side < 2 ? yb - q.y : q.x - xa), whole = Math.floor(dist / 10 + 1e-9), frac = Math.round((dist / 10 - whole) * 1_000_000);
        const io = /INPUT/i.test(t.symbol) ? 2 : /OUTPUT/i.test(t.symbol) ? 1 : /BIDIR/i.test(t.symbol) ? 3 : 0, hot = P(put(placeOf(t), nodeOf(t.symbol)));
        top({ RECORD: SR.SHEET_ENTRY, OWNERINDEX: si - 1, SIDE: side, DISTANCEFROMTOP: whole, DISTANCEFROMTOP_FRAC1: frac || undefined, NAME: barred(t.label.text.trim()), IOTYPE: io, STYLE: side < 2 ? 3 : 7, COLOR: COL.port, AREACOLOR: COL.portFill, TEXTCOLOR: COL.port, TEXTFONTID: 1, UNIQUEID: uniqueId() });
        // Proteus's port stands out from the box; an entry's wire meets the box itself
        const edge = side === 0 ? { x: xa, y: q.y } : side === 1 ? { x: xb, y: q.y } : { x: q.x, y: side === 2 ? yb : ya };
        if (Math.hypot(hot.x - edge.x, hot.y - edge.y) > 0.5) rr.points({ RECORD: SR.WIRE, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: COL.wire, UNIQUEID: uniqueId() }, [hot, edge]);
      }
    }

    /* the simulator's probes and generators: as drawn, with their names */
    for (const o of c.objects) {
      if (o.kind !== 'instrument') continue;
      nSim++;
      for (const it of d.symbols.get(o.symbol) ?? []) drawItem(ink, it, placeOf(o), { OWNERPARTID: -1 });
      if (o.label.text) top({ RECORD: SR.LABEL, TEXT: o.label.text, ...textAt(o.label) }, { LOCATION: P(o.label) });
    }
    nGraphs += c.graphs;

    for (const [name, value] of Object.entries({ ...info.fields, ...(s.title ? { SheetTitle: s.title } : {}) })) if (value) rr.add({ RECORD: SR.PARAMETER, OWNERINDEX: 0, OWNERPARTID: -1, NAME: name, TEXT: value, ISHIDDEN: true });
    rr.bags[1] = PropertyBag.from({ RECORD: SR.SHEET, ...fonts.keys(), USEMBCS: true, ISBOC: true, SHEETSTYLE: 0, USECUSTOMSHEET: true, CUSTOMX: 2 * hw, CUSTOMY: 2 * hh, CUSTOMXZONES: Math.max(4, Math.round(hw / 125)), CUSTOMYZONES: Math.max(4, Math.round(hh / 125)), CUSTOMMARGINWIDTH: 20,
      BORDERON: !border, TITLEBLOCKON: false, AREACOLOR: toBgr(0xffffff), SNAPGRIDON: true, SNAPGRIDSIZE: 5, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, HOTSPOTGRIDON: true, HOTSPOTGRIDSIZE: 2, SYSTEMFONT: 1, DOCUMENTBORDERSTYLE: 0, ...(titled ? {} : {}) } as Record<string, string | number | boolean>);
    return fileBytes(rr, images);
  };

  const out = sheets.map((s, i) => ({ name: s.file, bytes: sheetBytes(s, i + 1, true) }));
  const innerDocs = inner.map(({ ref, sheet }) => { const { base } = split(ref); const name = `${stem} inside ${base || 'a part'}${inner.filter((x) => x.ref === ref).length > 1 ? ` ${inner.filter((x) => x.ref === ref).findIndex((x) => x.sheet === sheet) + 1}` : ''}.SchDoc`.replace(/[\\/:*?"<>|]/g, '_'); return { name, bytes: sheetBytes(sheet, 1, false) }; });
  const partsInside = inner.reduce((n, x) => n + x.sheet.circuit.objects.filter((o) => o.kind === 'part').length, 0);
  nParts -= partsInside;
  if (inner.length) warnOnce(`${count(inner.length, 'part')} ${inner.length === 1 ? 'has' : 'have'} a circuit inside (a model for the simulator): saved as ${inner.length === 1 ? 'a sheet' : 'sheets'} of ${inner.length === 1 ? 'its' : 'their'} own, not in the project`);
  if (nSim) warnOnce(`${count(nSim, 'probe or generator', 'probes and generators')} of Proteus's simulator: drawn as ${nSim === 1 ? 'it is' : 'they are'}, with no part in the circuit`);
  if (nRound) warnOnce(`${count(nRound, 'place')} where a wire runs over a pin or a wire's end that Proteus does not join to it: led round it, as here they would be one net`);
  if (nGraphs) warnOnce(`${count(nGraphs, 'graph')} of Proteus's simulator left out`);
  if (nBus && [...sheets].every((s) => ![...s.circuit.wires.values()].some((w) => w.bus && w.labels.some((l) => l.text.trim())))) warnOnce('Buses with no name: drawn as they are; their wires are joined by their own names');

  // The sheet over several root sheets: one symbol that lists them, so that their names join and their sub-circuits stay their own
  if (wrapped) {
    const rr = new Records();
    rr.bags.push(PropertyBag.from({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: 0 }), PropertyBag.from({ RECORD: SR.SHEET, FONTIDCOUNT: 1, SIZE1: 10, FONTNAME1: 'Arial', USEMBCS: true, ISBOC: true, SHEETSTYLE: 0, USECUSTOMSHEET: true, CUSTOMX: 1100, CUSTOMY: 850,
      CUSTOMXZONES: 4, CUSTOMYZONES: 4, CUSTOMMARGINWIDTH: 20, BORDERON: true, TITLEBLOCKON: true, AREACOLOR: toBgr(0xffffff), SNAPGRIDON: true, SNAPGRIDSIZE: 10, VISIBLEGRIDON: true, VISIBLEGRIDSIZE: 10, SYSTEMFONT: 1 } as Record<string, string | number | boolean>));
    const si = rr.add({ RECORD: SR.SHEET_SYMBOL, OWNERPARTID: -1, XSIZE: 200, YSIZE: 100, LINEWIDTH: 1, COLOR: COL.sheet, AREACOLOR: COL.sheetFill, ISSOLID: true, UNIQUEID: uniqueIdFor(`proteus:${stem}:root`) }, { LOCATION: { x: 200, y: 600 } });
    rr.add({ RECORD: SR.SHEET_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: stem, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 200, y: 602 } });
    rr.add({ RECORD: SR.FILE_NAME, OWNERINDEX: si - 1, OWNERPARTID: -1, TEXT: main.map((s) => s.file).join(';'), FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 200, y: 492 } });
    let name = `${stem}.SchDoc`;
    for (let k = 2; out.some((x) => x.name.toLowerCase() === name.toLowerCase()); k++) name = `${stem} top${k > 2 ? k : ''}.SchDoc`;
    out.unshift({ name, bytes: fileBytes(rr, []) });
    warnOnce('Several root sheets with sub-circuits: a sheet above them lists them, so that their names join');
  }

  /* ── the library ── */
  const symbols = [...lib.values()].map((lp) => {
    const rr = new Records(), ink: Ink = { rr, fonts: null, P: (q) => ({ x: U(q.x), y: U(q.y) }), values: () => '' };
    rr.add({ RECORD: SR.COMPONENT, LIBREFERENCE: lp.ref, COMPONENTDESCRIPTION: lp.description || undefined, PARTCOUNT: lp.units.length + 1, DISPLAYMODECOUNT: 1, OWNERPARTID: -1, CURRENTPARTID: 1, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: COL.fill, COLOR: COL.body, DESIGNITEMID: lp.ref, UNIQUEID: uniqueId() });
    lp.units.forEach((u, k) => {
      if (!u) return;
      for (const it of u.device.items) drawItem(ink, it, HERE, { OWNERPARTID: k + 1 });
      const none = { props: '' } as PrPart;
      drawPins(ink, u.device, u.numbers, HERE, { OWNERPARTID: k + 1 }, (pin) => (pin.drawn ? undefined : railOf(none, pin)));
    });
    rr.add({ RECORD: SR.DESIGNATOR, OWNERPARTID: -1, NAME: 'Designator', TEXT: `${lp.prefix}?`, FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: 10 } });
    rr.add({ RECORD: SR.PARAMETER, OWNERPARTID: -1, NAME: 'Comment', TEXT: '*', FONTID: 1, COLOR: COL.text }, { LOCATION: { x: 0, y: -10 } });
    footprintRecords(rr, undefined, [...lp.footprints], 0);
    return { libRef: lp.ref, description: lp.description, parts: lp.units.length, bags: rr.bags };
  });

  /* ── the nets, to check the sheets by ── */
  const nets = new Map<string, Set<string>>();
  for (const s of sheets) for (const o of s.circuit.objects) {
    const dev = o.kind === 'part' ? d.devices.get(o.device) : undefined;
    if (o.kind !== 'part' || !dev || !o.ref.text) continue;
    const { numbers: mine } = libFor(s, o, dev), { base } = split(o.ref.text);
    dev.pins.forEach((_, i) => { const n = net.find(node(s, `${o.at}.${i}`)), set = nets.get(n) ?? new Set<string>(); for (const x of mine[i]!) set.add(`${base}-${x}`); nets.set(n, set); });
  }
  const real = [...nets.values()].filter((x) => x.size > 1);
  return { sheets: out, inner: innerDocs, library: writeSchLib(symbols), warnings, scope: hier ? 2 : 3, footprints, expected: real, stats: { sheets: out.length, parts: nParts, nets: real.length, symbols: symbols.length } };
}

/** Proteus's pin types → the desktop software's (input, I/O, output, open collector, passive, hi-Z, open emitter, power). */
const ELECTRICAL = [4, 0, 2, 1, 5, 4, 4, 7];

function fileBytes(rr: Records, images: { name: string; bytes: Uint8Array }[]): Uint8Array {
  rr.bags[0]!.setRaw('WEIGHT', String(rr.bags.length - 1));
  const root = newEntry('Root Entry', 'root');
  cfbPut(root, 'FileHeader', joinSchRecords(rr.bags.map((bag) => ({ kind: 0, data: bag.toBytes(), bag }))));
  cfbPut(root, 'Storage', storageStream(images));
  return writeCfb(root);
}

/** A device-independent bitmap with a file's header before it. */
function bitmap(dib: Uint8Array): Uint8Array | null {
  if (dib.length < 40) return null;
  const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength), head = v.getUint32(0, true), bits = v.getUint16(14, true), used = v.getUint32(32, true);
  if (head < 40 || head > 200 || ![1, 4, 8, 16, 24, 32].includes(bits)) return null;
  const palette = bits <= 8 ? (used || 1 << bits) * 4 : v.getUint32(16, true) === 3 && head === 40 ? 12 : 0, out = new Uint8Array(14 + dib.length), w = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  w.setUint32(2, out.length, true);
  w.setUint32(10, 14 + head + palette, true);
  out.set(dib, 14);
  return out;
}

/** A wire's points without repeats. */
const plain = (l: Pt[]): Pt[] => l.filter((q, i) => !i || q.x !== l[i - 1]!.x || q.y !== l[i - 1]!.y);
/** A wire led round what lies on it and is of another net. */
function round(pts: Pt[], own: string, ends: { at: Pt; net: string }[], each: () => void): Pt[] {
  const out: Pt[] = pts.slice(0, 1);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, flat = a.y === b.y, long = flat ? b.x - a.x : b.y - a.y, dir = Math.sign(long);
    const met = !flat && a.x !== b.x ? [] : [...new Set(ends.filter((e) => e.net !== own && (flat ? e.at.y === a.y : e.at.x === a.x)).map((e) => ((flat ? e.at.x - a.x : e.at.y - a.y) * dir)))].filter((t) => t > 0 && t < Math.abs(long)).sort((x, y) => x - y);
    met.forEach((t, k) => {
      // Half a grid to each side, less where something else is near
      const r = Math.min(5, t / 2, (Math.abs(long) - t) / 2, k ? (t - met[k - 1]!) / 3 : 5, k + 1 < met.length ? (met[k + 1]! - t) / 3 : 5);
      const at = (along: number, side: number): Pt => (flat ? { x: a.x + dir * along, y: a.y + side } : { x: a.x + side, y: a.y + dir * along });
      const clear = (side: number) => !ends.some((e) => e.net !== own && [at(t - r, side), at(t, side), at(t + r, side)].some((q) => Math.hypot(q.x - e.at.x, q.y - e.at.y) < 0.5));
      const side = clear(r) ? r : -r;
      out.push(at(t - r, 0), at(t - r, side), at(t + r, side), at(t + r, 0));
      each();
    });
    out.push(b);
  }
  return out;
}
const onLine = (q: Pt, a: Pt, b: Pt): boolean => { const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2 : 0; return t >= -1e-6 && t <= 1 + 1e-6 && Math.hypot(a.x + t * dx - q.x, a.y + t * dy - q.y) < 0.05; };
/** The nearest point on a wire. */
function nearest(q: Pt, pts: Pt[]): Pt {
  let best = q, least = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
    const c = { x: Math.round((a.x + t * dx) * 1000) / 1000, y: Math.round((a.y + t * dy) * 1000) / 1000 }, dd = Math.hypot(c.x - q.x, c.y - q.y);
    if (dd < least) { least = dd; best = c; }
  }
  return best;
}
