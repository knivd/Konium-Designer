/**
 * Proteus libraries: device libraries (USERDVC.LIB and those makers and others give out) as schematic
 * libraries, package libraries (USERPKG.LIB) as footprint libraries. Labcenter publishes no description
 * of them; they were worked out from files (docs/FORMATS.md): a table of names and places, and in each
 * place a device or a package as a design has it.
 */
import { packageOf, type PrBoard, type PrPackage, type PrPadStyle } from './lyt';
import { convertProteusPcb } from './pcb';
import { Bytes, ProteusError, deviceOf, pageOf, type PrDesign, type PrDevice, type PrItem, type PrPart, type PrText } from './read';
import { convertProteusSch, packagingOf } from './sch';
import type { FootprintDef } from '../altium/pcblib';

const HEAD = /^(DEVICE|PACKAGE|SYMBOL) LIBRARY\x1a/;
export const isProteusLib = (head: string): boolean => HEAD.test(head);
export interface ProteusLib { kind: 'device' | 'package' | 'symbol'; devices: PrDevice[]; packagings: Map<string, string>; packages: PrPackage[]; /** Entries that could not be read, by name. */ bad: { name: string; why: string }[] }

/** The first entry's place in the file and an entry's length: a name of 64 bytes, its place, when it was made, two numbers more. */
const TABLE = 0x20, ENTRY = 80;

export function readProteusLib(bytes: Uint8Array, encoding?: string): ProteusLib {
  const b = new Bytes(bytes, 0, pageOf(bytes, encoding)), kind = HEAD.exec(b.with(0).str(Math.min(24, bytes.length)))?.[1]?.toLowerCase() as ProteusLib['kind'] | undefined;
  if (!kind) throw new ProteusError('not a Proteus library');
  const h = b.with(0x10), version = h.u32(), room = h.u32(), used = h.u32();
  if (version < 400 || version >= 500 || used > room || TABLE + room * ENTRY > bytes.length) throw new ProteusError(`a library of a version not known (${version})`);
  const out: ProteusLib = { kind, devices: [], packagings: new Map(), packages: [], bad: [] };
  if (kind === 'symbol') return out;
  // (past the entries in use the table keeps what it had when one was taken out)
  for (let i = 0; i < used; i++) {
    const t = b.with(TABLE + i * ENTRY), name = t.str(64).replace(/\0.*$/s, '').trim(), at = t.u32();
    if (!name || at < TABLE + room * ENTRY) continue;
    try {
      const r = b.with(at);
      if (kind === 'package') { out.packages.push(packageOf(r, name)); continue; }
      const d = deviceOf(r, name);
      if (typeof d === 'string') out.packagings.set(name.replace(/^\[|\]$/g, '').toUpperCase(), d); else out.devices.push(d);
    } catch (e) { if (!(e instanceof ProteusError)) throw e; out.bad.push({ name, why: e.message }); }
  }
  return out;
}

/** Where Proteus's own pins are joined (thou from the body): a library names them and has no drawing of them. The others stand 200 out. */
const NODE: Record<string, number> = { $PINSHORT: 100, $PINNEAR: 100, $PINUNEAR: 50, $PINIECNEGOP: -200 };
const text = (s = ''): PrText => ({ text: s, x: 0, y: 0, turn: 0, mirror: 0, just: 0, height: 254_000, colour: 0, shown: false });

/**
 * The devices as a schematic library: a part each, with the footprints its packagings name. Packagings
 * that number the pins otherwise are parts of their own, named after their package.
 */
export function proteusSymbolLibrary(lib: ProteusLib, stem: string, footprintLib?: string): { bytes: Uint8Array; parts: number; /** Symbols made for a package with other pin numbers. */ others: number; warnings: string[] } {
  const devices = new Map<string, PrDevice>(), more = new Map<string, string[]>(), props = new Map<string, string>(), pins = new Set<string>();
  let others = 0;
  for (const d of lib.devices) {
    const own = [d.props, lib.packagings.get(d.name.toUpperCase()) ?? lib.packagings.get(d.name.replace(/:[A-Z]$/i, '').toUpperCase()) ?? ''].join('\n'), names = [...new Set([...own.matchAll(/^\{?\*PINOUT\s+([^\n}]*)/gim)].map((m) => m[1]!.trim()).filter(Boolean))];
    const said = /^\s*\{?PACKAGE=([^\n}]*)/im.exec(own.split(/^\{?\*PINOUT\b/im)[0]!)?.[1]?.trim() ?? '', first = names.find((n) => n.toUpperCase() === said.toUpperCase());
    // The packages by how they number the pins, the part's own first
    const groups = new Map<string, string[]>(names.length ? [] : [['', said && said.toUpperCase() !== 'NULL' ? [said] : []]]);
    for (const n of first ? [first, ...names.filter((x) => x !== first)] : names) { const p = packagingOf(own, n)!, key = JSON.stringify([p.elements, [...p.pins].sort((x, y) => (x[0] < y[0] ? -1 : 1))]); groups.set(key, [...(groups.get(key) ?? []), n]); }
    let k = 0;
    for (const list of groups.values()) {
      const name = k ? `${d.name} (${list[0]})` : d.name;
      if (k++) others++;
      devices.set(name, { ...d, name, props: own });
      more.set(name, list);
      props.set(name, list[0] ? `{PACKAGE=${list[0]}}` : '');
    }
    for (const p of d.pins) pins.add(p.symbol);
  }
  const symbols = new Map<string, PrItem[]>([...pins].map((s) => [s, [{ kind: 'symbol', name: '$MKRNODE', at: { x: -2540 * (NODE[s] ?? 200), y: 0 }, turn: 0, mirror: 0 }]]));
  // (a part of unlike elements is a device for each, NAME:A, NAME:B: one part's units)
  const refs = new Map<string, string>(), refOf = (name: string): string => {
    const m = /^(.+):([A-Z])$/i.exec(name), whole = (m && devices.has(`${m[1]}:A`) ? m[1]! : name).toUpperCase();
    if (!refs.has(whole)) refs.set(whole, `U${refs.size + 1}`);
    return `${refs.get(whole)}${whole.length < name.length ? `:${m![2]}` : ''}`;
  };
  const parts = [...devices.values()].map((d, i): PrPart => ({
    kind: 'part', at: i + 1, id: i + 1, x: (i % 50) * 50_800_000, y: Math.floor(i / 50) * 50_800_000, turn: 0, mirror: 0, ref: text(refOf(d.name)), value: text(d.name.replace(/^\$I/, '')), visible: text(), props: props.get(d.name) ?? '',
    device: d.name, noSim: false, noPcb: false, module: false, wires: d.pins.map(() => 0),
  }));
  const design: PrDesign = { release: 800, version: 847, title: stem, styles: new Map(), symbols, devices, packagings: new Map(), circuits: [{ id: 1, name: 'CCT000', w: 25_400_000, h: 25_400_000, objects: parts, wires: new Map(), graphs: 0 }], numbers: new Map() };
  const r = convertProteusSch(design, null, stem, { footprintLib, packages: (d) => more.get(d) ?? [] });
  return { bytes: r.library, parts: r.stats.symbols, others, warnings: r.warnings.filter((w) => /drawing|pin/i.test(w) && !/touch|wire|terminal/i.test(w)) };
}

/** The packages as footprints: each placed alone on a board, read back from it. */
export function proteusFootprints(lib: ProteusLib): { footprints: FootprintDef[]; warnings: string[] } {
  const padStyles: PrPadStyle[] = [], packages = new Map(lib.packages.map((p) => [p.name, p]));
  const parts = lib.packages.map((p, i) => {
    // (each package has pad styles of its own, which may be named as another's are)
    const own = new Map(p.styles.map((s, k) => [s.name, padStyles.length + k])), called = (n: string): string => (n ? `${i}:${n}` : n);
    for (const s of p.styles) padStyles.push({ ...s, name: called(s.name), ...(s.layers ? { layers: s.layers.map(called) } : {}) });
    const x = (i % 20) * 20_000_000, y = Math.floor(i / 20) * 20_000_000;
    return { id: i + 1, pkg: p.name, x, y, turn: 0, mirror: 0, ref: text(`U${i + 1}`), value: text(), pads: p.pads.map((q) => ({ x: x + q.x, y: y + q.y, layer: q.layer, style: own.get(q.style) ?? -1, turn: q.turn, net: '' })) };
  });
  const board: PrBoard = {
    release: 800, version: 230, thickness: 160_000, origin: { x: 0, y: 0 }, pen: 20_320, names: Array.from({ length: 31 }, (_, i) => (i ? `Layer ${i}` : 'Top Copper')), stack: [], styles: new Map(), padStyles, traceStyles: [], classes: [], clearances: [],
    packages, symbols: new Map(), parts, pads: [], drawings: [], dimensions: [], zones: [], vias: [], tracks: [], marks: 0,
  };
  const r = convertProteusPcb(board, 'Footprints');
  return { footprints: r.footprints, warnings: r.warnings.filter((w) => !/edge/.test(w)) };
}
