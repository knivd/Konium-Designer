/** Holds a drawn sheet against what its blocks say: every net pin by pin, every pin accounted for, and what the rules check of the program finds. */
import { compileProject, type CompiledProject } from '../model/compile';
import { defaultErc } from '../model/erc';
import { readSchDoc } from '../formats/altium/schdoc';
import type { Circuit } from './block';
export const compiled = (bytes: Uint8Array, name: string): CompiledProject => compileProject([{ name, doc: readSchDoc(bytes, name) }], { erc: defaultErc(), checkBounds: true });
/** The nets of a circuit as they must come out, by the design's names. */
export function wanted(c: Circuit, ref = (r: string) => r, net = (n: string) => n): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [n, pins] of Object.entries(c.nets)) { const k = net(n), s = out.get(k) ?? new Set(); for (const p of pins) { const [r, ...q] = p.split('.'); s.add(`${ref(r!)}.${q.join('.')}`); } out.set(k, s); }
  return out;
}
/** What differs between the nets that were meant and those of the sheet (by their pins; names count only where the sheet names them). */
export function differences(want: Map<string, Set<string>>, open: Set<string>, all: Iterable<string>, p: CompiledProject): string[] {
  const faults: string[] = [], where = new Map<string, string>(), got = new Map<string, Set<string>>();
  // By the net itself, not by its name: a net label and a power symbol of one name are two nets
  p.nets.forEach((n, i) => { const s = new Set(n.pins.map((q) => `${q.designator}.${q.pin}`)), k = `${n.name} #${i}`; got.set(k, s); for (const q of s) where.set(q, k); });
  for (const [name, pins] of want) {
    const nets = new Set([...pins].map((q) => where.get(q) ?? '(open)'));
    if (pins.size === 1 && nets.has('(open)')) { faults.push(`${name}: ${[...pins][0]} is joined to nothing`); continue; }
    if (nets.size !== 1) { faults.push(`${name} is in pieces: ${[...pins].map((q) => `${q} on ${where.get(q) ?? 'nothing'}`).join(', ')}`); continue; }
    const extra = [...(got.get([...nets][0]!) ?? [])].filter((q) => !pins.has(q)); if (extra.length) faults.push(`${name} also has ${extra.join(', ')}`);
  }
  const said = new Set([...want.values()].flatMap((s) => [...s]));
  for (const k of all) if (!said.has(k) && !open.has(k)) faults.push(`${k} is not accounted for`);
  for (const k of open) if (where.has(k) && (got.get(where.get(k)!)?.size ?? 0) > 1) faults.push(`${k} should be open and is on ${where.get(k)}`);
  return faults;
}
/** Parts of a sheet that have no footprint, or whose footprint (from `pads`) lacks a pad for one of its pins. */
export function footprintFaults(p: CompiledProject, pads: (footprint: string) => Set<string> | null): string[] {
  const out: string[] = [], pins = new Map<string, Set<string>>(); for (const n of p.nets) for (const q of n.pins) { const s = pins.get(q.designator) ?? new Set(); for (const x of q.pads ?? [q.pin]) s.add(x); pins.set(q.designator, s); }
  for (const c of p.components) { const f = c.footprint ? pads(c.footprint) : null; if (!f) { out.push(`${c.designator} (${c.comment}): no footprint${c.footprint ? ` ${c.footprint}` : ''}`); continue; } const no = [...(pins.get(c.designator) ?? [])].filter((x) => !f.has(x)); if (no.length) out.push(`${c.designator} (${c.comment}): ${c.footprint} has no pad ${no.join(', ')}`); }
  return out;
}
/** Wires of different nets that look joined: a corner or an end of one on the other. A crossing in the open is none. */
export function lookJoined(bytes: Uint8Array, name: string, p: CompiledProject): string[] {
  const doc = readSchDoc(bytes, name), of = new Map<number, string>(), out: string[] = [];
  for (const n of p.nets) for (const r of n.refs) of.set(r.index, n.name);
  const wires = doc.objects.flatMap((o) => (o.kind === 'wire' && of.has(o.index) ? [{ net: of.get(o.index)!, pts: o.pts }] : []));
  const on = (q: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): boolean => (a.x === b.x ? q.x === a.x && (q.y - a.y) * (q.y - b.y) <= 0 : a.y === b.y && q.y === a.y && (q.x - a.x) * (q.x - b.x) <= 0);
  for (const a of wires) for (const b of wires) if (a.net !== b.net && a.pts.some((q) => b.pts.some((v, i) => i > 0 && on(q, b.pts[i - 1]!, v)))) out.push(`${a.net} touches ${b.net}`);
  return [...new Set(out)];
}
