/**
 * xSignals: a signal path from one pad to another, over one net or over several nets joined by
 * series parts (a driver, a series resistor, a receiver). Its length is the path's, pad to pad
 * (model/netPath), and that is what a Length or a Matched Lengths rule checks when its scope
 * names the xSignal (InxSignal) or its class (InxSignalClass), and what length tuning tunes to.
 *
 * An xSignal made here is kept by name, the two pads and a class in the board's own record
 * under KONIUMXSIGNALn [est: how the desktop software keeps its xSignals is not known; the ones
 * of a file it saved are not read, and it does not see these]. The nets and the series parts
 * on the way are found each time from the board as it is.
 */
import type { Change } from '../core/undo';
import type { PropertyBag } from '../formats/altium/props';
import { NO_NET, type PcbDocument, type PcbPad, type PcbPrim } from './pcb';
import { editBoard } from './pcbBoard';
import { isPath, padPath, seriesParts, type NetPath, type PathRefusal } from './netPath';

export interface XSignal { name: string; from: string; to: string; cls: string }

/** Whether a rule's scope names an xSignal or a class of them: such a rule is about xSignals, not about nets as such. */
export const namesXSignal = (scope: string): boolean => /inxsignal/i.test(scope);

/** The class every xSignal is in. */
export const ALL_XSIGNALS = 'All xSignals';

const clean = (v: string) => v.replace(/[;=|]/g, '_');
const enc = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${clean(v)}`).join(';');
const dec = (s: string): Record<string, string> => Object.fromEntries(s.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; }));

export function readXSignals(bag: PropertyBag | undefined): XSignal[] {
  const out: XSignal[] = [];
  for (let i = 0; bag?.has(`KONIUMXSIGNAL${i}`); i++) {
    const o = dec(bag.get(`KONIUMXSIGNAL${i}`) ?? '');
    if (o.name && o.from && o.to) out.push({ name: o.name, from: o.from, to: o.to, cls: o.cls ?? '' });
  }
  return out;
}
export function writeXSignals(bag: PropertyBag, list: XSignal[]): void {
  for (let i = 0; bag.has(`KONIUMXSIGNAL${i}`); i++) bag.delete(`KONIUMXSIGNAL${i}`);
  list.forEach((x, i) => bag.set(`KONIUMXSIGNAL${i}`, enc({ name: x.name, from: x.from, to: x.to, ...(x.cls ? { cls: x.cls } : {}) })));
}
/** The board's xSignals set to this list (one undo step). */
export const setXSignals = (doc: PcbDocument, list: XSignal[]): Change => editBoard(doc, (b) => writeXSignals(b, list));

/** A pad as an xSignal names it: its part's designator and its own name (R5-1), Free-1 for a pad of no part. */
export function padLabel(doc: PcbDocument, p: PcbPad): string {
  const c = p.component !== NO_NET ? doc.components[p.component]?.designator : undefined;
  return clean(c ? `${c}-${p.name}` : `Free-${p.name}`);
}
/** The pad a label names (the first, where a part has several pads of the name): its index in doc.prims, or −1. */
export function padByLabel(doc: PcbDocument, label: string): number {
  const want = label.toLowerCase();
  return doc.prims.findIndex((p) => p.kind === 'pad' && padLabel(doc, p).toLowerCase() === want);
}

/** Why an xSignal has no length: a pad it names is not on the board, or what the path refused. */
export type XSignalState = NetPath | PathRefusal | 'missing';

export interface XSignalInfo {
  list: XSignal[];
  /** Each xSignal's path, or why it has none. */
  paths: XSignalState[];
  /** The xSignals a primitive is on the path of (indices into `list`). */
  of: Map<PcbPrim, number[]>;
  /** The xSignals that pass a net. */
  byNet: Map<number, number[]>;
}

const cache = new WeakMap<readonly PcbPrim[], { bag: PropertyBag | undefined; comps: unknown; info: XSignalInfo }>();

/** The board's xSignals with their paths (worked out once for the board as it is). */
export function xsignalInfo(doc: PcbDocument): XSignalInfo {
  const hit = cache.get(doc.prims);
  if (hit && hit.bag === doc.board.bag && hit.comps === doc.components) return hit.info;
  const list = readXSignals(doc.board.bag);
  const info: XSignalInfo = { list, paths: [], of: new Map(), byNet: new Map() };
  list.forEach((x, k) => {
    const a = padByLabel(doc, x.from), b = padByLabel(doc, x.to);
    const path: XSignalState = a < 0 || b < 0 ? 'missing' : padPath(doc, a, b);
    info.paths.push(path);
    if (!isPath(path)) return;
    for (const i of path.prims) { const p = doc.prims[i]!; const at = info.of.get(p); if (at) at.push(k); else info.of.set(p, [k]); }
    for (const n of path.nets) { const at = info.byNet.get(n); if (at) at.push(k); else info.byNet.set(n, [k]); }
  });
  cache.set(doc.prims, { bag: doc.board.bag, comps: doc.components, info });
  return info;
}

export const XSIGNAL_STATE: Record<PathRefusal | 'missing', string> = {
  missing: 'a pad it names is not on the board',
  pads: 'it does not name two pads',
  same: 'it names the same pad twice',
  nonet: 'a pad of it has no net',
  unjoined: 'no series part leads from one of its nets to the other',
  open: 'not routed all the way',
};

/** A name no xSignal of the list has: the nets' names, numbered when taken. */
export function xsignalName(doc: PcbDocument, nets: number[], taken: Iterable<string>): string {
  const names = nets.map((n) => doc.nets[n]?.name ?? '').filter(Boolean);
  const base = clean(names.length > 1 ? `${names[0]}_${names.at(-1)}` : names[0] ?? 'xSignal');
  const have = new Set([...taken].map((t) => t.toLowerCase()));
  if (!have.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!have.has(`${base}_${n}`.toLowerCase())) return `${base}_${n}`;
}

/**
 * An xSignal between two pads (indices into doc.prims), named after its nets. The pads need not be
 * routed together yet; they do need a way from one net to the other (the same net, or series parts).
 */
export function xsignalBetween(doc: PcbDocument, from: number, to: number, taken: Iterable<string>): XSignal | PathRefusal {
  const path = padPath(doc, from, to);
  if (!isPath(path) && path !== 'open') return path;
  const a = doc.prims[from] as PcbPad, b = doc.prims[to] as PcbPad;
  const nets = isPath(path) ? path.nets : a.net === b.net ? [a.net] : [a.net, b.net];
  return { name: xsignalName(doc, nets, taken), from: padLabel(doc, a), to: padLabel(doc, b), cls: '' };
}

/**
 * The xSignals through series parts (components): for each, from every other pad of the net on
 * one side to every other pad of the net on the other. A part whose nets have more than `most`
 * other pads on a side is left out (a pull-up to a supply is not a signal's path), and named.
 */
export function xsignalsThrough(doc: PcbDocument, components: number[], taken: Iterable<string>, most = 4): { made: XSignal[]; left: string[] } {
  const want = new Set(components), names = [...taken];
  const made: XSignal[] = [], left: string[] = [];
  const padsOf = new Map<number, number[]>();
  doc.prims.forEach((p, i) => { if (p.kind === 'pad' && p.net !== NO_NET) { const a = padsOf.get(p.net); if (a) a.push(i); else padsOf.set(p.net, [i]); } });
  const series = new Map(seriesParts(doc).map((s) => [s.component, s]));
  for (const c of want) {
    const s = series.get(c), name = doc.components[c]?.designator ?? '';
    if (!s) { left.push(`${name}: not a part of two pads between two nets`); continue; }
    const others = s.nets.map((n) => (padsOf.get(n) ?? []).filter((i) => (doc.prims[i] as PcbPad).component !== c));
    if (!others[0]!.length || !others[1]!.length) { left.push(`${name}: a net of it has no other pad`); continue; }
    if (others[0]!.length > most || others[1]!.length > most) { left.push(`${name}: a net of it has more than ${most} other pads`); continue; }
    for (const a of others[0]!) for (const b of others[1]!) {
      const x: XSignal = { name: xsignalName(doc, s.nets, names), from: padLabel(doc, doc.prims[a] as PcbPad), to: padLabel(doc, doc.prims[b] as PcbPad), cls: '' };
      names.push(x.name); made.push(x);
    }
  }
  return { made, left };
}

/** The classes the xSignals are in, sorted. */
export function xsignalClasses(list: XSignal[]): string[] {
  return [...new Set(list.map((x) => x.cls).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
